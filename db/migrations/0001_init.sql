-- Technatomy — esquema inicial (PostgreSQL ≥ 15; compatível com Supabase).
-- Isolamento multiusuário em duas camadas:
--   1. autorização no backend (RBAC + verificação de dono em cada consulta);
--   2. Row Level Security FORÇADA nas tabelas de dados de usuário, lendo o contexto da transação
--      (app.user_id / app.role definidos por set_config em cada requisição — ver src/server/db/index.ts).

create extension if not exists pgcrypto;
create extension if not exists citext;

create or replace function app_user_id() returns uuid language sql stable as
$$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create or replace function app_role() returns text language sql stable as
$$ select coalesce(nullif(current_setting('app.role', true), ''), 'anonymous') $$;
create or replace function app_is_admin() returns boolean language sql stable as
$$ select app_role() in ('admin', 'super_admin', 'system') $$;

-- ------------------------------------------------------------------ identidade
create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  password_hash text not null,
  display_name text not null check (length(display_name) between 1 and 80),
  role text not null default 'viewer' check (role in ('super_admin', 'admin', 'editor', 'viewer')),
  status text not null default 'active' check (status in ('active', 'blocked')),
  failed_logins int not null default 0,
  locked_until timestamptz,
  monthly_token_limit bigint,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table sessions (
  id text primary key,                      -- SHA-256 do token opaco; o token em si nunca é armazenado
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  reauth_at timestamptz,                    -- última reautenticação (operações sensíveis)
  revoked_at timestamptz,
  ip inet,
  user_agent text
);
create index sessions_user_idx on sessions(user_id) where revoked_at is null;

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table workspace_members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
  primary key (workspace_id, user_id)
);

-- ------------------------------------------------------------------ projetos e cenas
create table projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id) on delete cascade,
  workspace_id uuid references workspaces(id) on delete set null,
  title text not null check (length(title) between 1 and 160),
  description text not null default '',
  domain text not null default 'other',
  visibility text not null default 'private' check (visibility in ('private', 'workspace', 'public')),
  tags text[] not null default '{}',
  license text not null default 'all-rights-reserved',
  current_version_id uuid,
  thumbnail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index projects_owner_idx on projects(owner_id, updated_at desc) where deleted_at is null;
create index projects_public_idx on projects(visibility, updated_at desc) where deleted_at is null;

create table scene_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version int not null,
  tsf jsonb not null,
  validation jsonb not null,
  source text not null check (source in ('curated', 'ai', 'manual', 'import')),
  message text not null default '',
  generation_job_id uuid,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, version)
);
alter table projects add constraint projects_current_version_fk foreign key (current_version_id) references scene_versions(id) on delete set null deferrable initially deferred;

create table favorites (
  user_id uuid not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, project_id)
);

create table technical_references (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  url text,
  kind text not null,
  created_at timestamptz not null default now()
);

create table knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  title text not null,
  mime text not null,
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text not null,
  storage_path text not null,
  status text not null default 'stored' check (status in ('stored', 'processing', 'indexed', 'failed')),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ geração por IA
create table generation_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  prompt text not null check (length(prompt) between 3 and 4000),
  mode text not null check (mode in ('create', 'refine')),
  base_version_id uuid references scene_versions(id) on delete set null,
  profile text not null default 'balanced',
  model text,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  attempts int not null default 0,
  max_attempts int not null default 2,
  error text,
  result_version_id uuid references scene_versions(id) on delete set null,
  locked_by text,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index generation_jobs_queue_idx on generation_jobs(created_at) where status = 'queued';
create index generation_jobs_user_idx on generation_jobs(user_id, created_at desc);

create table generation_steps (
  id bigserial primary key,
  job_id uuid not null references generation_jobs(id) on delete cascade,
  step text not null,
  status text not null check (status in ('running', 'ok', 'warning', 'error')),
  detail jsonb not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index generation_steps_job_idx on generation_steps(job_id, id);

create table usage_events (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  job_id uuid references generation_jobs(id) on delete set null,
  kind text not null check (kind in ('generation', 'credential_test', 'refine')),
  provider text not null default 'anthropic',
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  latency_ms int,
  ok boolean not null,
  error text,
  created_at timestamptz not null default now()
);
create index usage_events_time_idx on usage_events(created_at desc);
create index usage_events_user_idx on usage_events(user_id, created_at desc);

-- ------------------------------------------------------------------ configuração de IA (somente backend)
create table ai_credentials (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'anthropic',
  label text not null,
  ciphertext bytea not null,                -- AES-256-GCM com DEK aleatória
  iv bytea not null,
  tag bytea not null,
  wrapped_dek bytea not null,               -- DEK cifrada com a KEK (TECHNATOMY_MASTER_KEY)
  dek_iv bytea not null,
  dek_tag bytea not null,
  key_hint text not null,                   -- ex.: "sk-ant-…a1B2"
  status text not null default 'unverified' check (status in ('unverified', 'valid', 'invalid', 'revoked')),
  last_validated_at timestamptz,
  last_error text,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index ai_credentials_active_idx on ai_credentials(provider) where revoked_at is null;

create table ai_models (
  id text primary key,
  display_name text not null,
  enabled boolean not null default true,
  input_usd_per_mtok numeric(10, 4),
  output_usd_per_mtok numeric(10, 4),
  max_input_tokens int,
  max_output_tokens int,
  source text not null default 'models_api',
  updated_at timestamptz not null default now()
);

create table generation_profiles (
  id text primary key,
  name text not null,
  description text not null default '',
  model text not null,
  effort text not null default 'medium' check (effort in ('low', 'medium', 'high', 'xhigh', 'max')),
  max_tokens int not null default 32000 check (max_tokens between 1024 and 128000),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table system_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table feature_flags (
  key text primary key,
  enabled boolean not null default false,
  description text not null default '',
  updated_at timestamptz not null default now()
);

create table prompt_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  kind text not null check (kind in ('system', 'generation', 'analysis', 'review', 'domain')),
  active_version_id uuid,
  created_at timestamptz not null default now()
);
create table prompt_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references prompt_templates(id) on delete cascade,
  version int not null,
  content text not null,
  notes text not null default '',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version)
);
alter table prompt_templates add constraint prompt_templates_active_fk foreign key (active_version_id) references prompt_versions(id) on delete set null deferrable initially deferred;

