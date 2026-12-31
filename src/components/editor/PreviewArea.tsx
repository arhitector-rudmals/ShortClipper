import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { Film, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { canvasSize, useBackgroundStore } from '@/stores/background';
import { useClipStore } from '@/stores/clips';
import { useSourceStore } from '@/stores/source';
import { useSubtitleStore } from '@/stores/subtitles';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/lib/format';
import type {
  ClipPlan,
  HighlightAnimation,
  SubtitleAnimation,
  SubtitleCue,
  SubtitlePosition,
  SubtitleStyle,
} from '@/types/backend';

const SAMPLE_TEXT = 'Съешь ещё этих мягких французских булок, да выпей чаю';
const MIN_FONT_SIZE = 12;
const MAX_FONT_SIZE = 160;
/** The block may shrink to the canvas minus 2×400 px of margin on each side. */
const MIN_SUBTITLE_WIDTH = 80;
/** Preview pixels within which the centring guides appear and snap. */
const GUIDE_SNAP_PX = 6;
/** Corner-drag sensitivity — a 1:1 drag would be far too fast at canvas scale. */
const SIZE_SENSITIVITY = 0.25;
/** How long the value chip stays on screen after the last interaction. */
const HINT_TIMEOUT_MS = 1400;

/**
 * Live preview: the source video composited over the chosen background with
 * the subtitle overlay applied at the exact offsets Rust will burn in.
 */
export function PreviewArea() {
  const source = useSourceStore((s) => s.source);
  const video = useSourceStore((s) => s.video);
  const background = useBackgroundStore();
  const subtitles = useSubtitleStore();
  const cues = useSubtitleStore((s) => s.cues);
  const plan = useClipStore((s) => s.plan);

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [playingClip, setPlayingClip] = useState<number | null>(null);
  /** Current playback position — drives the plan-timeline playhead. */
  const [playhead, setPlayhead] = useState(0);
  /** Native controls are gone: these two drive the inline player buttons. */
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  const canvas = canvasSize(background.aspect, video);
  const canvasWidth = canvas.width || video?.width || 1920;
  const canvasHeight = canvas.height || video?.height || 1080;
  const ratio = canvasWidth / canvasHeight;

  // Fit the preview box inside the available space while keeping the exact
  // output aspect ratio, so the overlay matches the rendered clip 1:1.
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const width = Math.min(rect.width, rect.height * ratio);
      setBox({ width, height: width / ratio });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ratio]);

  useEffect(() => {
    setPlayingClip(null);
    setPlayhead(0);
    setPlaying(false);
  }, [video]);

  const scale = box.width > 0 ? box.width / canvasWidth : 0;

  // Local file wins (full quality, seekable); before the on-demand download
  // a link source streams straight from its direct URL.
  const mediaSrc = source
    ? source.localPath
      ? convertFileSrc(source.localPath)
      : source.streamUrl
    : null;
  const backgroundSrc =
    background.kind === 'image' && background.imagePath
      ? convertFileSrc(background.imagePath)
      : null;

  /** Plays exactly one planned segment, then stops on its end frame. */
  function previewClip(clip: ClipPlan) {
    const element = videoRef.current;
    if (!element) return;
    if (playingClip === clip.index) {
      element.pause();
      setPlayingClip(null);
      return;
    }
    element.currentTime = clip.start;
    setPlayingClip(clip.index);
    void element.play().catch(() => setPlayingClip(null));
  }

  function handleTimeUpdate() {
    const element = videoRef.current;
    if (!element) return;
    setPlayhead(element.currentTime);
    if (playingClip == null || !plan) return;
    const clip = plan.find((item) => item.index === playingClip);
    if (!clip) {
      setPlayingClip(null);
      return;
    }
    if (element.currentTime >= clip.end - 0.03) {
      element.pause();
      element.currentTime = clip.end;
      setPlayingClip(null);
    } else if (element.currentTime < clip.start - 0.5) {
      // The viewer seeked away manually — stop pretending we are in a segment.
      setPlayingClip(null);
    }
  }

  /** Applies a manual segment resize from the timeline, keeping order. */
  function resizeClip(index: number, start: number, end: number) {
    if (!plan || !video) return;
    const duration = video.duration;
    const position = plan.findIndex((clip) => clip.index === index);
    if (position < 0) return;
    const clip = plan[position];
    const prevEnd = position > 0 ? plan[position - 1].end : 0;
    const nextStart =
      position < plan.length - 1 ? plan[position + 1].start : duration;

    // Keep at least 1 s, stay inside the video and never cross a neighbour.
    const minEnd = Math.min(Math.max(clip.start, prevEnd) + 1, duration);
    const maxStart = Math.max(Math.min(clip.end, nextStart) - 1, 0);
    const nextStartClamped = clamp(start, prevEnd, maxStart);
    const nextEndClamped = clamp(end, minEnd, nextStart);
    if (nextEndClamped - nextStartClamped < 1) return;
    if (
      Math.abs(nextStartClamped - clip.start) < 0.05 &&
      Math.abs(nextEndClamped - clip.end) < 0.05
    ) {
      return;
    }

    useClipStore.getState().setPlan(
      plan.map((item) =>
        item.index === index
          ? {
              ...item,
              start: nextStartClamped,
              end: nextEndClamped,
              duration: nextEndClamped - nextStartClamped,
            }
          : item,
      ),
    );
  }

  /** Seeks the source video — used by the plan-timeline scrubber. */
  function seekTo(seconds: number) {
    const element = videoRef.current;
    if (!element || !video) return;
    const target = clamp(seconds, 0, video.duration || 0);
    element.currentTime = target;
    setPlayhead(target);
    if (playingClip != null) setPlayingClip(null);
  }

  /** Plays / pauses the source — the plan row owns the transport now. */
  function togglePlay() {
    const element = videoRef.current;
    if (!element) return;
    if (element.paused) {
      // Loop back when the video already finished.
      if (video && element.currentTime >= video.duration - 0.05) {
        element.currentTime = 0;
      }
      void element.play().catch(() => setPlaying(false));
    } else {
      element.pause();
    }
  }

  /** The cue shown in the overlay: the one under the playhead, or its neighbour. */
  const cue = pickCue(cues, playhead);
  const karaoke = cue
    ? karaokeState(cue, playhead, subtitles.style.highlightEnabled)
    : null;

  return (
    <Card className="flex h-full flex-col gap-3 overflow-hidden px-3 py-3">
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 px-0 pb-1">
        <div
          ref={stageRef}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          <div
            className="relative w-full overflow-hidden rounded-lg border border-border/70 bg-black"
            style={
              box.width > 0
                ? { width: box.width, height: box.height }
                : { aspectRatio: `${canvasWidth}/${canvasHeight}` }
            }>
            {!mediaSrc ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Film className="size-8 opacity-60" />
                <p className="text-xs">Видео не загружено</p>
              </div>
            ) : (
              <>
                {/* Background layer */}
                {background.kind === 'solid' ? (
                  <div
                    className="absolute inset-0"
                    style={{ backgroundColor: background.color }}
                  />
                ) : null}
                {background.kind === 'image' && backgroundSrc ? (
                  <img
                    src={backgroundSrc}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : null}
                {background.kind === 'blur' ? (
                  <video
                    src={mediaSrc}
                    muted
                    playsInline
                    aria-hidden
                    className="absolute inset-0 h-full w-full scale-110 object-cover"
                    style={{
                      filter: `blur(${(background.blurStrength / 100) * 24}px) brightness(0.75)`,
                    }}
                  />
                ) : null}

                {/* Foreground video */}
                <video
                  key={mediaSrc}
                  ref={videoRef}
                  src={mediaSrc}
                  muted={muted}
                  playsInline
                  onTimeUpdate={handleTimeUpdate}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onClick={togglePlay}
                  onError={() => {
                    // Direct stream URLs expire — refreshing the source fixes it.
                    if (source && !source.localPath && source.streamUrl) {
                      toast.info('Не удалось открыть видео по ссылке', {
                        description:
                          'Ссылка могла устареть — нажмите «Открыть по ссылке» ещё раз.',
                      });
                    }
                  }}
                  className="absolute inset-0 h-full w-full object-contain"
                />

                {/* Subtitle overlay — mirrors the ASS output 1:1 */}
                {subtitles.enabled && source ? (
                  <SubtitleOverlay
                    scale={scale}
                    canvasWidth={canvasWidth}
                    text={cue ? cue.lines.join('\n') : subtitles.sampleText}
                    karaoke={karaoke}
                    style={subtitles.style}
                    position={subtitles.position}
                    animation={subtitles.style.animation}
                    onMove={(offsetX, offsetY) =>
                      subtitles.setPosition({ offsetX, offsetY })
                    }
                    onResize={(delta) =>
                      subtitles.setStyle({
                        fontSize: clamp(
                          subtitles.style.fontSize + delta,
                          MIN_FONT_SIZE,
                          MAX_FONT_SIZE,
                        ),
                      })
                    }
                    onWidth={(width) => subtitles.setStyle({ width })}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>

        {/* Clip plan timeline */}
        <div className="shrink-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-2">
              <span>План клипов</span>
              {playingClip != null ? (
                <span className="flex items-center gap-1 font-medium text-primary">
                  <Play className="size-3 fill-current" />
                  клип #{playingClip + 1}
                </span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span
                className="tabular-nums"
                title="Позиция / длительность видео">
                {formatDuration(playhead)} /{' '}
                {formatDuration(video?.duration ?? 0)}
              </span>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                    onClick={() => setMuted((value) => !value)}
                    className="flex size-6 items-center justify-center rounded border border-border/70 bg-background transition-colors hover:bg-muted">
                    {muted ? (
                      <VolumeX className="size-3.5" />
                    ) : (
                      <Volume2 className="size-3.5" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {muted ? 'Включить звук' : 'Выключить звук'}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={playing ? 'Пауза' : 'Воспроизвести'}
                    disabled={!mediaSrc}
                    onClick={togglePlay}
                    className="flex size-6 items-center justify-center rounded border border-border/70 bg-background transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40">
                    {playing ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {playing ? 'Пауза' : 'Воспроизвести'}
                </TooltipContent>
              </Tooltip>
            </span>
          </div>
          <ClipPlanTimeline
            plan={plan}
            duration={video?.duration ?? 0}
            playhead={playhead}
            playingClip={playingClip}
            onSeek={seekTo}
            onPreview={previewClip}
            onResize={resizeClip}
          />
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Clip plan timeline
// ---------------------------------------------------------------------------

/**
 * Scrubbable plan track: drag the empty area to move the playhead, hover a
 * segment to resize it from either edge, click a segment to preview it.
 */
function ClipPlanTimeline({
  plan,
  duration,
  playhead,
  playingClip,
  onSeek,
  onPreview,
  onResize,
}: {
  plan: ClipPlan[] | null;
  duration: number;
  playhead: number;
  playingClip: number | null;
  onSeek: (seconds: number) => void;
  onPreview: (clip: ClipPlan) => void;
  onResize: (index: number, start: number, end: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef<number | null>(null);
  const resizeRef = useRef<{
    id: number;
    index: number;
    edge: 'start' | 'end';
    startX: number;
    trackWidth: number;
    start: number;
    end: number;
  } | null>(null);
  /** A resize drag must not double as a segment click. */
  const suppressClick = useRef(false);

  const ready = Boolean(plan && duration > 0);

  function seekFromPointer(clientX: number) {
    const track = trackRef.current;
    if (!track || duration <= 0) return;
    const rect = track.getBoundingClientRect();
    const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
    onSeek(fraction * duration);
  }

  function handleTrackPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !ready) return;
    // Segment clicks are handled by the segment itself.
    if ((event.target as HTMLElement).closest('[data-clip]')) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubRef.current = event.pointerId;
    seekFromPointer(event.clientX);
  }

  function handleTrackPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (scrubRef.current !== event.pointerId) return;
    seekFromPointer(event.clientX);
  }

  function handleTrackPointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (scrubRef.current !== event.pointerId) return;
    scrubRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function startResize(
    event: React.PointerEvent<HTMLSpanElement>,
    clip: ClipPlan,
    edge: 'start' | 'end',
  ) {
    if (!ready || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const track = trackRef.current;
    if (!track) return;
    resizeRef.current = {
      id: event.pointerId,
      index: clip.index,
      edge,
      startX: event.clientX,
      trackWidth: track.getBoundingClientRect().width || 1,
      start: clip.start,
      end: clip.end,
    };
    suppressClick.current = true;
  }

  function handleResizeMove(event: React.PointerEvent<HTMLSpanElement>) {
    const drag = resizeRef.current;
    if (!drag || drag.id !== event.pointerId || duration <= 0) return;
    const delta = ((event.clientX - drag.startX) / drag.trackWidth) * duration;
    if (drag.edge === 'start') {
      onResize(drag.index, drag.start + delta, drag.end);
    } else {
      onResize(drag.index, drag.start, drag.end + delta);
    }
  }

  function handleResizeEnd(event: React.PointerEvent<HTMLSpanElement>) {
    const drag = resizeRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    // Swallow the click that follows the drag.
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  }

  const playheadPercent =
    duration > 0 ? clamp((playhead / duration) * 100, 0, 100) : 0;

  return (
    <div
      ref={trackRef}
      className="relative h-8 cursor-ew-resize rounded-md border border-border/70 bg-muted/40 select-none"
      onPointerDown={handleTrackPointerDown}
      onPointerMove={handleTrackPointerMove}
      onPointerUp={handleTrackPointerEnd}
      onPointerCancel={handleTrackPointerEnd}>
      {ready ? (
        <>
          <div className="absolute inset-0 overflow-hidden rounded-md">
            {plan!.map((clip) => (
              <Tooltip key={clip.index}>
                <TooltipTrigger asChild>
                  <div
                    data-clip
                    role="button"
                    tabIndex={0}
                    aria-label={`Просмотреть клип ${clip.index + 1}`}
                    onClick={() => {
                      if (suppressClick.current) return;
                      onPreview(clip);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onPreview(clip);
                      }
                    }}
                    className={cn(
                      'group absolute top-0 h-full cursor-pointer border-r border-background/70 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      playingClip === clip.index
                        ? 'bg-primary shadow-[inset_0_0_0_1px_rgba(255,255,255,0.35)]'
                        : 'bg-primary/55 hover:bg-primary/85',
                    )}
                    style={{
                      left: `${(clip.start / duration) * 100}%`,
                      width: `${Math.max(
                        (clip.duration / duration) * 100,
                        0.6,
                      )}%`,
                    }}>
                    {/* Edge handles — visible while the segment is hovered */}
                    <span
                      title="Потяните, чтобы изменить начало отрезка"
                      className="absolute inset-y-0 -left-0.5 z-10 hidden w-1.5 cursor-ew-resize rounded-l-sm bg-white/85 shadow-[0_0_0_1px_rgba(0,0,0,0.35)] group-hover:block hover:bg-white"
                      onPointerDown={(event) =>
                        startResize(event, clip, 'start')
                      }
                      onPointerMove={handleResizeMove}
                      onPointerUp={handleResizeEnd}
                      onPointerCancel={handleResizeEnd}
                    />
                    <span
                      title="Потяните, чтобы изменить конец отрезка"
                      className="absolute inset-y-0 -right-0.5 z-10 hidden w-1.5 cursor-ew-resize rounded-r-sm bg-white/85 shadow-[0_0_0_1px_rgba(0,0,0,0.35)] group-hover:block hover:bg-white"
                      onPointerDown={(event) => startResize(event, clip, 'end')}
                      onPointerMove={handleResizeMove}
                      onPointerUp={handleResizeEnd}
                      onPointerCancel={handleResizeEnd}
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-[11px]">
                  #{clip.index + 1} · {formatDuration(clip.start)} →{' '}
                  {formatDuration(clip.end)} · {clip.duration.toFixed(1)} с
                  <br />
                  Потяните края отрезка, чтобы изменить длительность
                </TooltipContent>
              </Tooltip>
            ))}
          </div>

          {/* Playhead */}
          <div
            className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-primary shadow-[0_0_4px_rgba(0,0,0,0.6)]"
            style={{ left: `${playheadPercent}%` }}>
            <span className="absolute -top-0.5 left-1/2 size-2 -translate-x-1/2 rounded-full bg-primary ring-1 ring-white/70" />
          </div>
        </>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground">
          Настройте параметры клипов, чтобы составить план
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Position field
// ---------------------------------------------------------------------------

/** mm:ss field that seeks the source video on Enter / blur. */
function SeekField({
  value,
  max,
  onSeek,
}: {
  value: number;
  max: number;
  onSeek: (seconds: number) => void;
}) {
  const [text, setText] = useState(formatDuration(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(formatDuration(value));
  }, [value, editing]);

  function commit() {
    const parsed = parseTimecode(text);
    if (parsed == null) {
      setText(formatDuration(value));
      return;
    }
    const clamped = clamp(parsed, 0, max);
    setText(formatDuration(clamped));
    onSeek(clamped);
  }

  return (
    <input
      value={text}
      aria-label="Позиция воспроизведения (мм:сс)"
      title="Точная позиция — мм:сс, Enter или выход из поля перемотает видео"
      onChange={(event) => setText(event.target.value)}
      onFocus={() => setEditing(true)}
      onBlur={() => {
        setEditing(false);
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setText(formatDuration(value));
          event.currentTarget.blur();
        }
      }}
      className="h-6 w-16 rounded border border-input bg-transparent px-1 text-center text-[11px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  );
}

/** Accepts "90", "1:30" and "1:02:30"; null when unparseable. */
function parseTimecode(raw: string): number | null {
  const value = raw.trim().replace(',', '.');
  if (!value) return null;
  const parts = value.split(':');
  if (parts.some((part) => part.trim() === '' || Number.isNaN(Number(part)))) {
    return null;
  }
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

// ---------------------------------------------------------------------------
// Subtitle overlay
// ---------------------------------------------------------------------------

function SubtitleOverlay({
  scale,
  canvasWidth,
  text,
  karaoke,
  style,
  position,
  animation,
  onMove,
  onResize,
  onWidth,
  onMeasure,
}: {
  scale: number;
  canvasWidth: number;
  text: string | null;
  /** Word-level highlight state for the cue under the playhead. */
  karaoke: Karaoke | null;
  style: SubtitleStyle;
  position: SubtitlePosition;
  animation: SubtitleAnimation;
  /** Absolute offsets (canvas pixels) the drag aims for. */
  onMove: (offsetX: number, offsetY: number) => void;
  /** Font-size step in canvas pixels; positive enlarges. */
  onResize: (delta: number) => void;
  /** Absolute block width (canvas pixels) — the wrap width. */
  onWidth: (width: number) => void;
  /** Block size in canvas pixels, reported after every layout. */
  onMeasure?: (width: number, height: number) => void;
}) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    accX: number;
    accY: number;
  } | null>(null);
  const resizeRef = useRef<{
    id: number;
    kind: 'size' | 'width';
    edge: 'left' | 'right';
    startX: number;
    startFont: number;
    startWidth: number;
  } | null>(null);
  /** Offsets that would centre the block, plus the last measured geometry. */
  const geomRef = useRef({ centerX: 0, centerY: 0 });
  const measureRef = useRef({ width: 0, height: 0 });
  const hintTimer = useRef<number | null>(null);
  const [interact, setInteract] = useState<null | 'move' | 'size' | 'width'>(
    null,
  );
  const [guides, setGuides] = useState({ v: false, h: false });
  const [hint, setHint] = useState<string | null>(null);

  const flashHint = useCallback((value: string) => {
    setHint(value);
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), HINT_TIMEOUT_MS);
  }, []);

  // Keep the newest callbacks/values without re-subscribing the wheel listener.
  const onResizeRef = useRef(onResize);
  const fontSizeRef = useRef(style.fontSize);
  useEffect(() => {
    onResizeRef.current = onResize;
    fontSizeRef.current = style.fontSize;
  });

  // Non-passive so the wheel resizes the text instead of scrolling the page.
  useEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const step = event.deltaY > 0 ? -2 : 2;
      onResizeRef.current(step);
      const next = Math.round(
        clamp(fontSizeRef.current + step, MIN_FONT_SIZE, MAX_FONT_SIZE),
      );
      flashHint(`${next} пкс`);
    };
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [flashHint]);

  useEffect(
    () => () => {
      if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
    },
    [],
  );

  /**
   * Runs after every render: measures the block against the stage to drive
   * the centring guides, keeps the block inside the video and reports its
   * size for the quick-placement buttons.
   */
  useLayoutEffect(() => {
    const node = nodeRef.current;
    // The text block lives inside the wrap-width band, which lives inside the
    // video stage — climb two levels to reach the frame.
    const stage = node?.parentElement?.parentElement;
    if (!node || !stage || scale <= 0) return;

    const rect = node.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const dx =
      rect.left + rect.width / 2 - (stageRect.left + stageRect.width / 2);
    const dy =
      rect.top + rect.height / 2 - (stageRect.top + stageRect.height / 2);

    // Offsets that would centre the block — independent of the current value.
    geomRef.current.centerX = position.offsetX - dx / scale;
    geomRef.current.centerY = position.offsetY - dy / scale;

    // Guides only while dragging, and only when actually aligned.
    const showV = interact === 'move' && Math.abs(dx) <= GUIDE_SNAP_PX;
    const showH = interact === 'move' && Math.abs(dy) <= GUIDE_SNAP_PX;
    setGuides((prev) =>
      prev.v === showV && prev.h === showH ? prev : { v: showV, h: showH },
    );

    // Never let the block leave the video: push it back inside, or centre it
    // when it is simply too big to fit.
    const overflowL = stageRect.left - rect.left;
    const overflowT = stageRect.top - rect.top;
    const overflowR = rect.right - stageRect.right;
    const overflowB = rect.bottom - stageRect.bottom;
    if (Math.max(overflowL, overflowT, overflowR, overflowB) > 0.5) {
      const fitsW = rect.width <= stageRect.width;
      const fitsH = rect.height <= stageRect.height;
      const corrX = fitsW
        ? overflowL > 0.5
          ? overflowL
          : overflowR > 0.5
            ? -overflowR
            : 0
        : stageRect.left + stageRect.width / 2 - (rect.left + rect.width / 2);
      const corrY = fitsH
        ? overflowT > 0.5
          ? overflowT
          : overflowB > 0.5
            ? -overflowB
            : 0
        : stageRect.top + stageRect.height / 2 - (rect.top + rect.height / 2);
      const nextX = position.offsetX + corrX / scale;
      const nextY = position.offsetY + corrY / scale;
      if (
        Math.abs(nextX - position.offsetX) >= 0.5 ||
        Math.abs(nextY - position.offsetY) >= 0.5
      ) {
        onMove(round2(nextX), round2(nextY));
      }
    }

    // Report the block size for the quick-place buttons.
    const width = rect.width / scale;
    const height = rect.height / scale;
    if (
      Math.abs(measureRef.current.width - width) >= 0.5 ||
      Math.abs(measureRef.current.height - height) >= 0.5
    ) {
      measureRef.current = { width, height };
      onMeasure?.(width, height);
    }
  });

  // --- pointer interaction ------------------------------------------------

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || scale <= 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: position.offsetX,
      originY: position.offsetY,
      accX: 0,
      accY: 0,
    };
    setInteract('move');
    flashHint(
      `X ${Math.round(position.offsetX)} · Y ${Math.round(position.offsetY)}`,
    );
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    drag.accX = (event.clientX - drag.startX) / scale;
    drag.accY = (event.clientY - drag.startY) / scale;

    let targetX = drag.originX + drag.accX;
    let targetY = drag.originY + drag.accY;

    // Snap to the centring guides when close enough.
    const threshold = GUIDE_SNAP_PX / scale;
    if (Math.abs(targetX - geomRef.current.centerX) <= threshold) {
      targetX = geomRef.current.centerX;
    }
    if (Math.abs(targetY - geomRef.current.centerY) <= threshold) {
      targetY = geomRef.current.centerY;
    }

    const offsetX = Math.round(targetX);
    const offsetY = Math.round(targetY);
    onMove(offsetX, offsetY);
    flashHint(`X ${offsetX} · Y ${offsetY}`);
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    setInteract(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    flashHint(
      `X ${Math.round(position.offsetX)} · Y ${Math.round(position.offsetY)}`,
    );
  };

  const startResize =
    (kind: 'size' | 'width', edge: 'left' | 'right') =>
    (event: React.PointerEvent<HTMLSpanElement>) => {
      if (scale <= 0) return;
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      resizeRef.current = {
        id: event.pointerId,
        kind,
        edge,
        startX: event.clientX,
        startFont: style.fontSize,
        startWidth: style.width,
      };
      setInteract(kind);
      flashHint(
        kind === 'size'
          ? `${Math.round(style.fontSize)} пкс`
          : `ширина ${Math.round(style.width)} пкс`,
      );
    };

  const handleResizeMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.id !== event.pointerId) return;
    const delta = (event.clientX - resize.startX) / scale;
    if (resize.kind === 'size') {
      const next = Math.round(
        clamp(
          resize.startFont + delta * SIZE_SENSITIVITY,
          MIN_FONT_SIZE,
          MAX_FONT_SIZE,
        ),
      );
      onResize(next - resize.startFont);
      flashHint(`${next} пкс`);
    } else {
      const raw =
        resize.edge === 'right'
          ? resize.startWidth + delta
          : resize.startWidth - delta;
      const next = clamp(
        Math.round(raw),
        MIN_SUBTITLE_WIDTH,
        Math.round(canvasWidth),
      );
      onWidth(next);
      flashHint(`ширина ${next} пкс`);
    }
  };

  const handleResizeEnd = (event: React.PointerEvent<HTMLSpanElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.id !== event.pointerId) return;
    resizeRef.current = null;
    setInteract(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  // --- geometry -----------------------------------------------------------

  const fontSize = Math.max(style.fontSize * scale, 8);
  const offsetX = position.offsetX * scale;
  const offsetY = position.offsetY * scale;
  const marginV = style.marginV * scale;

  const boxWidth = canvasWidth * scale;
  /**
   * The wrap region is exactly the configured block width — the same width
   * the Rust ASS writer gives the rendered lines. The text block is laid out
   * inside it, so the text really wraps at the configured width instead of
   * being squeezed into half the frame.
   */
  const wrapWidth = clamp(style.width * scale, 40, boxWidth);
  /** Left/right inset of the wrap band — drives the width guides. */
  const marginH = Math.max((boxWidth - wrapWidth) / 2, 0);
  // Same horizontal clamp the Rust ASS writer applies: centre + offset,
  // bounded by the block width so the text stays in the safe area.
  const shiftX = clamp(offsetX, -wrapWidth / 2, wrapWidth / 2);

  /** Invisible wrap band — carries the width handles and the text block. */
  const band: CSSProperties = {
    position: 'absolute',
    left: `${boxWidth / 2}px`,
    width: `${wrapWidth}px`,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    boxSizing: 'border-box',
    whiteSpace: 'pre-wrap',
    textAlign: 'center',
    transform: 'translateX(-50%)',
    pointerEvents: 'none',
    touchAction: 'none',
  };

  if (position.anchor === 'top') {
    band.top = marginV + offsetY;
  } else if (position.anchor === 'center') {
    band.top = '50%';
    band.transform = `translate(-50%, calc(-50% + ${offsetY}px))`;
  } else {
    band.bottom = marginV - offsetY;
  }

  /** The visible block: hugs the text, never wider than the wrap band. */
  const block: CSSProperties = {
    position: 'relative',
    maxWidth: '100%',
    transform: `translateX(${shiftX}px)`,
    fontFamily: style.fontFamily,
    fontSize,
    lineHeight: 1.3,
    color: style.color,
    fontWeight: style.bold ? 700 : 400,
    fontStyle: style.italic ? 'italic' : 'normal',
    textAlign: 'center',
    padding: '0.1em 0.35em',
    borderRadius: '0.15em',
    background: style.backgroundEnabled
      ? withAlpha(style.backgroundColor, style.backgroundOpacity)
      : 'transparent',
    WebkitTextStroke:
      style.outlineWidth > 0
        ? `${style.outlineWidth * scale}px ${style.outlineColor}`
        : undefined,
    paintOrder: 'stroke fill',
    whiteSpace: 'pre-wrap',
    pointerEvents: 'auto',
    touchAction: 'none',
  };

  /** Per-word style for the karaoke highlight (spoken / sweeping / plain). */
  const wordStyle = (word: KaraokeWord): CSSProperties | undefined => {
    if (word.progress >= 1) return { color: style.highlightColor };
    if (word.progress > 0) {
      if (style.highlightAnimation === 'instant') {
        return { color: style.highlightColor };
      }
      const pct = Math.round(word.progress * 100);
      return {
        color: 'transparent',
        backgroundImage: `linear-gradient(90deg, ${style.highlightColor} ${pct}%, ${style.color} ${pct}%)`,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
      };
    }
    return undefined;
  };

  const animClass =
    animation && animation !== 'none' ? `sub-anim-${animation}` : undefined;

  return (
    <>
      <div style={band}>
        <div
          ref={nodeRef}
          style={block}
          className={cn(
            'cursor-grab select-none transition-shadow',
            interact === 'move'
              ? 'cursor-grabbing'
              : 'hover:shadow-[0_0_0_2px_rgba(255,255,255,0.3)]',
            interact === 'move' && 'shadow-[0_0_0_2px_rgba(255,255,255,0.55)]',
          )}
          title="Перетащите, чтобы переместить; колесо мыши — размер"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}>
          {hint ? (
            <span className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white">
              {hint}
            </span>
          ) : null}

          <span key={animation} className={cn('inline-block', animClass)}>
            {karaoke
              ? karaoke.lines.map((line, lineIndex) => (
                  <span key={lineIndex} className="block">
                    {line.map((word, wordIndex) => (
                      <span key={wordIndex} style={wordStyle(word)}>
                        {word.text}
                        {wordIndex < line.length - 1 ? ' ' : ''}
                      </span>
                    ))}
                  </span>
                ))
              : (text ?? SAMPLE_TEXT)}
          </span>

          {/* Resize: font size (height + width of the text) */}
          <span
            title="Тяните, чтобы менять размер шрифта"
            className="absolute -right-1 -bottom-1 z-20 size-3 cursor-nwse-resize rounded-[3px] border border-black/50 bg-white/90 shadow-sm"
            onPointerDown={startResize('size', 'right')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
        </div>

        {/* Resize: wrap width — sits on the edges of the configured width */}
        <span
          title="Тяните, чтобы менять ширину строки"
          className="pointer-events-auto absolute inset-y-1 left-0 z-20 w-1.5 cursor-ew-resize rounded-l-[3px] border border-black/40 bg-white/70"
          onPointerDown={startResize('width', 'left')}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
        />
        <span
          title="Тяните, чтобы менять ширину строки"
          className="pointer-events-auto absolute inset-y-1 right-0 z-20 w-1.5 cursor-ew-resize rounded-r-[3px] border border-black/40 bg-white/70"
          onPointerDown={startResize('width', 'right')}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
        />
      </div>

      {/* Centring guides */}
      {guides.v ? (
        <div className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-px -translate-x-1/2 bg-sky-400/90 shadow-[0_0_4px_rgba(56,189,248,0.9)]" />
      ) : null}
      {guides.h ? (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-30 h-px -translate-y-1/2 bg-sky-400/90 shadow-[0_0_4px_rgba(56,189,248,0.9)]" />
      ) : null}

      {/* Wrap-width guides while the side handle is dragged */}
      {interact === 'width' ? (
        <>
          <div
            className="pointer-events-none absolute inset-y-0 z-30 border-l border-dashed border-amber-400/90"
            style={{ left: marginH }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 z-30 border-r border-dashed border-amber-400/90"
            style={{ right: marginH }}
          />
        </>
      ) : null}
    </>
  );
}

interface KaraokeWord {
  text: string;
  /** 0 = not started, 0..1 = being spoken (sweep fill), 1 = fully spoken. */
  progress: number;
}

interface Karaoke {
  lines: KaraokeWord[][];
  active: boolean;
}

/** Cue whose window contains the playhead, if any. */
function pickCue(
  cues: SubtitleCue[] | null,
  playhead: number,
): SubtitleCue | null {
  if (!cues || cues.length === 0) return null;
  for (const cue of cues) {
    if (playhead >= cue.start && playhead <= cue.end) return cue;
  }
  return null;
}

/** Splits the cue into words and computes how far the current word is spoken. */
function karaokeState(
  cue: SubtitleCue,
  playhead: number,
  enabled: boolean,
): Karaoke | null {
  if (!enabled) return null;
  const lines = cue.lines.map((line) =>
    line.split(/\s+/).filter((word) => word.length > 0),
  );
  const total = lines.reduce((sum, line) => sum + line.length, 0);
  if (total === 0) return null;

  const span = Math.max(cue.end - cue.start, 0.001);
  const per = span / total;
  const elapsed = clamp(playhead - cue.start, 0, span);
  const activeIndex = Math.min(Math.floor(elapsed / per), total - 1);

  let index = 0;
  const karaokeLines = lines.map((line) =>
    line.map((word) => {
      const current = index++;
      const progress =
        current < activeIndex
          ? 1
          : current > activeIndex
            ? 0
            : clamp((elapsed - current * per) / per, 0, 1);
      return { text: word, progress };
    }),
  );

  return { lines: karaokeLines, active: true };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const value = Number.parseInt(
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean,
    16,
  );
  if (Number.isNaN(value)) return 'transparent';
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${Math.min(Math.max(alpha, 0), 1)})`;
}
