use serde::{Deserialize, Serialize};

use crate::ai::AiConfig;
use crate::audio::{Accent, AudioCapabilityStatus};
use crate::learning::modes::LearningModeConfig;
use crate::learning::question_engine::ReviewQuestionDto;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FrameTheme {
    // 12 High-Craft Studio Artwork & Chibi Themes (v1.2.0)
    SpiritFoxStudio,
    ShibaCafe,
    StarlightCat,
    ScholarOwlStudio,
    SakuraNight,
    LofiStudy,
    AuroraNordic,
    CyberDeck,
    MatchaZen,
    OxfordAcademia,
    TwilightCloud,
    OceanAbyss,
    // 8 Classic Minimal & Vector Themes (backwards-compatible)
    ObsidianGlass,
    ChibiOwl,
    DynamicCapsule,
    CozyChibiCat,
    ChibiFoxBubble,
    ChamferHud,
    FrostedCloud,
    RibbonBookmark,
}

impl Default for FrameTheme {
    fn default() -> Self {
        Self::SpiritFoxStudio
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenRegion {
    Full,
    LeftHalf,
    RightHalf,
}

impl Default for ScreenRegion {
    fn default() -> Self {
        Self::Full
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DisplayLayout {
    Widget,
    CompanionPanel,
}

impl Default for DisplayLayout {
    fn default() -> Self {
        Self::Widget
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ColorScheme {
    Dark,
    Light,
}

impl Default for ColorScheme {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VocabDisplayMode {
    Micro,
    Compact,
    Full,
}

impl Default for VocabDisplayMode {
    fn default() -> Self {
        Self::Compact
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnchorCorner {
    TopRight,
    TopLeft,
    BottomLeft,
    BottomRight,
}

impl Default for AnchorCorner {
    fn default() -> Self {
        Self::TopLeft
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OverlayPlacement {
    pub monitor_id: Option<String>,
    pub region: ScreenRegion,
    pub anchor: AnchorCorner,
    pub offset_x: f64,
    pub offset_y: f64,
    pub width: f64,
    pub height: f64,
    pub visible: bool,
    pub position_locked: bool,
}

impl Default for OverlayPlacement {
    fn default() -> Self {
        Self {
            monitor_id: None,
            region: ScreenRegion::Full,
            anchor: AnchorCorner::TopLeft,
            offset_x: 18.0,
            offset_y: 18.0,
            width: 416.0,
            height: 224.0,
            visible: true,
            position_locked: false,
        }
    }
}

pub fn default_excluded_processes() -> Vec<String> {
    vec![
        "obs64.exe".to_string(),
        "powerpnt.exe".to_string(),
        "valorant-win64-shipping.exe".to_string(),
        "cs2.exe".to_string(),
        "league of legends.exe".to_string(),
        "dota2.exe".to_string(),
        "eldenring.exe".to_string(),
        "genshinimpact.exe".to_string(),
        "cyberpunk2077.exe".to_string(),
        "fortniteclient-win64-shipping.exe".to_string(),
    ]
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub theme: FrameTheme,
    pub color_scheme: ColorScheme,
    pub opacity: f32,
    pub border_opacity: f32,
    pub vocab_mode: VocabDisplayMode,
    pub rotation_interval_sec: u32,
    pub interactive_timeout_sec: u32,
    pub hotkey_interactive: String,
    pub hotkey_quick_hide: String,
    pub hotkey_replay_audio: String,
    pub hotkey_quick_dict: String,
    pub auto_speak_on_word_change: bool,
    pub auto_speak_accent: Accent,
    pub review_interval_min: Option<u32>,
    pub review_auto_hide_sec: u32,
    pub idle_threshold_sec: u32,
    pub snooze_minutes: u32,
    pub smart_hide_enabled: bool,
    pub smart_hide_all_monitors: bool,
    pub dnd_until_epoch: Option<i64>,
    pub excluded_processes: Vec<String>,
    pub ai_config: AiConfig,
    pub placement_completed: bool,
    pub unified_single_overlay_v2: bool,
    pub borderless_frosted_v3: bool,
    pub crisp_frosted_v4: bool,
    pub b2_and_audio_v5: bool,
    pub display_layout: DisplayLayout,
    pub always_interactive: bool,
    pub onboarding_completed_v2: bool,
    pub learning_mode: LearningModeConfig,
    pub vocab_overlay: OverlayPlacement,
    pub review_overlay: OverlayPlacement,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: FrameTheme::SpiritFoxStudio,
            color_scheme: ColorScheme::Dark,
            opacity: 0.94,
            border_opacity: 0.0,
            vocab_mode: VocabDisplayMode::Compact,
            rotation_interval_sec: 150,
            interactive_timeout_sec: 45,
            hotkey_interactive: "Alt+1".to_string(),
            hotkey_quick_hide: "Alt+2".to_string(),
            hotkey_replay_audio: "Alt+3".to_string(),
            hotkey_quick_dict: String::new(),
            auto_speak_on_word_change: true,
            auto_speak_accent: Accent::Uk,
            review_interval_min: None,
            review_auto_hide_sec: 25,
            idle_threshold_sec: 90,
            snooze_minutes: 15,
            smart_hide_enabled: true,
            smart_hide_all_monitors: false,
            dnd_until_epoch: None,
            excluded_processes: default_excluded_processes(),
            ai_config: AiConfig::default(),
            placement_completed: false,
            unified_single_overlay_v2: true,
            borderless_frosted_v3: true,
            crisp_frosted_v4: true,
            b2_and_audio_v5: true,
            display_layout: DisplayLayout::Widget,
            always_interactive: false,
            onboarding_completed_v2: false,
            learning_mode: LearningModeConfig::default(),
            vocab_overlay: OverlayPlacement {
                monitor_id: None,
                region: ScreenRegion::Full,
                anchor: AnchorCorner::TopLeft,
                offset_x: 18.0,
                offset_y: 18.0,
                width: 416.0,
                height: 230.0,
                visible: true,
                position_locked: false,
            },
            review_overlay: OverlayPlacement {
                monitor_id: None,
                region: ScreenRegion::Full,
                anchor: AnchorCorner::TopLeft,
                offset_x: 18.0,
                offset_y: 18.0,
                width: 408.0,
                height: 290.0,
                visible: false,
                position_locked: false,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordCardDto {
    pub id: i64,
    pub lemma: String,
    pub pos: String,
    pub item_type: String,
    pub ipa_uk: String,
    pub ipa_us: String,
    pub meaning_vi: String,
    pub example_en: String,
    #[serde(default)]
    pub example_vi: String,
    pub collocation: String,
    pub stage: String,
    pub cefr_ref: String,
    pub topic: String,
    pub is_favorite: bool,
    pub status: String,
    #[serde(default)]
    pub quiz_correct_count: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningSummaryDto {
    pub total_deck_size: usize,
    pub new_words_today: usize,
    pub effective_new_cap: usize,
    pub due_reviews_count: usize,
    pub reviews_completed_today: usize,
    pub mastered_total: usize,
    pub audio_status: AudioCapabilityStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewOptionDto {
    pub index: usize,
    pub label: String,
    pub is_correct: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSyncPayload {
    pub settings: AppSettings,
    pub interactive_mode: bool,
    pub temporarily_hidden: bool,
    pub smart_hide_active: bool,
    pub smart_hide_reason: Option<String>,
    pub ai_key_configured: bool,
    pub review_active: bool,
    pub typing_focus_active: bool,
    pub current_word: WordCardDto,
    pub daily_progress_count: usize,
    pub daily_progress_target: usize,
    pub review_preview: ReviewQuestionDto,
    pub learning_summary: LearningSummaryDto,
    pub hotkey_warnings: Vec<String>,
}

impl VocabDisplayMode {
    pub fn recommended_logical_size(self, theme: FrameTheme) -> (f64, f64) {
        match theme {
            FrameTheme::SpiritFoxStudio
            | FrameTheme::ShibaCafe
            | FrameTheme::StarlightCat
            | FrameTheme::ScholarOwlStudio
            | FrameTheme::SakuraNight
            | FrameTheme::LofiStudy
            | FrameTheme::AuroraNordic
            | FrameTheme::CyberDeck
            | FrameTheme::MatchaZen
            | FrameTheme::OxfordAcademia
            | FrameTheme::TwilightCloud
            | FrameTheme::OceanAbyss => match self {
                VocabDisplayMode::Micro => (320.0, 156.0),
                VocabDisplayMode::Compact => (410.0, 248.0),
                VocabDisplayMode::Full => (430.0, 296.0),
            },
            FrameTheme::ChibiFoxBubble => match self {
                VocabDisplayMode::Micro => (348.0, 148.0),
                VocabDisplayMode::Compact => (416.0, 220.0),
                VocabDisplayMode::Full => (432.0, 256.0),
            },
            FrameTheme::ChamferHud => match self {
                VocabDisplayMode::Micro => (294.0, 140.0),
                VocabDisplayMode::Compact => (360.0, 232.0),
                VocabDisplayMode::Full => (372.0, 266.0),
            },
            FrameTheme::FrostedCloud => match self {
                VocabDisplayMode::Micro => (340.0, 178.0),
                VocabDisplayMode::Compact => (416.0, 236.0),
                VocabDisplayMode::Full => (442.0, 276.0),
            },
            FrameTheme::RibbonBookmark => match self {
                VocabDisplayMode::Micro => (296.0, 128.0),
                VocabDisplayMode::Compact => (356.0, 212.0),
                VocabDisplayMode::Full => (368.0, 248.0),
            },
            FrameTheme::ChibiOwl | FrameTheme::CozyChibiCat => match self {
                VocabDisplayMode::Micro => (256.0, 148.0),
                VocabDisplayMode::Compact => (312.0, 228.0),
                VocabDisplayMode::Full => (328.0, 274.0),
            },
            FrameTheme::ObsidianGlass | FrameTheme::DynamicCapsule => match self {
                VocabDisplayMode::Micro => (256.0, 120.0),
                VocabDisplayMode::Compact => (312.0, 200.0),
                VocabDisplayMode::Full => (328.0, 246.0),
            },
        }
    }
}

impl FrameTheme {
    pub fn recommended_review_size(self) -> (f64, f64) {
        match self {
            FrameTheme::SpiritFoxStudio
            | FrameTheme::ShibaCafe
            | FrameTheme::StarlightCat
            | FrameTheme::ScholarOwlStudio
            | FrameTheme::SakuraNight
            | FrameTheme::LofiStudy
            | FrameTheme::AuroraNordic
            | FrameTheme::CyberDeck
            | FrameTheme::MatchaZen
            | FrameTheme::OxfordAcademia
            | FrameTheme::TwilightCloud
            | FrameTheme::OceanAbyss => (424.0, 316.0),
            FrameTheme::ObsidianGlass => (360.0, 268.0),
            FrameTheme::ChibiOwl => (370.0, 298.0),
            FrameTheme::DynamicCapsule => (416.0, 236.0),
            FrameTheme::CozyChibiCat => (398.0, 278.0),
            FrameTheme::ChibiFoxBubble => (408.0, 290.0),
            FrameTheme::ChamferHud => (392.0, 294.0),
            FrameTheme::FrostedCloud => (394.0, 288.0),
            FrameTheme::RibbonBookmark => (378.0, 284.0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::overlay::geometry::{
        MAX_LOGICAL_HEIGHT, MAX_LOGICAL_WIDTH, MIN_LOGICAL_HEIGHT, MIN_LOGICAL_WIDTH,
    };

    #[test]
    fn test_all_eight_frame_themes_roundtrip_and_fit_clamping_bounds() {
        let themes = [
            FrameTheme::SpiritFoxStudio,
            FrameTheme::ShibaCafe,
            FrameTheme::StarlightCat,
            FrameTheme::ScholarOwlStudio,
            FrameTheme::SakuraNight,
            FrameTheme::LofiStudy,
            FrameTheme::AuroraNordic,
            FrameTheme::CyberDeck,
            FrameTheme::MatchaZen,
            FrameTheme::OxfordAcademia,
            FrameTheme::TwilightCloud,
            FrameTheme::OceanAbyss,
            FrameTheme::ObsidianGlass,
            FrameTheme::ChibiOwl,
            FrameTheme::DynamicCapsule,
            FrameTheme::CozyChibiCat,
            FrameTheme::ChibiFoxBubble,
            FrameTheme::ChamferHud,
            FrameTheme::FrostedCloud,
            FrameTheme::RibbonBookmark,
        ];

        for theme in themes {
            let json = serde_json::to_string(&theme).expect("serialize theme");
            let parsed: FrameTheme = serde_json::from_str(&json).expect("deserialize theme");
            assert_eq!(parsed, theme);

            for mode in [
                VocabDisplayMode::Micro,
                VocabDisplayMode::Compact,
                VocabDisplayMode::Full,
            ] {
                let (vw, vh) = mode.recommended_logical_size(theme);
                assert!(vw >= MIN_LOGICAL_WIDTH && vw <= MAX_LOGICAL_WIDTH);
                assert!(vh >= MIN_LOGICAL_HEIGHT && vh <= MAX_LOGICAL_HEIGHT);
            }

            let (rw, rh) = theme.recommended_review_size();
            assert!(rw >= MIN_LOGICAL_WIDTH && rw <= MAX_LOGICAL_WIDTH);
            assert!(rh >= MIN_LOGICAL_HEIGHT && rh <= MAX_LOGICAL_HEIGHT);
        }
    }
}
