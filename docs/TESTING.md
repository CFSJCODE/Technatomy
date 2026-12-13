# Testes

Três camadas, da mais barata para a mais próxima do uso real. **Nenhuma delas chama a API da Anthropic.**

| Camada | Comando | Depende de | O que cobre |
|---|---|---|---|
| Unidade | `npm test` | Nada externo | Formato de cena (TSF), formato de geração (TSF-G) e compilação, validador, catálogo, cofre e redação de segredos, redirecionamento seguro, leitura dos cabeçalhos do pedido (o endereço de quem pediu só é aceito quando é um IP puro; o corpo só conta como JSON pelo tipo declarado em si), busca do caractere nulo (U+0000) num valor lido de JSON, que diz em qual campo ele está, montagem da chamada ao modelo, contraste WCAG dos tokens de tema (ver `docs/design/DESIGN_TOKENS.md`), lógica do formulário de perfis de geração (o que é enviado, o maior limite de tokens que o campo aceita, quanto custam tantos tokens de saída pelo preço cadastrado, o que impede a geração quando falta perfil cadastrado ou habilitado, lista de modelos e o estado do cartão: envio em andamento, resposta que chega atrasada e valores gravados que mudaram por outro caminho enquanto a pessoa editava), e a regra de que todo formulário com campo de senha declara `method="post"`, para nunca ser enviado pelo endereço da página |
| Integração | `npm run test:integration` | PostgreSQL real | RLS, autenticação e sessões, projetos, fila e pipeline de geração do começo ao fim, edição de perfis de geração: a regra (validação, pedido que repete valores gravados, duas gravações ao mesmo tempo, auditoria na mesma transação da alteração, faixa do limite conferida na coluna do banco) e a rota `PATCH /api/admin/profiles` (sessão, papel, origem da requisição, formato do corpo), e configurações de IA: a regra (só o que mudou é gravado e o resto fica como estava, pedido que repete valores gravados, pedido sem nenhuma configuração, perfil padrão conferido só quando muda, duas gravações ao mesmo tempo, auditoria na mesma transação da alteração) e a rota `PATCH /api/admin/settings` (sessão, papel, origem da requisição, formato do corpo, faixa de cada configuração e as regras do idioma, que entra no texto enviado ao modelo), gestão de usuários: a regra (papel e situação de quem pede lidos do banco na hora da alteração, limites de cada papel, ninguém altera a própria conta, reativar limpa o bloqueio por tentativas, trocar papel ou bloquear encerra as sessões, e-mail repetido, senha redefinida sem aparecer na resposta nem na auditoria, auditoria na mesma transação e dois pedidos ao mesmo tempo, inclusive dois Super Admins que se rebaixam) e as rotas `PATCH` e `POST /api/admin/users` e `POST /api/admin/users/[id]/password`, a revogação de credencial com id inválido (404, sem registro na auditoria), e o envoltório comum a todas as rotas (`apiRoute`): o endereço de quem pediu que vai para a auditoria, o tipo declarado do corpo, o caractere nulo no corpo e no endereço do pedido, o cabeçalho `Cache-Control: no-store` em toda resposta e as duas origens aceitas num pedido que altera |
| Tipos e build | `npm run typecheck` e `npm run build` | Nada externo | Tipos estritos e build de produção |

`npm run test:e2e` está configurado, mas ainda não há cenários de navegador no repositório (`tests/e2e` está vazio).

## Testes de rota

`tests/integration/profiles-route.test.ts` e `tests/integration/settings-route.test.ts` chamam o handler
exportado por cada rota com uma `NextRequest` de verdade e com sessões criadas no banco pelo mesmo login que a
tela usa. A única peça substituída é `next/headers`, que só existe dentro do servidor do Next: o teste entrega
o cookie da sessão no lugar dela. O resto é o código de produção: checagem de origem, permissão, leitura e
validação do corpo, regra e auditoria.

`tests/integration/api-route.test.ts` testa do mesmo jeito o que é igual para todas as rotas, porque fica no
envoltório `apiRoute` (`src/server/http.ts`), e não em cada uma:

- o endereço de quem pediu (`X-Forwarded-For`) só vai para a auditoria quando é um IP puro; qualquer outro
  texto é descartado, e o pedido segue;
- o corpo só é lido como JSON quando o tipo declarado é JSON em si, e não quando o texto aparece num parâmetro;
- o caractere nulo (U+0000), que o PostgreSQL não guarda em texto, vira resposta 400 com o nome do campo, tanto
  no corpo quanto no endereço do pedido (caminho e consulta), em vez de derrubar a consulta no banco;
