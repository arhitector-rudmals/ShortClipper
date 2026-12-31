//! Video inspection through `ffprobe` — duration, resolution, fps, codecs.

use crate::config::ToolPaths;
use crate::error::{AppError, AppResult};
use crate::media::tools;
use serde::Serialize;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    pub path: String,
    pub display_name: String,
    /// Seconds.
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub has_audio: bool,
    pub video_codec: String,
    pub audio_codec: Option<String>,
    pub size_bytes: u64,
    /// Estimated total frames (`duration * fps`), used for progress math.
    pub frame_count: u64,
}

pub fn analyze(path: &Path, paths: &ToolPaths) -> AppResult<VideoInfo> {
    if !path.is_file() {
        return Err(AppError::new(
            "invalid_source",
            format!("Файл не найден: {}", path.display()),
        )
        .with_hint("Выберите существующий видеофайл."));
    }

    let ffprobe = tools::ffprobe(paths)?;
    let output = Command::new(&ffprobe)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(path)
        .output()
        .map_err(|err| {
            AppError::new(
                "process_failed",
                format!("Не удалось запустить ffprobe: {err}"),
            )
        })?;

    if !output.status.success() {
        return Err(AppError::from_process(
            "ffprobe",
            &String::from_utf8_lossy(&output.stderr),
            &String::from_utf8_lossy(&output.stdout),
        ));
    }

    let root: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    let format = root.get("format").cloned().unwrap_or_default();

    let duration = format
        .get("duration")
        .and_then(|v| v.as_str())
        .and_then(|v| v.parse::<f64>().ok())
        .or_else(|| {
            root.get("streams")
                .and_then(|s| s.as_array())
                .and_then(|list| {
                    list.iter().find_map(|stream| {
                        stream
                            .get("duration")
                            .and_then(|v| v.as_str())
                            .and_then(|v| v.parse::<f64>().ok())
                    })
                })
        })
        .unwrap_or(0.0);

    if duration <= 0.0 {
        return Err(AppError::new(
            "invalid_source",
            "Не удалось определить длительность видео (возможно, файл повреждён или его формат не поддерживается).",
        )
        .with_hint("Скачайте файл заново или конвертируйте его в MP4."));
    }

    let streams = root
        .get("streams")
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();

    let video = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("video"));
    let audio = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("audio"));

    let (width, height) = video
        .map(|v| {
            (
                v.get("width").and_then(|w| w.as_u64()).unwrap_or(0) as u32,
                v.get("height").and_then(|h| h.as_u64()).unwrap_or(0) as u32,
            )
        })
        .unwrap_or((0, 0));

    let fps = video
        .and_then(parse_rate)
        .or_else(|| video.and_then(|v| v.get("avg_frame_rate").and_then(parse_rate_value)))
        .unwrap_or(30.0);

    let display_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "видео".to_string());

    let size_bytes = format
        .get("size")
        .and_then(|v| v.as_str())
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or_else(|| std::fs::metadata(path).map(|m| m.len()).unwrap_or(0));

    Ok(VideoInfo {
        path: path.display().to_string(),
        display_name,
        duration,
        width,
        height,
        fps,
        has_audio: audio.is_some(),
        video_codec: video
            .and_then(|v| v.get("codec_name").and_then(|c| c.as_str()))
            .unwrap_or("неизвестно")
            .to_string(),
        audio_codec: audio
            .and_then(|a| a.get("codec_name").and_then(|c| c.as_str()))
            .map(str::to_string),
        size_bytes,
        frame_count: (duration * fps).round() as u64,
    })
}

fn parse_rate(stream: &serde_json::Value) -> Option<f64> {
    stream.get("r_frame_rate").and_then(parse_rate_value)
}

fn parse_rate_value(value: &serde_json::Value) -> Option<f64> {
    let raw = value.as_str()?;
    let (num, den) = raw.split_once('/')?;
    let num: f64 = num.parse().ok()?;
    let den: f64 = den.parse().ok()?;
    if den == 0.0 || num == 0.0 {
        return None;
    }
    Some(num / den)
}
