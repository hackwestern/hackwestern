import { type LoggedCommit } from "~/utils/github";
import { formatEventTime } from "~/lib/date";
import { type wrappedData } from "~/server/api/routers/wrapped";

export const MISSING_FLAGS = {
  no_application: "No application",
  no_team: "No team",
  not_submitted: "Team didn't submit",
  no_github_url: "Team has no Github URL",
  log_not_pulled: "Commit log not pulled",
  no_github_username: "No Github username",
  no_commits: "No commits by this hacker",
  no_devpost_url: "Team has no Devpost URL",
  no_scans: "No scavenger hunt scans",
} as const;

export type MissingFlag = keyof typeof MISSING_FLAGS;

export const CHECK_IN_ITEM_ID = 1;

export const ITEM_TYPE_LABELS = {
  meal: "Meals",
  workshop: "Workshops",
  sponsor_workshop: "Workshops",
  activity: "Activities",
  bonus: "Bonus",
} as const;

/** The Github login in an application's Github link, or null. */
export function githubLogin(link: string | null | undefined): string | null {
  const value = link?.trim();
  if (!value) return null;
  // A pasted URL is saved after a second github.com/ prefix, so use the last one.
  const at = value.toLowerCase().lastIndexOf("github.com/");
  if (at >= 0) {
    const login = /^@?([A-Za-z0-9-]+)/.exec(value.slice(at + 11))?.[1];
    return login ?? null;
  }
  const bare = value.replace(/^@/, "");
  return /^[A-Za-z0-9-]+$/.test(bare) ? bare : null;
}

/**
 * The commits whose Github account is `login` (case does not matter). A commit
 * with no Github account matches when its git author name is `login`.
 * Only the main author is read, so a hacker's commit co-authored by
 * Claude, Codex, Copilot etc. counts fully for the hacker, and a commit where
 * the hacker is only a co-author does not count for them.
 */
export function commitsBy(
  log: LoggedCommit[],
  login: string | null,
): LoggedCommit[] {
  if (!login) return [];
  const l = login.toLowerCase();
  return log.filter((c) =>
    c.author
      ? c.author.login.toLowerCase() === l
      : c.commit.author.name.toLowerCase() === l,
  );
}

// Night owl runs 11pm to 5am event time.
const NIGHT_START_HOUR = 23;
const NIGHT_END_HOUR = 5;

const torontoHour = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Toronto",
  hourCycle: "h23",
  hour: "2-digit",
});

/** Commits per hour of the day (event time), night owl count and peak hour. */
export function commitHours(dates: string[]): {
  hourHistogram: number[];
  nightOwlCommits: number;
  schedule: "Night owl" | "9-to-5" | null;
  peakHour: number | null;
} {
  const hourHistogram = Array.from({ length: 24 }, () => 0);
  for (const d of dates) {
    const at = new Date(d);
    if (Number.isNaN(at.getTime())) continue;
    hourHistogram[Number(torontoHour.format(at))]! += 1;
  }
  const nightOwlCommits = hourHistogram.reduce(
    (sum, n, hour) =>
      hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR ? sum + n : sum,
    0,
  );
  const busiest = Math.max(...hourHistogram);
  const total = hourHistogram.reduce((sum, n) => sum + n, 0);
  return {
    hourHistogram,
    nightOwlCommits,
    // Night owl when more than half of their commits are in the night window.
    schedule:
      total === 0 ? null : nightOwlCommits * 2 > total ? "Night owl" : "9-to-5",
    peakHour: busiest === 0 ? null : hourHistogram.indexOf(busiest),
  };
}

export function mostScansDay(
  dates: Date[],
): { day: string; count: number } | null {
  const byDay = new Map<string, number>();
  for (const d of dates) {
    const day = formatEventTime(d, { weekday: "long" });
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  let best: { day: string; count: number } | null = null;
  for (const [day, count] of byDay)
    if (!best || count > best.count) best = { day, count };
  return best;
}

/** The percent of `all` that is less than `value`, rounded down. */
export function percentile(value: number, all: number[]): number {
  if (all.length === 0) return 0;
  const below = all.filter((v) => v < value).length;
  return Math.floor((100 * below) / all.length);
}

export function missingFlags(h: {
  hasApplication: boolean;
  githubLogin: string | null;
  scans: number;
  myCommits: number;
  team: {
    submissionStatus: "draft" | "submitted" | "late";
    githubUrl: string | null;
    devpostUrl: string | null;
    commitLogPulled: boolean;
  } | null;
}): MissingFlag[] {
  const flags: MissingFlag[] = [];
  if (!h.hasApplication) flags.push("no_application");
  if (!h.githubLogin) flags.push("no_github_username");
  if (!h.team) {
    flags.push("no_team");
  } else if (h.team.submissionStatus === "draft") {
    flags.push("not_submitted");
  } else {
    if (!h.team.devpostUrl) flags.push("no_devpost_url");
    if (!h.team.githubUrl) flags.push("no_github_url");
    else if (!h.team.commitLogPulled) flags.push("log_not_pulled");
    else if (h.githubLogin && h.myCommits === 0) flags.push("no_commits");
  }
  if (h.scans === 0) flags.push("no_scans");
  return flags;
}

/**
 * The part of a hacker's wrapped that the slides and the share card show. All
 * a hacker's browser or the email render page gets: the rest (emails, ids,
 * teammates, judging, cheat-check flags) is for organizers.
 */
export function slideData({
  profile,
  scavenger,
  team,
  github,
}: Awaited<ReturnType<typeof wrappedData>>) {
  const submitted = team && team.submissionStatus !== "draft" ? team : null;
  return {
    profile: {
      firstName: profile.firstName,
      signedInAt: profile.signedInAt,
      checkInOrder: profile.checkInOrder,
      horseId: profile.horseId,
    },
    scavenger: {
      earned: scavenger.earned,
      scans: scavenger.scans
        .filter((s) => s.itemId !== CHECK_IN_ITEM_ID)
        .map(({ name, type, points, at }) => ({ name, type, points, at })),
      // Biggest first.
      prizes: [...scavenger.redemptions]
        .sort((a, b) => b.costPoints - a.costPoints)
        .map((r) => r.name),
    },
    project: submitted && {
      name: submitted.name,
      tracks: submitted.tracks,
      techStack: submitted.techStack,
      teamCommits: github?.teamCommits ?? null,
      // No commits matched usually means a missing or different Github
      // username, so show nothing instead of "0 commits".
      mine: github?.mine.length
        ? {
            commits: github.mine.length,
            rank: github.myRank,
            peakHour: github.peakHour,
            hourHistogram: github.hourHistogram,
          }
        : null,
    },
  };
}

export type SlideData = ReturnType<typeof slideData>;
