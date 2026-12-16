use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::db::migrations::DbError;

pub const MAX_ROLLING_BACKUPS: usize = 7;

/// Creates an atomic SQLite snapshot using `VACUUM INTO` via a temporary sibling file,
/// preserving any existing destination backup until the new snapshot succeeds, then keeps
/// only the most recent `max_keep` backup files matching `prefix`.
pub fn create_snapshot_backup(
    conn: &Connection,
    backup_dir: &Path,
    prefix: &str,
    tag: &str,
    max_keep: usize,
) -> Result<PathBuf, DbError> {
    std::fs::create_dir_all(backup_dir)?;
    let filename = format!("{prefix}_{tag}.db");
    let dest = backup_dir.join(filename);
    let tmp = backup_dir.join(format!("{prefix}_{tag}.tmp.{}.db", std::process::id()));
    if tmp.exists() {
        let _ = std::fs::remove_file(&tmp);
    }

    let tmp_str = tmp.to_string_lossy().to_string();
    if let Err(err) = conn.execute("VACUUM INTO ?1", [&tmp_str]) {
        let _ = std::fs::remove_file(&tmp);
        return Err(DbError::from(err));
    }

    // Atomic replacement on Windows without losing existing backup if rename fails
    let prev_bak = backup_dir.join(format!("{prefix}_{tag}.prev.{}.db", std::process::id()));
    let had_existing = dest.exists();
    if had_existing {
        let _ = std::fs::remove_file(&prev_bak);
        std::fs::rename(&dest, &prev_bak)?;
    }
    if let Err(err) = std::fs::rename(&tmp, &dest) {
        let _ = std::fs::remove_file(&tmp);
        if had_existing && prev_bak.exists() {
            let _ = std::fs::rename(&prev_bak, &dest);
        }
        return Err(DbError::from(err));
    }
    if had_existing {
        let _ = std::fs::remove_file(&prev_bak);
    }

    prune_old_backups(backup_dir, prefix, max_keep)?;
    Ok(dest)
}

fn prune_old_backups(backup_dir: &Path, prefix: &str, max_keep: usize) -> Result<(), DbError> {
    if max_keep == 0 {
        return Ok(());
    }
    let mut matching: Vec<PathBuf> = std::fs::read_dir(backup_dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| {
                    n.starts_with(prefix)
                        && n.ends_with(".db")
                        && !n.contains(".tmp.")
                        && !n.contains(".prev.")
                })
                .unwrap_or(false)
        })
        .collect();

    matching.sort();
    while matching.len() > max_keep {
        let oldest = matching.remove(0);
        let _ = std::fs::remove_file(oldest);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;

    #[test]
    fn test_vacuum_into_backup_and_rolling_pruning() {
        let temp_dir = std::env::temp_dir().join(format!(
            "ielts_flow_backup_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&temp_dir);

        let conn = Connection::open_in_memory().expect("open mem db");
        run_migrations(&conn).expect("migrations");

        for i in 1..=5 {
            let snap = create_snapshot_backup(&conn, &temp_dir, "daily", &format!("2026-12-0{i}"), 3)
                .expect("create snapshot");
            assert!(snap.exists());
            assert!(snap.metadata().unwrap().len() > 0);
        }

        // Overwriting an existing tag atomically keeps backup intact
        let overwritten = create_snapshot_backup(&conn, &temp_dir, "daily", "2026-12-05", 3)
            .expect("overwrite snapshot atomically");
        assert!(overwritten.exists());

        let remaining: Vec<_> = std::fs::read_dir(&temp_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert_eq!(remaining.len(), 3);

        // Verify the newest snapshot is a valid SQLite database with intact schema
        let newest = temp_dir.join("daily_2026-12-05.db");
        let check_conn = Connection::open(&newest).expect("open snapshot");
        let words_count: i64 = check_conn
            .query_row("SELECT COUNT(*) FROM words", [], |r| r.get(0))
            .expect("query snapshot words");
        assert!(words_count >= 5);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
