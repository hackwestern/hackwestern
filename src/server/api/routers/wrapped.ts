import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import {
  createTRPCRouter,
  protectedOrganizerProcedure,
  protectedProcedure,
} from "~/server/api/trpc";
import { db, extractRows } from "~/server/db";
import {
  applications,
  dayOfRegistrations,
  scavengerHuntItems,
  scavengerHuntRedemptions,
  scavengerHuntRewards,
  scavengerHuntScans,
  sponsorFinalPicks,
  sponsorJudgingSponsors,
  teamTracks,
  teams,
  users,
} from "~/server/db/schema";
import {
  CHECK_IN_ITEM_ID,
  commitHours,
  commitsBy,
  githubLogin,
  missingFlags,
  percentile,
  slideData,
} from "~/lib/wrapped";

// Every hacker who checked in, and when. Check-ins were tracked through a
// scavenger hunt check-in item; a manual sign-in counts too. Organizers and
// sponsors can scan items as well, so they are left out here.
export const checkIns = db
  .select({
    userId: users.id,
    signedInAt:
      sql<Date>`least(min(${scavengerHuntScans.createdAt}), min(${dayOfRegistrations.signedInAt}))`
        .mapWith(scavengerHuntScans.createdAt)
        .as("signed_in_at"),
  })
  .from(users)
  .leftJoin(
    scavengerHuntScans,
    and(
      eq(scavengerHuntScans.userId, users.id),
      eq(scavengerHuntScans.itemId, CHECK_IN_ITEM_ID),
    ),
  )
  .leftJoin(dayOfRegistrations, eq(dayOfRegistrations.userId, users.id))
  .where(
    and(
      eq(users.type, "hacker"),
      or(
        isNotNull(scavengerHuntScans.userId),
        isNotNull(dayOfRegistrations.signedInAt),
      ),
    ),
  )
  .groupBy(users.id)
  .as("check_ins");
const checkedIn = eq(checkIns.userId, users.id);

const displayName = (u: {
  firstName: string | null;
  lastName: string | null;
  name: string | null;
}) => {
  const full = [u.firstName, u.lastName].filter(Boolean).join(" ");
  return full !== "" ? full : u.name;
};

async function earnedOfCheckedIn(): Promise<number[]> {
  const rows = await db
    .select({ earned: users.scavengerHuntEarned })
    .from(users)
    .innerJoin(checkIns, checkedIn);
  return rows.map((r) => r.earned ?? 0);
}

