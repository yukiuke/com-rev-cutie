"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";
import type { ProjectType } from "@db/schema";
import type { EcosystemPulse as Pulse, ProjectCard } from "@/lib/queries";
import { CommandSearchBar, EMPTY_SEARCH, isEmptySearch, type SearchState } from "./CommandSearchBar";
import { EcosystemPulse } from "./EcosystemPulse";
import { ProjectBentoCard } from "./ProjectBentoCard";

function toParams(s: SearchState): string {
  const p = new URLSearchParams();
  if (s.q.trim()) p.set("q", s.q.trim());
  if (s.types.length) p.set("type", s.types.join(","));
  if (s.os.length) p.set("os", s.os.join(","));
  if (s.hideLowOriginality) p.set("hideLowOriginality", "1");
  return p.toString();
}

function sameSearch(a: SearchState, b: SearchState): boolean {
  return (
    a.q === b.q &&
    a.hideLowOriginality === b.hideLowOriginality &&
    a.types.join(",") === b.types.join(",") &&
    a.os.join(",") === b.os.join(",")
  );
}

function syncSearchUrl(search: SearchState) {
  const qs = toParams(search);
  window.history.replaceState(null, "", qs ? `/?${qs}` : "/");
}

function normalizeQuery(qs: string): string {
  return new URLSearchParams(qs.startsWith("?") ? qs.slice(1) : qs).toString();
}

function hubSearchKey(s: SearchState): string {
  return `${s.q}\0${s.types.join(",")}\0${s.os.join(",")}\0${s.hideLowOriginality ? "1" : "0"}`;
}

export function useProjectSearch(initial: ProjectCard[], initialSearch: SearchState) {
  const [search, setSearch] = useState<SearchState>(initialSearch);
  const [results, setResults] = useState<ProjectCard[]>(initial);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const serverSearchKey = hubSearchKey(initialSearch);
  const lastServerSearchKey = useRef(serverSearchKey);
  const searchRef = useRef(search);
  searchRef.current = search;

  useEffect(() => {
    syncSearchUrl(search);
  }, [search]);

  // Next.js client navigations (logo Link to /) reuse this hook, so useState
  // would otherwise keep the previous filters. replaceState does not change
  // the server-parsed initialSearch, so in-progress typing is left alone.
  useEffect(() => {
    const applyServerSearch = () => {
      setSearch(initialSearch);
      setResults(initial);
      setStatus("idle");
    };

    if (lastServerSearchKey.current !== serverSearchKey) {
      lastServerSearchKey.current = serverSearchKey;
      applyServerSearch();
      return;
    }

    const urlKey = normalizeQuery(window.location.search);
    const clientKey = normalizeQuery(toParams(searchRef.current));
    if (urlKey === clientKey) return;
    // Same server snapshot as first paint, but a later navigation changed the
    // address bar (for example / → typed filters → logo back to /).
    if (urlKey === normalizeQuery(toParams(initialSearch))) applyServerSearch();
  }, [initial, initialSearch, serverSearchKey]);

  useEffect(() => {
    if (sameSearch(search, initialSearch)) {
      setResults(initial);
      setStatus("idle");
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const res = await fetch(`/api/projects?${toParams(search)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { results: ProjectCard[] };
        setResults(body.results);
        setStatus("idle");
      } catch (err) {
        if ((err as Error).name !== "AbortError") setStatus("error");
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [search, initial, initialSearch]);

  return { search, setSearch, results, status };
}

export function DiscoveryGrid({
  initial,
  initialSearch = EMPTY_SEARCH,
  header,
  pulse,
}: {
  initial: ProjectCard[];
  initialSearch?: SearchState;
  header: React.ReactNode;
  pulse: Pulse;
}) {
  const resultsId = useId();
  const { search, setSearch, results, status } = useProjectSearch(initial, initialSearch);
  const filtering = !isEmptySearch(search);

  const selectType = (type: ProjectType) => {
    setSearch({ ...EMPTY_SEARCH, types: [type] });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(resultsId)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    <LazyMotion features={domAnimation} strict>
      <section className="tile-dark relative overflow-hidden px-5 py-10 sm:px-10 sm:py-14 lg:col-span-4">
        {header}
        <div className="relative z-10 mt-8">
          <CommandSearchBar value={search} onChange={setSearch} resultsId={resultsId} />
        </div>
      </section>

      <EcosystemPulse pulse={pulse} onSelectType={selectType} />

      <section id={resultsId} aria-live="polite" aria-busy={status === "loading"} className="lg:col-span-6">
        <div className="mb-3 flex items-baseline justify-between px-1">
          <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">
            {filtering ? `${results.length} matching projects` : "Top signal"}
          </h2>
          {status === "loading" && <span className="text-xs text-ink/50">Searching…</span>}
          {status === "error" && <span className="text-xs text-ink">Search failed. Try again.</span>}
        </div>
        <m.ul layout className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AnimatePresence mode="popLayout" initial={false}>
            {results.map((p) => (
              <m.li
                key={p.id}
                layout
                className="relative hover:z-10 focus-within:z-10"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.18 }}
              >
                <ProjectBentoCard project={p} />
              </m.li>
            ))}
          </AnimatePresence>
        </m.ul>
        {results.length === 0 && status === "idle" && (
          <p className="tile p-6 text-center text-sm text-ink/60">
            No projects match. Try fewer facets or a different spelling.
          </p>
        )}
      </section>
    </LazyMotion>
  );
}
