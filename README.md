# Technatomy

**The Anatomy of Technology.** Explore. Disassemble. Understand.

Plataforma web de visualização científica e de engenharia. Um objeto técnico vira uma cena 3D feita de dados:
peças, hierarquia, materiais, vista explodida, corte e movimento. A cena pode ser explorada no navegador e
gerada ou refinada por IA a partir de um pedido em texto.

## O que existe hoje

| Área | Rota | O que faz |
|---|---|---|
| Landing | `/` | Apresentação com uma cena 3D de demonstração |
| Explorer | `/explorer` | Galeria das cenas curadas e dos projetos públicos |
| Studio | `/studio/demo/:id` e `/studio/p/:id` | Área 3D com vista explodida e modos de exibição (sólido, raio-X, arame, técnico), lista de peças, inspetor, assistente de IA e painel do projeto |
| Atlas | `/atlas` | Catálogo de peças e conceitos; cada entrada abre a peça no contexto da máquina |
| Knowledge Center | `/knowledge` | De onde vêm os números e como o formato de cena funciona |
| Projetos | `/dashboard` | Projetos, versões e gerações do usuário |
| Control Center | `/admin` | Saúde do ambiente, chave da Anthropic, usuários, edição dos perfis de geração (modelo, esforço, limite de tokens, habilitado ou não) e trilha de auditoria |
| Configuração inicial | `/setup` | Cria o primeiro administrador. Só funciona enquanto o banco não tem nenhum usuário |

O que ainda falta: criar e convidar usuários pela tela, escolher o perfil padrão e habilitar modelos pela tela,
editar prompts e skills pela tela, conversa dedicada com a IA, envio de documentos, lixeira com restauração e
testes de navegador no repositório.

## Três decisões que sustentam o resto

- **A IA produz dados, nunca código.** O modelo devolve um documento JSON que descreve a cena. Esse documento
  passa por um schema, por uma compilação e por um validador antes de chegar ao visualizador, e um motor
  determinístico (`src/engine`) transforma os dados em geometria. Nada que o modelo escreve é executado.
  Detalhes em [docs/AI_PIPELINE.md](docs/AI_PIPELINE.md).
- **O isolamento entre usuários está no banco.** Projetos, cenas, gerações, credenciais e auditoria ficam em
  tabelas com Row Level Security forçada. O backend conecta com um papel sem `BYPASSRLS` e cada requisição
  roda numa transação que carrega o usuário e o papel.
- **A chave da Anthropic fica só no servidor.** Ela é cadastrada no Control Center, guardada criptografada
  (AES-256-GCM, com uma chave mestra que vem do ambiente) e nunca volta inteira para o navegador. Os
  formulários que pedem senha ou chave declaram `method="post"`: se forem enviados antes de a página ficar
  interativa, os campos vão no corpo da requisição, e não no endereço.

## Rodar localmente

Requisitos: Node.js 22 ou mais novo e PostgreSQL (desenvolvido e testado com a versão 16).

```bash
# 1. Banco. Senha de exemplo, só para desenvolvimento local. O papel NÃO deve ser superusuário:
#    o PostgreSQL ignora a RLS para superusuários, e a aplicação depende dela.
psql -U postgres -c "create role technatomy login password 'technatomy'"
psql -U postgres -c "create database technatomy owner technatomy"

# 2. Dependências e ambiente
npm install
cp .env.example .env.local      # preencha TECHNATOMY_MASTER_KEY; o comando para gerar está no arquivo

# 3. Esquema
npm run db:migrate

# 4. Aplicação
npm run dev                     # http://localhost:3000
```

Na primeira execução, abra `http://localhost:3000/setup`. A tela cria o primeiro administrador, os dados de
referência (modelos, perfis de geração, prompts) e as cenas de demonstração. A senha é digitada no navegador
e não passa por terminal nem por arquivo.

Variáveis de ambiente (os valores nunca vão para o repositório):

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Conexão do PostgreSQL usada pela aplicação |
| `TECHNATOMY_MASTER_KEY` | Chave mestra do cofre de credenciais: 32 bytes em base64 |
| `APP_ORIGIN` | Origem pública da aplicação, usada na verificação de CSRF |
| `WORKER_DATABASE_URL` | Opcional. Conexão de sessão para o worker, quando a da aplicação passa por um pooler em modo transação |
| `TECHNATOMY_JOB_RUNNER` | Opcional. `worker` ou `inline` (ver abaixo) |

