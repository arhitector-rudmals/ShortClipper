//! Tauri IPC surface.
//!
//! Every command here is a thin adapter: it pulls arguments out of the
//! frontend, delegates to the `media` modules where the real logic lives and
//! serialises the result (or a typed `AppError`) back over IPC.

use crate::config::{default_output_dir, AppConfig, ConfigStore};
use crate::error::{AppError, AppResult};
use crate::media::analyze::{self, VideoInfo};
use crate::media::progress;
use crate::media::render::{self, RenderControl, RenderRequest, RenderSummary};
use crate::media::segment::{self, ClipParams, ClipPlan};
use crate::media::source::{self, SourceInfo, SourceRequest};
use crate::media::subtitle::{self, GenerateSubtitlesRequest, SubtitleTrack};
use crate::media::tools::{self, ToolStatus};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

pub struct AppState {
    pub config: ConfigStore,
    pub control: Arc<RenderControl>,
    pub history: HistoryStore,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            config: ConfigStore::new(&crate::config::config_dir()),
            control: Arc::new(RenderControl::default()),
            history: HistoryStore::new(&crate::config::config_dir().join("history.json")),
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

// ---------------------------------------------------------------------------
// Render history (surfaced in the Analytics tab)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    /// Unix epoch milliseconds.
    pub at: u64,
    pub source_name: String,
    pub clip_count: u32,
    pub output_dir: String,
    pub elapsed_ms: u64,
    pub total_bytes: u64,
    pub subtitles: bool,
}

pub struct HistoryStore {
    path: PathBuf,
    entries: Mutex<Vec<HistoryEntry>>,
}

impl HistoryStore {
    pub fn new(path: &PathBuf) -> Self {
        let entries = std::fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<HistoryEntry>>(&raw).ok())
            .unwrap_or_default();
        Self {
            path: path.clone(),
            entries: Mutex::new(entries),
        }
    }

    pub fn list(&self) -> Vec<HistoryEntry> {
        self.entries.lock().expect("history lock").clone()
    }

    pub fn clear(&self) -> AppResult<()> {
        let mut guard = self.entries.lock().expect("history lock");
        guard.clear();
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&self.path, "[]")?;
        Ok(())
    }

    pub fn record(&self, entry: HistoryEntry) {
        let mut guard = self.entries.lock().expect("history lock");
        guard.insert(0, entry);
        guard.truncate(50);
        let snapshot = guard.clone();
        drop(guard);
        if let Some(dir) = self.path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(raw) = serde_json::to_string_pretty(&snapshot) {
            let _ = std::fs::write(&self.path, raw);
        }
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn work_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| AppError::internal(err))?
        .join("work");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Persisted backend configuration (output folder, tool overrides).
#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> AppConfig {
    state.config.get()
}

#[tauri::command]
pub fn save_config(state: State<'_, AppState>, config: AppConfig) -> AppResult<AppConfig> {
    state.config.save(config)
}

/// Platform Desktop folder — the default output location.
#[tauri::command]
pub fn get_default_output_dir() -> String {
    default_output_dir().display().to_string()
}

/// Availability + version of every external tool the pipeline needs.
#[tauri::command]
pub async fn check_tools(state: State<'_, AppState>) -> AppResult<ToolStatus> {
    let config = state.config.get();
    tauri::async_runtime::spawn_blocking(move || Ok(tools::status(&config.tool_paths)))
        .await
        .map_err(AppError::internal)?
}

/// Validates/resolves the chosen source: file, link (download) or stream
/// (capture). Business logic lives in `media::source`.
#[tauri::command]
pub async fn resolve_source(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SourceRequest,
) -> AppResult<source::ResolvedSource> {
    let config = state.config.get();
    let work = work_dir(&app)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        source::resolve(&handle, &request, &work, &config)
    })
    .await
    .map_err(AppError::internal)?
}

/// On-demand full download of a link source — runs only when the user
/// renders, because the preview works off the direct stream URL until then.
#[tauri::command]
pub async fn download_source(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    max_height: Option<u32>,
) -> AppResult<SourceInfo> {
    let config = state.config.get();
    let work = work_dir(&app)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        source::download_link(&handle, &url, max_height, &work, &config)
    })
    .await
    .map_err(AppError::internal)?
}

