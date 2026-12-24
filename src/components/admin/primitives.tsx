"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import type { ActionResult } from "@/app/actions";

// ============================================================================
// BUTTONS & PILLS
// ============================================================================
type Variant = "primary" | "secondary" | "danger" | "ghost";

const VARIANT: Record<Variant, string> = {
  primary: "bg-ink text-card hover:brightness-125",
  secondary: "border border-ink/20 bg-card text-ink hover:border-cta",
  danger: "bg-lineage text-ink hover:brightness-105",
  ghost: "text-ink/70 hover:bg-ink/5 hover:text-ink",
};

export function Btn({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  const sz = size === "sm" ? "rounded-lg px-2 py-1 text-xs" : "rounded-xl px-3 py-1.5 text-sm";
  return (
    <button
      type="button"
      {...props}
      className={`${sz} font-semibold transition focus-visible:ring-2 focus-visible:ring-cta focus-visible:outline-none disabled:opacity-40 ${VARIANT[variant]} ${className}`}
    />
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-ink/20 bg-card px-1 font-mono text-[0.65rem] font-semibold text-ink/70">
      {children}
    </kbd>
  );
}

// ============================================================================
// ACTION RESULTS
// ============================================================================
export function useActionRunner() {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const router = useRouter();

  const run = useCallback(
    (fn: () => Promise<ActionResult>, onOk?: () => void) =>
      new Promise<ActionResult>((resolve) => {
        startTransition(async () => {
          const res = await fn();
          setResult(res);
          if (res.ok) {
            onOk?.();
            router.refresh();
          }
          resolve(res);
        });
      }),
    [router],
  );

  useEffect(() => {
    if (!result?.ok) return;
    const t = setTimeout(() => setResult(null), 4000);
    return () => clearTimeout(t);
  }, [result]);

  return { pending, result, run, clear: () => setResult(null) };
}

export function ResultLine({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p
      role="status"
      className={`rounded-lg px-3 py-1.5 text-sm font-medium ${result.ok ? "bg-safe text-ink" : "bg-lineage text-ink"}`}
    >
      {result.ok ? result.message : result.error}
    </p>
  );
}

// ============================================================================
// DIALOGS
// ============================================================================
export interface DialogField {
  name: string;
  label: string;
  kind: "textarea" | "text" | "select" | "checkbox" | "datetime";
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  options?: { value: string; label: string }[];
  defaultValue?: string;
  /** Only show this field when another field has the given value. */
  showWhen?: { field: string; equals: string };
  hint?: string;
}

export type DialogValues = Record<string, string | boolean>;

/**
 * Modal for every staff mutation: optional fields (notes, reasons, durations) and an
 * optional type-to-confirm guard for destructive actions.
 */
export function ActionDialog({
  open,
  onClose,
  title,
  description,
  fields = [],
  confirmLabel,
  confirmVariant = "primary",
  requireText,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  fields?: DialogField[];
  confirmLabel: string;
  confirmVariant?: Variant;
  requireText?: string;
  onSubmit: (values: DialogValues) => Promise<ActionResult>;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const initial = useCallback(
    () =>
      Object.fromEntries(
        fields.map((f) => [f.name, f.kind === "checkbox" ? f.defaultValue === "true" : (f.defaultValue ?? "")]),
      ) as DialogValues,
    [fields],
  );
  const [values, setValues] = useState<DialogValues>(initial);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setValues(initial());
      setTyped("");
      setError(null);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open, initial]);

  const visible = (f: DialogField) => !f.showWhen || values[f.showWhen.field] === f.showWhen.equals;
  const missing = fields.some((f) => visible(f) && f.required && f.kind !== "checkbox" && !String(values[f.name] ?? "").trim());
  const blocked = missing || (requireText !== undefined && typed !== requireText) || pending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    startTransition(async () => {
      const res = await onSubmit(values);
      if (res.ok) onClose();
      else setError(res.error);
    });
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-full max-w-lg rounded-tile bg-card p-0 text-ink shadow-2xl backdrop:bg-ink/50"
    >
      {open && (
        <form onSubmit={submit} className="flex flex-col gap-3 p-5">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          {description && <div className="text-sm text-ink/80">{description}</div>}
          {children}
          {fields.filter(visible).map((f) => (
            <FieldInput key={f.name} field={f} value={values[f.name]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />
          ))}
          {requireText !== undefined && (
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Type <span className="font-mono">{requireText}</span> to confirm
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                className="rounded-lg border border-ink/15 bg-canvas px-2 py-1.5 font-mono text-sm font-normal"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-lineage px-3 py-1.5 text-sm font-medium text-ink">
              {error}
            </p>
          )}
          <div className="mt-1 flex justify-end gap-2">
            <Btn variant="ghost" onClick={onClose}>
              Cancel
            </Btn>
            <Btn type="submit" variant={confirmVariant} disabled={blocked}>
              {pending ? "Working..." : confirmLabel}
            </Btn>
          </div>
        </form>
      )}
    </dialog>
  );
}

function FieldInput({
  field: f,
  value,
  onChange,
}: {
  field: DialogField;
  value: string | boolean | undefined;
  onChange: (v: string | boolean) => void;
}) {
  const base = "rounded-lg border border-ink/15 bg-canvas px-2 py-1.5 text-sm font-normal";
  const label = (
    <span>
      {f.label}
      {!f.required && f.kind !== "select" && <span className="font-normal text-ink/50"> (optional)</span>}
    </span>
  );
  if (f.kind === "checkbox") {
    return (
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-ink" />
        {f.label}
      </label>
    );
  }
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold">
      {label}
      {f.kind === "textarea" ? (
        <textarea
          rows={3}
          maxLength={f.maxLength}
          placeholder={f.placeholder}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          className={base}
        />
      ) : f.kind === "select" ? (
        <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={base}>
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={f.kind === "datetime" ? "datetime-local" : "text"}
          maxLength={f.maxLength}
          placeholder={f.placeholder}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          className={`${base} ${f.kind === "text" ? "font-mono" : ""}`}
        />
      )}
      {f.hint && <span className="font-normal text-ink/60">{f.hint}</span>}
    </label>
  );
}

