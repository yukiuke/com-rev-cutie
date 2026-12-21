"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ProjectType, TargetOs } from "@db/schema";
import { OS_SHORT, PROJECT_TYPES, TARGET_OS, TYPE_LABELS } from "@/lib/constants";
import { SearchIcon } from "@/components/icons";

export interface SearchState {
  q: string;
  types: ProjectType[];
  os: TargetOs[];
  hideLowOriginality: boolean;
}

export const EMPTY_SEARCH: SearchState = { q: "", types: [], os: [], hideLowOriginality: false };

export function isEmptySearch(s: SearchState) {
  return !s.q.trim() && s.types.length === 0 && s.os.length === 0 && !s.hideLowOriginality;
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`pill cursor-pointer border transition ${
        active ? "border-cta bg-cta text-ink" : "border-ink/10 bg-card text-ink/70 hover:border-cta"
      }`}
    >
      {children}
    </button>
  );
}

export function CommandSearchBar({
  value,
  onChange,
  resultsId,
}: {
  value: SearchState;
  onChange: (next: SearchState) => void;
  resultsId?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const drawerId = useId();
  const expanded = focused || !isEmptySearch({ ...value, q: "" });

  useEffect(() => {
    setIsMac(/mac/i.test(navigator.platform || navigator.userAgent));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      ref={rootRef}
      role="search"
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          inputRef.current?.blur();
          setFocused(false);
        }
      }}
      className={`mx-auto w-full max-w-2xl rounded-[1.75rem] border bg-card transition-all duration-300 ${
        expanded
          ? "border-cta shadow-[0_18px_50px_-20px_rgb(14_9_32/0.45)]"
          : "border-ink/10 shadow-[0_6px_24px_-14px_rgb(14_9_32/0.35)]"
      }`}
    >
      <label className="flex items-center gap-3 px-5 py-3.5">
        <SearchIcon size={18} className="shrink-0 text-ink/50" />
        <span className="sr-only">Search projects and games</span>
        <input
          ref={inputRef}
          type="search"
          value={value.q}
          maxLength={100}
          onChange={(e) => onChange({ ...value, q: e.target.value })}
          placeholder="Search decomps, recomps, ports, mods…"
          aria-controls={resultsId}
          aria-describedby={drawerId}
          className="w-full bg-transparent text-base text-ink outline-none placeholder:text-ink/40"
        />
        <kbd className="hidden shrink-0 rounded-md border border-ink/15 px-1.5 py-0.5 font-mono text-[11px] text-ink/50 sm:block">
          {isMac ? "⌘" : "Ctrl"} K
        </kbd>
      </label>

      <div
        id={drawerId}
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
          expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-3 border-t border-ink/10 px-5 pt-3 pb-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold tracking-wide text-ink/50 uppercase">Type</span>
              {PROJECT_TYPES.map((t) => (
                <Chip key={t} active={value.types.includes(t)} onClick={() => onChange({ ...value, types: toggle(value.types, t) })}>
                  {TYPE_LABELS[t]}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold tracking-wide text-ink/50 uppercase">OS</span>
              {TARGET_OS.filter((o) => o !== "other").map((o) => (
                <Chip key={o} active={value.os.includes(o)} onClick={() => onChange({ ...value, os: toggle(value.os, o) })}>
                  {OS_SHORT[o]}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Chip
                active={value.hideLowOriginality}
                onClick={() => onChange({ ...value, hideLowOriginality: !value.hideLowOriginality })}
              >
                Hide Low-Originality Forks
              </Chip>
              {!isEmptySearch(value) && (
                <button
                  type="button"
                  onClick={() => onChange(EMPTY_SEARCH)}
                  className="text-xs font-semibold text-ink/60 underline-offset-2 hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
