use serde::Serialize;
use std::fmt;

/// Typed error surfaced to the frontend over IPC.
///
/// Every failure path in the backend returns `AppError`, so the React layer can
/// branch on `code` and show a shadcn toast with a human readable `message`
/// plus an optional actionable `hint`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    /// Stable machine readable code, e.g. `tool_missing`, `invalid_source`.
    pub code: String,
    /// Human readable description (safe to show to the user).
    pub message: String,
    /// Optional actionable suggestion ("Install ffmpeg and restart…").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

impl AppError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            hint: None,
        }
    }

    pub fn with_hint(mut self, hint: impl Into<String>) -> Self {
        self.hint = Some(hint.into());
        self
    }

    pub fn tool_missing(tool: &str, hint: impl Into<String>) -> Self {
        Self::new(
            "tool_missing",
            format!("Необходимый инструмент `{tool}` не найден в системе."),
        )
        .with_hint(hint)
    }

    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::new("invalid_input", message)
    }

    pub fn insufficient_footage(message: impl Into<String>) -> Self {
        Self::new("insufficient_footage", message)
    }

    /// Wrap an arbitrary failure while keeping the original text for logs.
    pub fn internal(message: impl fmt::Display) -> Self {
        Self::new("internal", message.to_string())
    }

    /// Last few lines of a failed subprocess — usually contains the real cause.
    pub fn from_process(tool: &str, stderr: &str, stdout: &str) -> Self {
        let tail = stderr
            .lines()
            .rev()
            .take(6)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
        let tail = if tail.trim().is_empty() {
            stdout
                .lines()
                .rev()
                .take(6)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            tail
        };
        Self::new(
            "process_failed",
            format!("{tool} завершился с ошибкой:\n{}", tail.trim()),
        )
        .with_hint("Проверьте исходный файл и установку инструмента, затем попробуйте ещё раз.")
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(value: std::io::Error) -> Self {
        Self::internal(value)
    }
}

impl From<serde_json::Error> for AppError {
    fn from(value: serde_json::Error) -> Self {
        Self::internal(value)
    }
}

pub type AppResult<T> = Result<T, AppError>;
