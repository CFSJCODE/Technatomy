/**
 * Leituras do pedido que valem para toda rota. Funções puras: não tocam banco, sessão nem ambiente,
 * por isso são testadas sem servidor (tests/unit/request-guards.test.ts).
 */
import { isIP } from "node:net";

/**
 * O endereço de quem pediu: a primeira entrada de X-Forwarded-For, e só quando ela é um endereço IP puro.
 * O valor vai para uma coluna inet (auditoria) e para a chave do limite de requisições. Qualquer outra coisa
 * (nome, endereço com porta, com máscara ou com zona) vira "sem endereço", em vez de derrubar a gravação.
 * As entradas seguintes não servem de reserva: são dos proxies do caminho, não de quem pediu.
 */
export function parseClientIp(forwardedFor: string | null | undefined): string | undefined {
  const first = forwardedFor?.split(",")[0]?.trim();
  // isIP aceita a zona de um IPv6 (fe80::1%eth0), que o tipo inet do PostgreSQL recusa.
  return first && isIP(first) !== 0 && !first.includes("%") ? first : undefined;
}

/**
 * O corpo foi declarado como JSON? Vale o tipo em si (o que vem antes do primeiro ";"), sem diferenciar
 * maiúsculas. "application/json" escrito num parâmetro, como em "text/plain; a=application/json", não conta:
 * esse é um tipo que um formulário de outro site consegue mandar sem passar pela checagem de CORS.
 */
export function isJsonContentType(contentType: string | null | undefined): boolean {
  return contentType?.split(";")[0]?.trim().toLowerCase() === "application/json";
}
