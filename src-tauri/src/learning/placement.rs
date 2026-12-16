//! Phase 5 — Skippable Computer-Adaptive Placement Test.
//!
//! Honest Calibration Guarantee:
//!   - Estimates working vocabulary comfort across our 4 internal stages
//!     (`foundation`, `intermediate`, `academic`, `advanced`) to avoid wasting time on too-easy
//!     or overwhelming words.
//!   - Explicitly NEVER claims to be an official IELTS exam or predict an official IELTS Band.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::db::migrations::DbError;
use crate::db::pack_repo::sync_builtin_stage_packs;
use crate::learning::modes::LearningModeConfig;
use crate::learning::question_engine::{generate_question_for_word, QuestionType, ReviewQuestionDto};
use crate::learning::scheduler::load_word_card_by_id;

pub const PLACEMENT_STAGES: [&str; 4] = ["foundation", "intermediate", "academic", "advanced"];
pub const PLACEMENT_TOTAL_QUESTIONS: usize = 16;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacementAnswerRecord {
    pub word_id: i64,
    pub stage_idx: usize,
    pub is_correct: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacementQuestionDto {
    pub step_index: usize,
    pub total_questions: usize,
    pub stage_idx: usize,
    pub stage_label: String,
    pub question: ReviewQuestionDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacementSummaryDto {
    pub total_questions: usize,
    pub correct_answers: usize,
    pub estimated_stage: String,
    pub estimated_stage_label: String,
    pub recommended_stages: Vec<String>,
    pub recommended_daily_cap: usize,
    pub skip_foundation_words: bool,
    pub disclaimer: String,
    pub stage_accuracy: Vec<StagePlacementStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagePlacementStat {
    pub stage: String,
    pub asked: usize,
    pub correct: usize,
}

pub fn stage_label(stage: &str) -> &'static str {
    match stage {
        "foundation" => "Stage 1 · Foundation (Nền tảng)",
        "intermediate" => "Stage 2 · Intermediate (Chủ đề IELTS)",
        "academic" => "Stage 3 · Academic (Học thuật)",
        "advanced" => "Stage 4 · Advanced (Nâng cao)",
        _ => "Foundation",
    }
}

/// Adaptive staircase: starts at Intermediate (stage_idx = 1).
/// Moves up 1 stage after a correct answer (capped at 3) and down 1 stage after an incorrect answer (floored at 0).
pub fn next_adaptive_stage_idx(history: &[PlacementAnswerRecord]) -> usize {
    let mut stage: isize = 1; // Start at Intermediate
    for rec in history {
        if rec.is_correct {
            stage = (stage + 1).min(3);
        } else {
            stage = (stage - 1).max(0);
        }
    }
    stage as usize
}

/// Picks the next adaptive Placement question from `words` excluding already-asked `word_id`s.
pub fn build_next_placement_question(
    conn: &Connection,
    history: &[PlacementAnswerRecord],
) -> Result<Option<PlacementQuestionDto>, DbError> {
    if history.len() >= PLACEMENT_TOTAL_QUESTIONS {
        return Ok(None);
    }

    let stage_idx = next_adaptive_stage_idx(history);
    let target_stage = PLACEMENT_STAGES[stage_idx];
    let asked_ids: Vec<i64> = history.iter().map(|h| h.word_id).collect();

    // Pick a crisp single word or common collocation from target stage not yet asked
    let mut stmt = conn.prepare(
        "SELECT id FROM words
         WHERE stage = ?1 AND LENGTH(meaning_vi_short) >= 3
         ORDER BY (id * 2654435761) % 9973 ASC
         LIMIT 60",
    )?;
    let mut candidate_id: Option<i64> = None;
    let rows = stmt.query_map(params![target_stage], |r| r.get::<_, i64>(0))?;
    for id in rows.flatten() {
        if !asked_ids.contains(&id) {
            candidate_id = Some(id);
            break;
        }
    }

    // Fallback to any unasked word if target stage is tiny (e.g. minimal unit test DB)
    if candidate_id.is_none() {
        let mut fb_stmt = conn.prepare("SELECT id FROM words ORDER BY id ASC LIMIT 60")?;
        let fb_rows = fb_stmt.query_map([], |r| r.get::<_, i64>(0))?;
        for id in fb_rows.flatten() {
            if !asked_ids.contains(&id) {
                candidate_id = Some(id);
                break;
            }
        }
    }

    let Some(wid) = candidate_id else {
        return Ok(None);
    };
    let Some(card) = load_word_card_by_id(conn, wid)? else {
        return Ok(None);
    };

    // Alternate EN->VI and VI->EN / Sentence Cloze cleanly for realistic recognition + usage check
    let qtype = match history.len() % 3 {
        0 => QuestionType::EnToVi,
        1 => QuestionType::ViToEn,
        _ => {
            if !card.example_en.trim().is_empty() {
                QuestionType::SentenceCloze
            } else {
                QuestionType::EnToVi
            }
        }
    };
    let question = generate_question_for_word(conn, &card, qtype, history.len())?;

    Ok(Some(PlacementQuestionDto {
        step_index: history.len(),
        total_questions: PLACEMENT_TOTAL_QUESTIONS,
        stage_idx,
        stage_label: stage_label(target_stage).to_string(),
        question,
    }))
}

/// Summarizes placement results honestly without claiming an official IELTS band.
pub fn summarize_placement(history: &[PlacementAnswerRecord]) -> PlacementSummaryDto {
    let total = history.len();
    let correct = history.iter().filter(|h| h.is_correct).count();

    let mut stage_stats = Vec::with_capacity(4);
    for (idx, st) in PLACEMENT_STAGES.iter().enumerate() {
        let asked = history.iter().filter(|h| h.stage_idx == idx).count();
        let ok = history
            .iter()
            .filter(|h| h.stage_idx == idx && h.is_correct)
            .count();
        stage_stats.push(StagePlacementStat {
            stage: (*st).to_string(),
            asked,
            correct: ok,
        });
    }

    // Weighted mastery score across the final half of the staircase (where adaptive algorithm converges)
    let tail_start = total / 2;
    let tail = &history[tail_start..];
    let avg_stage = if tail.is_empty() {
        1.0
    } else {
        let sum: f64 = tail
            .iter()
            .map(|r| {
                if r.is_correct {
                    (r.stage_idx as f64) + 0.45
                } else {
                    (r.stage_idx as f64) - 0.35
                }
            })
            .sum();
        (sum / tail.len() as f64).clamp(0.0, 3.4)
    };

    let (estimated_stage, recommended_stages, recommended_daily_cap, skip_foundation_words) =
        if avg_stage < 0.85 {
            (
                "foundation",
                vec!["foundation".to_string(), "intermediate".to_string()],
                10,
                false,
            )
        } else if avg_stage < 1.85 {
            (
                "intermediate",
                vec![
                    "foundation".to_string(),
                    "intermediate".to_string(),
                    "academic".to_string(),
                ],
                12,
                false,
            )
        } else if avg_stage < 2.65 {
            (
                "academic",
                vec!["intermediate".to_string(), "academic".to_string(), "advanced".to_string()],
                14,
                true,
            )
        } else {
            (
                "advanced",
                vec!["academic".to_string(), "advanced".to_string()],
                15,
                true,
            )
        };

    PlacementSummaryDto {
        total_questions: total,
        correct_answers: correct,
        estimated_stage: estimated_stage.to_string(),
        estimated_stage_label: stage_label(estimated_stage).to_string(),
        recommended_stages,
        recommended_daily_cap,
        skip_foundation_words,
        disclaimer: "Kết quả này chỉ ước lượng mức độ quen thuộc từ vựng trong kho IELTS Flow để cá nhân hóa lộ trình học. Đây KHÔNG phải bài kiểm tra IELTS chính thức và không đại diện cho band điểm IELTS chính thức."
            .to_string(),
        stage_accuracy: stage_stats,
    }
}

/// Persists placement session and optionally applies recommended stages & daily cap.
pub fn record_and_apply_placement(
    conn: &Connection,
    summary: &PlacementSummaryDto,
    apply_recommendation: bool,
    mode: &mut LearningModeConfig,
    now_epoch: i64,
) -> Result<(), DbError> {
    // Strictly whitelist stages and clamp daily cap (never blindly trust IPC DTOs!)
    let mut safe_stages: Vec<String> = summary
        .recommended_stages
        .iter()
        .filter(|s| PLACEMENT_STAGES.contains(&s.as_str()))
        .cloned()
        .collect();
    safe_stages.sort();
    safe_stages.dedup();
    if safe_stages.is_empty() {
        safe_stages = vec!["foundation".to_string(), "intermediate".to_string()];
    }
    let safe_cap = summary.recommended_daily_cap.clamp(1, 50);
    let safe_stage = if PLACEMENT_STAGES.contains(&summary.estimated_stage.as_str()) {
        summary.estimated_stage.as_str()
    } else {
        "intermediate"
    };

    let stages_json = serde_json::to_string(&safe_stages)?;
    conn.execute(
        "INSERT INTO placement_sessions
            (completed_at_epoch, total_questions, correct_answers, estimated_stage,
             recommended_stages_json, recommended_daily_cap, applied)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            now_epoch,
            summary.total_questions as i64,
            summary.correct_answers as i64,
            safe_stage,
            stages_json,
            safe_cap as i64,
            if apply_recommendation { 1 } else { 0 },
        ],
    )?;

    if apply_recommendation {
        mode.active_stages = safe_stages;
        mode.daily_new_override = Some(safe_cap);
        sync_builtin_stage_packs(conn, &mode.active_stages)?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::db::seed_loader::ensure_core_dataset_seeded;

    #[test]
    fn test_adaptive_placement_staircase_and_honest_summary() {
        let conn = Connection::open_in_memory().expect("db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed ielts");

        let mut history = Vec::new();
        for i in 0..PLACEMENT_TOTAL_QUESTIONS {
            let q = build_next_placement_question(&conn, &history)
                .expect("next q")
                .expect("question available");
            assert_eq!(q.step_index, i);
            // Simulate a strong learner answering all correctly -> should climb to advanced (3)
            history.push(PlacementAnswerRecord {
                word_id: q.question.word_id,
                stage_idx: q.stage_idx,
                is_correct: true,
            });
        }
        assert_eq!(next_adaptive_stage_idx(&history), 3);

        let summary = summarize_placement(&history);
        assert_eq!(summary.estimated_stage, "advanced");
        assert!(summary.disclaimer.contains("KHÔNG phải bài kiểm tra IELTS chính thức"));
        assert_eq!(summary.recommended_stages, vec!["academic", "advanced"]);

        // Simulate beginner missing everything -> converges to foundation
        let low_history: Vec<PlacementAnswerRecord> = (0..16)
            .map(|i| PlacementAnswerRecord {
                word_id: i as i64 + 1,
                stage_idx: if i == 0 { 1 } else { 0 },
                is_correct: false,
            })
            .collect();
        let low_sum = summarize_placement(&low_history);
        assert_eq!(low_sum.estimated_stage, "foundation");
        assert!(low_sum.recommended_stages.contains(&"foundation".to_string()));
    }
}
