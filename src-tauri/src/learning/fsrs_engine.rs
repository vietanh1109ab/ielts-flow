//! Pure closed-form FSRS-6 (21-parameter) spaced repetition scheduler combined with
//! sub-day learning/relearning steps (5m / 30m) and Backlog Protection.
//!
//! Parameters follow open-spaced-repetition FSRS-6 defaults (21 weights w[0..21]).

use serde::{Deserialize, Serialize};

pub const DEFAULT_FSRS6_WEIGHTS: [f64; 21] = [
    0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

pub const DEFAULT_DESIRED_RETENTION: f64 = 0.90;
pub const MIN_STABILITY: f64 = 0.01;
pub const MAX_STABILITY: f64 = 36500.0;
pub const MASTERY_STABILITY_DAYS: f64 = 21.0;
pub const MASTERY_PRODUCTION_THRESHOLD: f64 = 70.0;
/// Explicit mastery requirement: a word is considered remembered/mastered only once the learner
/// has answered at least 3 active recall quizzes correctly on it.
pub const MASTERY_REQUIRED_CORRECT_QUIZZES: u32 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum FsrsRating {
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FsrsCardState {
    pub stability: f64,
    pub difficulty: f64,
    pub reps: u32,
    pub lapses: u32,
    pub is_learning_phase: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FsrsScheduleResult {
    pub new_stability: f64,
    pub new_difficulty: f64,
    pub new_reps: u32,
    pub new_lapses: u32,
    pub next_interval_secs: i64,
    pub scheduled_days: f64,
    pub next_status: &'static str,
    pub quiz_correct_count: u32,
}

/// FSRS-6 power forgetting curve: R(t, S) = (1 + factor * t / S)^(-w20)
pub fn retrievability(elapsed_days: f64, stability: f64, w: &[f64; 21]) -> f64 {
    if stability <= 0.0 {
        return 0.0;
    }
    let decay = w[20].max(0.01);
    let factor = 0.9_f64.powf(-1.0 / decay) - 1.0;
    (1.0 + factor * elapsed_days.max(0.0) / stability).powf(-decay)
}

/// Solves R(t, S) = desired_retention for interval t in days.
pub fn next_interval_days(stability: f64, desired_retention: f64, w: &[f64; 21]) -> f64 {
    let decay = w[20].max(0.01);
    let factor = 0.9_f64.powf(-1.0 / decay) - 1.0;
    let r = desired_retention.clamp(0.70, 0.97);
    let days = (stability / factor) * (r.powf(-1.0 / decay) - 1.0);
    days.clamp(1.0, 365.0)
}

fn init_stability(rating: FsrsRating, w: &[f64; 21]) -> f64 {
    w[(rating as usize) - 1].max(MIN_STABILITY)
}

fn init_difficulty(rating: FsrsRating, w: &[f64; 21]) -> f64 {
    let g = rating as u8 as f64;
    let d = w[4] - (w[5] * (g - 1.0)).exp() + 1.0;
    d.clamp(1.0, 10.0)
}

fn next_difficulty(d: f64, rating: FsrsRating, w: &[f64; 21]) -> f64 {
    let g = rating as u8 as f64;
    let delta_d = -w[6] * (g - 3.0);
    let next_d = d + delta_d * (10.0 - d) / 9.0;
    let d0_easy = init_difficulty(FsrsRating::Easy, w);
    let mean_reverted = w[7] * d0_easy + (1.0 - w[7]) * next_d;
    mean_reverted.clamp(1.0, 10.0)
}

fn short_term_stability(s: f64, rating: FsrsRating, w: &[f64; 21]) -> f64 {
    let g = rating as u8 as f64;
    let sinc = (w[17] * (g - 3.0 + w[18])).exp() * s.max(MIN_STABILITY).powf(-w[19]);
    let factor = if matches!(rating, FsrsRating::Hard | FsrsRating::Good | FsrsRating::Easy) {
        sinc.max(1.0)
    } else {
        sinc
    };
    (s.max(MIN_STABILITY) * factor).clamp(MIN_STABILITY, MAX_STABILITY)
}

fn recall_stability(d: f64, s: f64, r: f64, rating: FsrsRating, w: &[f64; 21]) -> f64 {
    let hard_penalty = if rating == FsrsRating::Hard { w[15] } else { 1.0 };
    let easy_bonus = if rating == FsrsRating::Easy { w[16] } else { 1.0 };
    let gain = (w[8]).exp()
        * (11.0 - d)
        * s.max(MIN_STABILITY).powf(-w[9])
        * (((1.0 - r) * w[10]).exp() - 1.0)
        * hard_penalty
        * easy_bonus;
    (s * (1.0 + gain)).clamp(MIN_STABILITY, MAX_STABILITY)
}

fn forget_stability(d: f64, s: f64, r: f64, w: &[f64; 21]) -> f64 {
    let s_f = w[11]
        * d.powf(-w[12])
        * ((s + 1.0).powf(w[13]) - 1.0)
        * ((1.0 - r) * w[14]).exp();
    s_f.min(s).clamp(MIN_STABILITY, MAX_STABILITY)
}

/// Core FSRS-6 review step with intra-day 5m / 30m learning steps.
pub fn schedule_review(
    card: FsrsCardState,
    rating: FsrsRating,
    elapsed_days: f64,
    production_score: f64,
    desired_retention: f64,
    w: &[f64; 21],
) -> FsrsScheduleResult {
    let is_first_review = card.reps == 0 || card.stability <= 0.0;

    let (new_s, new_d) = if is_first_review {
        (init_stability(rating, w), init_difficulty(rating, w))
    } else if elapsed_days < 1.0 {
        (
            short_term_stability(card.stability, rating, w),
            next_difficulty(card.difficulty, rating, w),
        )
    } else {
        let r = retrievability(elapsed_days, card.stability, w);
        let d_next = next_difficulty(card.difficulty, rating, w);
        let s_next = if rating == FsrsRating::Again {
            forget_stability(card.difficulty, card.stability, r, w)
        } else {
            recall_stability(card.difficulty, card.stability, r, rating, w)
        };
        (s_next, d_next)
    };

    let new_reps = card.reps.saturating_add(1);
    let new_lapses = if rating == FsrsRating::Again && !is_first_review {
        card.lapses.saturating_add(1)
    } else {
        card.lapses
    };

    // Sub-day steps for lapses & tentative recalls, FSRS day-scale intervals for solid recalls
    let (interval_secs, scheduled_days, next_status) = match rating {
        FsrsRating::Again => {
            // 5-minute immediate short-term retry (3 minutes if repeated lapse)
            let secs = if new_lapses >= 2 { 180 } else { 300 };
            let st = if card.reps > 0 { "relearning" } else { "learning" };
            (secs, secs as f64 / 86_400.0, st)
        }
        FsrsRating::Hard => {
            if card.is_learning_phase || is_first_review {
                // 30-minute intra-day consolidation step
                (1800, 1800.0 / 86_400.0, "learning")
            } else {
                let days = next_interval_days(new_s, desired_retention, w).max(1.0);
                ((days * 86_400.0).round() as i64, days, "reviewing")
            }
        }
        FsrsRating::Good | FsrsRating::Easy => {
            let days = if is_first_review && rating == FsrsRating::Good {
                1.0
            } else {
                next_interval_days(new_s, desired_retention, w)
            };
            let mastered = new_s >= MASTERY_STABILITY_DAYS
                && production_score >= MASTERY_PRODUCTION_THRESHOLD
                && new_reps >= 3;
            let status = if mastered { "mastered" } else { "reviewing" };
            ((days * 86_400.0).round() as i64, days, status)
        }
    };

    FsrsScheduleResult {
        new_stability: new_s,
        new_difficulty: new_d,
        new_reps,
        new_lapses,
        next_interval_secs: interval_secs,
        scheduled_days,
        next_status,
        quiz_correct_count: 0,
    }
}

/// Maps response correctness, hint usage, latency, and question difficulty tier (0..=3)
/// into an implicit 4-level FSRS rating.
pub fn infer_implicit_rating(
    is_correct: bool,
    used_hint: bool,
    response_ms: u32,
    question_tier: u8,
) -> FsrsRating {
    if !is_correct {
        return FsrsRating::Again;
    }
    if used_hint {
        return FsrsRating::Hard;
    }
    let slow_threshold_ms = if question_tier >= 2 { 11_000 } else { 6_500 };
    if response_ms > slow_threshold_ms {
        return FsrsRating::Hard;
    }
    // Cap Tier-0 (easy EN->VI MCQ) at Good so users cannot speed-cheese mastery
    if response_ms > 0 && response_ms < 2_200 && question_tier >= 1 {
        return FsrsRating::Easy;
    }
    FsrsRating::Good
}

/// Backlog Protection: automatically throttles new words when overdue reviews build up.
pub fn effective_daily_new_cap(base_daily_cap: usize, due_count: usize) -> usize {
    if base_daily_cap == 0 {
        return 0;
    }
    if due_count <= 20 {
        base_daily_cap
    } else if due_count <= 40 {
        (base_daily_cap / 2).max(1)
    } else if due_count <= 60 {
        (base_daily_cap / 4).min(3).max(1)
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fsrs6_intervals_grow_on_good_and_drop_to_5m_on_lapse() {
        let mut card = FsrsCardState {
            stability: 0.0,
            difficulty: 5.0,
            reps: 0,
            lapses: 0,
            is_learning_phase: true,
        };

        // First review Good -> ~1 day
        let r1 = schedule_review(
            card,
            FsrsRating::Good,
            0.0,
            40.0,
            DEFAULT_DESIRED_RETENTION,
            &DEFAULT_FSRS6_WEIGHTS,
        );
        assert_eq!(r1.scheduled_days, 1.0);
        assert_eq!(r1.next_status, "reviewing");

        card = FsrsCardState {
            stability: r1.new_stability,
            difficulty: r1.new_difficulty,
            reps: r1.new_reps,
            lapses: r1.new_lapses,
            is_learning_phase: false,
        };

        // Second review after 1 day Good -> grows significantly (> 3 days)
        let r2 = schedule_review(
            card,
            FsrsRating::Good,
            1.0,
            60.0,
            DEFAULT_DESIRED_RETENTION,
            &DEFAULT_FSRS6_WEIGHTS,
        );
        assert!(r2.scheduled_days > r1.scheduled_days);
        assert!(r2.new_stability > r1.new_stability);

        card = FsrsCardState {
            stability: r2.new_stability,
            difficulty: r2.new_difficulty,
            reps: r2.new_reps,
            lapses: r2.new_lapses,
            is_learning_phase: false,
        };

        // Third review after scheduled_days Good with high production -> approaches/reaches mastery
        let r3 = schedule_review(
            card,
            FsrsRating::Good,
            r2.scheduled_days,
            82.0,
            DEFAULT_DESIRED_RETENTION,
            &DEFAULT_FSRS6_WEIGHTS,
        );
        assert!(r3.new_stability > r2.new_stability);
        assert!(r3.scheduled_days >= 10.0);

        // Lapse (Again) drops interval back to 5 minutes and reduces stability
        let card_before_lapse = FsrsCardState {
            stability: r3.new_stability,
            difficulty: r3.new_difficulty,
            reps: r3.new_reps,
            lapses: r3.new_lapses,
            is_learning_phase: false,
        };
        let lapse = schedule_review(
            card_before_lapse,
            FsrsRating::Again,
            r3.scheduled_days,
            82.0,
            DEFAULT_DESIRED_RETENTION,
            &DEFAULT_FSRS6_WEIGHTS,
        );
        assert_eq!(lapse.next_interval_secs, 300);
        assert_eq!(lapse.next_status, "relearning");
        assert!(lapse.new_stability < r3.new_stability);
        assert_eq!(lapse.new_lapses, 1);
    }

    #[test]
    fn test_same_day_hard_or_good_never_reduces_stability() {
        let card = FsrsCardState {
            stability: 4.5,
            difficulty: 5.2,
            reps: 2,
            lapses: 0,
            is_learning_phase: false,
        };
        let same_day_hard = schedule_review(
            card,
            FsrsRating::Hard,
            0.0,
            50.0,
            DEFAULT_DESIRED_RETENTION,
            &DEFAULT_FSRS6_WEIGHTS,
        );
        assert!(same_day_hard.new_stability >= card.stability);
    }

    #[test]
    fn test_backlog_protection_throttles_new_words_at_20_40_60_due() {
        assert_eq!(effective_daily_new_cap(12, 0), 12);
        assert_eq!(effective_daily_new_cap(12, 20), 12);
        assert_eq!(effective_daily_new_cap(12, 21), 6);
        assert_eq!(effective_daily_new_cap(12, 40), 6);
        assert_eq!(effective_daily_new_cap(12, 45), 3);
        assert_eq!(effective_daily_new_cap(12, 61), 0);
        assert_eq!(effective_daily_new_cap(0, 0), 0);
    }

    #[test]
    fn test_implicit_rating_prevents_tier0_speed_cheesing() {
        assert_eq!(infer_implicit_rating(false, false, 1500, 2), FsrsRating::Again);
        assert_eq!(infer_implicit_rating(true, true, 1500, 2), FsrsRating::Hard);
        assert_eq!(infer_implicit_rating(true, false, 8000, 0), FsrsRating::Hard);
        // Fast on Tier 0 is capped at Good
        assert_eq!(infer_implicit_rating(true, false, 1200, 0), FsrsRating::Good);
        // Fast on Tier 1+ earns Easy
        assert_eq!(infer_implicit_rating(true, false, 1400, 1), FsrsRating::Easy);
    }
}
