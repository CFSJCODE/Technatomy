-- Technatomy — RLS nos fluxos do usuário comum (dono do projeto, papel editor).
-- (O número 0002 é o endurecimento específico do Supabase, em db/supabase/.)
--
-- Os dois pontos abaixo ficavam em caminhos que os testes de integração ainda não percorriam:
-- a exclusão de projeto e a gravação da auditoria fora do papel de administrador.

-- ------------------------------------------------------------------ 1. lixeira de projetos
-- Um UPDATE com WHERE precisa ler a tabela, e nesse caso o PostgreSQL aplica a política de SELECT
-- também à linha NOVA. Como projects_read exige "deleted_at is null", a exclusão lógica
-- (update projects set deleted_at = now()) era recusada para qualquer papel com
-- "new row violates row-level security policy for table projects".
--
-- A lixeira passa a existir só para a transação que a pede (app.trash = 'on', definido com
-- set_config local pelo backend) e, mesmo assim, mostra apenas os projetos do próprio usuário
-- (ou todos, para administradores). Consultas normais continuam sem enxergar projetos excluídos.
-- current_setting é do pg_catalog: não depende de função nova nem de grants.
create policy projects_read_trash on projects for select using (
  deleted_at is not null
  and coalesce(current_setting('app.trash', true), '') = 'on'
  and (owner_id = app_user_id() or app_is_admin())
);

-- ------------------------------------------------------------------ 2. auditoria: ninguém grava em nome de outro
-- A política inicial (audit_logs_insert_any, with check (true)) deixava qualquer contexto inserir qualquer
-- linha na trilha, inclusive com o actor_id de outro usuário ou sem ator. A trilha continua sendo gravada na
-- mesma transação da ação (ou ambas valem, ou nenhuma), mas quem age passa a gravar só a PRÓPRIA linha.
-- Administradores e o contexto de sistema seguem cobertos por audit_logs_admin; ler continua restrito a eles.
drop policy audit_logs_insert_any on audit_logs;
create policy audit_logs_self_insert on audit_logs for insert with check (
  actor_id is not null and actor_id = app_user_id()
);
