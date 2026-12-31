import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clapperboard,
  HardDrive,
  Trash2,
  XCircle,
} from "lucide-react";import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ThinkingOrbs } from "@/components/ThinkingOrbs";
import { api, toAppError } from "@/lib/ipc";
import { formatBytes, formatDate, formatDuration } from "@/lib/format";
import { useUiStore } from "@/stores/ui";
import type { HistoryEntry } from "@/types/backend";

/**
 * Analytics: what the machine can do (tool availability) and what the app
 * has produced (render history). Everything is read straight from Rust.
 */
export function AnalyticsView() {
  const tools = useUiStore((s) => s.tools);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      setHistory(await api.getHistory());
    } catch (error) {
      toast.error(toAppError(error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function clear() {
    try {
      await api.clearHistory();
      setHistory([]);
      toast.success("История очищена");
    } catch (error) {
      toast.error(toAppError(error).message);
    }
  }

  const totalClips = history.reduce((sum, entry) => sum + entry.clipCount, 0);
  const totalBytes = history.reduce((sum, entry) => sum + entry.totalBytes, 0);
  const totalTime = history.reduce((sum, entry) => sum + entry.elapsedMs, 0);

  return (
    <div className="h-full space-y-3 overflow-y-auto scroll-fade p-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Stat
          icon={<Activity className="size-4" />}
          label="Рендерингов"
          value={String(history.length)}
        />
        <Stat
          icon={<Clapperboard className="size-4" />}
          label="Клипов создано"
          value={String(totalClips)}
        />
        <Stat
          icon={<HardDrive className="size-4" />}
          label="Записано данных"
          value={formatBytes(totalBytes)}
        />
        <Stat
          icon={<BarChart3 className="size-4" />}
          label="Время рендеринга"
          value={formatDuration(totalTime / 1000)}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <BarChart3 className="size-4 text-muted-foreground" />
                История рендеринга
              </CardTitle>
              <CardDescription className="text-xs">
                Хранится локально в папке конфигурации.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={history.length === 0}
              onClick={() => void clear()}
            >
              <Trash2 className="size-4" />
              Очистить
            </Button>
          </CardHeader>
          <CardContent className="pb-4">
            {loading ? (
              <div className="flex items-center justify-center gap-3 py-8">
                <ThinkingOrbs state="searching" size={20} />
                <span className="text-xs text-muted-foreground">
                  Загрузка истории…
                </span>
              </div>
            ) : history.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Clapperboard className="size-8 text-muted-foreground/50" />
                <p className="text-sm font-medium">Рендерингов пока нет</p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  Отрендерите первую партию в редакторе — каждый запуск
                  появится здесь вместе с числом клипов, размером и временем.
                </p>
              </div>
            ) : (
              <ScrollArea className="max-h-[440px] pr-3">
                <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Когда</TableHead>
                    <TableHead>Источник</TableHead>
                    <TableHead className="text-right">Клипы</TableHead>
                    <TableHead className="text-right">Размер</TableHead>
                    <TableHead className="text-right">Время</TableHead>
                    <TableHead>Субтитры</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((entry) => (
                    <TableRow key={`${entry.at}-${entry.sourceName}`}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(entry.at)}
                      </TableCell>
                      <TableCell
                        className="max-w-[220px] truncate text-xs"
                        title={entry.sourceName}
                      >
                        {entry.sourceName}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {entry.clipCount}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatBytes(entry.totalBytes)}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatDuration(entry.elapsedMs / 1000)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={entry.subtitles ? "secondary" : "outline"}
                          className="text-[10px]"
                        >
                          {entry.subtitles ? "вкл" : "выкл"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </ScrollArea>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="size-4 text-muted-foreground" />
              Инструменты на этом компьютере
            </CardTitle>
            <CardDescription className="text-xs">
              Работают через CLI-утилиты, управляет Rust-бэкенд.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 pb-4">
            {tools ? (
              [tools.ffmpeg, tools.ffprobe, tools.ytDlp, tools.whisper].map(
                (tool) => (
                  <div key={tool.key}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs">
                        {tool.available ? (
                          <CheckCircle2 className="size-3.5 text-emerald-500" />
                        ) : (
                          <XCircle className="size-3.5 text-destructive" />
                        )}
                        {tool.label}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {tool.available
                          ? (tool.version ?? "установлен")
                          : "не найден"}
                      </span>
                    </div>
                    {tool.available && tool.path ? (
                      <p
                        className="mt-0.5 truncate pl-[22px] text-[10px] text-muted-foreground/70"
                        title={tool.path}
                      >
                        {tool.path}
                      </p>
                    ) : null}
                  </div>
                ),
              )
            ) : (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <ThinkingOrbs state="searching" size={20} />
                Проверка инструментов…
              </div>
            )}

            <Separator className="my-3" />

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              ffmpeg рендерит клипы, yt-dlp скачивает ссылки, whisper.cpp
              записывает субтитры. Установите любую из этих утилит глобально —
              ShortClipper найдёт их в вашей <code className="text-foreground">PATH</code>.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 py-4">
        <span className="flex size-9 items-center justify-center rounded-md bg-muted text-muted-foreground">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11px] text-muted-foreground">{label}</p>
          <p className="truncate text-lg font-semibold tabular-nums">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
