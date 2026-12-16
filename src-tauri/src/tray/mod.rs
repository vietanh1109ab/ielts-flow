use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_autostart::ManagerExt;

use crate::commands::control_center::open_control_center_window;
use crate::commands::phase5::open_quick_dict_window;
use crate::commands::{
    now_epoch_secs, persist_current_settings, refresh_word_for_active_mode,
    sync_windows_and_broadcast, trigger_open_review, trigger_replay_current_audio,
    trigger_snooze_review, trigger_temporary_hide, trigger_toggle_interactive,
    trigger_toggle_quick_hide, ManagedAppState,
};
use crate::db::pack_repo::sync_builtin_stage_packs;
use crate::hotkeys::HotkeyRegistrationReport;
use crate::learning::modes::{ContentFocusMode, StudyIntensity};
use crate::learning::question_engine::QuestionType;
use crate::overlay::config::{AppSettings, FrameTheme, VocabDisplayMode};

struct TrayCheckHandles {
    toggle_vocab: CheckMenuItem<Wry>,
    toggle_interactive: CheckMenuItem<Wry>,
    lock_all: CheckMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    themes: Vec<(FrameTheme, CheckMenuItem<Wry>)>,
    modes: Vec<(VocabDisplayMode, CheckMenuItem<Wry>)>,
    focuses: Vec<(ContentFocusMode, CheckMenuItem<Wry>)>,
    intensities: Vec<(StudyIntensity, CheckMenuItem<Wry>)>,
}

static TRAY_CHECKS: OnceLock<Mutex<TrayCheckHandles>> = OnceLock::new();
static AUTOSTART_CACHED: AtomicBool = AtomicBool::new(false);

pub fn set_autostart_cached(enabled: bool) {
    AUTOSTART_CACHED.store(enabled, Ordering::SeqCst);
}

pub fn sync_tray_checkmarks(_app: &AppHandle, settings: &AppSettings, interactive_mode: bool) {
    let Some(lock) = TRAY_CHECKS.get() else {
        return;
    };
    let Ok(h) = lock.lock() else {
        return;
    };
    let _ = h.toggle_vocab.set_checked(settings.vocab_overlay.visible);
    let _ = h.toggle_interactive.set_checked(interactive_mode);
    let _ = h.lock_all.set_checked(settings.vocab_overlay.position_locked);
    let _ = h
        .autostart
        .set_checked(AUTOSTART_CACHED.load(Ordering::SeqCst));
    for (t, item) in &h.themes {
        let _ = item.set_checked(*t == settings.theme);
    }
    for (m, item) in &h.modes {
        let _ = item.set_checked(*m == settings.vocab_mode);
    }
    for (f, item) in &h.focuses {
        let _ = item.set_checked(*f == settings.learning_mode.content_focus);
    }
    for (i, item) in &h.intensities {
        let _ = item.set_checked(*i == settings.learning_mode.intensity);
    }
}

