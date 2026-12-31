# ShortClipper

Offline desktop app that turns long videos into short clips: pick a source,
choose duration/count, style the subtitles and background, hit render.

- **No registration, no login, no profiles** — everything runs locally.
- **All business logic lives in Rust**; React is a thin presentation layer
  talking to it over Tauri v2 IPC commands.
- **Every loading state** (loading, downloading, analyzing, transcribing,
  rendering) is rendered with the `ThinkingOrbs` component — there are no
  spinners or skeletons anywhere else.

## Tech stack

| Layer      | Choice |
|------------|--------|
| Shell      | Tauri v2 (Rust backend, IPC commands, events) |
| Frontend   | React 19 + TypeScript + Vite |
| UI         | shadcn/ui (buttons, tabs, cards, sheets, sliders, switches, tooltips, scroll areas, tables, sonner toasts…) + Tailwind CSS v4 |
| State      | Zustand (one store per concern, persisted where useful) |
| Icons      | lucide-react |
| Loading    | `thinking-orbs` (`ThinkingOrb`) |
| Media      | ffmpeg / ffprobe, yt-dlp, whisper.cpp — discovered on `PATH` |

## Running

```bash
npm install
npm run tauri dev      # development
npm run tauri build    # production bundle
```

### External tools

ShortClipper shells out to these CLIs; each one is optional and detected at
runtime (the **Analytics** tab shows what is available):

| Tool | Used for | Install |
|------|----------|---------|
| `ffmpeg` + `ffprobe` | analysis, rendering, background composition, audio extraction | https://ffmpeg.org/download.html |
| `yt-dlp` (+ `deno`, optional) | `Link` source downloads — height cap (720p–4K), parallel fragments, live progress | `pip install yt-dlp` / https://github.com/yt-dlp/yt-dlp |
| `whisper-cli` (whisper.cpp) | automatic subtitles | https://github.com/ggml-org/whisper.cpp |

A missing tool produces a typed `tool_missing` IPC error with an actionable
hint, surfaced as a shadcn toast — never a silent failure. Custom binary paths
can be stored in `~/.config/com.rudya.shortclipper/config.json`
(`toolPaths.ffmpeg`, `toolPaths.ytDlp`, …).

### Validation

```bash
cd src-tauri && cargo test   # 18 unit tests: segmentation, SRT→ASS subtitles, animations, background filters
npx tsc --noEmit             # typed IPC contract
npm run build                # production frontend bundle
```

## Architecture

```
src/                              React (presentation only)
  components/
    TitleBar.tsx                   custom title bar: logo · Editor / Analytics
                                   menu · minimize / maximize-restore / close
                                   (native decorations are off)
    ResultsDialog.tsx              post-render clip list: preview, reveal, save-as
    ThinkingOrbs.tsx              ThinkingOrbs wrapper + processing overlay
    editor/SourcePanel.tsx        File · Link · Stream tabs (shadcn Tabs)
    editor/PreviewArea.tsx        live video + subtitle + background preview
    editor/SettingsPanel.tsx      right-hand settings: one card, collapsible
                                  sections, number inputs with preset chips
    analytics/AnalyticsView.tsx   tool status + render history
    ui/                           shadcn/ui components
  lib/ipc.ts                      typed `invoke` wrappers + `progress` listener
  lib/actions.ts                  orchestration (calls commands, shows toasts)
  stores/                         zustand: source, clips, subtitles,
                                  background, output, processing, ui

src-tauri/src/
  lib.rs                          command registration
  commands.rs                     IPC adapters (state, config, history)
  error.rs                        typed `AppError { code, message, hint }`
  config.rs                       persisted config + default Desktop folder
  media/
    tools.rs                      ffmpeg/ffprobe/yt-dlp/whisper discovery
    source.rs                     file validation · URL download · stream capture
    analyze.rs                    ffprobe → duration/resolution/fps/codecs
    segment.rs                    exact/random durations, count validation,
                                  overlap avoidance (pure Rust)
    subtitle.rs                   whisper.cpp transcription + SRT → ASS with
                                  full style & position control
    background.rs                 solid / image / blur ffmpeg filter graphs
    render.rs                     per-clip ffmpeg pipeline, progress, cancel
    progress.rs                   `progress` Tauri events
```

