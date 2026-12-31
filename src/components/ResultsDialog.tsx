import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  Download,
  FolderOpen,
  Film,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api, toAppError } from "@/lib/ipc";
import { formatBytes, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useProcessingStore } from "@/stores/processing";
import type { OutputFile, RenderSummary } from "@/types/backend";

/**
 * Post-render results: appears automatically once Rust finishes, previews
 * every generated clip in place and lets the user reveal or save-anywhere
 * each file. Closing the dialog clears the processing summary.
 */
export function ResultsDialog() {
  const status = useProcessingStore((s) => s.status);
  const summary = useProcessingStore((s) => s.summary);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  /** Snapshot of the summary being shown — survives later `succeed()` calls
   *  from background subtitle generation that clear the store copy. */
  const [result, setResult] = useState<RenderSummary | null>(null);
  const shownRef = useRef<RenderSummary | null>(null);

  const files = result?.files ?? [];

  useEffect(() => {
    if (
      status === "done" &&
      summary &&
      summary.files.length > 0 &&
      shownRef.current !== summary
    ) {
      shownRef.current = summary;
      setResult(summary);
      setSelected(0);
      setOpen(true);
    }
  }, [status, summary]);

  function close() {
    setOpen(false);
    setResult(null);
    useProcessingStore.getState().reset();
  }

  if (!result) return null;

  const current: OutputFile | undefined = files[selected];

  async function download(file: OutputFile) {
    try {
      const destination = await save({
        defaultPath: file.name,
        filters: [{ name: "Видео", extensions: ["mp4", "mov", "mkv", "webm"] }],
        title: "Сохранить клип",
      });
      if (!destination) return;
      await api.copyFile(file.path, destination);
      toast.success(`Сохранено: ${file.name}`);
    } catch (error) {
      toast.error(toAppError(error).message);
    }
  }

  async function reveal(file: OutputFile) {
    try {
      await revealItemInDir(file.path);
    } catch {
      toast.error("Не удалось открыть папку");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(next) : close())}>
      <DialogContent className="flex max-h-[86vh] max-w-3xl flex-col gap-4 overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-500" />
            Готово — {files.length} клип(ов)
          </DialogTitle>
          <DialogDescription className="truncate" title={result.outputDir}>
            {formatDuration(result.elapsedMs / 1000)} · {result.outputDir}
          </DialogDescription>
        </DialogHeader>

        {/* Preview of the selected clip */}
        {current ? (
          <div className="relative shrink-0 overflow-hidden rounded-lg border border-border/70 bg-black">
            <video
              key={current.path}
              src={convertFileSrc(current.path)}
              controls
              autoPlay
              playsInline
              className="max-h-[42vh] w-full object-contain"
            />
            <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
              {current.name}
            </span>
          </div>
        ) : null}

        {/* List of every generated file */}
        <ScrollArea className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border/70">
          <ul className="divide-y divide-border/70 p-1">
            {files.map((file, index) => (
              <li key={file.path}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={index === selected}
                  onClick={() => setSelected(index)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelected(index);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 transition-colors",
                    index === selected ? "bg-muted" : "hover:bg-muted/60",
                  )}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded bg-primary/10 text-[11px] font-medium text-primary">
                    {index + 1}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-xs font-medium"
                      title={file.name}
                    >
                      {file.name}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {formatDuration(file.duration)} · {formatBytes(file.sizeBytes)}
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title="Показать в папке"
                      aria-label={`Показать ${file.name} в папке`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void reveal(file);
                      }}
                    >
                      <FolderOpen className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title="Сохранить как…"
                      aria-label={`Сохранить ${file.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void download(file);
                      }}
                    >
                      <Download className="size-3.5" />
                    </Button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </ScrollArea>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              revealItemInDir(result.outputDir).catch(() =>
                toast.error("Не удалось открыть папку"),
              )
            }
          >
            <Film className="size-4" />
            Открыть папку вывода
          </Button>
          <Button size="sm" onClick={close}>
            Закрыть
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