pub fn setup_system_tray(
    app: &AppHandle,
    hotkey_report: &HotkeyRegistrationReport,
) -> tauri::Result<()> {
    let (settings, autostart_on) = {
        let managed = app.state::<ManagedAppState>();
        let s = managed.settings.lock().expect("settings lock").clone();
        let auto = app.autolaunch().is_enabled().unwrap_or(false);
        AUTOSTART_CACHED.store(auto, Ordering::SeqCst);
        (s, auto)
    };

    let interactive_label = if hotkey_report.interactive_ok {
        format!("Kéo thả & Đổi cỡ ({})", settings.hotkey_interactive)
    } else {
        "Kéo thả & Đổi cỡ (Phím tắt bận — dùng Tray)".to_string()
    };
    let hide_label = if hotkey_report.quick_hide_ok {
        format!("Ẩn / Hiện ngay ({})", settings.hotkey_quick_hide)
    } else {
        "Ẩn / Hiện ngay (Phím tắt bận — dùng Tray)".to_string()
    };
    let replay_label = if !settings.hotkey_replay_audio.trim().is_empty() && hotkey_report.replay_audio_ok {
        format!("🔊 Đọc lại từ hiện tại ({})", settings.hotkey_replay_audio)
    } else {
        "🔊 Đọc lại từ hiện tại".to_string()
    };
    let quick_dict_label = if !settings.hotkey_quick_dict.trim().is_empty() && hotkey_report.quick_dict_ok {
        format!("Tra từ nhanh Offline ({})", settings.hotkey_quick_dict)
    } else {
        "Tra từ nhanh Offline (Quick Dictionary)".to_string()
    };

    let open_cc = MenuItem::with_id(
        app,
        "open_control_center",
        "★ Mở Control Center (Dashboard & Studio)",
        true,
        None::<&str>,
    )?;
    let open_setup = MenuItem::with_id(
        app,
        "open_setup_wizard",
        "✨ Thiết lập ban đầu (Chọn màn hình & Khung)",
        true,
        None::<&str>,
    )?;
    let open_quick_dict = MenuItem::with_id(
        app,
        "open_quick_dict",
        quick_dict_label,
        true,
        None::<&str>,
    )?;
    let open_placement = MenuItem::with_id(
        app,
        "open_placement",
        "Kiểm tra trình độ từ vựng (Placement Test)",
        true,
        None::<&str>,
    )?;
    let replay_audio_item = MenuItem::with_id(
        app,
        "replay_current_audio",
        replay_label,
        true,
        None::<&str>,
    )?;
    let cc_sep = PredefinedMenuItem::separator(app)?;

    let toggle_vocab = CheckMenuItem::with_id(
        app,
        "toggle_vocab",
        "Hiện Vocabulary Overlay",
        true,
        settings.vocab_overlay.visible,
        None::<&str>,
    )?;
    let preview_review = MenuItem::with_id(
        app,
        "toggle_review",
        "Kiểm tra ngay (Active Recall)",
        true,
        None::<&str>,
    )?;
    let rev_q1 = MenuItem::with_id(app, "rev_q_en_to_vi", "1 · Tiếng Anh → Tiếng Việt", true, None::<&str>)?;
    let rev_q2 = MenuItem::with_id(app, "rev_q_vi_to_en", "2 · Tiếng Việt → Tiếng Anh", true, None::<&str>)?;
    let rev_q3 = MenuItem::with_id(app, "rev_q_sentence_cloze", "3 · Điền từ vào câu (Cloze)", true, None::<&str>)?;
    let rev_q4 = MenuItem::with_id(app, "rev_q_collocation_match", "4 · Chọn Collocation IELTS", true, None::<&str>)?;
    let rev_q5 = MenuItem::with_id(app, "rev_q_audio_recognition", "5 · Nghe phát âm nhận diện từ", true, None::<&str>)?;
    let rev_q6 = MenuItem::with_id(app, "rev_q_typing_recall", "6 · Gõ lại từ (Opt-in Alt+T)", true, None::<&str>)?;
    let rev_q7 = MenuItem::with_id(app, "rev_q_self_recall", "7 · Tự nhớ & Lật đáp án", true, None::<&str>)?;
    let review_types_submenu = Submenu::with_items(
        app,
        "Thử 7 dạng câu hỏi Review",
        true,
        &[&rev_q1, &rev_q2, &rev_q3, &rev_q4, &rev_q5, &rev_q6, &rev_q7],
    )?;
    let toggle_interactive = CheckMenuItem::with_id(
        app,
        "toggle_interactive",
        interactive_label,
        true,
        false,
        None::<&str>,
    )?;

    let hide_toggle = MenuItem::with_id(app, "hide_toggle", hide_label, true, None::<&str>)?;
    let hide_15m = MenuItem::with_id(app, "hide_15m", "Tạm ẩn 15 phút", true, None::<&str>)?;
    let hide_30m = MenuItem::with_id(app, "hide_30m", "Tạm ẩn 30 phút", true, None::<&str>)?;
    let hide_60m = MenuItem::with_id(app, "hide_60m", "Tạm ẩn 1 giờ", true, None::<&str>)?;
    let hide_sep = PredefinedMenuItem::separator(app)?;
    let dnd_30m = MenuItem::with_id(app, "dnd_30m", "Không làm phiền (DND) 30 phút", true, None::<&str>)?;
    let dnd_60m = MenuItem::with_id(app, "dnd_60m", "Không làm phiền (DND) 1 giờ", true, None::<&str>)?;
    let dnd_day = MenuItem::with_id(app, "dnd_480m", "Không làm phiền (DND) 8 giờ", true, None::<&str>)?;
    let dnd_off = MenuItem::with_id(app, "dnd_off", "Tắt Không làm phiền (DND)", true, None::<&str>)?;
    let hide_submenu = Submenu::with_items(
        app,
        "Tạm ẩn & Không làm phiền (DND)",
        true,
        &[
            &hide_toggle,
            &hide_15m,
            &hide_30m,
            &hide_60m,
            &hide_sep,
            &dnd_30m,
            &dnd_60m,
            &dnd_day,
            &dnd_off,
        ],
    )?;

    let theme_s1 = CheckMenuItem::with_id(app, "theme_spirit_fox_studio", "🦊 Cáo Tuyết Studio (Chibi 9 đuôi)", true, settings.theme == FrameTheme::SpiritFoxStudio, None::<&str>)?;
    let theme_s2 = CheckMenuItem::with_id(app, "theme_shiba_cafe", "🐕 Shiba Cafe Học Giả", true, settings.theme == FrameTheme::ShibaCafe, None::<&str>)?;
    let theme_s3 = CheckMenuItem::with_id(app, "theme_starlight_cat", "🐱 Mèo Sao Đêm", true, settings.theme == FrameTheme::StarlightCat, None::<&str>)?;
    let theme_s4 = CheckMenuItem::with_id(app, "theme_scholar_owl_studio", "🦉 Cú Học Giả Midnight", true, settings.theme == FrameTheme::ScholarOwlStudio, None::<&str>)?;
    let theme_s5 = CheckMenuItem::with_id(app, "theme_sakura_night", "🌸 Kyoto Hoa Anh Đào", true, settings.theme == FrameTheme::SakuraNight, None::<&str>)?;
    let theme_s6 = CheckMenuItem::with_id(app, "theme_lofi_study", "☕ Lo-Fi Đêm Mưa Tokyo", true, settings.theme == FrameTheme::LofiStudy, None::<&str>)?;
    let theme_s7 = CheckMenuItem::with_id(app, "theme_aurora_nordic", "🌌 Cực Quang Bắc Cực", true, settings.theme == FrameTheme::AuroraNordic, None::<&str>)?;
    let theme_s8 = CheckMenuItem::with_id(app, "theme_cyber_deck", "⚡ Neo-Tokyo Cyber Deck", true, settings.theme == FrameTheme::CyberDeck, None::<&str>)?;
    let theme_s9 = CheckMenuItem::with_id(app, "theme_matcha_zen", "🎋 Zen Matcha Trúc Xanh", true, settings.theme == FrameTheme::MatchaZen, None::<&str>)?;
    let theme_s10 = CheckMenuItem::with_id(app, "theme_oxford_academia", "📚 Thư Viện Oxford Cổ Điển", true, settings.theme == FrameTheme::OxfordAcademia, None::<&str>)?;
    let theme_s11 = CheckMenuItem::with_id(app, "theme_twilight_cloud", "🌙 Mây Hoàng Hôn Ghibli", true, settings.theme == FrameTheme::TwilightCloud, None::<&str>)?;
    let theme_s12 = CheckMenuItem::with_id(app, "theme_ocean_abyss", "🌊 Đại Dương Phát Quang", true, settings.theme == FrameTheme::OceanAbyss, None::<&str>)?;
    let theme_studio_sep = PredefinedMenuItem::separator(app)?;
    let theme_e = CheckMenuItem::with_id(
        app,
        "theme_chibi_fox_bubble",
        "E · Chibi Fox Speech Bubble (Cổ điển)",
        true,
        settings.theme == FrameTheme::ChibiFoxBubble,
        None::<&str>,
    )?;
    let theme_f = CheckMenuItem::with_id(
        app,
        "theme_chamfer_hud",
        "F · Chamfered Sci-Fi HUD (Vát góc 45°)",
        true,
        settings.theme == FrameTheme::ChamferHud,
        None::<&str>,
    )?;
    let theme_g = CheckMenuItem::with_id(
        app,
        "theme_frosted_cloud",
        "G · Frosted Cloud & Moon (Đám mây)",
        true,
        settings.theme == FrameTheme::FrostedCloud,
        None::<&str>,
    )?;
    let theme_h = CheckMenuItem::with_id(
        app,
        "theme_ribbon_bookmark",
        "H · Swallowtail Ribbon (Ruy-băng mép)",
        true,
        settings.theme == FrameTheme::RibbonBookmark,
        None::<&str>,
    )?;
    let theme_sep = PredefinedMenuItem::separator(app)?;
    let theme_a = CheckMenuItem::with_id(
        app,
        "theme_obsidian",
        "A · Obsidian Glass (Minimal)",
        true,
        settings.theme == FrameTheme::ObsidianGlass,
        None::<&str>,
    )?;
    let theme_b = CheckMenuItem::with_id(
        app,
        "theme_chibi_owl",
        "B · Chibi Owl Buddy",
        true,
        settings.theme == FrameTheme::ChibiOwl,
        None::<&str>,
    )?;
    let theme_c = CheckMenuItem::with_id(
        app,
        "theme_capsule",
        "C · Dynamic Capsule",
        true,
        settings.theme == FrameTheme::DynamicCapsule,
        None::<&str>,
    )?;
    let theme_d = CheckMenuItem::with_id(
        app,
        "theme_chibi_cat",
        "D · Cozy Chibi Cat",
        true,
        settings.theme == FrameTheme::CozyChibiCat,
        None::<&str>,
    )?;
    let theme_submenu = Submenu::with_items(
        app,
        "Mẫu Khung Studio (20 mẫu)",
        true,
        &[
            &theme_s1,
            &theme_s2,
            &theme_s3,
            &theme_s4,
            &theme_s5,
            &theme_s6,
            &theme_s7,
            &theme_s8,
            &theme_s9,
            &theme_s10,
            &theme_s11,
            &theme_s12,
            &theme_studio_sep,
            &theme_e,
            &theme_f,
            &theme_g,
            &theme_h,
            &theme_sep,
            &theme_a,
            &theme_b,
            &theme_c,
            &theme_d,
        ],
    )?;

    let mode_micro = CheckMenuItem::with_id(
        app,
        "mode_micro",
        "Micro (Từ + Nghĩa)",
        true,
        settings.vocab_mode == VocabDisplayMode::Micro,
        None::<&str>,
    )?;
    let mode_compact = CheckMenuItem::with_id(
        app,
        "mode_compact",
        "Compact (Từ + IPA + Ví dụ)",
        true,
        settings.vocab_mode == VocabDisplayMode::Compact,
        None::<&str>,
    )?;
    let mode_full = CheckMenuItem::with_id(
        app,
        "mode_full",
        "Full (Đầy đủ + Collocation)",
        true,
        settings.vocab_mode == VocabDisplayMode::Full,
        None::<&str>,
    )?;
    let mode_submenu = Submenu::with_items(
        app,
        "Chế độ hiển thị Vocabulary",
        true,
        &[&mode_micro, &mode_compact, &mode_full],
    )?;

    let lm_mixed = CheckMenuItem::with_id(
        app,
        "lm_content_mixed",
        "Trộn Từ + Cụm từ (60/40 IELTS)",
        true,
        settings.learning_mode.content_focus == ContentFocusMode::MixedIelts,
        None::<&str>,
    )?;
    let lm_words = CheckMenuItem::with_id(
        app,
        "lm_content_words",
        "Chỉ Từ đơn (Words Only)",
        true,
        settings.learning_mode.content_focus == ContentFocusMode::WordsOnly,
        None::<&str>,
    )?;
    let lm_phrases = CheckMenuItem::with_id(
        app,
        "lm_content_phrases",
        "Chuyên Cụm từ & Collocation",
        true,
        settings.learning_mode.content_focus == ContentFocusMode::PhrasesAndChunks,
        None::<&str>,
    )?;
    let lm_sep1 = PredefinedMenuItem::separator(app)?;
    let lm_chill = CheckMenuItem::with_id(
        app,
        "lm_int_chill",
        "Cường độ: Chill (6 mục mới/ngày)",
        true,
        settings.learning_mode.intensity == StudyIntensity::AmbientChill,
        None::<&str>,
    )?;
    let lm_balanced = CheckMenuItem::with_id(
        app,
        "lm_int_balanced",
        "Cường độ: Balanced IELTS (12 mục/ngày)",
        true,
        settings.learning_mode.intensity == StudyIntensity::BalancedIelts,
        None::<&str>,
    )?;
    let lm_intensive = CheckMenuItem::with_id(
        app,
        "lm_int_intensive",
        "Cường độ: Intensive Sprint (25 mục/ngày)",
        true,
        settings.learning_mode.intensity == StudyIntensity::IntensiveSprint,
        None::<&str>,
    )?;
    let lm_review = CheckMenuItem::with_id(
        app,
        "lm_int_review",
        "Cường độ: Chỉ ôn tập (Review Only)",
        true,
        settings.learning_mode.intensity == StudyIntensity::ReviewOnly,
        None::<&str>,
    )?;
    let lm_passive = CheckMenuItem::with_id(
        app,
        "lm_int_passive",
        "Cường độ: Chỉ hiển thị thụ động",
        true,
        settings.learning_mode.intensity == StudyIntensity::PassiveOnly,
        None::<&str>,
    )?;
    let lm_sep2 = PredefinedMenuItem::separator(app)?;
    let lm_stage_all = MenuItem::with_id(
        app,
        "lm_stage_all",
        "Full lộ trình (Stage 1→4 · 3,800+ mục)",
        true,
        None::<&str>,
    )?;
    let lm_stage_1 = MenuItem::with_id(app, "lm_stage_foundation", "Chỉ Stage 1 · Foundation (A1–A2)", true, None::<&str>)?;
    let lm_stage_2 = MenuItem::with_id(app, "lm_stage_intermediate", "Chỉ Stage 2 · Intermediate (B1–B2)", true, None::<&str>)?;
    let lm_stage_3 = MenuItem::with_id(app, "lm_stage_academic", "Chỉ Stage 3 · Academic (B2–C1)", true, None::<&str>)?;
    let lm_stage_4 = MenuItem::with_id(app, "lm_stage_advanced", "Chỉ Stage 4 · Advanced (C1–C2)", true, None::<&str>)?;
    let learning_mode_submenu = Submenu::with_items(
        app,
        "Chế độ học (Mod & Lộ trình)",
        true,
        &[
            &lm_mixed,
            &lm_words,
            &lm_phrases,
            &lm_sep1,
            &lm_chill,
            &lm_balanced,
            &lm_intensive,
            &lm_review,
            &lm_passive,
            &lm_sep2,
            &lm_stage_all,
            &lm_stage_1,
            &lm_stage_2,
            &lm_stage_3,
            &lm_stage_4,
        ],
    )?;

    let lock_all = CheckMenuItem::with_id(
        app,
        "toggle_lock_all",
        "Khóa vị trí khung",
        true,
        settings.vocab_overlay.position_locked,
        None::<&str>,
    )?;
    let reset_pos = MenuItem::with_id(
        app,
        "reset_positions",
        "Đưa khung về góc trên trái mặc định",
        true,
        None::<&str>,
    )?;
    let autostart_item = CheckMenuItem::with_id(
        app,
        "toggle_autostart",
        "Tự khởi động cùng Windows",
        true,
        autostart_on,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát IELTS Flow", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_cc,
            &open_setup,
            &open_quick_dict,
            &open_placement,
            &cc_sep,
            &toggle_vocab,
            &replay_audio_item,
            &preview_review,
            &review_types_submenu,
            &toggle_interactive,
            &hide_submenu,
            &sep,
            &theme_submenu,
            &mode_submenu,
            &learning_mode_submenu,
            &lock_all,
            &reset_pos,
            &autostart_item,
            &sep,
            &quit,
        ],
    )?;

    let _ = TRAY_CHECKS.set(Mutex::new(TrayCheckHandles {
        toggle_vocab,
        toggle_interactive,
        lock_all,
        autostart: autostart_item,
        themes: vec![
            (FrameTheme::SpiritFoxStudio, theme_s1),
            (FrameTheme::ShibaCafe, theme_s2),
            (FrameTheme::StarlightCat, theme_s3),
            (FrameTheme::ScholarOwlStudio, theme_s4),
            (FrameTheme::SakuraNight, theme_s5),
            (FrameTheme::LofiStudy, theme_s6),
            (FrameTheme::AuroraNordic, theme_s7),
            (FrameTheme::CyberDeck, theme_s8),
            (FrameTheme::MatchaZen, theme_s9),
            (FrameTheme::OxfordAcademia, theme_s10),
            (FrameTheme::TwilightCloud, theme_s11),
            (FrameTheme::OceanAbyss, theme_s12),
            (FrameTheme::ChibiFoxBubble, theme_e),
            (FrameTheme::ChamferHud, theme_f),
            (FrameTheme::FrostedCloud, theme_g),
            (FrameTheme::RibbonBookmark, theme_h),
            (FrameTheme::ObsidianGlass, theme_a),
            (FrameTheme::ChibiOwl, theme_b),
            (FrameTheme::DynamicCapsule, theme_c),
            (FrameTheme::CozyChibiCat, theme_d),
        ],
        modes: vec![
            (VocabDisplayMode::Micro, mode_micro),
            (VocabDisplayMode::Compact, mode_compact),
            (VocabDisplayMode::Full, mode_full),
        ],
        focuses: vec![
            (ContentFocusMode::MixedIelts, lm_mixed),
            (ContentFocusMode::WordsOnly, lm_words),
            (ContentFocusMode::PhrasesAndChunks, lm_phrases),
        ],
        intensities: vec![
            (StudyIntensity::AmbientChill, lm_chill),
            (StudyIntensity::BalancedIelts, lm_balanced),
            (StudyIntensity::IntensiveSprint, lm_intensive),
            (StudyIntensity::ReviewOnly, lm_review),
            (StudyIntensity::PassiveOnly, lm_passive),
        ],
    }));

    let tooltip = if hotkey_report.warnings.is_empty() {
        "IELTS Flow — Ambient Vocabulary"
    } else {
        "IELTS Flow — Một số phím tắt bị trùng (mở Tray để thao tác)"
    };

    let mut builder = TrayIconBuilder::with_id("ielts-flow-tray")
        .tooltip(tooltip)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            handle_tray_action(app, event.id().as_ref());
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _tray = builder.build(app)?;
    Ok(())
}

