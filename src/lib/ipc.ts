import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppConfig,
  ClipParams,
  ClipPlan,
  GenerateSubtitlesRequest,
  HistoryEntry,
  ProgressPayload,
  RenderRequest,
  RenderSummary,
  ResolvedSource,
  SourceInfo,
  SourceRequest,
  SubtitleCue,
  SubtitleTrack,
  ToolStatus,
  VideoInfo,
} from "@/types/backend";

/**
 * Every call the presentation layer is allowed to make. All business logic
 * lives in Rust; these are thin, typed wrappers around `invoke`.
 */
export const api = {
  getConfig: () => invoke<AppConfig>("get_config"),

  saveConfig: (config: AppConfig) => invoke<AppConfig>("save_config", { config }),

  getDefaultOutputDir: () => invoke<string>("get_default_output_dir"),

  checkTools: () => invoke<ToolStatus>("check_tools"),

  resolveSource: (request: SourceRequest) =>
    invoke<ResolvedSource>("resolve_source", { request }),

  /** On-demand full download of a link source (runs before rendering). */
  downloadSource: (url: string, maxHeight: number | null) =>
    invoke<SourceInfo>("download_source", { url, maxHeight }),

  analyzeSource: (path: string) => invoke<VideoInfo>("analyze_source", { path }),

  planClips: (params: ClipParams) => invoke<ClipPlan[]>("plan_clips", { params }),

  generateSubtitles: (request: GenerateSubtitlesRequest) =>
    invoke<SubtitleTrack>("generate_subtitles", { request }),

  subtitleSample: (srtPath: string) =>
    invoke<string | null>("subtitle_sample", { srtPath }),

  /** Every cue of the transcript — the preview follows the playhead with it. */
  subtitleCues: (srtPath: string) =>
    invoke<SubtitleCue[]>("subtitle_cues", { srtPath }),

  renderClips: (request: RenderRequest) =>
    invoke<RenderSummary>("render_clips", { request }),

  cancelRender: () => invoke<void>("cancel_render"),

  getHistory: () => invoke<HistoryEntry[]>("get_history"),

  clearHistory: () => invoke<void>("clear_history"),

  copyFile: (source: string, destination: string) =>
    invoke<void>("copy_file", { source, destination }),
};

/** Subscribes to the backend `progress` event (rendered via ThinkingOrbs). */
export function onProgress(handler: (payload: ProgressPayload) => void): UnlistenFn {
  let disposed = false;
  let unlisten: UnlistenFn | null = null;

  listen<ProgressPayload>("progress", (event) => {
    if (!disposed) handler(event.payload);
  }).then((fn) => {
    if (disposed) fn();
    else unlisten = fn;
  });

  return () => {
    disposed = true;
    unlisten?.();
  };
}

/** Normalises anything thrown across IPC into a typed `AppError`. */
export function toAppError(error: unknown): {
  code: string;
  message: string;
  hint?: string;
} {
  if (error && typeof error === "object" && "code" in error && "message" in error) {
    return error as { code: string; message: string; hint?: string };
  }
  if (error instanceof Error) {
    return { code: "unknown", message: error.message };
  }
  return { code: "unknown", message: String(error) };
}
