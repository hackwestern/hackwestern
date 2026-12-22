import { useMemo, useState } from "react";
import { useRouter } from "next/router";
import SEO from "~/components/seo";
import { InternalPage } from "~/components/internals/page-shell";
import { WrappedHacker } from "~/components/internals/wrapped-hacker-data";
import { WrappedSlides } from "~/components/wrapped/shared-components";
import { MISSING_FLAGS, slideData, type MissingFlag } from "~/lib/wrapped";
import { api } from "~/utils/api";
import { authRedirectOrganizer } from "~/utils/redirect";

const tabClass = (on: boolean) =>
  `rounded-lg px-4 py-2 text-sm font-medium ${
    on
      ? "bg-[#0b2238] text-white"
      : "bg-white text-[#0b2238] hover:bg-[#f4f6fa]"
  }`;

function WrappedPreview({ userId }: { userId: string }) {
  const q = api.wrapped.hacker.useQuery({ userId });
  const [view, setView] = useState<"portal" | "email">("email");
  if (q.isLoading) return <p className="text-[#4a5d73]">Loading…</p>;
  if (!q.data)
    return <p className="text-[#4a5d73]">Could not load this hacker.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {(
          [
            ["email", "Email"],
            ["portal", "Portal"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            className={tabClass(view === v)}
            onClick={() => setView(v)}
          >
            {label}
          </button>
        ))}
      </div>
      <WrappedSlides
        data={slideData(q.data)}
        view={view}
        portalHref="/live?wrapped=1"
        showAttachment
      />
    </div>
  );
}