fn handle_tray_action(app: &AppHandle, id: &str) {
    let managed = app.state::<ManagedAppState>();
    match id {
        "open_control_center" => {
            open_control_center_window(app, None);
        }
        "open_setup_wizard" => {
            open_control_center_window(app, Some("setup".to_string()));
        }
        "open_quick_dict" => {
            open_quick_dict_window(app, None);
        }
        "open_placement" => {
            open_control_center_window(app, Some("overview&placement=1".to_string()));
        }
        "toggle_vocab" => {
            {
                let mut s = managed.settings.lock().expect("settings lock");
                let mut rt = managed.runtime.lock().expect("runtime lock");
                if rt.temporarily_hidden {
                    rt.restore_from_hide(now_epoch_secs());
                    s.vocab_overlay.visible = true;
                } else {
                    s.vocab_overlay.visible = !s.vocab_overlay.visible;
                }
            }
            let _ = persist_current_settings(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "toggle_review" => {
            let currently_open = managed
                .runtime
                .lock()
                .expect("runtime lock")
                .review_visible;
            if currently_open {
                let _ = trigger_snooze_review(app);
            } else {
                let _ = trigger_open_review(app, None, true);
            }
        }
        "rev_q_en_to_vi"
        | "rev_q_vi_to_en"
        | "rev_q_sentence_cloze"
        | "rev_q_collocation_match"
        | "rev_q_audio_recognition"
        | "rev_q_typing_recall"
        | "rev_q_self_recall" => {
            let qt = match id {
                "rev_q_en_to_vi" => QuestionType::EnToVi,
                "rev_q_vi_to_en" => QuestionType::ViToEn,
                "rev_q_sentence_cloze" => QuestionType::SentenceCloze,
                "rev_q_collocation_match" => QuestionType::CollocationMatch,
                "rev_q_audio_recognition" => QuestionType::AudioRecognition,
                "rev_q_typing_recall" => QuestionType::TypingRecall,
                _ => QuestionType::SelfRecall,
            };
            let _ = trigger_open_review(app, Some(qt), true);
        }
        "replay_current_audio" => {
            trigger_replay_current_audio(app);
        }
        "toggle_interactive" => {
            let _ = trigger_toggle_interactive(app);
        }
        "hide_toggle" => {
            let _ = trigger_toggle_quick_hide(app);
        }
        "hide_15m" => {
            let _ = trigger_temporary_hide(app, Some(15));
        }
        "hide_30m" => {
            let _ = trigger_temporary_hide(app, Some(30));
        }
        "hide_60m" => {
            let _ = trigger_temporary_hide(app, Some(60));
        }
        "dnd_30m" | "dnd_60m" | "dnd_480m" | "dnd_off" => {
            let mins: Option<i64> = match id {
                "dnd_30m" => Some(30),
                "dnd_60m" => Some(60),
                "dnd_480m" => Some(480),
                _ => None,
            };
            let now = now_epoch_secs();
            {
                let mut s = managed.settings.lock().expect("settings lock");
                s.dnd_until_epoch = mins.map(|m| now + m * 60);
            }
            {
                let mut rt = managed.runtime.lock().expect("runtime lock");
                let active = mins.is_some();
                rt.smart_hide_vocab = active;
                rt.smart_hide_review = active;
                rt.smart_hide_reason = if active {
                    Some("Đang bật Không làm phiền (DND)".to_string())
                } else {
                    None
                };
            }
            let _ = persist_current_settings(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "theme_spirit_fox_studio"
        | "theme_shiba_cafe"
        | "theme_starlight_cat"
        | "theme_scholar_owl_studio"
        | "theme_sakura_night"
        | "theme_lofi_study"
        | "theme_aurora_nordic"
        | "theme_cyber_deck"
        | "theme_matcha_zen"
        | "theme_oxford_academia"
        | "theme_twilight_cloud"
        | "theme_ocean_abyss"
        | "theme_obsidian"
        | "theme_chibi_owl"
        | "theme_capsule"
        | "theme_chibi_cat"
        | "theme_chibi_fox_bubble"
        | "theme_chamfer_hud"
        | "theme_frosted_cloud"
        | "theme_ribbon_bookmark" => {
            let theme = match id {
                "theme_spirit_fox_studio" => FrameTheme::SpiritFoxStudio,
                "theme_shiba_cafe" => FrameTheme::ShibaCafe,
                "theme_starlight_cat" => FrameTheme::StarlightCat,
                "theme_scholar_owl_studio" => FrameTheme::ScholarOwlStudio,
                "theme_sakura_night" => FrameTheme::SakuraNight,
                "theme_lofi_study" => FrameTheme::LofiStudy,
                "theme_aurora_nordic" => FrameTheme::AuroraNordic,
                "theme_cyber_deck" => FrameTheme::CyberDeck,
                "theme_matcha_zen" => FrameTheme::MatchaZen,
                "theme_oxford_academia" => FrameTheme::OxfordAcademia,
                "theme_twilight_cloud" => FrameTheme::TwilightCloud,
                "theme_ocean_abyss" => FrameTheme::OceanAbyss,
                "theme_obsidian" => FrameTheme::ObsidianGlass,
                "theme_chibi_owl" => FrameTheme::ChibiOwl,
                "theme_capsule" => FrameTheme::DynamicCapsule,
                "theme_chibi_cat" => FrameTheme::CozyChibiCat,
                "theme_chibi_fox_bubble" => FrameTheme::ChibiFoxBubble,
                "theme_chamfer_hud" => FrameTheme::ChamferHud,
                "theme_frosted_cloud" => FrameTheme::FrostedCloud,
                _ => FrameTheme::RibbonBookmark,
            };
            {
                let mut s = managed.settings.lock().expect("settings lock");
                s.theme = theme;
                let (vw, vh) = s.vocab_mode.recommended_logical_size(theme);
                s.vocab_overlay.width = vw;
                s.vocab_overlay.height = vh;
                let (rw, rh) = theme.recommended_review_size();
                s.review_overlay.width = rw;
                s.review_overlay.height = rh;
            }
            let _ = persist_current_settings(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "mode_micro" | "mode_compact" | "mode_full" => {
            let mode = match id {
                "mode_micro" => VocabDisplayMode::Micro,
                "mode_compact" => VocabDisplayMode::Compact,
                _ => VocabDisplayMode::Full,
            };
            {
                let mut s = managed.settings.lock().expect("settings lock");
                s.vocab_mode = mode;
                let (vw, vh) = mode.recommended_logical_size(s.theme);
                s.vocab_overlay.width = vw;
                s.vocab_overlay.height = vh;
            }
            let _ = persist_current_settings(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "lm_content_mixed" | "lm_content_words" | "lm_content_phrases" => {
            let focus = match id {
                "lm_content_words" => ContentFocusMode::WordsOnly,
                "lm_content_phrases" => ContentFocusMode::PhrasesAndChunks,
                _ => ContentFocusMode::MixedIelts,
            };
            {
                let mut s = managed.settings.lock().expect("settings lock");
                s.learning_mode.content_focus = focus;
            }
            let _ = persist_current_settings(&managed);
            refresh_word_for_active_mode(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "lm_int_chill" | "lm_int_balanced" | "lm_int_intensive" | "lm_int_review"
        | "lm_int_passive" => {
            let intensity = match id {
                "lm_int_chill" => StudyIntensity::AmbientChill,
                "lm_int_intensive" => StudyIntensity::IntensiveSprint,
                "lm_int_review" => StudyIntensity::ReviewOnly,
                "lm_int_passive" => StudyIntensity::PassiveOnly,
                _ => StudyIntensity::BalancedIelts,
            };
            {
                let mut s = managed.settings.lock().expect("settings lock");
                s.learning_mode.intensity = intensity;
                s.learning_mode.daily_new_override = None;
            }
            let _ = persist_current_settings(&managed);
            refresh_word_for_active_mode(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "lm_stage_all"
        | "lm_stage_foundation"
        | "lm_stage_intermediate"
        | "lm_stage_academic"
        | "lm_stage_advanced" => {
            let stages = match id {
                "lm_stage_foundation" => vec!["foundation".to_string()],
                "lm_stage_intermediate" => vec!["intermediate".to_string()],
                "lm_stage_academic" => vec!["academic".to_string()],
                "lm_stage_advanced" => vec!["advanced".to_string()],
                _ => vec![
                    "foundation".to_string(),
                    "intermediate".to_string(),
                    "academic".to_string(),
                    "advanced".to_string(),
                ],
            };
            {
                let mut s = managed.settings.lock().expect("settings lock");
                s.learning_mode.active_stages = stages.clone();
            }
            {
                let db = managed.db.lock().expect("db lock");
                let _ = sync_builtin_stage_packs(db.conn(), &stages);
            }
            let _ = persist_current_settings(&managed);
            refresh_word_for_active_mode(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "toggle_lock_all" => {
            {
                let mut s = managed.settings.lock().expect("settings lock");
                let next_locked = !s.vocab_overlay.position_locked;
                s.vocab_overlay.position_locked = next_locked;
                s.review_overlay.position_locked = next_locked;
            }
            let _ = persist_current_settings(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "reset_positions" => {
            {
                let defaults = AppSettings::default();
                let mut s = managed.settings.lock().expect("settings lock");
                s.vocab_overlay.monitor_id = None;
                s.vocab_overlay.anchor = defaults.vocab_overlay.anchor;
                s.vocab_overlay.offset_x = defaults.vocab_overlay.offset_x;
                s.vocab_overlay.offset_y = defaults.vocab_overlay.offset_y;
                s.review_overlay.monitor_id = None;
                s.review_overlay.anchor = defaults.review_overlay.anchor;
                s.review_overlay.offset_x = defaults.review_overlay.offset_x;
                s.review_overlay.offset_y = defaults.review_overlay.offset_y;
            }
            let _ = persist_current_settings(&managed);
            let _ = sync_windows_and_broadcast(app);
        }
        "toggle_autostart" => {
            let mgr = app.autolaunch();
            if mgr.is_enabled().unwrap_or(false) {
                let _ = mgr.disable();
            } else {
                let _ = mgr.enable();
            }
            let now_on = mgr.is_enabled().unwrap_or(false);
            AUTOSTART_CACHED.store(now_on, Ordering::SeqCst);
            let _ = sync_windows_and_broadcast(app);
        }
        "quit" => {
            app.exit(0);
        }
        _ => {}
    }
}
