"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { paletteSearchAction, type PaletteResults } from "@/app/admin/actions";
import { isTypingTarget, Kbd } from "./primitives";

export interface NavItem {
  href: string;
  label: string;
  /** Second key of the `g` chord. */
  key: string;
  badge?: number;
}

export function AdminShell({
  nav,
  roleLabel,
  username,
  children,
}: {
  nav: NavItem[];
  roleLabel: string;
  username: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const chord = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (chord.current && Date.now() - chord.current < 1200) {
        chord.current = null;
        const item = nav.find((n) => n.key === e.key);
        if (item) {
          e.preventDefault();
          router.push(item.href);
        }
        return;
      }
      if (e.key === "g") {
        chord.current = Date.now();
      } else if (e.key === "/") {
        const input = document.getElementById("admin-search");
        if (input) {
          e.preventDefault();
          input.focus();
        }
      } else if (e.key === "?") {
        setHelpOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav, router]);

  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));

  return (
    <div className="mx-auto grid w-full max-w-[1600px] gap-4 p-4 sm:p-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <aside className="tile-dark flex h-fit flex-col gap-1 p-3 lg:sticky lg:top-4">
        <div className="px-2 pb-2">
          <p className="text-xs font-bold uppercase tracking-wide text-card/60">Admin</p>
          <p className="truncate text-sm font-semibold">
            @{username} <span className="text-safe">· {roleLabel}</span>
          </p>
        </div>
        <nav aria-label="Admin sections" className="flex flex-col gap-0.5">
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={isActive(n.href) ? "page" : undefined}
              className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-sm font-medium transition ${
                isActive(n.href) ? "bg-cta text-ink" : "text-card/80 hover:bg-card/10 hover:text-card"
              }`}
            >
              <span>{n.label}</span>
              <span className="flex items-center gap-1.5">
                {!!n.badge && <span className="pill bg-lineage text-ink">{n.badge}</span>}
                <span className="font-mono text-[0.65rem] opacity-50">g{n.key}</span>
              </span>
            </Link>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="mt-2 flex items-center justify-between rounded-lg border border-card/20 px-2 py-1.5 text-left text-xs text-card/70 hover:border-cta hover:text-card"
        >
          Jump to... <span className="font-mono">Ctrl K</span>
        </button>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="rounded-lg px-2 py-1 text-left text-xs text-card/60 hover:text-card"
        >
          Keyboard shortcuts <span className="font-mono">?</span>
        </button>
      </aside>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} nav={nav} />
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} nav={nav} />
    </div>
  );
}

interface PaletteItem {
  key: string;
  label: string;
  hint: string;
  href: string;
}

function CommandPalette({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: NavItem[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PaletteResults>({ users: [], projects: [] });
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQ("");
      setIndex(0);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) {
      setResults({ users: [], projects: [] });
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await paletteSearchAction(q);
      if (!cancelled) setResults(r);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  const needle = q.trim().toLowerCase();
  const items: PaletteItem[] = [
    ...nav
      .filter((n) => !needle || n.label.toLowerCase().includes(needle))
      .map((n) => ({ key: `nav:${n.href}`, label: n.label, hint: "Section", href: n.href })),
    ...results.users.map((u) => ({ key: `u:${u.id}`, label: `@${u.username}`, hint: `User · ${u.role}`, href: `/admin/users/${u.id}` })),
    ...results.projects.flatMap((p) => [
      { key: `p:${p.id}`, label: p.name, hint: "Project page", href: `/p/${p.slug}` },
      {
        key: `pr:${p.id}`,
        label: `${p.name}: reviews`,
        hint: "Moderate reviews",
        href: `/admin/reviews?q=${encodeURIComponent(p.slug)}&status=all`,
      },
    ]),
  ];
  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-label="Command palette"
      className="mx-auto mt-[12vh] w-full max-w-xl rounded-tile bg-card p-0 text-ink shadow-2xl backdrop:bg-ink/50"
    >
      {open && (
        <div className="flex flex-col">
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(items[index]);
              }
            }}
            placeholder="Jump to a section, user or project..."
            className="border-b border-ink/10 bg-transparent px-4 py-3 text-base outline-none"
          />
          <ul role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
            {items.length === 0 && <li className="px-3 py-4 text-sm text-ink/60">No matches.</li>}
            {items.map((item, i) => (
              <li key={item.key} role="option" aria-selected={i === index}>
                <button
                  type="button"
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => go(item)}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${
                    i === index ? "bg-cta/30" : ""
                  }`}
                >
                  <span className="truncate font-medium">{item.label}</span>
                  <span className="shrink-0 text-xs text-ink/60">{item.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </dialog>
  );
}

function ShortcutHelp({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: NavItem[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const rows: [ReactNode, string][] = [
    [<Kbd key="k">Ctrl K</Kbd>, "Command palette"],
    [<Kbd key="s">/</Kbd>, "Focus search"],
    [
      <span key="jk">
        <Kbd>j</Kbd> <Kbd>k</Kbd>
      </span>,
      "Next / previous row",
    ],
    [<Kbd key="x">x</Kbd>, "Select row"],
    [<Kbd key="o">Enter</Kbd>, "Open row actions"],
    [<Kbd key="e">Esc</Kbd>, "Clear selection / close"],
    ...nav.map((n): [ReactNode, string] => [<Kbd key={n.key}>g {n.key}</Kbd>, `Go to ${n.label}`]),
  ];

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-label="Keyboard shortcuts"
      className="m-auto w-full max-w-md rounded-tile bg-card p-5 text-ink shadow-2xl backdrop:bg-ink/50"
    >
      <h2 className="mb-3 text-lg font-bold">Keyboard shortcuts</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([k, label]) => (
          <div key={label} className="contents">
            <dt>{k}</dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={onClose} className="mt-4 text-sm font-semibold underline">
        Close
      </button>
    </dialog>
  );
}
