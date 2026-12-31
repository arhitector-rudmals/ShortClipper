import { open } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import {
  Download,
  FileVideo,
  FolderOpen,
  Link2,
  Radio,
  ScanLine,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberInput } from '@/components/ui/number-input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThinkingOrbs } from '@/components/ThinkingOrbs';
import { loadSource } from '@/lib/actions';
import { formatBytes, formatDuration } from '@/lib/format';
import { useProcessingStore } from '@/stores/processing';
import { useSourceStore } from '@/stores/source';
import type { SourceKind } from '@/types/backend';

const VIDEO_FILTERS = [
  {
    name: 'Видео',
    extensions: [
      'mp4',
      'mov',
      'mkv',
      'webm',
      'avi',
      'm4v',
      'flv',
      'wmv',
      'ts',
      'mts',
      'm2ts',
      'mpg',
      'mpeg',
      '3gp',
      'ogv',
    ],
  },
];

const SOURCES: {
  id: SourceKind;
  label: string;
  icon: typeof FileVideo;
  hint: string;
}[] = [
  { id: 'file', label: 'Файл', icon: FileVideo, hint: 'Видеофайл с диска' },
  { id: 'link', label: 'Ссылка', icon: Link2, hint: 'YouTube или прямой URL' },
  {
    id: 'stream',
    label: 'Поток',
    icon: Radio,
    hint: 'Захват живой трансляции',
  },
];

const KIND_LABELS: Record<SourceKind, string> = {
  file: 'Файл',
  link: 'Ссылка',
  stream: 'Поток',
};

/**
 * Left column — how the video enters the app.
 *
 * Each source type is its own shadcn Tabs panel with its own input UI and its
 * own Rust command behind `resolve_source`.
 */
