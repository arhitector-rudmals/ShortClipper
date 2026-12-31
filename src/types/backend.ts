/**
 * TypeScript mirrors of every struct the Rust backend serialises over IPC.
 * Field names match the `#[serde(rename_all = "camelCase")]` contracts in
 * `src-tauri/src/**`.
 */

export type SourceKind = "file" | "link" | "stream";

export interface ToolPaths {
  ffmpeg: string | null;
  ffprobe: string | null;
  ytDlp: string | null;
  whisper: string | null;
}

export interface AppConfig {
  outputDir: string | null;
  toolPaths: ToolPaths;
  subtitleLanguage: string;
  whisperModel: string | null;
  ytDlpBrowser: string | null;
  ytDlpCookies: string | null;
}

export interface ToolInfo {
  key: string;
  label: string;
  available: boolean;
  path: string | null;
  version: string | null;
}

export interface ToolStatus {
  ffmpeg: ToolInfo;
  ffprobe: ToolInfo;
  ytDlp: ToolInfo;
  whisper: ToolInfo;
}

export interface SourceRequest {
  kind: SourceKind;
  path: string | null;
  url: string | null;
  captureSeconds: number | null;
  /** Max download height for links; null = best available quality. */
  maxHeight: number | null;
}

export interface SourceInfo {
  kind: SourceKind;
  displayName: string;
  /** Empty for link sources until the on-demand download runs. */
  localPath: string;
  origin: string;
  isTemp: boolean;
  /** Direct stream URL the preview plays before the file is downloaded. */
  streamUrl: string | null;
}

/** What `resolve_source` returns: source + analysed metadata in one call. */
export interface ResolvedSource {
  source: SourceInfo;
  video: VideoInfo;
}

export interface VideoInfo {
  path: string;
  displayName: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  videoCodec: string;
  audioCodec: string | null;
  sizeBytes: number;
  frameCount: number;
}

export type DurationMode = "exact" | "random";

export interface ClipParams {
  durationMode: DurationMode;
  exactDuration: number;
  minDuration: number;
  maxDuration: number;
  clipCount: number;
  videoDuration: number;
  seed?: number | null;
}

export interface ClipPlan {
  index: number;
  start: number;
  duration: number;
  end: number;
}

export type Anchor = "top" | "center" | "bottom";

/** How a subtitle line enters the frame (mirrors the ASS tags Rust writes). */
export type SubtitleAnimation = "none" | "fade" | "slide-up" | "slide-down" | "pop";

/**
 * How the spoken word lights up. Mirrors the ASS karaoke tags Rust writes:
 * `instant` → `\k`, `sweep` → `\kf`.
 */
export type HighlightAnimation = "instant" | "sweep";

export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  bold: boolean;
  italic: boolean;
  lineSpacing: number;
  /** Wrap width of the subtitle block in canvas pixels (replaces margins). */
  width: number;
  marginV: number;
  outlineWidth: number;
  outlineColor: string;
  /** Entrance animation; `undefined`/`none` = static subtitles. */
  animation: SubtitleAnimation;
  /** Karaoke-style word highlighting driven by the speech timing. */
  highlightEnabled: boolean;
  /** `#RRGGBB` colour of the words already spoken. */
  highlightColor: string;
  highlightAnimation: HighlightAnimation;
}

export interface SubtitlePosition {
  anchor: Anchor;
  offsetX: number;
  offsetY: number;
}

export interface GenerateSubtitlesRequest {
  sourcePath: string;
  /** Link source whose file isn't downloaded — only audio is fetched. */
  url?: string | null;
  videoDuration: number;
  language: string | null;
  modelPath: string | null;
}

export interface SubtitleTrack {
  srtPath: string;
  cueCount: number;
  language: string;
  engine: string;
}

/** One transcript line with its window — drives the live preview overlay. */
export interface SubtitleCue {
  start: number;
  end: number;
  lines: string[];
}

export type BackgroundKind = "solid" | "image" | "blur";

export interface BackgroundConfig {
  kind: BackgroundKind;
  color: string;
  imagePath: string | null;
  blurStrength: number;
}

export interface SubtitleRender {
  srtPath: string;
  style: SubtitleStyle;
  position: SubtitlePosition;
}

export interface RenderRequest {
  sourcePath: string;
  clips: ClipPlan[];
  outputDir: string | null;
  filenamePattern: string;
  subtitles: SubtitleRender | null;
  background: BackgroundConfig;
  canvasWidth: number;
  canvasHeight: number;
  crf: number;
  preset: string;
}

export interface OutputFile {
  path: string;
  name: string;
  duration: number;
  sizeBytes: number;
}

export interface RenderSummary {
  outputDir: string;
  files: OutputFile[];
  elapsedMs: number;
  clipCount: number;
}

export type ProgressStage =
  | "preparing"
  | "analyzing"
  | "downloading"
  | "capturing"
  | "extracting"
  | "transcribing"
  | "rendering"
  | "finalizing"
  | "cancelled"
  | "done";

export interface ProgressPayload {
  stage: ProgressStage;
  percent: number;
  message: string;
  clipIndex: number;
  clipCount: number;
}

export interface HistoryEntry {
  at: number;
  sourceName: string;
  clipCount: number;
  outputDir: string;
  elapsedMs: number;
  totalBytes: number;
  subtitles: boolean;
}

/** Typed shape of the `AppError` the Rust side returns from every command. */
export interface AppError {
  code: string;
  message: string;
  hint?: string;
}
