//! Discovery + introspection of the external tools the pipeline shells out to.
//!
//! ShortClipper keeps every piece of *business* logic in Rust, but the heavy
//! media lifting (decode/encode, download, speech-to-text) is delegated to the
//! battle-tested CLIs: ffmpeg, ffprobe, yt-dlp and whisper.cpp. This module is
//! the single place that knows how to find them.

use crate::config::ToolPaths;
use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInfo {
    pub key: String,
    pub label: String,
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub ffmpeg: ToolInfo,
    pub ffprobe: ToolInfo,
    pub yt_dlp: ToolInfo,
    pub whisper: ToolInfo,
}

const EXTRA_DIRS: &[&str] = &[
    "C:\\ffmpeg\\bin",
    "C:\\Program Files\\ffmpeg\\bin",
    "C:\\ProgramData\\chocolatey\\bin",
    "C:\\ProgramData\\chocoportable",
    "C:\\Users\\Public\\scoop\\shims",
];

/// Resolve a binary: explicit override first, then `PATH`, then well-known
/// install locations on Windows.
pub fn resolve(override_path: Option<&str>, candidates: &[&str]) -> Option<PathBuf> {
    if let Some(raw) = override_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    for candidate in candidates {
        if let Some(found) = find_in_path(candidate) {
            return Some(found);
        }
    }
    None
}

fn find_in_path(binary: &str) -> Option<PathBuf> {
    let raw_path = std::env::var_os("PATH")?;
    let is_windows = cfg!(windows);
    let exts: Vec<String> = if is_windows {
        std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".EXE;.BAT;.CMD;.COM".to_string())
            .split(';')
            .filter(|e| !e.is_empty())
            .map(|e| e.to_ascii_lowercase())
            .collect()
    } else {
        vec![String::new()]
    };

    let mut dirs: Vec<PathBuf> = std::env::split_paths(&raw_path).collect();
    if is_windows {
        dirs.extend(EXTRA_DIRS.iter().map(PathBuf::from));
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let winget = PathBuf::from(local).join("Microsoft").join("WinGet");
            dirs.push(winget.join("Links"));
            // Winget unpacks some tools into per-package folders that are not
            // on PATH (deno lives there) — scan one level of them too.
            if let Ok(entries) = std::fs::read_dir(winget.join("Packages")) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        dirs.push(path);
                    }
                }
            }
        }
        if let Some(user) = dirs::home_dir() {
            dirs.push(user.join(".cargo").join("bin"));
            dirs.push(user.join("scoop").join("shims"));
        }
    }

    // App-local tool folders: a binary dropped next to the executable or into
    // the app config `tools` dir is found without touching PATH.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.to_path_buf());
        }
    }
    dirs.push(crate::config::config_dir().join("tools"));

    for dir in dirs {
        // Exact name first (POSIX and already-suffixed Windows names).
        let direct = dir.join(binary);
        if direct.is_file() {
            return Some(direct);
        }
        if is_windows {
            for ext in &exts {
                let suffixed = dir.join(format!("{binary}{ext}"));
                if suffixed.is_file() {
                    return Some(suffixed);
                }
            }
        }
    }
    None
}

pub fn ffmpeg(paths: &ToolPaths) -> AppResult<PathBuf> {
    resolve(paths.ffmpeg.as_deref(), &["ffmpeg"])
        .ok_or_else(|| {
            AppError::tool_missing(
                "ffmpeg",
                "Установите ffmpeg (https://ffmpeg.org/download.html) или укажите его путь в разделе Настройки → Инструменты.",
            )
        })
}

pub fn ffprobe(paths: &ToolPaths) -> AppResult<PathBuf> {
    resolve(paths.ffprobe.as_deref(), &["ffprobe"]).ok_or_else(|| {
        AppError::tool_missing(
            "ffprobe",
            "ffprobe поставляется вместе с ffmpeg — установите ffmpeg или укажите его путь в разделе Настройки → Инструменты.",
        )
    })
}

pub fn yt_dlp(paths: &ToolPaths) -> AppResult<PathBuf> {
    resolve(paths.yt_dlp.as_deref(), &["yt-dlp", "yt-dlp.exe"]).ok_or_else(|| {
        AppError::tool_missing(
            "yt-dlp",
            "Установите yt-dlp (https://github.com/yt-dlp/yt-dlp), чтобы скачивать видео по ссылкам.",
        )
    })
}

/// Every whisper.cpp-flavoured binary we know how to drive.
pub fn whisper(paths: &ToolPaths) -> AppResult<PathBuf> {
    resolve(
        paths.whisper.as_deref(),
        &["whisper-cli", "whisper-cpp", "main", "whisper"],
    )
    .ok_or_else(|| {
        AppError::tool_missing(
            "whisper",
            "Установите whisper.cpp (whisper-cli) для автогенерации субтитров или укажите его путь в разделе Настройки → Инструменты.",
        )
    })
}

/// whisper.cpp binaries we recognise, in priority order.
const WHISPER_BINARIES: &[&str] = &["whisper-cli", "whisper-cpp", "main", "whisper"];

/// Prebuilt whisper.cpp release archives (Windows x64). `latest/download`
/// always resolves to the newest release asset, so this keeps working across
/// upstream releases without pinning a version.
fn whisper_release_urls() -> Vec<&'static str> {
    vec![
        "https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip",
        "https://github.com/ggerganov/whisper.cpp/releases/latest/download/whisper-bin-x64.zip",
        "https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-blas-bin-x64.zip",
    ]
}

