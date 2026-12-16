import { describe, expect, test } from "vitest";
import { type LoggedCommit } from "~/utils/github";
import {
  commitHours,
  commitsBy,
  githubLogin,
  missingFlags,
  mostScansDay,
  percentile,
} from "./wrapped";

const commit = (login: string | null): LoggedCommit => ({
  sha: Math.random().toString(),
  commit: { author: { name: "x", date: "2026-11-22T00:00:00Z" }, message: "m" },
  author: login ? { login } : null,
  branches: ["main"],
});

const submitted = {
  submissionStatus: "submitted" as const,
  githubUrl: "https://github.com/a/b",
  devpostUrl: "https://devpost.com/software/b",
  commitLogPulled: true,
};
const base = {
  hasApplication: true,
  githubLogin: "alice",
  scans: 3,
  myCommits: 2,
  team: submitted,
};

describe("githubLogin", () => {
  test("reads the login from a link or a bare username", () => {
    expect(githubLogin("https://github.com/Alice-1")).toBe("Alice-1");
    expect(githubLogin("github.com/alice/")).toBe("alice");
    expect(githubLogin("alice")).toBe("alice");
    expect(githubLogin("https://github.com/https://github.com/bob")).toBe(
      "bob",
    );
    expect(githubLogin("https://github.com/github.com/bob/")).toBe("bob");
    expect(githubLogin("https://github.com/@bob")).toBe("bob");
    expect(githubLogin("@bob")).toBe("bob");
    expect(githubLogin("")).toBeNull();
    expect(githubLogin("https://example.com/alice")).toBeNull();
  });
});

describe("commitsBy", () => {
  test("matches the login without case and skips commits with no account", () => {
    const log = [commit("Alice"), commit("bob"), commit(null)];
    expect(commitsBy(log, "alice")).toHaveLength(1);
    expect(commitsBy(log, null)).toHaveLength(0);
  });
  test("a commit with no account matches on the git author name", () => {
    const noAccount = {
      ...commit(null),
      commit: {
        ...commit(null).commit,
        author: { name: "Alice", date: "2026-11-22T00:00:00Z" },
      },
    };
    expect(commitsBy([noAccount], "alice")).toHaveLength(1);
  });
});

describe("commitHours", () => {
  test("counts by Toronto hour, night owl and peak hour", () => {
    const r = commitHours([
      "2026-11-22T05:30:00Z", // 12:30am Toronto
      "2026-11-22T05:45:00Z", // 12:45am
      "2026-11-22T19:00:00Z", // 2pm
      "not a date",
    ]);
    expect(r.hourHistogram[0]).toBe(2);
    expect(r.hourHistogram[14]).toBe(1);
    expect(r.nightOwlCommits).toBe(2);
    expect(r.schedule).toBe("Night owl");
    expect(r.peakHour).toBe(0);
    expect(commitHours([]).peakHour).toBeNull();
    expect(commitHours([]).schedule).toBeNull();
    // Exactly half is not more than half.
    expect(
      commitHours(["2026-11-22T05:30:00Z", "2026-11-22T19:00:00Z"]).schedule,
    ).toBe("9-to-5");
  });
});

describe("percentile", () => {
  test("is the percent of values below", () => {
    expect(percentile(10, [0, 5, 10, 20])).toBe(50);
    expect(percentile(0, [0, 0])).toBe(0);
    expect(percentile(5, [])).toBe(0);
  });
});

describe("missingFlags", () => {
  test("nothing missing", () => {
    expect(missingFlags(base)).toEqual([]);
  });
  test("no team", () => {
    expect(missingFlags({ ...base, team: null })).toEqual(["no_team"]);
  });
  test("draft team skips the submission checks", () => {
    expect(
      missingFlags({
        ...base,
        team: { ...submitted, submissionStatus: "draft", githubUrl: null },
      }),
    ).toEqual(["not_submitted"]);
  });
  test("log not pulled, then no commits", () => {
    expect(
      missingFlags({ ...base, team: { ...submitted, commitLogPulled: false } }),
    ).toEqual(["log_not_pulled"]);
    expect(missingFlags({ ...base, myCommits: 0 })).toEqual(["no_commits"]);
  });
  test("no Github username does not also flag no commits", () => {
    expect(missingFlags({ ...base, githubLogin: null, myCommits: 0 })).toEqual([
      "no_github_username",
    ]);
  });
  test("other gaps", () => {
    expect(
      missingFlags({
        ...base,
        hasApplication: false,
        scans: 0,
        team: { ...submitted, devpostUrl: null, githubUrl: null },
      }),
    ).toEqual([
      "no_application",
      "no_devpost_url",
      "no_github_url",
      "no_scans",
    ]);
  });
});

describe("mostScansDay", () => {
  test("count by EST weekday", () => {
    expect(
      mostScansDay([
        new Date("2026-11-22T02:00:00Z"),
        new Date("2026-11-21T18:00:00Z"),
        new Date("2026-11-22T18:00:00Z"),
      ]),
    ).toEqual({ day: "Saturday", count: 2 });
    expect(mostScansDay([])).toBeNull();
  });
});
