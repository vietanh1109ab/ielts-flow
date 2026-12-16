use rusqlite::{params, Connection, OptionalExtension};

use crate::db::migrations::DbError;
use crate::db::pack_repo::query_eligible_word_ids;
use crate::learning::fsrs_engine::{
    effective_daily_new_cap, schedule_review, FsrsCardState, FsrsRating, FsrsScheduleResult,
    DEFAULT_DESIRED_RETENTION, DEFAULT_FSRS6_WEIGHTS, MASTERY_REQUIRED_CORRECT_QUIZZES,
};
use crate::learning::modes::LearningModeConfig;
use crate::overlay::config::WordCardDto;

/// Minimum passive exposure before an unseen word unlocks into the Active Recall queue.
pub const PRIMING_MIN_EXPOSURES: i64 = 2;
pub const PRIMING_MIN_ACTIVE_MS: i64 = 90_000;
/// Anti-repeat cooldown for Vocabulary Overlay rotation (15 minutes).
pub const OVERLAY_REPEAT_COOLDOWN_SECS: i64 = 900;

#[derive(Debug, Clone)]
pub struct PassiveExposureOutcome {
    pub word_id: i64,
    pub new_status: String,
    pub exposure_count: i64,
    pub active_exposure_ms: i64,
}

#[derive(Debug, Clone)]
pub struct DailyLearningStats {
    pub new_words_today: usize,
    pub effective_new_cap: usize,
    pub due_reviews_count: usize,
    pub reviews_completed_today: usize,
    pub mastered_total: usize,
}

/// Returns the host OS local UTC offset in seconds (e.g. `+25200` for Vietnam UTC+7).
#[cfg(target_os = "windows")]
pub fn local_utc_offset_secs() -> i64 {
    use windows::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
    let mut tzi = TIME_ZONE_INFORMATION::default();
    let mode = unsafe { GetTimeZoneInformation(&mut tzi) };
    // Windows Bias satisfies: UTC = local + bias_minutes => local = UTC - bias_minutes
    let extra = match mode {
        2 => tzi.DaylightBias, // TIME_ZONE_ID_DAYLIGHT
        1 => tzi.StandardBias, // TIME_ZONE_ID_STANDARD
        _ => 0,
    };
    -((tzi.Bias as i64) + (extra as i64)) * 60
}

#[cfg(not(target_os = "windows"))]
pub fn local_utc_offset_secs() -> i64 {
    0
}

/// Formats `YYYY-MM-DD` for `epoch_secs + offset_secs` using Howard Hinnant's civil calendar algorithm.
pub fn epoch_to_ymd_with_offset(epoch_secs: i64, offset_secs: i64) -> String {
    let adjusted = epoch_secs.saturating_add(offset_secs);
    let z = adjusted.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}")
}

/// Formats host local calendar date `YYYY-MM-DD` from UTC epoch seconds.
pub fn epoch_to_ymd(epoch_secs: i64) -> String {
    epoch_to_ymd_with_offset(epoch_secs, local_utc_offset_secs())
}

/// Track 1 (Passive Exposure): Records non-idle viewing time on the Vocabulary Overlay.
/// HARD INVARIANT: NEVER increases FSRS `stability` or marks a word `mastered`.
pub fn record_passive_exposure(
    conn: &Connection,
    word_id: i64,
    active_ms_delta: i64,
    now_epoch: i64,
) -> Result<PassiveExposureOutcome, DbError> {
    record_passive_exposure_gated(conn, word_id, active_ms_delta, true, now_epoch)
}

