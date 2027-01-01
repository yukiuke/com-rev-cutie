import Link from "next/link";
import type { AuditRow } from "@/lib/adminQueries";
import { relativeTime } from "@/lib/format";
import { fmtDateTime } from "./format";

const ACTION_LABEL: Record<string, string> = {
  "review.remove": "removed a review",
  "review.restore": "restored a review",
  "review.purge": "permanently deleted a review",
  "flag.create": "flagged",
  "flag.resolve": "resolved a flag on",
  "flag.dismiss": "dismissed a flag on",
  "user.ban": "banned",
  "user.unban": "unbanned",
  "role.set": "changed the role of",
  "ip.ban": "banned an IP range",
  "ip.unban": "lifted an IP ban",
  "settings.update": "updated site settings",
  "game.create": "added the game",
  "game.update": "edited the game",
  "game.merge": "merged a duplicate into",
  "report.verified_threat": "verified a security report",
  "report.false_positive": "marked a report false positive",
  "report.resolved_in_newer_release": "marked a threat resolved",
  "report.reopen": "reopened a security report",
};

function targetLink(row: Pick<AuditRow, "action" | "targetType" | "targetId" | "metadata">) {
  const meta = row.metadata as Record<string, unknown>;
  if (row.targetType === "user" && row.targetId) {
    return (
      <Link href={`/admin/users/${row.targetId}`} className="font-semibold underline-offset-2 hover:underline">
        {typeof meta.username === "string" ? `@${meta.username}` : "a user"}
      </Link>
    );
  }
  if (row.targetType === "ip_ban" && typeof meta.cidr === "string") return <span className="font-mono">{meta.cidr}</span>;
  if (row.targetType === "game" && typeof meta.title === "string") {
    return (
      <Link href={`/admin/games?q=${encodeURIComponent(meta.title)}`} className="font-semibold underline-offset-2 hover:underline">
        {meta.title}
      </Link>
    );
  }
  if (row.action.startsWith("flag.")) {
    if (row.targetType === "review") return <span>a review</span>;
    if (row.targetType === "security_report") return <span>a security report</span>;
  }
  return null;
}

function detail(row: AuditRow): string | null {
  const meta = row.metadata as Record<string, unknown>;
  if (row.action === "role.set") return `${String(meta.from)} → ${String(meta.to)}`;
  if (row.action === "game.merge") return `removed ${String(meta.mergedTitle)}, moved ${Number(meta.movedProjects ?? 0)} projects`;
  if ((row.action === "settings.update" || row.action === "game.update") && meta.changes && typeof meta.changes === "object") {
    return Object.entries(meta.changes as Record<string, { from: unknown; to: unknown }>)
      .map(([k, v]) => `${k}: ${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`)
      .join(", ");
  }
  if (row.action === "user.ban") {
    const until = meta.expiresAt ? `until ${fmtDateTime(meta.expiresAt as string)}` : "permanently";
    const removed = Number(meta.removedReviews ?? 0);
    return `${until}${removed ? `, removed ${removed} reviews` : ""}`;
  }
  return null;
}

export function AuditList({ rows }: { rows: AuditRow[] }) {
  if (rows.length === 0) return <p className="tile p-4 text-sm text-ink/60">No staff actions yet.</p>;
  return (
    <ol className="tile divide-y divide-ink/5">
      {rows.map((r) => {
        const d = detail(r);
        return (
          <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2 text-sm">
            <time dateTime={new Date(r.createdAt).toISOString()} title={fmtDateTime(r.createdAt)} className="w-24 shrink-0 text-xs text-ink/60">
              {relativeTime(r.createdAt)}
            </time>
            {r.actorId ? (
              <Link href={`/admin/users/${r.actorId}`} className="font-semibold underline-offset-2 hover:underline">
                @{r.actorUsername ?? "deleted"}
              </Link>
            ) : (
              <span className="font-semibold text-ink/60">deleted account</span>
            )}
            <span>{ACTION_LABEL[r.action] ?? r.action}</span>
            {targetLink(r)}
            {d && <span className="text-ink/70">({d})</span>}
            {r.note && <q className="basis-full pl-26 text-ink/80">{r.note}</q>}
          </li>
        );
      })}
    </ol>
  );
}
