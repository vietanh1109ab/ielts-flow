-- v1.2.2: Explicit 3-correct-quiz mastery tracking (`quiz_correct_count >= 3` required to mark a word mastered)
ALTER TABLE user_word_state ADD COLUMN quiz_correct_count INTEGER NOT NULL DEFAULT 0;

-- Backfill from actual active recall history
UPDATE user_word_state
SET quiz_correct_count = COALESCE(
    (SELECT COUNT(*) FROM review_logs r WHERE r.word_id = user_word_state.word_id AND r.is_correct = 1),
    0
);

-- Enforce invariant: any word with fewer than 3 correct quiz recalls is NOT yet mastered
UPDATE user_word_state
SET status = CASE WHEN quiz_correct_count > 0 THEN 'reviewing' ELSE 'learning' END
WHERE status = 'mastered' AND quiz_correct_count < 3;
