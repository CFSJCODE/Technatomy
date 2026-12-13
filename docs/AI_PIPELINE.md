# Pipeline de geração

Como um pedido em texto vira uma cena 3D validada e versionada.

Código: `src/server/ai/` (fila, executor, pipeline, chamada ao modelo) e `src/ai/` (prompts, formato de
geração, compilação). O formato final da cena está em `src/scene/schema.ts`.

## Princípio: a IA produz dados, nunca código

O modelo devolve um documento JSON que descreve a cena. Um motor determinístico (`src/engine`) transforma
esse documento em geometria. Nada que o modelo escreve é executado, no servidor ou no navegador. A resposta
passa por três filtros antes de chegar ao visualizador: o schema de geração, a compilação e o validador.

Textos que vêm de fora (o pedido do usuário, a cena anterior, a resposta anterior do modelo, as mensagens do
validador) entram no prompt como dados, dentro de marcações próprias. Tentativas de fechar essas marcações
são neutralizadas antes do envio.

## Dois formatos

| Formato | Onde | Para quê |
|---|---|---|
| TSF-G (`src/ai/generation-schema.ts`) | Saída do modelo | Lista plana de componentes com `parent`, sem campos opcionais nem nulos. A ausência é um valor marcador (texto vazio, `kind: "none"`, lista vazia). É o formato enviado à API como saída estruturada. |
| TSF (`src/scene/schema.ts`) | Banco e visualizador | O formato versionado da plataforma, com campos opcionais de verdade. |

`src/ai/compile.ts` converte TSF-G em TSF, interpreta os marcadores e registra o que normalizou.

## Caminho de um pedido

1. **Enfileirar** (`jobs.ts`, rota `POST /api/projects/:id/generate`). As regras ficam no servidor: o projeto
   é de quem pede, refinar exige uma versão atual, existe chave cadastrada, o orçamento mensal e o limite
   diário por pessoa não estouraram, não há outra geração ativa no projeto e o perfil pedido está habilitado.
2. **Executar** (`runner.ts`). Dois modos, escolhidos por `TECHNATOMY_JOB_RUNNER`:
   - `worker`: processo dedicado (`npm run worker`), sem limite de tempo. Padrão fora do Vercel.
   - `inline`: dentro da função que recebeu o pedido, depois que a resposta foi enviada. Padrão no Vercel.
3. **Pipeline** (`pipeline.ts`). Cada etapa fica registrada em `generation_steps` e aparece no Studio:
   1. `context`: carrega o perfil, o preço do modelo, os prompts ativos e, ao refinar, a cena atual. Se a esta
      altura o perfil está desabilitado ou não existe mais (ele pode ter mudado depois do pedido), a execução
      falha aqui, sem chamar o modelo. A mensagem diz o nome do perfil desabilitado; de um perfil removido não
      sobra nome, e ela diz só que ele não existe mais. Nos dois casos o identificador interno não aparece.
   2. `generate`: uma chamada ao modelo com o schema TSF-G.
   3. `validate`: compila e valida (estrutura e consistência técnica).
   4. `repair_N` e `validate_N+1`: se houver erros, reenvia a resposta com a lista de problemas. O número de
      tentativas vem das configurações (`repairAttempts`).
   5. `persist`: grava uma nova versão da cena, atualiza o projeto e conclui o job.

O mapeamento dessas etapas para as 18 da diretiva está no cabeçalho de `pipeline.ts`.

## A chamada ao modelo

`generator.ts` usa o SDK oficial em streaming. O modelo, o esforço e o limite de tokens de saída vêm do **perfil de
geração** escolhido no pedido (tabela `generation_profiles`, editável no Control Center, aba "Perfis de
geração"; cada alteração entra na trilha de auditoria com o valor anterior e o novo). A chamada usa pensamento
adaptativo, saída estruturada com o schema TSF-G, cache de prompt no texto de sistema e, nos modelos que
aceitam, o fallback de recusa no servidor.

O código lê `stop_reason` antes de interpretar o texto:

| `stop_reason` | Resultado |
|---|---|
| `end_turn` | O texto é validado contra o schema TSF-G. Fora do formato, a geração falha e diz qual campo. |
| `max_tokens` | Falha explicada: a cena não coube no limite de tokens do perfil. |
| `refusal` | Falha explicada, com a categoria informada pela API. |

Os prompts ficam no banco (`prompt_templates` e `prompt_versions`), com versão ativa. O pipeline acrescenta
ao texto de sistema as convenções de saída do TSF-G, que valem sobre o que o prompt disser do formato.

## Limite de tempo no modo `inline`

A função tem 300 s (`maxDuration`). O executor trabalha com 270 s e reserva 12 s para compilar, validar e
gravar, então uma chamada ao modelo tem cerca de 258 s. Consequências:

- uma chamada que não termina nesse tempo é interrompida e a geração falha por tempo, sem nova tentativa;
- com menos de 25 s restantes, nenhuma chamada começa;
- o reparo só começa se sobrar pelo menos o tempo que a primeira chamada levou;
- as novas tentativas automáticas do SDK ficam desligadas, porque cada uma recomeçaria o relógio.

O Studio mostra esse limite ao lado dos perfis quando o ambiente tem um.

O estado fica todo no banco. Se a função morrer no meio, o job preso volta para a fila (ou falha, se já
gastou as tentativas) na próxima consulta de status.

## Falhas da API

`classifyApiError` (`credentials.ts`) decide pelo código HTTP ou, quando o erro chega no meio do stream, pelo
tipo do erro. Nunca pelo texto da mensagem.

| Situação | Tenta de novo? |
|---|---|
| 429 (limite de taxa), 529 (sobrecarga), 5xx, falha de conexão | Sim: o job volta para a fila enquanto houver tentativas (`max_attempts`). |
| Tempo esgotado | Sim no `worker`. Não no `inline`: repetiria o mesmo estouro. |
| 400 (requisição inválida), 401 (chave), 402 (cobrança), 403 (permissão), 404 (modelo) | Não. |
| Erro que não veio da API | Não. |

## Custo registrado

Cada chamada gera uma linha em `usage_events` com tokens, modelo que respondeu e custo. **O custo é uma
estimativa**, calculada com os preços da tabela `ai_models`:

- entrada e criação de cache contam ao preço de entrada; leitura de cache conta a 10% desse preço. Os
  preços reais de cache variam por modelo;
- numa chamada interrompida só a entrada é conhecida. A saída já gerada também é cobrada e não entra;
- quando há fallback, só a tentativa que respondeu é contada, e pelo preço do modelo do perfil. A Anthropic
  cobra cada tentativa pelo preço do modelo que a fez.

O orçamento mensal e o Control Center usam essa estimativa. A fatura da Anthropic é a referência.

## O que ainda não foi verificado com a API real

Nenhuma geração real foi executada até agora. Ficam por confirmar na primeira chamada com chave real:

- se a API aceita o schema TSF-G como saída estruturada;
- se saída estruturada e fallback de recusa podem ser usados juntos;
- se uma geração cabe no limite de tempo do modo `inline`, com cada perfil.

Como testar: `docs/TESTING.md`.
