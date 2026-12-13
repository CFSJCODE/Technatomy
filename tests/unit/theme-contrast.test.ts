import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { contrastRatio, contrastRows, contrastViolations, parseThemeTokens, relativeLuminance, renderContrastTables } from "@/lib/contrast";

const css = fs.readFileSync(path.resolve(import.meta.dirname, "../../src/app/globals.css"), "utf8");

describe("contraste dos tokens de tema (WCAG 2.2, nível AA)", () => {
  it("a fórmula bate com os valores de referência da WCAG", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 10);
    expect(relativeLuminance("#000000")).toBe(0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 10);   // a ordem não importa
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);  // o cinza que fica logo abaixo de 4,5:1
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);  // e o primeiro que passa
  });

  it("os dois temas definem os mesmos tokens de cor", () => {
    const { dark, light } = parseThemeTokens(css);
    expect(Object.keys(dark).length).toBeGreaterThanOrEqual(15);
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
  });

  it.each(["dark", "light"] as const)("tema %s: texto ≥ 4,5:1 e limites de controle e foco ≥ 3:1 em todas as superfícies", (name) => {
    const theme = parseThemeTokens(css)[name];
    expect(contrastViolations(theme)).toEqual([]);
    // os números que o comentário de globals.css afirma para o tema escuro saem do cálculo, não de memória
    if (name === "dark") {
      const row = (token: string) => contrastRows(theme).find((r) => r.token === token)!;
      expect(row("--tn-text").lowest).toBeGreaterThanOrEqual(13.2);
      expect(row("--tn-text-muted").lowest).toBeGreaterThanOrEqual(7);
      expect(row("--tn-text-subtle").lowest).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme["--tn-on-accent"]!, theme["--tn-accent"]!)).toBeCloseTo(10.4, 1);
    }
  });

  it("a verificação enxerga um token que não passa", () => {
    const { dark } = parseThemeTokens(css);
    // um cinza de ajuda um pouco mais escuro deixa de alcançar 4,5:1 em três das quatro superfícies do tema escuro
    const broken = { ...dark, "--tn-text-subtle": "#6f8091" };
    const found = contrastViolations(broken);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((v) => v.startsWith("--tn-text-subtle"))).toBe(true);
    // e um limite de controle igual ao separador decorativo é recusado em todas as superfícies
    expect(contrastViolations({ ...dark, "--tn-border-input": dark["--tn-border"]! })).toHaveLength(4);
  });

  it("as tabelas de docs/design/DESIGN_TOKENS.md são as que o CSS atual produz", () => {
    const doc = fs.readFileSync(path.resolve(import.meta.dirname, "../../docs/design/DESIGN_TOKENS.md"), "utf8");
    expect(doc).toContain(renderContrastTables(parseThemeTokens(css)));
  });
});
