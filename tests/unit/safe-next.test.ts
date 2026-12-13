import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next";

describe("destino pós-login", () => {
  it("aceita caminhos internos, com query e fragmento", () => {
    for (const ok of ["/dashboard", "/studio/p/3f2a", "/atlas?q=rolamento&c=mechanism", "/studio/demo/esp32-devkit?focus=ldo-tab#x", "/"])
      expect(safeNextPath(ok)).toBe(ok);
  });
  it("recusa tudo que o navegador leria como outro site", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "/\\/evil.example", "https://evil.example", "javascript:alert(1)", "evil.example", "", "/a\\b", "/\tevil", "/\n/evil.example", "/a\u0000b"])
      expect(safeNextPath(bad), JSON.stringify(bad)).toBe("/dashboard");
  });
  it("recusa valores que não são texto (parâmetro repetido vira lista)", () => {
    expect(safeNextPath(["/a", "/b"])).toBe("/dashboard");
    expect(safeNextPath(undefined)).toBe("/dashboard");
    expect(safeNextPath(null, "/x")).toBe("/x");
  });
});
