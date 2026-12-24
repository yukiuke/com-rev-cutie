"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { banIpAction, previewIpBanAction, unbanIpAction, type IpBanPreview } from "@/app/admin/actions";
import type { IpBanRow } from "@/lib/adminQueries";
import { relativeTime } from "@/lib/format";
import { BAN_DURATION_LABEL, BAN_DURATIONS, ipVersion } from "@/lib/validation/schemas";
import { fmtDateTime } from "./format";
import { ActionDialog, Btn, EmptyRow, localToIso, noteOf, ResultLine, rowClass, Th, useActionRunner, useRowKeys } from "./primitives";

/** Ranges at least this wide need a typed confirmation. */
const BROAD_PREFIX = { 4: 24, 6: 48 } as const;

function isBroad(cidr: string) {
  const [ip = "", prefix] = cidr.split("/");
  const v = ipVersion(ip);
  return v !== 0 && prefix !== undefined && Number(prefix) < BROAD_PREFIX[v];
}

const input = "rounded-lg border border-ink/15 bg-canvas px-2 py-1.5 text-sm";

export function IpBanForm({ initialCidr }: { initialCidr: string }) {
  const [cidr, setCidr] = useState(initialCidr);
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState<(typeof BAN_DURATIONS)[number]>("30d");
  const [until, setUntil] = useState("");
  const [preview, setPreview] = useState<IpBanPreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [previewing, startPreview] = useTransition();
  const { result, run, pending } = useActionRunner();

  const doPreview = () => startPreview(async () => setPreview(await previewIpBanAction(cidr)));
  const ready = preview?.ok && preview.cidr && !preview.includesYou && reason.trim().length >= 3 && (duration !== "custom" || until);
  const submit = () =>
    run(
      () =>
        banIpAction({
          cidr,
          reason,
          duration,
          until: duration === "custom" ? localToIso(until) : undefined,
        }),
      () => {
        setCidr("");
        setReason("");
        setPreview(null);
      },
    );

  return (
    <section className="tile flex flex-col gap-3 p-4" aria-labelledby="new-ip-ban">
      <h2 id="new-ip-ban" className="text-sm font-bold uppercase tracking-wide text-ink/60">
        New IP ban
      </h2>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          IP or CIDR
          <input
            value={cidr}
            onChange={(e) => {
              setCidr(e.target.value);
              setPreview(null);
            }}
            onBlur={() => cidr.trim() && doPreview()}
            placeholder="203.0.113.7 or 203.0.113.0/24"
            className={`${input} font-mono`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Duration
          <select value={duration} onChange={(e) => setDuration(e.target.value as typeof duration)} className={input}>
            {BAN_DURATIONS.map((d) => (
              <option key={d} value={d}>
                {BAN_DURATION_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {duration === "custom" && (
        <label className="flex max-w-xs flex-col gap-1 text-xs font-semibold">
          Ban until
          <input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} className={input} />
        </label>
      )}

      {preview && !preview.ok && <ResultLine result={{ ok: false, error: preview.error }} />}
      {preview?.ok && (
        <div className="rounded-xl bg-canvas p-3 text-sm">
          <p>
            <span className="font-mono font-semibold">{preview.cidr}</span> matches{" "}
            <strong>
              {preview.users.length}
              {preview.more ? "+" : ""}
            </strong>{" "}
            account{preview.users.length === 1 ? "" : "s"} seen in the retention window.
          </p>
          {preview.includesYou && (
            <p className="mt-1 rounded-lg bg-lineage px-2 py-1 font-semibold">This range includes your own IP. Pick a narrower one.</p>
          )}
          {preview.users.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1">
              {preview.users.map((u) => (
                <Link key={u.id} href={`/admin/users/${u.id}`} className={`pill ${u.role === "user" ? "bg-ink/10 text-ink" : "bg-ink text-card"}`}>
                  @{u.username}
                </Link>
              ))}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={doPreview} disabled={!cidr.trim() || previewing}>
          {previewing ? "Checking..." : "Preview impact"}
        </Btn>
        <Btn
          variant="danger"
          disabled={!ready || pending}
          onClick={() => (preview?.ok && isBroad(preview.cidr) ? setConfirming(true) : void submit())}
        >
          Ban range
        </Btn>
        <ResultLine result={result} />
      </div>

      {confirming && preview?.ok && (
        <ActionDialog
          open
          onClose={() => setConfirming(false)}
          title={`Ban a broad range: ${preview.cidr}`}
          description="Wide ranges can block whole ISPs or campuses. Make sure that's what you want."
          requireText={preview.cidr}
          confirmLabel="Ban range"
          confirmVariant="danger"
          onSubmit={() => submit()}
        />
      )}
    </section>
  );
}

export function IpBansTable({ rows }: { rows: IpBanRow[] }) {
  const [lift, setLift] = useState<IpBanRow | null>(null);
  const { result, run } = useActionRunner();
  const keys = useRowKeys(rows, { onOpen: (b) => b.active && setLift(b) });

  return (
    <div className="flex flex-col gap-2">
      <ResultLine result={result} />
      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Range</Th>
              <Th>Reason</Th>
              <Th>Known accounts</Th>
              <Th>Created</Th>
              <Th>Expires</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={6}>No IP bans.</EmptyRow>}
            {rows.map((b, i) => (
              <tr key={b.id} data-row-index={i} onClick={() => keys.setActive(i)} className={rowClass(keys.active === i, false)}>
                <td className="px-2 py-2 font-mono font-semibold">
                  {b.cidr}
                  {!b.active && <span className="pill ml-2 bg-ink/10 text-ink">{b.revokedAt ? "Lifted" : "Expired"}</span>}
                </td>
                <td className="max-w-sm px-2 py-2">{b.reason}</td>
                <td className="px-2 py-2 font-mono">
                  <Link href={`/admin/users?q=${encodeURIComponent(b.cidr)}`} className="underline-offset-2 hover:underline">
                    {b.knownUsers}
                  </Link>
                </td>
                <td className="px-2 py-2 text-xs text-ink/70">
                  <span title={fmtDateTime(b.createdAt)}>{relativeTime(b.createdAt)}</span> by @{b.createdByUsername ?? "?"}
                </td>
                <td className="px-2 py-2 text-xs">{b.expiresAt ? fmtDateTime(b.expiresAt) : "Never"}</td>
                <td className="px-2 py-2 text-right">
                  {b.active && (
                    <Btn size="sm" onClick={() => setLift(b)}>
                      Lift
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lift && (
        <ActionDialog
          open
          onClose={() => setLift(null)}
          title={`Lift the ban on ${lift.cidr}`}
          fields={[{ name: "note", label: "Note", kind: "textarea", maxLength: 500 }]}
          confirmLabel="Lift ban"
          onSubmit={(v) => run(() => unbanIpAction({ banId: lift.id, note: noteOf(v.note) }))}
        />
      )}
    </div>
  );
}
