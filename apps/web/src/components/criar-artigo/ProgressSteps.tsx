import { CheckCircle2, Loader2, XCircle, Circle } from "lucide-react";
import { cn } from "@/lib/cn";

export type StepState = "pending" | "active" | "done" | "error";

/** "Buscando notícia" só aparece no tipo Notícias. */
const STEPS: { key: string; label: string }[] = [
  { key: "noticia", label: "Buscando notícia real" },
  { key: "titulo", label: "Título" },
  { key: "conteudo", label: "Conteúdo" },
  { key: "imagem", label: "Imagem" },
  { key: "publicando", label: "Publicando" },
];

export function ProgressSteps({ progress, textoFinal }: { progress: Record<string, StepState>; textoFinal?: string }) {
  return (
    <ol className="flex flex-col gap-3">
      {STEPS.filter((s) => s.key !== "noticia" || progress.noticia).map((step) => {
        const state = progress[step.key] ?? "pending";
        return (
          <li key={step.key} className="flex items-center gap-3">
            {state === "done" && <CheckCircle2 className="h-5 w-5 text-emerald-500" />}
            {state === "active" && <Loader2 className="h-5 w-5 animate-spin text-primary-600" />}
            {state === "error" && <XCircle className="h-5 w-5 text-red-500" />}
            {state === "pending" && <Circle className="h-5 w-5 text-zinc-300 dark:text-zinc-600" />}
            <span
              className={cn(
                "text-sm",
                state === "pending" ? "text-zinc-400" : "text-zinc-800 dark:text-zinc-100",
                state === "active" && "font-medium"
              )}
            >
              {step.key === "publicando" && state === "done" ? (textoFinal ?? "Publicado") : step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
