//! Clip segmentation.
//!
//! All duration math lives here: exact durations, random min–max durations,
//! clip count validation against the real video length and overlap avoidance.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum DurationMode {
    Exact,
    Random,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipParams {
    pub duration_mode: DurationMode,
    /// Fixed duration in seconds (exact mode).
    pub exact_duration: f64,
    /// Random mode bounds in seconds.
    pub min_duration: f64,
    pub max_duration: f64,
    pub clip_count: u32,
    /// Real length of the source video, in seconds.
    pub video_duration: f64,
    /// Seed for the random generator — lets a plan be reproduced.
    #[serde(default)]
    pub seed: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPlan {
    pub index: u32,
    /// Start offset in seconds.
    pub start: f64,
    pub duration: f64,
    pub end: f64,
}

const MAX_CLIPS: u32 = 200;
const MIN_DURATION: f64 = 0.5;
const MAX_DURATION: f64 = 600.0;

/// Builds a validated, non-overlapping list of clip windows.
pub fn plan(params: &ClipParams) -> AppResult<Vec<ClipPlan>> {
    let video = params.video_duration;
    if !video.is_finite() || video <= 0.0 {
        return Err(AppError::invalid_input(
            "Длительность видео неизвестна — сначала проанализируйте исходное видео.",
        ));
    }
    if params.clip_count == 0 {
        return Err(AppError::invalid_input("Количество клипов должно быть не меньше 1."));
    }
    if params.clip_count > MAX_CLIPS {
        return Err(AppError::invalid_input(format!(
            "Количество клипов не может превышать {MAX_CLIPS}."
        )));
    }

    match params.duration_mode {
        DurationMode::Exact => plan_exact(params, video),
        DurationMode::Random => plan_random(params, video),
    }
}

/// Русское склонение слова «клип» после числительного
/// (1 клип, 2–4 клипа, 5 клипов).
fn clips_ru(count: u32) -> &'static str {
    let mod10 = count % 10;
    let mod100 = count % 100;
    if mod10 == 1 && mod100 != 11 {
        "клип"
    } else if (2..=4).contains(&mod10) && !(12..=14).contains(&mod100) {
        "клипа"
    } else {
        "клипов"
    }
}

fn clamp_duration(value: f64) -> AppResult<f64> {
    if !value.is_finite() || value <= 0.0 {
        return Err(AppError::invalid_input("Длительность клипа должна быть больше 0."));
    }
    if value < MIN_DURATION {
        return Err(AppError::invalid_input(format!(
            "Длительность клипа должна быть не меньше {MIN_DURATION} с."
        )));
    }
    if value > MAX_DURATION {
        return Err(AppError::invalid_input(format!(
            "Длительность клипа не может превышать {MAX_DURATION} с."
        )));
    }
    Ok(value)
}

fn plan_exact(params: &ClipParams, video: f64) -> AppResult<Vec<ClipPlan>> {
    let duration = clamp_duration(params.exact_duration)?;
    let count = params.clip_count as f64;

    if duration > video {
        return Err(AppError::insufficient_footage(format!(
            "Клип длительностью {duration:.1} с длиннее всего видео ({video:.1} с)."
        ))
        .with_hint("Уменьшите длительность клипа."));
    }

    let needed = duration * count;
    if needed > video + 1e-6 {
        let possible = (video / duration).floor() as u32;
        return Err(AppError::insufficient_footage(format!(
            "Для {} {} по {:.0} с требуется {needed:.1} с, а видео длится всего {video:.1} с.",
            params.clip_count,
            clips_ru(params.clip_count),
            duration
        ))
        .with_hint(format!(
            "При этой длительности можно создать не более {possible} {}.",
            clips_ru(possible)
        )));
    }

    // Spread evenly across the timeline; fall back to consecutive clips when
    // there is no slack to distribute.
    let slack = video - needed;
    let step = if params.clip_count > 1 {
        slack / (count - 1.0)
    } else {
        0.0
    };

    Ok((0..params.clip_count)
        .map(|index| {
            let start = (index as f64) * (duration + step);
            ClipPlan {
                index,
                start: round2(start),
                duration: round2(duration),
                end: round2(start + duration),
            }
        })
        .collect())
}