/** All wrapped data for a hacker. */
export async function wrappedData(userId: string) {
  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      hackerId: users.hackerId,
      teamId: users.teamId,
      earned: users.scavengerHuntEarned,
      balance: users.scavengerHuntBalance,
      signedInAt: checkIns.signedInAt,
      firstName: applications.firstName,
      lastName: applications.lastName,
      school: applications.school,
      schoolOther: applications.schoolOther,
      yearOfStudy: applications.yearOfStudy,
      major: applications.major,
      githubLink: applications.githubLink,
      devpostLink: applications.devpostLink,
      linkedInLink: applications.linkedInLink,
      horseId: applications.horseId,
    })
    .from(users)
    .innerJoin(checkIns, checkedIn)
    .leftJoin(applications, eq(applications.userId, users.id))
    .where(eq(users.id, userId));
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });

  const [scans, redemptions, allEarned, team, [before]] = await Promise.all([
    db
      .select({
        itemId: scavengerHuntItems.id,
        name: scavengerHuntItems.name,
        type: scavengerHuntItems.type,
        activityType: scavengerHuntScans.activityType,
        points: sql<number>`case when ${scavengerHuntScans.activityType} = 'win' then coalesce(${scavengerHuntItems.winPoints}, 0) else ${scavengerHuntItems.points} end`,
        at: scavengerHuntScans.createdAt,
      })
      .from(scavengerHuntScans)
      .innerJoin(
        scavengerHuntItems,
        eq(scavengerHuntItems.id, scavengerHuntScans.itemId),
      )
      .where(eq(scavengerHuntScans.userId, row.id))
      .orderBy(asc(scavengerHuntScans.createdAt)),
    db
      .select({
        id: scavengerHuntRedemptions.id,
        name: scavengerHuntRewards.name,
        costPoints: scavengerHuntRedemptions.costPoints,
        at: scavengerHuntRedemptions.createdAt,
      })
      .from(scavengerHuntRedemptions)
      .innerJoin(
        scavengerHuntRewards,
        eq(scavengerHuntRewards.id, scavengerHuntRedemptions.rewardId),
      )
      .where(eq(scavengerHuntRedemptions.userId, row.id))
      .orderBy(asc(scavengerHuntRedemptions.createdAt)),
    earnedOfCheckedIn(),
    row.teamId
      ? db.query.teams.findFirst({ where: eq(teams.id, row.teamId) })
      : undefined,
    db
      .select({ n: count() })
      .from(checkIns)
      // Hackers who checked in in the same millisecond are ordered by id.
      .where(
        sql`${checkIns.signedInAt} < ${row.signedInAt.toISOString()} or (${checkIns.signedInAt} = ${row.signedInAt.toISOString()} and ${checkIns.userId} < ${row.id})`,
      ),
  ]);

  const earned = row.earned ?? 0;
  const login = githubLogin(row.githubLink);
  const scavenger = {
    earned,
    balance: row.balance ?? 0,
    percentile: percentile(earned, allEarned),
    rank: allEarned.filter((e) => e > earned).length + 1,
    outOf: allEarned.length,
    scans,
    redemptions,
  };
  const profile = {
    id: row.id,
    name: displayName(row) ?? row.email,
    firstName: row.firstName,
    email: row.email,
    hackerId: row.hackerId,
    signedInAt: row.signedInAt,
    checkInOrder: (before?.n ?? 0) + 1,
    horseId: row.horseId,
    school: row.schoolOther?.trim() ? row.schoolOther : row.school,
    yearOfStudy: row.yearOfStudy,
    major: row.major,
    githubLink: row.githubLink,
    githubLogin: login,
    devpostLink: row.devpostLink,
    linkedInLink: row.linkedInLink,
  };
  if (!team) return { profile, scavenger, team: null, github: null };

  const [teammates, tracks, picks] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        type: users.type,
        hackerId: users.hackerId,
        firstName: applications.firstName,
        lastName: applications.lastName,
        githubLink: applications.githubLink,
        signedInAt: checkIns.signedInAt,
      })
      .from(users)
      .leftJoin(applications, eq(applications.userId, users.id))
      .leftJoin(checkIns, checkedIn)
      .where(eq(users.teamId, team.id)),
    db
      .select({ track: teamTracks.track })
      .from(teamTracks)
      .where(eq(teamTracks.teamId, team.id)),
    db
      .select({
        sponsor: sponsorJudgingSponsors.name,
        teamIds: sponsorFinalPicks.teamIds,
      })
      .from(sponsorFinalPicks)
      .innerJoin(
        sponsorJudgingSponsors,
        eq(sponsorJudgingSponsors.id, sponsorFinalPicks.sponsorId),
      )
      .where(sql`${team.id} = any(${sponsorFinalPicks.teamIds})`),
  ]);

  const log = team.commitLog;
  let github = null;
  if (log) {
    // Keyed like commitsBy, so a commit with no account whose author
    // name is someone's login joins that person's row.
    const byAuthor = new Map<
      string,
      { who: string; linked: boolean; commits: number }
    >();
    for (const c of log) {
      const who = c.author?.login ?? c.commit.author.name;
      const row = byAuthor.get(who.toLowerCase()) ?? {
        who,
        linked: false,
        commits: 0,
      };
      if (c.author) {
        row.who = c.author.login;
        row.linked = true;
      }
      row.commits++;
      byAuthor.set(who.toLowerCase(), row);
    }
    const mine = commitsBy(log, login);
    const teamLogins = teammates
      .filter((t) => t.type === "hacker")
      .map((t) => githubLogin(t.githubLink));
    const contributors = [...byAuthor]
      .map(([key, r]) => ({
        key,
        who: r.linked ? r.who : `${r.who} (no account)`,
        commits: r.commits,
      }))
      .sort((a, b) => b.commits - a.commits);
    github = {
      teamCommits: log.filter((c) => !c.author?.login.endsWith("[bot]")).length,
      branches: [...new Set(log.flatMap((c) => c.branches))].sort(),
      contributors,
      // Rank by commits among the hackers on the team, not bots or outside
      // contributors. Unknown if a teammate's commits can't be matched, and
      // left out for a team of one.
      myRank:
        mine.length &&
        teamLogins.length > 1 &&
        teamLogins.every((l) => l !== null)
          ? teamLogins.filter((l) => commitsBy(log, l).length > mine.length)
              .length + 1
          : null,
      ...commitHours(mine.map((c) => c.commit.author.date)),
      mine: mine
        .map((c) => ({
          sha: c.sha,
          message: c.commit.message.split("\n")[0] ?? "",
          at: c.commit.author.date,
          branches: c.branches,
        }))
        .sort((a, b) => a.at.localeCompare(b.at)),
    };
  }

  return {
    profile,
    scavenger,
    team: {
      id: team.id,
      name: team.name,
      submissionStatus: team.submissionStatus,
      submittedAt: team.submittedAt,
      devpostUrl: team.devpostUrl,
      githubUrl: team.githubUrl,
      commitLogPulled: log !== null,
      techStack: team.techStack ?? [],
      memberDevpostUsernames: team.memberDevpostUsernames ?? [],
      importFlags: team.importFlags ?? [],
      tracks: tracks.map((t) => t.track),
      sponsorPicks: picks.map((p) => ({
        sponsor: p.sponsor,
        place: p.teamIds.indexOf(team.id) + 1,
      })),
      teammates: teammates
        .filter((t) => t.id !== row.id)
        .map((t) => ({
          id: t.id,
          name: displayName(t) ?? "No name",
          hackerId: t.hackerId,
          checkedIn: !!t.signedInAt,
        })),
    },
    github,
  };
}