/// Duration / resolution / codecs of a local video file.
#[tauri::command]
pub async fn analyze_source(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<VideoInfo> {
    let config = state.config.get();
    tauri::async_runtime::spawn_blocking(move || {
        analyze::analyze(std::path::Path::new(&path), &config.tool_paths)
    })
    .await
    .map_err(AppError::internal)?
}

/// Clip segmentation (exact / random durations, count validation, overlap
/// avoidance). Pure computation — synchronous on purpose.
#[tauri::command]
pub fn plan_clips(params: ClipParams) -> AppResult<Vec<ClipPlan>> {
    segment::plan(&params)
}

/// Speech-to-text through whisper.cpp → `.srt`.
#[tauri::command]
pub async fn generate_subtitles(
    app: AppHandle,
    state: State<'_, AppState>,
    request: GenerateSubtitlesRequest,
) -> AppResult<SubtitleTrack> {
    let config = state.config.get();
    let work = work_dir(&app)?.join("subtitles");
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        subtitle::generate(&handle, &request, &config, &work)
    })
    .await
    .map_err(AppError::internal)?
}

/// Renders every planned clip to the output folder, streaming `progress`
/// events that the UI shows through ThinkingOrbs.
#[tauri::command]
pub async fn render_clips(
    app: AppHandle,
    state: State<'_, AppState>,
    request: RenderRequest,
) -> AppResult<RenderSummary> {
    let config = state.config.get();
    let control = Arc::clone(&state.control);
    let work = work_dir(&app)?.join("render");
    let handle = app.clone();

    // Captured before the request is moved into the blocking task.
    let source_name = std::path::Path::new(&request.source_path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "видео".to_string());
    let had_subtitles = request.subtitles.is_some();

    let summary = tauri::async_runtime::spawn_blocking(move || {
        render::render(&handle, &request, &config, &work, &control)
    })
    .await
    .map_err(AppError::internal)??;

    state.history.record(HistoryEntry {
        at: now_ms(),
        source_name,
        clip_count: summary.clip_count,
        output_dir: summary.output_dir.clone(),
        elapsed_ms: summary.elapsed_ms,
        total_bytes: summary.files.iter().map(|f| f.size_bytes).sum(),
        subtitles: had_subtitles,
    });

    Ok(summary)
}

/// First cue of a generated `.srt` — used by the preview so the overlay shows
/// real transcript text instead of placeholder copy.
#[tauri::command]
pub fn subtitle_sample(srt_path: String) -> AppResult<Option<String>> {
    let content = std::fs::read_to_string(&srt_path)?;
    let cues = subtitle::parse_srt(&content);
    Ok(cues.first().map(|cue| cue.lines.join("\n")))
}

/// Every cue of a generated `.srt` — the preview follows the playhead with
/// these, so the overlay shows (and highlights) the line actually being spoken.
#[tauri::command]
pub fn subtitle_cues(srt_path: String) -> AppResult<Vec<subtitle::SubtitleCue>> {
    let content = std::fs::read_to_string(&srt_path)?;
    Ok(subtitle::parse_srt(&content))
}

/// Requests cancellation of the render currently in flight.
#[tauri::command]
pub fn cancel_render(app: AppHandle, state: State<'_, AppState>) {
    state.control.cancel();
    progress::emit(&app, "cancelled", 0.0, "Отмена…");
}

#[tauri::command]
pub fn get_history(state: State<'_, AppState>) -> Vec<HistoryEntry> {
    state.history.list()
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>) -> AppResult<()> {
    state.history.clear()
}

/// Copies a rendered clip to a destination chosen through the save dialog —
/// the frontend has no filesystem access of its own.
#[tauri::command]
pub fn copy_file(source: String, destination: String) -> AppResult<()> {
    let from = PathBuf::from(&source);
    if !from.is_file() {
        return Err(AppError::new(
            "invalid_source",
            format!("File not found: {}", from.display()),
        ));
    }

    let to = PathBuf::from(&destination);
    if let Some(parent) = to.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    std::fs::copy(&from, &to).map_err(|error| {
        AppError::new("copy_failed", format!("Could not save the file: {error}"))
            .with_hint("Check that the destination folder exists and is writable.")
    })?;
    Ok(())
}