fn plan_random(params: &ClipParams, video: f64) -> AppResult<Vec<ClipPlan>> {
    let min = clamp_duration(params.min_duration)?;
    let max = clamp_duration(params.max_duration)?;
    if min > max {
        return Err(AppError::invalid_input(
            "Минимальная длительность не может быть больше максимальной.",
        ));
    }

    let count = params.clip_count as f64;
    // Every clip gets an equal, non-overlapping slot; a clip may never be
    // longer than its slot, otherwise it would run into the next one.
    let slot = video / count;
    if min > slot + 1e-6 {
        let possible = (video / min).floor() as u32;
        return Err(AppError::insufficient_footage(format!(
            "Для {} {} длительностью от {min:.1} с слот слишком короткий ({slot:.1} с).",
            params.clip_count,
            clips_ru(params.clip_count)
        ))
        .with_hint(format!(
            "Уменьшите минимальную длительность или создайте не более {} {}.",
            possible,
            clips_ru(possible)
        )));
    }

    let mut rng = Rng::new(params.seed.unwrap_or_else(seed_from_time));
    let mut plans = Vec::with_capacity(params.clip_count as usize);
    for index in 0..params.clip_count {
        let start = (index as f64) * slot;
        let remaining = (video - start).max(0.0);
        let upper = max.min(slot).min(remaining).max(min);
        let duration = if (max - min).abs() < f64::EPSILON {
            min
        } else {
            rng.range(min, upper)
        };
        let duration = duration.clamp(MIN_DURATION, remaining.max(MIN_DURATION));
        plans.push(ClipPlan {
            index,
            start: round2(start),
            duration: round2(duration),
            end: round2(start + duration),
        });
    }
    Ok(plans)
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

fn seed_from_time() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x2545F4914F6CDD1D)
}

/// Tiny xorshift64* PRNG — no external dependency, deterministic per seed.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(if seed == 0 { 0x9E3779B97F4A7C15 } else { seed })
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }

    /// Uniform value in `[min, max]`.
    fn range(&mut self, min: f64, max: f64) -> f64 {
        if max <= min {
            return min;
        }
        let unit = (self.next_u64() >> 11) as f64 / (1u64 << 53) as f64;
        min + unit * (max - min)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exact(video: f64, duration: f64, clip_count: u32) -> ClipParams {
        ClipParams {
            duration_mode: DurationMode::Exact,
            exact_duration: duration,
            min_duration: 1.0,
            max_duration: 2.0,
            clip_count,
            video_duration: video,
            seed: Some(42),
        }
    }

    fn random(video: f64, min: f64, max: f64, clip_count: u32) -> ClipParams {
        ClipParams {
            duration_mode: DurationMode::Random,
            exact_duration: 10.0,
            min_duration: min,
            max_duration: max,
            clip_count,
            video_duration: video,
            seed: Some(42),
        }
    }

    #[test]
    fn exact_spreads_clips_without_overlap() {
        let plans = plan(&exact(60.0, 10.0, 5)).expect("valid plan");
        assert_eq!(plans.len(), 5);
        assert_eq!(plans[0].start, 0.0);
        for pair in plans.windows(2) {
            assert!(
                pair[0].end <= pair[1].start + 1e-6,
                "clips must not overlap: {:?} then {:?}",
                pair[0],
                pair[1]
            );
        }
        assert!((plans.last().unwrap().end - 60.0).abs() < 1e-6);
    }

    #[test]
    fn exact_rejects_more_clips_than_the_video_holds() {
        let error = plan(&exact(60.0, 10.0, 7)).expect_err("should not fit");
        assert_eq!(error.code, "insufficient_footage");
        assert!(error.hint.is_some(), "validation errors carry an actionable hint");
    }

    #[test]
    fn exact_rejects_a_clip_longer_than_the_video() {
        let error = plan(&exact(20.0, 30.0, 1)).expect_err("too long");
        assert_eq!(error.code, "insufficient_footage");
    }

    #[test]
    fn random_stays_inside_range_and_never_overlaps() {
        let plans = plan(&random(60.0, 5.0, 20.0, 5)).expect("valid plan");
        assert_eq!(plans.len(), 5);
        for clip in &plans {
            assert!(clip.duration >= 5.0 - 1e-6, "{clip:?}");
            assert!(clip.duration <= 20.0 + 1e-6, "{clip:?}");
            assert!(clip.end <= 60.0 + 1e-6, "{clip:?}");
        }
        for pair in plans.windows(2) {
            assert!(pair[0].end <= pair[1].start + 1e-6, "{pair:?}");
        }

        // Same seed → identical plan (segmentation must be reproducible).
        let again = plan(&random(60.0, 5.0, 20.0, 5)).expect("valid plan");
        assert_eq!(plans[2].duration, again[2].duration);
    }

    #[test]
    fn random_rejects_a_floor_that_exceeds_the_slot() {
        let error = plan(&random(60.0, 30.0, 45.0, 5)).expect_err("too tight");
        assert_eq!(error.code, "insufficient_footage");
    }

    #[test]
    fn rejects_zero_clips_and_unknown_duration() {
        assert_eq!(
            plan(&exact(60.0, 10.0, 0)).unwrap_err().code,
            "invalid_input"
        );
        assert_eq!(
            plan(&exact(0.0, 10.0, 1)).unwrap_err().code,
            "invalid_input"
        );
    }
}
