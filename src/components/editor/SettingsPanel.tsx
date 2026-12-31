import { useEffect, useState, type ReactNode } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import {
  AlignCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  Braces,
  Check,
  Clapperboard,
  Droplets,
  FolderOpen,
  Image as ImageIcon,
  Monitor,
  Palette,
  Play,
  Square,
  Type,
  KeyRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberInput } from '@/components/ui/number-input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThinkingOrbs } from '@/components/ThinkingOrbs';
import { startRender } from '@/lib/actions';
import { api } from '@/lib/ipc';
import { canvasSize, useBackgroundStore } from '@/stores/background';
import { useClipStore } from '@/stores/clips';
import { useOutputStore } from '@/stores/output';
import { useProcessingStore } from '@/stores/processing';
import { useSourceStore } from '@/stores/source';
import { useSubtitleStore } from '@/stores/subtitles';
import { cn } from '@/lib/utils';
import type {
  Anchor,
  DurationMode,
  HighlightAnimation,
  SubtitleAnimation,
} from '@/types/backend';

const FONTS = [
  'Arial',
  'Helvetica',
  'Segoe UI',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Impact',
  'Georgia',
  'Times New Roman',
  'Courier New',
];

const LANGUAGES: { value: string; label: string }[] = [
  { value: 'auto', label: 'Автоопределение' },
  { value: 'en', label: 'English' },
  { value: 'ru', label: 'Русский' },
  { value: 'uk', label: 'Українська' },
  { value: 'de', label: 'Deutsch' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'pl', label: 'Polski' },
  { value: 'pt', label: 'Português' },
  { value: 'it', label: 'Italiano' },
  { value: 'ja', label: '日本語' },
  { value: 'zh', label: '中文' },
];

const PRESETS = ['ultrafast', 'veryfast', 'faster', 'fast', 'medium', 'slow'];

const ANIMATIONS: { value: SubtitleAnimation; label: string }[] = [
  { value: 'none', label: 'Без анимации' },
  { value: 'fade', label: 'Плавное появление' },
  { value: 'slide-up', label: 'Выезд снизу вверх' },
  { value: 'slide-down', label: 'Выезд сверху вниз' },
  { value: 'pop', label: 'Масштаб с выпрыгиванием' },
];

const HIGHLIGHT_ANIMATIONS: { value: HighlightAnimation; label: string }[] = [
  { value: 'sweep', label: 'Плавное заполнение' },
  { value: 'instant', label: 'Мгновенное переключение' },
];

const DEFAULT_OPEN = ['clips', 'subtitles'];

/**
 * Right-hand settings: ONE card holding every section as a collapsible
 * accordion item. Numeric parameters are plain inputs with preset chips —
 * never sliders, so exact values stay typeable.
 */
