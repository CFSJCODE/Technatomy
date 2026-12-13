import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { serverEnv } from "../env";

/**
 * Cifragem envelope (AES-256-GCM):
 *   segredo --(DEK aleatória por credencial)--> ciphertext
 *   DEK     --(KEK = TECHNATOMY_MASTER_KEY)---> wrapped_dek
 * Trocar a KEK exige só re-embrulhar as DEKs (rewrap), sem tocar nos segredos.
 * Em produção a KEK deve vir de um KMS/secret manager, não de arquivo .env.
 */
export interface SealedSecret {
  ciphertext: Buffer; iv: Buffer; tag: Buffer;
  wrappedDek: Buffer; dekIv: Buffer; dekTag: Buffer;
}

function gcmEncrypt(key: Buffer, plain: Buffer, aad: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([c.update(plain), c.final()]);
  return { ciphertext, iv, tag: c.getAuthTag() };
}

function gcmDecrypt(key: Buffer, ciphertext: Buffer, iv: Buffer, tag: Buffer, aad: string) {
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ciphertext), d.final()]);
}

/** aad liga o ciphertext ao seu contexto (ex.: id da credencial): trocar linhas no banco falha a verificação. */
export function seal(secret: string, aad: string, kek: Buffer = serverEnv.masterKey): SealedSecret {
  const dek = randomBytes(32);
  try {
    const data = gcmEncrypt(dek, Buffer.from(secret, "utf8"), aad);
    const wrapped = gcmEncrypt(kek, dek, `dek:${aad}`);
    return { ...data, wrappedDek: wrapped.ciphertext, dekIv: wrapped.iv, dekTag: wrapped.tag };
  } finally {
    dek.fill(0);
  }
}

export function unseal(s: SealedSecret, aad: string, kek: Buffer = serverEnv.masterKey): string {
  const dek = gcmDecrypt(kek, s.wrappedDek, s.dekIv, s.dekTag, `dek:${aad}`);
  try {
    return gcmDecrypt(dek, s.ciphertext, s.iv, s.tag, aad).toString("utf8");
  } finally {
    dek.fill(0);
  }
}

/** Re-embrulha a DEK com uma nova KEK (rotação da chave-mestra). */
export function rewrap(s: SealedSecret, aad: string, oldKek: Buffer, newKek: Buffer): SealedSecret {
  const dek = gcmDecrypt(oldKek, s.wrappedDek, s.dekIv, s.dekTag, `dek:${aad}`);
  try {
    const w = gcmEncrypt(newKek, dek, `dek:${aad}`);
    return { ...s, wrappedDek: w.ciphertext, dekIv: w.iv, dekTag: w.tag };
  } finally {
    dek.fill(0);
  }
}

/** Dica exibível: prefixo + 4 últimos caracteres. Nunca devolva mais que isso ao frontend. */
export function keyHint(secret: string): string {
  const s = secret.trim();
  const prefix = s.startsWith("sk-ant-") ? "sk-ant-" : s.slice(0, 3);
  return `${prefix}…${s.slice(-4)}`;
}

/** Remove de um texto qualquer coisa com formato de chave Anthropic (defesa para logs e mensagens de erro). */
export function redactSecrets(text: string): string {
  return text.replace(/sk-ant-[A-Za-z0-9_\-]{8,}/g, "sk-ant-[REDACTED]");
}
