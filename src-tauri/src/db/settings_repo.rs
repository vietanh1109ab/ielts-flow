use rusqlite::{Connection, OptionalExtension};

use crate::db::migrations::DbError;
use crate::overlay::config::{AppSettings, WordCardDto};

const SETTINGS_KEY: &str = "app_settings_v1";

pub fn load_settings(conn: &Connection) -> Result<AppSettings, DbError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            [SETTINGS_KEY],
            |row| row.get(0),
        )
        .optional()?;

    match raw {
        Some(json) => {
            let mut parsed: AppSettings = serde_json::from_str(&json)?;
            let mut migrated = false;
            // One-time upgrade for pre-v2 saved DBs: Top-Left + Alt+1 / Alt+2
            if !json.contains("\"unifiedSingleOverlayV2\"") {
                let defaults = AppSettings::default();
                parsed.hotkey_interactive = defaults.hotkey_interactive;
                parsed.hotkey_quick_hide = defaults.hotkey_quick_hide;
                parsed.hotkey_quick_dict = defaults.hotkey_quick_dict;
                parsed.interactive_timeout_sec = defaults.interactive_timeout_sec;
                parsed.vocab_overlay.anchor = defaults.vocab_overlay.anchor;
                parsed.vocab_overlay.offset_x = defaults.vocab_overlay.offset_x;
                parsed.vocab_overlay.offset_y = defaults.vocab_overlay.offset_y;
                parsed.unified_single_overlay_v2 = true;
                migrated = true;
            }
            // One-time upgrade for v3: keep card surface crisp & readable while making BORDER 100% transparent (0.0)!
            if !json.contains("\"borderlessFrostedV3\"") {
                parsed.opacity = 0.93;
                parsed.border_opacity = 0.0;
                parsed.vocab_overlay.width = parsed.vocab_overlay.width.max(416.0);
                parsed.borderless_frosted_v3 = true;
                migrated = true;
            }
            // One-time upgrade for v4: raise frosted opacity floor to 0.93 so busy IDE text never bleeds through!
            if !json.contains("\"crispFrostedV4\"") {
                if parsed.opacity < 0.93 {
                    parsed.opacity = 0.93;
                }
                parsed.border_opacity = 0.0;
                parsed.crisp_frosted_v4 = true;
                migrated = true;
            }
            // One-time upgrade for v5: B2-and-below default CEFR ceiling + auto-speak on word change + Alt+3 replay!
            if !json.contains("\"b2AndAudioV5\"") {
                parsed.learning_mode.max_cefr_level = Some("B2".to_string());
                parsed.auto_speak_on_word_change = true;
                if parsed.hotkey_replay_audio.trim().is_empty() {
                    parsed.hotkey_replay_audio = "Alt+3".to_string();
                }
                parsed.b2_and_audio_v5 = true;
                migrated = true;
            }
            if migrated {
                let _ = save_settings(conn, &parsed);
            }
            Ok(parsed)
        }
        None => Ok(AppSettings::default()),
    }
}

pub fn save_settings(conn: &Connection, settings: &AppSettings) -> Result<(), DbError> {
    let json = serde_json::to_string(settings)?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?1, ?2, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = datetime('now')",
        rusqlite::params![SETTINGS_KEY, json],
    )?;
    Ok(())
}

