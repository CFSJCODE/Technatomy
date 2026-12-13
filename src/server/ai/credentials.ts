import Anthropic from "@anthropic-ai/sdk";
import { asSystem, type Tx } from "../db";
import { keyHint, redactSecrets, seal, unseal } from "../crypto/vault";
import { audit } from "../audit";

/**
 * Ciclo de vida da chave da Anthropic. A chave em claro só existe:
 *  (1) no corpo da requisição de cadastro (HTTPS), (2) na memória do processo ao chamar a API.
 * Nunca é logada, nunca volta ao frontend (só key_hint), nunca vai para NEXT_PUBLIC_*.
 */
const KEY_RE = /^sk-ant-[A-Za-z0-9_\-]{20,300}$/;

export interface CredentialView {
  id: string; label: string; keyHint: string; status: string; createdAt: Date;
  lastValidatedAt: Date | null; lastError: string | null; revokedAt: Date | null;
}

export function looksLikeAnthropicKey(k: string) { return KEY_RE.test(k.trim()); }

export async function listCredentials(tx: Tx): Promise<CredentialView[]> {
  const rows = await tx<{ id: string; label: string; key_hint: string; status: string; created_at: Date; last_validated_at: Date | null; last_error: string | null; revoked_at: Date | null }[]>`
    select id, label, key_hint, status, created_at, last_validated_at, last_error, revoked_at
    from ai_credentials order by created_at desc limit 50`;
  return rows.map((r) => ({ id: r.id, label: r.label, keyHint: r.key_hint, status: r.status, createdAt: r.created_at, lastValidatedAt: r.last_validated_at, lastError: r.last_error, revokedAt: r.revoked_at }));
}

/** Cadastra/substitui: a chave anterior ativa é revogada na mesma transação (há no máximo uma ativa). */
export async function storeCredential(tx: Tx, input: { apiKey: string; label: string; actorId: string; ip?: string }) {
  const apiKey = input.apiKey.trim();
  if (!looksLikeAnthropicKey(apiKey)) throw new Error("Formato de chave inválido (esperado sk-ant-…).");
  const id = crypto.randomUUID();
  const s = seal(apiKey, `cred:${id}`);
  await tx`update ai_credentials set status = 'revoked', revoked_at = now() where provider = 'anthropic' and revoked_at is null`;
  await tx`insert into ai_credentials (id, label, ciphertext, iv, tag, wrapped_dek, dek_iv, dek_tag, key_hint, created_by)
    values (${id}, ${input.label}, ${s.ciphertext}, ${s.iv}, ${s.tag}, ${s.wrappedDek}, ${s.dekIv}, ${s.dekTag}, ${keyHint(apiKey)}, ${input.actorId})`;
  await audit(tx, { actorId: input.actorId, action: "credential.stored", targetType: "ai_credential", targetId: id, ip: input.ip, details: { hint: keyHint(apiKey) } });
  return id;
}

export async function revokeCredential(tx: Tx, id: string, actorId: string, ip?: string) {
  const r = await tx`update ai_credentials set status = 'revoked', revoked_at = now() where id = ${id} and revoked_at is null`;
  await audit(tx, { actorId, action: "credential.revoked", targetType: "ai_credential", targetId: id, ip });
  return r.count > 0;
}

/** Há uma chave utilizável? Não decifra nada: serve para recusar um pedido antes de enfileirá-lo. */
export async function hasActiveCredential(tx: Tx): Promise<boolean> {
  const rows = await tx`select 1 from ai_credentials where provider = 'anthropic' and revoked_at is null and status <> 'invalid' limit 1`;
  return rows.length > 0;
}

/** Só o servidor/worker chama isto. Retorna null se não houver chave ativa. */
export async function getActiveApiKey(): Promise<{ id: string; apiKey: string } | null> {
  return asSystem(async (tx) => {
    const [row] = await tx<{ id: string; ciphertext: Buffer; iv: Buffer; tag: Buffer; wrapped_dek: Buffer; dek_iv: Buffer; dek_tag: Buffer }[]>`
      select id, ciphertext, iv, tag, wrapped_dek, dek_iv, dek_tag from ai_credentials
      where provider = 'anthropic' and revoked_at is null and status <> 'invalid' order by created_at desc limit 1`;
    if (!row) return null;
    return { id: row.id, apiKey: unseal({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag, wrappedDek: row.wrapped_dek, dekIv: row.dek_iv, dekTag: row.dek_tag }, `cred:${row.id}`) };
  });
}

export type TestMode = "auth" | "generation";
export interface TestResult { ok: boolean; mode: TestMode; latencyMs: number; detail: string; models?: number; usage?: { input: number; output: number } }