export function SourcePanel() {
  const sourceType = useSourceStore((s) => s.sourceType);
  const setSourceType = useSourceStore((s) => s.setSourceType);
  const filePath = useSourceStore((s) => s.filePath);
  const setFilePath = useSourceStore((s) => s.setFilePath);
  const url = useSourceStore((s) => s.url);
  const setUrl = useSourceStore((s) => s.setUrl);
  const captureSeconds = useSourceStore((s) => s.captureSeconds);
  const setCaptureSeconds = useSourceStore((s) => s.setCaptureSeconds);
  const maxHeight = useSourceStore((s) => s.maxHeight);
  const setMaxHeight = useSourceStore((s) => s.setMaxHeight);
  const source = useSourceStore((s) => s.source);
  const video = useSourceStore((s) => s.video);

  const status = useProcessingStore((s) => s.status);
  const action = useProcessingStore((s) => s.action);
  const progress = useProcessingStore((s) => s.progress);
  const busy = status === 'processing';

  async function browse() {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: VIDEO_FILTERS,
      title: 'Выберите видеофайл',
    });
    if (typeof picked === 'string') setFilePath(picked);
  }

  return (
    <Card className="flex h-full flex-col gap-0 overflow-hidden px-3 py-3">
      <CardHeader className="px-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ScanLine className="size-4 text-muted-foreground" />
          Источник видео
        </CardTitle>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col px-0 pb-0">
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-4 pr-1">
            <Tabs
              value={sourceType}
              onValueChange={(value) =>
                value && setSourceType(value as SourceKind)
              }>
              <TabsList className="grid w-full grid-cols-3">
                {SOURCES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <TabsTrigger
                      key={item.id}
                      value={item.id}
                      className="gap-1.5 text-xs"
                      title={item.hint}>
                      <Icon className="size-3.5" />
                      {item.label}
                    </TabsTrigger>
                  );
                })}
              </TabsList>

              <TabsContent value="file" className="mt-3">
                <div className="space-y-2">
                  <Label
                    htmlFor="source-file"
                    className="text-xs text-muted-foreground">
                    Видеофайл
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="source-file"
                      readOnly
                      value={filePath ?? ''}
                      placeholder="Файл не выбран"
                      className="text-xs"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void browse()}>
                      <FolderOpen className="size-4" />
                      Обзор
                    </Button>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="link" className="mt-3">
                <div className="space-y-2">
                  <Label
                    htmlFor="source-url"
                    className="text-xs text-muted-foreground">
                    Ссылка на видео
                  </Label>
                  <Input
                    id="source-url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://www.youtube.com/watch?v=…"
                    className="text-xs"
                  />
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Качество скачивания
                    </Label>
                    <Select
                      value={maxHeight === null ? 'best' : String(maxHeight)}
                      onValueChange={(value) =>
                        setMaxHeight(value === 'best' ? null : Number(value))
                      }>
                      <SelectTrigger
                        className="h-8 text-xs"
                        title="В каком качестве видео будет скачано для рендера">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="720">720p — быстро</SelectItem>
                        <SelectItem value="1080">1080p — баланс</SelectItem>
                        <SelectItem value="1440">1440p</SelectItem>
                        <SelectItem value="best">
                          Максимальное (до 4K) — медленно
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="stream" className="mt-3">
                <div className="space-y-2">
                  <Label
                    htmlFor="stream-url"
                    className="text-xs text-muted-foreground">
                    URL потока
                  </Label>
                  <Input
                    id="stream-url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="rtmp://… / https://…/live.m3u8"
                    className="text-xs"
                  />
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs text-muted-foreground">
                        Длительность захвата
                      </Label>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {captureSeconds} с
                      </span>
                    </div>
                    <NumberInput
                      label="Длительность захвата"
                      value={captureSeconds}
                      min={1}
                      max={3600}
                      step={5}
                      onChange={setCaptureSeconds}
                      inputClassName="text-xs"
                    />
                  </div>
                </div>
              </TabsContent>
            </Tabs>

            <Button
              className="w-full"
              disabled={busy}
              onClick={() => void loadSource()}>
              {busy && action !== 'Генерация субтитров' ? (
                <ThinkingOrbs
                  stage={progress?.stage ?? 'preparing'}
                  size={20}
                />
              ) : (
                <Download className="size-4" />
              )}
              {busy
                ? action === 'Генерация субтитров'
                  ? 'Субтитры в фоне…'
                  : 'Обработка…'
                : sourceType === 'link'
                  ? 'Открыть по ссылке'
                  : 'Загрузить источник'}
            </Button>

            {source && video ? (
              <>
                <Separator />
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className="min-w-0 flex-1 truncate text-sm font-medium"
                      title={video.displayName}>
                      {video.displayName}
                    </p>
                    {source.localPath ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 shrink-0"
                            onClick={() =>
                              revealItemInDir(source.localPath).catch(() =>
                                toast.error(
                                  'Не удалось открыть папку с файлом',
                                ),
                              )
                            }>
                            <FolderOpen className="size-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Показать в папке</TooltipContent>
                      </Tooltip>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <Meta
                      label="Длительность"
                      value={formatDuration(video.duration)}
                    />
                    <Meta
                      label="Разрешение"
                      value={`${video.width}×${video.height}`}
                    />
                    <Meta label="FPS" value={video.fps.toFixed(2)} />
                    <Meta
                      label="Размер"
                      value={
                        video.sizeBytes > 0 ? formatBytes(video.sizeBytes) : '—'
                      }
                    />
                    <Meta label="Видео" value={video.videoCodec} />
                    <Meta
                      label="Аудио"
                      value={video.audioCodec ?? 'без аудио'}
                      warn={!video.hasAudio}
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Badge
                      variant="secondary"
                      className="text-[10px] uppercase">
                      {KIND_LABELS[source.kind] ?? source.kind}
                    </Badge>
                    {source.kind === 'link' && !source.localPath ? (
                      <Badge variant="outline" className="text-[10px]">
                        по ссылке · без скачивания
                      </Badge>
                    ) : null}
                    {source.isTemp ? (
                      <Badge variant="outline" className="text-[10px]">
                        кэш
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

function Meta({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span
        className={`min-w-0 truncate ${warn ? 'text-amber-500' : 'text-foreground'}`}
        title={value}>
        {value}
      </span>
    </div>
  );
}
