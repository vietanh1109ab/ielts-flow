use crate::learning::question_engine::ReviewQuestionDto;
use crate::learning::review_scheduler::ReviewTriggerTracker;
use crate::overlay::config::AppSettings;

#[derive(Debug, Default, Clone)]
pub struct OverlayRuntimeState {
    pub interactive_mode: bool,
    pub interactive_generation: u64,
    pub temporarily_hidden: bool,
    pub hidden_until_epoch: Option<i64>,
    pub hide_generation: u64,
    pub smart_hide_vocab: bool,
    pub smart_hide_review: bool,
    pub smart_hide_reason: Option<String>,
    pub current_word_index: usize,
    pub current_word_id: i64,
    pub current_word_shown_epoch: i64,
    pub word_history: Vec<i64>,
    pub word_history_pos: usize,
    pub rotation_step: usize,
    pub daily_progress_count: usize,
    pub daily_progress_target: usize,
    pub review_visible: bool,
    pub review_generation: u64,
    pub review_feedback_pending: bool,
    pub review_word_index: usize,
    pub active_review_question: Option<ReviewQuestionDto>,
    pub typing_focus_active: bool,
    pub typing_prev_hwnd: Option<isize>,
    pub review_tracker: ReviewTriggerTracker,
    pub hotkey_warnings: Vec<String>,
}

impl OverlayRuntimeState {
    pub fn new() -> Self {
        Self {
            current_word_id: 1,
            daily_progress_count: 0,
            daily_progress_target: 12,
            review_word_index: 0,
            ..Self::default()
        }
    }

    pub fn can_move_or_resize(&self, is_vocab: bool, settings: &AppSettings) -> bool {
        if !self.interactive_mode {
            return false;
        }
        if is_vocab {
            !settings.vocab_overlay.position_locked
        } else {
            !settings.review_overlay.position_locked
        }
    }

    pub fn toggle_interactive(&mut self) -> (bool, u64) {
        self.interactive_mode = !self.interactive_mode;
        self.interactive_generation = self.interactive_generation.wrapping_add(1);
        (self.interactive_mode, self.interactive_generation)
    }

    pub fn refresh_interactive_generation(&mut self) -> Option<u64> {
        if !self.interactive_mode {
            return None;
        }
        self.interactive_generation = self.interactive_generation.wrapping_add(1);
        Some(self.interactive_generation)
    }

    pub fn expire_interactive_if_current(&mut self, gen_token: u64) -> bool {
        if self.interactive_mode && self.interactive_generation == gen_token {
            self.interactive_mode = false;
            true
        } else {
            false
        }
    }

    pub fn start_temporary_hide(&mut self, duration_sec: Option<i64>, now_epoch: i64) -> u64 {
        self.temporarily_hidden = true;
        self.hidden_until_epoch = duration_sec.map(|s| now_epoch + s.max(1));
        self.hide_generation = self.hide_generation.wrapping_add(1);
        self.hide_generation
    }

    pub fn restore_from_hide(&mut self, now_epoch: i64) -> u64 {
        self.temporarily_hidden = false;
        self.hidden_until_epoch = None;
        self.current_word_shown_epoch = now_epoch;
        self.hide_generation = self.hide_generation.wrapping_add(1);
        self.hide_generation
    }

    pub fn restore_if_hide_generation_matches(&mut self, gen_token: u64, now_epoch: i64) -> bool {
        if self.temporarily_hidden && self.hide_generation == gen_token {
            self.temporarily_hidden = false;
            self.hidden_until_epoch = None;
            self.current_word_shown_epoch = now_epoch;
            true
        } else {
            false
        }
    }

    pub fn step_word(&mut self, delta: i32, total_words: usize) {
        if total_words == 0 {
            self.current_word_index = 0;
            return;
        }
        let len = total_words as isize;
        let next = (self.current_word_index as isize + delta as isize).rem_euclid(len);
        self.current_word_index = next as usize;
    }

    pub fn set_initial_word(&mut self, word_id: i64, now_epoch: i64) {
        self.current_word_id = word_id;
        self.current_word_shown_epoch = now_epoch;
        self.word_history.clear();
        self.word_history.push(word_id);
        self.word_history_pos = 0;
    }

    pub fn push_next_word(&mut self, word_id: i64, now_epoch: i64) {
        if self.word_history.is_empty() {
            self.set_initial_word(word_id, now_epoch);
            return;
        }
        // Truncate any forward history if user had stepped back earlier
        if self.word_history_pos + 1 < self.word_history.len() {
            self.word_history.truncate(self.word_history_pos + 1);
        }
        self.word_history.push(word_id);
        const MAX_HISTORY: usize = 50;
        if self.word_history.len() > MAX_HISTORY {
            let overflow = self.word_history.len() - MAX_HISTORY;
            self.word_history.drain(0..overflow);
        }
        self.word_history_pos = self.word_history.len() - 1;
        self.current_word_id = word_id;
        self.current_word_shown_epoch = now_epoch;
        self.rotation_step = self.rotation_step.wrapping_add(1);
    }

    pub fn step_history_back(&mut self, now_epoch: i64) -> bool {
        if self.word_history_pos > 0 && self.word_history_pos < self.word_history.len() {
            self.word_history_pos -= 1;
            self.current_word_id = self.word_history[self.word_history_pos];
            self.current_word_shown_epoch = now_epoch;
            true
        } else {
            false
        }
    }

    pub fn step_history_forward_cached(&mut self, now_epoch: i64) -> bool {
        if self.word_history_pos + 1 < self.word_history.len() {
            self.word_history_pos += 1;
            self.current_word_id = self.word_history[self.word_history_pos];
            self.current_word_shown_epoch = now_epoch;
            true
        } else {
            false
        }
    }

