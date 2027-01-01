import type { ReactNode } from "react";

export function PageHeader({ title, blurb, actions }: { title: string; blurb?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {blurb && <p className="mt-0.5 max-w-3xl text-sm text-ink/70">{blurb}</p>}
      </div>
      {actions}
    </header>
  );
}