## Geração por IA

1. Um administrador cadastra a chave da API da Anthropic em `/admin`, na seção "Chave de IA". O teste da
   credencial faz uma chamada mínima e pode gerar cobrança.
2. No Studio, a aba "Assistente" recebe o pedido, o modo (criar ou refinar) e o perfil de geração.
3. O pedido entra numa fila no próprio PostgreSQL e é processado de um destes dois jeitos:
   - `worker`: um processo separado, iniciado com `npm run worker`. É o padrão fora do Vercel e não tem limite
     de tempo próprio.
   - `inline`: dentro da função que recebeu o pedido, depois que a resposta foi enviada. É o padrão no
     Vercel, onde uma geração tem cerca de 4 minutos para terminar.

**Cada geração consome créditos da conta da Anthropic cadastrada.** Os testes do repositório não chamam a API.

## Testes

| Comando | O que roda |
|---|---|
| `npm test` | Testes de unidade, sem dependência externa |
| `npm run test:integration` | Testes de integração contra um PostgreSQL real (RLS, autenticação, projetos, fila, pipeline, edição de perfis de geração e configurações de IA, regra e rota nos dois casos) |
| `npm run typecheck` | Tipos estritos |
| `npm run build` | Build de produção |

Como preparar o banco de teste e o que os testes provam (e o que não provam) está em
[docs/TESTING.md](docs/TESTING.md).

## Publicar

A aplicação foi feita para rodar no Vercel com um PostgreSQL gerenciado (o projeto usa o Supabase).

- As migrações de `db/migrations` valem para qualquer PostgreSQL. `db/supabase/0002_supabase_hardening.sql`
  é específica do Supabase: fecha a Data API para os papéis públicos e cria o papel da aplicação.
- As variáveis da tabela acima são definidas no painel do provedor, nunca em arquivo versionado.
- `GET /api/health` diz o que está pronto: chave mestra, banco, esquema e RLS, migrações, administrador
  inicial, chave da Anthropic e executor de gerações. O Control Center mostra o mesmo relatório e avisa quando
  o banco está atrás do código.

## Estrutura do repositório

| Caminho | Conteúdo |
|---|---|
| `src/app` | Páginas e rotas de API (Next.js, App Router) |
| `src/components` | Interface: landing, Studio, visualizador de cena e moldura da aplicação |
| `src/engine` | Motor 3D (Three.js): geometria, materiais, vista explodida e visualizador |
| `src/scene` | Technatomy Scene Format (TSF): schema, validador, cinemática e cenas de demonstração |
| `src/ai` | Prompts, formato de geração (TSF-G) e compilação para TSF |
| `src/server` | Banco e RLS, autenticação, cofre, fila, pipeline de geração, auditoria e saúde do ambiente |
| `src/lib` | Utilitários sem dependência do servidor: catálogo de peças, contraste de cores, redirecionamento seguro e a lógica do formulário de perfis de geração |
| `src/worker` | Processo que executa as gerações fora do Vercel |
| `db` | Migrações SQL |
| `scripts` | Migração, dados de referência, criação de administrador pelo terminal e tabela de contraste |
| `tests` | Testes de unidade e de integração, e o servidor local que imita a API da Anthropic |
| `docs` | Pipeline de IA, testes e design |

## Design

Os tokens de tema ficam em `src/app/globals.css`. O contraste de cada par de cor é calculado pela fórmula da
WCAG e guardado por teste: a tabela está em [docs/design/DESIGN_TOKENS.md](docs/design/DESIGN_TOKENS.md). Os
documentos de referência de design do projeto estão em `docs/design/source/`.

## Créditos

Alguns mecanismos foram adaptados de projetos de código aberto sob a licença MIT. A atribuição está no
comentário de cada arquivo que os usa:

- Anatomy (`wheresryan22/anatomy`): auditoria geométrica do validador de cenas e primitivas de geometria.
- Teardown (`gvsrusa/teardown` e `elvarofficial/teardown`): vista explodida por camadas dirigida por um único
  valor, contrato de animação sem estado e gerador de engrenagens.
- As seções de método dos prompts derivam das skills dos dois projetos.
