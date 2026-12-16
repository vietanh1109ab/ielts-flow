-- Phase 1 Core Schema (forward-compatible with Phase 2 full 3,500+ vocabulary & FSRS tables)
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS words (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    canonical_key TEXT NOT NULL UNIQUE,
    lemma TEXT NOT NULL,
    pos TEXT NOT NULL,
    ipa_uk TEXT NOT NULL,
    ipa_us TEXT NOT NULL,
    meaning_vi_short TEXT NOT NULL,
    example_en TEXT NOT NULL,
    collocation TEXT NOT NULL DEFAULT '',
    stage TEXT NOT NULL DEFAULT 'intermediate',
    cefr_ref TEXT NOT NULL DEFAULT 'B2',
    topic TEXT NOT NULL DEFAULT 'Academic',
    verification_status TEXT NOT NULL DEFAULT 'verified',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_word_state (
    word_id INTEGER PRIMARY KEY REFERENCES words(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'learning',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    exposure_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 5 verified IELTS seed words for real persisted Phase 1 verification (Phase 2 expands to 3,500+)
INSERT OR IGNORE INTO words (canonical_key, lemma, pos, ipa_uk, ipa_us, meaning_vi_short, example_en, collocation, stage, cefr_ref, topic)
VALUES
  ('significant::adj', 'Significant', 'adj', '/sɪɡˈnɪf.ɪ.kənt/', '/sɪɡˈnɪf.ə.kənt/', 'Đáng kể, quan trọng', 'A significant improvement.', 'significant impact', 'intermediate', 'B2', 'Academic'),
  ('maintain::verb', 'Maintain', 'verb', '/meɪnˈteɪn/', '/meɪnˈteɪn/', 'Duy trì, giữ vững', 'It is vital to maintain balance.', 'maintain standards', 'intermediate', 'B2', 'Work'),
  ('mitigate::verb', 'Mitigate', 'verb', '/ˈmɪt.ɪ.ɡeɪt/', '/ˈmɪt.ə.ɡeɪt/', 'Giảm thiểu, làm dịu bớt', 'Policies help mitigate climate risks.', 'mitigate the effects', 'academic', 'C1', 'Environment'),
  ('ubiquitous::adj', 'Ubiquitous', 'adj', '/juːˈbɪk.wɪ.təs/', '/juːˈbɪk.wə.təs/', 'Phổ biến khắp nơi', 'Smartphones have become ubiquitous.', 'ubiquitous technology', 'advanced', 'C1', 'Technology'),
  ('sustainable::adj', 'Sustainable', 'adj', '/səˈsteɪ.nə.bəl/', '/səˈsteɪ.nə.bəl/', 'Bền vững, lâu dài', 'Cities need sustainable transport.', 'sustainable growth', 'academic', 'B2', 'Environment');

INSERT OR IGNORE INTO user_word_state (word_id, status, is_favorite, exposure_count)
SELECT id, 'learning', 0, 0 FROM words;
