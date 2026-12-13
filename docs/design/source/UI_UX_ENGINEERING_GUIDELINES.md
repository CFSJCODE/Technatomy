# Diretrizes Técnicas de Engenharia de UI/UX

Valores concretos e acionáveis extraídos das 14 memórias de design. Use como ponto de partida padrão em qualquer novo projeto; ajuste conforme contexto (ver `DESIGN_ANTI_PATTERNS.md` para quando NÃO aplicar).

## 1. Cor e contraste

- **Hierarquia base/apoio/destaque — 60/30/10 (ou 55/30/15)**: base acalma (maior área), apoio estrutura o layout, destaque é reservado só para decisão/ação/marca.
  - Em **dashboards/telemetria**, reduzir o destaque de ~15% para **5-10%**, reservado estritamente a estado (não decoração).
- **Contraste WCAG real**: calcular sempre por combinação cor×superfície real — nunca assumir que uma cor aprovada num fundo escuro passa também no claro (e vice-versa).
  - Texto: **4,5:1** mínimo.
  - Elementos gráficos / não-texto: **3:1** mínimo.
  - Vale também para acentos neon e para verde de CTA.
- **Nunca comunicar estado só por cor (WCAG 1.4.1)**: todo indicador (OK/aviso/crítico, INACTIVE→READING→ALERT→CRITICAL) precisa de cor **+ ícone + forma + posição ou rótulo** distintos — vale mesmo em paletas neon sobre fundo escuro, por causa de daltonismo.

## 2. Glassmorphism / Dark Mode / Neon

- **Glass premium (cards de destaque)**: `backdrop-filter: blur(10-20px)`, opacidade **85-90%**, borda sutil com gradient de 1px, shadow leve para profundidade.
- **Glass sobre dark mode**: dá profundidade, mas arrisca legibilidade em texto denso — usar com parcimônia, nunca como base de blocos de texto corrido.
- **Neon em dark mode**: cria impacto, mas restringir a destaque, CTA ou métrica crítica — nunca em texto corrido.
- **Gate antes de adotar qualquer tendência visual** (glass, neumorfismo, neobrutalismo, novo padrão de toggle/nav): só implementar se preencher uma lacuna real e não contradizer a identidade já em produção.

## 3. Motion e microinterações

- **Motion = feedback, não decoração**: todo clique precisa de resposta visual quase imediata (mudança de cor/opacidade).
- **Timing**: transições de **200-400ms** para microinterações (abaixo do tempo de reação humana ~300ms, mas perceptíveis); até **600ms** para transições maiores.
- **Easing**: `ease-out` para entradas; `cubic-bezier` com overshoot para efeitos de bounce.
- **Performance**: animar apenas `transform` e `opacity` — nunca propriedades que recalculam layout — para manter 60fps.
- **Sempre respeitar** `prefers-reduced-motion` (web) / `MediaQuery.disableAnimationsOf` (Flutter) ou equivalente da plataforma.
- **Carregamento**: usar **skeleton screens** (mostram o formato final da tela) em vez de spinners genéricos — reduz a percepção de espera.
- **Feedback em tempo real**: para dashboards ao vivo, a resposta deve ser percebida como instantânea (**<200ms**), com estado compartilhado entre views (uma mudança atualiza card + histórico + alerta juntos); evitar polling.
- **Mensagens de sucesso/erro**: sempre cor + ícone + mensagem específica e acionável — nunca "erro genérico".

## 4. Navegação e componentes

- **Safe Triangle (submenus por hover)**: manter o submenu aberto enquanto o cursor cruza o triângulo invisível entre o cursor e os dois cantos próximos do submenu; fora dele, trocar na hora.
  - Usar implementação pronta quando existir: Radix UI, Floating UI (`safePolygon`).
  - WinUI nativo já resolve isso com atraso embutido; Flutter não tem solução nativa.
  - É um padrão **só de mouse** — garantir equivalente funcional por teclado e toque.
- **Padrões de navegação lateral**: overlay, push, reveal, rail, expansível — escolher por contexto de uso, não por tendência.
- **Padrões de scroll**: zoom, blur, snap, pilha (stack), contagem, máscara.
- **Acordeões**: em cartão, aninhados ou por etapas — todos válidos conforme a estrutura de conteúdo.
- Em qualquer escolha de padrão de componente: dar feedback imediato, manter identidade visual do produto, manter acessibilidade, respeitar movimento reduzido.

## 5. Acessibilidade — checklist mínimo

- [ ] Contraste calculado por combinação real cor×superfície (não herdado de outro fundo).
- [ ] Nenhum estado comunicado só por cor.
- [ ] `prefers-reduced-motion` respeitado em toda animação.
- [ ] Indicadores de status com cor + ícone + forma/posição/rótulo.

## 6. Workflow e stack de referência

Pipeline validado para dashboards escuros (design-first):

```
Figma (design system + protótipo com motion)
   ↓
Implementação:
  - React/Vue + Tailwind CSS (tema nativo)
  - Framer Motion ou CSS para animação
  - Feather Icons, stroke 2px
  - Recharts / Chart.js (dark-themed)
```

Evita ir direto ao código sem protótipo validado.