export default function WrappedDashboard() {
  const router = useRouter();
  const hackers = api.wrapped.hackers.useQuery();
  const [search, setSearch] = useState("");
  const [flagFilter, setFlagFilter] = useState<MissingFlag | null>(null);

  const tab =
    router.query.tab === "missing" || router.query.tab === "preview"
      ? router.query.tab
      : "hackers";
  const list = useMemo(() => hackers.data ?? [], [hackers.data]);
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return list;
    return list.filter((h) =>
      [h.name, h.email, h.hackerId, h.teamName].some((v) =>
        v?.toLowerCase().includes(s),
      ),
    );
  }, [list, search]);

  const queryId =
    typeof router.query.hacker === "string" ? router.query.hacker : null;
  const selectedId =
    (queryId && list.some((h) => h.id === queryId) ? queryId : null) ??
    filtered[0]?.id ??
    null;
  const index = filtered.findIndex((h) => h.id === selectedId);
  const flagsOf = (id: string) => list.find((h) => h.id === id)?.flags ?? [];

  const go = (next: {
    tab?: "hackers" | "missing" | "preview";
    hacker?: string;
  }) => {
    const query = { ...router.query, ...next };
    if (query.tab === "hackers") delete query.tab;
    void router.replace({ pathname: router.pathname, query }, undefined, {
      shallow: true,
      scroll: false,
    });
  };

  const missing = list.filter((h) => h.flags.length > 0);
  const flagCounts = new Map<MissingFlag, number>();
  for (const h of missing)
    for (const f of h.flags) flagCounts.set(f, (flagCounts.get(f) ?? 0) + 1);
  const missingShown = flagFilter
    ? missing.filter((h) => h.flags.includes(flagFilter))
    : missing;

  return (
    <>
      <SEO title="Wrapped data" noindex />
      <InternalPage
        title="Wrapped data"
        wide
        actions={
          <>
            <button
              type="button"
              className={tabClass(tab === "hackers")}
              onClick={() => go({ tab: "hackers" })}
            >
              Hackers
            </button>
            <button
              type="button"
              className={tabClass(tab === "missing")}
              onClick={() => go({ tab: "missing" })}
            >
              Missing data ({missing.length})
            </button>
            <button
              type="button"
              className={tabClass(tab === "preview")}
              onClick={() => go({ tab: "preview" })}
            >
              Wrapped preview
            </button>
          </>
        }
      >
        {hackers.isLoading ? (
          <p className="text-[#4a5d73]">Loading…</p>
        ) : !hackers.data ? (
          <p className="text-[#4a5d73]">Could not load hackers.</p>
        ) : tab !== "missing" ? (
          <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
            <aside className="flex flex-col gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, team"
                className="rounded-lg border border-[#dfe5ee] bg-white px-3 py-2 text-sm"
              />
              <span className="text-xs text-[#4a5d73]">
                {index >= 0 ? `${index + 1} of ` : ""}
                {filtered.length} hackers
              </span>
              <ul className="m-0 flex max-h-[60vh] list-none flex-col gap-1 overflow-auto p-0 lg:max-h-none lg:flex-1">
                {filtered.map((h) => (
                  <li key={h.id}>
                    <button
                      type="button"
                      onClick={() => go({ hacker: h.id })}
                      className={`flex w-full flex-col rounded-lg px-3 py-2 text-left text-sm ${
                        h.id === selectedId
                          ? "bg-[#0b2238] text-white"
                          : "bg-white hover:bg-[#f4f6fa]"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2 font-medium">
                        {h.name}
                        {h.flags.length > 0 && (
                          <span
                            title={h.flags
                              .map((f) => MISSING_FLAGS[f])
                              .join(", ")}
                            className="size-2 shrink-0 rounded-full bg-[#e0a030]"
                          />
                        )}
                      </span>
                      <span className="text-xs opacity-70">
                        {h.teamName ?? "No team"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
            {selectedId && tab === "preview" ? (
              <WrappedPreview userId={selectedId} />
            ) : selectedId ? (
              <WrappedHacker
                userId={selectedId}
                flags={flagsOf(selectedId)}
                onSelect={(id) => go({ hacker: id })}
              />
            ) : (
              <p className="text-[#4a5d73]">No hackers match.</p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={tabClass(flagFilter === null)}
                onClick={() => setFlagFilter(null)}
              >
                All ({missing.length})
              </button>
              {(Object.keys(MISSING_FLAGS) as MissingFlag[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={tabClass(flagFilter === f)}
                  onClick={() => setFlagFilter(f)}
                >
                  {MISSING_FLAGS[f]} ({flagCounts.get(f) ?? 0})
                </button>
              ))}
            </div>
            <div className="overflow-auto rounded-xl bg-white shadow-[0_2px_12px_rgba(11,34,56,0.08)]">
              <table className="w-full text-left text-sm">
                <thead className="text-[#4a5d73]">
                  <tr>
                    <th className="px-4 py-2 font-medium">Hacker</th>
                    <th className="px-4 py-2 font-medium">Team</th>
                    <th className="px-4 py-2 font-medium">Missing</th>
                  </tr>
                </thead>
                <tbody>
                  {missingShown.map((h) => (
                    <tr
                      key={h.id}
                      onClick={() => go({ tab: "hackers", hacker: h.id })}
                      className="cursor-pointer border-t border-[#eef1f6] hover:bg-[#f4f6fa]"
                    >
                      <td className="px-4 py-2">
                        <div className="font-medium">{h.name}</div>
                        <div className="text-xs text-[#4a5d73]">{h.email}</div>
                      </td>
                      <td className="px-4 py-2">{h.teamName ?? "—"}</td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-1.5">
                          {h.flags.map((f) => (
                            <span
                              key={f}
                              className="rounded-full bg-[#fff4e0] px-2.5 py-0.5 text-xs font-medium text-[#8a5a00]"
                            >
                              {MISSING_FLAGS[f]}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {missingShown.length === 0 && (
                <p className="px-4 py-6 text-center text-[#4a5d73]">
                  Nothing missing.
                </p>
              )}
            </div>
          </div>
        )}
      </InternalPage>
    </>
  );
}

export const getServerSideProps = authRedirectOrganizer;
