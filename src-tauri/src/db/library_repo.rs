//! Phase 4 Control Center Analytics, FTS5 Vocabulary Library CRUD & CSV/JSON Import-Export.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::migrations::DbError;
use crate::db::pack_repo::query_eligible_word_ids;
use crate::db::pack_repo::{import_custom_pack, CustomPackWordInput};
use crate::learning::modes::LearningModeConfig;
use crate::learning::scheduler::{epoch_to_ymd, get_daily_stats};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyMetricPoint {
    pub date_ymd: String,
    pub new_words: usize,
    pub reviews_completed: usize,
    pub reviews_correct: usize,
    pub active_study_seconds: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageProgressPoint {
    pub stage: String,
    pub label: String,
    pub total: usize,
    pub learned: usize,
    pub mastered: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewDashboardDto {
    pub total_deck_size: usize,
    pub new_words_today: usize,
    pub effective_new_cap: usize,
    pub reviews_today: usize,
    pub reviews_correct_today: usize,
    pub accuracy_pct: u32,
    pub mastered_total: usize,
    pub learning_total: usize,
    pub due_count: usize,
    pub struggling_count: usize,
    pub streak_days: usize,
    pub active_study_seconds_today: usize,
    pub daily_history: Vec<DailyMetricPoint>,
    pub stage_breakdown: Vec<StageProgressPoint>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LibrarySearchQuery {
    pub search: String,
    pub stage: String,
    pub topic: String,
    pub item_type: String,
    pub status_filter: String,
    pub limit: usize,
    pub offset: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryWordRow {
    pub id: i64,
    pub lemma: String,
    pub pos: String,
    pub item_type: String,
    pub ipa_uk: String,
    pub ipa_us: String,
    pub meaning_vi: String,
    pub meaning_vi_detail: String,
    pub example_en: String,
    pub example_vi: String,
    pub collocation: String,
    pub stage: String,
    pub cefr_ref: String,
    pub topic: String,
    pub is_custom: bool,
    pub verification_status: String,
    pub is_favorite: bool,
    pub is_ignored: bool,
    pub status: String,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: i64,
    pub lapses: i64,
    pub quiz_correct_count: i64,
    pub recognition_score: f64,
    pub production_score: f64,
    pub due_at_epoch: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySearchResponse {
    pub items: Vec<LibraryWordRow>,
    pub total_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertWordInput {
    pub id: Option<i64>,
    pub lemma: String,
    pub pos: String,
    pub item_type: String,
    pub ipa_uk: String,
    pub ipa_us: String,
    pub meaning_vi: String,
    #[serde(default)]
    pub meaning_vi_detail: String,
    pub example_en: String,
    #[serde(default)]
    pub example_vi: String,
    #[serde(default)]
    pub collocation: String,
    pub stage: String,
    pub cefr_ref: String,
    pub topic: String,
}

pub fn get_overview_dashboard(
    conn: &Connection,
    mode: &LearningModeConfig,
    now_epoch: i64,
) -> Result<OverviewDashboardDto, DbError> {
    let stats = get_daily_stats(conn, mode, now_epoch)?;
    let total_deck_size: i64 = query_eligible_word_ids(conn, mode)
        .map(|v| v.len() as i64)
        .unwrap_or_else(|_| {
            conn.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0))
                .unwrap_or(0)
        });
    let learning_total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM user_word_state WHERE status IN ('priming', 'learning', 'relearning', 'reviewing', 'fast_track_verify')",
        [],
        |r| r.get(0),
    )?;
    let struggling_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM user_word_state
         WHERE is_ignored = 0
           AND (lapses >= 2 OR status = 'relearning' OR (reps >= 2 AND recognition_score < 55.0))",
        [],
        |r| r.get(0),
    )?;

    let today_ymd = epoch_to_ymd(now_epoch);
    let (reviews_correct_today, active_study_seconds_today): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(reviews_correct, 0), COALESCE(active_study_seconds, 0)
             FROM daily_metrics WHERE date_ymd = ?1",
            [&today_ymd],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .unwrap_or((0, 0));

    // Overall accuracy (today if >= 3 reviews, otherwise trailing 14-day accuracy)
    let (acc_tot, acc_ok): (i64, i64) = if stats.reviews_completed_today >= 3 {
        (stats.reviews_completed_today as i64, reviews_correct_today)
    } else {
        conn.query_row(
            "SELECT COALESCE(SUM(reviews_completed), 0), COALESCE(SUM(reviews_correct), 0)
             FROM daily_metrics",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?
    };
    let accuracy_pct = if acc_tot > 0 {
        ((acc_ok.max(0) * 100) / acc_tot).clamp(0, 100) as u32
    } else {
        0
    };

    // Build continuous 14-day history (padded with 0s for missing days)
    let mut history_map = std::collections::HashMap::<String, (usize, usize, usize, usize)>::new();
    {
        let mut stmt = conn.prepare(
            "SELECT date_ymd, new_words_introduced, reviews_completed, reviews_correct, active_study_seconds
             FROM daily_metrics
             ORDER BY date_ymd DESC
             LIMIT 90",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?.max(0) as usize,
                r.get::<_, i64>(2)?.max(0) as usize,
                r.get::<_, i64>(3)?.max(0) as usize,
                r.get::<_, i64>(4)?.max(0) as usize,
            ))
        })?;
        for row in rows.flatten() {
            history_map.insert(row.0, (row.1, row.2, row.3, row.4));
        }
    }

    let mut daily_history = Vec::with_capacity(14);
    for days_ago in (0..14).rev() {
        let ymd = epoch_to_ymd(now_epoch - (days_ago as i64) * 86_400);
        let (nw, rc, rok, secs) = history_map.get(&ymd).copied().unwrap_or((0, 0, 0, 0));
        daily_history.push(DailyMetricPoint {
            date_ymd: ymd,
            new_words: nw,
            reviews_completed: rc,
            reviews_correct: rok,
            active_study_seconds: secs,
        });
    }

    // Compute consecutive streak ending today (or yesterday if user hasn't reviewed yet today)
    let mut streak_days = 0usize;
    let is_active_day = |ymd: &str| -> bool {
        history_map
            .get(ymd)
            .map(|(nw, rc, _, secs)| *nw > 0 || *rc > 0 || *secs >= 60)
            .unwrap_or(false)
    };
    let start_offset = if is_active_day(&today_ymd) { 0 } else { 1 };
    for d in start_offset..90 {
        let ymd = epoch_to_ymd(now_epoch - (d as i64) * 86_400);
        if is_active_day(&ymd) {
            streak_days += 1;
        } else {
            break;
        }
    }

    // 4-stage mastery breakdown
    let stage_defs = [
        ("foundation", "Stage 1 · Foundation"),
        ("intermediate", "Stage 2 · Intermediate"),
        ("academic", "Stage 3 · Academic"),
        ("advanced", "Stage 4 · Advanced"),
    ];
    let mut stage_breakdown = Vec::with_capacity(4);
    for (stage_key, label) in stage_defs {
        let (tot, learned, mastered): (i64, i64, i64) = conn.query_row(
            "SELECT COUNT(*),
                    SUM(CASE WHEN COALESCE(u.status, 'unseen') NOT IN ('unseen') THEN 1 ELSE 0 END),
                    SUM(CASE WHEN COALESCE(u.status, 'unseen') = 'mastered' AND COALESCE(u.quiz_correct_count, 0) >= 3 THEN 1 ELSE 0 END)
             FROM words w
             LEFT JOIN user_word_state u ON u.word_id = w.id
             WHERE w.stage = ?1",
            [stage_key],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, Option<i64>>(1)?.unwrap_or(0),
                    r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                ))
            },
        )?;
        stage_breakdown.push(StageProgressPoint {
            stage: stage_key.to_string(),
            label: label.to_string(),
            total: tot.max(0) as usize,
            learned: learned.max(0) as usize,
            mastered: mastered.max(0) as usize,
        });
    }

    Ok(OverviewDashboardDto {
        total_deck_size: total_deck_size.max(0) as usize,
        new_words_today: stats.new_words_today,
        effective_new_cap: stats.effective_new_cap,
        reviews_today: stats.reviews_completed_today,
        reviews_correct_today: reviews_correct_today.max(0) as usize,
        accuracy_pct,
        mastered_total: stats.mastered_total,
        learning_total: learning_total.max(0) as usize,
        due_count: stats.due_reviews_count,
        struggling_count: struggling_count.max(0) as usize,
        streak_days,
        active_study_seconds_today: active_study_seconds_today.max(0) as usize,
        daily_history,
        stage_breakdown,
    })
}

