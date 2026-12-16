use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::db::migrations::DbError;
use crate::learning::modes::{cefr_within_max, LearningModeConfig};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VocabPackDto {
    pub id: i64,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub pack_type: String,
    pub is_enabled: bool,
    pub is_builtin: bool,
    pub word_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomPackWordInput {
    pub lemma: String,
    pub pos: String,
    #[serde(default = "default_item_type")]
    pub item_type: String,
    #[serde(default = "default_ipa")]
    pub ipa_uk: String,
    #[serde(default = "default_ipa")]
    pub ipa_us: String,
    pub meaning_vi_short: String,
    #[serde(default)]
    pub example_en: String,
    #[serde(default)]
    pub collocation: String,
    #[serde(default = "default_stage")]
    pub stage: String,
    #[serde(default = "default_cefr")]
    pub cefr_ref: String,
    #[serde(default = "default_topic")]
    pub topic: String,
}

fn default_item_type() -> String {
    "word".to_string()
}
fn default_ipa() -> String {
    "/—/".to_string()
}
fn default_stage() -> String {
    "intermediate".to_string()
}
fn default_cefr() -> String {
    "B2".to_string()
}
fn default_topic() -> String {
    "Daily Life".to_string()
}

pub fn list_packs(conn: &Connection) -> Result<Vec<VocabPackDto>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.slug, p.name, p.description, p.pack_type, p.is_enabled, p.is_builtin,
                COUNT(pw.word_id)
         FROM vocab_packs p
         LEFT JOIN pack_words pw ON pw.pack_id = p.id
         GROUP BY p.id
         ORDER BY p.priority ASC, p.id ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(VocabPackDto {
            id: r.get(0)?,
            slug: r.get(1)?,
            name: r.get(2)?,
            description: r.get(3)?,
            pack_type: r.get(4)?,
            is_enabled: r.get::<_, i64>(5)? != 0,
            is_builtin: r.get::<_, i64>(6)? != 0,
            word_count: r.get::<_, i64>(7)?.max(0) as usize,
        })
    })?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn set_pack_enabled(conn: &Connection, slug: &str, enabled: bool) -> Result<(), DbError> {
    conn.execute(
        "UPDATE vocab_packs SET is_enabled = ?1 WHERE slug = ?2",
        params![if enabled { 1 } else { 0 }, slug],
    )?;
    Ok(())
}

/// Imports a user custom pack ("mod") cleanly, deduplicating words by `canonical_key` so
/// overlapping packs always share one single FSRS `user_word_state` row.
pub fn import_custom_pack(
    conn: &Connection,
    slug: &str,
    name: &str,
    description: &str,
    items: &[CustomPackWordInput],
) -> Result<usize, DbError> {
    conn.execute_batch("BEGIN IMMEDIATE;")?;
    let res = (|| -> Result<usize, DbError> {
        conn.execute(
            "INSERT INTO vocab_packs (slug, name, description, pack_type, is_enabled, is_builtin, priority)
             VALUES (?1, ?2, ?3, 'custom', 1, 0, 200)
             ON CONFLICT(slug) DO UPDATE SET name = excluded.name, description = excluded.description",
            params![slug, name, description],
        )?;
        let pack_id: i64 = conn.query_row(
            "SELECT id FROM vocab_packs WHERE slug = ?1",
            [slug],
            |r| r.get(0),
        )?;
        // Clear previous memberships if re-importing an existing custom pack slug
        conn.execute("DELETE FROM pack_words WHERE pack_id = ?1", [pack_id])?;

        let mut inserted = 0usize;
        for (idx, item) in items.iter().enumerate() {
            let norm = item.lemma.trim().to_lowercase();
            if norm.is_empty() || item.meaning_vi_short.trim().is_empty() {
                continue;
            }
            let item_type = match item.item_type.trim().to_lowercase().as_str() {
                "collocation" => "collocation",
                "phrasal_verb" => "phrasal_verb",
                "academic_chunk" | "chunk" => "academic_chunk",
                _ => "word",
            };
            let stage = match item.stage.trim().to_lowercase().as_str() {
                "foundation" => "foundation",
                "academic" => "academic",
                "advanced" => "advanced",
                _ => "intermediate",
            };
            let pos = if item.pos.trim().is_empty() {
                if item_type == "word" { "noun" } else { item_type }
            } else {
                item.pos.trim()
            };
            let ckey = if item_type == "word" {
                format!("{norm}::{}", pos.to_lowercase())
            } else {
                format!("{norm}::{item_type}")
            };
            let example = if item.example_en.trim().is_empty() {
                format!("Practice using \"{}\" in context.", item.lemma.trim())
            } else {
                item.example_en.trim().to_string()
            };

            conn.execute(
                "INSERT INTO words (
                    canonical_key, lemma, pos, item_type, ipa_uk, ipa_us,
                    meaning_vi_short, example_en, collocation, stage, cefr_ref, topic,
                    source, verification_status, is_custom
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'user_custom_pack', 'user_added', 1)
                 ON CONFLICT(canonical_key) DO NOTHING",
                params![
                    ckey,
                    item.lemma.trim(),
                    pos,
                    item_type,
                    item.ipa_uk.trim(),
                    item.ipa_us.trim(),
                    item.meaning_vi_short.trim(),
                    example,
                    item.collocation.trim(),
                    stage,
                    item.cefr_ref.trim(),
                    item.topic.trim(),
                ],
            )?;

            let word_id: i64 = conn.query_row(
                "SELECT id FROM words WHERE canonical_key = ?1",
                [&ckey],
                |r| r.get(0),
            )?;
            conn.execute(
                "INSERT OR IGNORE INTO user_word_state (word_id, status, added_reason)
                 VALUES (?1, 'unseen', ?2)",
                params![word_id, format!("pack:{slug}")],
            )?;
            conn.execute(
                "INSERT OR IGNORE INTO pack_words (pack_id, word_id, sort_order) VALUES (?1, ?2, ?3)",
                params![pack_id, word_id, idx as i64],
            )?;
            inserted += 1;
        }
        Ok(inserted)
    })();

    match res {
        Ok(n) => {
            conn.execute_batch("COMMIT;")?;
            Ok(n)
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(e)
        }
    }
}

