# Filosofia de Design System

Teorias, leis e filosofias que fundamentam as decisões técnicas — o "porquê" por trás dos números em `UI_UX_ENGINEERING_GUIDELINES.md`. Aplicável a qualquer projeto, não só aos específicos documentados.

## Percepção e Gestalt

- **Proximidade**: elementos próximos são lidos como grupo relacionado.
- **Similaridade**: itens com mesma cor/forma/tamanho são percebidos como da mesma categoria.
- **Continuidade**: o olho segue alinhamentos — layouts alinhados parecem organizados mesmo sem bordas.
- **Figura-fundo**: todo elemento precisa de contraste claro com o que está atrás, ou a interface "achata".
- **Fechamento**: o cérebro completa formas incompletas — útil em ícones minimalistas, arriscado se exagerado (ambiguidade).

## Leis de usabilidade

- **Lei de Hick**: mais opções = mais tempo de decisão → menus/formulários enxutos ou em etapas.
- **Lei de Fitts**: alvos maiores e mais próximos são mais rápidos de acertar → ações primárias grandes e acessíveis (zona do polegar no mobile).
- **Lei de Jakob**: usuários preferem que o produto funcione como os que já conhecem → convenção bate inovação na maioria dos casos.
- **Efeito Von Restorff**: um elemento visualmente isolado é lembrado melhor → usar com moderação, só onde realmente precisa de destaque.

## Filosofia de cor — por que 60/30/10

A proporção não é estética arbitrária: é uma aplicação da ideia de que **cada papel de cor deve ter seu próprio peso visual proporcional à frequência de decisão que ele representa**. Base domina porque é neutra e constante; destaque é raro porque, se for frequente, deixa de significar "decisão importante" (relacionado ao Efeito Von Restorff — destaque demais dilui o próprio destaque). Em telas de alta densidade informacional (dashboards), isso é levado ao extremo: destaque cai para 5-10% porque o volume de elementos já compete por atenção.

## Filosofia de motion — "motion é feedback, não decoração"

Toda animação em UI existe para responder a uma pergunta implícita do usuário: *"o sistema recebeu minha ação?"* / *"o que está acontecendo agora?"*. Isso implica:
- Motion sem gatilho de ação ou mudança de estado é ruído, não comunicação.
- O timing (200-600ms) não é gosto pessoal — é calibrado para ficar acima do limiar de percepção consciente (para ser notado) e abaixo do ponto em que começa a parecer lento.
- Performance (`transform`/`opacity` apenas) é parte da filosofia, não um detalhe técnico separado: motion que trava quebra a própria promessa de "feedback confiável".

## Filosofia de acessibilidade — "requisito, não feature"

Contraste calculado e indicadores nunca só por cor não são adicionados depois: são tratados como parte da definição de "terminado" de qualquer componente visual, no mesmo nível que "funciona" ou "está no layout certo".

## Gate de adoção de tendência visual

Princípio explícito: nenhuma tendência (glass, neumorfismo, neobrutalismo, um novo padrão de nav/toggle visto em referência) é adotada automaticamente. O teste antes de implementar:
1. Resolve uma lacuna real do produto (não é só estética)?
2. É compatível com a identidade visual já em produção?

Se qualquer resposta for "não", não implementar — independentemente da qualidade da referência.

## Identidade visual > tendência

Consistência de sistema (tokens, componentização) é tratada como mais valiosa a longo prazo do que acompanhar a estética do momento. Um produto que muda de linguagem visual a cada tendência nova perde a legibilidade de marca que a consistência constrói.
