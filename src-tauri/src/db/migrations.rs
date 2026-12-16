use std::path::Path;

use rusqlite::Connection;
use thiserror::Error;

use crate::db::backup::{create_snapshot_backup, MAX_ROLLING_BACKUPS};

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub const MIGRATION_0001_SQL: &str = include_str!("../../migrations/0001_phase1_core.sql");
pub const MIGRATION_0002_SQL: &str =
    include_str!("../../migrations/0002_phase2_learning_engine.sql");
pub const MIGRATION_0003_SQL: &str =
    include_str!("../../migrations/0003_phase5_smart_features.sql");
pub const MIGRATION_0004_SQL: &str =
    include_str!("../../migrations/0004_v122_mastery_and_examples.sql");

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_phase1_core",
        sql: MIGRATION_0001_SQL,
    },
    Migration {
        version: 2,
        name: "0002_phase2_learning_engine",
        sql: MIGRATION_0002_SQL,
    },
    Migration {
        version: 3,
        name: "0003_phase5_smart_features",
        sql: MIGRATION_0003_SQL,
    },
    Migration {
        version: 4,
        name: "0004_v122_mastery_and_examples",
        sql: MIGRATION_0004_SQL,
    },
];

pub fn run_migrations(conn: &Connection) -> Result<(), DbError> {
    run_migrations_with_backup(conn, None)
}

pub fn run_migrations_with_backup(
    conn: &Connection,
    backup_dir: Option<&Path>,
) -> Result<(), DbError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );",
    )?;

    let current_version: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |r| r.get(0),
    )?;

    let pending: Vec<&Migration> = MIGRATIONS
        .iter()
        .filter(|m| m.version > current_version)
        .collect();

    // Auto-backup existing database before applying any schema upgrade migration
    if current_version > 0 && !pending.is_empty() {
        if let Some(dir) = backup_dir {
            let _ = create_snapshot_backup(
                conn,
                dir,
                "pre_migration",
                &format!("v{current_version}"),
                MAX_ROLLING_BACKUPS,
            );
        }
    }

    for m in pending {
        conn.execute_batch("BEGIN IMMEDIATE;")?;
        let result = (|| -> Result<(), DbError> {
            conn.execute_batch(m.sql)?;
            conn.execute(
                "INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)",
                rusqlite::params![m.version, m.name],
            )?;
            Ok(())
        })();

        match result {
            Ok(()) => conn.execute_batch("COMMIT;")?,
            Err(err) => {
                let _ = conn.execute_batch("ROLLBACK;");
                return Err(err);
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_migrations_apply_once_and_are_idempotent() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("first migration run");
        run_migrations(&conn).expect("second idempotent migration run");

        let applied_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
            .expect("count migrations");
        assert_eq!(applied_count, 4);

        let seed_words: i64 = conn
            .query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0))
            .expect("count words");
        assert_eq!(seed_words, 5);
    }

    #[test]
    fn test_v1_to_v2_upgrade_preserves_phase1_state() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        // Apply ONLY v1 manually to simulate an existing Phase 1 user database
        conn.execute_batch(MIGRATION_0001_SQL).expect("apply v1");
        conn.execute(
            "INSERT INTO schema_migrations (version, name) VALUES (1, '0001_phase1_core')",
            [],
        )
        .expect("record v1");
        conn.execute(
            "UPDATE user_word_state SET is_favorite = 1, status = 'known' WHERE word_id = 1",
            [],
        )
        .expect("set phase 1 user state");

        // Now run full migrations (must apply v2 cleanly and preserve Phase 1 state!)
        run_migrations(&conn).expect("upgrade v1 -> v2");

        let (fav, status, stab): (i64, String, f64) = conn
            .query_row(
                "SELECT is_favorite, status, stability FROM user_word_state WHERE word_id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .expect("verify upgraded row");
        assert_eq!(fav, 1);
        assert_eq!(status, "known");
        assert_eq!(stab, 0.0);
    }
}
