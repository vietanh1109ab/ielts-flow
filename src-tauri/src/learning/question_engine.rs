//! Phase 3 Adaptive Question Engine & Smart Distractor Generator.
//!
//! Supports all 7 Active Recall question types:
//!   1. `en_to_vi`          (Tier 0 — Recognition)
//!   2. `self_recall`       (Tier 0 — Active Recall Flip)
//!   3. `vi_to_en`          (Tier 1 — Recall)
//!   4. `audio_recognition` (Tier 1 — Listening)
//!   5. `sentence_cloze`    (Tier 2 — Contextual Cloze)
//!   6. `collocation_match` (Tier 2 — IELTS Collocation Partner)
//!   7. `typing_recall`     (Tier 3 — Opt-In Active Typing)

use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::migrations::DbError;
use crate::db::pack_repo::query_eligible_word_ids;
use crate::learning::modes::{cefr_rank, LearningModeConfig};
use crate::learning::scheduler::load_word_card_by_id;
use crate::overlay::config::{ReviewOptionDto, WordCardDto};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuestionType {
    EnToVi,
    ViToEn,
    SentenceCloze,
    CollocationMatch,
    AudioRecognition,
    TypingRecall,
    SelfRecall,
}

impl QuestionType {
    pub fn as_str(self) -> &'static str {
        match self {
            QuestionType::EnToVi => "en_to_vi",
            QuestionType::ViToEn => "vi_to_en",
            QuestionType::SentenceCloze => "sentence_cloze",
            QuestionType::CollocationMatch => "collocation_match",
            QuestionType::AudioRecognition => "audio_recognition",
            QuestionType::TypingRecall => "typing_recall",
            QuestionType::SelfRecall => "self_recall",
        }
    }

    pub fn from_str_opt(raw: &str) -> Option<Self> {
        match raw.trim().to_lowercase().as_str() {
            "en_to_vi" => Some(Self::EnToVi),
            "vi_to_en" => Some(Self::ViToEn),
            "sentence_cloze" | "cloze" => Some(Self::SentenceCloze),
            "collocation_match" | "collocation" => Some(Self::CollocationMatch),
            "audio_recognition" | "audio" => Some(Self::AudioRecognition),
            "typing_recall" | "typing" => Some(Self::TypingRecall),
            "self_recall" | "flip" => Some(Self::SelfRecall),
            _ => None,
        }
    }

    pub fn tier(self) -> u8 {
        match self {
            QuestionType::EnToVi | QuestionType::SelfRecall => 0,
            QuestionType::ViToEn | QuestionType::AudioRecognition => 1,
            QuestionType::SentenceCloze | QuestionType::CollocationMatch => 2,
            QuestionType::TypingRecall => 3,
        }
    }

    pub fn display_label(self, is_fast_track: bool, is_phrase: bool) -> String {
        if is_fast_track {
            return "VERIFY · Xác nhận đã biết".to_string();
        }
        match self {
            QuestionType::EnToVi => {
                if is_phrase {
                    "ACTIVE RECALL · Nghĩa cụm từ".to_string()
                } else {
                    "ACTIVE RECALL · EN → VI".to_string()
                }
            }
            QuestionType::ViToEn => "ACTIVE RECALL · VI → EN".to_string(),
            QuestionType::SentenceCloze => "CONTEXT · Điền từ vào câu".to_string(),
            QuestionType::CollocationMatch => "IELTS · Collocation".to_string(),
            QuestionType::AudioRecognition => "LISTENING · Nghe chọn từ".to_string(),
            QuestionType::TypingRecall => "PRODUCTION · Gõ từ (Alt+T)".to_string(),
            QuestionType::SelfRecall => "SELF-RECALL · Tự nhớ nghĩa".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewQuestionDto {
    pub word_id: i64,
    pub question_type: QuestionType,
    pub question_tier: u8,
    pub question_type_label: String,
    pub prompt: String,
    pub prompt_sub: Option<String>,
    pub options: Vec<ReviewOptionDto>,
    pub example_en: String,
    #[serde(default)]
    pub example_vi: String,
    pub lemma: String,
    pub pos: String,
    pub item_type: String,
    pub ipa_uk: String,
    pub meaning_vi: String,
    pub collocation: String,
    pub hint_text: Option<String>,
    pub masked_hint: Option<String>,
    pub expected_answer: Option<String>,
    pub auto_play_audio: bool,
}

#[derive(Debug, Clone)]
struct WordMemorySnapshot {
    status: String,
    reps: i64,
    stability: f64,
    lapses: i64,
}

#[derive(Debug, Clone)]
struct DistractorCandidate {
    lemma: String,
    pos: String,
    meaning_vi: String,
    stage: String,
    topic: String,
    frequency_rank: i64,
}

const VI_STOP_TOKENS: &[&str] = &[
    "sự", "cái", "của", "và", "là", "có", "một", "các", "những", "cho", "với", "từ", "trong",
    "được", "làm", "bị", "về", "ra", "vào", "lên", "xuống", "lại", "đi", "đến",
];

const EN_FUNCTION_WORDS: &[&str] = &[
    "a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "with", "from", "and", "or",
    "into", "onto", "as", "be", "is", "are", "my", "your", "their", "its", "one's",
];

const VALID_EN_INFLECTIONS: &[&str] = &[
    "", "s", "es", "ed", "d", "ing", "ies", "ied", "er", "est", "ly", "ting", "ted", "ning",
    "ned", "ping", "ped", "ming", "med", "ging", "ged",
];

fn normalize_vi_tokens(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphabetic())
        .filter(|t| t.chars().count() >= 2 && !VI_STOP_TOKENS.contains(t))
        .map(|s| s.to_string())
        .collect()
}

fn meanings_overlap_too_much(a: &str, b: &str) -> bool {
    let al = a.trim().to_lowercase();
    let bl = b.trim().to_lowercase();
    if al == bl || al.contains(&bl) || bl.contains(&al) {
        return true;
    }
    let ta = normalize_vi_tokens(&al);
    let tb = normalize_vi_tokens(&bl);
    if ta.is_empty() || tb.is_empty() {
        return false;
    }
    let overlap = ta.intersection(&tb).count();
    let min_len = ta.len().min(tb.len());
    overlap > 0 && (overlap * 2 >= min_len)
}

/// Builds a compact masked hint like `"S _ _ _ _ _ _ _ _ _ t (11 chữ)"`.
pub fn masked_word_hint(answer: &str) -> String {
    let words: Vec<&str> = answer.split_whitespace().collect();
    let masked_words: Vec<String> = words
        .iter()
        .map(|w| {
            let chars: Vec<char> = w.chars().collect();
            if chars.len() <= 2 {
                return w.to_string();
            }
            let mut s = String::new();
            s.push(chars[0]);
            for ch in &chars[1..chars.len() - 1] {
                if ch.is_alphabetic() {
                    s.push(' ');
                    s.push('_');
                } else {
                    s.push(*ch);
                }
            }
            s.push(' ');
            s.push(chars[chars.len() - 1]);
            s
        })
        .collect();
    let char_count = answer.chars().filter(|c| c.is_alphabetic()).count();
    format!("{} ({char_count} chữ)", masked_words.join("  "))
}

/// Normalizes typed user answers and compares with the expected English word/phrase.
pub fn grade_typing_answer(user_input: &str, expected: &str) -> bool {
    fn norm(s: &str) -> String {
        s.trim()
            .to_lowercase()
            .replace(['-', '–', '—'], " ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    }
    let u = norm(user_input);
    let e = norm(expected);
    !u.is_empty() && u == e
}

/// Extracts UTF-8 word tokens as `(byte_start, byte_end, slice)` cleanly using `char_indices`.
fn extract_word_spans(text: &str) -> Vec<(usize, usize, &str)> {
    let mut spans = Vec::new();
    let mut start: Option<usize> = None;
    for (idx, ch) in text.char_indices() {
        let is_word_char = ch.is_alphabetic() || ch == '\'' || ch == '-';
        if is_word_char {
            if start.is_none() {
                start = Some(idx);
            }
        } else if let Some(s) = start.take() {
            spans.push((s, idx, &text[s..idx]));
        }
    }
    if let Some(s) = start {
        spans.push((s, text.len(), &text[s..]));
    }
    spans
}

fn is_valid_english_inflection(tok_low: &str, lem_low: &str) -> bool {
    if tok_low == lem_low {
        return true;
    }
    if !lem_low.is_ascii() || !tok_low.is_ascii() || lem_low.len() < 3 {
        return false;
    }
    // Check direct suffix on full lemma (e.g., develop -> developed / developing / develops)
    if let Some(suf) = tok_low.strip_prefix(lem_low) {
        if VALID_EN_INFLECTIONS.contains(&suf) {
            return true;
        }
    }
    // Check silent-e / -y drop stem (e.g., mitigate -> mitigating, apply -> applied, happy -> happier)
    if (lem_low.ends_with('e') || lem_low.ends_with('y')) && lem_low.len() >= 4 {
        let stem = &lem_low[..lem_low.len() - 1];
        if let Some(suf) = tok_low.strip_prefix(stem) {
            if matches!(suf, "ing" | "ed" | "er" | "est" | "ies" | "ied" | "ier" | "iest" | "ily") {
                return true;
            }
        }
    }
    false
}

/// UTF-8 safe cloze generator: masks ALL occurrences of `lemma` (or valid English inflections)
/// inside `example_en` without ever slicing inside a multi-byte character or inserting stray spaces.
pub fn build_cloze_sentence(example_en: &str, lemma: &str) -> Option<(String, String)> {
    let ex = example_en.trim();
    let lem = lemma.trim();
    if ex.is_empty() || lem.is_empty() {
        return None;
    }

    let ex_spans = extract_word_spans(ex);
    let lem_words: Vec<String> = extract_word_spans(lem)
        .into_iter()
        .map(|(_, _, w)| w.to_lowercase())
        .collect();
    if ex_spans.is_empty() || lem_words.is_empty() {
        return None;
    }

    let mut matches: Vec<(usize, usize)> = Vec::new();
    let n = lem_words.len();

    if n == 1 {
        let target_low = &lem_words[0];
        for &(s, e, tok) in &ex_spans {
            let tok_low = tok.to_lowercase();
            if is_valid_english_inflection(&tok_low, target_low) {
                matches.push((s, e));
            }
        }
    } else if ex_spans.len() >= n {
        let mut i = 0;
        while i + n <= ex_spans.len() {
            let mut all_ok = true;
            for k in 0..n {
                let tok_low = ex_spans[i + k].2.to_lowercase();
                if k == 0 {
                    if !is_valid_english_inflection(&tok_low, &lem_words[k]) {
                        all_ok = false;
                        break;
                    }
                } else if tok_low != lem_words[k] {
                    all_ok = false;
                    break;
                }
            }
            if all_ok {
                matches.push((ex_spans[i].0, ex_spans[i + n - 1].1));
                i += n;
            } else {
                i += 1;
            }
        }
    }

    if matches.is_empty() {
        return None;
    }

    let first_matched = ex[matches[0].0..matches[0].1].to_string();
    let mut out = String::with_capacity(ex.len() + 8);
    let mut cursor = 0usize;
    for (s, e) in matches {
        out.push_str(&ex[cursor..s]);
        out.push_str("_____");
        cursor = e;
    }
    out.push_str(&ex[cursor..]);
    Some((out, first_matched))
}

/// Builds a Collocation Match blank (`"_____ impact"` -> `"significant"`, or `"_____ carbon emissions"` -> `"curb"`),
/// masking ALL occurrences of the chosen word and returning `(blanked_prompt, answer, context_words_to_exclude)`.
pub fn build_collocation_blank(target: &WordCardDto) -> Option<(String, String, Vec<String>)> {
    // Case A: Single word with an associated collocation containing the word
    if target.item_type == "word" && !target.collocation.trim().is_empty() {
        let col = target.collocation.trim();
        if col.split_whitespace().count() >= 2 {
            if let Some((blanked, matched)) = build_cloze_sentence(col, &target.lemma) {
                let ctx_words: Vec<String> = extract_word_spans(col)
                    .into_iter()
                    .map(|(_, _, w)| w.to_lowercase())
                    .collect();
                return Some((blanked, matched, ctx_words));
            }
        }
    }

    // Case B: Item itself is a collocation or phrasal verb (2..5 words)
    let phrase = target.lemma.trim();
    let toks: Vec<&str> = phrase.split_whitespace().collect();
    if toks.len() >= 2 && toks.len() <= 5 {
        let pick_idx = toks
            .iter()
            .position(|t| {
                let low = t.to_lowercase();
                low.len() >= 4 && !EN_FUNCTION_WORDS.contains(&low.as_str())
            })
            .unwrap_or(0);
        let answer = toks[pick_idx].to_string();
        let (blanked, _) = build_cloze_sentence(phrase, &answer)?;
        let ctx_words: Vec<String> = toks.iter().map(|t| t.to_lowercase()).collect();
        return Some((blanked, answer, ctx_words));
    }

    None
}

fn load_memory_snapshot(conn: &Connection, word_id: i64) -> Result<WordMemorySnapshot, DbError> {
    let snap = conn
        .query_row(
            "SELECT status, reps, stability, lapses FROM user_word_state WHERE word_id = ?1",
            [word_id],
            |r| {
                Ok(WordMemorySnapshot {
                    status: r.get(0)?,
                    reps: r.get(1)?,
                    stability: r.get(2)?,
                    lapses: r.get(3)?,
                })
            },
        )
        .optional()?
        .unwrap_or(WordMemorySnapshot {
            status: "unseen".to_string(),
            reps: 0,
            stability: 0.0,
            lapses: 0,
        });
    Ok(snap)
}

fn find_weak_question_type(conn: &Connection, word_id: i64, max_tier: u8) -> Option<QuestionType> {
    if let Ok(mut stmt) = conn.prepare(
        "SELECT question_type, attempts, correct
         FROM word_question_stats
         WHERE word_id = ?1 AND attempts >= 2
         ORDER BY (CAST(correct AS REAL) / attempts) ASC, last_wrong_epoch DESC",
    ) {
        if let Ok(rows) = stmt.query_map([word_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        }) {
            for row in rows.flatten() {
                let (qt_str, attempts, correct) = row;
                if attempts > 0 && (correct * 100 / attempts) < 65 {
                    if let Some(qt) = QuestionType::from_str_opt(&qt_str) {
                        if qt.tier() <= max_tier {
                            return Some(qt);
                        }
                    }
                }
            }
        }
    }

    if let Ok(mut stmt) = conn.prepare(
        "SELECT question_type, SUM(attempts) AS tot, SUM(correct) AS ok
         FROM word_question_stats
         GROUP BY question_type
         HAVING SUM(attempts) >= 4
         ORDER BY (CAST(SUM(correct) AS REAL) / SUM(attempts)) ASC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        }) {
            for row in rows.flatten() {
                let (qt_str, attempts, correct) = row;
                if attempts > 0 && (correct * 100 / attempts) < 65 {
                    if let Some(qt) = QuestionType::from_str_opt(&qt_str) {
                        if qt.tier() <= max_tier {
                            return Some(qt);
                        }
                    }
                }
            }
        }
    }

    None
}

pub fn can_build_question_type(target: &WordCardDto, qt: QuestionType) -> bool {
    match qt {
        QuestionType::SentenceCloze => build_cloze_sentence(&target.example_en, &target.lemma).is_some(),
        QuestionType::CollocationMatch => build_collocation_blank(target).is_some(),
        QuestionType::TypingRecall => target.lemma.chars().count() <= 24,
        _ => true,
    }
}

/// Chooses the adaptive question format based on FSRS memory tier, lapses scaffolding,
/// fast-track status, weakness telemetry, and item capabilities.
pub fn choose_adaptive_question_type(
    conn: &Connection,
    target: &WordCardDto,
    review_step: usize,
    forced: Option<QuestionType>,
) -> Result<QuestionType, DbError> {
    if let Some(req) = forced {
        if can_build_question_type(target, req) {
            return Ok(req);
        }
        return Ok(if can_build_question_type(target, QuestionType::ViToEn) {
            QuestionType::ViToEn
        } else {
            QuestionType::EnToVi
        });
    }

    let mem = load_memory_snapshot(conn, target.id)?;

    if mem.status == "fast_track_verify" {
        if can_build_question_type(target, QuestionType::SentenceCloze) && review_step % 2 == 1 {
            return Ok(QuestionType::SentenceCloze);
        }
        return Ok(QuestionType::ViToEn);
    }

    let mut memory_tier: u8 =
        if mem.reps == 0 || matches!(mem.status.as_str(), "unseen" | "priming" | "learning") {
            0
        } else if mem.status == "relearning" {
            1
        } else if mem.stability < 3.0 {
            1
        } else if mem.stability < 14.0 {
            2
        } else {
            3
        };

    // Repeated lapses gently scaffold down 1 tier to rebuild confidence before hard production
    if mem.lapses >= 2 && memory_tier > 0 {
        memory_tier -= 1;
    }

    if review_step % 2 == 0 {
        if let Some(weak_qt) =
            find_weak_question_type(conn, target.id, memory_tier.saturating_add(1).min(3))
        {
            if can_build_question_type(target, weak_qt) {
                return Ok(weak_qt);
            }
        }
    }

    let ladder: &[QuestionType] = match memory_tier {
        0 => &[
            QuestionType::EnToVi,
            QuestionType::EnToVi,
            QuestionType::ViToEn,
            QuestionType::SelfRecall,
        ],
        1 => &[
            QuestionType::ViToEn,
            QuestionType::AudioRecognition,
            QuestionType::EnToVi,
            QuestionType::SelfRecall,
        ],
        2 => &[
            QuestionType::SentenceCloze,
            QuestionType::CollocationMatch,
            QuestionType::ViToEn,
            QuestionType::AudioRecognition,
        ],
        _ => &[
            QuestionType::TypingRecall,
            QuestionType::CollocationMatch,
            QuestionType::SentenceCloze,
            QuestionType::ViToEn,
        ],
    };

    for offset in 0..ladder.len() {
        let cand = ladder[(review_step + offset) % ladder.len()];
        if can_build_question_type(target, cand) {
            return Ok(cand);
        }
    }

    Ok(QuestionType::EnToVi)
}

fn select_smart_distractors(
    conn: &Connection,
    target: &WordCardDto,
    review_step: usize,
    single_word_partner: Option<&str>,
    extra_excluded: &[String],
) -> Result<Vec<DistractorCandidate>, DbError> {
    let mut excluded_related: HashSet<String> = HashSet::new();
    excluded_related.insert(target.lemma.trim().to_lowercase());
    if let Some(ans) = single_word_partner {
        excluded_related.insert(ans.trim().to_lowercase());
    }
    for w in extra_excluded {
        excluded_related.insert(w.trim().to_lowercase());
    }
    {
        let mut stmt = conn.prepare(
            "SELECT LOWER(related_word) FROM word_relations WHERE word_id = ?1",
        )?;
        let rows = stmt.query_map([target.id], |r| r.get::<_, String>(0))?;
        for rel in rows.flatten() {
            excluded_related.insert(rel);
        }
    }

    let target_freq: i64 = conn
        .query_row(
            "SELECT frequency_rank FROM words WHERE id = ?1",
            [target.id],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(1000);

    // If blanking a single partner word inside a multi-word collocation, resolve that partner's POS if present in DB
    let (query_item_type, preferred_pos): (&str, String) = if let Some(partner) = single_word_partner {
        let partner_pos: String = conn
            .query_row(
                "SELECT pos FROM words WHERE item_type = 'word' AND LOWER(lemma) = LOWER(?1) LIMIT 1",
                [partner],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_else(|| target.pos.clone());
        ("word", partner_pos)
    } else {
        (target.item_type.as_str(), target.pos.clone())
    };

    let mut stmt = conn.prepare(
        "SELECT lemma, pos, meaning_vi_short, stage, topic, frequency_rank, cefr_ref
         FROM words
         WHERE id != ?1
           AND item_type = ?2
         ORDER BY
           CASE WHEN pos = ?3 THEN 0 ELSE 1 END ASC,
           CASE WHEN stage = ?4 THEN 0 ELSE 1 END ASC,
           ABS(frequency_rank - ?5) ASC,
           id ASC
         LIMIT 64",
    )?;

    let target_cefr_cap = cefr_rank(&target.cefr_ref).max(4);
    let pool: Vec<DistractorCandidate> = stmt
        .query_map(
            params![target.id, query_item_type, preferred_pos, target.stage, target_freq],
            |r| {
                let cefr: String = r.get(6)?;
                Ok((
                    DistractorCandidate {
                        lemma: r.get(0)?,
                        pos: r.get(1)?,
                        meaning_vi: r.get(2)?,
                        stage: r.get(3)?,
                        topic: r.get(4)?,
                        frequency_rank: r.get(5)?,
                    },
                    cefr,
                ))
            },
        )?
        .filter_map(|r| r.ok())
        .filter(|(_, cefr)| cefr_rank(cefr) <= target_cefr_cap)
        .map(|(cand, _)| cand)
        .collect();

    let mut filtered: Vec<DistractorCandidate> = pool
        .into_iter()
        .filter(|c| {
            let low = c.lemma.trim().to_lowercase();
            if excluded_related.contains(&low) {
                return false;
            }
            if meanings_overlap_too_much(&target.meaning_vi, &c.meaning_vi) {
                return false;
            }
            true
        })
        .collect();

    filtered.sort_by_key(|c| {
        let mut score: i64 = 0;
        if c.pos == preferred_pos {
            score += 60;
        }
        if c.stage == target.stage {
            score += 35;
        }
        if c.topic == target.topic {
            score += 20;
        }
        let freq_pen = (c.frequency_rank - target_freq).abs() / 250;
        score -= freq_pen.min(40);
        -score
    });

    let mut picked: Vec<DistractorCandidate> = Vec::with_capacity(2);
    if !filtered.is_empty() {
        let window = filtered.len().min(12);
        let start = ((target.id.unsigned_abs() as usize) + review_step * 3) % window;
        for offset in 0..filtered.len() {
            let idx = if offset < window {
                (start + offset) % window
            } else {
                offset
            };
            let cand = &filtered[idx];
            if !picked.iter().any(|p| {
                p.lemma.eq_ignore_ascii_case(&cand.lemma)
                    || meanings_overlap_too_much(&p.meaning_vi, &cand.meaning_vi)
            }) {
                picked.push(cand.clone());
                if picked.len() == 2 {
                    break;
                }
            }
        }
    }

    Ok(picked)
}

fn build_shuffled_options(
    correct_label: String,
    distractor_labels: Vec<String>,
    seed: usize,
    vietnamese_fallback: bool,
) -> Vec<ReviewOptionDto> {
    let mut d = distractor_labels;
    while d.len() < 2 {
        d.push(if vietnamese_fallback {
            if d.is_empty() {
                "Thay thế, đổi mới".to_string()
            } else {
                "Phát triển mở rộng".to_string()
            }
        } else if d.is_empty() {
            "Alternative".to_string()
        } else {
            "Equivalent".to_string()
        });
    }
    let correct_slot = seed % 3;
    let mut out = Vec::with_capacity(3);
    let mut d_idx = 0usize;
    for slot in 0..3 {
        if slot == correct_slot {
            out.push(ReviewOptionDto {
                index: slot,
                label: correct_label.clone(),
                is_correct: true,
            });
        } else {
            out.push(ReviewOptionDto {
                index: slot,
                label: d[d_idx].clone(),
                is_correct: false,
            });
            d_idx += 1;
        }
    }
    out
}

/// Builds a complete Phase 3 `ReviewQuestionDto` for a specific `WordCardDto` and `QuestionType`.
pub fn generate_question_for_word(
    conn: &Connection,
    target: &WordCardDto,
    qtype: QuestionType,
    review_step: usize,
) -> Result<ReviewQuestionDto, DbError> {
    let is_fast_track = target.status == "fast_track_verify";
    let is_phrase = target.item_type != "word";
    let seed = (target.id.unsigned_abs() as usize)
        .wrapping_add(review_step)
        .wrapping_add(qtype as usize * 7);

    let label = qtype.display_label(is_fast_track, is_phrase);

    let (prompt, prompt_sub, options, hint_text, masked_hint, expected_answer, auto_play_audio) =
        match qtype {
            QuestionType::EnToVi => {
                let dists = select_smart_distractors(conn, target, review_step, None, &[])?;
                let d_labels: Vec<String> = dists.into_iter().map(|c| c.meaning_vi).collect();
                let options = build_shuffled_options(target.meaning_vi.clone(), d_labels, seed, true);
                let prompt = if is_phrase {
                    format!("Cụm \"{}\" nghĩa là gì?", target.lemma)
                } else {
                    format!("{} nghĩa là gì?", target.lemma)
                };
                let sub = Some(format!("{} · {} · {}", target.ipa_uk, target.pos, target.cefr_ref));
                let hint = Some(target.example_en.clone());
                (prompt, sub, options, hint, None, Some(target.meaning_vi.clone()), false)
            }
            QuestionType::ViToEn => {
                let dists = select_smart_distractors(conn, target, review_step, None, &[])?;
                let d_labels: Vec<String> = dists.into_iter().map(|c| c.lemma).collect();
                let options = build_shuffled_options(target.lemma.clone(), d_labels, seed, false);
                let prompt = if is_phrase {
                    format!("Cụm nào nghĩa là \"{}\"?", target.meaning_vi)
                } else {
                    format!("\"{}\" là từ nào?", target.meaning_vi)
                };
                let sub = Some(format!("{} · {} · {}", target.pos, target.cefr_ref, target.topic));
                let hint = Some(masked_word_hint(&target.lemma));
                (
                    prompt,
                    sub,
                    options,
                    hint,
                    Some(masked_word_hint(&target.lemma)),
                    Some(target.lemma.clone()),
                    false,
                )
            }
            QuestionType::SentenceCloze => {
                let (cloze, answer) = build_cloze_sentence(&target.example_en, &target.lemma)
                    .unwrap_or_else(|| (format!("Use _____ ({}).", target.meaning_vi), target.lemma.clone()));
                let dists = select_smart_distractors(conn, target, review_step, None, &[])?;
                let d_labels: Vec<String> = dists
                    .into_iter()
                    .map(|c| {
                        if answer.chars().next().map(|ch| ch.is_lowercase()).unwrap_or(false) {
                            c.lemma.to_lowercase()
                        } else {
                            c.lemma
                        }
                    })
                    .collect();
                let options = build_shuffled_options(answer.clone(), d_labels, seed, false);
                let sub = Some(format!("{} · {} · Alt+H gợi ý", target.pos, target.cefr_ref));
                let hint = Some(format!("Nghĩa: {}", target.meaning_vi));
                (cloze, sub, options, hint, None, Some(answer), false)
            }
            QuestionType::CollocationMatch => {
                let (blanked, answer, ctx_words) = build_collocation_blank(target)
                    .unwrap_or_else(|| (format!("_____ ({})", target.meaning_vi), target.lemma.clone(), Vec::new()));
                let single_partner = if answer.contains(' ') {
                    None
                } else {
                    Some(answer.as_str())
                };
                let dists =
                    select_smart_distractors(conn, target, review_step, single_partner, &ctx_words)?;
                let d_labels: Vec<String> = dists
                    .into_iter()
                    .map(|c| c.lemma.to_lowercase())
                    .collect();
                let options = build_shuffled_options(answer.to_lowercase(), d_labels, seed, false);
                let prompt = format!("Điền collocation: {blanked}");
                let sub = Some(format!("Nghĩa: {}", target.meaning_vi));
                let hint = Some(masked_word_hint(&answer));
                (prompt, sub, options, hint, Some(masked_word_hint(&answer)), Some(answer), false)
            }
            QuestionType::AudioRecognition => {
                let dists = select_smart_distractors(conn, target, review_step, None, &[])?;
                let d_labels: Vec<String> = dists.into_iter().map(|c| c.lemma).collect();
                let options = build_shuffled_options(target.lemma.clone(), d_labels, seed, false);
                let prompt = "Nghe phát âm và chọn từ đúng".to_string();
                let sub = Some("Nhấn Alt+R hoặc biểu tượng loa để nghe lại".to_string());
                let hint = Some(format!("{} · {}", target.ipa_uk, target.meaning_vi));
                (prompt, sub, options, hint, None, Some(target.lemma.clone()), true)
            }
            QuestionType::TypingRecall => {
                let masked = masked_word_hint(&target.lemma);
                let prompt = format!("Gõ từ tiếng Anh: \"{}\"", target.meaning_vi);
                let sub = Some(format!("{} · {} · Bấm ô gõ hoặc Alt+T", target.pos, target.cefr_ref));
                let hint = build_cloze_sentence(&target.example_en, &target.lemma)
                    .map(|(s, _)| s)
                    .or_else(|| Some(target.ipa_uk.clone()));
                (
                    prompt,
                    sub,
                    Vec::new(),
                    hint,
                    Some(masked),
                    Some(target.lemma.clone()),
                    false,
                )
            }
            QuestionType::SelfRecall => {
                let prompt = target.lemma.clone();
                let sub = Some(format!("{} · {} · {}", target.ipa_uk, target.pos, target.cefr_ref));
                let hint = Some(target.example_en.clone());
                (
                    prompt,
                    sub,
                    Vec::new(),
                    hint,
                    None,
                    Some(target.meaning_vi.clone()),
                    false,
                )
            }
        };

    Ok(ReviewQuestionDto {
        word_id: target.id,
        question_type: qtype,
        question_tier: qtype.tier(),
        question_type_label: label,
        prompt,
        prompt_sub,
        options,
        example_en: target.example_en.clone(),
        example_vi: target.example_vi.clone(),
        lemma: target.lemma.clone(),
        pos: target.pos.clone(),
        item_type: target.item_type.clone(),
        ipa_uk: target.ipa_uk.clone(),
        meaning_vi: target.meaning_vi.clone(),
        collocation: target.collocation.clone(),
        hint_text,
        masked_hint,
        expected_answer,
        auto_play_audio,
    })
}

/// Picks the next eligible review target word (strictly respecting active Mode, Packs & FSRS due
/// dates when automatic, with graceful fallback on manual Tray trigger) and builds `ReviewQuestionDto`.
pub fn build_adaptive_review_question(
    conn: &Connection,
    mode: &LearningModeConfig,
    review_step: usize,
    forced_type: Option<QuestionType>,
    manual_trigger: bool,
    now_epoch: i64,
) -> Result<Option<ReviewQuestionDto>, DbError> {
    let eligible = query_eligible_word_ids(conn, mode)?;
    if eligible.is_empty() {
        return Ok(None);
    }
    let eligible_set: HashSet<i64> = eligible.iter().map(|(id, _)| *id).collect();

    // Build prioritized candidate list:
    //   1. Genuinely due items + unlocked learning items (due_at_epoch == 0)
    //   2. Only if manual_trigger: priming / seen / eligible fallbacks so "Kiểm tra ngay" always works
    let mut candidate_ids: Vec<i64> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT u.word_id
             FROM user_word_state u
             WHERE u.is_ignored = 0
               AND (
                 (u.status IN ('fast_track_verify', 'relearning', 'learning', 'reviewing')
                  AND u.due_at_epoch > 0 AND u.due_at_epoch <= ?1)
                 OR (u.status = 'learning' AND u.due_at_epoch = 0)
               )
             ORDER BY
               CASE u.status
                 WHEN 'fast_track_verify' THEN 0
                 WHEN 'relearning' THEN 1
                 WHEN 'learning' THEN 2
                 ELSE 3
               END ASC,
               u.due_at_epoch ASC",
        )?;
        let rows = stmt.query_map([now_epoch], |r| r.get::<_, i64>(0))?;
        for wid in rows.flatten() {
            if eligible_set.contains(&wid) {
                candidate_ids.push(wid);
            }
        }
    }

    if manual_trigger {
        let mut stmt = conn.prepare(
            "SELECT u.word_id
             FROM user_word_state u
             WHERE u.is_ignored = 0
               AND u.status IN ('priming', 'learning', 'relearning', 'reviewing')
             ORDER BY u.last_exposed_epoch DESC, u.word_id ASC",
        )?;
        let seen: Vec<i64> = stmt
            .query_map([], |r| r.get::<_, i64>(0))?
            .filter_map(|r| r.ok())
            .filter(|wid| eligible_set.contains(wid) && !candidate_ids.contains(wid))
            .collect();
        if !seen.is_empty() {
            let start = review_step % seen.len();
            for off in 0..seen.len().min(20) {
                candidate_ids.push(seen[(start + off) % seen.len()]);
            }
        }
        let start = review_step % eligible.len();
        for off in 0..eligible.len().min(20) {
            let wid = eligible[(start + off) % eligible.len()].0;
            if !candidate_ids.contains(&wid) {
                candidate_ids.push(wid);
            }
        }
    }

    if candidate_ids.is_empty() {
        return Ok(None);
    }

    // Rotate starting candidate in manual Practice/Preview mode so "Đổi câu" always steps cleanly
    if manual_trigger && candidate_ids.len() > 1 {
        let rot = review_step % candidate_ids.len();
        candidate_ids.rotate_left(rot);
    }

    // If caller forced a specific QuestionType (e.g. Tray "Thử 7 dạng câu hỏi"), pick the first
    // candidate that genuinely supports that format instead of silently falling back!
    let mut chosen_card: Option<WordCardDto> = None;
    if let Some(req) = forced_type {
        for &wid in &candidate_ids {
            if let Some(card) = load_word_card_by_id(conn, wid)? {
                if can_build_question_type(&card, req) {
                    chosen_card = Some(card);
                    break;
                }
            }
        }
    }

    let target = match chosen_card {
        Some(c) => c,
        None => match load_word_card_by_id(conn, candidate_ids[0])? {
            Some(c) => c,
            None => return Ok(None),
        },
    };

    let qtype = choose_adaptive_question_type(conn, &target, review_step, forced_type)?;
    let q = generate_question_for_word(conn, &target, qtype, review_step)?;
    Ok(Some(q))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use crate::db::seed_loader::ensure_core_dataset_seeded;

    #[test]
    fn test_all_seven_question_types_generate_valid_payloads() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let target = load_word_card_by_id(&conn, 1)
            .expect("load word 1")
            .expect("Significant exists");

        let all_types = [
            QuestionType::EnToVi,
            QuestionType::ViToEn,
            QuestionType::SentenceCloze,
            QuestionType::CollocationMatch,
            QuestionType::AudioRecognition,
            QuestionType::TypingRecall,
            QuestionType::SelfRecall,
        ];

        for (step, qt) in all_types.iter().enumerate() {
            let q = generate_question_for_word(&conn, &target, *qt, step).expect("gen question");
            assert_eq!(q.question_type, *qt);
            assert!(!q.prompt.is_empty());
            match qt {
                QuestionType::TypingRecall => {
                    assert!(q.options.is_empty());
                    assert!(q.masked_hint.is_some());
                    assert_eq!(q.expected_answer.as_deref(), Some("Significant"));
                }
                QuestionType::SelfRecall => {
                    assert!(q.options.is_empty());
                    assert_eq!(q.prompt, "Significant");
                }
                QuestionType::AudioRecognition => {
                    assert!(q.auto_play_audio);
                    assert_eq!(q.options.len(), 3);
                    assert_eq!(q.options.iter().filter(|o| o.is_correct).count(), 1);
                }
                QuestionType::SentenceCloze => {
                    assert!(q.prompt.contains("_____"), "cloze missing blank: {}", q.prompt);
                    assert_eq!(q.options.len(), 3);
                    assert_eq!(q.options.iter().filter(|o| o.is_correct).count(), 1);
                }
                QuestionType::CollocationMatch => {
                    assert!(q.prompt.contains("_____"), "colloc missing blank: {}", q.prompt);
                    assert_eq!(q.options.len(), 3);
                    assert_eq!(q.options.iter().filter(|o| o.is_correct).count(), 1);
                }
                _ => {
                    assert_eq!(q.options.len(), 3);
                    assert_eq!(q.options.iter().filter(|o| o.is_correct).count(), 1);
                }
            }
        }
    }

    #[test]
    fn test_utf8_cloze_duplicate_masking_and_strict_inflection_guard() {
        // Multi-byte UTF-8 characters (Vietnamese, French, Turkish dotted İ) MUST NEVER panic!
        let _ = build_cloze_sentence("İstanbul cafés serve naïve téa daily.", "téa");
        let (c_utf, m_utf) = build_cloze_sentence("She drank warm téa at café.", "téa")
            .expect("utf8 match");
        assert_eq!(c_utf, "She drank warm _____ at café.");
        assert_eq!(m_utf, "téa");

        // Duplicate word in collocation/sentence MUST mask ALL occurrences (no answer leak!)
        let (c_dup, _) = build_cloze_sentence("alone to sit alone", "alone").expect("dup mask");
        assert_eq!(c_dup, "_____ to sit _____");
        assert!(!c_dup.to_lowercase().contains("alone"));

        // Strict English inflection guard: "plan" MUST NOT match "planet"; "apply" MUST NOT match "apple"
        assert!(build_cloze_sentence("Mars is a red planet.", "plan").is_none());
        assert!(build_cloze_sentence("She ate a fresh apple.", "apply").is_none());
        // Valid inflections MUST match cleanly without stray punctuation spaces
        let (c_inf, m_inf) =
            build_cloze_sentence("Policies are mitigating climate risks;", "mitigate")
                .expect("inflection match");
        assert_eq!(c_inf, "Policies are _____ climate risks;");
        assert_eq!(m_inf, "mitigating");
    }

    #[test]
    fn test_smart_distractors_exclude_synonyms_and_prefer_same_pos() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        conn.execute(
            "INSERT INTO word_relations (word_id, related_word, relation_type) VALUES (1, 'Sustainable', 'synonym')",
            [],
        )
        .expect("insert synonym");

        let target = load_word_card_by_id(&conn, 1).unwrap().unwrap();
        for step in 0..8 {
            let dists = select_smart_distractors(&conn, &target, step, None, &[]).expect("dists");
            assert_eq!(dists.len(), 2);
            for d in &dists {
                assert!(!d.lemma.eq_ignore_ascii_case("Sustainable"));
                assert_eq!(d.pos, target.pos);
            }
        }
    }

    #[test]
    fn test_adaptive_ladder_escalates_tier_with_stability_lapses_and_weakness() {
        let conn = Connection::open_in_memory().expect("mem db");
        run_migrations(&conn).expect("migrations");
        ensure_core_dataset_seeded(&conn).expect("seed");

        let target = load_word_card_by_id(&conn, 1).unwrap().unwrap();

        conn.execute(
            "UPDATE user_word_state SET status = 'learning', reps = 0, stability = 0.0, lapses = 0 WHERE word_id = 1",
            [],
        )
        .unwrap();
        let qt0 = choose_adaptive_question_type(&conn, &target, 0, None).unwrap();
        assert_eq!(qt0.tier(), 0);

        // Tier 3 with 0 lapses -> TypingRecall
        conn.execute(
            "UPDATE user_word_state SET status = 'reviewing', reps = 4, stability = 18.0, lapses = 0 WHERE word_id = 1",
            [],
        )
        .unwrap();
        let qt3 = choose_adaptive_question_type(&conn, &target, 0, None).unwrap();
        assert_eq!(qt3, QuestionType::TypingRecall);

        // Repeated lapses (>= 2) scaffold down 1 tier from Tier 3 -> Tier 2!
        conn.execute(
            "UPDATE user_word_state SET lapses = 2 WHERE word_id = 1",
            [],
        )
        .unwrap();
        let qt_lapsed = choose_adaptive_question_type(&conn, &target, 0, None).unwrap();
        assert_eq!(qt_lapsed.tier(), 2);

        // Weakness on audio_recognition -> weakness boost triggers!
        conn.execute(
            "INSERT INTO word_question_stats (word_id, question_type, attempts, correct, last_wrong_epoch)
             VALUES (1, 'audio_recognition', 3, 0, 1765000000)",
            [],
        )
        .unwrap();
        let qt_weak = choose_adaptive_question_type(&conn, &target, 0, None).unwrap();
        assert_eq!(qt_weak, QuestionType::AudioRecognition);
    }

    #[test]
    fn test_grade_typing_answer_normalizes_case_spaces_and_hyphens() {
        assert!(grade_typing_answer("  significant  ", "Significant"));
        assert!(grade_typing_answer("cutting edge technology", "cutting-edge technology"));
        assert!(!grade_typing_answer("significnt", "Significant"));
        assert!(!grade_typing_answer("   ", "Significant"));
    }
}
