import { describe, expect, test } from "vitest";
import { faker } from "@faker-js/faker";
import { eq, sql } from "drizzle-orm";
import { db } from "~/server/db";
import { createCaller } from "~/server/api/root";
import { createInnerTRPCContext } from "~/server/api/trpc";
import {
  applications,
  dayOfRegistrations,
  scavengerHuntItems,
  scavengerHuntScans,
  sponsorFinalPicks,
  sponsorJudgingSponsors,
  teamTracks,
  teams,
  users,
} from "~/server/db/schema";
import { mockOrganizerSession, mockSession } from "~/server/auth";
import { ApplicationSeeder } from "~/server/db/seed/applicationSeeder";
import { CHECK_IN_ITEM_ID } from "~/lib/wrapped";

const organizer = createCaller(
  createInnerTRPCContext({ session: await mockOrganizerSession(db) }),
);

const commit = (login: string | null, sha: string) => ({
  sha,
  commit: {
    author: { name: "Someone", date: "2026-11-22T03:00:00Z" },
    message: `${sha}\n\nbody`,
  },
  author: login ? { login } : null,
  branches: ["main"],
});

await db
  .insert(scavengerHuntItems)
  .values({
    id: CHECK_IN_ITEM_ID,
    name: "Check-in",
    type: "bonus",
    startsAt: new Date(),
    endsAt: new Date(),
  })
  .onConflictDoNothing();
await db.execute(
  sql`select setval(pg_get_serial_sequence('scavenger_hunt_item', 'id'), (select max(id) from scavenger_hunt_item))`,
);

async function checkedInHacker(
  teamId: string | null,
  github: string,
  checkedInAt: Date,
) {
  const { user } = await mockSession(db);
  await db.update(users).set({ teamId }).where(eq(users.id, user.id));
  await db.insert(applications).values({
    ...ApplicationSeeder.createRandomWithoutUser(),
    userId: user.id,
    githubLink: github,
  });
  await db.insert(scavengerHuntScans).values({
    userId: user.id,
    scannerId: user.id,
    itemId: CHECK_IN_ITEM_ID,
    createdAt: checkedInAt,
  });
  return user.id;
}

