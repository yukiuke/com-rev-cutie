import Link from "next/link";
import type { LineageNode } from "@/lib/queries";
import { LOW_ORIGINALITY_THRESHOLD } from "@/lib/scoring/bayesian";
import { typeLabel } from "@/lib/format";
import { ForkIcon, SparkIcon } from "@/components/icons";

function buildChildren(nodes: LineageNode[]) {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string | null, LineageNode[]>();
  for (const n of nodes) {
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    children.set(key, [...(children.get(key) ?? []), n]);
  }
  return children;
}

function NodeRow({ node, currentId }: { node: LineageNode; currentId?: string }) {
  const isCurrent = node.id === currentId;
  const lowOrig = node.originality < LOW_ORIGINALITY_THRESHOLD;
  return (
    <Link
      href={`/p/${node.slug}`}
      aria-current={isCurrent ? "page" : undefined}
      className={`group flex items-center justify-between gap-3 rounded-xl px-3 py-2 transition ${
        isCurrent ? "bg-ink text-card" : "bg-card hover:bg-cta/25"
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className={`font-mono text-[10px] font-bold ${isCurrent ? "text-card/60" : "text-ink/50"}`}>
          {typeLabel(node.type).toUpperCase()}
        </span>
        <span className="truncate text-sm font-semibold">{node.name}</span>
        {node.aiAssisted && node.aiAssistedSource && (
          <span
            className="pill shrink-0 bg-lineage px-1.5 text-ink"
            title={
              node.aiAssistedSource === "staff_confirmed"
                ? "Staff confirmed a community report of meaningful AI assistance."
                : "The submitter disclosed meaningful AI assistance."
            }
          >
            <SparkIcon size={10} />
          </span>
        )}
        {lowOrig && (
          <span
            className="pill shrink-0 bg-lineage px-1.5 whitespace-nowrap text-ink"
            title="Low originality: dampened in rankings"
          >
            Low orig
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2" title="Composite Signal Score">
        <span
          aria-hidden
          className={`hidden h-1.5 w-16 overflow-hidden rounded-full @md:block ${isCurrent ? "bg-card/15" : "bg-ink/10"}`}
        >
          <span
            className={`block h-full rounded-full ${isCurrent ? "bg-safe" : lowOrig ? "bg-lineage" : "bg-cta"}`}
            style={{ width: `${Math.max(0, Math.min(100, node.signal))}%` }}
          />
        </span>
        <span className={`w-6 text-right font-mono text-xs font-bold tabular-nums ${isCurrent ? "text-safe" : "text-ink/70"}`}>
          {Math.round(node.signal)}
        </span>
      </span>
    </Link>
  );
}

function Branch({
  parentId,
  childrenMap,
  currentId,
  depth,
}: {
  parentId: string | null;
  childrenMap: Map<string | null, LineageNode[]>;
  currentId?: string;
  depth: number;
}) {
  const nodes = childrenMap.get(parentId) ?? [];
  if (nodes.length === 0) return null;
  return (
    <ul className={depth > 0 ? "ml-4 border-l-2 border-lineage pl-3" : ""}>
      {nodes.map((n) => (
        <li key={n.id} className="relative mt-2 first:mt-0">
          {depth > 0 && (
            <span aria-hidden className="absolute top-1/2 -left-3 h-0.5 w-3 -translate-y-1/2 bg-lineage" />
          )}
          <NodeRow node={n} currentId={currentId} />
          {depth < 12 && (
            <Branch parentId={n.id} childrenMap={childrenMap} currentId={currentId} depth={depth + 1} />
          )}
        </li>
      ))}
    </ul>
  );
}

export function ForkLineageTree({
  nodes,
  currentId,
  title = "Fork lineage",
  help,
}: {
  nodes: LineageNode[];
  currentId?: string;
  title?: string;
  help?: React.ReactNode;
}) {
  if (nodes.length === 0) return null;
  const childrenMap = buildChildren(nodes);
  return (
    <section aria-label={title} className="@container flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-sm font-bold tracking-wide text-ink/70 uppercase">
        <ForkIcon size={14} className="text-lineage" /> {title}
        {help}
      </h2>
      <Branch parentId={null} childrenMap={childrenMap} currentId={currentId} depth={0} />
      <p className="text-[11px] text-ink/50">
        Upstream originals sit at the top. Low-originality forks score lower by design.
      </p>
    </section>
  );
}
