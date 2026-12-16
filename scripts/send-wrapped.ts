import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq, isNull, notExists, sql } from "drizzle-orm";
import { chromium, type Page } from "playwright-core";
import { env } from "~/env";
import { db } from "~/server/db";
import {
  applications,
  emailReminderSent,
  emailSubscribers,
  users,
} from "~/server/db/schema";
import { sendViaMailjet, type EmailFile } from "~/server/mail-mailjet";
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
// Dry run unless --send: it writes the first hacker's (or --only's) pictures
// and email.html to --out so you can check them.
//
//   npx tsx scripts/send-wrapped.ts [--send] [--only=me@x.com]
//     [--base=http://localhost:3000] [--out=wrapped-out]
//
// --only sends just that address and never writes the sent-log.

const KIND = "wrapped";
const SUBJECT = "Your Hack Western 13 Wrapped";
// Email links must be the public domain, never a preview deployment.
const PORTAL = "https://www.hackwestern.com/live?wrapped=1";
const DELAY_MS = 300;

/** Checked-in hackers who haven't had their Wrapped and haven't bounced. */
async function selectRecipients(only?: string): Promise<Recipient[]> {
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
    .leftJoin(emailSubscribers, eq(emailSubscribers.email, users.email))
    .where(
      only
        ? eq(users.email, only.trim().toLowerCase())
        : and(
            eq(users.type, "hacker"),
            isNull(emailSubscribers.bouncedAt),
            notExists(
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
    );
  return only ? rows : rows.filter((r) => !isTestEmail(r.email));
}

/** One PNG per email slide (the last is the email ending), and the share card. */
async function takePictures(page: Page, userId: string) {
  const data = await wrappedData(userId);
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
    const img = `<img src="cid:slide-${i + 1}" width="563" alt="${i === 0 ? "Your Hack Western 13 Wrapped" : ""}" style="display:block;width:100%;max-width:563px;height:auto;border:0" />`;
    // The last slide is the share card polaroid; it opens the portal.
    const cell = i === slideCount - 1 ? `<a href="${PORTAL}">${img}</a>` : img;
    return `<tr><td style="padding:0">${cell}</td></tr>`;
  }).join("");
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f4">
<div style="display:none">${name ? `${escapeHtml(name)}, your` : "Your"} Hack Western 13 Wrapped is here.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center">
<table role="presentation" width="563" cellpadding="0" cellspacing="0" style="width:100%;max-width:563px">${rows}</table>
<table border="0" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse:separate;line-height:100%;margin:20px auto"><tbody><tr><td align="center" bgcolor="#6C3EBB" role="presentation" style="border:none;border-radius:3px;background:#6C3EBB" valign="middle"><a href="${PORTAL}" style="display:inline-block;background:#6C3EBB;color:#ffffff;font-family:Arial,sans-serif;font-size:13px;font-weight:normal;line-height:120%;margin:0;text-decoration:none;text-transform:none;padding:10px 25px;border-radius:3px"><span style="font-size:14px;">See your Wrapped in the portal</span></a></td></tr></tbody></table>
</td></tr></table></body></html>`;
}

const emailText = (name: string | null) =>
  `Hi ${name ?? "there"},\n\nYour Hack Western 13 Wrapped is here: ${PORTAL}\n\nThe Hack Western Team`;

const png = (filename: string, buf: Buffer): EmailFile => ({
  filename,
  contentType: "image/png",
  base64: buf.toString("base64"),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const arg = (k: string) =>
    process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const SEND = process.argv.includes("--send");
  const only = arg("only");
  const base = arg("base") ?? "http://localhost:3000";
  const out = arg("out") ?? "wrapped-out";

  const recipients = await selectRecipients(only);
  console.log(
    `${KIND}: ${recipients.length} recipient(s)${only ? " [only]" : ""}. Mode: ${SEND ? "SEND" : "DRY RUN"}.`,
  );
  if (recipients.length === 0) return;

  const browser = await chromium.launch();
  // 2x so the pictures stay sharp on phones and retina screens.
  const page = await browser.newPage({
    viewport: { width: 563, height: 900 },
    deviceScaleFactor: 2,
  });
  await page.goto(`${base}/wrapped-render`);

  try {
    if (!SEND) {
      const r = recipients[0]!;
      const { slides, share } = await takePictures(page, r.userId);
      await mkdir(out, { recursive: true });
      for (const [i, s] of slides.entries())
        await writeFile(path.join(out, `slide-${i + 1}.png`), s);
      await writeFile(path.join(out, "share-card.png"), share);
      // Point the cid: images at the files so email.html opens in a browser.
      await writeFile(
        path.join(out, "email.html"),
        emailHtml(r.name, slides.length).replace(/cid:(slide-\d+)/g, "$1.png"),
      );
      console.log(`Wrote ${maskEmail(r.email)}'s email to ${out}/.`);
      return;
    }

    const creds = {
      apiKey: env.MAILJET_API_KEY,
      secretKey: env.MAILJET_SECRET_KEY,
    };
    let sent = 0;
    let failed = 0;
    for (const r of recipients) {
      let pictures;
      try {
        pictures = await takePictures(page, r.userId);
      } catch (e) {
        failed++;
        console.log(`RENDER FAIL ${maskEmail(r.email)}: ${String(e)}`);
        continue;
      }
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
          attachments: [png("hack-western-13-wrapped.png", pictures.share)],
        },
        creds,
      );
      const outcome = classifyResult(res);
      if (outcome === "quota") {
        console.log(
          `FAIL ${maskEmail(r.email)}: ${res.error?.message}. Quota hit, stopping.`,
        );
        break;
      }
      if (outcome === "ok") {
        sent++;
        if (!only)
          await db
            .insert(emailReminderSent)
            .values({ userId: r.userId, kind: KIND })
            .onConflictDoNothing();
        console.log(`ok ${maskEmail(r.email)}`);
      } else {
        failed++;
        console.log(
          `${outcome.toUpperCase()} ${maskEmail(r.email)}: ${res.error?.message ?? ""}`,
        );
      }
      await sleep(DELAY_MS);
    }
    console.log(`Done. sent ${sent}, failed ${failed}.`);
  } finally {
    await browser.close();
  }
}

if (process.argv[1]?.includes("send-wrapped")) {
  main()
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
