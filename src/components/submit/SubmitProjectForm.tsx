"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { checkSlugAction, previewRepoAction, submitProjectAction } from "@/app/submit/actions";
import { PROJECT_TYPES, TYPE_LABELS } from "@/lib/constants";
import type { GameCandidate } from "@/lib/games/types";
import type { SubmissionPreview } from "@/lib/submission/preview";
import { confidentMatch, GamePicker } from "./GamePicker";
import { RepoPreviewCard } from "./RepoPreviewCard";

type ProjectType = (typeof PROJECT_TYPES)[number];
type Field = "name" | "slug" | "summary" | "type" | "gameVersion" | "parent" | "game";

const REPO_RE = /^https:\/\/(?:github\.com|gitlab\.com|codeberg\.org)\/[^/\s]+\/[^/\s]+/;
const VERSION_PRESETS = ["USA", "Japan", "Europe", "Rev A", "Rev B"];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const inputCls = "w-full rounded-lg border border-ink/10 bg-canvas px-2 py-1.5 text-sm";
const labelCls = "flex flex-col gap-1 text-xs font-semibold";

function choicePayload(game: GameCandidate, platform: string) {
  if (game.localId) return { kind: "local" as const, id: game.localId };
  const p = platform || undefined;
  if (game.source === "wikidata" && game.wikidataId) return { kind: "wikidata" as const, qid: game.wikidataId, platform: p };
  return { kind: "igdb" as const, id: game.igdbId!, platform: p };
}

