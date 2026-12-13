import { describe, expect, it } from "vitest";
import { findNulPath, isJsonContentType, parseClientIp } from "@/server/request-guards";

describe("endereço de quem pediu (X-Forwarded-For)", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["203.0.113.7, 10.0.0.1, 10.0.0.2", "203.0.113.7"],
    ["  203.0.113.7  ,10.0.0.1", "203.0.113.7"],
    ["2001:db8::1", "2001:db8::1"],
    ["::ffff:192.0.2.1", "::ffff:192.0.2.1"],
  ])("de %j fica com %j", (header, ip) => {
    expect(parseClientIp(header)).toBe(ip);
  });

  // O valor vai para uma coluna inet e para a chave do limite de requisições: só um endereço puro serve.
  it.each([
    [null], [undefined], [""], ["   "], [","],
    ["unknown"], ["exemplo.com"], ["'; drop table users; --"],
    ["203.0.113.7:51234"], ["[2001:db8::1]:443"], ["203.0.113.7/24"],
    ["999.1.1.1"], ["1.2.3"], ["01.02.03.04"],
    ["fe80::1%eth0"],
  ])("%j não é um endereço: fica sem endereço", (header) => {
    expect(parseClientIp(header)).toBeUndefined();
  });

  it("quando a primeira entrada não é um endereço, a seguinte não toma o lugar dela", () => {
    // as entradas seguintes são dos proxies do caminho, não de quem pediu
    expect(parseClientIp("unknown, 203.0.113.7")).toBeUndefined();
  });
});

describe("corpo declarado como JSON (Content-Type)", () => {
  it.each([
    ["application/json"], ["application/json; charset=utf-8"], ["application/json;charset=UTF-8"],
    ["Application/JSON"], ["  application/json  "],
  ])("aceita %j", (contentType) => {
    expect(isJsonContentType(contentType)).toBe(true);
  });

  // "application/json" escrito em outro lugar do cabeçalho não faz o corpo ser JSON.
  it.each([
    [null], [undefined], [""],
    ["text/plain"], ["text/plain; a=application/json"], ["text/plain;application/json"],
    ["multipart/form-data; boundary=application/json"], ["application/x-www-form-urlencoded"],
    ["application/jsonp"], ["application/json-seq"], ["application/merge-patch+json"], ["x-application/json"],
    ["application/json, text/plain"],
  ])("recusa %j", (contentType) => {
    expect(isJsonContentType(contentType)).toBe(false);
  });
});

describe("caractere nulo (U+0000) num valor lido de JSON", () => {
  it.each([
    [null], [undefined], [0], [true], [""], ["texto comum"], ["quebra\nde linha e tabulação\t"], [[]], [{}],
    [{ a: "x", b: [1, "y", { c: "z" }] }],
    // as seis letras escritas por extenso são texto comum, não o caractere
    ["barra invertida, u e quatro zeros: \\u0000"],
  ])("%j não tem nenhum", (value) => {
    expect(findNulPath(value)).toBeNull();
  });

  it.each([
    ["a\u0000", ""],
    [{ model: "claude\u0000" }, "model"],
    [{ a: { b: ["x", "y\u0000"] } }, "a.b.1"],
    [["x", { campo: "\u0000" }], "1.campo"],
    // o nome de um campo também é texto que iria para o banco
    [{ "chave\u0000": 1 }, "chave\\u0000"],
    [{ a: { "b\u0000": { c: "também\u0000" } } }, "a.b\\u0000"],
  ])("em %j, diz onde ele está: %j", (value, path) => {
    expect(findNulPath(value)).toBe(path);
  });

  it.each([
    [{ a: "x\u0000", b: "y\u0000" }, "a"],
    [{ a: ["limpo", { z: "limpo" }], b: "y\u0000", c: "z\u0000" }, "b"],
    [[["fundo\u0000"], "raso\u0000"], "0.0"],
  ])("com mais de um, em %j, diz o primeiro na ordem de leitura: %j", (value, path) => {
    expect(findNulPath(value)).toBe(path);
  });

  // A profundidade do valor vem de quem pediu: a busca não pode depender da pilha de chamadas.
  const nested = (levels: number, bottom: unknown) => {
    let value = bottom;
    for (let i = 0; i < levels; i++) value = [value];
    return value;
  };

  it("acha o caractere num valor aninhado 200 000 vezes", () => {
    expect(findNulPath(nested(200_000, "fundo\u0000"))?.split(".")).toHaveLength(200_000);
  });

  it("percorre até o fim um valor aninhado 200 000 vezes que não tem o caractere", () => {
    expect(findNulPath(nested(200_000, "fundo"))).toBeNull();
  });
});