/// Same as `record_passive_exposure`, with explicit `allow_introduce_new` gate so `ReviewOnly`
/// or backlog-throttled (`cap == 0`) sessions never turn `unseen` words into `priming`.
pub fn record_passive_exposure_gated(
    conn: &Connection,
    word_id: i64,
    active_ms_delta: i64,
    allow_introduce_new: bool,
    now_epoch: i64,
) -> Result<PassiveExposureOutcome, DbError> {
    conn.execute(
        "INSERT OR IGNORE INTO user_word_state (word_id, status) VALUES (?1, 'unseen')",
        [word_id],
    )?;

    let (status, exp_count, active_ms, first_exp): (String, i64, i64, i64) = conn.query_row(
        "SELECT status, exposure_count, active_exposure_ms, first_exposed_epoch
         FROM user_word_state WHERE word_id = ?1",
        [word_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;

    if status == "unseen" && !allow_introduce_new {
        return Ok(PassiveExposureOutcome {
            word_id,
            new_status: status,
            exposure_count: exp_count,
            active_exposure_ms: active_ms,
        });
    }

    let next_exp_count = exp_count + 1;
    let next_active_ms = active_ms + active_ms_delta.max(0);
    let next_first_exp = if first_exp == 0 { now_epoch } else { first_exp };
    let mut introduced_new = false;

    let (next_status, unlock_due) = match status.as_str() {
        "unseen" => {
            introduced_new = true;
            ("priming".to_string(), None)
        }
        "priming" => {
            if next_exp_count >= PRIMING_MIN_EXPOSURES && next_active_ms >= PRIMING_MIN_ACTIVE_MS {
                ("learning".to_string(), Some(now_epoch))
            } else {
                ("priming".to_string(), None)
            }
        }
        other => (other.to_string(), None),
    };

    if let Some(due_epoch) = unlock_due {
        conn.execute(
            "UPDATE user_word_state
             SET status = ?1,
                 exposure_count = ?2,
                 active_exposure_ms = ?3,
                 first_exposed_epoch = ?4,
                 last_exposed_epoch = ?5,
                 due_at_epoch = CASE WHEN due_at_epoch = 0 THEN ?6 ELSE due_at_epoch END,
                 updated_at = datetime('now')
             WHERE word_id = ?7",
            params![
                next_status,
                next_exp_count,
                next_active_ms,
                next_first_exp,
                now_epoch,
                due_epoch,
                word_id
            ],
        )?;
    } else {
        conn.execute(
            "UPDATE user_word_state
             SET status = ?1,
                 exposure_count = ?2,
                 active_exposure_ms = ?3,
                 first_exposed_epoch = ?4,
                 last_exposed_epoch = ?5,
                 updated_at = datetime('now')
             WHERE word_id = ?6",
            params![
                next_status,
                next_exp_count,
                next_active_ms,
                next_first_exp,
                now_epoch,
                word_id
            ],
        )?;
    }

    let ymd = epoch_to_ymd(now_epoch);
    conn.execute(
        "INSERT INTO daily_metrics (date_ymd, new_words_introduced, passive_exposures)
         VALUES (?1, ?2, 1)
         ON CONFLICT(date_ymd) DO UPDATE SET
           new_words_introduced = new_words_introduced + excluded.new_words_introduced,
           passive_exposures = passive_exposures + 1",
        params![ymd, if introduced_new { 1 } else { 0 }],
    )?;

    Ok(PassiveExposureOutcome {
        word_id,
        new_status: next_status,
        exposure_count: next_exp_count,
        active_exposure_ms: next_active_ms,
    })
}

/// Track 2 (Active Recall): Applies FSRS-6 update, logs review history, updates recognition vs
/// production scores and per-question-type weakness stats.
pub fn record_active_review(
    conn: &Connection,
    word_id: i64,
    question_type: &str,
    source_surface: &str,
    rating: FsrsRating,
    response_ms: i64,
    used_hint: bool,
    now_epoch: i64,
) -> Result<FsrsScheduleResult, DbError> {
    conn.execute(
        "INSERT OR IGNORE INTO user_word_state (word_id, status) VALUES (?1, 'learning')",
        [word_id],
    )?;

    let (status, stability, difficulty, reps, lapses, last_rev, recog, prod, quiz_correct): (
        String,
        f64,
        f64,
        i64,
        i64,
        i64,
        f64,
        f64,
        i64,
    ) = conn.query_row(
        "SELECT status, stability, difficulty, reps, lapses, last_review_epoch,
                recognition_score, production_score, COALESCE(quiz_correct_count, 0)
         FROM user_word_state WHERE word_id = ?1",
        [word_id],
        |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
            ))
        },
    )?;

    let is_correct = rating != FsrsRating::Again;
    // Fast-Track Verify: if the user marked "Đã biết" and passes verification, promote to Easy!
    let effective_rating = if status == "fast_track_verify" && rating == FsrsRating::Good {
        FsrsRating::Easy
    } else {
        rating
    };
    let is_production_q = matches!(
        question_type,
        "vi_to_en"
            | "cloze"
            | "collocation"
            | "typing"
            | "sentence_cloze"
            | "collocation_match"
            | "typing_recall"
    );

    let delta = match effective_rating {
        FsrsRating::Again => -18.0,
        FsrsRating::Hard => 8.0,
        FsrsRating::Good => 18.0,
        FsrsRating::Easy => 26.0,
    };

    let next_recog = if !is_production_q {
        (recog + delta).clamp(0.0, 100.0)
    } else {
        (recog + delta * 0.5).clamp(0.0, 100.0)
    };
    let next_prod = if is_production_q {
        (prod + delta).clamp(0.0, 100.0)
    } else {
        (prod + delta * 0.25).clamp(0.0, 100.0)
    };

    let elapsed_days = if last_rev > 0 {
        ((now_epoch - last_rev).max(0) as f64) / 86_400.0
    } else {
        0.0
    };

    let card = FsrsCardState {
        stability,
        difficulty,
        reps: reps.max(0) as u32,
        lapses: lapses.max(0) as u32,
        is_learning_phase: matches!(
            status.as_str(),
            "unseen" | "priming" | "learning" | "relearning" | "fast_track_verify"
        ),
    };

    let mut result = schedule_review(
        card,
        effective_rating,
        elapsed_days,
        next_prod,
        DEFAULT_DESIRED_RETENTION,
        &DEFAULT_FSRS6_WEIGHTS,
    );

    // Strict 3-correct-quiz mastery rule:
    //   - Correct answer increments `quiz_correct_count`; once >= 3, word becomes `mastered`!
    //   - Fewer than 3 correct quiz answers NEVER counts as `mastered` (stays `learning` / `reviewing`).
    //   - Wrong answer on an already-mastered word drops it back to `relearning` and resets count to 0.
    let next_quiz_correct: i64 = if is_correct {
        quiz_correct.max(0) + 1
    } else if status == "mastered" {
        0
    } else {
        quiz_correct.clamp(0, (MASTERY_REQUIRED_CORRECT_QUIZZES as i64) - 1)
    };

    if is_correct {
        if next_quiz_correct >= MASTERY_REQUIRED_CORRECT_QUIZZES as i64 {
            result.next_status = "mastered";
            // Ensure mastered cards have at least a 7-day spacing floor so they naturally appear less often
            if result.next_interval_secs < 7 * 86_400 {
                result.next_interval_secs = 7 * 86_400;
                result.scheduled_days = 7.0;
            }
            result.new_stability = result.new_stability.max(7.0);
        } else if result.next_status == "mastered" {
            result.next_status = "reviewing";
        }
    }
    result.quiz_correct_count = next_quiz_correct.max(0) as u32;

    let next_due = now_epoch + result.next_interval_secs;
    let became_mastered = status != "mastered" && result.next_status == "mastered";

    conn.execute(
        "UPDATE user_word_state
         SET status = ?1,
             stability = ?2,
             difficulty = ?3,
             reps = ?4,
             lapses = ?5,
             due_at_epoch = ?6,
             last_review_epoch = ?7,
             recognition_score = ?8,
             production_score = ?9,
             quiz_correct_count = ?10,
             updated_at = datetime('now')
         WHERE word_id = ?11",
        params![
            result.next_status,
            result.new_stability,
            result.new_difficulty,
            result.new_reps as i64,
            result.new_lapses as i64,
            next_due,
            now_epoch,
            next_recog,
            next_prod,
            next_quiz_correct,
            word_id,
        ],
    )?;

    conn.execute(
        "INSERT INTO review_logs (
            word_id, source_surface, question_type, rating, is_correct, response_ms,
            used_hint, prev_stability, new_stability, prev_difficulty, new_difficulty,
            scheduled_days, reviewed_at_epoch
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            word_id,
            source_surface,
            question_type,
            effective_rating as i64,
            if is_correct { 1 } else { 0 },
            response_ms.max(0),
            if used_hint { 1 } else { 0 },
            stability,
            result.new_stability,
            difficulty,
            result.new_difficulty,
            result.scheduled_days,
            now_epoch,
        ],
    )?;

    conn.execute(
        "INSERT INTO word_question_stats (word_id, question_type, attempts, correct, avg_response_ms, last_wrong_epoch)
         VALUES (?1, ?2, 1, ?3, ?4, ?5)
         ON CONFLICT(word_id, question_type) DO UPDATE SET
           attempts = attempts + 1,
           correct = correct + excluded.correct,
           avg_response_ms = ((avg_response_ms * attempts) + excluded.avg_response_ms) / (attempts + 1),
           last_wrong_epoch = CASE WHEN excluded.correct = 0 THEN excluded.last_wrong_epoch ELSE last_wrong_epoch END",
        params![
            word_id,
            question_type,
            if is_correct { 1 } else { 0 },
            response_ms.max(0),
            if is_correct { 0 } else { now_epoch },
        ],
    )?;

    let ymd = epoch_to_ymd(now_epoch);
    conn.execute(
        "INSERT INTO daily_metrics (date_ymd, reviews_completed, reviews_correct, words_mastered_delta)
         VALUES (?1, 1, ?2, ?3)
         ON CONFLICT(date_ymd) DO UPDATE SET
           reviews_completed = reviews_completed + 1,
           reviews_correct = reviews_correct + excluded.reviews_correct,
           words_mastered_delta = words_mastered_delta + excluded.words_mastered_delta",
        params![
            ymd,
            if is_correct { 1 } else { 0 },
            if became_mastered { 1 } else { 0 }
        ],
    )?;

    Ok(result)
}

