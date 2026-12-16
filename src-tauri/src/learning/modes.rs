use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StudyIntensity {
    AmbientChill,
    BalancedIelts,
    IntensiveSprint,
    ReviewOnly,
    PassiveOnly,
}

impl Default for StudyIntensity {
    fn default() -> Self {
        Self::BalancedIelts
    }
}

impl StudyIntensity {
    pub fn default_daily_new_limit(self) -> usize {
        match self {
            StudyIntensity::AmbientChill => 6,
            StudyIntensity::BalancedIelts => 12,
            StudyIntensity::IntensiveSprint => 25,
            StudyIntensity::ReviewOnly => 0,
            StudyIntensity::PassiveOnly => 10,
        }
    }

    pub fn default_review_interval_min(self) -> u32 {
        match self {
            StudyIntensity::AmbientChill => 20,
            StudyIntensity::BalancedIelts => 12,
            StudyIntensity::IntensiveSprint => 8,
            StudyIntensity::ReviewOnly => 10,
            StudyIntensity::PassiveOnly => 0,
        }
    }

    pub fn review_enabled(self) -> bool {
        !matches!(self, StudyIntensity::PassiveOnly)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContentFocusMode {
    /// 60% Core IELTS Words + 40% Collocations, Phrasal Verbs & Academic Chunks
    MixedIelts,
    /// Core single words only
    WordsOnly,
    /// Phrases focus: Collocations + Phrasal Verbs + Academic Writing/Speaking Chunks
    PhrasesAndChunks,
}

impl Default for ContentFocusMode {
    fn default() -> Self {
        Self::MixedIelts
    }
}

impl ContentFocusMode {
    pub fn matches_item_type(self, item_type: &str) -> bool {
        match self {
            ContentFocusMode::MixedIelts => true,
            ContentFocusMode::WordsOnly => item_type == "word",
            ContentFocusMode::PhrasesAndChunks => {
                matches!(item_type, "collocation" | "phrasal_verb" | "academic_chunk")
            }
        }
    }

    /// Returns target phrase ratio (0.0..=1.0) for passive overlay & new item introduction.
    pub fn target_phrase_ratio(self) -> f64 {
        match self {
            ContentFocusMode::MixedIelts => 0.40,
            ContentFocusMode::WordsOnly => 0.0,
            ContentFocusMode::PhrasesAndChunks => 1.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LearningModeConfig {
    pub intensity: StudyIntensity,
    pub content_focus: ContentFocusMode,
    pub active_stages: Vec<String>,
    pub active_topics: Vec<String>,
    pub daily_new_override: Option<usize>,
}

impl Default for LearningModeConfig {
    fn default() -> Self {
        Self {
            intensity: StudyIntensity::BalancedIelts,
            content_focus: ContentFocusMode::MixedIelts,
            active_stages: vec![
                "foundation".to_string(),
                "intermediate".to_string(),
                "academic".to_string(),
                "advanced".to_string(),
            ],
            active_topics: vec![
                "Education".to_string(),
                "Technology".to_string(),
                "Environment".to_string(),
                "Health".to_string(),
                "Work".to_string(),
                "Society".to_string(),
                "Economy".to_string(),
                "Transportation".to_string(),
                "Culture".to_string(),
                "Science".to_string(),
                "Daily Life".to_string(),
                "Media".to_string(),
            ],
            daily_new_override: None,
        }
    }
}

impl LearningModeConfig {
    pub fn base_daily_new_limit(&self) -> usize {
        if matches!(self.intensity, StudyIntensity::ReviewOnly) {
            return 0;
        }
        self.daily_new_override
            .unwrap_or_else(|| self.intensity.default_daily_new_limit())
            .clamp(0, 60)
    }
}
