/* Imprime as tabelas de contraste de docs/design/DESIGN_TOKENS.md a partir de src/app/globals.css.
   Uso: npx tsx scripts/contrast-table.ts */
import fs from "node:fs";
import path from "node:path";
import { parseThemeTokens, renderContrastTables } from "../src/lib/contrast";

const css = fs.readFileSync(path.resolve(import.meta.dirname, "../src/app/globals.css"), "utf8");
console.log(renderContrastTables(parseThemeTokens(css)));