pub fn list_words(conn: &Connection) -> Result<Vec<WordCardDto>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT w.id, w.lemma, w.pos, w.item_type, w.ipa_uk, w.ipa_us, w.meaning_vi_short,
                w.example_en, w.example_vi, w.collocation, w.stage, w.cefr_ref, w.topic,
                COALESCE(u.is_favorite, 0), COALESCE(u.status, 'unseen'),
                COALESCE(u.quiz_correct_count, 0)
         FROM words w
         LEFT JOIN user_word_state u ON u.word_id = w.id
         ORDER BY w.frequency_rank ASC, w.id ASC",
    )?;

    let rows = stmt.query_map([], |row| {
        let fav_int: i64 = row.get(13)?;
        Ok(WordCardDto {
            id: row.get(0)?,
            lemma: row.get(1)?,
            pos: row.get(2)?,
            item_type: row.get(3)?,
            ipa_uk: row.get(4)?,
            ipa_us: row.get(5)?,
            meaning_vi: row.get(6)?,
            example_en: row.get(7)?,
            example_vi: row.get(8)?,
            collocation: row.get(9)?,
            stage: row.get(10)?,
            cefr_ref: row.get(11)?,
            topic: row.get(12)?,
            is_favorite: fav_int != 0,
            status: row.get(14)?,
            quiz_correct_count: row.get::<_, i64>(15)?.max(0) as u32,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn count_known_words(conn: &Connection) -> Result<usize, DbError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM user_word_state WHERE status = 'known'",
        [],
        |row| row.get(0),
    )?;
    Ok(count.max(0) as usize)
}

pub fn toggle_word_favorite(conn: &Connection, word_id: i64) -> Result<bool, DbError> {
    conn.execute(
        "INSERT OR IGNORE INTO user_word_state (word_id, status, is_favorite)
         VALUES (?1, 'learning', 0)",
        [word_id],
    )?;
    conn.execute(
        "UPDATE user_word_state
         SET is_favorite = CASE WHEN is_favorite = 0 THEN 1 ELSE 0 END,
             updated_at = datetime('now')
         WHERE word_id = ?1",
        [word_id],
    )?;
    let is_fav: i64 = conn.query_row(
        "SELECT is_favorite FROM user_word_state WHERE word_id = ?1",
        [word_id],
        |row| row.get(0),
    )?;
    Ok(is_fav != 0)
}

pub fn update_word_status(
    conn: &Connection,
    word_id: i64,
    status: &str,
) -> Result<(), DbError> {
    let normalized = match status {
        "known" => "known",
        _ => "learning",
    };
    conn.execute(
        "INSERT INTO user_word_state (word_id, status, updated_at)
         VALUES (?1, ?2, datetime('now'))
         ON CONFLICT(word_id) DO UPDATE SET
           status = excluded.status,
           updated_at = datetime('now')",
        rusqlite::params![word_id, normalized],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::overlay::config::{FrameTheme, VocabDisplayMode};

    #[test]
    fn test_settings_default_when_empty_and_persist_roundtrip() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("run migrations");

        let default_loaded = load_settings(&conn).expect("load default settings");
        assert_eq!(default_loaded, AppSettings::default());

        let mut custom = default_loaded.clone();
        custom.theme = FrameTheme::CozyChibiCat;
        custom.vocab_mode = VocabDisplayMode::Full;
        custom.opacity = 0.72;
        custom.vocab_overlay.position_locked = true;
        custom.vocab_overlay.offset_x = 42.0;

        save_settings(&conn, &custom).expect("save custom settings");
        let reloaded = load_settings(&conn).expect("reload settings");
        assert_eq!(reloaded, custom);
    }

    #[test]
    fn test_seed_words_available_and_state_mutations_persist() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("run migrations");

        let words = list_words(&conn).expect("list words");
        assert_eq!(words.len(), 5);
        assert_eq!(words[0].lemma, "Significant");
        assert!(!words[0].is_favorite);

        let fav = toggle_word_favorite(&conn, words[0].id).expect("toggle favorite");
        assert!(fav);
        update_word_status(&conn, words[0].id, "known").expect("mark known");

        let updated = list_words(&conn).expect("re-list words");
        assert!(updated[0].is_favorite);
        assert_eq!(updated[0].status, "known");
    }

    #[test]
    fn test_partial_settings_json_uses_serde_defaults() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("run migrations");

        conn.execute(
            "INSERT INTO app_settings (key, value_json) VALUES ('app_settings_v1', '{\"theme\":\"obsidian_glass\"}')",
            [],
        )
        .expect("insert partial json");

        let loaded = load_settings(&conn).expect("load partial settings with defaults");
        assert_eq!(loaded.theme, FrameTheme::ObsidianGlass);
        assert_eq!(loaded.vocab_mode, AppSettings::default().vocab_mode);
    }

    #[test]
    fn test_known_count_does_not_double_count_repeated_known_marks() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("run migrations");
        let words = list_words(&conn).expect("list words");
        assert_eq!(count_known_words(&conn).expect("count initial"), 0);

        update_word_status(&conn, words[0].id, "known").expect("mark known 1");
        update_word_status(&conn, words[0].id, "known").expect("mark known repeat");
        assert_eq!(count_known_words(&conn).expect("count after repeat"), 1);

        update_word_status(&conn, words[0].id, "learning").expect("revert to learning");
        assert_eq!(count_known_words(&conn).expect("count after revert"), 0);
    }
}
