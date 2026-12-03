-- Categoria escolhida pela IA a cada artigo (linhas de produção) e tema
-- gravado em cada item da fila de títulos. Ver DECISIONS.md "categoria
-- automática" (2026-12-03).
--
-- Puramente aditiva e idempotente: linhas existentes ficam com
-- categoria_automatica = false (comportamento de hoje) e itens antigos da
-- fila com tema NULL. O código antigo não conhece as colunas e segue
-- funcionando, então aplique ANTES do deploy do código novo.
ALTER TABLE "production_lines" ADD COLUMN IF NOT EXISTS "categoria_automatica" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "title_queue" ADD COLUMN IF NOT EXISTS "tema" TEXT;