fn sanitize_fts_query(raw: &str) -> String {
    let tokens: Vec<String> = raw
        .split_whitespace()
        .map(|t| {
            t.chars()
                .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '\'')
                .collect::<String>()
        })
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\"*"))
        .collect();
    tokens.join(" ")
}

pub fn search_vocabulary_library(
    conn: &Connection,
    q: &LibrarySearchQuery,
) -> Result<LibrarySearchResponse, DbError> {
    search_vocabulary_library_with_cap(conn, q, 200)
}

pub fn search_vocabulary_library_with_cap(
    conn: &Connection,
    q: &LibrarySearchQuery,
    max_limit: usize,
) -> Result<LibrarySearchResponse, DbError> {
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_vals: Vec<rusqlite::types::Value> = Vec::new();

    let trimmed_search = q.search.trim();
    if !trimmed_search.is_empty() {
        let fts = sanitize_fts_query(trimmed_search);
        let like = format!("%{}%", trimmed_search.to_lowercase());
        if !fts.is_empty() {
            clauses.push(
                "(w.id IN (SELECT rowid FROM words_fts WHERE words_fts MATCH ?)
                  OR LOWER(w.lemma) LIKE ?
                  OR LOWER(w.meaning_vi_short) LIKE ?)"
                    .to_string(),
            );
            bind_vals.push(rusqlite::types::Value::Text(fts));
            bind_vals.push(rusqlite::types::Value::Text(like.clone()));
            bind_vals.push(rusqlite::types::Value::Text(like));
        } else {
            clauses.push("(LOWER(w.lemma) LIKE ? OR LOWER(w.meaning_vi_short) LIKE ?)".to_string());
            bind_vals.push(rusqlite::types::Value::Text(like.clone()));
            bind_vals.push(rusqlite::types::Value::Text(like));
        }
    }

    if !q.stage.trim().is_empty() && q.stage != "all" {
        clauses.push("w.stage = ?".to_string());
        bind_vals.push(rusqlite::types::Value::Text(q.stage.trim().to_string()));
    }
    if !q.topic.trim().is_empty() && q.topic != "all" {
        clauses.push("w.topic = ?".to_string());
        bind_vals.push(rusqlite::types::Value::Text(q.topic.trim().to_string()));
    }
    if !q.item_type.trim().is_empty() && q.item_type != "all" {
        clauses.push("w.item_type = ?".to_string());
        bind_vals.push(rusqlite::types::Value::Text(q.item_type.trim().to_string()));
    }

    match q.status_filter.trim() {
        "favorites" => clauses.push("COALESCE(u.is_favorite, 0) = 1".to_string()),
        "struggling" => clauses.push(
            "(COALESCE(u.lapses, 0) >= 2 OR COALESCE(u.status, 'unseen') = 'relearning'
              OR (COALESCE(u.reps, 0) >= 2 AND COALESCE(u.recognition_score, 0) < 55.0))"
                .to_string(),
        ),
        "custom" => clauses.push("w.is_custom = 1".to_string()),
        "ignored" => clauses.push("COALESCE(u.is_ignored, 0) = 1".to_string()),
        "learning" => clauses.push(
            "COALESCE(u.status, 'unseen') IN ('priming', 'learning', 'relearning', 'reviewing', 'fast_track_verify')"
                .to_string(),
        ),
        "mastered" => clauses.push(
            "(COALESCE(u.status, 'unseen') = 'mastered' AND COALESCE(u.quiz_correct_count, 0) >= 3)"
                .to_string(),
        ),
        "unseen" => clauses.push("COALESCE(u.status, 'unseen') = 'unseen'".to_string()),
        _ => {}
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let count_sql = format!(
        "SELECT COUNT(*)
         FROM words w
         LEFT JOIN user_word_state u ON u.word_id = w.id
         {where_sql}"
    );
    let total_count: i64 = conn.query_row(
        &count_sql,
        rusqlite::params_from_iter(bind_vals.iter()),
        |r| r.get(0),
    )?;

    let limit = q.limit.clamp(1, max_limit.max(1)) as i64;
    let offset = q.offset as i64;
    let mut row_binds = bind_vals;
    row_binds.push(rusqlite::types::Value::Integer(limit));
    row_binds.push(rusqlite::types::Value::Integer(offset));

    let select_sql = format!(
        "SELECT w.id, w.lemma, w.pos, w.item_type, w.ipa_uk, w.ipa_us,
                w.meaning_vi_short, w.meaning_vi_detail, w.example_en, COALESCE(w.example_vi, ''), w.collocation,
                w.stage, w.cefr_ref, w.topic, w.is_custom, w.verification_status,
                COALESCE(u.is_favorite, 0), COALESCE(u.is_ignored, 0),
                COALESCE(u.status, 'unseen'), COALESCE(u.stability, 0.0),
                COALESCE(u.difficulty, 5.0), COALESCE(u.reps, 0), COALESCE(u.lapses, 0),
                COALESCE(u.quiz_correct_count, 0),
                COALESCE(u.recognition_score, 0.0), COALESCE(u.production_score, 0.0),
                COALESCE(u.due_at_epoch, 0)
         FROM words w
         LEFT JOIN user_word_state u ON u.word_id = w.id
         {where_sql}
         ORDER BY COALESCE(u.is_favorite, 0) DESC, w.frequency_rank ASC, w.id ASC
         LIMIT ? OFFSET ?"
    );

    let mut stmt = conn.prepare(&select_sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(row_binds.iter()), |r| {
        Ok(LibraryWordRow {
            id: r.get(0)?,
            lemma: r.get(1)?,
            pos: r.get(2)?,
            item_type: r.get(3)?,
            ipa_uk: r.get(4)?,
            ipa_us: r.get(5)?,
            meaning_vi: r.get(6)?,
            meaning_vi_detail: r.get(7)?,
            example_en: r.get(8)?,
            example_vi: r.get(9)?,
            collocation: r.get(10)?,
            stage: r.get(11)?,
            cefr_ref: r.get(12)?,
            topic: r.get(13)?,
            is_custom: r.get::<_, i64>(14)? != 0,
            verification_status: r.get(15)?,
            is_favorite: r.get::<_, i64>(16)? != 0,
            is_ignored: r.get::<_, i64>(17)? != 0,
            status: r.get(18)?,
            stability: r.get(19)?,
            difficulty: r.get(20)?,
            reps: r.get(21)?,
            lapses: r.get(22)?,
            quiz_correct_count: r.get(23)?,
            recognition_score: r.get(24)?,
            production_score: r.get(25)?,
            due_at_epoch: r.get(26)?,
        })
    })?;

    let mut items = Vec::new();
    for item in rows {
        items.push(item?);
    }

    Ok(LibrarySearchResponse {
        items,
        total_count: total_count.max(0) as usize,
    })
}