/// Marks a word clicked as "Đã biết" on Vocab Overlay for a quick single verification check
/// instead of blindly faking mastery. Never downgrades already `mastered`, `known`, or
/// well-established `reviewing` cards scheduled in the future.
pub fn mark_fast_track_verify(
    conn: &Connection,
    word_id: i64,
    now_epoch: i64,
) -> Result<(), DbError> {
    let existing: Option<(String, i64, i64)> = conn
        .query_row(
            "SELECT status, reps, due_at_epoch FROM user_word_state WHERE word_id = ?1",
            [word_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    if let Some((status, reps, due_at)) = existing {
        if status == "mastered"
            || status == "known"
            || (status == "reviewing" && reps >= 2 && due_at > now_epoch)
        {
            return Ok(());
        }
    }

    conn.execute(
        "INSERT INTO user_word_state (word_id, status, due_at_epoch, updated_at)
         VALUES (?1, 'fast_track_verify', ?2, datetime('now'))
         ON CONFLICT(word_id) DO UPDATE SET
           status = 'fast_track_verify',
           due_at_epoch = excluded.due_at_epoch,
           updated_at = datetime('now')",
        params![word_id, now_epoch],
    )?;
    Ok(())
}

/// Marks a word clicked as "Chưa rõ" on Vocab Overlay so it becomes immediately due for active learning.
pub fn mark_needs_learning(
    conn: &Connection,
    word_id: i64,
    now_epoch: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO user_word_state (word_id, status, due_at_epoch, updated_at)
         VALUES (?1, 'learning', ?2, datetime('now'))
         ON CONFLICT(word_id) DO UPDATE SET
           status = 'learning',
           due_at_epoch = excluded.due_at_epoch,
           updated_at = datetime('now')",
        params![word_id, now_epoch],
    )?;
    Ok(())
}

pub fn total_word_count(conn: &Connection) -> Result<usize, DbError> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0))?;
    Ok(count.max(0) as usize)
}

