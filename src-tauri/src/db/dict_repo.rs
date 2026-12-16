//! Phase 5 — 45,000-Entry Offline Quick Dictionary repository & 1-click Add-to-FSRS bridge.

use std::io::Read;
use std::path::Path;

use flate2::read::GzDecoder;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::migrations::DbError;

const EMBEDDED_DICT_GZ: &[u8] = include_bytes!("../../resources/dict_ref_v1.json.gz");

#[derive(Debug, Deserialize)]
struct DictBundle {
    entries: Vec<(String, String, String, String, String, String, String, String)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickDictEntryDto {
    pub source: String, // "ielts_deck" | "offline_dict"
    pub word_id: Option<i64>,
    pub headword: String,
    pub pos: String,
    pub ipa_uk: String,
    pub ipa_us: String,
    pub meaning_vi: String,
    pub meaning_detail: String,
    pub example_en: String,
    pub collocation: String,
    pub stage: Option<String>,
    pub cefr_ref: Option<String>,
    pub topic: Option<String>,
    pub in_learning_deck: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickDictLookupResponse {
    pub query: String,
    pub exact: Option<QuickDictEntryDto>,
    pub suggestions: Vec<QuickDictEntryDto>,
    pub dict_total_entries: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddQuickDictWordInput {
    pub headword: String,
    pub pos: String,
    pub ipa_uk: String,
    pub ipa_us: String,
    pub meaning_vi: String,
    pub meaning_detail: String,
    pub example_en: String,
    pub collocation: String,
}

/// Seeds the 45,000-entry offline dictionary idempotently into `dict_entries` inside a single
/// fast transaction (typically ~0.6s once on first install, 0ms on subsequent launches).
pub fn seed_offline_dict_if_empty(conn: &Connection) -> Result<usize, DbError> {
    let existing: i64 = conn.query_row("SELECT COUNT(*) FROM dict_entries", [], |r| r.get(0))?;
    if existing >= 1000 {
        return Ok(existing as usize);
    }

    let mut gz = GzDecoder::new(EMBEDDED_DICT_GZ);
    let mut json_str = String::new();
    gz.read_to_string(&mut json_str)?;
    let bundle: DictBundle = serde_json::from_str(&json_str)?;

    conn.execute_batch("BEGIN IMMEDIATE;")?;
    let res = (|| -> Result<usize, DbError> {
        let mut stmt = conn.prepare(
            "INSERT OR IGNORE INTO dict_entries
                (headword, headword_lower, pos, ipa_uk, ipa_us, meaning_vi, meaning_detail, example_en, collocation)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )?;
        let mut inserted = 0usize;
        for (headword, pos, ipa_uk, ipa_us, meaning_vi, meaning_detail, example_en, collocation) in
            bundle.entries
        {
            let lower = headword.to_lowercase();
            let changed = stmt.execute(params![
                headword,
                lower,
                pos,
                ipa_uk,
                ipa_us,
                meaning_vi,
                meaning_detail,
                example_en,
                collocation,
            ])?;
            inserted += changed;
        }
        Ok(inserted)
    })();

    match res {
        Ok(n) => {
            conn.execute_batch("COMMIT;")?;
            Ok(n)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(err)
        }
    }
}

/// Opens a dedicated short-lived WAL connection on a background thread so one-time 45k dictionary
/// seeding NEVER blocks the main UI `Mutex<Database>`.
pub fn seed_offline_dict_on_separate_connection(db_path: &Path) -> Result<usize, DbError> {
    let conn = Connection::open(db_path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "busy_timeout", 8000)?;
    seed_offline_dict_if_empty(&conn)
}

/// Generates basic English lemma candidates when user copies an inflected form (e.g., "strategies" -> "strategy", "improving" -> "improve").
pub fn candidate_lemmas(query: &str) -> Vec<String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let mut out = vec![q.clone()];
    let mut push_unique = |s: String| {
        if s.len() >= 2 && !out.contains(&s) {
            out.push(s);
        }
    };

    if q.ends_with("ies") && q.len() > 4 {
        push_unique(format!("{}y", &q[..q.len() - 3]));
    }
    if q.ends_with("ied") && q.len() > 4 {
        push_unique(format!("{}y", &q[..q.len() - 3]));
    }
    if q.ends_with("es") && q.len() > 3 {
        push_unique(q[..q.len() - 2].to_string());
    }
    if q.ends_with('s') && !q.ends_with("ss") && q.len() > 3 {
        push_unique(q[..q.len() - 1].to_string());
    }
    if q.ends_with("ing") && q.len() > 5 {
        let stem = &q[..q.len() - 3];
        push_unique(stem.to_string());
        push_unique(format!("{stem}e"));
        if stem.len() >= 2 && stem.as_bytes()[stem.len() - 1] == stem.as_bytes()[stem.len() - 2] {
            push_unique(stem[..stem.len() - 1].to_string());
        }
    }
    if q.ends_with("ed") && q.len() > 4 {
        let stem = &q[..q.len() - 2];
        push_unique(stem.to_string());
        push_unique(format!("{stem}e"));
        if stem.len() >= 2 && stem.as_bytes()[stem.len() - 1] == stem.as_bytes()[stem.len() - 2] {
            push_unique(stem[..stem.len() - 1].to_string());
        }
    }
    out
}

fn find_exact_in_words(conn: &Connection, cand_lower: &str) -> Result<Option<QuickDictEntryDto>, DbError> {
    let row = conn
        .query_row(
            "SELECT w.id, w.lemma, w.pos, w.ipa_uk, w.ipa_us, w.meaning_vi_short,
                    COALESCE(w.meaning_vi_detail, ''), w.example_en, w.collocation,
                    w.stage, w.cefr_ref, w.topic
             FROM words w
             WHERE LOWER(w.lemma) = ?1
             LIMIT 1",
            params![cand_lower],
            |r| {
                Ok(QuickDictEntryDto {
                    source: "ielts_deck".to_string(),
                    word_id: Some(r.get(0)?),
                    headword: r.get(1)?,
                    pos: r.get(2)?,
                    ipa_uk: r.get(3)?,
                    ipa_us: r.get(4)?,
                    meaning_vi: r.get(5)?,
                    meaning_detail: r.get(6)?,
                    example_en: r.get(7)?,
                    collocation: r.get(8)?,
                    stage: Some(r.get(9)?),
                    cefr_ref: Some(r.get(10)?),
                    topic: Some(r.get(11)?),
                    in_learning_deck: true,
                })
            },
        )
        .optional()?;
    Ok(row)
}

fn find_exact_in_dict(conn: &Connection, cand_lower: &str) -> Result<Option<QuickDictEntryDto>, DbError> {
    let row = conn
        .query_row(
            "SELECT d.headword, d.pos, d.ipa_uk, d.ipa_us, d.meaning_vi,
                    d.meaning_detail, d.example_en, d.collocation,
                    (SELECT w.id FROM words w WHERE LOWER(w.lemma) = d.headword_lower LIMIT 1)
             FROM dict_entries d
             WHERE d.headword_lower = ?1
             LIMIT 1",
            params![cand_lower],
            |r| {
                let wid: Option<i64> = r.get(8)?;
                Ok(QuickDictEntryDto {
                    source: "offline_dict".to_string(),
                    word_id: wid,
                    headword: r.get(0)?,
                    pos: r.get(1)?,
                    ipa_uk: r.get(2)?,
                    ipa_us: r.get(3)?,
                    meaning_vi: r.get(4)?,
                    meaning_detail: r.get(5)?,
                    example_en: r.get(6)?,
                    collocation: r.get(7)?,
                    stage: None,
                    cefr_ref: None,
                    topic: None,
                    in_learning_deck: wid.is_some(),
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn lookup_quick_dictionary(
    conn: &Connection,
    raw_query: &str,
) -> Result<QuickDictLookupResponse, DbError> {
    let query = raw_query.trim().to_string();
    let dict_total_entries: usize = conn
        .query_row("SELECT COUNT(*) FROM dict_entries", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0) as usize;

    if query.is_empty() {
        return Ok(QuickDictLookupResponse {
            query,
            exact: None,
            suggestions: Vec::new(),
            dict_total_entries,
        });
    }

    let cands = candidate_lemmas(&query);
    let mut exact: Option<QuickDictEntryDto> = None;

    // 1. Prefer IELTS curated deck first, then 45k offline reference dictionary
    for c in &cands {
        if let Some(hit) = find_exact_in_words(conn, c)? {
            exact = Some(hit);
            break;
        }
    }
    if exact.is_none() {
        for c in &cands {
            if let Some(hit) = find_exact_in_dict(conn, c)? {
                exact = Some(hit);
                break;
            }
        }
    }

    // 2. Prefix + FTS5 suggestions (up to 8 entries excluding exact match)
    let exact_low = exact
        .as_ref()
        .map(|e| e.headword.to_lowercase())
        .unwrap_or_default();
    let q_low = query.to_lowercase();
    let prefix_pat = format!("{q_low}%");

    let mut suggestions: Vec<QuickDictEntryDto> = Vec::new();
    let mut seen_low = std::collections::HashSet::new();
    if !exact_low.is_empty() {
        seen_low.insert(exact_low.clone());
    }

    // Prefix matches from words (IELTS deck)
    {
        let mut stmt = conn.prepare(
            "SELECT id, lemma, pos, ipa_uk, ipa_us, meaning_vi_short, COALESCE(meaning_vi_detail, ''),
                    example_en, collocation, stage, cefr_ref, topic
             FROM words
             WHERE LOWER(lemma) LIKE ?1
             ORDER BY LENGTH(lemma) ASC, lemma ASC
             LIMIT 5",
        )?;
        let rows = stmt.query_map(params![prefix_pat], |r| {
            Ok(QuickDictEntryDto {
                source: "ielts_deck".to_string(),
                word_id: Some(r.get(0)?),
                headword: r.get(1)?,
                pos: r.get(2)?,
                ipa_uk: r.get(3)?,
                ipa_us: r.get(4)?,
                meaning_vi: r.get(5)?,
                meaning_detail: r.get(6)?,
                example_en: r.get(7)?,
                collocation: r.get(8)?,
                stage: Some(r.get(9)?),
                cefr_ref: Some(r.get(10)?),
                topic: Some(r.get(11)?),
                in_learning_deck: true,
            })
        })?;
        for item in rows.flatten() {
            if seen_low.insert(item.headword.to_lowercase()) {
                suggestions.push(item);
            }
        }
    }

    // Prefix matches from 45k dict_entries (index-accelerated via headword_lower range scan!)
    if suggestions.len() < 8 {
        let upper_bound = format!("{q_low}\u{FFFF}");
        let mut stmt = conn.prepare(
            "SELECT d.headword, d.pos, d.ipa_uk, d.ipa_us, d.meaning_vi, d.meaning_detail,
                    d.example_en, d.collocation,
                    (SELECT w.id FROM words w WHERE LOWER(w.lemma) = d.headword_lower LIMIT 1)
             FROM dict_entries d
             WHERE d.headword_lower >= ?1 AND d.headword_lower < ?2
             ORDER BY LENGTH(d.headword_lower) ASC, d.headword_lower ASC
             LIMIT 10",
        )?;
        let rows = stmt.query_map(params![q_low, upper_bound], |r| {
            let wid: Option<i64> = r.get(8)?;
            Ok(QuickDictEntryDto {
                source: "offline_dict".to_string(),
                word_id: wid,
                headword: r.get(0)?,
                pos: r.get(1)?,
                ipa_uk: r.get(2)?,
                ipa_us: r.get(3)?,
                meaning_vi: r.get(4)?,
                meaning_detail: r.get(5)?,
                example_en: r.get(6)?,
                collocation: r.get(7)?,
                stage: None,
                cefr_ref: None,
                topic: None,
                in_learning_deck: wid.is_some(),
            })
        })?;
        for item in rows.flatten() {
            if suggestions.len() >= 8 {
                break;
            }
            if seen_low.insert(item.headword.to_lowercase()) {
                suggestions.push(item);
            }
        }
    }

    // FTS5 fallback if no prefix hits (supports Vietnamese-to-English lookup too!)
    if exact.is_none() && suggestions.len() < 6 {
        let safe_fts: String = query
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == ' ')
            .collect();
        let fts_terms: Vec<String> = safe_fts
            .split_whitespace()
            .filter(|t| t.len() >= 2)
            .map(|t| format!("\"{t}\"*"))
            .collect();
        if !fts_terms.is_empty() {
            let fts_q = fts_terms.join(" ");
            if let Ok(mut stmt) = conn.prepare(
                "SELECT d.headword, d.pos, d.ipa_uk, d.ipa_us, d.meaning_vi, d.meaning_detail,
                        d.example_en, d.collocation,
                        (SELECT w.id FROM words w WHERE LOWER(w.lemma) = d.headword_lower LIMIT 1)
                 FROM dict_entries d
                 JOIN dict_entries_fts f ON f.rowid = d.id
                 WHERE dict_entries_fts MATCH ?1
                 LIMIT 8",
            ) {
                if let Ok(rows) = stmt.query_map(params![fts_q], |r| {
                    let wid: Option<i64> = r.get(8)?;
                    Ok(QuickDictEntryDto {
                        source: "offline_dict".to_string(),
                        word_id: wid,
                        headword: r.get(0)?,
                        pos: r.get(1)?,
                        ipa_uk: r.get(2)?,
                        ipa_us: r.get(3)?,
                        meaning_vi: r.get(4)?,
                        meaning_detail: r.get(5)?,
                        example_en: r.get(6)?,
                        collocation: r.get(7)?,
                        stage: None,
                        cefr_ref: None,
                        topic: None,
                        in_learning_deck: wid.is_some(),
                    })
                }) {
                    for item in rows.flatten() {
                        if suggestions.len() >= 8 {
                            break;
                        }
                        if seen_low.insert(item.headword.to_lowercase()) {
                            suggestions.push(item);
                        }
                    }
                }
            }
        }
    }

    Ok(QuickDictLookupResponse {
        query,
        exact,
        suggestions,
        dict_total_entries,
    })
}

/// 1-click bridge from Quick Dictionary into the active FSRS deck (`status = 'learning'`, due soon).
pub fn add_quick_dict_entry_to_learning(
    conn: &Connection,
    input: &AddQuickDictWordInput,
    now_epoch: i64,
) -> Result<i64, DbError> {
    let headword = input.headword.trim();
    if headword.is_empty() {
        return Err(DbError::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Từ vựng không được rỗng",
        )));
    }

    // If word already exists in `words`, simply prioritize it for learning & return its ID
    if let Some(existing_id) = conn
        .query_row(
            "SELECT id FROM words WHERE LOWER(lemma) = LOWER(?1) LIMIT 1",
            params![headword],
            |r| r.get::<_, i64>(0),
        )
        .optional()?
    {
        conn.execute(
            "INSERT INTO user_word_state (word_id, status, due_at_epoch, is_ignored, is_favorite)
             VALUES (?1, 'learning', ?2, 0, 1)
             ON CONFLICT(word_id) DO UPDATE SET
               is_ignored = 0,
               is_favorite = 1,
               status = CASE WHEN status = 'unseen' THEN 'learning' ELSE status END,
               due_at_epoch = CASE WHEN due_at_epoch = 0 OR due_at_epoch > ?2 THEN ?2 ELSE due_at_epoch END",
            params![existing_id, now_epoch + 300],
        )?;
        return Ok(existing_id);
    }

    let item_type = if headword.contains(' ') {
        "collocation"
    } else {
        "word"
    };
    let pos = if input.pos.trim().is_empty() {
        "other"
    } else {
        input.pos.trim()
    };
    let meaning = if input.meaning_vi.trim().is_empty() {
        "(Chưa có nghĩa)"
    } else {
        input.meaning_vi.trim()
    };

    let norm = headword.to_lowercase();
    let ckey = if item_type == "word" {
        format!("{norm}::{}", pos.to_lowercase())
    } else {
        format!("{norm}::{item_type}")
    };
    let ipa_uk = if input.ipa_uk.trim().is_empty() { "/—/" } else { input.ipa_uk.trim() };
    let ipa_us = if input.ipa_us.trim().is_empty() { ipa_uk } else { input.ipa_us.trim() };
    let detail = if input.meaning_detail.trim().is_empty() {
        meaning
    } else {
        input.meaning_detail.trim()
    };
    let example = if input.example_en.trim().is_empty() {
        format!("Try using \"{headword}\" in a sentence.")
    } else {
        input.example_en.trim().to_string()
    };

    conn.execute(
        "INSERT INTO words
            (canonical_key, lemma, pos, item_type, ipa_uk, ipa_us, meaning_vi_short,
             meaning_vi_detail, example_en, collocation, stage, cefr_ref, topic,
             frequency_rank, source, verification_status, is_custom)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'intermediate', 'B2', 'Daily Life',
                 50, 'quick_dict', 'reviewed', 1)
         ON CONFLICT(canonical_key) DO UPDATE SET
           meaning_vi_short = excluded.meaning_vi_short,
           meaning_vi_detail = excluded.meaning_vi_detail",
        params![
            ckey,
            headword,
            pos,
            item_type,
            ipa_uk,
            ipa_us,
            meaning,
            detail,
            example,
            input.collocation.trim(),
        ],
    )?;
    let new_id: i64 = conn.query_row(
        "SELECT id FROM words WHERE canonical_key = ?1",
        params![ckey],
        |r| r.get(0),
    )?;

    conn.execute(
        "INSERT INTO user_word_state
            (word_id, status, due_at_epoch, is_favorite, is_ignored, added_reason)
         VALUES (?1, 'learning', ?2, 1, 0, 'quick_dict')
         ON CONFLICT(word_id) DO UPDATE SET
            is_ignored = 0,
            is_favorite = 1,
            status = CASE WHEN status = 'unseen' THEN 'learning' ELSE status END,
            due_at_epoch = CASE WHEN due_at_epoch = 0 OR due_at_epoch > excluded.due_at_epoch THEN excluded.due_at_epoch ELSE due_at_epoch END",
        params![new_id, now_epoch + 300],
    )?;

    conn.execute(
        "INSERT OR IGNORE INTO vocab_packs (slug, name, description, pack_type, is_enabled, is_builtin, priority)
         VALUES ('custom_quick_dictionary', 'Quick Dictionary', 'Từ thêm nhanh qua Quick Dictionary (Alt+Shift+D)', 'custom', 1, 0, 210)",
        [],
    )?;
    let pack_id: i64 = conn.query_row(
        "SELECT id FROM vocab_packs WHERE slug = 'custom_quick_dictionary'",
        [],
        |r| r.get(0),
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO pack_words (pack_id, word_id) VALUES (?1, ?2)",
        params![pack_id, new_id],
    )?;

    Ok(new_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;

    #[test]
    fn test_offline_dict_seeds_45k_looks_up_inflections_and_adds_to_fsrs() {
        let conn = Connection::open_in_memory().expect("in-memory db");
        run_migrations(&conn).expect("migrations");

        let seeded = seed_offline_dict_if_empty(&conn).expect("seed 45k dict");
        assert!(seeded >= 40_000, "expected >=40k dict entries, got {seeded}");

        // Inflected lookup ("strategies" -> "strategy")
        let res = lookup_quick_dictionary(&conn, "strategies").expect("lookup strategies");
        let exact = res.exact.expect("should resolve exact lemma for strategies");
        assert_eq!(exact.headword.to_lowercase(), "strategy");
        assert!(!exact.meaning_vi.is_empty());

        // 1-click add to FSRS learning deck
        let wid = add_quick_dict_entry_to_learning(
            &conn,
            &AddQuickDictWordInput {
                headword: "ubiquitous".to_string(),
                pos: "adj".to_string(),
                ipa_uk: "/juːˈbɪk.wɪ.təs/".to_string(),
                ipa_us: "/juːˈbɪk.wə.təs/".to_string(),
                meaning_vi: "có mặt ở khắp nơi".to_string(),
                meaning_detail: "có mặt ở khắp mọi nơi, phổ biến".to_string(),
                example_en: "Smartphones have become ubiquitous in modern life.".to_string(),
                collocation: "ubiquitous presence".to_string(),
            },
            1_700_000_000,
        )
        .expect("add quick dict word");
        assert!(wid > 0);

        let after = lookup_quick_dictionary(&conn, "ubiquitous").expect("re-lookup");
        let hit = after.exact.expect("exact hit in deck");
        assert_eq!(hit.source, "ielts_deck");
        assert!(hit.in_learning_deck);

        // Regression test: FTS5 reserved keywords (NOT / AND / OR) must not fail lookup
        let fts_safe = lookup_quick_dictionary(&conn, "NOT OR").expect("quoted fts5 lookup");
        assert_eq!(fts_safe.query, "NOT OR");
    }
}
