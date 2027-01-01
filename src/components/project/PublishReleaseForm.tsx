"use client";

import { useEffect, useState, useTransition } from "react";
import { publishReleaseAction, releaseOptionsAction, type ActionResult, type ReleaseOption } from "@/app/actions";

const inputCls = "w-full rounded-lg border border-ink/10 bg-canvas px-2 py-1.5 text-sm";
const OTHER = "__other__";

/** Maintainer-only: publish a release, with tags and asset hashes offered from the repo. */
export function PublishReleaseForm({ slug, projectId }: { slug: string; projectId: string }) {
  const [options, setOptions] = useState<ReleaseOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tagChoice, setTagChoice] = useState(OTHER);
  const [customTag, setCustomTag] = useState("");
  const [asset, setAsset] = useState("");
  const [sha256, setSha256] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let live = true;
    releaseOptionsAction(projectId).then((res) => {
      if (!live) return;
      if (res.ok) {
        setOptions(res.options);
        if (res.options[0]) setTagChoice(res.options[0].tag);
      } else {
        setOptions([]);
        setLoadError(res.error);
      }
    });
    return () => {
      live = false;
    };
  }, [projectId]);

  const selected = options?.find((o) => o.tag === tagChoice) ?? null;
  const versionTag = tagChoice === OTHER ? customTag.trim() : tagChoice;

  useEffect(() => {
    setAsset("");
    setSha256("");
  }, [tagChoice]);

  return (
    <form
      className="tile flex flex-col gap-3 p-5 lg:col-span-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const res = await publishReleaseAction(slug, {
            projectId,
            versionTag,
            sha256Hash: sha256.trim() || undefined,
          });
          setResult(res);
          if (res.ok) {
            setOptions((cur) => cur?.filter((o) => o.tag !== versionTag) ?? cur);
            setTagChoice(OTHER);
            setCustomTag("");
          }
        });
      }}
    >
      <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">Publish a release</h2>
      <p className="text-xs text-ink/60">
        You maintain this project. The latest repo release is imported automatically; use this to add one now, or to
        attach a SHA-256 so the binary gets a VirusTotal check.
      </p>

      <label className="flex flex-col gap-1 text-xs font-semibold">
        Version tag
        <select value={tagChoice} onChange={(e) => setTagChoice(e.target.value)} className={`${inputCls} font-mono`}>
          {options === null && <option value={OTHER}>Loading repo releases…</option>}
          {options?.map((o) => (
            <option key={o.tag} value={o.tag}>
              {o.tag}
              {o.publishedAt ? ` (${o.publishedAt.slice(0, 10)})` : ""}
            </option>
          ))}
          {options !== null && <option value={OTHER}>Other tag…</option>}
        </select>
      </label>
      {tagChoice === OTHER && options !== null && (
        <input
          aria-label="Custom version tag"
          required
          maxLength={64}
          pattern="[A-Za-z0-9._+\-]+"
          placeholder="v1.2.0"
          value={customTag}
          onChange={(e) => setCustomTag(e.target.value)}
          className={`${inputCls} font-mono`}
        />
      )}
      {loadError && <p className="text-xs text-ink/70">{loadError}</p>}

      {selected && selected.assets.length > 0 && (
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Release file
          <select
            value={asset}
            onChange={(e) => {
              setAsset(e.target.value);
              const a = selected.assets.find((x) => x.name === e.target.value);
              setSha256(a?.sha256 ?? "");
            }}
            className={inputCls}
          >
            <option value="">None</option>
            {selected.assets.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
                {a.sha256 ? "" : " (no published hash)"}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="flex flex-col gap-1 text-xs font-semibold">
        SHA-256 <span className="font-normal text-ink/50">(optional)</span>
        <input
          maxLength={64}
          pattern="[A-Fa-f0-9]{64}"
          placeholder="64 hex characters"
          value={sha256}
          onChange={(e) => setSha256(e.target.value.trim())}
          className={`${inputCls} font-mono text-xs`}
        />
        {asset && sha256 && <span className="font-normal text-ink/60">Filled from the forge&apos;s published digest.</span>}
      </label>

      <button
        type="submit"
        disabled={pending || !versionTag}
        className="self-start rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-card disabled:opacity-50"
      >
        {pending ? "Publishing…" : "Publish release"}
      </button>
      {result && (
        <p role="status" className={`text-sm ${result.ok ? "font-semibold" : "text-ink/80"}`}>
          {result.ok ? result.message : result.error}
        </p>
      )}
    </form>
  );
}
