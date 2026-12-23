import { Fragment, type ReactNode } from "react";
import { api } from "~/utils/api";
import {
  CHECK_IN_ITEM_ID,
  ITEM_TYPE_LABELS,
  MISSING_FLAGS,
  type MissingFlag,
} from "~/lib/wrapped";

const fmt = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleString("en-CA", {
        timeZone: "America/Toronto",
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

const ordinalRules = new Intl.PluralRules("en", { type: "ordinal" });
const ORDINAL_SUFFIX = {
  one: "st",
  two: "nd",
  few: "rd",
  other: "th",
} as const;
export const ordinal = (n: number) =>
  `${n}${ORDINAL_SUFFIX[ordinalRules.select(n) as keyof typeof ORDINAL_SUFFIX] ?? "th"}`;

export const hourLabel = (h: number) =>
  `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-white p-5 shadow-[0_2px_12px_rgba(11,34,56,0.08)]">
      <h2 className="m-0 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-[110px] flex-col gap-1 rounded-lg bg-[#f4f6fa] px-4 py-3">
      <span className="text-xs text-[#4a5d73]">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function Chip({
  children,
  tone = "plain",
}: {
  children: ReactNode;
  tone?: "plain" | "warn";
}) {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
        tone === "warn"
          ? "bg-[#fff4e0] text-[#8a5a00]"
          : "bg-[#eef1f6] text-[#0b2238]"
      }`}
    >
      {children}
    </span>
  );
}

function ExtLink({
  href,
  children,
}: {
  href: string | null | undefined;
  children: ReactNode;
}) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-sm text-[#2357a6] underline"
    >
      {children}
    </a>
  );
}

