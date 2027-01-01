import Link from "next/link";
import type { FaqId } from "@/content/faq";

export function HelpLink({ id, label, dark = false }: { id: FaqId; label: string; dark?: boolean }) {
  return (
    <Link
      href={`/faq#${id}`}
      aria-label={label}
      title={label}
      className={`inline-grid size-4 shrink-0 place-items-center rounded-full align-middle font-mono text-[10px] leading-none font-bold normal-case transition ${
        dark ? "bg-card/10 text-card/60 hover:bg-cta hover:text-ink" : "bg-ink/5 text-ink/50 hover:bg-cta hover:text-ink"
      }`}
    >
      ?
    </Link>
  );
}
