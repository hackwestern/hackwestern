import { describe, expect, test } from "vitest";
import { faker } from "@faker-js/faker";
import { eq } from "drizzle-orm";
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

async function checkedInHacker(teamId: string | null, github: string) {
  const { user } = await mockSession(db);
  await db.update(users).set({ teamId }).where(eq(users.id, user.id));
  await db.insert(applications).values({
    ...ApplicationSeeder.createRandomWithoutUser(),
    userId: user.id,
    githubLink: github,
  });
  await db
    .insert(dayOfRegistrations)
    .values({ userId: user.id, signedInAt: new Date(), approved: true });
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

    const alice = await checkedInHacker(teamId, `https://github.com/${login}`);
    const mate = await checkedInHacker(teamId, "https://github.com/nobody");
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
      { type: "meal", activityType: "attendance", points: 5 },
    ]);
    expect(detail.team).toMatchObject({
      name: "Horse Finder",
      tracks: ["General"],
      sponsorPicks: [{ sponsor: sponsor!.name, place: 2 }],
      teammates: [{ id: mate, checkedIn: true }],
    });
    expect(detail.github).toMatchObject({
      teamCommits: 4,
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
});
