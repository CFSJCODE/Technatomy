/**
 * Dublê de TESTE da API de mensagens da Anthropic: um servidor HTTP local que responde no formato de
 * streaming (SSE) da API. Serve para exercitar o SDK de verdade — montagem da requisição, acúmulo do stream,
 * leitura de stop_reason e de usage — sem rede e sem custo.
 *
 * O que ele NÃO prova: que a API real aceita a requisição (schema, modelo, cabeçalhos beta) nem a qualidade
 * da resposta. Isso só uma chamada com chave real mostra (ver docs/TESTING.md).
 */
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";

export interface RecordedRequest { method: string; url: string; headers: http.IncomingHttpHeaders; body: any }
type Handler = (req: RecordedRequest, res: http.ServerResponse) => void | Promise<void>;

export type FakeBlock =
  | { type: "text"; text: string }
  | { type: "thinking" }
  | { type: "fallback"; from: string; to: string };

export interface FakeMessage {
  model?: string;
  blocks: FakeBlock[];
  stopReason: "end_turn" | "max_tokens" | "refusal";
  refusalCategory?: string | null;
  usage?: { input?: number; output?: number; cacheRead?: number; cacheCreation?: number };
  /** usage.iterations como a API devolve quando há fallback. */
  iterations?: unknown[];
}

/** Eventos de uma resposta completa, na ordem em que a API os envia. O texto sai em vários deltas. */
export function messageEvents(m: FakeMessage): object[] {
  const u = { input: 1200, output: 3400, cacheRead: 0, cacheCreation: 0, ...m.usage };
  const events: object[] = [{
    type: "message_start",
    message: {
      id: "msg_teste", type: "message", role: "assistant", model: m.model ?? "claude-opus-5-5", content: [],
      stop_reason: null, stop_sequence: null, stop_details: null,
      usage: { input_tokens: u.input, output_tokens: 1, cache_creation_input_tokens: u.cacheCreation, cache_read_input_tokens: u.cacheRead },
    },
  }];
  m.blocks.forEach((b, index) => {
    if (b.type === "thinking") {
      events.push({ type: "content_block_start", index, content_block: { type: "thinking", thinking: "", signature: "" } });
      events.push({ type: "content_block_delta", index, delta: { type: "signature_delta", signature: "assinatura-de-teste" } });
    } else if (b.type === "fallback") {
      events.push({ type: "content_block_start", index, content_block: { type: "fallback", from: { model: b.from }, to: { model: b.to }, trigger: { type: "refusal", category: "cyber" } } });
    } else {
      events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (let i = 0; i < b.text.length; i += 700) events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: b.text.slice(i, i + 700) } });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({
    type: "message_delta",
    delta: {
      stop_reason: m.stopReason, stop_sequence: null,
      stop_details: m.stopReason === "refusal" ? { type: "refusal", category: m.refusalCategory ?? null, explanation: null } : null,
    },
    usage: { output_tokens: u.output, ...(m.iterations ? { iterations: m.iterations } : {}) },
  });
  events.push({ type: "message_stop" });
  return events;
}

/** Escreve os eventos como SSE. Com `stallAfter`, envia só os primeiros N e deixa a conexão aberta (chamada que não termina). */
export function writeSse(res: http.ServerResponse, events: object[], opts: { stallAfter?: number } = {}) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_teste" });
  const send = opts.stallAfter === undefined ? events : events.slice(0, opts.stallAfter);
  for (const e of send) res.write(`event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`);
  if (opts.stallAfter === undefined) res.end();
}

export function writeApiError(res: http.ServerResponse, status: number, type: string, message: string) {
  res.writeHead(status, { "content-type": "application/json", "request-id": "req_teste" });
  res.end(JSON.stringify({ type: "error", error: { type, message } }));
}

export async function startFakeAnthropic() {
  const requests: RecordedRequest[] = [];
  const sockets = new Set<Socket>();
  let handler: Handler = (_req, res) => writeApiError(res, 500, "api_error", "sem resposta roteirizada");
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const recorded: RecordedRequest = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") };
    requests.push(recorded);
    await handler(recorded, res);
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    respond(h: Handler) { handler = h; },
    reply(m: FakeMessage) { handler = (_req, res) => writeSse(res, messageEvents(m)); },
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
export type FakeAnthropic = Awaited<ReturnType<typeof startFakeAnthropic>>;
