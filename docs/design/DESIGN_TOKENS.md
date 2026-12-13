# Tokens de design e contraste

Os tokens visuais do Technatomy vivem em um lugar só: `src/app/globals.css`. Este documento diz o que cada
token de cor precisa alcançar em contraste e mostra os números calculados. As tabelas abaixo são geradas a
partir do CSS; não são digitadas à mão.

## Como o número é calculado

É a razão de contraste da WCAG 2.2 entre duas cores sRGB opacas:

1. cada canal (0 a 255) é dividido por 255 e linearizado: `c / 12,92` quando `c ≤ 0,04045`, senão
   `((c + 0,055) / 1,055) ^ 2,4`;
2. a luminância relativa é `L = 0,2126·R + 0,7152·G + 0,0722·B`;
3. a razão é `(L maior + 0,05) / (L menor + 0,05)`, de 1:1 (cores iguais) a 21:1 (preto sobre branco).

O cálculo está em `src/lib/contrast.ts`.

## Mínimos adotados (nível AA)

| O que é | Mínimo | Critério da WCAG 2.2 |
|---|---|---|
| Texto e ícones que carregam informação | 4,5:1 | 1.4.3 Contraste (mínimo) |
| Limite de controles e anel de foco | 3,0:1 | 1.4.11 Contraste não textual, 2.4.7 Foco visível |
| Separadores decorativos | sem exigência | não carregam informação |

O projeto não usa a folga de 3:1 que a WCAG dá a texto grande: todo texto é medido contra 4,5:1.
Cada token é medido sobre as quatro superfícies do tema, porque qualquer uma delas pode estar atrás dele.

## Contraste calculado

### Tema escuro (padrão)

Superfícies: `--tn-bg` `#0a0e14`, `--tn-surface-1` `#10161e`, `--tn-surface-2` `#161e28`, `--tn-surface-3` `#1d2733`.

| Token | Cor | Uso | Mínimo | bg | surface-1 | surface-2 | surface-3 | Menor |
|---|---|---|---|---:|---:|---:|---:|---:|
| `--tn-text` | `#e9f1f5` | texto principal | 4,5:1 | 16,91:1 | 15,89:1 | 14,69:1 | 13,21:1 | 13,21:1 |
| `--tn-text-muted` | `#a3b3c2` | texto de apoio | 4,5:1 | 9,01:1 | 8,47:1 | 7,82:1 | 7,04:1 | 7,04:1 |
| `--tn-text-subtle` | `#7d8fa0` | texto de ajuda e legendas | 4,5:1 | 5,81:1 | 5,46:1 | 5,05:1 | 4,54:1 | 4,54:1 |
| `--tn-accent` | `#2dd4bf` | links, ícone e borda do item ativo | 4,5:1 | 10,39:1 | 9,76:1 | 9,02:1 | 8,11:1 | 8,11:1 |
| `--tn-danger` | `#f87171` | texto e ícone de erro | 4,5:1 | 6,99:1 | 6,57:1 | 6,07:1 | 5,46:1 | 5,46:1 |
| `--tn-warning` | `#fbbf24` | texto e ícone de aviso | 4,5:1 | 11,59:1 | 10,89:1 | 10,06:1 | 9,05:1 | 9,05:1 |
| `--tn-success` | `#4ade80` | texto e ícone de sucesso | 4,5:1 | 11,10:1 | 10,43:1 | 9,64:1 | 8,67:1 | 8,67:1 |
| `--tn-info` | `#60a5fa` | texto e ícone informativo | 4,5:1 | 7,61:1 | 7,15:1 | 6,61:1 | 5,94:1 | 5,94:1 |
| `--tn-focus` | `#5eead4` | anel de foco | 3,0:1 | 13,07:1 | 12,28:1 | 11,35:1 | 10,21:1 | 10,21:1 |
| `--tn-border-input` | `#6b7e93` | limite de controles (campos, botões de contorno) | 3,0:1 | 4,63:1 | 4,35:1 | 4,02:1 | 3,62:1 | 3,62:1 |
| `--tn-border` | `#2b3746` | separadores decorativos | sem exigência | 1,60:1 | 1,50:1 | 1,39:1 | 1,25:1 | 1,25:1 |

`--tn-on-accent` (`#0a0e14`) sobre `--tn-accent` (`#2dd4bf`): 10,39:1, mínimo 4,5:1.

### Tema claro

Superfícies: `--tn-bg` `#f6f8fa`, `--tn-surface-1` `#ffffff`, `--tn-surface-2` `#eef2f5`, `--tn-surface-3` `#e3e9ee`.

