//! Progress reporting to the frontend.
//!
//! The React layer subscribes to the `progress` event and renders it through
//! the ThinkingOrbs indicator only — no other loading UI exists in the app.

use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const EVENT: &str = "progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPayload {
    /// Machine readable stage: preparing | analyzing | downloading |
    /// capturing | extracting | transcribing | rendering | finalizing | done.
    pub stage: String,
    /// Overall completion in the 0..=100 range.
    pub percent: f32,
    /// Short human readable line shown next to the orbs.
    pub message: String,
    /// 1-based index of the clip currently being rendered (0 when n/a).
    pub clip_index: u32,
    pub clip_count: u32,
}

pub fn emit(app: &AppHandle, stage: &str, percent: f32, message: impl Into<String>) {
    let _ = app.emit(
        EVENT,
        ProgressPayload {
            stage: stage.to_string(),
            percent: percent.clamp(0.0, 100.0),
            message: message.into(),
            clip_index: 0,
            clip_count: 0,
        },
    );
}

#[allow(clippy::too_many_arguments)]
pub fn emit_clip(
    app: &AppHandle,
    stage: &str,
    percent: f32,
    message: impl Into<String>,
    clip_index: u32,
    clip_count: u32,
) {
    let _ = app.emit(
        EVENT,
        ProgressPayload {
            stage: stage.to_string(),
            percent: percent.clamp(0.0, 100.0),
            message: message.into(),
            clip_index,
            clip_count,
        },
    );
}
