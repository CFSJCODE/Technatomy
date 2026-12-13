import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "./auth/current";
import { can, ForbiddenError, type Permission } from "./auth/rbac";
import { hasRecentReauth, type SessionUser } from "./auth/session";
import { rateLimit } from "./rate-limit";
import { serverEnv } from "./env";
import { redactSecrets } from "./crypto/vault";

import { HttpError } from "./http-error";
import { findNulPath, isJsonContentType, parseClientIp } from "./request-guards";
export { HttpError };

const MAX_JSON_BYTES = 256 * 1024;

export function clientIp(req: NextRequest): string | undefined {
  return parseClientIp(req.headers.get("x-forwarded-for"));
}

/**
 * CSRF: além do SameSite=Lax do cookie, toda requisição que muda estado precisa de Origin
 * igual ao da aplicação (ou Sec-Fetch-Site: same-origin). Requisições sem Origin são recusadas.
 */
function checkOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const allowed = new Set([serverEnv.appOrigin, req.nextUrl.origin]);
  if (origin ? allowed.has(origin) : req.headers.get("sec-fetch-site") === "same-origin") return;
  throw new HttpError(403, "bad_origin", "Origem da requisição não permitida.");
}

/** O corpo passou pelo JSON mas não pela validação: a resposta diz o campo e o motivo, para a tela mostrar ao lado dele. */
function invalid(issues: { path: string; message: string }[]) {
  return NextResponse.json({ error: "validation", issues }, { status: 400 });
}

interface Options<S extends z.ZodType | undefined> {
  permission?: Permission | "public";
  /** Operação sensível: exige reautenticação recente (senha confirmada nos últimos 10 min). */
  sensitive?: boolean;
  body?: S;
  rate?: { limit: number; windowSeconds: number; scope: string };
}

type Handler<S extends z.ZodType | undefined> = (ctx: {
  req: NextRequest; user: SessionUser | null; body: S extends z.ZodType ? z.infer<S> : undefined; ip?: string;
  params: Record<string, string>;
}) => Promise<unknown>;

/**
 * As respostas da API são de uma pessoa só e mudam a cada pedido: nem o navegador nem um cache do caminho deve
 * guardá-las. Vale para toda resposta, inclusive as de erro; a rota que define o próprio Cache-Control fica com o dela.
 */
function noStore(res: Response): Response {
  if (res.headers.has("cache-control")) return res;
  try {
    res.headers.set("cache-control", "no-store");
    return res;
  } catch {
    // Cabeçalhos imutáveis (Response.redirect, a resposta de um fetch): outra resposta, com os mesmos dados.
    const headers = new Headers(res.headers);
    headers.set("cache-control", "no-store");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
}

/** Envoltório único das rotas de API: origem, sessão, permissão, limite, validação, erros sem vazamento e nada em cache. */
export function apiRoute<S extends z.ZodType | undefined = undefined>(opts: Options<S>, handler: Handler<S>) {
  const answer = async (req: NextRequest, segment?: { params?: Promise<Record<string, string>> }): Promise<Response> => {
    try {
      checkOrigin(req);
      const ip = clientIp(req);
      const user = await getCurrentUser();
      const perm = opts.permission ?? "project.read";
      if (perm !== "public") {
        if (!user) throw new HttpError(401, "unauthenticated", "Faça login para continuar.");
        if (!can(user.role, perm)) throw new ForbiddenError(perm);
        if (opts.sensitive && !hasRecentReauth(user)) throw new HttpError(401, "reauth_required", "Confirme sua senha para esta operação.");
      }
      if (opts.rate) {
        const key = `${opts.rate.scope}:${user?.id ?? ip ?? "unknown"}`;
        const r = await rateLimit(key, opts.rate.limit, opts.rate.windowSeconds);
        if (!r.allowed) throw new HttpError(429, "rate_limited", "Muitas requisições. Tente de novo em instantes.");
      }
      const params = (await segment?.params) ?? {};
      // O caractere nulo do endereço (caminho ou consulta) chegaria ao banco como texto e derrubaria a consulta lá.
      if (findNulPath([params, [...req.nextUrl.searchParams]]) !== null) {
        throw new HttpError(400, "bad_request", "O endereço do pedido contém o caractere nulo (U+0000).");
      }
      let body: unknown = undefined;
      if (opts.body) {
        const len = Number(req.headers.get("content-length") ?? 0);
        if (len > MAX_JSON_BYTES) throw new HttpError(413, "too_large", "Corpo da requisição grande demais.");
        if (!isJsonContentType(req.headers.get("content-type"))) throw new HttpError(415, "bad_content_type", "Envie JSON.");
        const text = await req.text();
        if (text.length > MAX_JSON_BYTES) throw new HttpError(413, "too_large", "Corpo da requisição grande demais.");
        let raw: unknown;
        try { raw = JSON.parse(text); } catch { throw new HttpError(400, "bad_json", "JSON inválido."); }
        const parsed = opts.body.safeParse(raw);
        if (!parsed.success) return invalid(parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
        // Depois da validação da rota: a mensagem dela, quando existe, é a que vale, e um campo que ela descarta não conta.
        const nul = findNulPath(parsed.data);
        if (nul !== null) return invalid([{ path: nul, message: "O texto contém o caractere nulo (U+0000), que não pode ser guardado." }]);
        body = parsed.data;
      }
      const result = await handler({ req, user, body: body as never, ip, params });
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
      if (e instanceof ForbiddenError) return NextResponse.json({ error: "forbidden", message: "Você não tem permissão para isso." }, { status: 403 });
      console.error(JSON.stringify({ level: "error", route: req.nextUrl.pathname, error: redactSecrets(String(e instanceof Error ? e.stack ?? e.message : e)) }));
      return NextResponse.json({ error: "internal", message: "Erro interno. O incidente foi registrado." }, { status: 500 });
    }
  };
  return async (req: NextRequest, segment?: { params?: Promise<Record<string, string>> }) => noStore(await answer(req, segment));
}
