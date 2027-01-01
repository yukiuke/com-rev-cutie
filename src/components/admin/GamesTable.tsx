"use client";

import { useState } from "react";
import { createGameAction, mergeGamesAction, updateGameAction } from "@/app/admin/actions";
import type { AdminGameRow } from "@/lib/adminQueries";
import { ActionDialog, Btn, type DialogField, EmptyRow, noteOf, ResultLine, rowClass, Th, useActionRunner, useRowKeys } from "./primitives";

const gameFields = (g?: AdminGameRow): DialogField[] => [
  { name: "title", label: "Title", kind: "text", required: true, maxLength: 200, defaultValue: g?.title },
  {
    name: "originalPlatform",
    label: "Original platform",
    kind: "text",
    required: true,
    maxLength: 40,
    placeholder: "GameCube, N64, Arcade...",
    defaultValue: g?.originalPlatform,
  },
  { name: "releaseYear", label: "Release year", kind: "text", maxLength: 4, defaultValue: g?.releaseYear ? String(g.releaseYear) : "" },
  {
    name: "wikidataId",
    label: "Wikidata ID",
    kind: "text",
    maxLength: 14,
    placeholder: "Q5230754",
    defaultValue: g?.wikidataId ?? "",
    hint: "Checked against Wikidata when it changes. Leave empty for homebrew or prototypes.",
  },
  { name: "igdbId", label: "IGDB ID", kind: "text", maxLength: 10, defaultValue: g?.igdbId ? String(g.igdbId) : "" },
  { name: "note", label: "Note", kind: "textarea", maxLength: 500 },
];

const str = (v: unknown) => (typeof v === "string" ? v : "");

export function GamesTable({ rows, canMerge }: { rows: AdminGameRow[]; canMerge: boolean }) {
  const [editing, setEditing] = useState<AdminGameRow | null>(null);
  const [merging, setMerging] = useState<AdminGameRow | null>(null);
  const [creating, setCreating] = useState(false);
  const { result, run } = useActionRunner();
  const keys = useRowKeys(rows, { onOpen: setEditing });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Btn variant="primary" onClick={() => setCreating(true)}>
          Add game by hand
        </Btn>
        <ResultLine result={result} />
      </div>
      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Title</Th>
              <Th>Platform</Th>
              <Th>Year</Th>
              <Th>Catalog IDs</Th>
              <Th>Projects</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={6}>No games match.</EmptyRow>}
            {rows.map((g, i) => (
              <tr key={g.id} data-row-index={i} onClick={() => keys.setActive(i)} className={rowClass(keys.active === i, false)}>
                <td className="px-2 py-2">
                  <span className="font-semibold">{g.title}</span>
                  <span className="block font-mono text-xs text-ink/50">{g.slug}</span>
                </td>
                <td className="px-2 py-2">{g.originalPlatform}</td>
                <td className="px-2 py-2 font-mono">{g.releaseYear ?? "?"}</td>
                <td className="px-2 py-2 font-mono text-xs">
                  {g.wikidataId ? (
                    <a
                      href={`https://www.wikidata.org/wiki/${g.wikidataId}`}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="underline-offset-2 hover:underline"
                    >
                      {g.wikidataId}
                    </a>
                  ) : (
                    <span className="text-ink/40">no Wikidata</span>
                  )}
                  {g.igdbId && <span className="block">IGDB {g.igdbId}</span>}
                </td>
                <td className="px-2 py-2 font-mono">{g.projectCount}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap">
                  <Btn size="sm" onClick={() => setEditing(g)}>
                    Edit
                  </Btn>{" "}
                  {canMerge && rows.length > 1 && (
                    <Btn size="sm" onClick={() => setMerging(g)}>
                      Merge…
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <ActionDialog
          open
          onClose={() => setCreating(false)}
          title="Add a game by hand"
          description="For games missing from Wikidata and IGDB (homebrew, prototypes). Submitters pick from the catalog; they can't add games."
          fields={gameFields()}
          confirmLabel="Add game"
          onSubmit={(v) =>
            run(() =>
              createGameAction({
                title: str(v.title),
                originalPlatform: str(v.originalPlatform),
                releaseYear: str(v.releaseYear),
                wikidataId: str(v.wikidataId),
                igdbId: str(v.igdbId),
                note: noteOf(v.note),
              }),
            )
          }
        />
      )}

      {editing && (
        <ActionDialog
          open
          onClose={() => setEditing(null)}
          title={`Edit ${editing.title}`}
          fields={gameFields(editing)}
          confirmLabel="Save"
          onSubmit={(v) =>
            run(() =>
              updateGameAction({
                gameId: editing.id,
                title: str(v.title),
                originalPlatform: str(v.originalPlatform),
                releaseYear: str(v.releaseYear),
                wikidataId: str(v.wikidataId),
                igdbId: str(v.igdbId),
                note: noteOf(v.note),
              }),
            )
          }
        />
      )}

      {merging && (
        <ActionDialog
          open
          onClose={() => setMerging(null)}
          title={`Merge ${merging.title} into another game`}
          description={`Moves its ${merging.projectCount} project(s) to the game you pick, copies over any catalog IDs the target lacks, then deletes ${merging.slug}. Search so both games are on this page first.`}
          fields={[
            {
              name: "targetId",
              label: "Keep this game",
              kind: "select",
              required: true,
              options: rows
                .filter((r) => r.id !== merging.id)
                .map((r) => ({ value: r.id, label: `${r.title} · ${r.originalPlatform}${r.releaseYear ? ` · ${r.releaseYear}` : ""} (${r.slug})` })),
              defaultValue: rows.find((r) => r.id !== merging.id)?.id,
            },
            { name: "note", label: "Note", kind: "textarea", maxLength: 500 },
          ]}
          requireText={merging.slug}
          confirmLabel="Merge and delete"
          confirmVariant="danger"
          onSubmit={(v) => run(() => mergeGamesAction({ sourceId: merging.id, targetId: str(v.targetId), note: noteOf(v.note) }))}
        />
      )}
    </div>
  );
}
