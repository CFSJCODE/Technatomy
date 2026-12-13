/**
 * Trava o schema de saída enviado à API dentro do que a documentação de saída estruturada aceita.
 * Roda sobre o JSON Schema EXATO que vai na requisição (sceneOutputFormat), não sobre o Zod.
 * Não substitui um teste com a API real: os limites internos de complexidade da gramática não são públicos.
 */
import { describe, expect, it } from "vitest";
import { ENUM_KEYS, GeneratedScene, parseGeneratedScene } from "@/ai/generation-schema";
import { decompileScene } from "@/ai/compile";
import { sceneOutputFormat } from "@/server/ai/generator";
import { DEMO_SCENES, bldcScene } from "@/scene/demos";
import { parseSceneOrThrow } from "@/scene/validate";

type Schema = Record<string, any>;
const schema = sceneOutputFormat().schema as Schema;

/** Percorre o schema inteiro (propriedades, itens, variantes e $defs) chamando `visit` em cada nó. */
function walk(node: Schema, path: string, visit: (n: Schema, path: string, key: string | null) => void, key: string | null = null) {
  visit(node, path, key);
  for (const [name, sub] of Object.entries<Schema>(node.properties ?? {})) walk(sub, `${path}.${name}`, visit, name);
  if (node.items) walk(node.items, `${path}[]`, visit, key);
  for (const [i, sub] of (node.anyOf ?? []).entries()) walk(sub, `${path}<${i}>`, visit, key);
  for (const [name, sub] of Object.entries<Schema>(node.$defs ?? {})) walk(sub, `#${name}`, visit);
}
const isUnion = (n: Schema) => Array.isArray(n.anyOf) || Array.isArray(n.type);

describe("schema de saída da IA (limites da API)", () => {
  it("usa só o subconjunto de JSON Schema aceito", () => {
    const banned = ["oneOf", "not", "allOf", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength",
      "pattern", "maxItems", "uniqueItems", "patternProperties", "propertyNames", "if", "then", "else", "format"];
    const problems: string[] = [];
    walk(schema, "$", (n, path) => {
      for (const k of banned) if (k in n) problems.push(`${path}: ${k}`);
      if ("minItems" in n && n.minItems > 1) problems.push(`${path}: minItems ${n.minItems}`);
      if (n.type === "object" && n.additionalProperties !== false) problems.push(`${path}: objeto aberto`);
      if (Array.isArray(n.anyOf) && ("type" in n || "properties" in n)) problems.push(`${path}: anyOf ao lado de type/properties`);
      if (typeof n.$ref === "string" && !n.$ref.startsWith("#/$defs/")) problems.push(`${path}: $ref externo`);
    });
    expect(problems).toEqual([]);
  });

  it("fica dentro do orçamento de complexidade: 3 uniões de tipo (limite 16) e nenhum campo opcional (limite 24)", () => {
    const unions: string[] = [], optional: string[] = [];
    walk(schema, "$", (n, path) => {
      if (isUnion(n)) unions.push(path);
      if (n.type === "object") {
        const required = new Set<string>(n.required ?? []);
        for (const name of Object.keys(n.properties ?? {})) if (!required.has(name)) optional.push(`${path}.${name}`);
      }
    });
    // Um campo "valor | null" novo aparece aqui. Prefira um valor marcador ("", [], -1) traduzido pelo compilador.
    expect(unions).toEqual(["$.components[].geometry", "$.components[].specs[].value", "$.animations[].motions[]"]);
    expect(optional).toEqual([]);
  });

  it("não é recursivo", () => {
    const defs: Schema = schema.$defs ?? {};
    const refsOf = (n: Schema): string[] => {
      const out: string[] = [];
      walk({ ...n, $defs: undefined }, "", (x) => { if (typeof x.$ref === "string") out.push(x.$ref.replace("#/$defs/", "")); });
      return out;
    };
    const visiting = new Set<string>();
    const check = (name: string): void => {
      if (visiting.has(name)) throw new Error(`ciclo em ${name}`);
      visiting.add(name);
      for (const r of refsOf(defs[name])) check(r);
      visiting.delete(name);
    };
    expect(() => Object.keys(defs).forEach(check)).not.toThrow();
  });

  it("escreve as referências antes das peças e o discriminador primeiro em cada variante", () => {
    const order = Object.keys(schema.properties);
    expect(order.indexOf("references")).toBeLessThan(order.indexOf("components"));
    const resolve = (n: Schema): Schema => (n.$ref ? schema.$defs[n.$ref.replace("#/$defs/", "")] : n);
    const component = resolve(schema.properties.components.items);
    for (const variant of resolve(component.properties.geometry).anyOf) expect(Object.keys(resolve(variant).properties)[0]).toBe("kind");
    const animation = resolve(schema.properties.animations.items);
    for (const variant of resolve(animation.properties.motions.items).anyOf) expect(Object.keys(resolve(variant).properties)[0]).toBe("type");
  });

  it("não deixa nas descrições o intervalo de inteiro seguro que o SDK anexa", () => {
    expect(JSON.stringify(schema)).not.toContain("9007199254740991");
  });

  it("ENUM_KEYS cobre exatamente as chaves com enum ou const, e todos os valores são minúsculos", () => {
    const enumKeys = new Set<string>(), freeKeys = new Set<string>(), values: string[] = [];
    const resolve = (n: Schema): Schema => (n.$ref ? schema.$defs[n.$ref.replace("#/$defs/", "")] : n);
    walk(schema, "$", (n) => {
      for (const [name, raw] of Object.entries<Schema>(n.properties ?? {})) {
        const p = resolve(raw);
        if (p.enum || p.const !== undefined) { enumKeys.add(name); values.push(...(p.enum ?? [p.const])); }
        else if (p.type === "string") freeKeys.add(name);
      }
    });
    expect([...enumKeys].sort()).toEqual([...ENUM_KEYS].sort());
    // uma chave que é enum num lugar e texto livre em outro teria o texto livre minusculizado por engano
    expect([...freeKeys].filter((k) => ENUM_KEYS.has(k))).toEqual([]);
    expect(values.filter((v) => v !== v.toLowerCase())).toEqual([]);
  });
});