/**
 * Teste de credencial.
 *  - "auth": GET /v1/models (lista de modelos) — confirma a chave SEM consumir tokens.
 *  - "generation": 1 mensagem mínima no modelo mais barato (max_tokens 16). PODE GERAR COBRANÇA (frações de centavo);
 *    a interface avisa antes e o uso é registrado em usage_events.
 */
export async function testCredential(credentialId: string, mode: TestMode, actorId: string, ip?: string): Promise<TestResult> {
  const cred = await getActiveApiKey();
  if (!cred || cred.id !== credentialId) return { ok: false, mode, latencyMs: 0, detail: "Credencial inexistente ou revogada." };
  const client = new Anthropic({ apiKey: cred.apiKey, timeout: 30_000, maxRetries: 1 });
  const t0 = Date.now();
  let result: TestResult;
  try {
    if (mode === "auth") {
      const page = await client.models.list({ limit: 100 });
      result = { ok: true, mode, latencyMs: Date.now() - t0, detail: "Chave aceita pela API.", models: page.data.length };
    } else {
      const msg = await client.messages.create({
        model: "claude-haiku-5-5", max_tokens: 16, thinking: { type: "disabled" },
        messages: [{ role: "user", content: "Responda apenas: ok" }],
      });
      result = { ok: true, mode, latencyMs: Date.now() - t0, detail: `Geração respondeu (stop_reason=${msg.stop_reason}).`, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens } };
    }
  } catch (e) {
    result = { ok: false, mode, latencyMs: Date.now() - t0, detail: describeApiError(e) };
  }
  await asSystem(async (tx) => {
    const status = result.ok ? "valid" : e401(result.detail) ? "invalid" : null;
    await tx`update ai_credentials set last_validated_at = now(), last_error = ${result.ok ? null : result.detail},
      status = coalesce(${status}, status) where id = ${credentialId}`;
    if (mode === "generation") {
      await tx`insert into usage_events (user_id, kind, model, input_tokens, output_tokens, latency_ms, ok, error)
        values (${actorId}, 'credential_test', 'claude-haiku-5-5', ${result.usage?.input ?? 0}, ${result.usage?.output ?? 0}, ${result.latencyMs}, ${result.ok}, ${result.ok ? null : result.detail})`;
    }
    await audit(tx, { actorId, action: "credential.tested", targetType: "ai_credential", targetId: credentialId, ip, details: { mode, ok: result.ok } });
  });
  return result;
}

const e401 = (d: string) => d.startsWith("401");

/** Mensagem de erro segura para exibir/logar (tipos de erro do SDK, sem segredos). */
export function describeApiError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "401 — chave inválida ou revogada na Anthropic.";
  if (e instanceof Anthropic.PermissionDeniedError) return "403 — a chave não tem permissão para este recurso/modelo.";
  if (e instanceof Anthropic.NotFoundError) return "404 — modelo ou recurso não encontrado para esta conta.";
  if (e instanceof Anthropic.RateLimitError) return "429 — limite de taxa da Anthropic atingido.";
  if (e instanceof Anthropic.APIConnectionTimeoutError) return "Tempo esgotado ao falar com a API.";
  if (e instanceof Anthropic.APIUserAbortError || (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError"))) return "Tempo esgotado: a resposta passou do prazo desta execução.";
  if (e instanceof Anthropic.APIConnectionError) return "Falha de conexão com a API da Anthropic.";
  if (e instanceof Anthropic.APIError) return redactSecrets(`${e.status ?? "?"} — ${e.message}`).slice(0, 400);
  return redactSecrets(String(e instanceof Error ? e.message : e)).slice(0, 400);
}

/** Sincroniza ai_models com a Models API (limites reais da conta). Preços permanecem os cadastrados. */
export async function syncModels(actorId: string): Promise<number> {
  const cred = await getActiveApiKey();
  if (!cred) throw new Error("Nenhuma chave ativa.");
  const client = new Anthropic({ apiKey: cred.apiKey, timeout: 30_000, maxRetries: 1 });
  const models: { id: string; display_name: string; max_input_tokens?: number | null; max_tokens?: number | null }[] = [];
  for await (const m of client.models.list({ limit: 100 })) models.push(m as never);
  await asSystem(async (tx) => {
    for (const m of models) {
      await tx`insert into ai_models (id, display_name, max_input_tokens, max_output_tokens, source, enabled)
        values (${m.id}, ${m.display_name}, ${m.max_input_tokens ?? null}, ${m.max_tokens ?? null}, 'models_api', false)
        on conflict (id) do update set display_name = excluded.display_name, max_input_tokens = excluded.max_input_tokens,
          max_output_tokens = excluded.max_output_tokens, source = 'models_api', updated_at = now()`;
    }
    await audit(tx, { actorId, action: "models.synced", details: { count: models.length } });
  });
  return models.length;
}