## IPC commands

| Command | Signature (Rust → JS) | Purpose |
|---------|----------------------|---------|
| `get_config` | `() → AppConfig` | persisted output folder, tool paths |
| `save_config` | `(config: AppConfig) → AppConfig` | persist settings |
| `get_default_output_dir` | `() → string` | platform Desktop folder |
| `check_tools` | `() → ToolStatus` | availability + versions |
| `resolve_source` | `(request: SourceRequest) → SourceInfo` | validate file / download link / capture stream |
| `analyze_source` | `(path: string) → VideoInfo` | ffprobe analysis |
| `plan_clips` | `(params: ClipParams) → ClipPlan[]` | segmentation + validation |
| `generate_subtitles` | `(request: GenerateSubtitlesRequest) → SubtitleTrack` | audio extraction + whisper → `.srt` |
| `subtitle_sample` | `(srtPath: string) → string?` | first cue for the preview |
| `render_clips` | `(request: RenderRequest) → RenderSummary` | full render pipeline |
| `cancel_render` | `() → void` | abort the running render |
| `get_history` / `clear_history` | `() → HistoryEntry[]` / `() → void` | Analytics data |
| `copy_file` | `(source, destination) → void` | "Save as…" for a rendered clip |

Field names on both sides are camelCase (`#[serde(rename_all = "camelCase")]`
↔ `src/types/backend.ts`).

### Progress events

The backend emits `progress` with
`{ stage, percent, message, clipIndex, clipCount }`, where stage is one of
`preparing · analyzing · downloading · capturing · extracting · transcribing ·
rendering · finalizing · cancelled · done`. The frontend maps each stage to one
of the nine tuned orb animations and shows it in `ProcessingOverlay` — the only
loading UI in the app.

### Errors

Every command returns `Result<T, AppError>` where

```rust
AppError { code: "tool_missing" | "invalid_input" | "insufficient_footage"
         | "process_failed" | "cancelled" | …, message: String, hint: Option<String> }
```

The UI turns that into `toast.error(message, { description: hint })`.

## Feature map

1. **Custom title bar** — native decorations are off (`decorations: false`), so
   `TitleBar.tsx` owns the drag region, the centered Editor / Analytics menu and
   state-aware window controls (minimize, maximize↔restore, close).
2. **Source selection** — shadcn Tabs for File (Tauri dialog), Link (yt-dlp)
   and Stream (ffmpeg capture), each with its own input UI and command.
   A link opens instantly: yt-dlp only *reads* metadata + direct stream URLs
   (`-J`, no download), the preview plays the stream immediately and the clip
   plan works right away — the full file is downloaded on demand when you
   hit «Создать клипы», and subtitles fetch just the audio track.
3. **Right settings panel** — one card with collapsible accordion sections
   (clips, subtitles, style, position, background, output, encoding). Every
   numeric parameter is a number input with preset chips — no sliders — and
   long labels truncate with a hover tooltip. Subtitles toggle on/off and offer
   five entrance animations (none / fade / slide up / slide down / pop) that
   are burned into the clip as matching ASS `\fad`, `\move`, `\fscx\t` tags.
4. **Preview** — full-height live video with the real subtitle overlay and
   background compositing. Click a highlighted segment of the clip plan to play
   exactly that fragment; drag the subtitle block (centring guide lines snap it
   to the middle), resize it with the corner/side handles or the mouse wheel,
   keep it inside the video bounds, or use the 3×3 quick-placement pad.
5. **Results** — after rendering, `ResultsDialog` lists every generated clip
   with an inline player, «reveal in folder» and «save as…» (`copy_file`).
6. **Scrolling** — every scroll container uses the shadcn `scroll-fade`
   utility (vendored into `src/index.css`).
7. **Analytics** — tool availability and local render history.