export function SettingsPanel() {
  const [open, setOpen] = useState<string[]>(DEFAULT_OPEN);

  return (
    <div className="flex h-full flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-3 pr-1">
          <div className="rounded-lg border border-border/70 bg-card">
            <Accordion
              type="multiple"
              value={open}
              onValueChange={setOpen}
              className="w-full">
              <ClipSection />
              <SubtitleSection />
              <StyleSection />
              <PositionSection />
              <BackgroundSection />
              <OutputSection />
              <YoutubeAuthSection />
              <QualitySection />
            </Accordion>
          </div>
        </div>
      </ScrollArea>

      <RenderFooter />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function Section({
  id,
  icon,
  title,
  description,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <AccordionItem
      value={id}
      className="border-b border-border/70 px-3 last:border-b-0">
      <AccordionTrigger className="gap-2 py-3 text-sm hover:no-underline">
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-muted-foreground">{icon}</span>
          <span className="truncate font-medium">{title}</span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-3 pt-1 pb-4">
        {description ? (
          <p className="text-[11px] text-muted-foreground">{description}</p>
        ) : null}
        {children}
      </AccordionContent>
    </AccordionItem>
  );
}

/**
 * Labelled number input — the replacement for every slider in the panel.
 *
 * Layout: the label sits on top as a heading, the ready-made variants (preset
 * chips) live directly under it, and the field for typing an exact value sits
 * beside them. Chips wrap inside their own column, so a long list never
 * pushes the input out of the card.
 */
function NumberRow({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  presets,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  presets?: number[];
  onChange: (value: number) => void;
}) {
  const hasPresets = Boolean(presets && presets.length > 0);

  return (
    <div className="space-y-1.5">
      <Label
        className="block truncate text-xs text-muted-foreground"
        title={label}>
        {label}
      </Label>

      <div className="flex items-center gap-2">
        {hasPresets ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {presets!.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange(Math.min(Math.max(preset, min), max))}
                className={cn(
                  'rounded border px-1.5 py-0.5 text-[10px] tabular-nums transition-colors',
                  Math.abs(preset - value) < 1e-6
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}>
                {preset}
                {suffix}
              </button>
            ))}
          </div>
        ) : null}

        <div
          className={cn(
            'flex shrink-0 items-center gap-1',
            !hasPresets && 'ml-auto',
          )}>
          <NumberInput
            label={label}
            value={value}
            min={min}
            max={max}
            step={step}
            onChange={onChange}
            className="h-7 w-[92px]"
            inputClassName="text-xs"
          />
          {suffix ? (
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {suffix}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SwitchRow({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <Label
          htmlFor={id}
          className="block truncate text-xs text-muted-foreground"
          title={description ? `${label} — ${description}` : label}>
          {label}
        </Label>
        {description ? (
          <p
            className="truncate text-[10px] text-muted-foreground/70"
            title={description}>
            {description}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-1 items-center gap-1.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <input
            type="color"
            aria-label={label}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="h-8 w-9 cursor-pointer rounded border border-input bg-background p-1"
          />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <span
        className="min-w-0 truncate text-[11px] uppercase text-muted-foreground"
        title={`${label}: ${value}`}>
        {value}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Clips
// ---------------------------------------------------------------------------

function ClipSection() {
  const clips = useClipStore();

  return (
    <Section
      id="clips"
      icon={<Clapperboard className="size-4" />}
      title="Клипы">
      <ToggleGroup
        type="single"
        variant="outline"
        value={clips.durationMode}
        onValueChange={(value) =>
          value && clips.setDurationMode(value as DurationMode)
        }
        className="grid w-full grid-cols-2">
        <ToggleGroupItem value="exact" className="text-xs">
          Точная длительность
        </ToggleGroupItem>
        <ToggleGroupItem value="random" className="text-xs">
          Случайный диапазон
        </ToggleGroupItem>
      </ToggleGroup>

      {clips.durationMode === 'exact' ? (
        <NumberRow
          label="Длительность клипа"
          value={clips.exactDuration}
          min={1}
          max={600}
          suffix=" с"
          presets={[10, 15, 30, 60]}
          onChange={clips.setExactDuration}
        />
      ) : (
        <div className="space-y-3">
          <NumberRow
            label="Минимум"
            value={clips.minDuration}
            min={1}
            max={120}
            suffix=" с"
            presets={[5, 10, 15]}
            onChange={clips.setMinDuration}
          />
          <NumberRow
            label="Максимум"
            value={clips.maxDuration}
            min={2}
            max={180}
            suffix=" с"
            presets={[20, 30, 45]}
            onChange={clips.setMaxDuration}
          />
          <p className="text-[11px] text-muted-foreground">
            Каждый клип получает уникальную длину в этом диапазоне — без
            пересечений.
          </p>
        </div>
      )}

      <Separator />

      <NumberRow
        label="Количество клипов"
        value={clips.clipCount}
        min={1}
        max={200}
        suffix=""
        presets={[1, 3, 5, 10, 20]}
        onChange={clips.setClipCount}
      />
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Subtitles
// ---------------------------------------------------------------------------

function SubtitleSection() {
  const subtitles = useSubtitleStore();
  const disabled = !subtitles.enabled;

  return (
    <Section
      id="subtitles"
      icon={<Type className="size-4" />}
      title="Субтитры"
      description="Распознавание речи и появление строк на экране.">
      <SwitchRow
        id="subs-enabled"
        label="Субтитры в видео"
        description="Выключает и генерацию, и встраивание в клипы"
        checked={subtitles.enabled}
        onChange={subtitles.setEnabled}
      />

      <SwitchRow
        id="subs-auto"
        label="Автоматическая генерация"
        description="Создавать расшифровку при рендере"
        checked={subtitles.autoGenerate}
        disabled={disabled}
        onChange={subtitles.setAutoGenerate}
      />

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">
          Язык распознавания
        </Label>
        <Select
          value={subtitles.language}
          onValueChange={subtitles.setLanguage}
          disabled={disabled}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LANGUAGES.map((lang) => (
              <SelectItem key={lang.value} value={lang.value}>
                {lang.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Separator />

      <div className="space-y-3">
        <Label className="text-xs font-medium text-foreground">
          Анимация субтитров
        </Label>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            Появление строки
          </Label>
          <Select
            value={subtitles.style.animation}
            onValueChange={(value) =>
              subtitles.setStyle({ animation: value as SubtitleAnimation })
            }
            disabled={disabled}>
            <SelectTrigger
              className="h-8 text-xs"
              title="Как строка субтитра появляется на экране">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ANIMATIONS.map((animation) => (
                <SelectItem key={animation.value} value={animation.value}>
                  {animation.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[10px] text-muted-foreground">
            Предпросмотр повторяет анимацию вживую.
          </p>
        </div>

        <SwitchRow
          id="subs-highlight"
          label="Выделение слов"
          description="Слова подсвечиваются по ходу речи в видео"
          checked={subtitles.style.highlightEnabled}
          disabled={disabled}
          onChange={(highlightEnabled) =>
            subtitles.setStyle({ highlightEnabled })
          }
        />

        {subtitles.style.highlightEnabled ? (
          <>
            <ColorField
              label="Цвет выделения"
              value={subtitles.style.highlightColor}
              onChange={(highlightColor) =>
                subtitles.setStyle({ highlightColor })
              }
            />

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Анимация выделенного слова
              </Label>
              <Select
                value={subtitles.style.highlightAnimation}
                onValueChange={(value) =>
                  subtitles.setStyle({
                    highlightAnimation: value as HighlightAnimation,
                  })
                }
                disabled={disabled}>
                <SelectTrigger
                  className="h-8 text-xs"
                  title="Как загорается слово, которое произносится">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HIGHLIGHT_ANIMATIONS.map((animation) => (
                    <SelectItem key={animation.value} value={animation.value}>
                      {animation.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">
                Тайминг берётся из расшифровки — слова делят длительность
                реплики поровну.
              </p>
            </div>
          </>
        ) : null}
      </div>

      {subtitles.track ? (
        <p
          className="truncate text-[11px] text-muted-foreground"
          title={`${subtitles.track.cueCount} реплик · ${subtitles.track.engine} · ${subtitles.track.language}`}>
          {subtitles.track.cueCount} реплик · {subtitles.track.engine} ·{' '}
          {subtitles.track.language}
        </p>
      ) : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Subtitle style / position
// ---------------------------------------------------------------------------

function StyleSection() {
  const subtitles = useSubtitleStore();
  const style = subtitles.style;
  const disabled = !subtitles.enabled;
  const background = useBackgroundStore();
  const video = useSourceStore((s) => s.video);
  const canvasWidth = canvasSize(background.aspect, video).width || 1920;
  /** Smallest editable block width — a comfortable floor, so the default
   *  900 px always applies even on a 1920 px canvas. */
  const minWidth = Math.min(canvasWidth, 200);
  const width = Math.min(Math.max(style.width, minWidth), canvasWidth);

  if (disabled) return null;

  return (
    <Section
      id="style"
      icon={<Palette className="size-4" />}
      title="Оформление субтитров"
      description="Шрифт, цвета, обводка и подложка.">
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Шрифт</Label>
        <Select
          value={style.fontFamily}
          onValueChange={(fontFamily) => subtitles.setStyle({ fontFamily })}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FONTS.map((font) => (
              <SelectItem key={font} value={font}>
                {font}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <NumberRow
        label="Размер шрифта"
        value={style.fontSize}
        min={12}
        max={160}
        suffix="пкс"
        presets={[32, 48, 64, 80]}
        onChange={(fontSize) => subtitles.setStyle({ fontSize })}
      />

      <div className="flex items-center gap-2">
        <ToggleGroup
          type="multiple"
          variant="outline"
          value={[
            ...(style.bold ? ['bold'] : []),
            ...(style.italic ? ['italic'] : []),
          ]}
          onValueChange={(value) =>
            subtitles.setStyle({
              bold: value.includes('bold'),
              italic: value.includes('italic'),
            })
          }>
          <ToggleGroupItem value="bold" className="text-xs font-bold">
            B
          </ToggleGroupItem>
          <ToggleGroupItem value="italic" className="text-xs italic">
            I
          </ToggleGroupItem>
        </ToggleGroup>

        <ColorField
          label="Текст"
          value={style.color}
          onChange={(color) => subtitles.setStyle({ color })}
        />
        <ColorField
          label="Обводка"
          value={style.outlineColor}
          onChange={(outlineColor) => subtitles.setStyle({ outlineColor })}
        />
      </div>

      <NumberRow
        label="Толщина обводки"
        value={style.outlineWidth}
        min={0}
        max={12}
        step={0.5}
        suffix="пкс"
        presets={[0, 2, 3, 5]}
        onChange={(outlineWidth) => subtitles.setStyle({ outlineWidth })}
      />
      <NumberRow
        label="Межстрочный интервал"
        value={style.lineSpacing}
        min={-10}
        max={40}
        suffix="пкс"
        presets={[-4, 0, 4, 8]}
        onChange={(lineSpacing) => subtitles.setStyle({ lineSpacing })}
      />

      <Separator />

      <SwitchRow
        id="subs-bg"
        label="Подложка под текстом"
        description="Полупрозрачный бокс за строкой"
        checked={style.backgroundEnabled}
        onChange={(backgroundEnabled) =>
          subtitles.setStyle({ backgroundEnabled })
        }
      />

      {style.backgroundEnabled ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <ColorField
              label="Цвет подложки"
              value={style.backgroundColor}
              onChange={(backgroundColor) =>
                subtitles.setStyle({ backgroundColor })
              }
            />
          </div>
          <NumberRow
            label="Прозрачность подложки"
            value={Math.round(style.backgroundOpacity * 100)}
            min={0}
            max={100}
            suffix="%"
            presets={[25, 50, 75, 100]}
            onChange={(value) =>
              subtitles.setStyle({ backgroundOpacity: value / 100 })
            }
          />
        </div>
      ) : null}

      <Separator />

      <NumberRow
        label="Ширина субтитров"
        value={width}
        min={minWidth}
        max={canvasWidth}
        step={10}
        suffix="пкс"
        presets={[480, 720, 900].filter((preset) => preset <= canvasWidth)}
        onChange={(value) =>
          subtitles.setStyle({
            width: Math.min(Math.max(value, minWidth), canvasWidth),
          })
        }
      />
      <NumberRow
        label="Отступ по вертикали"
        value={style.marginV}
        min={0}
        max={400}
        suffix="пкс"
        presets={[40, 80, 120]}
        onChange={(marginV) => subtitles.setStyle({ marginV })}
      />
    </Section>
  );
}

function PositionSection() {
  const subtitles = useSubtitleStore();

  if (!subtitles.enabled) return null;

  return (
    <Section
      id="position"
      icon={<AlignCenter className="size-4" />}
      title="Позиция субтитров"
      description="Точные смещения — или перетащите блок прямо в предпросмотре.">
      <ToggleGroup
        type="single"
        variant="outline"
        value={subtitles.position.anchor}
        onValueChange={(value) =>
          value && subtitles.setPosition({ anchor: value as Anchor })
        }
        className="grid w-full grid-cols-3">
        <ToggleGroupItem
          value="top"
          aria-label="Сверху"
          className="gap-1 text-xs">
          <ArrowUpToLine className="size-3.5" />
          Сверху
        </ToggleGroupItem>
        <ToggleGroupItem
          value="center"
          aria-label="Центр"
          className="gap-1 text-xs">
          <AlignCenter className="size-3.5" />
          Центр
        </ToggleGroupItem>
        <ToggleGroupItem
          value="bottom"
          aria-label="Снизу"
          className="gap-1 text-xs">
          <ArrowDownToLine className="size-3.5" />
          Снизу
        </ToggleGroupItem>
      </ToggleGroup>

      <NumberRow
        label="Смещение по горизонтали"
        value={subtitles.position.offsetX}
        min={-500}
        max={500}
        suffix="пкс"
        presets={[-100, 0, 100]}
        onChange={(offsetX) => subtitles.setPosition({ offsetX })}
      />
      <NumberRow
        label="Смещение по вертикали"
        value={subtitles.position.offsetY}
        min={-500}
        max={500}
        suffix="пкс"
        presets={[-100, 0, 100]}
        onChange={(offsetY) => subtitles.setPosition({ offsetY })}
      />
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Background
// ---------------------------------------------------------------------------

function BackgroundSection() {
  const background = useBackgroundStore();
  const video = useSourceStore((s) => s.video);
  const canvas = canvasSize(background.aspect, video);

  async function pickImage() {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [
        {
          name: 'Изображение',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'],
        },
      ],
      title: 'Выберите фоновое изображение',
    });
    if (typeof picked === 'string') background.setImagePath(picked);
  }

  return (
    <Section
      id="background"
      icon={<ImageIcon className="size-4" />}
      title="Фон"
      description={`Холст ${canvas.width || '—'}×${canvas.height || '—'}`}>
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">
          Соотношение сторон
        </Label>
        <Select
          value={background.aspect}
          onValueChange={(value) =>
            background.setAspect(value as typeof background.aspect)
          }>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="original">Оригинал</SelectItem>
            <SelectItem value="16:9">16:9 — горизонтальный</SelectItem>
            <SelectItem value="9:16">9:16 — Shorts / Reels</SelectItem>
            <SelectItem value="1:1">1:1 — квадрат</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <ToggleGroup
        type="single"
        variant="outline"
        value={background.kind}
        onValueChange={(value) =>
          value && background.setKind(value as typeof background.kind)
        }
        className="grid w-full grid-cols-3">
        <ToggleGroupItem value="solid" className="gap-1 text-xs">
          <Square className="size-3.5" />
          Сплошной
        </ToggleGroupItem>
        <ToggleGroupItem value="image" className="gap-1 text-xs">
          <ImageIcon className="size-3.5" />
          Изображение
        </ToggleGroupItem>
        <ToggleGroupItem value="blur" className="gap-1 text-xs">
          <Droplets className="size-3.5" />
          Размытие
        </ToggleGroupItem>
      </ToggleGroup>

      {background.kind === 'solid' ? (
        <ColorField
          label="Цвет фона"
          value={background.color}
          onChange={background.setColor}
        />
      ) : null}

      {background.kind === 'image' ? (
        <div className="flex gap-2">
          <Input
            readOnly
            value={background.imagePath ?? ''}
            placeholder="Изображение не выбрано"
            title={background.imagePath ?? 'Изображение не выбрано'}
            className="h-8 min-w-0 flex-1 truncate text-xs"
          />
          <Button variant="outline" size="sm" onClick={() => void pickImage()}>
            <FolderOpen className="size-4" />
          </Button>
        </div>
      ) : null}

      {background.kind === 'blur' ? (
        <NumberRow
          label="Сила размытия"
          value={background.blurStrength}
          min={1}
          max={100}
          suffix="%"
          presets={[20, 40, 60, 80]}
          onChange={background.setBlurStrength}
        />
      ) : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

function OutputSection() {
  const output = useOutputStore();
  const clips = useClipStore();

  async function pickFolder() {
    const picked = await open({
      directory: true,
      multiple: false,
      title: 'Выберите папку для сохранения',
    });
    if (typeof picked === 'string') output.setFolder(picked);
  }

  async function resetToDesktop() {
    output.setFolder(await api.getDefaultOutputDir());
  }

  return (
    <Section
      id="output"
      icon={<Monitor className="size-4" />}
      title="Вывод"
      description="По умолчанию — папка «Рабочий стол».">
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Папка</Label>
        <div className="flex gap-2">
          <Input
            readOnly
            value={output.folder ?? ''}
            placeholder="Определение…"
            title={output.folder ?? 'Определение…'}
            className="h-8 min-w-0 flex-1 truncate text-xs"
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void pickFolder()}>
                <FolderOpen className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Выбрать папку</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void resetToDesktop()}>
                <Monitor className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Сбросить на рабочий стол</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={!output.folder}
                onClick={() =>
                  output.folder &&
                  revealItemInDir(output.folder).catch(() =>
                    toast.error('Не удалось открыть папку'),
                  )
                }>
                <Check className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Показать папку</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor="filename-pattern"
          className="text-xs text-muted-foreground">
          Наименование файла
        </Label>
        <Input
          id="filename-pattern"
          value={clips.filenamePattern}
          onChange={(event) => clips.setFilenamePattern(event.target.value)}
          className="h-8 text-xs"
        />
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// YouTube authentication
// ---------------------------------------------------------------------------

function YoutubeAuthSection() {
  const [browser, setBrowser] = useState('');
  const [cookies, setCookies] = useState('');

  useEffect(() => {
    void api.getConfig().then((config) => {
      setBrowser(config.ytDlpBrowser ?? '');
      setCookies(config.ytDlpCookies ?? '');
    });
  }, []);

  async function save(browserValue = browser, cookiesValue = cookies) {
    const config = await api.getConfig();
    await api.saveConfig({
      ...config,
      ytDlpBrowser: browserValue || null,
      ytDlpCookies: cookiesValue || null,
    });
    toast.success('Настройки YouTube сохранены');
  }

  return (
    <Section
      id="youtube-auth"
      icon={<KeyRound className="size-4" />}
      title="Доступ к YouTube"
      description="Используйте сессию браузера, если YouTube просит подтвердить, что вы не бот.">
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Браузер</Label>
        <Select
          value={browser || 'none'}
          onValueChange={(value) => {
            const next = value === 'none' ? '' : value;
            setBrowser(next);
            void save(next, '');
            setCookies('');
          }}>
          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Не использовать" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Не использовать</SelectItem>
            <SelectItem value="chrome">Chrome</SelectItem>
            <SelectItem value="edge">Edge</SelectItem>
            <SelectItem value="firefox">Firefox</SelectItem>
            <SelectItem value="brave">Brave</SelectItem>
            <SelectItem value="opera">Opera</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-[11px] text-muted-foreground">Закройте браузер перед загрузкой — профиль может быть заблокирован.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="yt-cookies" className="text-xs text-muted-foreground">Или путь к cookies.txt</Label>
        <div className="flex gap-2">
          <Input
            id="yt-cookies"
            value={cookies}
            onChange={(event) => setCookies(event.target.value)}
            placeholder="C:\\Users\\…\\youtube-cookies.txt"
            className="h-8 min-w-0 flex-1 text-xs"
          />
          <Button size="sm" variant="outline" onClick={() => void save(browser, cookies)}>Сохранить</Button>
        </div>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Quality
// ---------------------------------------------------------------------------

function QualitySection() {
  const clips = useClipStore();

  return (
    <Section
      id="quality"
      icon={<Braces className="size-4" />}
      title="Кодирование"
      description="libx264 · yuv420p · AAC 192k.">
      <NumberRow
        label="Качество (CRF)"
        value={clips.crf}
        min={14}
        max={34}
        presets={[18, 21, 23, 28]}
        onChange={clips.setCrf}
      />
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span
          className="min-w-0 truncate"
          title="Меньше значение = лучше качество">
          Меньше значение = лучше качество
        </span>
        <span className="shrink-0">
          {clips.crf <= 18
            ? 'высокое'
            : clips.crf <= 24
              ? 'сбалансированное'
              : 'малый размер'}
        </span>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">
          Предустановка скорости
        </Label>
        <Select value={clips.preset} onValueChange={clips.setPreset}>
          <SelectTrigger
            className="h-8 text-xs"
            title="Быстрее = меньше размер при том же CRF">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRESETS.map((preset) => (
              <SelectItem key={preset} value={preset}>
                {preset}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Render action
// ---------------------------------------------------------------------------

function RenderFooter() {
  const source = useSourceStore((s) => s.source);
  const hasSource = Boolean(source);
  const plan = useClipStore((s) => s.plan);
  const planError = useClipStore((s) => s.planError);
  const processing = useProcessingStore();
  const busy = processing.status === 'processing';
  const subsBusy = busy && processing.action === 'Генерация субтитров';

  const ready = hasSource && Boolean(plan?.length) && !planError;
  /** Singular when exactly one clip is planned, plural otherwise. */
  const clipLabel = plan?.length === 1 ? 'Создать клип' : 'Создать клипы';

  return (
    <div className="mt-3 shrink-0 border-t border-border/70 pt-3">
      <Button
        className="w-full"
        size="lg"
        disabled={!ready || busy}
        title={
          subsBusy
            ? 'Субтитры расшифровываются в фоне — рендер начнётся после них'
            : busy
              ? 'Выполняется — прогресс в оверлее'
              : ready
                ? `${plan?.length} клип(ов) готово к рендерингу`
                : (planError ?? 'Загрузите источник, чтобы начать рендеринг')
        }
        onClick={() => void startRender()}>
        {busy && processing.action === 'Рендеринг клипов' ? (
          <ThinkingOrbs
            stage={processing.progress?.stage ?? 'rendering'}
            size={20}
          />
        ) : (
          <Play className="size-4" />
        )}
        {subsBusy ? 'Ждём субтитры…' : clipLabel}
      </Button>
    </div>
  );
}
