/**
 * Contraste WCAG 2.x entre cores sRGB opacas (#rrggbb): luminância relativa e razão (L1 + 0,05) / (L2 + 0,05).
 * Usado pelo teste que guarda os tokens de src/app/globals.css e pelo script que gera a tabela de
 * docs/design/DESIGN_TOKENS.md. Não trata transparência: uma cor translúcida precisa ser composta antes.
 */
export function relativeLuminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`cor fora do formato #rrggbb: ${hex}`);
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export type ThemeTokens = Record<string, string>;

/**
 * Lê os blocos de tema de globals.css e devolve só os tokens `--tn-*` com cor opaca em hexadecimal.
 * O tema escuro é o bloco `:root, [data-theme="dark"]`; o claro é `[data-theme="light"]`.
 */
export function parseThemeTokens(css: string): { dark: ThemeTokens; light: ThemeTokens } {
  const block = (selector: RegExp): ThemeTokens => {
    const m = selector.exec(css);
    if (!m) throw new Error(`bloco de tema não encontrado: ${selector}`);
    const out: ThemeTokens = {};
    for (const d of m[1]!.matchAll(/(--tn-[a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) out[d[1]!] = d[2]!.toLowerCase();
    return out;
  };
  return {
    dark: block(/:root\s*,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/),
    light: block(/\[data-theme="light"\]\s*\{([^}]*)\}/),
  };
}

export const SURFACES = ["--tn-bg", "--tn-surface-1", "--tn-surface-2", "--tn-surface-3"] as const;

/** O que cada token precisa alcançar sobre as quatro superfícies, e por quê (critério da WCAG 2.2, nível AA). */
export const REQUIREMENTS: { token: string; min: number | null; use: string; criterion: string }[] = [
  { token: "--tn-text", min: 4.5, use: "texto principal", criterion: "1.4.3" },
  { token: "--tn-text-muted", min: 4.5, use: "texto de apoio", criterion: "1.4.3" },
  { token: "--tn-text-subtle", min: 4.5, use: "texto de ajuda e legendas", criterion: "1.4.3" },
  { token: "--tn-accent", min: 4.5, use: "links, ícone e borda do item ativo", criterion: "1.4.3 e 1.4.11" },
  { token: "--tn-danger", min: 4.5, use: "texto e ícone de erro", criterion: "1.4.3" },
  { token: "--tn-warning", min: 4.5, use: "texto e ícone de aviso", criterion: "1.4.3" },
  { token: "--tn-success", min: 4.5, use: "texto e ícone de sucesso", criterion: "1.4.3" },
  { token: "--tn-info", min: 4.5, use: "texto e ícone informativo", criterion: "1.4.3" },
  { token: "--tn-focus", min: 3, use: "anel de foco", criterion: "1.4.11 e 2.4.7" },
  { token: "--tn-border-input", min: 3, use: "limite de controles (campos, botões de contorno)", criterion: "1.4.11" },
  { token: "--tn-border", min: null, use: "separadores decorativos", criterion: "sem exigência" },
];

export interface ContrastRow { token: string; use: string; criterion: string; min: number | null; ratios: number[]; lowest: number }

/** Uma linha por token de REQUIREMENTS, com a razão sobre cada superfície de SURFACES, na mesma ordem. */
export function contrastRows(theme: ThemeTokens): ContrastRow[] {
  const color = (token: string) => {
    const c = theme[token];
    if (!c) throw new Error(`token ausente no tema: ${token}`);
    return c;
  };
  return REQUIREMENTS.map((r) => {
    const ratios = SURFACES.map((s) => contrastRatio(color(r.token), color(s)));
    return { ...r, ratios, lowest: Math.min(...ratios) };
  });
}

/** Pares que ficam abaixo do mínimo exigido. Lista vazia = o tema cumpre o que REQUIREMENTS declara. */
export function contrastViolations(theme: ThemeTokens): string[] {
  const out: string[] = [];
  for (const row of contrastRows(theme)) {
    if (row.min === null) continue;
    row.ratios.forEach((ratio, i) => { if (ratio < row.min!) out.push(`${row.token} sobre ${SURFACES[i]}: ${ratioText(ratio)}, abaixo de ${ratioText(row.min!, 1)}`); });
  }
  const onAccent = contrastRatio(theme["--tn-on-accent"] ?? "", theme["--tn-accent"] ?? "");
  if (onAccent < ON_ACCENT_MIN) out.push(`--tn-on-accent sobre --tn-accent: ${ratioText(onAccent)}, abaixo de ${ratioText(ON_ACCENT_MIN, 1)}`);
  return out;
}

/** Texto sobre o acento (rótulo do botão primário): contraste de texto normal. */
export const ON_ACCENT_MIN = 4.5;

const ratioText = (n: number, digits = 2) => `${n.toFixed(digits).replace(".", ",")}:1`;

/** Tabelas em Markdown de docs/design/DESIGN_TOKENS.md, uma por tema. O teste compara o documento com esta saída. */
export function renderContrastTables(themes: { dark: ThemeTokens; light: ThemeTokens }): string {
  const table = (title: string, theme: ThemeTokens) => {
    const head = `| Token | Cor | Uso | Mínimo | ${SURFACES.map((s) => s.replace("--tn-", "")).join(" | ")} | Menor |`;
    const rule = `|---|---|---|---|${SURFACES.map(() => "---:").join("|")}|---:|`;
    const rows = contrastRows(theme).map((r) =>
      `| \`${r.token}\` | \`${theme[r.token]}\` | ${r.use} | ${r.min === null ? "sem exigência" : ratioText(r.min, 1)} | ${r.ratios.map((x) => ratioText(x)).join(" | ")} | ${ratioText(r.lowest)} |`);
    const onAccent = `\`--tn-on-accent\` (\`${theme["--tn-on-accent"]}\`) sobre \`--tn-accent\` (\`${theme["--tn-accent"]}\`): ${ratioText(contrastRatio(theme["--tn-on-accent"]!, theme["--tn-accent"]!))}, mínimo ${ratioText(ON_ACCENT_MIN, 1)}.`;
    const surfaces = `Superfícies: ${SURFACES.map((s) => `\`${s}\` \`${theme[s]}\``).join(", ")}.`;
    return [`### ${title}`, "", surfaces, "", head, rule, ...rows, "", onAccent].join("\n");
  };
  return [table("Tema escuro (padrão)", themes.dark), "", table("Tema claro", themes.light)].join("\n");
}
