import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { db } from "~/server/db";
import {
  dayOfRegistrations,
  emailReminderSent,
  emailSubscribers,
  preregistrations,
  users,
} from "~/server/db/schema";
import {
  claimAndSend,
  clearOutput,
  parseArgs,
  selectRecipients,
} from "./send-wrapped";

describe("parseArgs", () => {
  test("is a dry run by default", () => {
    expect(parseArgs([])).toMatchObject({
      send: false,
      all: false,
      base: "http://localhost:3000",
      out: "wrapped-out",
    });
    expect(parseArgs(["--only=Ada@Hacker.dev"]).only).toBe("ada@hacker.dev");
    expect(parseArgs(["--base=https://a.dev/?x=1"]).base).toBe(
      "https://a.dev/?x=1",
    );
  });

  test("sends to one address, or to everyone with a count", () => {
    expect(parseArgs(["--send", "--only=ada@hacker.dev"])).toMatchObject({
      send: true,
      only: "ada@hacker.dev",
    });
    expect(parseArgs(["--send", "--all", "--confirm=12"])).toMatchObject({
      send: true,
      all: true,
      confirm: 12,
    });
  });

  test.each([
    [["--send"]],
    [["--send", "--all"]],
    [["--send", "--confirm=12"]],
    [["--send", "--all", "--confirm="]],
    [["--send", "--all", "--confirm=many"]],
    [["--send", "--all", "--confirm=12", "--only=ada@hacker.dev"]],
    [["--send", "--only="]],
    [["--send", "--only"]],
    [["--send", "--only", "ada@hacker.dev"]],
    [["--send", "--only=ada"]],
    [["--send", "--only=a@hacker.dev,b@hacker.dev"]],
    [["--send", "--only=a@hacker.dev", "--only=b@hacker.dev"]],
    [["--send=true", "--only=ada@hacker.dev"]],
    [["--send", "--all", "--confirm=12", "--resend"]],
    [["--resend", "--only=ada@hacker.dev"]],
    [["--only=ada@hacker.dev", "--sned"]],
    [["--base=localhost"]],
    [["--out="]],
    [["send"]],
  ])("refuses %j", (argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });
});

describe("recipients and the sent-log (DB integration)", () => {
  const PREFIX = "zz-wrapped-";
  const cleanup = async () => {
    await db.delete(users).where(like(users.id, `${PREFIX}%`));
    await db
      .delete(emailSubscribers)
      .where(like(emailSubscribers.email, `${PREFIX}%`));
    await db
      .delete(preregistrations)
      .where(like(preregistrations.email, `${PREFIX}%`));
  };
  beforeEach(cleanup);
  afterEach(cleanup);

  const email = (name: string) => `${PREFIX}${name}@hacker.dev`;
  async function checkedIn(
    name: string,
    type: "hacker" | "organizer" | "sponsor" = "hacker",
  ) {
    const id = `${PREFIX}${name}`;
    await db.insert(users).values({ id, email: email(name), type });
    await db
      .insert(dayOfRegistrations)
      .values({ userId: id, approved: true, signedInAt: new Date() });
    return id;
  }
  const picked = async (opts?: Parameters<typeof selectRecipients>[0]) =>
    (await selectRecipients(opts))
      .map((r) => r.userId)
      .filter((id) => id.startsWith(PREFIX))
      .map((id) => id.slice(PREFIX.length));
  const logged = (userId: string) =>
    db
      .select()
      .from(emailReminderSent)
      .where(eq(emailReminderSent.userId, userId));

  const ok = { data: { delivered: [], queued: [], bounced: [] }, error: null };
  const error = (message: string, rejected?: boolean) => ({
    data: null,
    error: { message, rejected },
  });

  test("picks checked-in hackers who can get it, once", async () => {
    await checkedIn("ada");
    await checkedIn("org", "organizer");
    await checkedIn("sponsor", "sponsor");
    await db
      .insert(users)
      .values({ id: `${PREFIX}absent`, email: email("absent") });
    await checkedIn("bounced");
    await db.insert(emailSubscribers).values({
      email: email("bounced"),
      source: "hw12",
      unsubscribeToken: `${PREFIX}1`,
      bouncedAt: new Date(),
    });
    await checkedIn("unsubscribed");
    await db
      .insert(preregistrations)
      .values({ email: email("unsubscribed"), unsubscribedAt: new Date() });
    const sent = await checkedIn("sent");
    await db
      .insert(emailReminderSent)
      .values({ userId: sent, kind: "wrapped" });

    expect(await picked()).toEqual(["ada"]);
    expect(await picked({ only: email("ada") })).toEqual(["ada"]);
    for (const name of ["org", "absent", "bounced", "unsubscribed", "sent"])
      expect(await picked({ only: email(name) })).toEqual([]);
    expect(await picked({ only: email("sent"), resend: true })).toEqual([
      "sent",
    ]);
    expect(await picked({ only: email("bounced"), resend: true })).toEqual([]);
  });

  test("claims before sending, so a second run does not send", async () => {
    const id = await checkedIn("ada");
    const second = vi.fn().mockResolvedValue(ok);
    const first = vi.fn().mockImplementation(async () => {
      expect(await logged(id)).toHaveLength(1);
      // Another run gets to the same hacker while this one is sending.
      expect(await claimAndSend(id, second)).toBe("already sent");
      return ok;
    });
    expect(await claimAndSend(id, first)).toBe("ok");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(await picked()).toEqual([]);
  });

  test("gives the claim back when Mailjet refused the email", async () => {
    const id = await checkedIn("ada");
    const send = (message: string) =>
      claimAndSend(id, () => Promise.resolve(error(message, true)));
    expect(await send("Mailjet API error 400: bad")).toBe("fail");
    expect(await logged(id)).toHaveLength(0);
    expect(await send("Mailjet API error 429: quota")).toBe("quota");
    expect(await logged(id)).toHaveLength(0);
  });

  test("keeps the claim when the email may have gone out", async () => {
    const id = await checkedIn("ada");
    const lost = () => Promise.resolve(error("fetch failed"));
    expect(await claimAndSend(id, lost)).toBe("unconfirmed");
    expect(await logged(id)).toHaveLength(1);
    // A crash while sending.
    const bob = await checkedIn("bob");
    await expect(
      claimAndSend(bob, () => Promise.reject(new Error("crash"))),
    ).rejects.toThrow("crash");
    expect(await logged(bob)).toHaveLength(1);
    expect(await picked()).toEqual([]);

    // --resend tries again, and a refusal does not drop the older claim.
    const refused = () => Promise.resolve(error("no", true));
    expect(await claimAndSend(id, refused, { resend: true })).toBe("fail");
    expect(await logged(id)).toHaveLength(1);
    const send = vi.fn().mockResolvedValue(ok);
    expect(await claimAndSend(id, send, { resend: true })).toBe("ok");
    expect(send).toHaveBeenCalledTimes(1);
  });
});

test("clearOutput removes an earlier dry run's files and nothing else", async () => {
  const out = await mkdtemp(path.join(tmpdir(), "wrapped-"));
  for (const f of ["slide-1.png", "slide-12.png", "share-card.png"])
    await writeFile(path.join(out, f), "");
  await writeFile(path.join(out, "email.html"), "");
  await writeFile(path.join(out, "notes.txt"), "");
  await clearOutput(out);
  expect(await readdir(out)).toEqual(["notes.txt"]);
});
