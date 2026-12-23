"use client";

import { useState } from "react";
import type { ReleaseInfo } from "@/lib/queries";
import { atLeast } from "@/lib/auth/tiers";
import { relativeTime, shortHash, TONE_PILL } from "@/lib/format";
import { useUserContext } from "@/components/providers/UserContextProvider";
import { HelpLink } from "@/components/HelpLink";
import { InfoIcon } from "@/components/icons";

const VERDICT: Record<ReleaseInfo["vtVerdict"], { label: string; tone: keyof typeof TONE_PILL }> = {
  clean: { label: "Clean scan", tone: "safe" },
  heuristic: { label: "Unsigned Binary Heuristic", tone: "caution" },
  detected: { label: "Malware detections", tone: "danger" },
  unscanned: { label: "Not scanned", tone: "neutral" },
};

export function ReleasePanel({
  releases,
  repoUrl,
  hasCiBuilds,
}: {
  releases: ReleaseInfo[];
  repoUrl: string | null;
  hasCiBuilds: boolean;
}) {
  const { session } = useUserContext();
  const [selectedId, setSelectedId] = useState(releases.find((r) => r.isLatest)?.id ?? releases[0]?.id);
  const [inspect, setInspect] = useState(false);
  const selected = releases.find((r) => r.id === selectedId);
  const canInspect = session ? atLeast(session.tier, "tier_2_developer") : false;

  if (!selected) {
    return (
      <section className="tile p-5 lg:col-span-2">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">Releases</h2>
        <p className="mt-2 text-sm text-ink/60">No releases indexed yet.</p>
      </section>
    );
  }

  const verdict = VERDICT[selected.vtVerdict];
  const vtUrl = selected.sha256Hash ? `https://www.virustotal.com/gui/file/${selected.sha256Hash}` : null;

  return (
    <section className="tile flex flex-col gap-3 p-5 lg:col-span-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">Release</h2>
        <label className="sr-only" htmlFor="version-select">
          Select version
        </label>
        <select
          id="version-select"
          value={selectedId}
          onChange={(e) => {
            setSelectedId(e.target.value);
            setInspect(false);
          }}
          className="rounded-lg border border-ink/10 bg-canvas px-2 py-1 font-mono text-sm"
        >
          {releases.map((r) => (
            <option key={r.id} value={r.id}>
              {r.versionTag}
              {r.isLatest ? " (latest)" : ""}
            </option>
          ))}
        </select>
      </div>

      <p className="text-xs text-ink/60">Released {relativeTime(selected.releasedAt)}</p>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`pill ${TONE_PILL[verdict.tone]}`}>
          {verdict.label}
          {selected.vtMaliciousCount != null && selected.vtTotalEngines != null && (
            <span className="font-mono">
              {selected.vtMaliciousCount}/{selected.vtTotalEngines}
            </span>
          )}
        </span>
        {selected.vtVerdict === "heuristic" && (
          <>
            <span
              className="pill bg-ink/5 text-ink/70"
              title="1-3 engines flag the binary. Common for unsigned homebrew; no score penalty."
            >
              <InfoIcon size={11} /> No penalty
            </span>
            <HelpLink id="unsigned-heuristic" label="What is an Unsigned Binary Heuristic?" />
          </>
        )}
        {!selected.isLatest && <span className="pill bg-lineage text-ink">Outdated</span>}
      </div>

      <div className="rounded-xl bg-canvas p-3">
        <span className="block text-[11px] font-semibold tracking-wide text-ink/50 uppercase">SHA-256</span>
        <code className="mt-1 block font-mono text-xs break-all">
          {inspect ? selected.sha256Hash ?? "No hash published" : shortHash(selected.sha256Hash)}
        </code>
      </div>

      {canInspect && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setInspect((v) => !v)}
            aria-expanded={inspect}
            className="rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-card"
          >
            {inspect ? "Hide" : "Inspect SHA-256 / CI"}
          </button>
          {inspect && (
            <ul className="flex flex-col gap-1 text-xs">
              {vtUrl && (
                <li>
                  <a href={vtUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                    Open hash on VirusTotal
                  </a>
                </li>
              )}
              {repoUrl && (
                <li>
                  <a href={repoUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                    Source repository
                  </a>
                  <span className="text-ink/50"> · CI builds {hasCiBuilds ? "detected" : "not detected"}</span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