create table skill_registry (
  id text primary key,                      -- namespace/nome, ex.: "anatomy/iso-technical"
  name text not null,
  namespace text not null,
  description text not null,
  source_url text not null,
  license text not null,
  enabled boolean not null default true,
  status text not null default 'operational' check (status in ('operational', 'degraded', 'disabled')),
  created_at timestamptz not null default now()
);
create table skill_versions (
  id uuid primary key default gen_random_uuid(),
  skill_id text not null references skill_registry(id) on delete cascade,
  version text not null,
  upstream_commit text,
  notes text not null default '',
  status text not null default 'pending_review' check (status in ('pending_review', 'approved', 'rejected', 'active', 'retired')),
  approved_by uuid references users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (skill_id, version)
);

create table rate_limit_buckets (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);

create table audit_logs (
  id bigserial primary key,
  actor_id uuid references users(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  ip inet,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_time_idx on audit_logs(created_at desc);

-- ------------------------------------------------------------------ Row Level Security
alter table projects enable row level security;
alter table projects force row level security;
create policy projects_read on projects for select using (
  deleted_at is null and (owner_id = app_user_id() or visibility = 'public' or app_is_admin()
    or (visibility = 'workspace' and workspace_id in (select workspace_id from workspace_members where user_id = app_user_id())))
);
create policy projects_insert on projects for insert with check (owner_id = app_user_id() and app_role() in ('editor', 'admin', 'super_admin'));
create policy projects_update on projects for update using (owner_id = app_user_id() or app_is_admin()) with check (owner_id = app_user_id() or app_is_admin());
create policy projects_delete on projects for delete using (owner_id = app_user_id() or app_is_admin());

alter table scene_versions enable row level security;
alter table scene_versions force row level security;
create policy scene_versions_read on scene_versions for select using (exists (select 1 from projects p where p.id = project_id));
create policy scene_versions_insert on scene_versions for insert with check (
  app_role() = 'system' or exists (select 1 from projects p where p.id = project_id and (p.owner_id = app_user_id() or app_is_admin()))
);

alter table generation_jobs enable row level security;
alter table generation_jobs force row level security;
create policy generation_jobs_owner on generation_jobs for all using (user_id = app_user_id() or app_is_admin()) with check (user_id = app_user_id() or app_is_admin());

alter table generation_steps enable row level security;
alter table generation_steps force row level security;
create policy generation_steps_read on generation_steps for all using (exists (select 1 from generation_jobs j where j.id = job_id)) with check (app_is_admin());

alter table favorites enable row level security;
alter table favorites force row level security;
create policy favorites_owner on favorites for all using (user_id = app_user_id()) with check (user_id = app_user_id());

alter table knowledge_documents enable row level security;
alter table knowledge_documents force row level security;
create policy knowledge_owner on knowledge_documents for all using (owner_id = app_user_id() or app_is_admin()) with check (owner_id = app_user_id());

alter table usage_events enable row level security;
alter table usage_events force row level security;
create policy usage_events_read on usage_events for select using (user_id = app_user_id() or app_is_admin());
create policy usage_events_write on usage_events for insert with check (app_is_admin() or user_id = app_user_id());

-- tabelas administrativas: só admin/sistema
do $$
declare t text;
begin
  foreach t in array array['ai_credentials','ai_models','generation_profiles','system_settings','feature_flags',
                           'prompt_templates','prompt_versions','skill_registry','skill_versions','audit_logs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all using (app_is_admin()) with check (app_is_admin())', t || '_admin', t);
  end loop;
end $$;
-- leitura não sensível para usuários autenticados (perfis e modelos habilitados, flags)
create policy generation_profiles_read on generation_profiles for select using (app_user_id() is not null and enabled);
create policy ai_models_read on ai_models for select using (app_user_id() is not null and enabled);
create policy feature_flags_read on feature_flags for select using (true);
create policy skill_registry_read on skill_registry for select using (app_user_id() is not null);
create policy audit_logs_insert_any on audit_logs for insert with check (true);
-- credenciais: NUNCA legíveis fora de admin/sistema (a política *_admin acima já restringe)
