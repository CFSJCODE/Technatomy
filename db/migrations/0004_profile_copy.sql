-- Technatomy — correção de texto nos dados de referência (migração só de dados).
--
-- A descrição inicial do perfil de geração "quick" dizia "em poucos segundos". O produto não promete
-- duração: o tempo de uma geração depende do pedido, do modelo e da fila da API. A descrição aparece na
-- seção "Perfis de geração" do Control Center, então uma instalação criada antes da correção do seed
-- ainda exibe a promessa ali.
--
-- A troca só acontece onde o texto ainda é o original: uma descrição que um administrador já editou fica
-- como está. Em instalação nova a tabela está vazia neste ponto e nada muda (o seed já grava o texto novo).
--
-- Esta migração não entra em src/server/schema-level.ts: nenhuma função do sistema depende dela.

-- generation_profiles tem RLS forçada e só aceita escrita de administrador ou do contexto de sistema.
-- O valor vale apenas para a transação desta migração (terceiro argumento = true).
select set_config('app.role', 'system', true);

update generation_profiles
   set description = 'Esboço conceitual, com menos peças e menos detalhe. É o perfil mais leve.',
       updated_at = now()
 where id = 'quick'
   and description = 'Esboço conceitual em poucos segundos; menos peças.';
