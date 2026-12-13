import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { keyHint, redactSecrets, rewrap, seal, unseal } from "@/server/crypto/vault";
import { can, canAssignRole } from "@/server/auth/rbac";

const kek = randomBytes(32);
const SECRET = "sk-ant-api03-EXEMPLO_FALSO_abcdefghijklmnop-a1B2";

describe("cofre (envelope AES-256-GCM)", () => {
  it("cifra e decifra; o ciphertext não contém o segredo", () => {
    const s = seal(SECRET, "cred:1", kek);
    expect(s.ciphertext.toString("utf8")).not.toContain("sk-ant");
    expect(unseal(s, "cred:1", kek)).toBe(SECRET);
  });
  it("IV aleatório: cifrar duas vezes gera ciphertexts diferentes", () => {
    expect(seal(SECRET, "a", kek).ciphertext.equals(seal(SECRET, "a", kek).ciphertext)).toBe(false);
  });
  it("falha com KEK errada, AAD trocada ou ciphertext adulterado", () => {
    const s = seal(SECRET, "cred:1", kek);
    expect(() => unseal(s, "cred:1", randomBytes(32))).toThrow();
    expect(() => unseal(s, "cred:2", kek)).toThrow();
    const bad = { ...s, ciphertext: Buffer.from(s.ciphertext) };
    bad.ciphertext[0]! ^= 1;
    expect(() => unseal(bad, "cred:1", kek)).toThrow();
  });
  it("rotação da KEK re-embrulha a DEK sem alterar o ciphertext", () => {
    const s = seal(SECRET, "c", kek);
    const k2 = randomBytes(32);
    const r = rewrap(s, "c", kek, k2);
    expect(r.ciphertext.equals(s.ciphertext)).toBe(true);
    expect(unseal(r, "c", k2)).toBe(SECRET);
    expect(() => unseal(r, "c", kek)).toThrow();
  });
  it("dica mostra só prefixo e 4 últimos caracteres; redação remove chaves de textos", () => {
    expect(keyHint(SECRET)).toBe("sk-ant-…a1B2");
    expect(redactSecrets(`erro com ${SECRET} no meio`)).toBe("erro com sk-ant-[REDACTED] no meio");
  });
});

describe("RBAC", () => {
  it("hierarquia de papéis", () => {
    expect(can("viewer", "project.read")).toBe(true);
    expect(can("viewer", "project.create")).toBe(false);
    expect(can("editor", "admin.access")).toBe(false);
    expect(can("admin", "admin.access")).toBe(true);
    expect(can("admin", "admin.credentials")).toBe(false);
    expect(can("super_admin", "admin.credentials")).toBe(true);
  });
  it("admin não promove ninguém a admin; super_admin pode", () => {
    expect(canAssignRole("admin", "editor")).toBe(true);
    expect(canAssignRole("admin", "admin")).toBe(false);
    expect(canAssignRole("admin", "super_admin")).toBe(false);
    expect(canAssignRole("super_admin", "admin")).toBe(true);
  });
});
