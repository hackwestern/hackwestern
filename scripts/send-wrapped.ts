import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq, isNotNull, notExists, or, sql } from "drizzle-orm";
import { chromium, type Page } from "playwright-core";
import { z } from "zod";
import { env } from "~/env";
import { db } from "~/server/db";
import {
  applications,
  emailReminderSent,
  emailSubscribers,
  preregistrations,
  users,
} from "~/server/db/schema";
import {
  sendViaMailjet,
  type EmailFile,
  type SendEmailResult,
} from "~/server/mail-mailjet";
import { slideData } from "~/lib/wrapped";
import { checkIns, wrappedData } from "~/server/api/routers/wrapped";
import { escapeHtml } from "~/server/api/utils/coffee-chat-email";
import {
  isTestEmail,
  maskEmail,
  type Recipient,
} from "./send-incomplete-reminder";
import { classifyResult } from "./send-campaign";

// Sends each checked-in hacker their Wrapped: the email slides as pictures in
// the body, and the share card as an attached picture. Email clients can't
// show the slides as HTML, so a hidden Chrome renders /wrapped-render and
// takes the pictures. Needs the app running at --base, on the same database.
//
// Dry run (the default): writes the first hacker's (or --only's) pictures and
// email.html to --out so you can check them, and prints the recipient count.
//   npx tsx scripts/send-wrapped.ts [--only=me@x.com] [--out=wrapped-out]
// Send to one checked-in hacker:
//   npx tsx scripts/send-wrapped.ts --send --only=me@x.com
// Send to everyone who hasn't had it; N is the count the dry run prints:
//   npx tsx scripts/send-wrapped.ts --send --all --confirm=N
// All take [--base=http://localhost:3000].
//
// Each hacker is claimed in email_reminder_sent before their email goes out,
// so nobody gets it twice. To retry:
// - A failed email gives its claim back: run the same command again.
// - An unconfirmed one (no clear answer from Mailjet, or the script died)
//   keeps its claim. Look the address up in Mailjet, and if it never went out:
//   --send --only=me@x.com --resend

const KIND = "wrapped";
const SUBJECT = "Your Hack Western Wrapped";
// Email links must be the public domain, never a preview deployment.
const PORTAL = "https://www.hackwestern.com/live?wrapped=1";
const DELAY_MS = 300;

const argsSchema = z
  .object({
    send: z.boolean(),
    all: z.boolean(),
    resend: z.boolean(),
    confirm: z
      .string()
      .regex(/^\d+$/, "--confirm must be a number")
      .transform(Number)
      .optional(),
    only: z
      .string()
      .trim()
      .toLowerCase()
      .email("--only must be an email address")
      .optional(),
    base: z
      .string()
      .url("--base must be a URL")
      .default("http://localhost:3000"),
    out: z.string().min(1, "--out must be a folder").default("wrapped-out"),
  })
  .superRefine((a, ctx) => {
    const fail = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (a.all && a.only) fail("Use --all or --only, not both");
    if (a.send && !a.all && !a.only)
      fail("--send needs --only=<email>, or --all --confirm=<count>");
    if (a.send && a.all && a.confirm === undefined)
      fail("--send --all needs --confirm=<count>; a dry run prints the count");
    if (a.confirm !== undefined && !a.all) fail("--confirm needs --all");
    if (a.resend && !(a.send && a.only))
      fail("--resend needs --send --only=<email>");
  });

const SWITCHES = ["send", "all", "resend"];
const VALUES = ["confirm", "only", "base", "out"];

/** The command line, checked. Throws on anything it doesn't know. */
export function parseArgs(argv: string[]) {
  const raw: Record<string, string | boolean> = {
    send: false,
    all: false,
    resend: false,
  };
  const seen = new Set<string>();
  for (const a of argv) {
    const [, key = "", value] = /^--([a-z]+)(?:=(.*))?$/s.exec(a) ?? [];
    if (!SWITCHES.includes(key) && !VALUES.includes(key))
      throw new Error(`Unknown argument: ${a}`);
    if (seen.has(key)) throw new Error(`--${key} is given twice`);
    seen.add(key);
    if (SWITCHES.includes(key)) {
      if (value !== undefined) throw new Error(`--${key} takes no value`);
      raw[key] = true;
    } else {
      if (!value) throw new Error(`--${key} needs a value: --${key}=...`);
      raw[key] = value;
    }
  }
  const parsed = argsSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(parsed.error.issues.map((i) => i.message).join("\n"));
  return parsed.data;
}

/**
 * Checked-in hackers who haven't had their Wrapped, and whose address hasn't
 * bounced or unsubscribed. `only` narrows it to one address; `resend` includes
 * a hacker who is already in the sent-log.
 */
