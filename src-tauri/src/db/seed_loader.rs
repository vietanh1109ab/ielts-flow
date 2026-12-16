use std::io::Read;

use flate2::read::GzDecoder;
use rusqlite::{params, Connection};
use serde::Deserialize;

use crate::db::migrations::DbError;

pub const CORE_PACK_VERSION: &str = "ielts_core_v1_9";
const EMBEDDED_CORE_GZ: &[u8] = include_bytes!("../../resources/ielts_core_v1.json.gz");

#[derive(Debug, Deserialize)]
struct SeedPackFile {
    pack_version: String,
    items: Vec<SeedLexicalItem>,
}

#[derive(Debug, Deserialize)]
struct SeedLexicalItem {
    canonical_key: String,
    lemma: String,
    pos: String,
    item_type: String,
    ipa_uk: String,
    ipa_us: String,
    meaning_vi_short: String,
    #[serde(default)]
    meaning_vi_detail: String,
    #[serde(default)]
    definition_en: String,
    example_en: String,
    #[serde(default)]
    example_vi: String,
    #[serde(default)]
    collocation: String,
    stage: String,
    cefr_ref: String,
    topic: String,
    #[serde(default = "default_rank")]
    frequency_rank: i64,
    #[serde(default)]
    source: String,
    #[serde(default)]
    verification_status: String,
    #[serde(default)]
    word_family: Vec<String>,
}

fn default_rank() -> i64 {
    5000
}

/// Idempotently loads the embedded 3,600+ IELTS Core Words & Phrases dataset and populates
/// built-in Stage / Topic / ItemType modular packs. Never overwrites existing `user_word_state`.
pub fn ensure_core_dataset_seeded(conn: &Connection) -> Result<usize, DbError> {
    let loaded_version: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = 'core_pack_version'",
            [],
            |r| r.get(0),
        )
        .ok();

    let existing_words: i64 =
        conn.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0))?;
    if loaded_version.as_deref() == Some(CORE_PACK_VERSION) && existing_words >= 3600 {
        return Ok(existing_words as usize);
    }

    let mut decoder = GzDecoder::new(EMBEDDED_CORE_GZ);
    let mut json_str = String::new();
    decoder.read_to_string(&mut json_str)?;
    let pack: SeedPackFile = serde_json::from_str(&json_str)?;

    conn.execute_batch("BEGIN IMMEDIATE;")?;
    let res = (|| -> Result<usize, DbError> {
        {
            let mut upsert_word = conn.prepare(
                "INSERT INTO words (
                    canonical_key, lemma, pos, item_type, ipa_uk, ipa_us,
                    meaning_vi_short, meaning_vi_detail, definition_en,
                    example_en, example_vi, collocation,
                    stage, cefr_ref, topic, frequency_rank, source, verification_status
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
                 ON CONFLICT(canonical_key) DO UPDATE SET
                    item_type = excluded.item_type,
                    ipa_uk = excluded.ipa_uk,
                    ipa_us = excluded.ipa_us,
                    meaning_vi_short = excluded.meaning_vi_short,
                    meaning_vi_detail = excluded.meaning_vi_detail,
                    definition_en = excluded.definition_en,
                    example_en = excluded.example_en,
                    example_vi = excluded.example_vi,
                    collocation = excluded.collocation,
                    stage = excluded.stage,
                    cefr_ref = excluded.cefr_ref,
                    topic = excluded.topic,
                    frequency_rank = excluded.frequency_rank,
                    source = excluded.source,
                    verification_status = excluded.verification_status",
            )?;

            let mut ensure_state = conn.prepare(
                "INSERT OR IGNORE INTO user_word_state (word_id, status, is_favorite, added_reason)
                 VALUES (?1, 'unseen', 0, 'core_curriculum')",
            )?;

            let mut insert_rel = conn.prepare(
                "INSERT INTO word_relations (word_id, related_word, relation_type)
                 VALUES (?1, ?2, 'word_family')",
            )?;

            for item in &pack.items {
                upsert_word.execute(params![
                    item.canonical_key,
                    item.lemma,
                    item.pos,
                    item.item_type,
                    item.ipa_uk,
                    item.ipa_us,
                    item.meaning_vi_short,
                    item.meaning_vi_detail,
                    item.definition_en,
                    item.example_en,
                    item.example_vi,
                    item.collocation,
                    item.stage,
                    item.cefr_ref,
                    item.topic,
                    item.frequency_rank,
                    item.source,
                    item.verification_status,
                ])?;

                let word_id: i64 = conn.query_row(
                    "SELECT id FROM words WHERE canonical_key = ?1",
                    [&item.canonical_key],
                    |r| r.get(0),
                )?;

                ensure_state.execute([word_id])?;

                if !item.word_family.is_empty() {
                    conn.execute(
                        "DELETE FROM word_relations WHERE word_id = ?1 AND relation_type = 'word_family'",
                        [word_id],
                    )?;
                    for fam in &item.word_family {
                        insert_rel.execute(params![word_id, fam])?;
                    }
                }
            }
        }

        // Non-destructively prune obsolete unreviewed core rows from earlier pack versions
        // (NEVER removes custom words, favorites, or any word with reps > 0!)
        let active_keys: std::collections::HashSet<&str> = pack
            .items
            .iter()
            .map(|i| i.canonical_key.as_str())
            .collect();
        let existing_core: Vec<(i64, String)> = {
            let mut stmt = conn.prepare(
                "SELECT w.id, w.canonical_key
                 FROM words w
                 LEFT JOIN user_word_state u ON u.word_id = w.id
                 WHERE w.is_custom = 0
                   AND COALESCE(u.is_favorite, 0) = 0
                   AND COALESCE(u.reps, 0) = 0",
            )?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
            rows.filter_map(|r| r.ok()).collect()
        };
        for (wid, ckey) in existing_core {
            if !active_keys.contains(ckey.as_str()) {
                conn.execute("DELETE FROM words WHERE id = ?1", [wid])?;
            }
        }

        // Seed modular built-in packs (4 Stages + 4 Item Types + 12 IELTS Topics)
        seed_builtin_packs(conn)?;

        conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at)
             VALUES ('core_pack_version', ?1, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')",
            [&pack.pack_version],
        )?;

        let total: i64 = conn.query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0))?;
        Ok(total as usize)
    })();

    match res {
        Ok(total) => {
            conn.execute_batch("COMMIT;")?;
            let _ = conn.pragma_update(None, "wal_checkpoint", "TRUNCATE");
            Ok(total)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(err)
        }
    }
}

