//! Active Computer Time & Micro-Pause Review Trigger State Machine.
//!
//! Guarantees:
//!   - Counts ONLY genuine active computer usage (freezes when idle >= threshold, hidden, or asleep).
//!   - Suppresses automatic reviews in `StudyIntensity::PassiveOnly`.
//!   - Triggers Review Overlay ONLY during a natural micro-pause (`1.8s <= idle_ms < 45s`)
//!     so the user is never interrupted mid-keystroke.
//!   - Snoozing incurs ZERO FSRS penalty and enforces a quiet snooze window.

pub const MICRO_PAUSE_MIN_MS: u64 = 1_800;
pub const MICRO_PAUSE_MAX_MS: u64 = 45_000;
pub const SLEEP_JUMP_THRESHOLD_SECS: i64 = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReviewTickAction {
    Idle,
    Paused,
    Counting { active_secs: u64 },
    WaitingMicroPause { active_secs: u64 },
    TriggerReview,
}

#[derive(Debug, Clone, Copy)]
pub struct ReviewTickInput {
    pub now_epoch: i64,
    pub idle_ms: u64,
    pub idle_threshold_sec: u32,
    pub review_interval_sec: u64,
    pub review_enabled: bool,
    pub temporarily_hidden: bool,
    pub review_visible: bool,
    pub has_review_candidate: bool,
}

#[derive(Debug, Default, Clone)]
pub struct ReviewTriggerTracker {
    pub active_computer_secs: u64,
    pub snoozed_until_epoch: i64,
    pub last_tick_epoch: i64,
}

impl ReviewTriggerTracker {
    pub fn new(now_epoch: i64) -> Self {
        Self {
            active_computer_secs: 0,
            snoozed_until_epoch: 0,
            last_tick_epoch: now_epoch,
        }
    }

    pub fn on_second_tick(&mut self, input: ReviewTickInput) -> ReviewTickAction {
        let prev = self.last_tick_epoch;
        self.last_tick_epoch = input.now_epoch;

        // Detect Sleep/Wake or clock jump (> 10s between 1s ticks) -> NEVER credit asleep time!
        if prev > 0 {
            let delta = input.now_epoch - prev;
            if delta <= 0 || delta > SLEEP_JUMP_THRESHOLD_SECS {
                return ReviewTickAction::Paused;
            }
        }

        let idle_threshold_ms = (input.idle_threshold_sec.max(15) as u64) * 1000;
        if input.idle_ms >= idle_threshold_ms {
            return ReviewTickAction::Idle;
        }

        if input.temporarily_hidden || input.review_visible || !input.review_enabled {
            return ReviewTickAction::Paused;
        }

        // Count real active computer time even while snoozed? No — keep snooze genuinely quiet!
        if input.now_epoch < self.snoozed_until_epoch {
            return ReviewTickAction::Paused;
        }

        self.active_computer_secs = self.active_computer_secs.saturating_add(1);

        let interval = input.review_interval_sec.max(60);
        if self.active_computer_secs >= interval && input.has_review_candidate {
            if input.idle_ms >= MICRO_PAUSE_MIN_MS && input.idle_ms < MICRO_PAUSE_MAX_MS {
                self.active_computer_secs = 0;
                return ReviewTickAction::TriggerReview;
            }
            return ReviewTickAction::WaitingMicroPause {
                active_secs: self.active_computer_secs,
            };
        }

        ReviewTickAction::Counting {
            active_secs: self.active_computer_secs,
        }
    }

    pub fn snooze(&mut self, snooze_minutes: u32, now_epoch: i64) {
        self.snoozed_until_epoch = now_epoch + (snooze_minutes.max(1) as i64) * 60;
        self.active_computer_secs = 0;
    }

    pub fn on_review_shown_or_finished(&mut self) {
        self.active_computer_secs = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_input(now: i64) -> ReviewTickInput {
        ReviewTickInput {
            now_epoch: now,
            idle_ms: 400,
            idle_threshold_sec: 90,
            review_interval_sec: 120,
            review_enabled: true,
            temporarily_hidden: false,
            review_visible: false,
            has_review_candidate: true,
        }
    }

    #[test]
    fn test_active_time_waits_for_micro_pause_and_freezes_when_idle_or_asleep() {
        let mut t = ReviewTriggerTracker::new(1000);

        // 119 active seconds while user is actively typing (idle_ms = 400ms)
        for s in 1..=119 {
            let act = t.on_second_tick(base_input(1000 + s));
            assert_eq!(act, ReviewTickAction::Counting { active_secs: s as u64 });
        }

        // Idle >= 90s MUST freeze active_computer_secs (not increment or trigger)
        let mut idle_in = base_input(1120);
        idle_in.idle_ms = 95_000;
        assert_eq!(t.on_second_tick(idle_in), ReviewTickAction::Idle);
        assert_eq!(t.active_computer_secs, 119);

        // System Sleep/Wake jump (+3600s) MUST NOT credit asleep time
        assert_eq!(t.on_second_tick(base_input(4720)), ReviewTickAction::Paused);
        assert_eq!(t.active_computer_secs, 119);

        // Second 120 while typing (idle_ms = 300ms < 1800ms) -> waits for micro-pause!
        let mut typing_in = base_input(4721);
        typing_in.idle_ms = 300;
        assert_eq!(
            t.on_second_tick(typing_in),
            ReviewTickAction::WaitingMicroPause { active_secs: 120 }
        );

        // User pauses for 2.1s (2100ms >= 1800ms) -> triggers cleanly & resets counter!
        let mut pause_in = base_input(4722);
        pause_in.idle_ms = 2_100;
        assert_eq!(t.on_second_tick(pause_in), ReviewTickAction::TriggerReview);
        assert_eq!(t.active_computer_secs, 0);
    }

    #[test]
    fn test_passive_only_and_snooze_suppress_review_triggers() {
        let mut t = ReviewTriggerTracker::new(1000);
        t.active_computer_secs = 200;

        // PassiveOnly mode suppresses triggers completely
        let mut passive = base_input(1001);
        passive.review_enabled = false;
        passive.idle_ms = 2_500;
        assert_eq!(t.on_second_tick(passive), ReviewTickAction::Paused);

        // Snooze suppresses for 15 minutes and resets counter with zero penalty
        t.snooze(15, 1001);
        let mut during_snooze = base_input(1002);
        during_snooze.idle_ms = 2_500;
        assert_eq!(t.on_second_tick(during_snooze), ReviewTickAction::Paused);
        assert_eq!(t.active_computer_secs, 0);
    }
}