/** `<input type="datetime-local">` value → ISO string with offset, or undefined. */
export function localToIso(v: string | boolean | undefined): string | undefined {
  if (typeof v !== "string" || !v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export const noteOf = (v: string | boolean | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

// ============================================================================
// FILTERS & PAGINATION (URL-driven)
// ============================================================================
export interface FilterSelect {
  name: string;
  label: string;
  options: { value: string; label: string }[];
}

export function FilterBar({
  searchPlaceholder,
  selects = [],
  toggles = [],
}: {
  searchPlaceholder?: string;
  selects?: FilterSelect[];
  toggles?: { name: string; label: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  useEffect(() => setQ(params.get("q") ?? ""), [params]);

  const push = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    router.push(`${pathname}?${next.toString()}`);
  };

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        push({ q: q.trim() });
      }}
      className="flex flex-wrap items-end gap-2"
    >
      {searchPlaceholder && (
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-semibold">
          <span className="flex items-center gap-1">
            Search <Kbd>/</Kbd>
          </span>
          <input
            id="admin-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={searchPlaceholder}
            className="rounded-lg border border-ink/15 bg-card px-2 py-1.5 text-sm font-normal"
          />
        </label>
      )}
      {selects.map((s) => (
        <label key={s.name} className="flex flex-col gap-1 text-xs font-semibold">
          {s.label}
          <select
            value={params.get(s.name) ?? s.options[0]?.value ?? ""}
            onChange={(e) => push({ [s.name]: e.target.value })}
            className="rounded-lg border border-ink/15 bg-card px-2 py-1.5 text-sm font-normal"
          >
            {s.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {toggles.map((t) => (
        <label key={t.name} className="flex items-center gap-2 pb-1.5 text-sm font-medium">
          <input
            type="checkbox"
            checked={params.get(t.name) === "1"}
            onChange={(e) => push({ [t.name]: e.target.checked ? "1" : "" })}
            className="size-4 accent-ink"
          />
          {t.label}
        </label>
      ))}
      {searchPlaceholder && <Btn type="submit">Apply</Btn>}
    </form>
  );
}

export function Pager({ page, hasMore }: { page: number; hasMore: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  if (page <= 1 && !hasMore) return null;
  const href = (p: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    return `${pathname}?${next.toString()}`;
  };
  const cls = "rounded-lg border border-ink/20 px-3 py-1 text-sm font-semibold hover:border-cta";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-end gap-2 text-sm">
      {page > 1 && (
        <Link href={href(page - 1)} className={cls}>
          ← Prev
        </Link>
      )}
      <span className="text-ink/60">Page {page}</span>
      {hasMore && (
        <Link href={href(page + 1)} className={cls}>
          Next →
        </Link>
      )}
    </nav>
  );
}

// ============================================================================
// KEYBOARD
// ============================================================================
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || !!el.closest("dialog[open]");
}

/** Row navigation for admin tables: j/k move, x toggles selection, Enter/o runs `onOpen`. */
export function useRowKeys<T extends { id: string }>(rows: T[], opts: { onOpen?: (row: T) => void } = {}) {
  const [active, setActive] = useState(-1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const onOpen = opts.onOpen;

  useEffect(() => {
    setSelected((s) => new Set([...s].filter((id) => rows.some((r) => r.id === id))));
    setActive((a) => Math.min(a, rows.length - 1));
  }, [rows]);

  const toggle = useCallback((id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        setActive((a) => {
          const n = e.key === "j" ? Math.min(rows.length - 1, a + 1) : Math.max(0, a - 1);
          document.querySelector(`[data-row-index="${n}"]`)?.scrollIntoView({ block: "nearest" });
          return n;
        });
      } else if (e.key === "x" && rows[active]) {
        e.preventDefault();
        toggle(rows[active].id);
      } else if ((e.key === "Enter" || e.key === "o") && rows[active] && onOpen) {
        e.preventDefault();
        onOpen(rows[active]);
      } else if (e.key === "Escape") {
        setSelected(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows, active, toggle, onOpen]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  return {
    active,
    setActive,
    selected,
    toggle,
    toggleAll: () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id))),
    allSelected,
    clear: () => setSelected(new Set()),
  };
}

export function BulkBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="tile-dark sticky top-2 z-10 flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
      <span className="font-semibold">{count} selected</span>
      <div className="flex flex-wrap gap-2">{children}</div>
      <button type="button" onClick={onClear} className="ml-auto text-xs font-semibold text-card/70 hover:text-card">
        Clear <span className="font-mono">(Esc)</span>
      </button>
    </div>
  );
}

export function rowClass(isActive: boolean, isSelected: boolean) {
  return `border-t border-ink/5 align-top transition-colors ${isSelected ? "bg-cta/25" : isActive ? "bg-cta/10" : "hover:bg-ink/[0.03]"} ${isActive ? "outline-2 -outline-offset-2 outline-cta" : ""}`;
}

export function Th({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <th scope="col" className={`px-2 py-2 text-left text-[0.7rem] font-bold uppercase tracking-wide text-ink/60 ${className}`}>
      {children}
    </th>
  );
}

export function EmptyRow({ cols, children = "Nothing matches these filters." }: { cols: number; children?: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-2 py-8 text-center text-sm text-ink/60">
        {children}
      </td>
    </tr>
  );
}