pub fn upsert_library_word(conn: &Connection, input: &UpsertWordInput) -> Result<i64, DbError> {
    let lemma = input.lemma.trim();
    let meaning = input.meaning_vi.trim();
    if lemma.is_empty() || meaning.is_empty() {
        return Err(DbError::Sqlite(rusqlite::Error::InvalidParameterName(
            "Từ tiếng Anh và nghĩa tiếng Việt không được để trống".to_string(),
        )));
    }

    let item_type = match input.item_type.trim().to_lowercase().as_str() {
        "collocation" => "collocation",
        "phrasal_verb" => "phrasal_verb",
        "academic_chunk" | "chunk" => "academic_chunk",
        _ => "word",
    };
    let stage = match input.stage.trim().to_lowercase().as_str() {
        "foundation" => "foundation",
        "academic" => "academic",
        "advanced" => "advanced",
        _ => "intermediate",
    };
    let pos = if input.pos.trim().is_empty() {
        if item_type == "word" { "noun" } else { item_type }
    } else {
        input.pos.trim()
    };
    let ipa_uk = if input.ipa_uk.trim().is_empty() {
        "/—/"
    } else {
        input.ipa_uk.trim()
    };
    let ipa_us = if input.ipa_us.trim().is_empty() {
        ipa_uk
    } else {
        input.ipa_us.trim()
    };
    let example = if input.example_en.trim().is_empty() {
        format!("Practice using \"{lemma}\" in IELTS context.")
    } else {
        input.example_en.trim().to_string()
    };
    let detail = if input.meaning_vi_detail.trim().is_empty() {
        meaning
    } else {
        input.meaning_vi_detail.trim()
    };
    let cefr = if input.cefr_ref.trim().is_empty() {
        "B2"
    } else {
        input.cefr_ref.trim()
    };
    let topic = if input.topic.trim().is_empty() {
        "Daily Life"
    } else {
        input.topic.trim()
    };

    if let Some(word_id) = input.id {
        conn.execute(
            "UPDATE words
             SET lemma = ?1, pos = ?2, item_type = ?3, ipa_uk = ?4, ipa_us = ?5,
                 meaning_vi_short = ?6, meaning_vi_detail = ?7, example_en = ?8,
                 example_vi = ?9, collocation = ?10, stage = ?11, cefr_ref = ?12, topic = ?13
             WHERE id = ?14",
            params![
                lemma,
                pos,
                item_type,
                ipa_uk,
                ipa_us,
                meaning,
                detail,
                example,
                input.example_vi.trim(),
                input.collocation.trim(),
                stage,
                cefr,
                topic,
                word_id,
            ],
        )?;
        Ok(word_id)
    } else {
        let norm = lemma.to_lowercase();
        let ckey = if item_type == "word" {
            format!("{norm}::{}", pos.to_lowercase())
        } else {
            format!("{norm}::{item_type}")
        };

        conn.execute(
            "INSERT INTO words (
                canonical_key, lemma, pos, item_type, ipa_uk, ipa_us,
                meaning_vi_short, meaning_vi_detail, example_en, example_vi, collocation,
                stage, cefr_ref, topic, frequency_rank, source, verification_status, is_custom
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 50, 'user_manual', 'user_added', 1)
             ON CONFLICT(canonical_key) DO UPDATE SET
               meaning_vi_short = excluded.meaning_vi_short,
               meaning_vi_detail = excluded.meaning_vi_detail,
               example_en = excluded.example_en,
               example_vi = excluded.example_vi,
               collocation = excluded.collocation,
               stage = excluded.stage,
               cefr_ref = excluded.cefr_ref,
               topic = excluded.topic",
            params![
                ckey,
                lemma,
                pos,
                item_type,
                ipa_uk,
                ipa_us,
                meaning,
                detail,
                example,
                input.example_vi.trim(),
                input.collocation.trim(),
                stage,
                cefr,
                topic,
            ],
        )?;
        let wid: i64 = conn.query_row(
            "SELECT id FROM words WHERE canonical_key = ?1",
            [&ckey],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO user_word_state (word_id, status, added_reason)
             VALUES (?1, 'learning', 'manual_add')",
            [wid],
        )?;
        Ok(wid)
    }
}

