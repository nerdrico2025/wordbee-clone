import { CheckCircle2, ExternalLink } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import type { LineArticleSummary } from "@/lib/production-line-types";
import { agendadoPara } from "@/lib/publicacao";
import { ARTICLE_TYPE_OPTIONS } from "@/lib/article-type-options";

const TYPE_LABELS: Record<string, string> = Object.fromEntries(ARTICLE_TYPE_OPTIONS.map((t) => [t.value, t.label]));

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** `showTipo`: linha com tipo automático mostra o tipo escolhido de cada artigo. */
export function PublishedArticlesSection({ articles, showTipo = false }: { articles: LineArticleSummary[]; showTipo?: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Artigos Publicados ({articles.length})</CardTitle>
      </CardHeader>
      <CardContent>
        {articles.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">Nenhum artigo publicado ainda.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-graphite-700/60">
            {articles.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-white">{a.titulo}</p>
                    <p className="text-xs text-zinc-400">
                      {showTipo && `${TYPE_LABELS[a.tipo] ?? a.tipo} · `}{agendadoPara("PUBLICADO", a.publishedAt) ? "Agendado para" : "Publicado em"} {formatDateTime(a.publishedAt)}
                    </p>
                  </div>
                </div>
                {a.wpUrl && !agendadoPara("PUBLICADO", a.publishedAt) && (
                  <a
                    href={a.wpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary-600 hover:underline"
                  >
                    Ver no blog <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
