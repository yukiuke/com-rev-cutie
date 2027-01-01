"use client";

import { useEffect, useId, useRef, useState } from "react";
import { searchGamesAction } from "@/app/submit/actions";
import type { GameCandidate, GameSearchResult } from "@/lib/games/types";

const SOURCE_LABEL: Record<GameCandidate["source"], string> = {
  local: "Listed",
  wikidata: "Wikidata",
  igdb: "IGDB",
};

const inputCls = "w-full rounded-lg border border-ink/10 bg-canvas px-2 py-1.5 text-sm";

export const candidateKey = (c: GameCandidate) => c.localId ?? c.wikidataId ?? `igdb-${c.igdbId}`;

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Picks a suggestion without asking when it's an unambiguous title match. */
export function confidentMatch(query: string, results: GameCandidate[]): GameCandidate | null {
  const q = norm(query);
  const exact = results.filter((r) => norm(r.title) === q);
  return exact.length === 1 ? exact[0]! : null;
}

function statusNote(result: GameSearchResult | null, igdbConfigured: boolean): string | null {
  if (!result) return null;
  const { wikidata, igdb } = result.status;
  if (result.results.length > 0) {
    return wikidata === "error" && igdb === "ok" ? "Wikidata is unavailable right now; showing IGDB matches." : null;
  }
  if (wikidata === "error" && (igdb === "error" || igdb === "disabled")) {
    return "The game catalog is unavailable right now. Try again in a minute.";
  }
  return igdbConfigured
    ? "Not found in Wikidata or IGDB. Homebrew or unreleased games can be added by a moderator."
    : "Not found in Wikidata. Homebrew or unreleased games can be added by a moderator.";
}

export function GamePicker({
  value,
  platform,
  onChange,
  onPlatform,
  suggestion,
  igdbConfigured,
}: {
  value: GameCandidate | null;
  platform: string;
  onChange: (game: GameCandidate | null) => void;
  onPlatform: (p: string) => void;
  /** Query + results derived from the repo; replaces the list while nothing is picked. */
  suggestion: { query: string; result: GameSearchResult | null } | null;
  igdbConfigured: boolean;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<GameSearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const typed = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!suggestion || value) return;
    typed.current = false;
    setQuery(suggestion.query);
    setResult(suggestion.result);
    setActive(0);
    setOpen(!!suggestion.result?.results.length);
  }, [suggestion, value]);

  useEffect(() => {
    if (!typed.current) return;
    const q = query.trim();
    if (q.length < 2) {
      setResult(null);
      return;
    }
    const id = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await searchGamesAction({ q });
      if (id !== seq.current) return;
      setLoading(false);
      if (res.ok) {
        setResult(res.result);
        setError(null);
        setActive(0);
        setOpen(true);
      } else {
        setError(res.error);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query]);

  const options = result?.results ?? [];
  const pick = (c: GameCandidate) => {
    onChange(c);
    onPlatform(c.platforms[0] ?? "");
    setOpen(false);
  };

  if (value) {
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-canvas p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold">
              {value.title}
              {value.releaseYear && <span className="font-normal text-ink/60"> ({value.releaseYear})</span>}
            </p>
            <p className="text-xs text-ink/60">
              <span className="pill mr-1 bg-ink text-card">{SOURCE_LABEL[value.source]}</span>
              {value.description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onChange(null);
              typed.current = false;
              setOpen(options.length > 0);
            }}
            className="rounded-lg px-2 py-1 text-xs font-semibold underline"
          >
            Change
          </button>
        </div>
        {value.source !== "local" && value.platforms.length > 1 && (
          <label className="flex flex-col gap-1 text-xs font-semibold sm:w-64">
            Original platform
            <select value={platform} onChange={(e) => onPlatform(e.target.value)} className={inputCls}>
              {value.platforms.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  }

  const note = error ?? statusNote(result, igdbConfigured);
  return (
    <div className="relative flex flex-col gap-1">
      <input
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        aria-label="Search for the game"
        placeholder="Search by title, e.g. Street Fighter III: 3rd Strike"
        value={query}
        onChange={(e) => {
          typed.current = true;
          setQuery(e.target.value);
        }}
        onFocus={() => options.length > 0 && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && options[active]) {
            e.preventDefault();
            pick(options[active]!);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className={inputCls}
      />
      {loading && <span className="absolute top-2 right-2 text-xs text-ink/50">Searching…</span>}
      {open && options.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching games"
          className="tile absolute top-full z-20 mt-1 max-h-80 w-full overflow-auto p-1 shadow-lg"
        >
          {options.map((c, i) => (
            <li
              key={candidateKey(c)}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-sm ${
                i === active ? "bg-cta/30" : ""
              }`}
            >
              <span className="min-w-0">
                <span className="font-semibold">{c.title}</span>
                {c.releaseYear && <span className="text-ink/60"> ({c.releaseYear})</span>}
                <span className="block truncate text-xs text-ink/60">
                  {[c.platforms.slice(0, 4).join(", "), c.description].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className={`pill shrink-0 ${c.source === "local" ? "bg-ink text-card" : "bg-ink/10 text-ink"}`}>
                {SOURCE_LABEL[c.source]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="text-xs text-ink/70">{note}</p>}
    </div>
  );
}