/// Persists active non-idle computer seconds into `daily_metrics.active_study_seconds`.
pub fn add_daily_active_computer_secs(
    conn: &Connection,
    secs_delta: i64,
    now_epoch: i64,
) -> Result<(), DbError> {
    if secs_delta <= 0 {
        return Ok(());
    }
    let ymd = epoch_to_ymd(now_epoch);
    conn.execute(
        "INSERT INTO daily_metrics (date_ymd, active_study_seconds)
         VALUES (?1, ?2)
         ON CONFLICT(date_ymd) DO UPDATE SET
           active_study_seconds = active_study_seconds + excluded.active_study_seconds",
        params![ymd, secs_delta],
    )?;
    Ok(())
}

/// Returns true if the active Mode & enabled Packs contain at least one genuinely due
/// active-recall item (or an unlocked `learning` item ready for its first check).
/// Strictly respects FSRS `due_at_epoch` and NEVER quizzes un-primed `priming` words.
pub fn has_review_candidate(
    conn: &Connection,
    mode: &LearningModeConfig,
    now_epoch: i64,
) -> Result<bool, DbError> {
    let eligible = query_eligible_word_ids(conn, mode)?;
    if eligible.is_empty() {
        return Ok(false);
    }
    let eligible_set: std::collections::HashSet<i64> =
        eligible.iter().map(|(id, _)| *id).collect();
    let mut stmt = conn.prepare(
        "SELECT word_id FROM user_word_state
         WHERE is_ignored = 0
           AND (
             (status IN ('fast_track_verify', 'relearning', 'learning', 'reviewing')
              AND due_at_epoch > 0 AND due_at_epoch <= ?1)
             OR (status = 'learning' AND due_at_epoch = 0)
           )",
    )?;
    let mut rows = stmt.query([now_epoch])?;
    while let Some(row) = rows.next()? {
        let wid: i64 = row.get(0)?;
        if eligible_set.contains(&wid) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Picks the next best review target word and 2 same-category distractors for Review Overlay,
/// strictly respecting the active `LearningModeConfig` (ContentFocus, Stages, Topics, Packs).
pub fn pick_review_target_with_distractors(
    conn: &Connection,
    mode: &LearningModeConfig,
    review_step: usize,
    now_epoch: i64,
) -> Result<Option<(WordCardDto, Vec<String>)>, DbError> {
    let eligible = query_eligible_word_ids(conn, mode)?;
    if eligible.is_empty() {
        return Ok(None);
    }
    let eligible_set: std::collections::HashSet<i64> =
        eligible.iter().map(|(id, _)| *id).collect();

    // 1. Prioritize genuinely due active-recall items within active Mode & enabled Packs
    let due_id: Option<i64> = {
        let mut stmt = conn.prepare(
            "SELECT u.word_id
             FROM user_word_state u
             WHERE u.is_ignored = 0
               AND u.status IN ('fast_track_verify', 'relearning', 'learning', 'reviewing')
               AND u.due_at_epoch > 0 AND u.due_at_epoch <= ?1
             ORDER BY
               CASE u.status
                 WHEN 'fast_track_verify' THEN 0
                 WHEN 'relearning' THEN 1
                 WHEN 'learning' THEN 2
                 ELSE 3
               END ASC,
               u.due_at_epoch ASC",
        )?;
        let mut rows = stmt.query([now_epoch])?;
        let mut found = None;
        while let Some(row) = rows.next()? {
            let wid: i64 = row.get(0)?;
            if eligible_set.contains(&wid) {
                found = Some(wid);
                break;
            }
        }
        found
    };

    let target_id = if let Some(id) = due_id {
        Some(id)
    } else {
        // 2. Otherwise pick deterministically from seen/priming/learning/reviewing items inside eligible_set
        let seen_candidates: Vec<i64> = {
            let mut stmt = conn.prepare(
                "SELECT u.word_id
                 FROM user_word_state u
                 WHERE u.is_ignored = 0
                   AND u.status IN ('priming', 'learning', 'relearning', 'reviewing')
                 ORDER BY u.last_exposed_epoch DESC, u.word_id ASC",
            )?;
            let out = stmt
                .query_map([], |r| r.get::<_, i64>(0))?
                .filter_map(|r| r.ok())
                .filter(|wid| eligible_set.contains(wid))
                .collect();
            out
        };
        if !seen_candidates.is_empty() {
            Some(seen_candidates[review_step % seen_candidates.len()])
        } else {
            // 3. Fallback to eligible deck item
            Some(eligible[review_step % eligible.len()].0)
        }
    };

    let Some(tid) = target_id else {
        return Ok(None);
    };
    let Some(target) = load_word_card_by_id(conn, tid)? else {
        return Ok(None);
    };

    // Fetch 2 distractors with the same item_type and distinct Vietnamese meanings
    let mut stmt = conn.prepare(
        "SELECT meaning_vi_short
         FROM words
         WHERE id != ?1
           AND item_type = ?2
           AND LOWER(meaning_vi_short) != LOWER(?3)
         ORDER BY ABS(frequency_rank - (SELECT frequency_rank FROM words WHERE id = ?1)) ASC, id ASC
         LIMIT 12",
    )?;
    let pool: Vec<String> = stmt
        .query_map(params![target.id, target.item_type, target.meaning_vi], |r| {
            r.get(0)
        })?
        .filter_map(|r| r.ok())
        .collect();

    let mut distractors = Vec::with_capacity(2);
    if !pool.is_empty() {
        let start = (target.id.unsigned_abs() as usize + review_step) % pool.len();
        for offset in 0..pool.len() {
            let cand = &pool[(start + offset) % pool.len()];
            if !distractors.iter().any(|d: &String| d.eq_ignore_ascii_case(cand)) {
                distractors.push(cand.clone());
                if distractors.len() == 2 {
                    break;
                }
            }
        }
    }
    while distractors.len() < 2 {
        let fallback = if distractors.is_empty() {
            "Thay thế, đổi mới"
        } else {
            "Phát triển mở rộng"
        };
        distractors.push(fallback.to_string());
    }

    Ok(Some((target, distractors)))
}

pub fn get_daily_stats(
    conn: &Connection,
    mode: &LearningModeConfig,
    now_epoch: i64,
) -> Result<DailyLearningStats, DbError> {
    let ymd = epoch_to_ymd(now_epoch);
    let (new_today, reviews_today): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(new_words_introduced, 0), COALESCE(reviews_completed, 0)
             FROM daily_metrics WHERE date_ymd = ?1",
            [&ymd],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .unwrap_or((0, 0));

    let due_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM user_word_state
         WHERE is_ignored = 0
           AND status IN ('learning', 'relearning', 'reviewing', 'fast_track_verify')
           AND due_at_epoch > 0 AND due_at_epoch <= ?1",
        [now_epoch],
        |r| r.get(0),
    )?;

    let mastered_total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM user_word_state WHERE status = 'mastered' AND COALESCE(quiz_correct_count, 0) >= 3",
        [],
        |r| r.get(0),
    )?;

    let eff_cap = effective_daily_new_cap(mode.base_daily_new_limit(), due_count.max(0) as usize);

    Ok(DailyLearningStats {
        new_words_today: new_today.max(0) as usize,
        effective_new_cap: eff_cap,
        due_reviews_count: due_count.max(0) as usize,
        reviews_completed_today: reviews_today.max(0) as usize,
        mastered_total: mastered_total.max(0) as usize,
    })
}