    pub fn recent_word_ids(&self, max_count: usize) -> Vec<i64> {
        let len = self.word_history.len();
        let start = len.saturating_sub(max_count);
        self.word_history[start..].to_vec()
    }

    pub fn open_review_session(&mut self, question: ReviewQuestionDto) -> (u64, Option<isize>) {
        self.review_visible = true;
        self.review_feedback_pending = false;
        self.active_review_question = Some(question);
        self.typing_focus_active = false;
        let stale_prev = self.typing_prev_hwnd.take();
        self.review_generation = self.review_generation.wrapping_add(1);
        self.review_tracker.on_review_shown_or_finished();
        (self.review_generation, stale_prev)
    }

    pub fn close_review_session(&mut self, advance_step: bool) -> Option<isize> {
        self.review_visible = false;
        self.review_feedback_pending = false;
        self.active_review_question = None;
        self.typing_focus_active = false;
        self.review_generation = self.review_generation.wrapping_add(1);
        if advance_step {
            self.review_word_index = self.review_word_index.wrapping_add(1);
        }
        self.typing_prev_hwnd.take()
    }

    pub fn begin_review_feedback_hold(&mut self) -> (u64, Option<isize>) {
        self.review_feedback_pending = true;
        self.typing_focus_active = false;
        self.review_generation = self.review_generation.wrapping_add(1);
        self.review_tracker.on_review_shown_or_finished();
        (self.review_generation, self.typing_prev_hwnd.take())
    }

    pub fn finish_review_feedback_if_current(&mut self, gen_token: u64) -> bool {
        if self.review_visible && self.review_feedback_pending && self.review_generation == gen_token
        {
            let _ = self.close_review_session(true);
            true
        } else {
            false
        }
    }

    pub fn auto_dismiss_review_if_current(&mut self, gen_token: u64) -> (bool, Option<isize>) {
        // Never auto-dismiss while actively typing or while displaying post-commit feedback!
        if self.review_visible
            && !self.typing_focus_active
            && !self.review_feedback_pending
            && self.review_generation == gen_token
        {
            let prev = self.close_review_session(false);
            (true, prev)
        } else {
            (false, None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_position_lock_and_click_through_reject_move_resize() {
        let mut state = OverlayRuntimeState::new();
        let mut settings = AppSettings::default();

        assert!(!state.can_move_or_resize(true, &settings));

        let (on, _) = state.toggle_interactive();
        assert!(on);
        assert!(state.can_move_or_resize(true, &settings));

        settings.vocab_overlay.position_locked = true;
        assert!(!state.can_move_or_resize(true, &settings));
        assert!(state.can_move_or_resize(false, &settings));
    }

    #[test]
    fn test_timed_hide_generation_cancels_stale_restore() {
        let mut state = OverlayRuntimeState::new();
        let gen1 = state.start_temporary_hide(Some(900), 1000);
        assert!(state.temporarily_hidden);
        assert_eq!(state.hidden_until_epoch, Some(1900));

        state.restore_from_hide(1100);
        assert!(!state.temporarily_hidden);
        assert_eq!(state.hidden_until_epoch, None);
        assert_eq!(state.current_word_shown_epoch, 1100);

        let gen2 = state.start_temporary_hide(None, 1200);
        assert!(gen2 > gen1);
        assert!(state.temporarily_hidden);

        assert!(!state.restore_if_hide_generation_matches(gen1, 1300));
        assert!(state.temporarily_hidden);

        assert!(state.restore_if_hide_generation_matches(gen2, 1400));
        assert!(!state.temporarily_hidden);
        assert_eq!(state.current_word_shown_epoch, 1400);
    }

    #[test]
    fn test_step_word_wraps_both_directions() {
        let mut state = OverlayRuntimeState::new();
        state.step_word(-1, 5);
        assert_eq!(state.current_word_index, 4);
        state.step_word(1, 5);
        assert_eq!(state.current_word_index, 0);
        state.step_word(2, 5);
        assert_eq!(state.current_word_index, 2);
    }

    #[test]
    fn test_refresh_interactive_deadline_invalidates_previous_timer() {
        let mut state = OverlayRuntimeState::new();
        let (on, gen1) = state.toggle_interactive();
        assert!(on);
        let gen2 = state
            .refresh_interactive_generation()
            .expect("should return new generation when interactive");
        assert!(gen2 > gen1);
        assert!(!state.expire_interactive_if_current(gen1));
        assert!(state.interactive_mode);
        assert!(state.expire_interactive_if_current(gen2));
        assert!(!state.interactive_mode);
        assert!(state.refresh_interactive_generation().is_none());
    }

    #[test]
    fn test_word_history_back_forward_and_truncation() {
        let mut state = OverlayRuntimeState::new();
        state.set_initial_word(10, 100);
        state.push_next_word(20, 200);
        state.push_next_word(30, 300);
        assert_eq!(state.current_word_id, 30);

        assert!(state.step_history_back(310));
        assert_eq!(state.current_word_id, 20);
        assert!(state.step_history_back(320));
        assert_eq!(state.current_word_id, 10);
        assert!(!state.step_history_back(330));
        assert_eq!(state.current_word_id, 10);

        assert!(state.step_history_forward_cached(340));
        assert_eq!(state.current_word_id, 20);

        // Pushing a new word while in the middle truncates forward branch (30)
        state.push_next_word(40, 350);
        assert_eq!(state.word_history, vec![10, 20, 40]);
        assert_eq!(state.current_word_id, 40);
        assert!(!state.step_history_forward_cached(360));
    }
}
