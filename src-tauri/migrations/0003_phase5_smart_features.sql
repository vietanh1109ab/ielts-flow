-- Phase 5: 45,000-entry Offline Quick Dictionary + Placement Test History (Additive)

CREATE TABLE IF NOT EXISTS dict_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    headword TEXT NOT NULL,
    headword_lower TEXT NOT NULL UNIQUE,
    pos TEXT NOT NULL DEFAULT 'other',
    ipa_uk TEXT NOT NULL DEFAULT '',
    ipa_us TEXT NOT NULL DEFAULT '',
    meaning_vi TEXT NOT NULL,
    meaning_detail TEXT NOT NULL DEFAULT '',
    example_en TEXT NOT NULL DEFAULT '',
    collocation TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_dict_entries_lower ON dict_entries(headword_lower);

CREATE VIRTUAL TABLE IF NOT EXISTS dict_entries_fts USING fts5(
    headword,
    meaning_vi,
    content='dict_entries',
    content_rowid='id',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS trg_dict_entries_ai AFTER INSERT ON dict_entries BEGIN
    INSERT INTO dict_entries_fts(rowid, headword, meaning_vi)
    VALUES (new.id, new.headword, new.meaning_vi);
END;

CREATE TRIGGER IF NOT EXISTS trg_dict_entries_ad AFTER DELETE ON dict_entries BEGIN
    INSERT INTO dict_entries_fts(dict_entries_fts, rowid, headword, meaning_vi)
    VALUES ('delete', old.id, old.headword, old.meaning_vi);
END;

CREATE TABLE IF NOT EXISTS placement_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    completed_at_epoch INTEGER NOT NULL,
    total_questions INTEGER NOT NULL,
    correct_answers INTEGER NOT NULL,
    estimated_stage TEXT NOT NULL,
    recommended_stages_json TEXT NOT NULL,
    recommended_daily_cap INTEGER NOT NULL,
    applied INTEGER NOT NULL DEFAULT 0
);