pub fn load_word_card_by_id(conn: &Connection, word_id: i64) -> Result<Option<WordCardDto>, DbError> {
    conn.query_row(
        "SELECT w.id, w.lemma, w.pos, w.item_type, w.ipa_uk, w.ipa_us,
                w.meaning_vi_short, w.example_en, w.example_vi, w.collocation,
                w.stage, w.cefr_ref, w.topic,
                COALESCE(u.is_favorite, 0), COALESCE(u.status, 'unseen'),
                COALESCE(u.quiz_correct_count, 0)
         FROM words w
         LEFT JOIN user_word_state u ON u.word_id = w.id
         WHERE w.id = ?1",
        [word_id],
        |r| {
            Ok(WordCardDto {
                id: r.get(0)?,
                lemma: r.get(1)?,
                pos: r.get(2)?,
                item_type: r.get(3)?,
                ipa_uk: r.get(4)?,
                ipa_us: r.get(5)?,
                meaning_vi: r.get(6)?,
                example_en: r.get(7)?,
                example_vi: r.get(8)?,
                collocation: r.get(9)?,
                stage: r.get(10)?,
                cefr_ref: r.get(11)?,
                topic: r.get(12)?,
                is_favorite: r.get::<_, i64>(13)? != 0,
                status: r.get(14)?,
                quiz_correct_count: r.get::<_, i64>(15)?.max(0) as u32,
            })
        },
    )
    .optional()
    .map_err(DbError::from)
}

