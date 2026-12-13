import { describe, expect, it } from "vitest";
import { isJsonContentType, parseClientIp } from "@/server/request-guards";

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
