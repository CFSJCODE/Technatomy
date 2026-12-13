-- Technatomy — endurecimento específico do Supabase (aplicar DEPOIS de db/migrations/0001_init.sql).
-- Não roda no Postgres local: depende dos papéis anon/authenticated do Supabase.
--
-- Por quê:
--  * O Supabase expõe o schema public pela Data API (PostgREST) aos papéis anon/authenticated.
--    O Technatomy NÃO usa a Data API: todo acesso passa pelo backend Next.js. Então revogamos tudo.
--  * O backend conecta como technatomy_app (sem BYPASSRLS), dono das tabelas. Como as tabelas
--    de dados têm FORCE ROW LEVEL SECURITY, nem o dono escapa das políticas — mesmo modelo do
--    Postgres local (papel "technatomy").
--  * A senha do papel NÃO está aqui (o histórico de migrações é legível no painel). O proprietário
--    define no SQL Editor:  alter role technatomy_app password '<senha forte>';

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'technatomy_app') then
    create role technatomy_app login nobypassrls noinherit;
  end if;
end $$;
grant technatomy_app to postgres;
alter role technatomy_app set search_path = public, extensions;
grant usage on schema public, extensions to technatomy_app;
grant create on schema public to technatomy_app;

-- posse de todos os objetos do app
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I owner to technatomy_app', r.tablename);
  end loop;
  for r in select sequencename from pg_sequences where schemaname = 'public' loop
    execute format('alter sequence public.%I owner to technatomy_app', r.sequencename);
  end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'app\_%' loop
    execute format('alter function %s owner to technatomy_app', r.sig);
  end loop;
end $$;

-- fecha a Data API
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;
grant execute on function public.app_user_id(), public.app_role(), public.app_is_admin() to technatomy_app;
alter default privileges for role technatomy_app in schema public revoke all on tables from anon, authenticated;
alter default privileges for role technatomy_app in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role technatomy_app in schema public revoke all on functions from anon, authenticated, public;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, public;

-- tabelas acessadas só pelo backend (sem políticas): RLS ligada sem FORCE => o dono (technatomy_app)
-- acessa, qualquer outro papel vê zero linhas. Defesa em profundidade além do revoke acima.
alter table users enable row level security;
alter table sessions enable row level security;
alter table rate_limit_buckets enable row level security;
alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table technical_references enable row level security;

-- funções com search_path fixo (aviso "function_search_path_mutable" do advisor)
alter function public.app_user_id() set search_path = pg_catalog, public;
alter function public.app_role() set search_path = pg_catalog, public;
alter function public.app_is_admin() set search_path = pg_catalog, public;