function YesNo({
  legend,
  value,
  onChange,
  yes,
  no,
}: {
  legend: string;
  value: boolean | null;
  onChange: (v: boolean) => void;
  yes: string;
  no: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-xs font-semibold">{legend}</legend>
      {([
        [false, no],
        [true, yes],
      ] as const).map(([v, label]) => (
        <label key={String(v)} className="flex items-start gap-2 text-sm">
          <input type="radio" checked={value === v} onChange={() => onChange(v)} className="mt-1" />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function SubmitProjectForm({ igdbEnabled }: { igdbEnabled: boolean }) {
  const router = useRouter();
  const [repoUrl, setRepoUrl] = useState("");
  const [preview, setPreview] = useState<SubmissionPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const lastFetched = useRef("");
  const touched = useRef(new Set<Field>());

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTaken, setSlugTaken] = useState(false);
  const [summary, setSummary] = useState("");
  const [type, setType] = useState<ProjectType | "">("");
  const [gameVersion, setGameVersion] = useState("");
  const [linkParent, setLinkParent] = useState(true);
  const [game, setGame] = useState<GameCandidate | null>(null);
  const [platform, setPlatform] = useState("");
  const [isAssetFree, setIsAssetFree] = useState<boolean | null>(null);
  const [aiAssisted, setAiAssisted] = useState<boolean | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const edit =
    <T,>(field: Field, set: (v: T) => void) =>
    (v: T) => {
      touched.current.add(field);
      set(v);
    };

  // Fetch the preview shortly after a plausible repo URL is typed or pasted.
  useEffect(() => {
    const url = repoUrl.trim();
    if (!REPO_RE.test(url) || url === lastFetched.current) return;
    const t = setTimeout(async () => {
      lastFetched.current = url;
      setLoadingPreview(true);
      setPreviewError(null);
      const res = await previewRepoAction({ repoUrl: url });
      if (lastFetched.current !== url) return;
      setLoadingPreview(false);
      if (!res.ok) {
        setPreview(null);
        setPreviewError(res.error);
        return;
      }
      const p = res.preview;
      setPreview(p);
      const s = p.suggestions;
      const untouched = (f: Field) => !touched.current.has(f);
      if (untouched("name")) setName(s.name);
      if (untouched("slug")) {
        setSlug(s.slug);
        setSlugTaken(false);
      }
      if (untouched("summary") && s.summary) setSummary(s.summary);
      if (untouched("type") && s.type) setType(s.type);
      if (untouched("parent")) setLinkParent(true);
      if (untouched("game") && s.gameQuery && p.games) {
        const match = confidentMatch(s.gameQuery, p.games.results);
        if (match) {
          setGame(match);
          setPlatform(match.platforms[0] ?? "");
        }
      }
    }, 500);
    return () => clearTimeout(t);
  }, [repoUrl]);

  // Live "slug taken" check for slugs the user typed.
  useEffect(() => {
    if (!touched.current.has("slug") || !SLUG_RE.test(slug)) return;
    const t = setTimeout(async () => {
      const res = await checkSlugAction({ slug });
      if (res.ok) setSlugTaken(res.taken);
    }, 400);
    return () => clearTimeout(t);
  }, [slug]);

  const suggestion = useMemo(
    () =>
      preview?.suggestions.gameQuery && !touched.current.has("game")
        ? { query: preview.suggestions.gameQuery, result: preview.games }
        : null,
    [preview],
  );

  const versionChips = useMemo(() => {
    const hints = preview?.suggestions.versionHints ?? [];
    const used = new Set(gameVersion.split(",").map((s) => s.trim().toLowerCase()));
    return [...hints, ...VERSION_PRESETS.filter((p) => !hints.includes(p))].filter((c) => !used.has(c.toLowerCase()));
  }, [preview, gameVersion]);

  const addVersionChip = (chip: string) => {
    touched.current.add("gameVersion");
    setGameVersion((cur) => {
      const parts = cur.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.includes(chip)) return cur;
      return [...parts, chip].join(", ").slice(0, 80);
    });
  };

  const duplicate = preview?.duplicate ?? null;
  const missing = [
    !game && "a game",
    !type && "a type",
    summary.trim().length < 10 && "a summary (10+ characters)",
    isAssetFree === null && "the game-assets answer",
    aiAssisted === null && "the AI-assisted answer",
  ].filter(Boolean) as string[];
  const canSubmit = !duplicate && !slugTaken && missing.length === 0 && !pending;

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const res = await submitProjectAction({
        game: choicePayload(game!, platform),
        slug,
        name: name.trim(),
        summary: summary.trim(),
        type,
        gameVersion: gameVersion.trim() || undefined,
        repoUrl: repoUrl.trim() || undefined,
        parentProjectId: preview?.parent && linkParent ? preview.parent.id : undefined,
        isAssetFree,
        aiAssistedTag: aiAssisted,
      });
      if (res.ok) router.push(`/p/${res.slug}`);
      else setError(res.error);
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) submit();
      }}
    >
      <section className="tile flex flex-col gap-2 p-5">
        <label className={labelCls}>
          Repository link
          <input
            type="url"
            inputMode="url"
            autoFocus
            placeholder="https://github.com/owner/repo"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </label>
        <p className="text-xs text-ink/60" role="status">
          {loadingPreview
            ? "Reading the repository…"
            : previewError ??
              "GitHub, GitLab or Codeberg. No repo? You can still fill the form in by hand."}
        </p>
      </section>

      {duplicate && (
        <p role="alert" className="tile border-2 border-lineage p-4 text-sm">
          This repository is already listed as{" "}
          <Link href={`/p/${duplicate.slug}`} className="font-semibold underline">
            {duplicate.name}
          </Link>
          . Review it there instead.
        </p>
      )}

      {preview && <RepoPreviewCard preview={preview} />}

      <section className="tile flex flex-col gap-4 p-5" aria-label="Project details">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelCls}>
            Name
            <input
              required
              minLength={2}
              maxLength={200}
              value={name}
              onChange={(e) => edit("name", setName)(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className={labelCls}>
            Address
            <span className="flex items-center gap-1 font-mono text-sm font-normal">
              <span className="text-ink/50">/p/</span>
              <input
                required
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                minLength={2}
                maxLength={140}
                value={slug}
                onChange={(e) => edit("slug", setSlug)(e.target.value.toLowerCase())}
                aria-invalid={slugTaken}
                className={inputCls}
              />
            </span>
            {slugTaken && <span className="font-normal text-ink/80">That address is taken.</span>}
          </label>
        </div>

        <label className={labelCls}>
          Summary
          <textarea
            required
            minLength={10}
            maxLength={280}
            rows={2}
            value={summary}
            onChange={(e) => edit("summary", setSummary)(e.target.value)}
            className={inputCls}
          />
          <span className="self-end font-normal text-ink/50">{summary.length}/280</span>
        </label>

        <label className={`${labelCls} sm:w-64`}>
          Type
          <select
            required
            value={type}
            onChange={(e) => edit("type", setType)(e.target.value as ProjectType)}
            className={inputCls}
          >
            <option value="" disabled>
              Choose…
            </option>
            {PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          {preview?.suggestions.type && type === preview.suggestions.type && !touched.current.has("type") && (
            <span className="font-normal text-ink/60">Guessed from the repo. Change it if it&apos;s wrong.</span>
          )}
        </label>

        {preview?.parent && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={linkParent}
              onChange={(e) => edit("parent", setLinkParent)(e.target.checked)}
              className="mt-1"
            />
            <span>
              Link as a fork of <span className="font-semibold">{preview.parent.name}</span> (its upstream is already
              listed)
            </span>
          </label>
        )}
      </section>

      <section className="tile flex flex-col gap-3 p-5" aria-label="Game">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">Game</h2>
        <GamePicker
          value={game}
          platform={platform}
          onChange={(g) => {
            touched.current.add("game");
            setGame(g);
          }}
          onPlatform={setPlatform}
          suggestion={suggestion}
          igdbConfigured={igdbEnabled}
        />

        <label className={labelCls}>
          Game version <span className="font-normal text-ink/50">(optional)</span>
          <input
            maxLength={80}
            placeholder="e.g. Rev A (990608), Japan, USA 1.02"
            value={gameVersion}
            onChange={(e) => edit("gameVersion", setGameVersion)(e.target.value)}
            className={inputCls}
          />
        </label>
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Version suggestions">
          {versionChips.map((chip) => {
            const detected = preview?.suggestions.versionHints.includes(chip);
            return (
              <button
                key={chip}
                type="button"
                onClick={() => addVersionChip(chip)}
                title={detected ? "Mentioned in the repo" : undefined}
                className={`pill ${detected ? "bg-cta text-ink" : "bg-ink/5 text-ink/70"} hover:brightness-95`}
              >
                + {chip}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-ink/60">
          Only fill this in when the project works with specific releases of the game, like 3rd Strike&apos;s Rev A
          vs Rev B arcade sets, or a Japanese ROM that differs from the US/EU one. List several if it supports
          several.
        </p>
      </section>

      <section className="tile grid gap-4 p-5 sm:grid-cols-2" aria-label="Declarations">
        <YesNo
          legend="Does it ship copyrighted game assets?"
          value={isAssetFree === null ? null : !isAssetFree}
          onChange={(v) => setIsAssetFree(!v)}
          no="No. Players supply their own copy of the game."
          yes="Yes, it includes game assets."
        />
        <YesNo
          legend="Is it AI-assisted?"
          value={aiAssisted}
          onChange={setAiAssisted}
          no="No, or only trivially (autocomplete)."
          yes="Yes, a meaningful part was AI-generated."
        />
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {error && (
          <p role="alert" className="text-sm text-ink/80">
            {error}
          </p>
        )}
        {!error && missing.length > 0 && !duplicate && (
          <p className="text-xs text-ink/60">Still needed: {missing.join(", ")}.</p>
        )}
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-xl bg-cta px-5 py-2 text-sm font-semibold text-ink transition hover:brightness-105 disabled:opacity-50"
        >
          {pending ? "Submitting…" : "Submit project"}
        </button>
      </div>
    </form>
  );
}
