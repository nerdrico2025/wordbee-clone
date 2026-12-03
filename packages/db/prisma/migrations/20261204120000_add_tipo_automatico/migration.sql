-- Tipo de artigo escolhido pela IA a cada artigo (linhas de produção) e tipo
-- gravado em cada item da fila de títulos. Ver DECISIONS.md "tipo de artigo
-- automático" (2026-12-04).
--
-- Puramente aditiva e idempotente: linhas existentes ficam com
-- tipo_automatico = false (tipo fixo, como hoje) e itens da fila com tipo
-- NULL. O código antigo não conhece as colunas e segue funcionando, então
-- aplique ANTES do deploy do código novo.
ALTER TABLE "production_lines" ADD COLUMN IF NOT EXISTS "tipo_automatico" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "title_queue" ADD COLUMN IF NOT EXISTS "tipo" "ArticleType";