describe("wrapped router", () => {
  test("hackers and hacker return team, Github and scavenger data", async () => {
    const teamId = faker.string.alphanumeric(12);
    const login = `alice-${faker.string.alphanumeric(6)}`;
    await db.insert(teams).values({
      id: teamId,
      name: "Horse Finder",
      joinCode: faker.string.alphanumeric(6),
      submissionStatus: "submitted",
      githubUrl: "https://github.com/a/b",
      devpostUrl: "https://devpost.com/software/b",
      techStack: ["react"],
      commitLog: [
        commit(login, "s1"),
        commit("bob", "s2"),
        commit(null, "s3"),
        {
          ...commit(null, "s4"),
          commit: {
            author: { name: login, date: "2026-11-22T04:00:00Z" },
            message: "s4",
          },
        },
      ],
    });
    await db.insert(teamTracks).values({ teamId, track: "General" });
    const [sponsor] = await db
      .insert(sponsorJudgingSponsors)
      .values({ name: `Wrapped ${faker.string.alphanumeric(8)}` })
      .returning();
    await db.insert(sponsorFinalPicks).values({
      sponsorId: sponsor!.id,
      teamIds: [faker.string.alphanumeric(12), teamId],
    });

    const alice = await checkedInHacker(
      teamId,
      `https://github.com/${login}`,
      new Date("2026-11-20T22:00:00Z"),
    );
    const mate = await checkedInHacker(
      teamId,
      "https://github.com/nobody",
      new Date("2026-11-20T22:05:00Z"),
    );
    const [item] = await db
      .insert(scavengerHuntItems)
      .values({
        name: `Lunch ${faker.string.alphanumeric(8)}`,
        type: "meal",
        points: 5,
        startsAt: new Date(),
        endsAt: new Date(),
      })
      .returning();
    await db
      .insert(scavengerHuntScans)
      .values({ userId: alice, scannerId: mate, itemId: item!.id });

    const list = await organizer.wrapped.hackers();
    expect(list.find((h) => h.id === alice)?.flags).toEqual([]);
    expect(list.find((h) => h.id === mate)?.flags).toEqual([
      "no_commits",
      "no_scans",
    ]);

    const detail = await organizer.wrapped.hacker({ userId: alice });
    expect(detail.scavenger.scans).toMatchObject([
      { itemId: CHECK_IN_ITEM_ID },
      { type: "meal", activityType: "attendance", points: 5 },
    ]);
    expect(detail.team).toMatchObject({
      name: "Horse Finder",
      tracks: ["General"],
      sponsorPicks: [{ sponsor: sponsor!.name, place: 2 }],
      teammates: [{ id: mate, checkedIn: true }],
    });
    expect(detail.profile.checkInOrder).toBeLessThan(
      (await organizer.wrapped.hacker({ userId: mate })).profile.checkInOrder,
    );
    expect(detail.github).toMatchObject({
      teamCommits: 4,
      myRank: 1,
      mine: [
        { sha: "s1", message: "s1" },
        { sha: "s4", message: "s4" },
      ],
    });
    expect(detail.github?.contributors).toContainEqual({
      key: login.toLowerCase(),
      who: login,
      commits: 2,
    });
  });

  test("mine returns only what the slides show", async () => {
    const teamId = faker.string.alphanumeric(12);
    const login = `cara-${faker.string.alphanumeric(6)}`;
    await db.insert(teams).values({
      id: teamId,
      name: "Own Wrapped",
      joinCode: faker.string.alphanumeric(6),
      submissionStatus: "submitted",
      submittedAt: new Date("2026-11-22T13:00:00Z"),
      importFlags: [{ reason: "incorrect_team_size", matched: 1 }],
      commitLog: [commit(login, "s1"), commit("dependabot[bot]", "s2")],
    });
    const [sponsor] = await db
      .insert(sponsorJudgingSponsors)
      .values({ name: `Secret ${faker.string.alphanumeric(8)}` })
      .returning();
    await db
      .insert(sponsorFinalPicks)
      .values({ sponsorId: sponsor!.id, teamIds: [teamId] });
    const me = await checkedInHacker(teamId, login, new Date());
    const mate = await checkedInHacker(teamId, "mate", new Date());
    await db
      .update(applications)
      .set({ firstName: null, lastName: null })
      .where(eq(applications.userId, mate));
    await db.update(users).set({ name: null }).where(eq(users.id, mate));
    const people = await db.query.users.findMany({
      where: eq(users.teamId, teamId),
    });

    const session = await mockSession(db);
    session.user.id = me;
    const hacker = createCaller(createInnerTRPCContext({ session }));
    expect(await hacker.wrapped.checkedIn()).toBe(true);
    const mine = await hacker.wrapped.mine();

    expect(Object.keys(mine).sort()).toEqual([
      "profile",
      "project",
      "scavenger",
    ]);
    expect(Object.keys(mine.profile).sort()).toEqual([
      "checkInOrder",
      "firstName",
      "horseId",
      "signedInAt",
    ]);
    expect(Object.keys(mine.scavenger).sort()).toEqual([
      "earned",
      "prizes",
      "scans",
    ]);
    expect(Object.keys(mine.project!).sort()).toEqual([
      "mine",
      "name",
      "teamCommits",
      "techStack",
      "tracks",
    ]);
    expect(mine.project).toMatchObject({
      name: "Own Wrapped",
      // The bot's commit is not the team's.
      teamCommits: 1,
      mine: { commits: 1, rank: 1 },
    });
    // The check-in is not a scavenger hunt event.
    expect(mine.scavenger.scans).toEqual([]);

    const body = JSON.stringify(mine);
    for (const secret of [
      ...people.flatMap((p) => [p.id, p.email, p.hackerId ?? p.id]),
      teamId,
      sponsor!.name,
      "incorrect_team_size",
      "dependabot",
    ])
      expect(body).not.toContain(secret);

    // Organizers see a teammate with no name, but not their email in its place.
    const detail = await organizer.wrapped.hacker({ userId: me });
    expect(detail.team?.teammates).toMatchObject([
      { id: mate, name: "No name" },
    ]);
  });

  test("mine leaves out a draft project and unmatched commits", async () => {
    const teamId = faker.string.alphanumeric(12);
    await db.insert(teams).values({
      id: teamId,
      name: "Half Done",
      joinCode: faker.string.alphanumeric(6),
      commitLog: [commit("someone", "s1")],
    });
    const me = await checkedInHacker(teamId, "", new Date());
    const session = await mockSession(db);
    session.user.id = me;
    const hacker = createCaller(createInnerTRPCContext({ session }));

    expect((await hacker.wrapped.mine()).project).toBeNull();
    await db
      .update(teams)
      .set({ submissionStatus: "submitted" })
      .where(eq(teams.id, teamId));
    expect((await hacker.wrapped.mine()).project).toMatchObject({
      name: "Half Done",
      teamCommits: 1,
      mine: null,
    });
  });

  test("commit rank counts the team's hackers only, and needs all their usernames", async () => {
    const teamId = faker.string.alphanumeric(12);
    await db.insert(teams).values({
      id: teamId,
      name: "Ranked",
      joinCode: faker.string.alphanumeric(6),
      commitLog: [
        commit("dan", "s1"),
        ...["s2", "s3"].map((s) => commit("dependabot[bot]", s)),
        ...["s4", "s5"].map((s) => commit("outsider", s)),
        ...["s6", "s7", "s8"].map((s) => commit("erin", s)),
      ],
    });
    const dan = await checkedInHacker(teamId, "dan", new Date());
    const erin = await checkedInHacker(teamId, "erin", new Date());
    const rank = async (userId: string) =>
      (await organizer.wrapped.hacker({ userId })).github?.myRank;
    expect(await rank(dan)).toBe(2);
    expect(await rank(erin)).toBe(1);

    const fay = await checkedInHacker(teamId, "", new Date());
    expect(await rank(dan)).toBeNull();

    // On their own there is nobody to rank against.
    for (const id of [erin, fay])
      await db.update(users).set({ teamId: null }).where(eq(users.id, id));
    expect(await rank(dan)).toBeNull();
  });

  test("only hackers count as checked in, by scan or by manual sign-in", async () => {
    const early = await checkedInHacker(
      null,
      "",
      new Date("2020-01-01T10:00:00Z"),
    );
    const organizerId = await checkedInHacker(
      null,
      "",
      new Date("2020-01-01T09:00:00Z"),
    );
    const sponsorId = await checkedInHacker(
      null,
      "",
      new Date("2020-01-01T09:30:00Z"),
    );
    await db
      .update(users)
      .set({ type: "organizer" })
      .where(eq(users.id, organizerId));
    await db
      .update(users)
      .set({ type: "sponsor" })
      .where(eq(users.id, sponsorId));
    const manual = await mockSession(db);
    await db.insert(dayOfRegistrations).values({
      userId: manual.user.id,
      approved: true,
      signedInAt: new Date("2020-01-01T11:00:00Z"),
    });
    // Approved but never signed in.
    const absent = await mockSession(db);
    await db
      .insert(dayOfRegistrations)
      .values({ userId: absent.user.id, approved: true });

    const list = await organizer.wrapped.hackers();
    const ids = list.map((h) => h.id);
    expect(ids).toEqual(expect.arrayContaining([early, manual.user.id]));
    for (const id of [organizerId, sponsorId, absent.user.id])
      expect(ids).not.toContain(id);

    const first = await organizer.wrapped.hacker({ userId: early });
    expect(first.profile.checkInOrder).toBe(1);
    expect(first.scavenger.outOf).toBe(list.length);
    const second = await organizer.wrapped.hacker({ userId: manual.user.id });
    expect(second.profile.checkInOrder).toBe(2);
    expect(second.profile.signedInAt).toEqual(new Date("2020-01-01T11:00:00Z"));

    // The earlier of the two wins.
    await db.insert(dayOfRegistrations).values({
      userId: early,
      approved: true,
      signedInAt: new Date("2020-01-01T08:00:00Z"),
    });
    expect(
      (await organizer.wrapped.hacker({ userId: early })).profile.signedInAt,
    ).toEqual(new Date("2020-01-01T08:00:00Z"));

    await expect(
      organizer.wrapped.hacker({ userId: sponsorId }),
    ).rejects.toThrow("NOT_FOUND");
  });

  test("mine is NOT_FOUND for a hacker who did not check in", async () => {
    const hacker = createCaller(
      createInnerTRPCContext({ session: await mockSession(db) }),
    );
    expect(await hacker.wrapped.checkedIn()).toBe(false);
    await expect(hacker.wrapped.mine()).rejects.toThrow("NOT_FOUND");
  });
});