/// Like [`whisper`], but when nothing is found on the system it downloads a
/// prebuilt whisper.cpp CLI into `<config dir>/tools` so subtitle generation
/// works without a manual install. Falls back to the normal "install it"
/// error when the download is unavailable (offline, non-Windows, …).
pub fn ensure_whisper(paths: &ToolPaths) -> AppResult<PathBuf> {
    if let Ok(found) = whisper(paths) {
        return Ok(found);
    }
    if let Some(found) = provision_whisper() {
        return Ok(found);
    }
    whisper(paths)
}

/// Unpacks (once) and returns a whisper.cpp binary under `<config dir>/tools`.
#[cfg(windows)]
fn provision_whisper() -> Option<PathBuf> {
    let dir = crate::config::config_dir().join("tools");
    std::fs::create_dir_all(&dir).ok()?;

    if let Some(found) = find_binary(&dir, WHISPER_BINARIES) {
        return Some(found);
    }

    let archive = dir.join("whisper-bin.zip");
    let downloaded = whisper_release_urls()
        .into_iter()
        .any(|url| download_to(url, &archive));
    if !downloaded || !extract_zip(&archive, &dir) {
        let _ = std::fs::remove_file(&archive);
        return None;
    }
    let _ = std::fs::remove_file(&archive);
    find_binary(&dir, WHISPER_BINARIES)
}

#[cfg(not(windows))]
fn provision_whisper() -> Option<PathBuf> {
    None
}

/// Recursively looks for one of `names` (with an optional `.exe` suffix) under
/// `dir`, a few levels deep — release archives nest the binary in a
/// `Release`/`bin` folder.
fn find_binary(dir: &Path, names: &[&str]) -> Option<PathBuf> {
    fn walk(dir: &Path, names: &[&str], depth: u32) -> Option<PathBuf> {
        if depth > 4 {
            return None;
        }
        let entries = std::fs::read_dir(dir).ok()?;
        let mut subdirs = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                subdirs.push(path);
                continue;
            }
            let Some(file_name) = path.file_name() else {
                continue;
            };
            let name = file_name.to_string_lossy().to_ascii_lowercase();
            let stem = name.strip_suffix(".exe").unwrap_or(name.as_str());
            if names.iter().any(|candidate| *candidate == stem) {
                return Some(path);
            }
        }
        subdirs
            .into_iter()
            .find_map(|sub| walk(&sub, names, depth + 1))
    }
    walk(dir, names, 0)
}

/// Downloads `url` to `dest` using the platform's built-in HTTP tool.
pub(crate) fn download_to(url: &str, dest: &Path) -> bool {
    if let Some(parent) = dest.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::remove_file(dest);

    #[cfg(windows)]
    {
        let script = format!(
            "$ErrorActionPreference='Stop'; \
             [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; \
             Invoke-WebRequest -Uri '{url}' -OutFile '{dest}'",
            dest = dest.display()
        );
        let status = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .status();
        matches!(status, Ok(code) if code.success()) && dest.is_file()
    }
    #[cfg(not(windows))]
    {
        let status = Command::new("curl")
            .args([
                "-L",
                "--fail",
                "-sS",
                "-o",
                &dest.display().to_string(),
                url,
            ])
            .status();
        matches!(status, Ok(code) if code.success()) && dest.is_file()
    }
}

/// Unpacks a `.zip` archive into `dir` with the platform's built-in tool.
#[cfg(windows)]
fn extract_zip(archive: &Path, dir: &Path) -> bool {
    let script = format!(
        "Expand-Archive -Path '{archive}' -DestinationPath '{dir}' -Force",
        archive = archive.display(),
        dir = dir.display()
    );
    let status = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .status();
    matches!(status, Ok(code) if code.success())
}

#[cfg(not(windows))]
fn extract_zip(archive: &Path, dir: &Path) -> bool {
    let status = Command::new("unzip")
        .args([
            "-o",
            &archive.display().to_string(),
            "-d",
            &dir.display().to_string(),
        ])
        .status();
    matches!(status, Ok(code) if code.success())
}

fn first_line(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.to_string())
}

fn version_of(bin: &Path, args: &[&str]) -> Option<String> {
    let output = Command::new(bin).args(args).output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let text = if text.trim().is_empty() {
        String::from_utf8_lossy(&output.stderr)
    } else {
        text
    };
    first_line(&text)
}

fn info(key: &str, label: &str, bin: Option<PathBuf>, version_args: &[&str]) -> ToolInfo {
    let (available, path, version) = match bin {
        Some(path) => {
            let version = version_of(&path, version_args);
            (true, Some(path.display().to_string()), version)
        }
        None => (false, None, None),
    };
    ToolInfo {
        key: key.to_string(),
        label: label.to_string(),
        available,
        path,
        version,
    }
}

/// Snapshot of tool availability, shown in the settings panel and the
/// Analytics tab so the user knows what the app can do on this machine.
pub fn status(paths: &ToolPaths) -> ToolStatus {
    ToolStatus {
        ffmpeg: info(
            "ffmpeg",
            "FFmpeg",
            resolve(paths.ffmpeg.as_deref(), &["ffmpeg"]),
            &["-version"],
        ),
        ffprobe: info(
            "ffprobe",
            "FFprobe",
            resolve(paths.ffprobe.as_deref(), &["ffprobe"]),
            &["-version"],
        ),
        yt_dlp: info(
            "ytDlp",
            "yt-dlp",
            resolve(paths.yt_dlp.as_deref(), &["yt-dlp", "yt-dlp.exe"]),
            &["--version"],
        ),
        whisper: info(
            "whisper",
            "Whisper.cpp",
            resolve(
                paths.whisper.as_deref(),
                &["whisper-cli", "whisper-cpp", "main", "whisper"],
            ),
            &["--help"],
        ),
    }
}
