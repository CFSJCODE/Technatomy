import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Um formulário com campo de senha nunca pode ser enviado por GET.
 *
 * Os formulários do app são enviados pelo `onSubmit`, que só existe depois que o React assume a página. Antes
 * disso (conexão lenta) ou quando o script não carrega, apertar Enter ou o botão faz o envio nativo do HTML, e o
 * método padrão é GET: os campos com `name` vão para o endereço da página, e de lá para o histórico do navegador
 * e para os registros de requisição da hospedagem. Com `method="post"` eles vão no corpo, que o servidor ignora.
 *
 * O teste lê o código-fonte das telas porque a regra vale para qualquer formulário novo. Limite conhecido: ele
 * reconhece o campo pelo texto `type="password"` dentro do `<form>`. Um campo de senha escondido dentro de outro
 * componente, sem esse texto no arquivo do formulário, não é visto.
 */
const SRC = path.resolve(import.meta.dirname, "../../src");

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(full) : entry.name.endsWith(".tsx") ? [full] : [];
  });
}

type Form = { open: string; body: string };

/**
 * Cada `<form>` de um texto JSX: a tag de abertura e o conteúdo até `</form>`.
 * A tag de abertura termina no primeiro `>` fora de chaves e fora de aspas, para que o `=>` e as comparações de um
 * `onSubmit={...}` escrito na própria tag não a cortem no meio.
 */
function formsOf(source: string): Form[] {
  const forms: Form[] = [];
  let from = 0;
  for (;;) {
    const start = source.indexOf("<form", from);
    if (start < 0) return forms;
    let depth = 0, quote = "", i = start + 5;
    for (; i < source.length; i++) {
      const ch = source[i]!;
      if (quote) { if (ch === quote) quote = ""; continue; }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    const close = source.indexOf("</form>", i);
    const end = close < 0 ? source.length : close;
    forms.push({ open: source.slice(start, i + 1), body: source.slice(i + 1, end) });
    from = end;
  }
}

const hasPasswordField = (form: Form) => /type=(["'])password\1/.test(form.body);
const sendsInBody = (form: Form) => /\smethod=(["'])post\1/i.test(form.open);

describe("formulários com campo de senha", () => {
  const files = tsxFiles(SRC).map((file) => ({ name: path.relative(SRC, file).split(path.sep).join("/"), source: fs.readFileSync(file, "utf8") }));
  const all = files.flatMap((f) => formsOf(f.source).map((form) => ({ file: f.name, form })));

  it("o leitor enxerga todos os formulários das telas", () => {
    const written = files.reduce((n, f) => n + (f.source.match(/<form\b/g)?.length ?? 0), 0);
    expect(written).toBeGreaterThan(0);
    expect(all.length).toBe(written);
    // os três formulários que pedem senha hoje: entrada, configuração inicial e cadastro da chave de IA
    const withPassword = all.filter((x) => hasPasswordField(x.form)).map((x) => x.file).sort();
    expect(withPassword).toEqual(expect.arrayContaining(["app/admin/credentials-panel.tsx", "app/login/login-form.tsx", "app/setup/setup-form.tsx"]));
  });

  it("nenhum deles pode ser enviado por GET: todos declaram method=\"post\"", () => {
    const offenders = all.filter((x) => hasPasswordField(x.form) && !sendsInBody(x.form)).map((x) => x.file);
    expect(offenders).toEqual([]);
  });

  it("o leitor enxerga um formulário que não passa, mesmo com `>` dentro do onSubmit", () => {
    const fields = '<label>Senha<input name="password" type="password" /></label><button>Entrar</button>';
    const bad = formsOf(`<main><form onSubmit={async (e) => { if (a > b) go("x>y"); }} className="x">${fields}</form></main>`);
    expect(bad).toHaveLength(1);
    expect(bad[0]!.open).toContain('className="x"');
    expect(hasPasswordField(bad[0]!)).toBe(true);
    expect(sendsInBody(bad[0]!)).toBe(false);

    const good = formsOf(`<form method="post" onSubmit={(e) => save(e)}>${fields}</form><form action="/busca"><input name="q" /></form>`);
    expect(good).toHaveLength(2);
    expect(sendsInBody(good[0]!)).toBe(true);
    expect(hasPasswordField(good[1]!)).toBe(false);   // um formulário de busca por GET continua permitido
  });
});