export function WrappedHacker({
  userId,
  flags,
  onSelect,
}: {
  userId: string;
  flags: MissingFlag[];
  onSelect: (userId: string) => void;
}) {
  const q = api.wrapped.hacker.useQuery({ userId });
  if (q.isLoading) return <p className="text-[#4a5d73]">Loading…</p>;
  if (!q.data)
    return <p className="text-[#4a5d73]">Could not load this hacker.</p>;
  const { profile, scavenger, team, github } = q.data;

  const attended = new Map<string, number>();
  let wins = 0;
  for (const s of scavenger.scans) {
    if (s.itemId === CHECK_IN_ITEM_ID) continue;
    if (s.activityType === "win") wins++;
    else {
      const label = ITEM_TYPE_LABELS[s.type];
      attended.set(label, (attended.get(label) ?? 0) + 1);
    }
  }
  const mine = github?.mine ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card title={profile.name}>
        <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-sm">
          {(
            [
              ["Email", profile.email],
              ["School", profile.school],
              ["Year", profile.yearOfStudy],
              ["Major", profile.major],
              ["Checked in", profile.signedInAt && fmt(profile.signedInAt)],
            ] as const
          ).map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-[#4a5d73]">{label}:</dt>
              <dd className="m-0">{value ?? "—"}</dd>
            </Fragment>
          ))}
        </dl>
        <div className="flex flex-wrap gap-3">
          <ExtLink href={profile.githubLink}>Github</ExtLink>
          <ExtLink href={profile.devpostLink}>Devpost</ExtLink>
          <ExtLink href={profile.linkedInLink}>LinkedIn</ExtLink>
        </div>
        {flags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {flags.map((f) => (
              <Chip key={f} tone="warn">
                {MISSING_FLAGS[f]}
              </Chip>
            ))}
          </div>
        )}
      </Card>

      <Card title="Scavenger hunt">
        <div className="flex flex-wrap gap-3">
          <Stat label="Points earned" value={scavenger.earned} />
          <Stat label="Balance left" value={scavenger.balance} />
          <Stat label="Percentile" value={ordinal(scavenger.percentile)} />
          <Stat
            label="Rank"
            value={`#${scavenger.rank} of ${scavenger.outOf}`}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          {[...new Set(Object.values(ITEM_TYPE_LABELS))].map((label) => (
            <Stat key={label} label={label} value={attended.get(label) ?? 0} />
          ))}
          <Stat label="Wins" value={wins} />
        </div>
        {scavenger.scans.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-[#4a5d73]">
              <tr>
                <th className="py-1 font-medium">Time</th>
                <th className="py-1 font-medium">Item</th>
                <th className="py-1 font-medium">Type</th>
                <th className="py-1 text-right font-medium">Points</th>
              </tr>
            </thead>
            <tbody>
              {scavenger.scans.map((s) => (
                <tr
                  key={`${s.itemId}-${s.activityType}`}
                  className="border-t border-[#eef1f6]"
                >
                  <td className="py-1.5 tabular-nums">{fmt(s.at)}</td>
                  <td className="py-1.5">{s.name}</td>
                  <td className="py-1.5">
                    {ITEM_TYPE_LABELS[s.type]}
                    {s.activityType === "win" && " (win)"}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{s.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {scavenger.redemptions.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-base font-semibold">Rewards redeemed</h3>
            {scavenger.redemptions.map((r) => (
              <span key={r.id} className="text-sm">
                {r.name} · {r.costPoints} points · {fmt(r.at)}
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card title="Team">
        {!team ? (
          <p className="m-0 text-[#4a5d73]">Not on a team.</p>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-lg font-semibold">{team.name}</span>
              <span className="text-sm text-[#4a5d73]">
                {team.submissionStatus === "draft"
                  ? "Not submitted"
                  : `${team.submissionStatus === "late" ? "Submitted late" : "Submitted"} ${fmt(team.submittedAt)}`}
              </span>
              <div className="flex flex-wrap gap-3">
                <ExtLink href={team.devpostUrl}>Devpost project</ExtLink>
                <ExtLink href={team.githubUrl}>Github repo</ExtLink>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">Teammates</h3>
              {team.teammates.length === 0 ? (
                <span className="text-sm text-[#4a5d73]">Solo</span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {team.teammates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!t.checkedIn}
                      onClick={() => onSelect(t.id)}
                      className="rounded-lg border border-[#dfe5ee] bg-white px-3 py-1.5 text-left text-sm hover:bg-[#f4f6fa] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white"
                    >
                      {t.name}
                      {!t.checkedIn && (
                        <span className="text-[#8a5a00]">
                          {" "}
                          · not checked in
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">Tracks entered</h3>
              <div className="flex flex-wrap gap-2">
                {team.tracks.length === 0 ? (
                  <span className="text-sm text-[#4a5d73]">None</span>
                ) : (
                  team.tracks.map((t) => <Chip key={t}>{t}</Chip>)
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">Sponsor picks</h3>
              <div className="flex flex-wrap gap-2">
                {team.sponsorPicks.length === 0 ? (
                  <span className="text-sm text-[#4a5d73]">None</span>
                ) : (
                  team.sponsorPicks.map((p) => (
                    <Chip key={p.sponsor}>
                      #{p.place} for {p.sponsor}
                    </Chip>
                  ))
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">Tech stack</h3>
              <div className="flex flex-wrap gap-2">
                {team.techStack.length === 0 ? (
                  <span className="text-sm text-[#4a5d73]">None</span>
                ) : (
                  team.techStack.map((t) => <Chip key={t}>{t}</Chip>)
                )}
              </div>
            </div>
            {team.importFlags.length > 0 && (
              <div className="flex flex-col gap-1">
                <h3 className="m-0 text-base font-semibold">
                  Devpost import notes
                </h3>
                {team.importFlags.map((f, i) => (
                  <span key={i} className="text-sm text-[#8a5a00]">
                    {f.reason === "duplicate"
                      ? `${f.name ?? f.rawId} is also on ${f.otherProjects.join(", ")}`
                      : f.reason === "not_hacker"
                        ? `Not matched to a hacker: ${f.members.join(", ")}`
                        : `${f.matched} hackers matched (more than 4)`}
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      <Card title="Github">
        {!team?.githubUrl ? (
          <p className="m-0 text-[#4a5d73]">No Github repo.</p>
        ) : !github ? (
          <p className="m-0 text-[#4a5d73]">Commit log not pulled.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <Stat label="Commits" value={mine.length} />
              <Stat label="Branches" value={github.branches.length} />
              <Stat label="First commit" value={fmt(mine[0]?.at)} />
              <Stat label="Last commit" value={fmt(mine.at(-1)?.at)} />
              <Stat
                label="Night owl or 9-to-5"
                value={github.schedule ?? "—"}
              />
              <Stat
                label="Peak hour"
                value={
                  github.peakHour === null ? "—" : hourLabel(github.peakHour)
                }
              />
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">
                Their commits by hour of day
              </h3>
              <div className="flex h-32 items-end gap-1">
                {github.hourHistogram.map((n, hour) => (
                  <div
                    key={hour}
                    title={`${hourLabel(hour)}: ${n} commits`}
                    className="flex h-full flex-1 flex-col justify-end"
                  >
                    <div
                      className={`rounded-t ${hour === github.peakHour ? "bg-[#0b2238]" : "bg-[#9fb2cc]"}`}
                      style={{
                        height: `${(100 * n) / Math.max(1, ...github.hourHistogram)}%`,
                        minHeight: n > 0 ? 2 : 0,
                      }}
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-1 text-[10px] tabular-nums text-[#4a5d73]">
                {github.hourHistogram.map((_, hour) => (
                  <span key={hour} className="flex-1 text-center">
                    {hour % 3 === 0 ? hourLabel(hour) : ""}
                  </span>
                ))}
              </div>
            </div>
            {!profile.githubLogin && (
              <span className="text-sm text-[#8a5a00]">
                No Github username on their application, so their commits
                can&apos;t be matched.
              </span>
            )}
            <div className="flex flex-col gap-1">
              <h3 className="m-0 text-base font-semibold">
                Team commit leaderboard
              </h3>
              {github.contributors.map((c) => (
                <span
                  key={c.key}
                  className={`text-sm ${
                    c.key === profile.githubLogin?.toLowerCase()
                      ? "font-semibold"
                      : ""
                  }`}
                >
                  {c.who}: {c.commits}
                </span>
              ))}
            </div>
            {mine.length > 0 && (
              <div className="flex max-h-[360px] flex-col gap-1 overflow-auto">
                <h3 className="m-0 text-base font-semibold">Commit history</h3>
                {mine.map((c) => (
                  <span key={c.sha} className="text-sm">
                    <span className="tabular-nums text-[#4a5d73]">
                      {fmt(c.at)}
                    </span>{" "}
                    {c.message}
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
