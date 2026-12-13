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

const NUL = "\u0000";

/** Um passo do caminho até um valor: o nome do campo (ou a posição na lista) e o passo de cima. */
interface Step { key: string; up: Step | null }

/**
 * Onde está o primeiro caractere nulo (U+0000) de um valor lido de JSON: o caminho até ele, no formato que a
 * validação usa ("a.b.1"; "" é o próprio valor), ou null quando não há nenhum. Olha os textos e os nomes dos campos.
 * O PostgreSQL não guarda esse caractere em text nem em jsonb: um valor com ele derrubaria a gravação lá adiante.
 * A busca usa uma pilha própria, sem recursão, porque a profundidade do valor vem de quem pediu.
 */
export function findNulPath(root: unknown): string | null {
  const pending: { value: unknown; at: Step | null }[] = [{ value: root, at: null }];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { value, at } = next;
    if (at?.key.includes(NUL) || (typeof value === "string" && value.includes(NUL))) return pathOf(at);
    if (value === null || typeof value !== "object") continue;
    // empilhados de trás para a frente, para saírem na ordem de leitura
    const keys = Array.isArray(value) ? Array.from(value.keys(), String) : Object.keys(value);
    for (let i = keys.length - 1; i >= 0; i--) {
      const key = keys[i]!;
      pending.push({ value: (value as Record<string, unknown>)[key], at: { key, up: at } });
    }
  }
  return null;
}

/** O caminho escrito por extenso. O caractere nulo de um nome de campo aparece como as seis letras de "\u0000". */
function pathOf(last: Step | null): string {
  const keys: string[] = [];
  for (let step = last; step; step = step.up) keys.push(step.key.replaceAll(NUL, "\\u0000"));
  return keys.reverse().join(".");
}