| Token | Cor | Uso | Mínimo | bg | surface-1 | surface-2 | surface-3 | Menor |
|---|---|---|---|---:|---:|---:|---:|---:|
| `--tn-text` | `#0d1620` | texto principal | 4,5:1 | 17,11:1 | 18,22:1 | 16,18:1 | 14,88:1 | 14,88:1 |
| `--tn-text-muted` | `#3e4c5a` | texto de apoio | 4,5:1 | 8,27:1 | 8,80:1 | 7,82:1 | 7,19:1 | 7,19:1 |
| `--tn-text-subtle` | `#566574` | texto de ajuda e legendas | 4,5:1 | 5,62:1 | 5,98:1 | 5,32:1 | 4,89:1 | 4,89:1 |
| `--tn-accent` | `#0b6b63` | links, ícone e borda do item ativo | 4,5:1 | 5,98:1 | 6,37:1 | 5,66:1 | 5,20:1 | 5,20:1 |
| `--tn-danger` | `#b42318` | texto e ícone de erro | 4,5:1 | 6,18:1 | 6,57:1 | 5,84:1 | 5,37:1 | 5,37:1 |
| `--tn-warning` | `#8a5a00` | texto e ícone de aviso | 4,5:1 | 5,57:1 | 5,93:1 | 5,27:1 | 4,84:1 | 4,84:1 |
| `--tn-success` | `#1a6f35` | texto e ícone de sucesso | 4,5:1 | 5,85:1 | 6,23:1 | 5,54:1 | 5,09:1 | 5,09:1 |
| `--tn-info` | `#1d5fbf` | texto e ícone informativo | 4,5:1 | 5,73:1 | 6,10:1 | 5,42:1 | 4,99:1 | 4,99:1 |
| `--tn-focus` | `#0b6b63` | anel de foco | 3,0:1 | 5,98:1 | 6,37:1 | 5,66:1 | 5,20:1 | 5,20:1 |
| `--tn-border-input` | `#6e7c8a` | limite de controles (campos, botões de contorno) | 3,0:1 | 4,02:1 | 4,27:1 | 3,80:1 | 3,49:1 | 3,49:1 |
| `--tn-border` | `#d5dde4` | separadores decorativos | sem exigência | 1,29:1 | 1,37:1 | 1,22:1 | 1,12:1 | 1,12:1 |

`--tn-on-accent` (`#ffffff`) sobre `--tn-accent` (`#0b6b63`): 6,37:1, mínimo 4,5:1.

## O que estas tabelas não cobrem

- `--tn-glass` é translúcido (painéis flutuantes sobre a cena 3D). A cor final depende do que está atrás,
  então não há uma razão única a calcular. Onde o navegador não desfoca o fundo, o CSS troca o vidro por
  `--tn-surface-1`, que está nas tabelas.
- As cores das peças na cena 3D e as paletas de dados científicos não são tokens de interface.
- Rádios e caixas de seleção nativos são desenhados pelo navegador. O projeto não define `accent-color`,
  então a cor deles não vem destes tokens.
- Controles desabilitados ficam esmaecidos (40% a 60% de opacidade, conforme o controle) e abaixo dos
  mínimos. A WCAG isenta componentes inativos. O estado não é dito só pela opacidade: o controle leva o
  atributo `disabled`, que o navegador e os leitores de tela anunciam.
- O tema claro está definido no CSS e passa nos mínimos, mas nenhuma tela o ativa ainda: não existe controle
  de tema na interface.

## Outros tokens

| Token | Valor | Uso |
|---|---|---|
| `--font-sans` | Inter, depois a fonte de interface do sistema | texto da interface |
| `--font-mono` | JetBrains Mono, depois a fonte monoespaçada do sistema | código e identificadores |
| `--radius-sm`, `--radius-md`, `--radius-lg` | 4 px, 6 px, 10 px | cantos de controles, cartões e painéis |
| `--ease-out-tn` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | curva das transições |

A aplicação não carrega arquivos de fonte: usa a Inter e a JetBrains Mono quando estão instaladas no
computador da pessoa e, quando não estão, a fonte do sistema.

Regra de movimento escrita no CSS: 200 ms para microinterações, 300 ms para painéis, até 600 ms para
transições grandes, só com `transform` e `opacity`. Com `prefers-reduced-motion: reduce` o CSS global reduz a
duração de toda animação e transição a praticamente zero.

## Como manter

- Mudou um token de cor em `src/app/globals.css`? Rode `npx tsx scripts/contrast-table.ts` e substitua a seção
  "Contraste calculado" pela saída.
- `tests/unit/theme-contrast.test.ts` falha se um token ficar abaixo do mínimo, se os dois temas deixarem de
  definir os mesmos tokens ou se as tabelas deste documento não forem as que o CSS atual produz.
- Um token novo de cor entra em `REQUIREMENTS` (em `src/lib/contrast.ts`) com o mínimo que ele precisa cumprir.
