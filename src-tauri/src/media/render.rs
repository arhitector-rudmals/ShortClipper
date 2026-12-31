//! The rendering pipeline: turns a source video + clip plan + style settings
//! into final MP4 files, reporting progress through Tauri events.

use crate::config::{AppConfig, resolve_output_dir};
use crate::error::{AppError, AppResult};
use crate::media::analyze;
use crate::media::background::{self, BackgroundConfig};
use crate::media::progress;
use crate::media::segment::ClipPlan;
use crate::media::subtitle::{self, SubtitlePosition, SubtitleStyle};
use crate::media::tools;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;
use tauri::AppHandle;

/// Shared with the frontend through `cancel_render`.
#[derive(Default)]
pub struct RenderControl {
    pub cancelled: AtomicBool,
}

impl RenderControl {
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn reset(&self) {
        self.cancelled.store(false, Ordering::SeqCst);
    }

    fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleRender {
    pub srt_path: String,
    pub style: SubtitleStyle,
    pub position: SubtitlePosition,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderRequest {
    pub source_path: String,
    pub clips: Vec<ClipPlan>,
    pub output_dir: Option<String>,
    /// Base file name, `{index}` is replaced with the zero padded clip number.
    pub filename_pattern: String,
    pub subtitles: Option<SubtitleRender>,
    pub background: BackgroundConfig,
    /// 0 → use the source resolution.
    pub canvas_width: u32,
    pub canvas_height: u32,
    pub crf: u32,
    pub preset: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputFile {
    pub path: String,
    pub name: String,
    pub duration: f64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderSummary {
    pub output_dir: String,
    pub files: Vec<OutputFile>,
    pub elapsed_ms: u64,
    pub clip_count: u32,
}

pub fn render(
    app: &AppHandle,
    request: &RenderRequest,
    cfg: &AppConfig,
    work_dir: &Path,
    control: &RenderControl,
) -> AppResult<RenderSummary> {
    control.reset();

    if request.clips.is_empty() {
        return Err(AppError::invalid_input("There are no clips to render."));
    }

    let ffmpeg = tools::ffmpeg(&cfg.tool_paths)?;
    let started = Instant::now();

    progress::emit(app, "preparing", 0.0, "Analyzing source video…");
    let info = analyze::analyze(Path::new(&request.source_path), &cfg.tool_paths)?;

    let canvas_w = if request.canvas_width > 0 {
        request.canvas_width
    } else {
        info.width
    };
    let canvas_h = if request.canvas_height > 0 {
        request.canvas_height
    } else {
        info.height
    };

    // Output folder: explicit request wins, then persisted config, then Desktop.
    let output_dir = match request.output_dir.as_ref().filter(|d| !d.trim().is_empty()) {
        Some(dir) => {
            let path = PathBuf::from(dir);
            std::fs::create_dir_all(&path).map_err(|err| {
                AppError::new(
                    "output_unavailable",
                    format!("Cannot create output folder `{}`: {err}", path.display()),
                )
                .with_hint("Pick a different output folder in the settings panel.")
            })?;
            path
        }
        None => resolve_output_dir(cfg)?,
    };

    // Parse subtitles once; each clip gets its own time-shifted .ass.
    let cues = match &request.subtitles {
        Some(sub) => {
            let content = std::fs::read_to_string(&sub.srt_path).map_err(|err| {
                AppError::new(
                    "subtitle_missing",
                    format!("Subtitle file unreadable: {}", sub.srt_path),
                )
                .with_hint(format!("Re-generate subtitles ({err})."))
            })?;
            let cues = subtitle::parse_srt(&content);
            if cues.is_empty() {
                return Err(AppError::new(
                    "subtitle_missing",
                    "The subtitle file contains no cues.",
                ));
            }
            progress::emit(app, "preparing", 10.0, "Subtitles loaded");
            cues
        }
        None => Vec::new(),
    };

    std::fs::create_dir_all(work_dir)?;

    let clip_count = request.clips.len() as u32;
    let mut files = Vec::with_capacity(request.clips.len());

    for (position, clip) in request.clips.iter().enumerate() {
        if control.is_cancelled() {
            return Err(AppError::new("cancelled", "Rendering was cancelled."));
        }

        let index = position as u32;
        let base_percent = (position as f32 / clip_count as f32) * 100.0;

        progress::emit_clip(
            app,
            "rendering",
            base_percent,
            format!("Preparing clip {} of {clip_count}", index + 1),
            index + 1,
            clip_count,
        );

        // Per-clip subtitle file with clip-local timestamps.
        let ass_path = match (&request.subtitles, cues.is_empty()) {
            (Some(sub), false) => {
                let path = work_dir.join(format!("clip-{index}.ass"));
                let content = subtitle::cues_to_ass(
                    &cues,
                    clip,
                    &sub.style,
                    &sub.position,
                    canvas_w,
                    canvas_h,
                );
                std::fs::write(&path, content)?;
                Some(path)
            }
            _ => None,
        };

        let plan = background::build(
            &request.background,
            canvas_w,
            canvas_h,
            clip.duration,
            ass_path.as_deref(),
        )
        .map_err(|message| AppError::new("background_failed", message))?;

        let file_name = render_file_name(&request.filename_pattern, clip, &info.display_name);
        let output_path = output_dir.join(&file_name);

        let mut args: Vec<String> = vec![
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-y".to_string(),
            "-ss".to_string(),
            format!("{:.3}", clip.start),
            "-t".to_string(),
            format!("{:.3}", clip.duration),
            "-i".to_string(),
            request.source_path.clone(),
        ];
        args.extend(plan.extra_input_args);
        args.extend([
            "-filter_complex".to_string(),
            plan.filter_complex,
            "-map".to_string(),
            "[vout]".to_string(),
            "-map".to_string(),
            "0:a?".to_string(),
            "-c:v".to_string(),
            "libx264".to_string(),
            "-preset".to_string(),
            request.preset.clone(),
            "-crf".to_string(),
            request.crf.clamp(14, 34).to_string(),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-c:a".to_string(),
            "aac".to_string(),
            "-b:a".to_string(),
            "192k".to_string(),
            "-movflags".to_string(),
            "+faststart".to_string(),
            "-progress".to_string(),
            "pipe:1".to_string(),
            "-nostats".to_string(),
            output_path.display().to_string(),
        ]);

        let clip_elapsed = render_one(
            app,
            &ffmpeg,
            &args,
            clip,
            index,
            clip_count,
            base_percent,
            control,
        )?;

        let size_bytes = std::fs::metadata(&output_path)
            .map(|m| m.len())
            .unwrap_or(0);
        files.push(OutputFile {
            path: output_path.display().to_string(),
            name: file_name,
            duration: clip.duration,
            size_bytes,
        });

        let _ = clip_elapsed;
    }

    if control.is_cancelled() {
        return Err(AppError::new("cancelled", "Rendering was cancelled."));
    }

    progress::emit(
        app,
        "done",
        100.0,
        format!("Finished {} clip(s)", files.len()),
    );

    Ok(RenderSummary {
        output_dir: output_dir.display().to_string(),
        files,
        elapsed_ms: started.elapsed().as_millis() as u64,
        clip_count,
    })
}

fn render_one(
    app: &AppHandle,
    ffmpeg: &Path,
    args: &[String],
    clip: &ClipPlan,
    index: u32,
    clip_count: u32,
    base_percent: f32,
    control: &RenderControl,
) -> AppResult<u64> {
    let started = Instant::now();

    let mut child = Command::new(ffmpeg)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| AppError::new("process_failed", format!("Could not start ffmpeg: {err}")))?;

    let stderr_pipe = child
        .stderr
        .take()
        .ok_or_else(|| AppError::internal("missing stderr pipe"))?;
    let stderr_thread = std::thread::spawn(move || {
        let mut buf = String::new();
        for line in BufReader::new(stderr_pipe).lines().map_while(Result::ok) {
            buf.push_str(&line);
            buf.push('\n');
        }
        buf
    });

    let stdout_pipe = child
        .stdout
        .take()
        .ok_or_else(|| AppError::internal("missing stdout pipe"))?;

    let span = clip.duration.max(0.001);
    let mut last_emit = -1.0f32;

    for line in BufReader::new(stdout_pipe).lines().map_while(Result::ok) {
        if control.is_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(AppError::new("cancelled", "Rendering was cancelled."));
        }
        if let Some(done) = crate::media::process::out_time_seconds(&line) {
            let local = ((done / span) * 100.0).clamp(0.0, 100.0) as f32;
            let overall = base_percent + (local / clip_count as f32);
            if (overall - last_emit).abs() >= 0.5 {
                last_emit = overall;
                progress::emit_clip(
                    app,
                    "rendering",
                    overall,
                    format!("Rendering clip {} of {clip_count} · {local:.0}%", index + 1),
                    index + 1,
                    clip_count,
                );
            }
        }
    }

    let status = child.wait()?;
    let stderr = stderr_thread.join().unwrap_or_default();

    if control.is_cancelled() {
        return Err(AppError::new("cancelled", "Rendering was cancelled."));
    }

    if !status.success() {
        return Err(AppError::from_process("ffmpeg", &stderr, ""));
    }

    Ok(started.elapsed().as_millis() as u64)
}

/// `clip-{index}` → `clip-01.mp4`, with `{name}` → source file stem.
fn render_file_name(pattern: &str, clip: &ClipPlan, source_name: &str) -> String {
    let stem = Path::new(source_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "video".to_string());
    let stem = sanitize(&stem);

    let pattern = if pattern.trim().is_empty() {
        "clip-{index}"
    } else {
        pattern.trim()
    };

    let filled = pattern
        .replace("{index}", &format!("{:02}", clip.index + 1))
        .replace("{start}", &format!("{:.0}", clip.start))
        .replace("{duration}", &format!("{:.0}", clip.duration))
        .replace("{name}", &stem);

    let filled = sanitize(&filled);
    let filled = if filled.is_empty() {
        format!("clip-{:02}", clip.index + 1)
    } else {
        filled
    };
    // ffmpeg picks its muxer from the extension — without one it aborts with
    // "Unable to choose an output format". We always write MP4.
    if filled.to_ascii_lowercase().ends_with(".mp4") {
        filled
    } else {
        format!("{filled}.mp4")
    }
}

fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    cleaned.trim().trim_matches('.').to_string()
}