export async function selectRecipients({
  only,
  resend = false,
}: { only?: string; resend?: boolean } = {}): Promise<Recipient[]> {
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      name: sql<
        string | null
      >`coalesce(nullif(trim(${applications.firstName}), ''), ${users.name})`,
    })
    .from(users)
    .innerJoin(checkIns, eq(checkIns.userId, users.id))
    .leftJoin(applications, eq(applications.userId, users.id))
    .where(
      and(
        only ? eq(users.email, only) : undefined,
        ...[emailSubscribers, preregistrations].map((list) =>
          notExists(
            db
              .select({ one: sql`1` })
              .from(list)
              .where(
                and(
                  sql`lower(${list.email}) = lower(${users.email})`,
                  or(isNotNull(list.bouncedAt), isNotNull(list.unsubscribedAt)),
                ),
              ),
          ),
        ),
        resend
          ? undefined
          : notExists(
              db
                .select({ one: sql`1` })
                .from(emailReminderSent)
                .where(
                  and(
                    eq(emailReminderSent.userId, users.id),
                    eq(emailReminderSent.kind, KIND),
                  ),
                ),
            ),
      ),
    )
    .orderBy(users.id);
  return only ? rows : rows.filter((r) => !isTestEmail(r.email));
}

/**
 * Claims the hacker in the sent-log, then sends. The claim is given back only
 * when Mailjet clearly refused the email; with no clear answer it may have gone
 * out, so the claim stays and the hacker is not picked again.
 */
export async function claimAndSend(
  userId: string,
  send: () => Promise<SendEmailResult>,
  { resend = false } = {},
): Promise<
  "ok" | "already sent" | "quota" | "bounce" | "fail" | "unconfirmed"
> {
  const [claim] = await db
    .insert(emailReminderSent)
    .values({ userId, kind: KIND })
    .onConflictDoNothing()
    .returning();
  if (!claim && !resend) return "already sent";

  const res = await send();
  const outcome = classifyResult(res);
  if (outcome === "ok") return "ok";
  if (!res.error?.rejected) return "unconfirmed";
  // A bounced address stays claimed: trying it again would bounce again.
  if (claim && outcome !== "bounce")
    await db
      .delete(emailReminderSent)
      .where(
        and(
          eq(emailReminderSent.userId, userId),
          eq(emailReminderSent.kind, KIND),
        ),
      );
  return outcome;
}

