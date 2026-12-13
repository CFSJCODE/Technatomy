# Anti-Padrões de Design

O que evitar, por quê, e o que fazer em vez disso. Use como checklist de revisão/crítica de interface.

## Cor e contraste

| Anti-padrão | Por que é problema | Alternativa |
|---|---|---|
| Assumir que uma cor aprovada num fundo escuro também passa no claro (ou vice-versa) | Contraste depende da combinação real cor×superfície — não é propriedade isolada da cor | Recalcular WCAG (4,5:1 texto / 3:1 gráfico) para cada combinação real usada |
| Comunicar estado (OK/aviso/crítico) só por cor | Falha para daltônicos e em leitura rápida (viola WCAG 1.4.1) | Combinar cor + ícone + forma + posição/rótulo |
| Usar destaque (10-15%) na mesma proporção em dashboards de alta densidade | Compete com o volume de dados já denso, perde função de "sinalizar decisão" | Reduzir destaque a 5-10% em telas de telemetria/dashboard |

## Glass, dark mode e neon

| Anti-padrão | Por que é problema | Alternativa |
|---|---|---|
| Aplicar glassmorphism em blocos de texto corrido | Blur de fundo prejudica legibilidade de texto denso | Reservar glass para cards de destaque pontuais |
| Usar tipografia/acento neon em texto corrido | Neon é feito para impacto pontual; em volume cansa e reduz legibilidade | Restringir neon a CTA, métrica crítica, destaque |
| Adotar uma tendência visual (glass/neumorfismo/neobrutalismo) só porque apareceu em uma referência boa | Pode não resolver nenhuma lacuna real e contradizer a identidade já em produção | Aplicar o gate de adoção antes de implementar (ver `DESIGN_SYSTEM_PHILOSOPHY.md`) |

## Motion

| Anti-padrão | Por que é problema | Alternativa |
|---|---|---|
| Animar propriedades de layout (width, top, margin) | Recalcula layout a cada frame, quebra 60fps | Animar só `transform` e `opacity` |
| Ignorar `prefers-reduced-motion` | Causa desconforto real (enjoo, dor de cabeça) em parte dos usuários, além de ser requisito de acessibilidade | Sempre checar e respeitar a preferência da plataforma |
| Spinner genérico em todo carregamento | Não comunica progresso nem estrutura, aumenta percepção de espera | Skeleton screen mostrando o formato final da tela |
| Mensagem de erro genérica ("algo deu errado") | Não ajuda o usuário a agir | Mensagem específica: o que aconteceu + o que fazer a seguir |
| Motion decorativo sem relação com uma ação/mudança de estado | Vira ruído visual, não comunicação | Toda animação deve responder a um gatilho real do usuário ou do sistema |

## Navegação e componentes

| Anti-padrão | Por que é problema | Alternativa |
|---|---|---|
| Submenu por hover que fecha assim que o cursor sai da área exata do botão | Frustra o usuário tentando alcançar o submenu na diagonal | Implementar Safe Triangle (zona de tolerância triangular) |
| Depender só de hover para abrir submenu, sem equivalente para teclado/toque | Exclui usuários de teclado e touch | Garantir acionamento alternativo funcional (foco, tap) |
| Escolher padrão de navegação/scroll pela estética do reel, não pelo contexto de uso | Pode prejudicar usabilidade real do fluxo | Escolher por função: o que o conteúdo e a tarefa exigem |

## Processo

| Anti-padrão | Por que é problema | Alternativa |
|---|---|---|
| Implementar direto em código sem protótipo Figma validado | Decisões de design ficam mais caras de reverter depois de implementadas | Workflow design-first: Figma → implementação |
| Copiar a identidade visual característica de um sistema de terceiros (ex. estilo exato da Apple) | Problema de originalidade/identidade de marca | Inspirar-se no princípio (ex. profundidade, translucidez), não replicar o estilo assinatura |
| Prometer conversão/resultado comercial de uma escolha de design sem medição | Persuasão não-ética, promessa não verificável | Tratar hipóteses de UX como hipóteses a validar, não fatos |
