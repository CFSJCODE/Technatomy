"use client";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/components/api";
import { supportsServerFallback } from "@/ai/models";
import {
  MIN_TOKENS, ceilingToEnforce, changesOf, disableEffect, initCard, modelOptions, outputCost, reduceCard, sameValues, savedAboveCeiling,
  savedOf, tokenCeiling, tokensInRange, type CardAction, type Draft,
} from "@/lib/profile-form";
import type { AdminModel, AdminProfile } from "@/server/ai/profiles";

type Effort = AdminProfile["effort"];

/** As mesmas palavras que o Studio usa para o esforço. */
const EFFORTS: { value: Effort; label: string }[] = [
  { value: "low", label: "baixo" }, { value: "medium", label: "médio" }, { value: "high", label: "alto" },
  { value: "xhigh", label: "muito alto" }, { value: "max", label: "máximo" },
];

const field = "mt-1 w-full rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-3 py-2";
const btn = "rounded-md px-3 py-2 font-medium disabled:opacity-60";
const hint = "mt-1 text-xs text-[var(--tn-text-subtle)]";

const usd = (v: number) => `US$ ${v.toFixed(2)}`;
const count = (v: number) => v.toLocaleString("pt-BR");

/** Formulário de um perfil de geração dentro do seu cartão, na seção "Perfis de geração" do Control Center. */
export function ProfileEditor({ profile, models, isDefault, othersEnabled }: {
  profile: AdminProfile; models: AdminModel[]; isDefault: boolean;
  /** Há outro perfil habilitado além deste, pelo que está gravado. */
  othersEnabled: boolean;
}) {
  const router = useRouter();
  const uid = useId();
  // Cada passagem de estado do cartão parte do estado atual (reduceCard), nunca de um valor guardado num render antigo.
  const [card, setCard] = useState(() => initCard(savedOf(profile)));
  const dispatch = (action: CardAction) => setCard((c) => reduceCard(c, action));

  // O servidor mandou valores novos. (Remontar o componente com uma `key` também os mostraria, mas tiraria o
  // foco do teclado de dentro do cartão e apagaria uma alteração pendente.)
  const incoming = savedOf(profile);
  if (!sameValues(card.seen, incoming)) setCard(reduceCard(card, { type: "incoming", values: incoming }));

  const { saved, draft } = card;
  const busy = card.sending !== null;
  const msg = card.result && (card.result.kind === "error" ? card.result : { kind: "ok" as const, text: "Perfil salvo." });
  const changes = changesOf(draft, saved);
  const dirty = Object.keys(changes).length > 0;
  const model = models.find((m) => m.id === draft.model);
  const maxTokens = tokenCeiling(model);
  const disabling = disableEffect({ enabled: draft.enabled, isDefault, othersEnabled });

  const edit = (part: Partial<Draft>) => dispatch({ type: "edit", part });

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (!dirty) { dispatch({ type: "nothing" }); return; }
    dispatch({ type: "send", changes });
    const r = await api("/api/admin/profiles", { method: "PATCH", body: { id: profile.id, ...changes } }).catch(() => null);
    if (!r?.ok) { dispatch({ type: "failed", text: r?.data.message ?? "Falha ao salvar." }); return; }
    dispatch({ type: "saved" });
    router.refresh();
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h3 id={`${uid}-title`} className="font-semibold">
          {profile.name}{isDefault && <span className="text-sm font-normal text-[var(--tn-text-muted)]"> — padrão</span>}
        </h3>
        <span className="shrink-0 text-xs text-[var(--tn-text-muted)]">{saved.enabled ? "✓ habilitado" : "⊘ desabilitado"}</span>
      </div>
      <p className="mt-1 text-sm text-[var(--tn-text-muted)]">{profile.description}</p>

      <form onSubmit={onSubmit} aria-labelledby={`${uid}-title`} className="mt-4 space-y-4">
        <div>
          <label className="block">Modelo
            <select value={draft.model} onChange={(e) => edit({ model: e.target.value })} aria-describedby={`${uid}-price`} className={field}>
              {modelOptions(models, saved.model, draft.model).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <p id={`${uid}-price`} className={hint}>
            {model?.inputPrice != null && model.outputPrice != null
              ? `Preço cadastrado: ${usd(model.inputPrice)} por milhão de tokens de entrada e ${usd(model.outputPrice)} por milhão de saída.`
              : "Preço não cadastrado para este modelo."}
            {/* A mesma pergunta que o gerador faz ao catálogo antes de pedir o fallback de recusa. */}
            {supportsServerFallback(draft.model) && " Se este modelo se recusar a responder, a Anthropic pode passar a chamada a outro modelo; cada tentativa é cobrada pelo preço do modelo que a fez."}
          </p>
        </div>

        <label className="block">Esforço
          <select value={draft.effort} onChange={(e) => edit({ effort: e.target.value as Effort })} className={field}>
            {EFFORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>

        <div>
          <label className="block">Limite de tokens de saída
            <input type="number" inputMode="numeric" required min={MIN_TOKENS} max={ceilingToEnforce(changes, maxTokens)} step={1} value={draft.maxTokens}
              onChange={(e) => edit({ maxTokens: e.target.value })} aria-describedby={`${uid}-tokens`} className={`${field} font-mono`} />
          </label>
          <p id={`${uid}-tokens`} className={hint}>
            De {count(MIN_TOKENS)} a {count(maxTokens)}.
            {savedAboveCeiling(changes, saved, maxTokens) && " O limite gravado está acima do que este modelo aceita."}
            {tokensInRange(draft.maxTokens, maxTokens) && model?.outputPrice != null &&
              ` Pelo preço cadastrado deste modelo, ${count(Number(draft.maxTokens))} tokens de saída custam até ${usd(outputCost(Number(draft.maxTokens), model.outputPrice))}.`}
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => edit({ enabled: e.target.checked })} aria-describedby={`${uid}-enabled`} /> Perfil habilitado
          </label>
          <p id={`${uid}-enabled`} className={hint}>
            Só perfis habilitados aparecem no Studio.
            {disabling === "no-profile-left" && " Nenhum outro perfil está habilitado: com este desabilitado, não é possível gerar."}
            {disabling === "default-moves" && " Este é o perfil padrão: desabilitado, quem passa a vir selecionado no Studio é o perfil habilitado com o menor limite de tokens."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button disabled={busy} className={`${btn} bg-[var(--tn-accent)] text-[var(--tn-on-accent)]`}>{busy ? "Salvando…" : "Salvar"}</button>
          <span role="status" className="text-sm text-[var(--tn-text-muted)]">
            {dirty ? "Alterações não salvas." : card.nothingToSave ? "Nenhuma alteração para salvar." : ""}
            {dirty && card.changedElsewhere && " Este perfil foi alterado enquanto você editava: os campos que você não alterou já mostram os valores gravados."}
          </span>
        </div>

        {msg && <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-[var(--tn-danger)]" : "text-[var(--tn-success)]"}>{msg.kind === "error" ? "⚠ " : "✓ "}{msg.text}</p>}
      </form>
    </>
  );
}