pub fn delete_custom_word(conn: &Connection, word_id: i64) -> Result<bool, DbError> {
    let deleted = conn.execute(
        "DELETE FROM words WHERE id = ?1 AND is_custom = 1",
        [word_id],
    )?;
    Ok(deleted > 0)
}

pub fn set_word_ignored(conn: &Connection, word_id: i64, ignored: bool) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO user_word_state (word_id, status, is_ignored, updated_at)
         VALUES (?1, 'unseen', ?2, datetime('now'))
         ON CONFLICT(word_id) DO UPDATE SET
           is_ignored = excluded.is_ignored,
           updated_at = datetime('now')",
        params![word_id, if ignored { 1 } else { 0 }],
    )?;
    Ok(())
}

pub fn reset_word_progress(conn: &Connection, word_id: i64) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO user_word_state (word_id, status, updated_at)
         VALUES (?1, 'unseen', datetime('now'))
         ON CONFLICT(word_id) DO UPDATE SET
           status = 'unseen',
           stability = 0.0,
           difficulty = 5.0,
           reps = 0,
           lapses = 0,
           due_at_epoch = 0,
           last_review_epoch = 0,
           recognition_score = 0.0,
           production_score = 0.0,
           exposure_count = 0,
           active_exposure_ms = 0,
           quiz_correct_count = 0,
           updated_at = datetime('now')",
        [word_id],
    )?;
    Ok(())
}

