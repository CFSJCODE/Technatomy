# Testes

Três camadas, da mais barata para a mais próxima do uso real. **Nenhuma delas chama a API da Anthropic.**

| Camada | Comando | Depende de | O que cobre |
|---|---|---|---|
| Unidade | `npm test` | Nada externo | Formato de cena (TSF), formato de geração (TSF-G) e compilação, validador, catálogo, cofre e redação de segredos, redirecionamento seguro, montagem da chamada ao modelo, contraste WCAG dos tokens de tema (ver `docs/design/DESIGN_TOKENS.md`), lógica do formulário de perfis de geração (o que é enviado, teto do limite de tokens, custo por chamada) |
| Integração | `npm run test:integration` | PostgreSQL real | RLS, autenticação e sessões, projetos, fila e pipeline de geração do começo ao fim, edição de perfis de geração (validação, permissão e auditoria) |
| Tipos e build | `npm run typecheck` e `npm run build` | Nada externo | Tipos estritos e build de produção |

`npm run test:e2e` está configurado, mas ainda não há cenários de navegador no repositório (`tests/e2e` está vazio).

## Banco dos testes de integração

Os testes de integração não usam mock de banco. Se o PostgreSQL não estiver de pé, eles falham de propósito.

- O banco é separado do de desenvolvimento. O endereço padrão está em `tests/integration/setup.ts` e pode ser
  trocado pela variável `TEST_DATABASE_URL`.
- O esquema vem das migrações: rode `npm run db:migrate` com `DATABASE_URL` apontando para o banco de teste.
- O papel usado na conexão **não pode ser superusuário nem ter `BYPASSRLS`**. O PostgreSQL ignora a RLS para
  esses papéis, e os testes passariam sem provar o isolamento entre usuários.
- Os arquivos rodam um de cada vez (`fileParallelism: false`), porque compartilham o banco.

## A API da Anthropic nos testes

`tests/support/fake-anthropic.ts` é um servidor HTTP local que responde no formato de streaming da API de
mensagens. Os testes usam o **SDK de verdade** apontado para ele, então exercitam:

- a requisição que sai (modelo, esforço, teto de tokens, formato de saída, cabeçalhos);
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

1. Em Admin → Chave de IA, cadastre a chave e use o teste de credencial. Ele faz uma chamada mínima e pode
   gerar cobrança.
2. No Studio, abra um projeto, vá à aba Assistente, escreva um pedido simples e escolha o perfil mais leve.
3. Acompanhe as etapas na própria aba. Em caso de falha, a mensagem diz a causa (tempo, formato, recusa,
   limite de tokens, cobrança, chave).
4. Em Admin, confira o uso registrado: tokens e custo estimado da chamada.

## Ao escrever um teste de proteção

Confira que ele falha quando a proteção é retirada. Um teste que passa com e sem a regra não protege nada.
