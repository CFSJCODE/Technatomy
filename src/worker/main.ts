/**
 * Worker de geração (processo separado do servidor web: `npm run worker`).
 * - acorda por LISTEN/NOTIFY (canal technatomy_jobs) com varredura de segurança a cada 5 s;
 * - respeita maxConcurrentJobs das configurações;
 * - não executa código produzido pela IA: só chama a API, compila dados e grava no banco.
 */
import { hostname } from "node:os";
import { loadEnv } from "../../scripts/env";
loadEnv();
// LISTEN/NOTIFY precisa de conexão de sessão (no Supabase: pooler 5432 ou conexão direta, não o 6543).
if (process.env.WORKER_DATABASE_URL) process.env.DATABASE_URL = process.env.WORKER_DATABASE_URL;

const { db, asSystem, closeDb } = await import("../server/db");
const { claimNextJob, recoverStaleJobs } = await import("../server/ai/jobs");
const { runGeneration, failJob } = await import("../server/ai/pipeline");
const { getActiveApiKey } = await import("../server/ai/credentials");
const { AnthropicSceneGenerator } = await import("../server/ai/generator");
const { getAiSettings } = await import("../server/ai/settings");
const { PipelineError } = await import("../server/ai/pipeline");

const workerId = `${hostname()}:${process.pid}`;
let running = 0;
let stopping = false;

const log = (msg: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), worker: workerId, msg, ...extra }));

async function makeGenerator(opts: { timeoutMs: number; maxRetries: number }) {
  const cred = await getActiveApiKey();
  if (!cred) throw new PipelineError("Nenhuma chave da API da Anthropic está cadastrada. Um administrador precisa cadastrá-la em /admin.");
  return new AnthropicSceneGenerator(cred.apiKey, opts);
}

async function tick() {
  if (stopping) return;
  const { maxConcurrentJobs } = await asSystem(getAiSettings);
  while (running < maxConcurrentJobs && !stopping) {
    const job = await claimNextJob(workerId);
    if (!job) return;
    running++;
    log("job.start", { job: job.id, mode: job.mode, attempt: job.attempts });
    runGeneration(job, makeGenerator)
      .then((versionId) => log("job.done", { job: job.id, versionId }))
      .catch(async (e) => { await failJob(job, e); log("job.failed", { job: job.id, error: e instanceof Error ? e.message : String(e) }); })
      .finally(() => { running--; void tick(); });
  }
}

const stale = await recoverStaleJobs();
log("worker.ready", stale);
await db().listen("technatomy_jobs", () => void tick());
const interval = setInterval(() => void tick().catch((e) => log("tick.error", { error: String(e) })), 5000);
void tick();

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    stopping = true;
    clearInterval(interval);
    log("worker.stopping", { running });
    const until = Date.now() + 30_000;
    while (running > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
    await closeDb();
    process.exit(0);
  });
}