/** One PNG per email slide (the last is the email ending), and the share card. */
async function takePictures(page: Page, userId: string) {
  const data = slideData(await wrappedData(userId));
  await page.reload();
  await page.waitForFunction(() => window.renderWrapped !== undefined);
  await page.evaluate((d) => window.renderWrapped?.(d), data);
  await page.waitForSelector("#share");
  // The Next.js dev badge, when --base is a dev server.
  await page.addStyleTag({ content: "nextjs-portal { display: none; }" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    [...document.images].every((img) => img.complete),
  );
  const broken = await page.evaluate(() =>
    [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src),
  );
  if (broken.length > 0) throw new Error(`Missing: ${broken.join(", ")}`);
  // Frames that size to their content measure themselves after a render.
  await page.waitForTimeout(300);

  const slides: Buffer[] = [];
  for (const el of await page.$$("#email > div > *"))
    slides.push(await el.screenshot({ type: "png" }));
  const share = await page.locator("#share").screenshot({ type: "png" });
  return { slides, share };
}

function emailHtml(name: string | null, slideCount: number) {
  const rows = Array.from({ length: slideCount }, (_, i) => {
    const img = `<img src="cid:slide-${i + 1}" width="563" alt="${i === 0 ? "Your Hack Western Wrapped" : ""}" style="display:block;width:100%;max-width:563px;height:auto;border:0" />`;
    // The last slide is the share card polaroid; it opens the portal.
    const cell = i === slideCount - 1 ? `<a href="${PORTAL}">${img}</a>` : img;
    return `<tr><td style="padding:0">${cell}</td></tr>`;
  }).join("");
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f4">
<div style="display:none">${name ? `${escapeHtml(name)}, your` : "Your"} Hack Western Wrapped is here.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center">
<table role="presentation" width="563" cellpadding="0" cellspacing="0" style="width:100%;max-width:563px">${rows}</table>
<table border="0" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse:separate;line-height:100%;margin:20px auto"><tbody><tr><td align="center" bgcolor="#6C3EBB" role="presentation" style="border:none;border-radius:3px;background:#6C3EBB" valign="middle"><a href="${PORTAL}" style="display:inline-block;background:#6C3EBB;color:#ffffff;font-family:Arial,sans-serif;font-size:13px;font-weight:normal;line-height:120%;margin:0;text-decoration:none;text-transform:none;padding:10px 25px;border-radius:3px"><span style="font-size:14px;">See your Wrapped in the portal</span></a></td></tr></tbody></table>
</td></tr></table></body></html>`;
}

const emailText = (name: string | null) =>
  `Hi ${name ?? "there"},\n\nYour Hack Western Wrapped is here: ${PORTAL}\n\nThe Hack Western Team`;

const png = (filename: string, buf: Buffer): EmailFile => ({
  filename,
  contentType: "image/png",
  base64: buf.toString("base64"),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Removes an earlier dry run's files, so two hackers' slides never mix. */
export async function clearOutput(out: string) {
  await mkdir(out, { recursive: true });
  for (const f of await readdir(out))
    if (/^(slide-\d+\.png|share-card\.png|email\.html)$/.test(f))
      await rm(path.join(out, f));
}

/** Returns the exit code: 0 only if every email that should go out did. */
async function main(): Promise<number> {
  const { send, all, only, confirm, resend, base, out } = parseArgs(
    process.argv.slice(2),
  );

  const recipients = await selectRecipients({ only, resend: resend || !send });
  const waiting = send ? recipients : await selectRecipients({ only });
  console.log(
    `${KIND}: ${waiting.length} recipient(s) not sent yet${only ? " [only]" : ""}. Mode: ${send ? "SEND" : "DRY RUN"}.`,
  );
  if (only && recipients.length === 0) {
    console.error(
      `${maskEmail(only)} can't get it: not a checked-in hacker, bounced or unsubscribed${send && !resend ? ", or already sent (see --resend)" : ""}.`,
    );
    return 1;
  }
  if (send && all && confirm !== recipients.length) {
    console.error(
      `--confirm=${confirm} doesn't match the ${recipients.length} recipient(s). Nothing sent.`,
    );
    return 1;
  }
  if (!send) await clearOutput(out);
  if (recipients.length === 0) return 0;

  const browser = await chromium.launch();
  try {
    // 2x so the pictures stay sharp on phones and retina screens.
    const page = await browser.newPage({
      // Taller than any slide: a picture of one that has to scroll comes out cut.
      viewport: { width: 563, height: 3000 },
      deviceScaleFactor: 2,
    });
    await page.goto(new URL("/wrapped-render", base).href);
    if (new URL(page.url()).origin !== new URL(base).origin)
      throw new Error(`${base} redirects to ${new URL(page.url()).origin}`);

    if (!send) {
      const r = recipients[0]!;
      const { slides, share } = await takePictures(page, r.userId);
      for (const [i, s] of slides.entries())
        await writeFile(path.join(out, `slide-${i + 1}.png`), s);
      await writeFile(path.join(out, "share-card.png"), share);
      // Point the cid: images at the files so email.html opens in a browser.
      await writeFile(
        path.join(out, "email.html"),
        emailHtml(r.name, slides.length).replace(/cid:(slide-\d+)/g, "$1.png"),
      );
      console.log(`Wrote ${maskEmail(r.email)}'s email to ${out}/.`);
      if (!only)
        console.log(`To send it: --send --all --confirm=${waiting.length}`);
      return 0;
    }

    const creds = {
      apiKey: env.MAILJET_API_KEY,
      secretKey: env.MAILJET_SECRET_KEY,
    };
    const totals: Record<string, number> = {};
    for (const [i, r] of recipients.entries()) {
      // The id finds the hacker if the script dies here.
      const who = `${maskEmail(r.email)} (user ${r.userId})`;
      console.log(`${i + 1}/${recipients.length} ${who}`);
      let outcome;
      let detail = "";
      try {
        const pictures = await takePictures(page, r.userId);
        outcome = await claimAndSend(
          r.userId,
          async () => {
            const res = await sendViaMailjet(
              {
                to: r.email,
                subject: SUBJECT,
                html: emailHtml(r.name, pictures.slides.length),
                text: emailText(r.name),
                inlineImages: pictures.slides.map((s, i) => ({
                  ...png(`slide-${i + 1}.png`, s),
                  contentId: `slide-${i + 1}`,
                })),
                attachments: [png("hack-western-wrapped.png", pictures.share)],
              },
              creds,
            );
            detail = res.error?.message ?? "";
            return res;
          },
          { resend },
        );
      } catch (e) {
        outcome = "error" as const;
        detail = String(e);
      }
      totals[outcome] = (totals[outcome] ?? 0) + 1;
      console.log(`  ${outcome} ${detail}`);
      if (outcome === "quota") {
        console.log("Quota hit, stopping. Run it again once it resets.");
        break;
      }
      await sleep(DELAY_MS);
    }
    const done = Object.values(totals).reduce((sum, n) => sum + n, 0);
    const left = recipients.length - done;
    console.log(
      `Done. ${Object.entries(totals)
        .map(([outcome, n]) => `${outcome} ${n}`)
        .join(", ")}, not tried ${left}.`,
    );
    return (totals.ok ?? 0) + (totals["already sent"] ?? 0) ===
      recipients.length
      ? 0
      : 1;
  } finally {
    await browser.close();
  }
}

if (process.argv[1]?.includes("send-wrapped")) {
  main()
    .then((code) => process.exit(code))
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
