# Design Knowledge Base — Índice Mestre

Consolidação de todo o conhecimento de design/UX/UI acumulado nas sessões com o Cláudio (origem: 14 memórias permanentes salvas automaticamente + pesquisas no vault Obsidian `D:\Obsidian`). Serve como ponto de entrada para os outros 7 documentos desta base.

## Como esta base está organizada

| Documento | Conteúdo |
|---|---|
| `USER_DESIGN_PREFERENCES.md` | Preferências e regras pessoais do Cláudio (como ele quer que o design seja feito e documentado) |
| `UI_UX_ENGINEERING_GUIDELINES.md` | Diretrizes técnicas acionáveis (valores exatos: WCAG, timing, blur, opacidade) |
| `DESIGN_REFERENCE_LIBRARY.md` | Referências externas estudadas (Apple Liquid Glass, Fluent 2, bibliotecas de UI, reels de referência) |
| `DESIGN_SYSTEM_PHILOSOPHY.md` | Teorias e filosofias por trás das decisões (Gestalt, leis de usabilidade, motion=feedback) |
| `DESIGN_ANTI_PATTERNS.md` | O que evitar e por quê |
| `DESIGN_CONCEPT_INDEX.md` | Glossário cruzado de todos os conceitos, com links |
| `TECHNATOMY_DESIGN_CONTEXT.md` | Aplicação específica ao projeto Technatomy (plataforma web de visualização científica 3D) |

## Origem do conhecimento

- **Projeto-base das memórias aplicadas**: ProStation (dashboard de telemetria/monitoramento com tema escuro), mas a maior parte dos princípios é transferível a qualquer produto de interface.
- **Pesquisas no vault**: `Pesquisa - ProStation Design System.md`, `ProStation Design System Compilado.md`, `Pesquisa - Motion Design + Neon Typography.md`, `01-Ideias\Triângulo de Segurança em Submenus (Safe Triangle).md`.
- **Regra permanente ativa**: toda vez que o Cláudio enviar um conceito de design ou link de reel/post, o conteúdo deve ser extraído, incorporado e salvo automaticamente (ver `USER_DESIGN_PREFERENCES.md`).

## Resumo executivo (6 eixos de conhecimento, 14 memórias)

1. **Fundamentos / regra de captura** — como e quando novo conhecimento de design deve ser absorvido.
2. **Cor e hierarquia visual** — proporção 60/30/10, contraste WCAG real por combinação cor×superfície.
3. **Glassmorphism / Dark Mode / Neon** — uso com parcimônia, valores de blur/opacidade, restrição de neon a destaque.
4. **Motion e microinterações** — motion como feedback, timing 200-600ms, performance (transform/opacity), skeleton screens, prefers-reduced-motion, WCAG 1.4.1 (nunca só cor).
5. **Navegação e componentes** — Safe Triangle para submenus hover, catálogo de 5 reels com padrões de botões/navegação/scroll/acordeão.
6. **Workflow e stack** — Figma → React/Vue + Tailwind + Framer Motion + Feather Icons + Recharts, sempre com protótipo validado antes do código.

## Como usar esta base em um projeto novo

1. Leia `UI_UX_ENGINEERING_GUIDELINES.md` para os valores técnicos que valem como ponto de partida padrão.
2. Confira `DESIGN_ANTI_PATTERNS.md` antes de revisar/criticar uma interface existente.
3. Para um projeto específico (ex.: Technatomy), leia o contexto dedicado e adapte — os valores desta base são defaults, não regras absolutas de um único projeto.
4. Ao incorporar um conceito novo, siga a regra em `USER_DESIGN_PREFERENCES.md` e adicione uma entrada nova no `DESIGN_CONCEPT_INDEX.md`.
