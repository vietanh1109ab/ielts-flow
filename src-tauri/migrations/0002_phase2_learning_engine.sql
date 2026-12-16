-- Phase 2 Schema Upgrade: 3,600+ Words & Lexical Chunks, Packs/Mods, FSRS-6 & Dual-Track Telemetry
-- Strictly additive & non-destructive: preserves all Phase 1 app_settings, favorites, and word states.

ALTER TABLE words ADD COLUMN item_type TEXT NOT NULL DEFAULT 'word';
ALTER TABLE words ADD COLUMN meaning_vi_detail TEXT NOT NULL DEFAULT '';
ALTER TABLE words ADD COLUMN definition_en TEXT NOT NULL DEFAULT '';
ALTER TABLE words ADD COLUMN nuance_note TEXT NOT NULL DEFAULT '';
ALTER TABLE words ADD COLUMN example_vi TEXT NOT NULL DEFAULT '';
ALTER TABLE words ADD COLUMN frequency_rank INTEGER NOT NULL DEFAULT 5000;
ALTER TABLE words ADD COLUMN source TEXT NOT NULL DEFAULT 'NGSL/NAWL/CEFR-J/FVDP/ipa-dict';
ALTER TABLE words ADD COLUMN audio_uk_url TEXT NOT NULL DEFAULT '';
ALTER TABLE words ADD COLUMN audio_us_url TEXT NOT NULL DEFAULT '';
ALTER TABLE words ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 0;

-- FSRS-6 & Dual-Track Memory columns on user_word_state
ALTER TABLE user_word_state ADD COLUMN stability REAL NOT NULL DEFAULT 0.0;
ALTER TABLE user_word_state ADD COLUMN difficulty REAL NOT NULL DEFAULT 5.0;
ALTER TABLE user_word_state ADD COLUMN reps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN due_at_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN last_review_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN recognition_score REAL NOT NULL DEFAULT 0.0;
ALTER TABLE user_word_state ADD COLUMN production_score REAL NOT NULL DEFAULT 0.0;
ALTER TABLE user_word_state ADD COLUMN active_exposure_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN last_exposed_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN first_exposed_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN is_ignored INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_word_state ADD COLUMN added_reason TEXT NOT NULL DEFAULT 'core_curriculum';

-- Structured auxiliary lexical tables
CREATE TABLE IF NOT EXISTS word_examples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    sentence_en TEXT NOT NULL,
    translation_vi TEXT NOT NULL DEFAULT '',
    register TEXT NOT NULL DEFAULT 'neutral',
    is_primary INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS word_collocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    phrase_en TEXT NOT NULL,
    meaning_vi TEXT NOT NULL DEFAULT '',
    example_en TEXT NOT NULL DEFAULT '',
    is_primary INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS word_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    related_word TEXT NOT NULL,
    relation_type TEXT NOT NULL DEFAULT 'word_family',
    note TEXT NOT NULL DEFAULT ''
);

-- Modular Vocabulary Packs ("Mods" & Custom Decks)
CREATE TABLE IF NOT EXISTS vocab_packs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    pack_type TEXT NOT NULL DEFAULT 'builtin_stage',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    is_builtin INTEGER NOT NULL DEFAULT 1,
    priority INTEGER NOT NULL DEFAULT 100,
    version TEXT NOT NULL DEFAULT '1.0',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pack_words (
    pack_id INTEGER NOT NULL REFERENCES vocab_packs(id) ON DELETE CASCADE,
    word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (pack_id, word_id)
);

-- Active Recall Review Logs & Per-Question-Type Weakness Analytics
CREATE TABLE IF NOT EXISTS review_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    source_surface TEXT NOT NULL DEFAULT 'review_overlay',
    question_type TEXT NOT NULL DEFAULT 'en_to_vi',
    rating INTEGER NOT NULL,
    is_correct INTEGER NOT NULL,
    response_ms INTEGER NOT NULL DEFAULT 0,
    used_hint INTEGER NOT NULL DEFAULT 0,
    prev_stability REAL NOT NULL DEFAULT 0.0,
    new_stability REAL NOT NULL DEFAULT 0.0,
    prev_difficulty REAL NOT NULL DEFAULT 5.0,
    new_difficulty REAL NOT NULL DEFAULT 5.0,
    scheduled_days REAL NOT NULL DEFAULT 0.0,
    reviewed_at_epoch INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS word_question_stats (
    word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    question_type TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    avg_response_ms INTEGER NOT NULL DEFAULT 0,
    last_wrong_epoch INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (word_id, question_type)
);

CREATE TABLE IF NOT EXISTS daily_metrics (
    date_ymd TEXT PRIMARY KEY,
    new_words_introduced INTEGER NOT NULL DEFAULT 0,
    reviews_completed INTEGER NOT NULL DEFAULT 0,
    reviews_correct INTEGER NOT NULL DEFAULT 0,
    words_mastered_delta INTEGER NOT NULL DEFAULT 0,
    active_study_seconds INTEGER NOT NULL DEFAULT 0,
    passive_exposures INTEGER NOT NULL DEFAULT 0
);

-- Fast FTS5 full-text search index for Vocabulary Library & lookup
CREATE VIRTUAL TABLE IF NOT EXISTS words_fts USING fts5(
    lemma,
    meaning_vi_short,
    collocation,
    topic,
    content='words',
    content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS words_ai AFTER INSERT ON words BEGIN
  INSERT INTO words_fts(rowid, lemma, meaning_vi_short, collocation, topic)
  VALUES (new.id, new.lemma, new.meaning_vi_short, new.collocation, new.topic);
END;

CREATE TRIGGER IF NOT EXISTS words_ad AFTER DELETE ON words BEGIN
  INSERT INTO words_fts(words_fts, rowid, lemma, meaning_vi_short, collocation, topic)
  VALUES('delete', old.id, old.lemma, old.meaning_vi_short, old.collocation, old.topic);
END;

CREATE TRIGGER IF NOT EXISTS words_au AFTER UPDATE ON words BEGIN
  INSERT INTO words_fts(words_fts, rowid, lemma, meaning_vi_short, collocation, topic)
  VALUES('delete', old.id, old.lemma, old.meaning_vi_short, old.collocation, old.topic);
  INSERT INTO words_fts(rowid, lemma, meaning_vi_short, collocation, topic)
  VALUES (new.id, new.lemma, new.meaning_vi_short, new.collocation, new.topic);
END;

-- Backfill existing Phase 1 words into FTS5
INSERT INTO words_fts(rowid, lemma, meaning_vi_short, collocation, topic)
SELECT id, lemma, meaning_vi_short, collocation, topic FROM words;

-- Performance indexes (< 2ms scheduling queries)
CREATE INDEX IF NOT EXISTS idx_uws_status_due ON user_word_state(status, due_at_epoch);
CREATE INDEX IF NOT EXISTS idx_uws_exposed ON user_word_state(last_exposed_epoch);
CREATE INDEX IF NOT EXISTS idx_words_stage_topic_type ON words(stage, topic, item_type, frequency_rank);
CREATE INDEX IF NOT EXISTS idx_pack_words_word ON pack_words(word_id);
CREATE INDEX IF NOT EXISTS idx_review_logs_time ON review_logs(reviewed_at_epoch DESC);
