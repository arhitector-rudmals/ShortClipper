use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Persisted backend configuration (`config.json` inside the app config dir).
///
/// The frontend keeps *editor* state in Zustand; everything the Rust side needs
/// to know without the UI — output folder, tool overrides — lives here.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfig {
    /// Explicit output folder. `None` → resolved to the user's Desktop.
    pub output_dir: Option<String>,
    /// Optional absolute paths overriding PATH discovery for external tools.
    pub tool_paths: ToolPaths,
    /// Language hint used for speech-to-text ("auto" when empty).
    pub subtitle_language: String,
    /// Path to a whisper.cpp GGML model file.
    pub whisper_model: Option<String>,
    /// Browser name passed to yt-dlp, for example `chrome` or `firefox`.
    /// Empty means that browser cookies are not used.
    pub yt_dlp_browser: Option<String>,
    /// Netscape-format cookies.txt file passed to yt-dlp.
    pub yt_dlp_cookies: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolPaths {
    pub ffmpeg: Option<String>,
    pub ffprobe: Option<String>,
    pub yt_dlp: Option<String>,
    pub whisper: Option<String>,
}

pub struct ConfigStore {
    path: PathBuf,
    value: std::sync::Mutex<AppConfig>,
}

impl ConfigStore {
    pub fn new(dir: &Path) -> Self {
        let path = dir.join("config.json");
        let value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<AppConfig>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            value: std::sync::Mutex::new(value),
        }
    }

    pub fn get(&self) -> AppConfig {
        self.value.lock().expect("config lock").clone()
    }

    pub fn save(&self, next: AppConfig) -> AppResult<AppConfig> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let raw = serde_json::to_string_pretty(&next)?;
        std::fs::write(&self.path, raw)?;
        let mut guard = self.value.lock().expect("config lock");
        *guard = next.clone();
        Ok(next)
    }
}

/// The user's Desktop folder, falling back to a `ShortClipper` folder in the
/// home directory when the platform cannot resolve one (e.g. portable Linux).
pub fn default_output_dir() -> PathBuf {
    dirs::desktop_dir()
        .filter(|p| p.as_os_str().len() > 0)
        .unwrap_or_else(|| {
            dirs::home_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("ShortClipper")
        })
}

/// Resolves the folder clips are written to, creating it when missing.
pub fn resolve_output_dir(config: &AppConfig) -> AppResult<PathBuf> {
    let dir = match &config.output_dir {
        Some(raw) if !raw.trim().is_empty() => PathBuf::from(raw),
        _ => default_output_dir(),
    };
    std::fs::create_dir_all(&dir).map_err(|err| {
        AppError::new(
            "output_unavailable",
            format!("Не удалось создать папку вывода `{}`: {err}", dir.display()),
        )
        .with_hint("Выберите другую папку вывода в настройках.")
    })?;
    Ok(dir)
}

pub fn home_dir() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("."))
}

/// Folder holding `config.json`, whisper models and other persisted state.
pub fn config_dir() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(home_dir)
        .join("com.rudya.shortclipper")
}
