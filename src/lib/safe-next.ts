/**
 * Destino pós-login: aceita só caminhos internos.
 * "//host" e "/\host" são interpretados pelo navegador como URL de outro site (redirecionamento aberto), e
 * caracteres de controle podem ser removidos na normalização da URL, recriando um desses prefixos.
 */
export function safeNextPath(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string") return fallback;
  return /^\/(?![/\\])[^\\\u0000-\u001f\u007f]*$/.test(next) ? next : fallback;
}
