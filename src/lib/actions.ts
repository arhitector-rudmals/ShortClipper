import { toast } from "sonner";
import { api, toAppError } from "@/lib/ipc";
import { canvasSize, useBackgroundStore } from "@/stores/background";
import { useClipStore } from "@/stores/clips";
import { useOutputStore } from "@/stores/output";
import { useProcessingStore } from "@/stores/processing";
import { useSourceStore } from "@/stores/source";
import { useSubtitleStore } from "@/stores/subtitles";
import { useUiStore } from "@/stores/ui";
import type { ClipPlan, RenderRequest } from "@/types/backend";

function notify(error: { code: string; message: string; hint?: string }) {
  toast.error(error.message, {
    description: error.hint,
    duration: 8000,
  });
}

/** Central error path: typed IPC error → processing store + toast. */
function fail(error: unknown, fallback: string) {
  const typed = toAppError(error);
  const normalised =
    typed.code === "unknown" && !typed.message
      ? { ...typed, message: fallback }
      : typed;
  const store = useProcessingStore.getState();
  store.fail(normalised);
  notify(normalised);
  window.setTimeout(() => {
    const current = useProcessingStore.getState();
    if (current.status === "error" && current.error === normalised) {
      current.reset();
    }
  }, 9000);
}

/** Resolves + analyzes the chosen source (file / link / stream). */
export async function loadSource(): Promise<boolean> {
  const sourceState = useSourceStore.getState();
  const processing = useProcessingStore.getState();

  if (sourceState.sourceType === "file" && !sourceState.filePath) {
    notify({ code: "invalid_input", message: "Сначала выберите видеофайл." });
    return false;
  }
  if (sourceState.sourceType !== "file" && !sourceState.url.trim()) {
    notify({ code: "invalid_input", message: "Сначала введите URL." });
    return false;
  }

  processing.start(
    sourceState.sourceType === "file"
      ? "Загрузка источника"
      : sourceState.sourceType === "link"
        ? "Открытие ссылки"
        : "Захват потока",
  );

  try {
    const { source, video } = await api.resolveSource({
      kind: sourceState.sourceType,
      path: sourceState.filePath,
      url: sourceState.url.trim() || null,
      captureSeconds:
        sourceState.sourceType === "stream" ? sourceState.captureSeconds : null,
      maxHeight:
        sourceState.sourceType === "link" ? sourceState.maxHeight : null,
    });
    useSourceStore.getState().setSource(source);
    useSourceStore.getState().setVideo(video);

    await refreshPlan();

    // Everything is usable the moment metadata lands: a link streams into
    // the preview directly (no download), and transcription of a long video
    // must not hold the editor hostage either.
    useProcessingStore.getState().succeed();
    const isLink = source.kind === "link";
    toast.success(
      isLink
        ? `Открыто: ${video.displayName}`
        : `Загружено: ${video.displayName}`,
      {
        description: isLink
          ? `${video.width}×${video.height} · ${video.duration.toFixed(1)} с · без скачивания`
          : `${video.width}×${video.height} · ${video.duration.toFixed(1)} с`,
      },
    );

    const subtitles = useSubtitleStore.getState();
    if (subtitles.enabled && subtitles.autoGenerate) {
      if (video.hasAudio) {
        // Runs on its own: the processing overlay switches to «Генерация
        // субтитров» and a toast announces the result.
        void generateSubtitles(true);
      } else {
        toast.info("У этого видео нет аудиодорожки — субтитры пропущены.");
      }
    }

    return true;
  } catch (error) {
    fail(error, "Не удалось загрузить источник");
    return false;
  }
}

/**
 * Asks Rust to plan the clip windows. Planning errors (too many clips for the
 * video length, durations out of range…) are shown inline in the settings
 * panel rather than as a toast, because they update on every slider change.
 */
export async function refreshPlan(): Promise<ClipPlan[] | null> {
  const video = useSourceStore.getState().video;
  const clips = useClipStore.getState();
  if (!video) return null;

  try {
    const plan = await api.planClips({
      durationMode: clips.durationMode,
      exactDuration: clips.exactDuration,
      minDuration: clips.minDuration,
      maxDuration: clips.maxDuration,
      clipCount: clips.clipCount,
      videoDuration: video.duration,
      seed: null,
    });
    useClipStore.getState().setPlan(plan);
    return plan;
  } catch (error) {
    const typed = toAppError(error);
    useClipStore.getState().setPlan(null);
    useClipStore.getState().setPlanError(typed.message);
    return null;
  }
}