fn seed_builtin_packs(conn: &Connection) -> Result<(), DbError> {
    // Clear obsolete built-in pack memberships before re-indexing so moved items never linger in old packs
    conn.execute(
        "DELETE FROM pack_words WHERE pack_id IN (SELECT id FROM vocab_packs WHERE is_builtin = 1)",
        [],
    )?;

    let stage_packs = [
        ("stage_foundation", "Stage 1 · Foundation (A1–A2)", "Từ nền tảng và cụm giao tiếp cốt lõi", "builtin_stage", 10, "stage", "foundation"),
        ("stage_intermediate", "Stage 2 · Intermediate (B1–B2)", "Từ vựng chủ đề IELTS, collocations & phrasal verbs", "builtin_stage", 20, "stage", "intermediate"),
        ("stage_academic", "Stage 3 · Academic (B2–C1)", "Từ học thuật NAWL, paraphrasing & cụm Writing/Speaking", "builtin_stage", 30, "stage", "academic"),
        ("stage_advanced", "Stage 4 · Advanced (C1–C2)", "Collocations nâng cao & sắc thái học thuật chuyên sâu", "builtin_stage", 40, "stage", "advanced"),
    ];

    for (slug, name, desc, ptype, prio, col, val) in stage_packs {
        conn.execute(
            "INSERT OR IGNORE INTO vocab_packs (slug, name, description, pack_type, is_enabled, is_builtin, priority)
             VALUES (?1, ?2, ?3, ?4, 1, 1, ?5)",
            params![slug, name, desc, ptype, prio],
        )?;
        let pack_id: i64 = conn.query_row(
            "SELECT id FROM vocab_packs WHERE slug = ?1",
            [slug],
            |r| r.get(0),
        )?;
        conn.execute(
            &format!(
                "INSERT OR IGNORE INTO pack_words (pack_id, word_id, sort_order)
                 SELECT ?1, id, frequency_rank FROM words WHERE {col} = ?2"
            ),
            params![pack_id, val],
        )?;
    }

    let type_packs = [
        ("type_words", "Core IELTS Words", "Từ đơn nền tảng & học thuật (NGSL/NAWL/CEFR-J)", "builtin_type", 50, "word"),
        ("type_collocations", "IELTS Collocations", "Cụm kết hợp từ tự nhiên nâng điểm Lexical Resource", "builtin_type", 55, "collocation"),
        ("type_phrasal_verbs", "IELTS Phrasal Verbs", "Cụm động từ thông dụng trong Speaking & Reading", "builtin_type", 60, "phrasal_verb"),
        ("type_academic_chunks", "Writing & Speaking Chunks", "Cụm diễn đạt học thuật & cấu trúc nối Band 7.0+", "builtin_type", 65, "academic_chunk"),
    ];

    for (slug, name, desc, ptype, prio, val) in type_packs {
        conn.execute(
            "INSERT OR IGNORE INTO vocab_packs (slug, name, description, pack_type, is_enabled, is_builtin, priority)
             VALUES (?1, ?2, ?3, ?4, 1, 1, ?5)",
            params![slug, name, desc, ptype, prio],
        )?;
        let pack_id: i64 = conn.query_row(
            "SELECT id FROM vocab_packs WHERE slug = ?1",
            [slug],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO pack_words (pack_id, word_id, sort_order)
             SELECT ?1, id, frequency_rank FROM words WHERE item_type = ?2",
            params![pack_id, val],
        )?;
    }

    let topics = [
        "Education", "Technology", "Environment", "Health", "Work", "Society",
        "Economy", "Transportation", "Culture", "Science", "Daily Life", "Media",
    ];
    for (i, topic) in topics.iter().enumerate() {
        let slug = format!("topic_{}", topic.to_lowercase().replace(' ', "_"));
        let name = format!("Topic · {topic}");
        let desc = format!("Từ vựng & cụm từ chủ đề IELTS {topic}");
        conn.execute(
            "INSERT OR IGNORE INTO vocab_packs (slug, name, description, pack_type, is_enabled, is_builtin, priority)
             VALUES (?1, ?2, ?3, 'builtin_topic', 1, 1, ?4)",
            params![slug, name, desc, 100 + i as i64],
        )?;
        let pack_id: i64 = conn.query_row(
            "SELECT id FROM vocab_packs WHERE slug = ?1",
            [&slug],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO pack_words (pack_id, word_id, sort_order)
             SELECT ?1, id, frequency_rank FROM words WHERE topic = ?2",
            params![pack_id, topic],
        )?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::db::settings_repo::toggle_word_favorite;

    #[test]
    fn test_seed_loads_3600_plus_items_and_preserves_phase1_favorites() {
        let conn = Connection::open_in_memory().expect("open mem db");
        run_migrations(&conn).expect("run v1+v2 migrations");

        // Mark Phase 1 seed word #1 ("Significant") as favorite BEFORE seeding 3,600+ pack
        let fav = toggle_word_favorite(&conn, 1).expect("fav word 1");
        assert!(fav);

        let total = ensure_core_dataset_seeded(&conn).expect("seed core dataset");
        assert!(total >= 3600, "expected >= 3600 items, got {total}");

        // Second run must be idempotent and fast
        let total_again = ensure_core_dataset_seeded(&conn).expect("idempotent re-seed");
        assert_eq!(total_again, total);

        // Phase 1 favorite MUST still be preserved!
        let still_fav: i64 = conn
            .query_row(
                "SELECT is_favorite FROM user_word_state WHERE word_id = 1",
                [],
                |r| r.get(0),
            )
            .expect("query fav");
        assert_eq!(still_fav, 1);

        // Built-in packs populated (4 stages + 4 types + 12 topics = 20 packs)
        let pack_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM vocab_packs", [], |r| r.get(0))
            .expect("pack count");
        assert_eq!(pack_count, 20);

        // Every seeded item MUST have a Vietnamese example sentence translation
        let missing_example_vi: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM words WHERE TRIM(COALESCE(example_vi, '')) = ''",
                [],
                |r| r.get(0),
            )
            .expect("count missing example_vi");
        assert_eq!(
            missing_example_vi, 0,
            "every seeded word must have a non-empty Vietnamese example sentence"
        );

        // FTS5 index searches both words and phrases cleanly
        let fts_hits: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM words_fts WHERE words_fts MATCH 'significant'",
                [],
                |r| r.get(0),
            )
            .expect("fts query");
        assert!(fts_hits >= 2);
    }
}