fn csv_escape(field: &str) -> String {
    if field.contains(',') || field.contains('"') || field.contains('\n') || field.contains('\r') {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_string()
    }
}

pub fn export_vocabulary_csv(conn: &Connection, q: &LibrarySearchQuery) -> Result<String, DbError> {
    let mut full_q = q.clone();
    full_q.limit = 50_000;
    full_q.offset = 0;
    let res = search_vocabulary_library_with_cap(conn, &full_q, 50_000)?;

    let mut out = String::from(
        "lemma,pos,itemType,ipaUk,ipaUs,meaningViShort,exampleEn,collocation,stage,cefrRef,topic,status,isFavorite\n",
    );
    for w in &res.items {
        out.push_str(&format!(
            "{},{},{},{},{},{},{},{},{},{},{},{},{}\n",
            csv_escape(&w.lemma),
            csv_escape(&w.pos),
            csv_escape(&w.item_type),
            csv_escape(&w.ipa_uk),
            csv_escape(&w.ipa_us),
            csv_escape(&w.meaning_vi),
            csv_escape(&w.example_en),
            csv_escape(&w.collocation),
            csv_escape(&w.stage),
            csv_escape(&w.cefr_ref),
            csv_escape(&w.topic),
            csv_escape(&w.status),
            if w.is_favorite { "true" } else { "false" }
        ));
    }
    Ok(out)
}