pub fn sync_builtin_stage_packs(conn: &Connection, active_stages: &[String]) -> Result<(), DbError> {
    let mapping = [
        ("stage_foundation", "foundation"),
        ("stage_intermediate", "intermediate"),
        ("stage_academic", "academic"),
        ("stage_advanced", "advanced"),
    ];
    for (slug, stage) in mapping {
        let enabled = active_stages.is_empty() || active_stages.iter().any(|s| s == stage);
        set_pack_enabled(conn, slug, enabled)?;
    }
    Ok(())
}

/// Returns deduplicated word IDs matching enabled packs + active `LearningModeConfig` filters.
///
/// Pack eligibility semantics:
///   - Included if the word belongs to any enabled `custom` pack (exempt from built-in stage/topic filters), OR
///   - Included if it belongs to built-in packs and NONE of its built-in packs are disabled, OR
///   - Included if it belongs to no packs at all (unpacked/legacy seed rows).
pub fn query_eligible_word_ids(
    conn: &Connection,
    mode: &LearningModeConfig,
) -> Result<Vec<(i64, String)>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT w.id, w.item_type, w.stage, w.topic, w.is_custom,
                EXISTS (
                  SELECT 1 FROM pack_words pw
                  JOIN vocab_packs vp ON vp.id = pw.pack_id
                  WHERE pw.word_id = w.id AND vp.pack_type = 'custom' AND vp.is_enabled = 1
                ) AS in_enabled_custom,
                w.cefr_ref,
                w.frequency_rank
         FROM words w
         LEFT JOIN user_word_state u ON u.word_id = w.id
         WHERE COALESCE(u.is_ignored, 0) = 0
           AND (
             EXISTS (
                SELECT 1 FROM pack_words pw
                JOIN vocab_packs vp ON vp.id = pw.pack_id
                WHERE pw.word_id = w.id AND vp.pack_type = 'custom' AND vp.is_enabled = 1
             )
             OR (
                EXISTS (
                   SELECT 1 FROM pack_words pw
                   JOIN vocab_packs vp ON vp.id = pw.pack_id
                   WHERE pw.word_id = w.id AND vp.is_builtin = 1
                )
                AND NOT EXISTS (
                   SELECT 1 FROM pack_words pw
                   JOIN vocab_packs vp ON vp.id = pw.pack_id
                   WHERE pw.word_id = w.id AND vp.is_builtin = 1 AND vp.is_enabled = 0
                )
             )
             OR NOT EXISTS (SELECT 1 FROM pack_words pw WHERE pw.word_id = w.id)
           )
         ORDER BY w.frequency_rank ASC, w.id ASC",
    )?;

    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)? != 0,
            r.get::<_, i64>(5)? != 0,
            r.get::<_, String>(6)?,
        ))
    })?;

    let mut out = Vec::new();
    for row in rows {
        let (id, item_type, stage, topic, is_custom, in_enabled_custom, cefr_ref) = row?;
        if !mode.content_focus.matches_item_type(&item_type) {
            continue;
        }
        if !is_custom && !in_enabled_custom {
            if !cefr_within_max(&cefr_ref, mode.max_cefr_level.as_deref()) {
                continue;
            }
            if !mode.active_stages.is_empty() && !mode.active_stages.iter().any(|s| s == &stage) {
                continue;
            }
            if !mode.active_topics.is_empty() && !mode.active_topics.iter().any(|t| t == &topic) {
                continue;
            }
        }
        out.push((id, item_type));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::db::seed_loader::ensure_core_dataset_seeded;
    use crate::learning::modes::ContentFocusMode;

    #[test]
    fn test_overlapping_packs_deduplicate_by_word_id_and_share_fsrs_state() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        // Import custom pack containing "Significant" (which already exists in built-in packs!)
        let custom_items = vec![
            CustomPackWordInput {
                lemma: "Significant".to_string(),
                pos: "adj".to_string(),
                item_type: "word".to_string(),
                ipa_uk: "/sɪɡˈnɪf.ɪ.kənt/".to_string(),
                ipa_us: "/sɪɡˈnɪf.ə.kənt/".to_string(),
                meaning_vi_short: "Đáng kể".to_string(),
                example_en: "A significant shift.".to_string(),
                collocation: "significant impact".to_string(),
                stage: "intermediate".to_string(),
                cefr_ref: "B2".to_string(),
                topic: "Science".to_string(),
            },
            CustomPackWordInput {
                lemma: "deploy to production".to_string(),
                pos: "collocation".to_string(),
                item_type: "collocation".to_string(),
                ipa_uk: "/dɪˈplɔɪ tuː prəˈdʌk.ʃən/".to_string(),
                ipa_us: "/dɪˈplɔɪ tu prəˈdʌk.ʃən/".to_string(),
                meaning_vi_short: "triển khai lên môi trường thật".to_string(),
                example_en: "We deploy to production after tests pass.".to_string(),
                collocation: "".to_string(),
                stage: "intermediate".to_string(),
                cefr_ref: "B2".to_string(),
                topic: "Technology".to_string(),
            },
        ];

        let count = import_custom_pack(
            &conn,
            "mod_dev_english",
            "Developer English Mod",
            "Tech & coding collocations",
            &custom_items,
        )
        .expect("import custom pack");
        assert_eq!(count, 2);

        // "significant::adj" MUST still exist only ONCE in words & user_word_state!
        let sig_rows: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM words WHERE canonical_key = 'significant::adj'",
                [],
                |r| r.get(0),
            )
            .expect("count significant");
        assert_eq!(sig_rows, 1);

        // Query eligible IDs -> zero duplicate word_ids!
        let eligible = query_eligible_word_ids(&conn, &LearningModeConfig::default())
            .expect("query eligible");
        let unique: std::collections::HashSet<i64> = eligible.iter().map(|(id, _)| *id).collect();
        assert_eq!(unique.len(), eligible.len());
    }

    #[test]
    fn test_content_focus_modes_filter_words_vs_phrases() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let mut words_only = LearningModeConfig::default();
        words_only.max_cefr_level = None;
        words_only.content_focus = ContentFocusMode::WordsOnly;
        let w_ids = query_eligible_word_ids(&conn, &words_only).expect("words only");
        assert!(w_ids.len() >= 2100);
        assert!(w_ids.iter().all(|(_, t)| t == "word"));

        let mut phrases_only = LearningModeConfig::default();
        phrases_only.max_cefr_level = None;
        phrases_only.content_focus = ContentFocusMode::PhrasesAndChunks;
        let p_ids = query_eligible_word_ids(&conn, &phrases_only).expect("phrases only");
        assert!(p_ids.len() >= 1400);
        assert!(p_ids.iter().all(|(_, t)| t != "word"));
    }

    #[test]
    fn test_max_cefr_b2_strictly_excludes_c1_and_c2() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        // Default LearningModeConfig enforces max_cefr_level = Some("B2")
        let b2_mode = LearningModeConfig::default();
        assert_eq!(b2_mode.max_cefr_level.as_deref(), Some("B2"));
        let eligible = query_eligible_word_ids(&conn, &b2_mode).expect("query b2");
        assert!(eligible.len() >= 2000, "B2 pool should retain 2000+ A1-B2 items");

        for (wid, _) in &eligible {
            let cefr: String = conn
                .query_row("SELECT cefr_ref FROM words WHERE id = ?1", [wid], |r| r.get(0))
                .expect("cefr");
            assert!(
                matches!(cefr.as_str(), "A1" | "A2" | "B1" | "B2"),
                "Found non-B2 word id={wid} cefr={cefr} inside B2 ceiling pool!"
            );
        }

        // B1 cap must exclude B2, C1, C2
        let mut b1_mode = b2_mode.clone();
        b1_mode.max_cefr_level = Some("B1".to_string());
        let b1_eligible = query_eligible_word_ids(&conn, &b1_mode).expect("query b1");
        assert!(b1_eligible.len() < eligible.len() && b1_eligible.len() >= 500);
        for (wid, _) in &b1_eligible {
            let cefr: String = conn
                .query_row("SELECT cefr_ref FROM words WHERE id = ?1", [wid], |r| r.get(0))
                .expect("cefr");
            assert!(matches!(cefr.as_str(), "A1" | "A2" | "B1"));
        }
    }

    #[test]
    fn test_disabling_builtin_stage_pack_excludes_its_words() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let all_before = query_eligible_word_ids(&conn, &LearningModeConfig::default())
            .expect("before disable")
            .len();

        let foundation_count: usize = conn
            .query_row(
                "SELECT COUNT(*) FROM words WHERE stage = 'foundation'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .expect("count foundation") as usize;
        assert!(foundation_count >= 500);

        set_pack_enabled(&conn, "stage_foundation", false).expect("disable foundation");
        let after = query_eligible_word_ids(&conn, &LearningModeConfig::default())
            .expect("after disable")
            .len();
        assert_eq!(
            all_before - after,
            foundation_count,
            "disabling stage_foundation should exclude exact foundation count"
        );

        // Re-enabling restores full deck
        set_pack_enabled(&conn, "stage_foundation", true).expect("re-enable foundation");
        let restored = query_eligible_word_ids(&conn, &LearningModeConfig::default())
            .expect("restored")
            .len();
        assert_eq!(restored, all_before);
    }

    #[test]
    fn test_custom_pack_deduplicates_academic_chunks_and_bypasses_builtin_stage_filter() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let custom = vec![
            CustomPackWordInput {
                lemma: "in a nutshell".to_string(),
                pos: "chunk".to_string(),
                item_type: "academic_chunk".to_string(),
                ipa_uk: "/ɪn ə ˈnʌt.ʃel/".to_string(),
                ipa_us: "/ɪn ə ˈnʌt.ʃel/".to_string(),
                meaning_vi_short: "tóm gọn lại".to_string(),
                example_en: "In a nutshell, focus wins.".to_string(),
                collocation: "".to_string(),
                stage: "intermediate".to_string(),
                cefr_ref: "B2".to_string(),
                topic: "Daily Life".to_string(),
            },
            CustomPackWordInput {
                lemma: "Significant".to_string(),
                pos: "adj".to_string(),
                item_type: "word".to_string(),
                ipa_uk: "/sɪɡˈnɪf.ɪ.kənt/".to_string(),
                ipa_us: "/sɪɡˈnɪf.ə.kənt/".to_string(),
                meaning_vi_short: "Đáng kể".to_string(),
                example_en: "A significant result.".to_string(),
                collocation: "significant impact".to_string(),
                stage: "intermediate".to_string(),
                cefr_ref: "B2".to_string(),
                topic: "Science".to_string(),
            },
        ];
        import_custom_pack(&conn, "my_focus", "My Focus", "Custom", &custom).expect("import");

        // "in a nutshell" MUST deduplicate against core `in a nutshell::academic_chunk`!
        let chunk_rows: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM words WHERE LOWER(lemma) = 'in a nutshell'",
                [],
                |r| r.get(0),
            )
            .expect("count chunk");
        assert_eq!(chunk_rows, 1);

        // Even when active_stages restricts built-ins to "foundation", "Significant" (intermediate)
        // MUST stay eligible because it belongs to the enabled custom pack "my_focus"!
        let sig_id: i64 = conn
            .query_row(
                "SELECT id FROM words WHERE canonical_key = 'significant::adj'",
                [],
                |r| r.get(0),
            )
            .expect("sig id");
        let mut foundation_only = LearningModeConfig::default();
        foundation_only.active_stages = vec!["foundation".to_string()];
        let eligible = query_eligible_word_ids(&conn, &foundation_only).expect("query");
        assert!(eligible.iter().any(|(id, _)| *id == sig_id));
    }
}