describe("leitura da resposta do modelo", () => {
  const sample = () => decompileScene(parseSceneOrThrow(bldcScene));

  it.each(Object.keys(DEMO_SCENES))("a demo %s decompilada já está no formato de saída, sem campo a mais nem a menos", (key) => {
    const g = decompileScene(parseSceneOrThrow(DEMO_SCENES[key]));
    // comparação pelo texto que vai ao modelo (JSON): é nele que um campo a mais ou a menos apareceria
    expect(JSON.parse(JSON.stringify(GeneratedScene.parse(g)))).toEqual(JSON.parse(JSON.stringify(g)));
  });

  it("aceita uma cena válida", () => {
    const r = parseGeneratedScene(JSON.stringify(sample()));
    expect(r.ok && r.scene.components.length).toBe(sample().components.length);
  });

  it("resposta cortada vira erro descrito, não exceção", () => {
    const text = JSON.stringify(sample());
    expect(parseGeneratedScene(text.slice(0, text.length / 2))).toEqual({ ok: false, error: "a resposta não é um JSON completo" });
    expect(parseGeneratedScene("Não posso ajudar com isso.")).toMatchObject({ ok: false });
  });

  it("normaliza a caixa de valores de enum antes de validar", () => {
    const g = sample() as any;
    g.domain = "Electrical";
    g.components[1].material = "Cast_Iron";
    g.components[1].geometry.kind = g.components[1].geometry.kind.toUpperCase();
    g.components[1].name = "Estator PRINCIPAL";
    const r = parseGeneratedScene(JSON.stringify(g));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.scene.domain).toBe("electrical");
      expect(r.scene.components[1]!.material).toBe("cast_iron");
      expect(r.scene.components[1]!.name).toBe("Estator PRINCIPAL");   // texto livre fica como veio
    }
  });

  it("aponta o campo quando o valor está fora do schema", () => {
    const g = sample() as any;
    g.components[2].material = "unobtainium";
    g.components[3].parent = null;
    const r = parseGeneratedScene(JSON.stringify(g));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("2 campo(s)");
      expect(r.error).toContain("components.2.material");
      expect(r.error).toContain("components.3.parent");
    }
  });
});
