import { NATURE_LABEL } from "@/lib/catalog";
import type { Nature } from "@/scene/schema";

/** Selo da natureza do dado: abreviação textual + título completo (nunca só cor). */
export function NatureBadgeStatic({ nature }: { nature: Nature }) {
  const n = NATURE_LABEL[nature];
  return <abbr title={`${n.label}: ${n.hint}`} className="rounded border border-[var(--tn-border-input)] px-1 py-px font-mono text-[10px] tracking-wide text-[var(--tn-text-muted)] no-underline">{n.short}</abbr>;
}