- toda resposta sai com `Cache-Control: no-store`, inclusive as de erro, a não ser que a rota defina o seu;
- um pedido que altera e declara a origem só é aceito de duas: a configurada e a do próprio endereço do pedido.

Esse arquivo usa as rotas de perfis, de configurações e de auditoria, e rotas mínimas escritas no próprio
teste para o que nenhuma rota de verdade produz hoje (um erro interno, uma resposta com cabeçalho próprio, um
redirecionamento, um parâmetro de caminho).

O que esses testes **não provam**: o roteamento do Next (que cada arquivo responde em `/api/admin/profiles` e
em `/api/admin/settings`, e se o roteador chega a entregar a uma rota um parâmetro de caminho com o caractere
nulo), os cabeçalhos que um navegador de verdade envia e o comportamento atrás do proxy da hospedagem. Por
enquanto só as rotas de perfis e de configurações têm testes próprios desse tipo; as demais são cobertas
apenas no que o envoltório faz por todas.

## Banco dos testes de integração

Os testes de integração não usam mock de banco. Se o PostgreSQL não estiver de pé, eles falham de propósito.

- O banco é separado do de desenvolvimento. O endereço padrão está em `tests/integration/setup.ts` e pode ser
  trocado pela variável `TEST_DATABASE_URL`.
- O esquema vem das migrações: rode `npm run db:migrate` com `DATABASE_URL` apontando para o banco de teste.
- O papel usado na conexão **não pode ser superusuário nem ter `BYPASSRLS`**. O PostgreSQL ignora a RLS para
  esses papéis, e os testes passariam sem provar o isolamento entre usuários.
- Os arquivos rodam um de cada vez (`fileParallelism: false`), porque compartilham o banco.
- Uma única função do servidor é trocada, em um único teste: em `tests/integration/settings.test.ts`, a
  auditoria falha uma vez de propósito, antes de enviar qualquer comando ao banco, para provar que a alteração
  não fica gravada nesse caso. A falha de um comando o próprio driver devolve ao fim da transação, então só
  esse outro tipo de falha precisava da troca. Todos os outros testes usam a auditoria de verdade.

## A API da Anthropic nos testes

`tests/support/fake-anthropic.ts` é um servidor HTTP local que responde no formato de streaming da API de
mensagens. Os testes usam o **SDK de verdade** apontado para ele, então exercitam:

- a requisição que sai (modelo, esforço, limite de tokens, formato de saída, cabeçalhos);
- o acúmulo do stream e a leitura de `stop_reason` e de `usage`;
- as falhas: resposta cortada por `max_tokens`, recusa, resposta fora do formato, erros 400, 401 e 529,
  erro no meio do stream e resposta que não termina no prazo.

O que esse servidor **não prova**:

- que a API real aceita a requisição (limites do schema de saída, modelos liberados para a conta, o uso
  conjunto de saída estruturada com o fallback de recusa);
- a qualidade do que o modelo escreve;
- quanto tempo uma geração real leva.

Só uma chamada com chave real mostra isso. **Até agora nenhuma geração real foi executada por estes testes
nem pelo desenvolvimento.**

### Para onde a chave pode ir

O código de produção fixa o endereço `https://api.anthropic.com` em `src/server/ai/client.ts` e ignora a
variável de ambiente `ANTHROPIC_BASE_URL`. Só um teste passa outro endereço, e sempre de forma explícita.
`tests/unit/generator.test.ts` tem um teste que falha se esse endereço voltar a depender do ambiente.

## Primeiro teste real (manual)

Cada geração consome créditos da conta dona da chave cadastrada.

1. No Control Center, na aba "Chave de IA", cadastre a chave e use o teste de credencial. Ele faz uma chamada
   mínima e pode gerar cobrança.
2. No Studio, abra um projeto, vá à aba Assistente, escreva um pedido simples e escolha o perfil mais leve.
3. Acompanhe as etapas na própria aba. Em caso de falha, a mensagem diz a causa (tempo, formato, recusa,
   limite de tokens, cobrança, chave).
4. No Control Center, na aba "Visão geral", confira o uso registrado: o custo estimado e os tokens do mês
   passam a incluir a chamada.

## Ao escrever um teste de proteção

Confira que ele falha quando a proteção é retirada. Um teste que passa com e sem a regra não protege nada.
