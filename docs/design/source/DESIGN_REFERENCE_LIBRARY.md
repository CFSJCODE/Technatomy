# Biblioteca de Referências de Design

Referências externas estudadas, pesquisadas ou citadas durante o trabalho com o Cláudio — base para comparação e inspiração em novos projetos.

## Linguagens de design de plataforma

- **Apple Liquid Glass**: linguagem visual da Apple baseada em vidro translúcido com profundidade dinâmica. Usar com parcimônia em controles e navegação; preferir componentes nativos quando adequado. Não copiar a identidade visual característica da Apple diretamente — inspirar-se nos princípios (profundidade, translucidez contextual), não no estilo exato.
- **Microsoft Fluent 2**: sistema de design da Microsoft. Conceitos de superfície relevantes:
  - **Mica**: superfície sólida e opaca — usar para janelas/fundos onde não se quer efeito de vidro.
  - **Acrylic**: superfície translúcida — usar para elementos temporários/flutuantes (menus, flyouts).
  - Escolher entre superfícies sólidas, Mica ou Acrylic conforme função e plataforma, nunca por padrão.
- **Glassmorphism** (tendência cross-platform, não exclusiva de uma empresa): cards translúcidos com blur de fundo — ver valores técnicos em `UI_UX_ENGINEERING_GUIDELINES.md`.
- **Spatial UI**: paradigma de interface com profundidade/camadas espaciais (relevante para visualização 3D — ver `TECHNATOMY_DESIGN_CONTEXT.md`).

## Bibliotecas de componentes de UI pesquisadas (5)

| Biblioteca | Característica principal |
|---|---|
| **shadcn/ui** | Componentes copiáveis (não um pacote fechado), baseados em Radix UI + Tailwind — alta customização, acessibilidade herdada do Radix |
| **Magic UI** | Componentes de animação/efeitos visuais prontos sobre Tailwind/Framer Motion |
| **Animate UI** | Biblioteca focada em animações de interface |
| **Aceternity UI** | Componentes visuais de alto impacto (hero sections, efeitos 3D/parallax) |
| **HeroUI** | Biblioteca de componentes completa (ex-NextUI), com foco em consistência de design system |

Nota: nenhuma delas substitui o protótipo Figma — servem como acelerador de implementação após a validação visual.

## Catálogo de padrões de reels/posts (5 reels, Instagram, 01/12/2026)

IDs de referência: `DfuxovhkyaE`, `DgYSXwoBDS2`, `Df5TYQDoAQ3`, `Df6_jU-h7Yq`, `DgLUGlUORly`.

- **Botões**: glass/Liquid Glass, neo, aurora, clay, tátil, morphing.
- **Navegação lateral**: overlay, push, reveal, rail, expansível.
- **Scroll**: zoom, blur, snap, pilha, contagem, máscara.
- **Acordeões**: em cartão, aninhados, por etapas.
- Princípio de uso extraído (não "copiar o efeito"): escolher por contexto, dar feedback imediato, manter identidade visual, manter acessibilidade, respeitar movimento reduzido.

## Pesquisas completas no vault (fonte primária)

- `Pesquisa - ProStation Design System.md`
- `ProStation Design System Compilado.md`
- `Pesquisa - Motion Design + Neon Typography.md`
- `01-Ideias\Triângulo de Segurança em Submenus (Safe Triangle).md`

## Como usar esta biblioteca

Ao avaliar uma referência nova (reel, post, biblioteca), aplicar o filtro de `DESIGN_SYSTEM_PHILOSOPHY.md` → "gate de adoção de tendência" antes de considerar implementação.