/** Speech-to-text through the Rust backend (whisper.cpp). */
export async function generateSubtitles(showToast = true): Promise<boolean> {
  const video = useSourceStore.getState().video;
  const subtitles = useSubtitleStore.getState();
  if (!video) {
    notify({ code: "invalid_source", message: "Сначала загрузите видео." });
    return false;
  }

  const processing = useProcessingStore.getState();
  if (processing.status !== "processing")
    processing.start("Генерация субтитров");

  const source = useSourceStore.getState().source;
  try {
    const track = await api.generateSubtitles({
      // A link source may have no local file yet — the backend then fetches
      // only the audio track (`url`) instead of the whole video.
      sourcePath: video.path || source?.localPath || "",
      url: source?.kind === "link" ? source.origin : null,
      videoDuration: video.duration,
      language: subtitles.language === "auto" ? null : subtitles.language,
      modelPath: null,
    });
    useSubtitleStore.getState().setTrack(track);
    const sample = await api.subtitleSample(track.srtPath).catch(() => null);
    useSubtitleStore.getState().setSampleText(sample ?? null);
    // Full transcript — the preview highlights the cue under the playhead.
    const cues = await api.subtitleCues(track.srtPath).catch(() => null);
    useSubtitleStore.getState().setCues(cues?.length ? cues : null);
    useProcessingStore.getState().succeed();
    if (showToast) {
      toast.success(`Субтитры готовы — ${track.cueCount} реплик`, {
        description: `${track.engine} · ${track.language}`,
      });
    }
    return true;
  } catch (error) {
    fail(error, "Не удалось сгенерировать субтитры");
    return false;
  }
}

function buildRenderRequest(): RenderRequest | null {
  const source = useSourceStore.getState().source;
  const plan = useClipStore.getState().plan;
  const clips = useClipStore.getState();
  const subtitles = useSubtitleStore.getState();
  const background = useBackgroundStore.getState();
  const video = useSourceStore.getState().video;
  const output = useOutputStore.getState();

  if (!source || !plan || plan.length === 0) return null;

  const canvas = canvasSize(background.aspect, video);

  return {
    sourcePath: source.localPath,
    clips: plan,
    outputDir: output.folder,
    filenamePattern: clips.filenamePattern,
    subtitles:
      subtitles.enabled && subtitles.track
        ? {
            srtPath: subtitles.track.srtPath,
            style: subtitles.style,
            position: subtitles.position,
          }
        : null,
    background: background.toConfig(),
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    crf: clips.crf,
    preset: clips.preset,
  };
}

/**
 * A link source has no file on disk until rendering needs one — fetch it
 * now, with progress, so the actual render runs against local bytes.
 */
async function ensureLocalSource(): Promise<boolean> {
  const state = useSourceStore.getState();
  const source = state.source;
  if (!source) {
    notify({ code: "invalid_source", message: "Сначала загрузите видео." });
    return false;
  }
  if (source.kind !== "link" || source.localPath) return true;
  if (!source.origin) {
    notify({
      code: "invalid_source",
      message: "Неизвестно, что скачивать — откройте ссылку заново.",
    });
    return false;
  }

  useProcessingStore.getState().start("Скачивание видео");
  try {
    const downloaded = await api.downloadSource(source.origin, state.maxHeight);
    useSourceStore.getState().setSource(downloaded);
    const video = useSourceStore.getState().video;
    if (video) {
      useSourceStore.getState().setVideo({ ...video, path: downloaded.localPath });
    }
    toast.info(`Видео скачано: ${downloaded.displayName}`);
    return true;
  } catch (error) {
    fail(error, "Не удалось скачать видео по ссылке");
    return false;
  }
}

/** Renders every planned clip; progress arrives via the `progress` event. */
export async function startRender(): Promise<void> {
  const source = useSourceStore.getState().source;
  if (!source) {
    notify({ code: "invalid_source", message: "Сначала загрузите видео." });
    return;
  }

  // Keep the plan as-is: it may contain manual segment edits from the
  // timeline, which a fresh planClips() call would wipe out. Only plan from
  // scratch when there is nothing yet.
  const existing = useClipStore.getState().plan;
  const plan = existing && existing.length > 0 ? existing : await refreshPlan();
  if (!plan || plan.length === 0) {
    const reason = useClipStore.getState().planError;
    notify({
      code: "invalid_input",
      message: reason ?? "Исправьте настройки клипов перед рендерингом.",
    });
    return;
  }

  // Links stream into the preview; the full file is downloaded here, right
  // before ffmpeg needs it.
  if (!(await ensureLocalSource())) return;

  const request = buildRenderRequest();
  if (!request) return;

  useProcessingStore.getState().start("Рендеринг клипов");

  try {
    const summary = await api.renderClips(request);
    useProcessingStore.getState().succeed(summary);
    toast.success(`Отрендерено клипов: ${summary.files.length}`, {
      description: `${summary.outputDir} · ${(summary.elapsedMs / 1000).toFixed(1)} с`,
    });
  } catch (error) {
    const typed = toAppError(error);
    if (typed.code === "cancelled") {
      useProcessingStore.getState().reset();
      toast.info("Рендеринг отменён.");
      return;
    }
    fail(error, "Рендеринг не удался");
  }
}

/** Grabs persisted backend config + tool status on startup. */
export async function bootstrap(): Promise<void> {
  try {
    const [config, tools] = await Promise.all([
      api.getConfig(),
      api.checkTools(),
    ]);
    const output = useOutputStore.getState();
    if (!output.folder) {
      output.setFolder(config.outputDir ?? (await api.getDefaultOutputDir()));
    }
    useUiStore.getState().setTools(tools);
  } catch (error) {
    const typed = toAppError(error);
    notify(typed);
  }
}
