import Anthropic from "@anthropic-ai/sdk";

/** Único endereço para onde a chave guardada no cofre pode ser enviada. */
export const ANTHROPIC_API_URL = "https://api.anthropic.com";

export interface ClientOptions {
  timeoutMs: number; maxRetries: number;
  /** Só para testes: aponta o SDK para um servidor local que imita a API. */
  baseURL?: string;
}

/**
 * Cliente da API da Anthropic para a chave do cofre. Todo uso da chave passa por aqui.
 *
 * O endereço é fixado porque o SDK, quando não recebe `baseURL`, usa a variável de ambiente ANTHROPIC_BASE_URL.
 * Ferramentas de desenvolvimento definem essa variável para os seus próprios fins; sem fixar, a chave do
 * administrador seria enviada a esse outro endereço sem nenhum aviso.
 */
export function anthropicClient(apiKey: string, opts: ClientOptions): Anthropic {
  return new Anthropic({ apiKey, baseURL: opts.baseURL ?? ANTHROPIC_API_URL, timeout: opts.timeoutMs, maxRetries: opts.maxRetries });
}