export const wrappedRouter = createTRPCRouter({
  // Every checked-in hacker, with what wrapped data is missing for them
  hackers: protectedOrganizerProcedure.query(async () => {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        hackerId: users.hackerId,
        teamId: users.teamId,
        earned: users.scavengerHuntEarned,
        hasApplication: sql<boolean>`${applications.userId} is not null`,
        firstName: applications.firstName,
        lastName: applications.lastName,
        githubLink: applications.githubLink,
      })
      .from(users)
      .innerJoin(checkIns, checkedIn)
      .leftJoin(applications, eq(applications.userId, users.id));

    const ids = rows.map((r) => r.id);
    const teamIds = [
      ...new Set(rows.flatMap((r) => (r.teamId ? [r.teamId] : []))),
    ];
    const [teamRows, commitRows, scanRows] = await Promise.all([
      teamIds.length
        ? db
            .select({
              id: teams.id,
              name: teams.name,
              submissionStatus: teams.submissionStatus,
              githubUrl: teams.githubUrl,
              devpostUrl: teams.devpostUrl,
              commitLogPulled: sql<boolean>`${teams.commitLog} is not null`,
            })
            .from(teams)
            .where(inArray(teams.id, teamIds))
        : [],
      // Commits per team and author, keyed the same way as commitsBy.
      teamIds.length
        ? db.execute(sql`
            select t.id as team_id,
              lower(case when jsonb_typeof(c->'author') = 'object'
                then c->'author'->>'login'
                else c->'commit'->'author'->>'name' end) as who,
              count(*)::int as n
            from ${teams} t, jsonb_array_elements(t.commit_log) c
            where t.id in (${sql.join(
              teamIds.map((id) => sql`${id}`),
              sql`, `,
            )})
            group by 1, 2`)
        : [],
      ids.length
        ? db
            .select({ userId: scavengerHuntScans.userId, n: count() })
            .from(scavengerHuntScans)
            .where(
              and(
                inArray(scavengerHuntScans.userId, ids),
                ne(scavengerHuntScans.itemId, CHECK_IN_ITEM_ID),
              ),
            )
            .groupBy(scavengerHuntScans.userId)
        : [],
    ]);
    const teamById = new Map(teamRows.map((t) => [t.id, t]));
    const scansByUser = new Map(scanRows.map((s) => [s.userId, s.n]));
    const commitCount = new Map(
      extractRows<{ team_id: string; who: string | null; n: number }>(
        commitRows,
      ).map((c) => [`${c.team_id}:${c.who}`, c.n]),
    );
    const allEarned = rows.map((r) => r.earned ?? 0);

    return rows
      .map((r) => {
        const team = r.teamId ? teamById.get(r.teamId) : undefined;
        const login = githubLogin(r.githubLink);
        return {
          id: r.id,
          name: displayName(r) ?? r.email,
          email: r.email,
          hackerId: r.hackerId,
          teamName: team?.name ?? null,
          earned: r.earned ?? 0,
          percentile: percentile(r.earned ?? 0, allEarned),
          flags: missingFlags({
            hasApplication: r.hasApplication,
            githubLogin: login,
            scans: scansByUser.get(r.id) ?? 0,
            myCommits:
              team && login
                ? (commitCount.get(`${team.id}:${login.toLowerCase()}`) ?? 0)
                : 0,
            team: team ?? null,
          }),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }),

  // All wrapped data for a specific hacker
  hacker: protectedOrganizerProcedure
    .input(z.object({ userId: z.string() }))
    .query(({ input }) => wrappedData(input.userId)),

  // Whether the signed-in hacker checked in, so has a wrapped.
  checkedIn: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await db
      .select({ userId: checkIns.userId })
      .from(checkIns)
      .where(eq(checkIns.userId, ctx.session.user.id));
    return !!row;
  }),

  // The signed-in hacker's own wrapped: only what the slides show.
  mine: protectedProcedure.query(async ({ ctx }) =>
    slideData(await wrappedData(ctx.session.user.id)),
  ),
});
