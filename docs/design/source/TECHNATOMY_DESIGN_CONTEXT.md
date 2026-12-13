# Contexto de Design — Technatomy

Aplicação dos princípios desta base ao Technatomy (plataforma web de visualização científica 3D). **Nota de precisão**: o que segue é uma análise derivada dos princípios gerais já documentados aplicados ao tipo de produto descrito (visualização 3D científica); não é uma auditoria da interface real do Technatomy, que eu não inspecionei nesta tarefa. Antes de implementar qualquer recomendação abaixo, inspecionar a interface atual e o `DESIGN.md` do projeto, conforme o processo padrão de design review.

## Por que este produto exige atenção especial

Um visualizador científico 3D combina duas demandas que normalmente estão em tensão:
1. **Precisão de dados** — cor, forma e posição muitas vezes *são* o dado (ex.: codificação de temperatura, densidade, tipo de estrutura).
2. **Chrome de interface** — painéis de controle, navegação, overlays que não podem competir visualmente com a cena 3D nem atrapalhar sua leitura.

## Cor e hierarquia — adaptação

- A proporção 60/30/10 se aplica ao **chrome da interface** (painéis, barra lateral, controles), não ao conteúdo da cena 3D em si — a paleta da visualização científica segue a necessidade dos dados (ex. escalas de cor científicas como viridis/turbo), não a hierarquia decorativa da UI.
- **Risco direto de WCAG 1.4.1 aqui é maior que no padrão**: se a visualização usa cor para codificar uma variável (temperatura, status de simulação, tipo de material), isso é *dado*, não decoração — precisa de legenda textual/numérica sempre visível, não só a escala de cor. Mapas de cor "científicos" populares (ex. jet/rainbow) são notoriamente ruins para daltônicos — preferir paletas perceptualmente uniformes e colorblind-safe (viridis, cividis) quando a escolha de paleta de dados for decidida pela equipe científica, não só pela UI.
- Destaque de UI (10% ou menos) deve ser reservado a ações de interface (selecionar, medir, exportar) — nunca competir visualmente com as cores que já carregam significado científico na cena.

## Glass / Dark Mode / Neon — adaptação

- Dark mode faz sentido como base (reduz fadiga em sessões longas de análise e aumenta contraste percebido da cena 3D renderizada), mas o mesmo cuidado de "glass nunca sobre texto denso" se aplica com força redobrada em overlays de dados (tooltips com valores numéricos, painéis de legenda) — esses precisam de alto contraste e legibilidade garantida, não eye-candy.
- Glass pode funcionar bem em **painéis flutuantes temporários** sobre a cena 3D (ex. painel de propriedades de um objeto selecionado) — função Acrylic/Fluent 2 é um modelo melhor de referência aqui que Liquid Glass puro, porque o conteúdo por trás (a cena 3D) é dinâmico e de alto contraste visual.
- Neon/acento vibrante: reservar a estados de interação (objeto selecionado, hover, resultado de busca) — nunca à codificação de dados científicos, que tem sua própria paleta funcional.

## Motion — adaptação

- **Transições de câmera 3D** (zoom, rotação, fly-to) são a forma de motion mais crítica do produto — devem ser suaves e, se possível, interpoladas (não corte abrupto), porque ajudam o usuário a manter orientação espacial dentro da cena (relação direta com Spatial UI).
- Performance ganha peso extra aqui: a UI compete por GPU/frame budget com a renderização 3D (WebGL/WebGPU). A regra "animar só transform/opacity" se aplica à camada de UI HTML/CSS; a movimentação da câmera e dos objetos 3D é responsabilidade do motor de renderização, não do CSS.
- `prefers-reduced-motion`: usuários sensíveis a movimento podem ter desconforto real com rotação/zoom automático de câmera (ex. "auto-tour") — qualquer movimento de câmera automático deve ter opção de desativar, não só as transições de UI.
- Skeleton screens não se aplicam bem ao carregamento da cena 3D em si (que tem seu próprio ciclo: carregar modelo → processar → renderizar) — usar indicador de progresso real (percentual/etapas), já que "simular o formato final" não é viável para uma cena que ainda não foi computada.

## Navegação e componentes — adaptação

- Safe Triangle é relevante para qualquer menu de ferramentas com submenus (ex. "Ferramentas de medição" → submenu de tipos de medição) sobre a cena 3D.
- Padrões de navegação lateral (rail, expansível) tendem a ser mais adequados que overlay/push nesse tipo de produto, porque o usuário frequentemente quer ver a cena 3D e os controles ao mesmo tempo, não um sobre o outro.

## Workflow

- O pipeline Figma → implementação se mantém, mas a validação de protótipo de uma cena 3D interativa tem limite: Figma não simula performance real de renderização nem interação de câmera — para essas partes, protótipo funcional (ex. em Three.js/WebGL de baixa fidelidade) complementa o Figma antes da implementação final.

## Pendências desta análise

- Não inspecionei a interface atual do Technatomy nem seu `DESIGN.md` — a análise acima é baseada em princípios gerais + natureza do produto (visualização 3D científica), declarada pela tarefa, não verificada diretamente.
- Recomendação: antes de aplicar qualquer item acima, rodar o processo padrão (`ui-consistency:finding-patterns` ou inspeção manual da interface + `DESIGN.md`) para confirmar que não contradiz decisões já tomadas no projeto.
