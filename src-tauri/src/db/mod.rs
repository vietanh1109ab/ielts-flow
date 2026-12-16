pub mod backup;
pub mod dict_repo;
pub mod library_repo;
pub mod migrations;
pub mod pack_repo;
pub mod seed_loader;
pub mod settings_repo;

use std::path::Path;
use rusqlite::Connection;
use crate::db::migrations::{run_migrations_with_backup, DbError};
use crate::db::seed_loader::ensure_core_dataset_seeded;

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let backup_dir = path.parent().map(|p| p.join("backups"));
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        run_migrations_with_backup(&conn, backup_dir.as_deref())?;
        let _ = ensure_core_dataset_seeded(&conn)?;
        Ok(Self { conn })
    }

    #[cfg(test)]
    pub fn from_connection(conn: Connection) -> Self {
        Self { conn }
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    pub fn replace_connection(&mut self, conn: Connection) {
        self.conn = conn;
    }
}