pub fn export_vocabulary_json(conn: &Connection, q: &LibrarySearchQuery) -> Result<String, DbError> {
    let mut full_q = q.clone();
    full_q.limit = 50_000;
    full_q.offset = 0;
    let res = search_vocabulary_library_with_cap(conn, &full_q, 50_000)?;
    Ok(serde_json::to_string_pretty(&res.items)?)
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cur.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cur.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == ',' {
            fields.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(ch);
        }
    }
    fields.push(cur.trim().to_string());
    fields
}

/// Imports either a JSON array or RFC 4180 CSV into a named custom vocabulary pack,
/// automatically deduplicating against the core deck by `canonical_key`.
pub fn import_vocabulary_payload(
    conn: &Connection,
    format: &str,
    content: &str,
    pack_name: &str,
) -> Result<usize, DbError> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Ok(0);
    }

    let items: Vec<CustomPackWordInput> = if format.eq_ignore_ascii_case("json") {
        // Accept both `CustomPackWordInput` (`meaningViShort`) and exported `LibraryWordRow` (`meaningVi`)
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct FlexJsonItem {
            lemma: String,
            #[serde(default)]
            pos: String,
            #[serde(default)]
            item_type: String,
            #[serde(default)]
            ipa_uk: String,
            #[serde(default)]
            ipa_us: String,
            #[serde(default, alias = "meaningVi")]
            meaning_vi_short: String,
            #[serde(default)]
            example_en: String,
            #[serde(default)]
            collocation: String,
            #[serde(default)]
            stage: String,
            #[serde(default)]
            cefr_ref: String,
            #[serde(default)]
            topic: String,
        }
        let parsed: Vec<FlexJsonItem> = serde_json::from_str(trimmed)?;
        parsed
            .into_iter()
            .map(|x| CustomPackWordInput {
                lemma: x.lemma,
                pos: if x.pos.is_empty() { "noun".to_string() } else { x.pos },
                item_type: if x.item_type.is_empty() { "word".to_string() } else { x.item_type },
                ipa_uk: if x.ipa_uk.is_empty() { "/—/".to_string() } else { x.ipa_uk },
                ipa_us: if x.ipa_us.is_empty() { "/—/".to_string() } else { x.ipa_us },
                meaning_vi_short: x.meaning_vi_short,
                example_en: x.example_en,
                collocation: x.collocation,
                stage: if x.stage.is_empty() { "intermediate".to_string() } else { x.stage },
                cefr_ref: if x.cefr_ref.is_empty() { "B2".to_string() } else { x.cefr_ref },
                topic: if x.topic.is_empty() { "Daily Life".to_string() } else { x.topic },
            })
            .collect()
    } else {
        let mut lines = trimmed.lines().filter(|l| !l.trim().is_empty());
        let Some(header_line) = lines.next() else {
            return Ok(0);
        };
        let headers: Vec<String> = parse_csv_line(header_line)
            .into_iter()
            .map(|h| h.to_lowercase().replace(['_', ' '], ""))
            .collect();
        let col = |names: &[&str]| -> Option<usize> {
            headers.iter().position(|h| names.contains(&h.as_str()))
        };
        let i_lemma = col(&["lemma", "word", "term", "english"]).unwrap_or(0);
        let i_meaning = col(&["meaningvishort", "meaningvi", "meaning", "vietnamese"]).unwrap_or(1);
        let i_pos = col(&["pos", "partofspeech"]);
        let i_type = col(&["itemtype", "type"]);
        let i_uk = col(&["ipauk", "ipa"]);
        let i_us = col(&["ipaus"]);
        let i_ex = col(&["exampleen", "example"]);
        let i_colloc = col(&["collocation"]);
        let i_stage = col(&["stage"]);
        let i_cefr = col(&["cefrref", "cefr"]);
        let i_topic = col(&["topic"]);

        let mut out = Vec::new();
        for line in lines {
            let fields = parse_csv_line(line);
            let get = |idx: Option<usize>, fb: &str| -> String {
                idx.and_then(|i| fields.get(i))
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| fb.to_string())
            };
            let lemma = get(Some(i_lemma), "");
            let meaning = get(Some(i_meaning), "");
            if lemma.is_empty() || meaning.is_empty() {
                continue;
            }
            let uk = get(i_uk, "/—/");
            out.push(CustomPackWordInput {
                lemma,
                pos: get(i_pos, "noun"),
                item_type: get(i_type, "word"),
                ipa_us: get(i_us, &uk),
                ipa_uk: uk,
                meaning_vi_short: meaning,
                example_en: get(i_ex, ""),
                collocation: get(i_colloc, ""),
                stage: get(i_stage, "intermediate"),
                cefr_ref: get(i_cefr, "B2"),
                topic: get(i_topic, "Daily Life"),
            });
        }
        out
    };

    let clean_name = if pack_name.trim().is_empty() {
        "Imported Vocabulary Pack"
    } else {
        pack_name.trim()
    };
    let slug_base: String = clean_name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let slug = format!("custom_{}", slug_base.trim_matches('_'));
    import_custom_pack(conn, &slug, clean_name, "Imported from Control Center", &items)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::db::seed_loader::ensure_core_dataset_seeded;
    use crate::learning::fsrs_engine::FsrsRating;
    use crate::learning::scheduler::record_active_review;

    #[test]
    fn test_overview_dashboard_streak_and_stage_breakdown() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let now = 1_765_000_000;
        record_active_review(&conn, 1, "en_to_vi", "practice_mode", FsrsRating::Good, 2100, false, now - 86_400)
            .expect("rev yesterday");
        record_active_review(&conn, 2, "vi_to_en", "practice_mode", FsrsRating::Good, 1900, false, now)
            .expect("rev today");

        // Default mode enforces B2-and-below ceiling (~2,569 A1-B2 items)
        let dash = get_overview_dashboard(&conn, &LearningModeConfig::default(), now).expect("dash");
        assert!(dash.total_deck_size >= 2000 && dash.total_deck_size < 3200);
        // Removing CEFR ceiling restores full 4,197-item deck
        let mut all_mode = LearningModeConfig::default();
        all_mode.max_cefr_level = None;
        let full_dash = get_overview_dashboard(&conn, &all_mode, now).expect("full dash");
        assert!(full_dash.total_deck_size >= 3800);
        assert_eq!(dash.streak_days, 2);
        assert_eq!(dash.reviews_today, 1);
        assert_eq!(dash.daily_history.len(), 14);
        assert_eq!(dash.stage_breakdown.len(), 4);
    }

    #[test]
    fn test_library_fts_search_crud_and_csv_json_roundtrip() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let res = search_vocabulary_library(
            &conn,
            &LibrarySearchQuery {
                search: "significant".to_string(),
                limit: 20,
                ..Default::default()
            },
        )
        .expect("fts search");
        assert!(res.total_count >= 2);
        assert!(res.items.iter().any(|w| w.lemma == "Significant"));

        // Manual Add + Edit + Delete custom word
        let new_id = upsert_library_word(
            &conn,
            &UpsertWordInput {
                id: None,
                lemma: "refactor legacy code".to_string(),
                pos: "collocation".to_string(),
                item_type: "collocation".to_string(),
                ipa_uk: "/riːˈfæk.tər/".to_string(),
                ipa_us: "/riːˈfæk.tər/".to_string(),
                meaning_vi: "tái cấu trúc mã cũ".to_string(),
                meaning_vi_detail: String::new(),
                example_en: "Engineers refactor legacy code to reduce bugs.".to_string(),
                example_vi: "Kỹ sư tái cấu trúc mã cũ để giảm lỗi.".to_string(),
                collocation: String::new(),
                stage: "intermediate".to_string(),
                cefr_ref: "B2".to_string(),
                topic: "Technology".to_string(),
            },
        )
        .expect("add custom");
        assert!(new_id > 0);
        assert!(delete_custom_word(&conn, new_id).expect("delete custom"));
        // Built-in word #1 MUST NOT be deleted
        assert!(!delete_custom_word(&conn, 1).expect("cannot delete builtin"));

        // CSV Export & Re-Import with quoted commas
        let csv_in = "lemma,meaningViShort,pos,stage,topic\n\"cloud native\",\"kiến trúc đám mây, mở rộng tốt\",adj,academic,Technology\n";
        let imported = import_vocabulary_payload(&conn, "csv", csv_in, "Dev Ops").expect("import csv");
        assert_eq!(imported, 1);

        let exported_csv = export_vocabulary_csv(
            &conn,
            &LibrarySearchQuery {
                search: "cloud native".to_string(),
                ..Default::default()
            },
        )
        .expect("export csv");
        assert!(exported_csv.contains("\"kiến trúc đám mây, mở rộng tốt\""));

        // Regression test: CSV/JSON export MUST NOT silently truncate at 200 rows!
        let full_csv = export_vocabulary_csv(&conn, &LibrarySearchQuery::default()).expect("full export");
        assert!(
            full_csv.lines().count() > 3500,
            "full CSV export truncated: only {} lines",
            full_csv.lines().count()
        );
    }
}