/// Weighted Ambient Rotation for Vocabulary Overlay:
///   - ~45% Priming / New words (throttled by Backlog Protection & ContentFocusMode ratio)
///   - ~35% Struggling / Due Soon / Lapsed words (gentle warm-up reinforcement)
///   - ~20% Mastered / Reviewing refresh (maintains recall & breaks banner blindness)
/// Respects a 15-minute anti-repeat cooldown whenever alternative candidates exist.
pub fn pick_next_ambient_word(
    conn: &Connection,
    mode: &LearningModeConfig,
    rotation_step: usize,
    recent_word_ids: &[i64],
    now_epoch: i64,
) -> Result<Option<WordCardDto>, DbError> {
    let eligible = query_eligible_word_ids(conn, mode)?;
    if eligible.is_empty() {
        return Ok(None);
    }

    let stats = get_daily_stats(conn, mode, now_epoch)?;
    let can_introduce_new = stats.new_words_today < stats.effective_new_cap;

    // 10-slot deterministic weighted cycle: 45% priming/new (slots 0,2,5,7,9), 35% due/learning (1,4,6), 20% refresh (3,8)
    let slot = rotation_step % 10;
    let preferred_bucket = match slot {
        0 | 2 | 5 | 7 | 9 => "priming_or_new",
        1 | 4 | 6 => "due_or_struggling",
        _ => "refresh",
    };

    // In MixedIelts mode, alternate target item class ~60% word / ~40% phrase (steps 1, 3, 6, 8 prefer phrases)
    let prefer_phrase = match mode.content_focus {
        crate::learning::modes::ContentFocusMode::PhrasesAndChunks => true,
        crate::learning::modes::ContentFocusMode::WordsOnly => false,
        crate::learning::modes::ContentFocusMode::MixedIelts => matches!(slot, 1 | 3 | 6 | 8),
    };

    let cooldown_cutoff = now_epoch - OVERLAY_REPEAT_COOLDOWN_SECS;

    // Score candidates in Rust over eligible IDs (fast for 3,645 rows: < 1.5ms!)
    let mut state_map = std::collections::HashMap::<i64, (String, i64, i64, i64)>::new();
    {
        let mut stmt = conn.prepare(
            "SELECT word_id, status, due_at_epoch, lapses, last_exposed_epoch FROM user_word_state",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })?;
        for row in rows {
            let (wid, st, due, lapses, last_exp) = row?;
            state_map.insert(wid, (st, due, lapses, last_exp));
        }
    }

    // Intersect recent_word_ids with eligible so unrelated history from a previous mode
    // never disables anti-repeat exclusion inside a smaller deck!
    let eligible_set: std::collections::HashSet<i64> =
        eligible.iter().map(|(id, _)| *id).collect();
    let eligible_recent: std::collections::HashSet<i64> = recent_word_ids
        .iter()
        .copied()
        .filter(|id| eligible_set.contains(id))
        .collect();
    let avoid_recent = eligible.len() > eligible_recent.len();

    let mut best_id: Option<i64> = None;
    let mut best_score: i64 = i64::MIN;

    for (idx, (wid, item_type)) in eligible.iter().enumerate() {
        if avoid_recent && eligible_recent.contains(wid) {
            continue;
        }
        let (st, due, lapses, last_exp) = state_map
            .get(wid)
            .cloned()
            .unwrap_or_else(|| ("unseen".to_string(), 0, 0, 0));

        if st == "unseen" && !can_introduce_new {
            continue;
        }

        let mut score: i64 = 0;

        // Bucket affinity
        match preferred_bucket {
            "priming_or_new" => {
                if st == "priming" {
                    score += 500;
                } else if st == "unseen" {
                    score += 420;
                } else if st == "learning" {
                    score += 220;
                }
            }
            "due_or_struggling" => {
                if st == "relearning" || lapses > 0 {
                    score += 520 + lapses * 25;
                } else if due > 0 && due <= now_epoch + 3600 {
                    score += 460;
                } else if st == "learning" || st == "priming" {
                    score += 300;
                } else if st == "unseen" {
                    score += 180;
                }
            }
            _ => {
                if st == "mastered" || st == "reviewing" {
                    score += 480;
                } else if st == "learning" || st == "priming" {
                    score += 260;
                } else if st == "unseen" {
                    score += 200;
                }
            }
        }

        // Content focus (60% word / 40% phrase balance in Mixed mode)
        let is_phrase = item_type != "word";
        if is_phrase == prefer_phrase {
            score += 140;
        }

        // Anti-repeat cooldown penalty
        if last_exp > cooldown_cutoff {
            score -= 600;
        } else if last_exp == 0 {
            score += 40;
        }

        // Mild frequency preference (earlier rows are higher frequency)
        score -= (idx as i64) / 25;

        if score > best_score {
            best_score = score;
            best_id = Some(*wid);
        }
    }

    // Fallback if backlog blocked all unseen words and no learned words existed yet
    let chosen = best_id.unwrap_or(eligible[0].0);
    load_word_card_by_id(conn, chosen)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::db::seed_loader::ensure_core_dataset_seeded;

    #[test]
    fn test_passive_exposure_only_primes_and_never_raises_fsrs_stability() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let wid: i64 = conn
            .query_row(
                "SELECT word_id FROM user_word_state WHERE status = 'unseen' LIMIT 1",
                [],
                |r| r.get(0),
            )
            .expect("unseen word");

        // Exposure 1 -> moves unseen -> priming
        let out1 = record_passive_exposure(&conn, wid, 45_000, 1_700_000_000).expect("exp 1");
        assert_eq!(out1.new_status, "priming");

        // Exposure 2 (>= 90s total) -> moves priming -> learning (unlocked for Review!)
        let out2 = record_passive_exposure(&conn, wid, 50_000, 1_700_000_600).expect("exp 2");
        assert_eq!(out2.new_status, "learning");

        // 20 more passive exposures MUST NEVER increase FSRS stability or mark mastered!
        for i in 0..20 {
            let out = record_passive_exposure(&conn, wid, 60_000, 1_700_001_000 + i * 1000)
                .expect("repeat exp");
            assert_eq!(out.new_status, "learning");
        }

        let (status, stability, reps): (String, f64, i64) = conn
            .query_row(
                "SELECT status, stability, reps FROM user_word_state WHERE word_id = ?1",
                [wid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .expect("check state");
        assert_eq!(status, "learning");
        assert_eq!(stability, 0.0);
        assert_eq!(reps, 0);
    }

    #[test]
    fn test_active_review_updates_fsrs_logs_and_question_stats() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");

        let now = 1_765_000_000;
        let res = record_active_review(&conn, 1, "collocation", "review_overlay", FsrsRating::Good, 3100, false, now)
            .expect("active review");
        assert!(res.new_stability > 0.0);
        assert_eq!(res.next_status, "reviewing");

        let logs: i64 = conn
            .query_row("SELECT COUNT(*) FROM review_logs WHERE word_id = 1", [], |r| r.get(0))
            .expect("count logs");
        assert_eq!(logs, 1);

        let (attempts, correct): (i64, i64) = conn
            .query_row(
                "SELECT attempts, correct FROM word_question_stats WHERE word_id = 1 AND question_type = 'collocation'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .expect("q stats");
        assert_eq!((attempts, correct), (1, 1));
    }

    #[test]
    fn test_weighted_overlay_rotation_respects_cooldown_and_mixed_ratio() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let mode = LearningModeConfig::default();
        let now = 1_765_000_000;
        let mut seen_ids = std::collections::HashSet::new();
        let mut phrase_count = 0usize;
        let mut first_word_id = 0i64;

        // 10 rotations within a 10-minute window (60s apart < 900s cooldown)
        for step in 0..10 {
            let ts = now + step as i64 * 60;
            let picked = pick_next_ambient_word(&conn, &mode, step, &[], ts)
                .expect("pick word")
                .expect("some word");
            if step == 0 {
                first_word_id = picked.id;
            }
            record_passive_exposure(&conn, picked.id, 60_000, ts)
                .expect("record exposure");
            if picked.item_type != "word" {
                phrase_count += 1;
            }
            seen_ids.insert(picked.id);
        }

        // All 10 rotated items strictly inside the 15-minute cooldown window must be distinct!
        assert_eq!(seen_ids.len(), 10);
        // Mixed IELTS mode includes both words and phrases (~40% phrases)
        assert!(phrase_count >= 3 && phrase_count <= 5, "phrase_count={phrase_count}");

        // After cooldown expires (> 900s after step 0), priming word #0 returns for 2nd exposure!
        let after_cooldown = pick_next_ambient_word(&conn, &mode, 0, &[], now + 960)
            .expect("pick after cooldown")
            .expect("some word");
        assert_eq!(after_cooldown.id, first_word_id);
    }

    #[test]
    fn test_local_timezone_midnight_rollover_utc_plus_7() {
        // 2026-12-16 16:59:59 UTC == 2026-12-16 23:59:59 UTC+7
        let before_midnight_vn = 1_797_440_399;
        assert_eq!(
            epoch_to_ymd_with_offset(before_midnight_vn, 7 * 3600),
            "2026-12-16"
        );
        // 1 second later: 2026-12-16 17:00:00 UTC == 2026-12-17 00:00:00 UTC+7
        assert_eq!(
            epoch_to_ymd_with_offset(before_midnight_vn + 1, 7 * 3600),
            "2026-12-17"
        );
    }

    #[test]
    fn test_review_target_strictly_respects_active_content_focus_mode() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        // Even though Phase 1 seed words (single words) are due in user_word_state,
        // PhrasesAndChunks mode MUST return ONLY phrases/collocations/chunks!
        let mut phrases_mode = LearningModeConfig::default();
        phrases_mode.content_focus = crate::learning::modes::ContentFocusMode::PhrasesAndChunks;
        for step in 0..5 {
            let (target, distractors) =
                pick_review_target_with_distractors(&conn, &phrases_mode, step, 1_765_000_000)
                    .expect("pick review")
                    .expect("some phrase");
            assert_ne!(
                target.item_type, "word",
                "PhrasesAndChunks mode must never serve single word {}",
                target.lemma
            );
            assert_eq!(distractors.len(), 2);
        }
    }

    #[test]
    fn test_fast_track_verify_never_downgrades_mastered_and_review_only_never_introduces_unseen() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        // Set word 1 to mastered
        conn.execute(
            "UPDATE user_word_state SET status = 'mastered', stability = 30.0, reps = 5 WHERE word_id = 1",
            [],
        )
        .expect("set mastered");
        mark_fast_track_verify(&conn, 1, 1_765_000_000).expect("fast track on mastered");
        let st: String = conn
            .query_row("SELECT status FROM user_word_state WHERE word_id = 1", [], |r| r.get(0))
            .expect("read status");
        assert_eq!(st, "mastered");

        // Unseen word with allow_introduce_new = false (ReviewOnly / backlog cap 0) MUST stay unseen!
        let unseen_id: i64 = conn
            .query_row(
                "SELECT word_id FROM user_word_state WHERE status = 'unseen' LIMIT 1",
                [],
                |r| r.get(0),
            )
            .expect("unseen word");
        let out = record_passive_exposure_gated(&conn, unseen_id, 90_000, false, 1_765_000_000)
            .expect("gated exposure");
        assert_eq!(out.new_status, "unseen");
        assert_eq!(out.exposure_count, 0);
    }

    #[test]
    fn test_daily_active_study_seconds_and_due_gate_for_review_candidates() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        let now = 1_765_000_000;

        // Regression test for Critical #1: column name MUST match daily_metrics.active_study_seconds
        add_daily_active_computer_secs(&conn, 60, now).expect("add 60s");
        add_daily_active_computer_secs(&conn, 45, now).expect("add 45s");
        let total_secs: i64 = conn
            .query_row(
                "SELECT active_study_seconds FROM daily_metrics WHERE date_ymd = ?1",
                [epoch_to_ymd(now)],
                |r| r.get(0),
            )
            .expect("read active_study_seconds");
        assert_eq!(total_secs, 105);

        // Regression test for Important #8: future-due relearning/priming MUST NOT trigger early!
        conn.execute(
            "UPDATE user_word_state SET status = 'relearning', due_at_epoch = ?1",
            [now + 300],
        )
        .expect("push all to +5m");
        let mode = LearningModeConfig::default();
        assert!(!has_review_candidate(&conn, &mode, now).expect("check before due"));
        assert!(has_review_candidate(&conn, &mode, now + 300).expect("check at due"));
    }

    #[test]
    fn test_mastery_requires_three_correct_quizzes() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        let now = 1_765_000_000;

        // 1st correct quiz -> 1/3, NOT mastered yet!
        let r1 = record_active_review(&conn, 1, "en_to_vi", "review_overlay", FsrsRating::Good, 2000, false, now)
            .expect("1st correct");
        assert_eq!(r1.quiz_correct_count, 1);
        assert_ne!(r1.next_status, "mastered");

        // 2nd correct quiz -> 2/3, still NOT mastered!
        let r2 = record_active_review(&conn, 1, "vi_to_en", "review_overlay", FsrsRating::Easy, 1800, false, now + 86_400)
            .expect("2nd correct");
        assert_eq!(r2.quiz_correct_count, 2);
        assert_ne!(r2.next_status, "mastered");

        // Wrong answer does NOT advance mastery
        let rw = record_active_review(&conn, 1, "en_to_vi", "review_overlay", FsrsRating::Again, 4000, false, now + 90_000)
            .expect("wrong answer");
        assert_eq!(rw.quiz_correct_count, 2);
        assert_eq!(rw.next_status, "relearning");

        // 3rd correct quiz -> 3/3, NOW mastered!
        let r3 = record_active_review(&conn, 1, "en_to_vi", "review_overlay", FsrsRating::Good, 2100, false, now + 100_000)
            .expect("3rd correct");
        assert_eq!(r3.quiz_correct_count, 3);
        assert_eq!(r3.next_status, "mastered");
        let card = load_word_card_by_id(&conn, 1).expect("load").expect("exists");
        assert_eq!(card.status, "mastered");
        assert_eq!(card.quiz_correct_count, 3);

        // Forgetting an already-mastered word drops it back to relearning (0/3)
        let r_forget = record_active_review(&conn, 1, "en_to_vi", "review_overlay", FsrsRating::Again, 4500, false, now + 900_000)
            .expect("forget mastered");
        assert_eq!(r_forget.quiz_correct_count, 0);
        assert_eq!(r_forget.next_status, "relearning");
    }
}
