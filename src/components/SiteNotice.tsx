/** Admin-set announcement and read-only notice. Rendered as plain text only. */
export function SiteNotice({ banner, readOnly }: { banner: string; readOnly: boolean }) {
  if (!banner && !readOnly) return null;
  return (
    <div className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6">
      <p role="status" className="tile-dark flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
        {readOnly && <span className="pill bg-lineage text-ink">Read-only</span>}
        <span>{banner || "Submissions are paused for maintenance. Browsing still works."}</span>
      </p>
    </div>
  );
}
