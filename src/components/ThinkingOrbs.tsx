import { ThinkingOrb, type OrbSize, type OrbState } from "thinking-orbs";
import { Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/ipc";
import { useProcessingStore } from "@/stores/processing";
import type { ProgressStage } from "@/types/backend";

/**
 * Every loading / processing indicator in ShortClipper goes through this
 * component — there are no spinners or skeletons anywhere else.
 *
 * The backend progress stage decides which of the nine tuned orb animations
 * runs, so the indicator always matches what Rust is actually doing.
 */
const STAGE_TO_ORB: Record<ProgressStage, OrbState> = {
  preparing: "working",
  analyzing: "searching",
  downloading: "connecting",
  capturing: "connecting",
  extracting: "composing",
  transcribing: "listening",
  rendering: "weaving",
  finalizing: "shaping",
  cancelled: "breathing",
  done: "solving",
};

const STAGE_LABEL: Record<ProgressStage, string> = {
  preparing: "Подготовка",
  analyzing: "Анализ видео",
  downloading: "Загрузка",
  capturing: "Захват потока",
  extracting: "Извлечение аудио",
  transcribing: "Распознавание речи",
  rendering: "Рендеринг клипов",
  finalizing: "Завершение",
  cancelled: "Отменено",
  done: "Готово",
};

interface ThinkingOrbsProps {
  /** Backend progress stage — picks the matching orb animation. */
  stage?: ProgressStage;
  /** Explicit orb state, for UI that is not driven by a backend stage. */
  state?: OrbState;
  size?: OrbSize;
  label?: string;
  className?: string;
}

export function ThinkingOrbs({
  stage,
  state,
  size = 64,
  label,
  className,
}: ThinkingOrbsProps) {
  const resolved = state ?? (stage ? (STAGE_TO_ORB[stage] ?? "working") : "working");
  const caption = label ?? (stage ? STAGE_LABEL[stage] : "Обработка");

  return (
    <ThinkingOrb
      state={resolved}
      size={size}
      theme="dark"
      aria-label={caption}
      className={className}
    />
  );
}

/**
 * Floating status card: ThinkingOrbs + stage text + percentage + cancel.
 * Mounted once by `App` and driven purely by the processing store.
 */
export function ProcessingOverlay() {
  const status = useProcessingStore((s) => s.status);
  const action = useProcessingStore((s) => s.action);
  const progress = useProcessingStore((s) => s.progress);
  const error = useProcessingStore((s) => s.error);

  if (status !== "processing") return null;

  const stage = progress?.stage ?? "preparing";
  const percent = Math.round(progress?.percent ?? 0);
  const message = progress?.message || STAGE_LABEL[stage];

  return (
    <div className="pointer-events-auto fixed bottom-6 left-1/2 z-50 w-[min(440px,90vw)] -translate-x-1/2">
      <div className="flex items-center gap-4 rounded-xl border border-border/70 bg-card/95 px-5 py-4 shadow-2xl shadow-black/40 backdrop-blur">
        <ThinkingOrbs stage={stage} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm font-semibold text-foreground">
              {action}
            </p>
            <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
              {percent}%
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {message}
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={message}
            className="mt-2 h-1 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground hover:text-destructive"
          onClick={() => void api.cancelRender()}
        >
          <Ban className="size-4" />
          Отмена
        </Button>
      </div>
      {error ? (
        <p className="mt-2 text-center text-xs text-destructive">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
