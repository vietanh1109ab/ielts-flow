import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Palette,
  Settings,
  Sparkles,
  Star,
  Volume2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  Accent,
  FrameTheme,
  ReviewHotkeyActionPayload,
  ReviewOptionDto,
  ReviewQuestionDto,
  UiSyncPayload,
} from '../../lib/types';
import {
  enterReviewTypingFocus,
  exitReviewTypingFocus,
  getBootstrapState,
  openControlCenter,
  playWordAudio,
  setFrameTheme,
  snoozeReview,
  submitReviewAnswer,
  subscribeReviewHotkeyAction,
  subscribeStateSync,
  temporaryHideOverlays,
  triggerReviewNow,
  vocabMarkStatus,
  vocabNavigate,
  vocabToggleFavorite,
} from '../../lib/ipc';
import { FrameChrome } from './FrameChrome';
import {
  ClickablePhraseText,
  isMultiWordPhrase,
  usePhraseWordLookup,
  WordTokenInspector,
} from './PhraseWordLookup';
import {
  isStudioArtworkTheme,
  THEME_CATALOG,
  THEME_MAP,
  type ThemeCategory,
} from './themeRegistry';

const preventFocusMouseDown = (e: React.MouseEvent) => {
  e.preventDefault();
};

const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;

const SELF_RECALL_RATINGS = [
  { rating: 1, key: 'A', label: 'Quên', hint: '5p', tone: 'rose' },
  { rating: 2, key: 'B', label: 'Mờ', hint: '30p', tone: 'amber' },
  { rating: 3, key: 'C', label: 'Nhớ', hint: 'FSRS', tone: 'emerald' },
  { rating: 4, key: 'D', label: 'Dễ', hint: 'Dài', tone: 'sky' },
] as const;

function formatItemBadge(itemType: string, pos: string): string {
  switch (itemType) {
    case 'collocation':
      return 'colloc';
    case 'phrasal_verb':
      return 'phrasal v.';
    case 'academic_chunk':
      return 'chunk';
    default:
      return pos;
  }
}

function formatOptionLabel(label: string, questionType: ReviewQuestionDto['questionType']): string {
  const trimmed = label.trim();
  if (!trimmed) return trimmed;
  // Normalize Vietnamese meaning glosses in en_to_vi so all options start consistently capitalized
  if (questionType === 'en_to_vi') {
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  }
  return trimmed;
}

export const VocabOverlayApp: React.FC = () => {
  const [state, setState] = useState<UiSyncPayload | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const [themeDrawerOpen, setThemeDrawerOpen] = useState(false);
  const [themeCat, setThemeCat] = useState<'all' | ThemeCategory>('all');

  // In-place Active Recall / Quiz state (morphs inside this single Top-Left widget!)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null);
  const [feedbackText, setFeedbackText] = useState<string>('');
  const [showHint, setShowHint] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [typedText, setTypedText] = useState('');

  const shownAtRef = useRef<number>(Date.now());
  const submittingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stateRef = useRef<UiSyncPayload | null>(null);
  const flippedRef = useRef(false);
  const showHintRef = useRef(false);

  stateRef.current = state;
  flippedRef.current = flipped;
  showHintRef.current = showHint;

  const isQuizActive = Boolean(
    state?.reviewActive && state.reviewPreview && state.reviewPreview.wordId > 0,
  );
  const phraseLookup = usePhraseWordLookup(
    `${state?.currentWord.id ?? 0}:${isQuizActive ? 'quiz' : 'vocab'}`,
  );
  const activeQuestion: ReviewQuestionDto | undefined = isQuizActive
    ? state?.reviewPreview
    : undefined;
  const questionIdentity = activeQuestion
    ? `${activeQuestion.wordId}:${activeQuestion.questionType}:${activeQuestion.prompt}`
    : '';

  useEffect(() => {
    shownAtRef.current = Date.now();
    submittingRef.current = false;
    setSelectedIndex(null);
    setFeedback(null);
    setFeedbackText('');
    setShowHint(false);
    setFlipped(false);
    setTypedText('');
  }, [questionIdentity]);

  useEffect(() => {
    if (isQuizActive) {
      setThemeDrawerOpen(false);
    }
  }, [isQuizActive]);

  useEffect(() => {
    if (state?.typingFocusActive && inputRef.current) {
      inputRef.current.focus();
    }
  }, [state?.typingFocusActive]);

  const commitReview = useCallback(
    async (params: {
      wordId: number;
      questionType: ReviewQuestionDto['questionType'];
      isCorrect: boolean;
      usedHint: boolean;
      responseMs: number;
      explicitRating?: number;
      typedAnswer?: string;
    }) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      try {
        const res = await submitReviewAnswer(params);
        if (res.accepted) {
          setFeedback(res.isCorrect ? 'correct' : 'wrong');
          setFeedbackText(res.feedbackMessage);
        } else {
          submittingRef.current = false;
        }
      } catch (err) {
        console.error('Failed to submit in-place review answer:', err);
        submittingRef.current = false;
      }
    },
    [],
  );

  const handleSelectOption = useCallback(
    (opt: ReviewOptionDto) => {
      const s = stateRef.current;
      if (!s?.reviewActive || s.reviewPreview.wordId === 0 || submittingRef.current) return;
      const q = s.reviewPreview;
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      setSelectedIndex(opt.index);
      void commitReview({
        wordId: q.wordId,
        questionType: q.questionType,
        isCorrect: opt.isCorrect,
        usedHint: showHintRef.current,
        responseMs,
      });
    },
    [commitReview],
  );

  const handleSelfRecallRate = useCallback(
    (rating: number) => {
      const s = stateRef.current;
      if (
        !s?.reviewActive ||
        s.reviewPreview.wordId === 0 ||
        submittingRef.current ||
        !flippedRef.current
      ) {
        return;
      }
      const q = s.reviewPreview;
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      void commitReview({
        wordId: q.wordId,
        questionType: q.questionType,
        isCorrect: rating >= 2,
        usedHint: showHintRef.current,
        responseMs,
        explicitRating: rating,
      });
    },
    [commitReview],
  );

  const handleSubmitTyping = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const s = stateRef.current;
      const cleaned = typedText.trim();
      if (!s?.reviewActive || s.reviewPreview.wordId === 0 || submittingRef.current || !cleaned) {
        return;
      }
      const q = s.reviewPreview;
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      void commitReview({
        wordId: q.wordId,
        questionType: q.questionType,
        isCorrect: false,
        usedHint: showHintRef.current,
        responseMs,
        typedAnswer: cleaned,
      });
    },
    [commitReview, typedText],
  );

  useEffect(() => {
    let active = true;
    let unlistenState: (() => void) | null = null;
    let unlistenHotkeys: (() => void) | null = null;

    void (async () => {
      try {
        const initial = await getBootstrapState();
        if (!active) return;
        setState(initial);

        const u1 = await subscribeStateSync((next) => {
          if (active) setState(next);
        });
        if (!active) {
          u1();
          return;
        }
        unlistenState = u1;

        const u2 = await subscribeReviewHotkeyAction((ev: ReviewHotkeyActionPayload) => {
          if (!active) return;
          const cur = stateRef.current;
          if (!cur?.reviewActive || cur.reviewPreview.wordId === 0) return;
          const q = cur.reviewPreview;

          if (ev.action === 'focus_typing') {
            window.setTimeout(() => inputRef.current?.focus(), 30);
            return;
          }
          if (ev.action === 'flip_or_hint') {
            if (q.questionType === 'self_recall') {
              setFlipped(true);
            } else if (q.hintText) {
              setShowHint(true);
            }
            return;
          }
          if (ev.action === 'pick_option' && ev.index !== null) {
            if (q.questionType === 'self_recall') {
              if (flippedRef.current && ev.index >= 0 && ev.index <= 3) {
                handleSelfRecallRate(ev.index + 1);
              }
            } else if (q.options[ev.index]) {
              handleSelectOption(q.options[ev.index]);
            }
          }
        });
        if (!active) {
          u2();
          return;
        }
        unlistenHotkeys = u2;
      } catch (err) {
        console.error('Failed to bootstrap unified overlay:', err);
      }
    })();

    return () => {
      active = false;
      if (unlistenState) unlistenState();
      if (unlistenHotkeys) unlistenHotkeys();
    };
  }, [handleSelectOption, handleSelfRecallRate]);

  useEffect(() => {
    if (!audioNote) return;
    const t = window.setTimeout(() => setAudioNote(null), 2600);
    return () => window.clearTimeout(t);
  }, [audioNote]);

  if (!state) return null;

  const {
    settings,
    interactiveMode,
    typingFocusActive,
    currentWord,
    dailyProgressCount,
    dailyProgressTarget,
    learningSummary,
    hotkeyWarnings,
  } = state;
  const mode = settings.vocabMode;
  const theme = settings.theme;
  const themeMeta = THEME_MAP[theme] ?? THEME_MAP.spirit_fox_studio;
  const isStudioArt = isStudioArtworkTheme(theme);
  const isCompanion = settings.displayLayout === 'companion_panel';
  const showDirectControls = settings.alwaysInteractive || interactiveMode;
  const isLight = settings.colorScheme === 'light' && !isStudioArt;
  const isCloud = !isCompanion && theme === 'frosted_cloud';
  const isHud = !isCompanion && theme === 'chamfer_hud';
  const isFox = !isCompanion && theme === 'chibi_fox_bubble';
  const isRibbon = !isCompanion && theme === 'ribbon_bookmark';
  const isPhrase = currentWord.itemType !== 'word';

  const progressPct = Math.min(
    100,
    Math.round((dailyProgressCount / Math.max(1, dailyProgressTarget)) * 100),
  );

  const progressFillClass =
    theme === 'cozy_chibi_cat'
      ? 'progress-fill-cozy'
      : theme === 'dynamic_capsule'
        ? 'progress-fill-capsule'
        : isHud
          ? 'progress-fill-hud'
          : isRibbon
            ? 'progress-fill-ribbon'
            : 'progress-fill-default';

  const isMarkedKnown =
    currentWord.status === 'known' ||
    currentWord.status === 'mastered' ||
    currentWord.status === 'fast_track_verify';

  const isLearningState =
    currentWord.status === 'learning' ||
    currentWord.status === 'relearning' ||
    currentWord.status === 'priming';

  const statusDotColor = isMarkedKnown
    ? 'bg-emerald-400'
    : isLearningState
      ? 'bg-amber-400'
      : currentWord.status === 'reviewing'
        ? 'bg-sky-400'
        : 'bg-indigo-400';

  const posBadgeClass = isLight
    ? isPhrase
      ? 'bg-teal-500/15 text-teal-800'
      : 'bg-indigo-500/12 text-indigo-700'
    : isPhrase
      ? 'bg-teal-400/15 text-teal-200'
      : isHud
        ? 'bg-cyan-400/15 text-cyan-200 font-mono uppercase'
        : isRibbon || theme === 'cozy_chibi_cat'
          ? 'bg-amber-400/15 text-amber-200'
          : 'bg-indigo-400/18 text-indigo-200';

  const textPrimary = isLight ? 'text-slate-900' : 'text-slate-50';
  const textIpa = isLight ? 'text-sky-700' : isStudioArt ? themeMeta.ipaClass : 'text-sky-300';
  const textMeaning = isLight
    ? 'text-emerald-700'
    : isStudioArt
      ? themeMeta.meaningClass
      : 'text-emerald-300';
  const textSecondary = isLight ? 'text-slate-700' : 'text-slate-200/90';
  const textMuted = isLight ? 'text-slate-500' : 'text-slate-400';

  const ukHasNativeVoice =
    learningSummary.audioStatus.piperUkInstalled ||
    learningSummary.audioStatus.winrtUkInstalled;

  const handlePlayAudio = async (accent: Accent, wordOverride?: string) => {
    try {
      const res = await playWordAudio(wordOverride ?? currentWord.lemma, accent);
      if (!res.ok) {
        setAudioNote(res.message ?? 'Không thể phát âm thanh lúc này');
      } else if (res.usedFallbackAccent) {
        setAudioNote('Tạm dùng giọng US offline (chưa cài gói UK)');
      }
    } catch {
      setAudioNote('Lỗi phát âm thanh offline');
    }
  };

  const handlePickQuickTheme = async (nextTheme: FrameTheme) => {
    try {
      await setFrameTheme(nextTheme);
    } catch (err) {
      console.error('Failed to switch frame theme:', err);
    }
  };

  // =========================================================================
  // DEDICATED COMPANION PANEL LAYOUT (1/2 Left Laptop Screen — Spacious & Always-Clickable!)
  // =========================================================================
  if (isCompanion) {
    const regionLabel =
      settings.vocabOverlay.region === 'left_half'
        ? '1/2 Trái'
        : settings.vocabOverlay.region === 'right_half'
          ? '1/2 Phải'
          : 'Toàn màn';
    const filteredThemes =
      themeCat === 'all'
        ? THEME_CATALOG
        : THEME_CATALOG.filter((t) => t.category === themeCat);
    const companionQuizMood =
      isQuizActive && feedback === 'correct'
        ? 'happy'
        : isQuizActive && feedback === 'wrong'
          ? 'retry'
          : isQuizActive
            ? 'curious'
            : 'idle';

    const renderCompanionTopBar = () => (
      <div className="relative z-20 flex items-center justify-between gap-2 px-4 pt-3.5 pb-1.5">
        {/* Top-Left subtle status pill (never obscures center chibi!) */}
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#090d1a]/62 backdrop-blur-md border border-white/14 shadow-lg">
          <span className={`w-2 h-2 rounded-full ${statusDotColor} shadow-sm`} />
          <span className="text-[11px] font-semibold tracking-wide text-slate-100">
            IELTS FLOW
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-slate-200 font-medium">
            {regionLabel}
          </span>
          {settings.learningMode.maxCefrLevel && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-500/22 text-sky-200 font-semibold">
              ≤ {settings.learningMode.maxCefrLevel}
            </span>
          )}
        </div>

        {/* Top-Right direct-click utility bar */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusMouseDown}
            onClick={() => {
              setThemeDrawerOpen((prev) => {
                const next = !prev;
                if (next) setThemeCat(themeMeta.category);
                return next;
              });
            }}
            title="Đổi mẫu khung Studio (20 mẫu)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium backdrop-blur-md border transition-all cursor-pointer shadow-md ${
              themeDrawerOpen
                ? 'bg-indigo-500/80 border-indigo-300/70 text-white'
                : 'bg-[#090d1a]/62 hover:bg-[#090d1a]/82 border-white/14 text-slate-100'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Khung</span>
          </button>

          {!isQuizActive && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={preventFocusMouseDown}
              onClick={() => {
                setThemeDrawerOpen(false);
                void triggerReviewNow();
              }}
              title="Kiểm tra trắc nghiệm ngay"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#090d1a]/62 hover:bg-amber-500/35 border border-white/14 hover:border-amber-300/50 text-amber-200 text-[11px] font-medium backdrop-blur-md transition-all cursor-pointer shadow-md"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Quiz</span>
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusMouseDown}
            onClick={() => void openControlCenter('studio')}
            title="Mở Control Center & Studio"
            className="p-1.5 rounded-full bg-[#090d1a]/62 hover:bg-[#090d1a]/82 border border-white/14 text-slate-200 hover:text-white backdrop-blur-md transition-colors cursor-pointer shadow-md"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusMouseDown}
            onClick={() => void temporaryHideOverlays(null)}
            title="Ẩn / Hiện nhanh (Alt+2)"
            className="p-1.5 rounded-full bg-[#090d1a]/62 hover:bg-[#090d1a]/82 border border-white/14 text-slate-200 hover:text-white backdrop-blur-md transition-colors cursor-pointer shadow-md"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );

    // Always push the learning/quiz card cleanly to the bottom on all 12 artwork themes (no floating void!),
    // while keeping a compact min-h-[68px] floor so 150% DPI laptops never clip!
    const heroSpacerClass = themeDrawerOpen
      ? 'h-2 shrink-0'
      : isStudioArt
        ? 'flex-1 min-h-[68px]'
        : 'flex-1 min-h-[16px]';

    return (
      <FrameChrome
        label="vocab-overlay"
        theme={theme}
        colorScheme={settings.colorScheme}
        displayLayout="companion_panel"
        alwaysInteractive={settings.alwaysInteractive}
        opacity={settings.opacity}
        borderOpacity={settings.borderOpacity}
        interactive={interactiveMode}
        positionLocked={settings.vocabOverlay.positionLocked}
        mascotMood={companionQuizMood}
        hideTooltip="Ẩn / Hiện (Alt+2)"
        onQuickHide={() =>
          isQuizActive ? void snoozeReview() : void temporaryHideOverlays(null)
        }
        progressPct={progressPct}
      >
        <div className="flex flex-col h-full w-full min-h-0">
          {renderCompanionTopBar()}

          {/* Breathing window showcasing the hand-painted Chibi / Studio art unobstructed! */}
          <div className={heroSpacerClass} />

          {/* INLINE QUICK THEME GALLERY DRAWER (1-click switching directly on laptop monitor!) */}
          {themeDrawerOpen ? (
            <div className="mx-4 mb-4 flex-1 min-h-0 rounded-[24px] bg-[#0a0e1b]/92 backdrop-blur-xl border border-white/14 p-4 shadow-2xl flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[14px] font-semibold text-white">
                    Bộ sưu tập 20 mẫu khung Studio
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Bấm trực tiếp để đổi khung ngay trên màn hình này
                  </div>
                </div>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => setThemeDrawerOpen(false)}
                  className="p-1.5 rounded-xl bg-white/8 hover:bg-white/16 text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Category pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: 'Tất cả (20)' },
                    { id: 'chibi_studio', label: '🦊 Chibi (4)' },
                    { id: 'art_atmosphere', label: '🎨 Nghệ thuật (8)' },
                    { id: 'minimal_hud', label: '✨ Tối giản (8)' },
                  ] as Array<{ id: 'all' | ThemeCategory; label: string }>
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    tabIndex={-1}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => setThemeCat(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11.5px] font-medium transition-all cursor-pointer ${
                      themeCat === cat.id
                        ? 'bg-indigo-500/35 border border-indigo-300/60 text-white'
                        : 'bg-white/[0.05] border border-white/[0.08] text-slate-300 hover:bg-white/[0.1]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Visual 2-column / 4-column thumbnail grid */}
              <div className="grid grid-cols-2 gap-2.5 overflow-y-auto pr-1 flex-1 min-h-0">
                {filteredThemes.map((t) => {
                  const selected = t.id === theme;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      tabIndex={-1}
                      onMouseDown={preventFocusMouseDown}
                      onClick={() => void handlePickQuickTheme(t.id)}
                      className={`group relative rounded-2xl overflow-hidden text-left border transition-all cursor-pointer min-h-[112px] flex flex-col justify-end p-2.5 ${
                        selected
                          ? 'border-indigo-300 ring-2 ring-indigo-400/50 shadow-lg'
                          : 'border-white/12 hover:border-white/30'
                      }`}
                      style={{
                        backgroundColor: '#111626',
                      }}
                    >
                      {t.artwork ? (
                        <img
                          src={t.artwork}
                          alt={t.name}
                          draggable={false}
                          className="absolute inset-0 w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div
                          className="absolute inset-0"
                          style={{
                            background: `radial-gradient(circle at 25% 20%, ${t.accentSoft}, transparent 60%), linear-gradient(155deg, #161c30 0%, #0b0f1c 100%)`,
                          }}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#080c18]/92 via-[#080c18]/45 to-transparent" />
                      {selected && (
                        <span className="absolute top-2 right-2 z-10 w-5 h-5 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                      <div className="relative z-10">
                        <div className="text-[12px] font-semibold text-white leading-tight truncate">
                          {t.name}
                        </div>
                        <div className="text-[10px] text-slate-300/90 truncate mt-0.5">
                          {t.tag}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : isQuizActive && activeQuestion ? (
            /* ============================================================
               COMPANION IN-PLACE ACTIVE RECALL QUIZ (Spacious & Clickable!)
               ============================================================ */
            (() => {
              const q = activeQuestion;
              const audioHidesAnswer =
                feedback === null &&
                (q.questionType === 'vi_to_en' ||
                  q.questionType === 'sentence_cloze' ||
                  q.questionType === 'collocation_match');
              return (
                <div
                  className={`animate-card-reveal mx-4 mb-4 rounded-[24px] bg-[#0a0f1e]/82 backdrop-blur-xl border border-white/14 p-5 shadow-2xl flex flex-col gap-3.5 overflow-y-auto ${
                    !isStudioArt ? 'my-auto' : ''
                  }`}
                >
                  {/* Quiz Header */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-semibold uppercase tracking-[0.1em] px-2.5 py-1 rounded-full border border-white/12"
                      style={{
                        backgroundColor: themeMeta.accentSoft,
                        color: themeMeta.accentHex,
                      }}
                    >
                      ⚡ {q.questionTypeLabel}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {!audioHidesAnswer && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={preventFocusMouseDown}
                          onClick={() => void handlePlayAudio('uk', q.lemma)}
                          title="Nghe phát âm (Alt+R)"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-sky-200 text-[11.5px] font-medium cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Nghe</span>
                        </button>
                      )}

                      {q.hintText && q.questionType !== 'self_recall' && !showHint && (
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={feedback !== null}
                          onMouseDown={preventFocusMouseDown}
                          onClick={() => setShowHint(true)}
                          title="Gợi ý (Alt+H)"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11.5px] font-medium cursor-pointer"
                        >
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>Gợi ý</span>
                        </button>
                      )}

                      <button
                        type="button"
                        tabIndex={-1}
                        disabled={feedback !== null}
                        onMouseDown={preventFocusMouseDown}
                        onClick={() => void snoozeReview()}
                        title="Hoãn câu hỏi (không tính sai)"
                        className="px-2.5 py-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-slate-300 text-[11.5px] font-medium cursor-pointer"
                      >
                        Hoãn
                      </button>
                    </div>
                  </div>

                  {/* Quiz Prompt */}
                  <div>
                    <div className="text-[19px] font-semibold leading-snug text-white">
                      {q.prompt}
                    </div>
                    {(q.promptSub || (showHint && q.hintText)) && (
                      <div className="text-[13px] text-slate-300 mt-1">
                        {showHint && q.hintText ? `💡 Gợi ý: ${q.hintText}` : q.promptSub}
                      </div>
                    )}
                  </div>

                  {/* Interactive Quiz Body */}
                  {q.questionType === 'self_recall' ? (
                    !flipped ? (
                      <div className="flex flex-col gap-3">
                        <div className="px-4 py-3 rounded-2xl bg-white/[0.05] border border-white/[0.08] text-[13px] text-slate-300">
                          Hãy tự nhẩm nghĩa tiếng Việt và cách đặt câu IELTS trước khi lật đáp án.
                        </div>
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={preventFocusMouseDown}
                          onClick={() => setFlipped(true)}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-indigo-500/35 hover:bg-indigo-500/50 border border-indigo-300/40 text-white text-[14px] font-semibold cursor-pointer transition-all"
                        >
                          <Eye className="w-4 h-4" />
                          <span>Lật đáp án (Alt+H)</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        <div className="px-4 py-3 rounded-2xl bg-white/[0.06] border border-white/[0.1]">
                          <div className={`text-[17px] font-semibold ${textMeaning}`}>
                            {q.meaningVi}
                          </div>
                          {q.exampleEn && (
                            <div className="text-[13px] italic text-slate-300 mt-1">
                              {q.exampleEn}
                            </div>
                          )}
                          {q.exampleVi && (
                            <div className="text-[12px] text-slate-300/85 mt-0.5">
                              → {q.exampleVi}
                            </div>
                          )}
                        </div>
                        <div className="grid grid-cols-4 gap-2">
                          {SELF_RECALL_RATINGS.map((r) => (
                            <button
                              key={r.rating}
                              type="button"
                              tabIndex={-1}
                              disabled={feedback !== null}
                              onMouseDown={preventFocusMouseDown}
                              onClick={() => handleSelfRecallRate(r.rating)}
                              className="flex flex-col items-center py-2.5 px-2 rounded-2xl bg-white/[0.08] hover:bg-indigo-500/30 border border-white/10 text-white text-[12.5px] font-semibold cursor-pointer transition-all"
                            >
                              <span>
                                {r.key} · {r.label}
                              </span>
                              <span className="text-[10.5px] text-slate-400 mt-0.5">
                                {r.hint}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  ) : q.questionType === 'typing_recall' ? (
                    <form onSubmit={handleSubmitTyping} className="flex flex-col gap-2.5">
                      {q.maskedHint && (
                        <div className={`font-mono-num text-[13px] ${textIpa}`}>
                          {q.maskedHint}
                        </div>
                      )}
                      {!typingFocusActive ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={feedback !== null}
                          onMouseDown={preventFocusMouseDown}
                          onClick={() => void enterReviewTypingFocus()}
                          className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border border-dashed border-sky-400/50 bg-sky-500/12 hover:bg-sky-500/22 text-sky-100 text-[13.5px] font-medium cursor-pointer"
                        >
                          <Keyboard className="w-4 h-4" />
                          <span>Bấm vào đây hoặc nhấn Alt+T để gõ đáp án...</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            ref={inputRef}
                            type="text"
                            value={typedText}
                            disabled={feedback !== null}
                            onChange={(e) => setTypedText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                void exitReviewTypingFocus();
                              }
                            }}
                            placeholder="Gõ từ tiếng Anh rồi nhấn Enter..."
                            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#070b15] border border-sky-400/70 text-[14px] text-white outline-none"
                          />
                          <button
                            type="submit"
                            disabled={feedback !== null || !typedText.trim()}
                            className="px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[13px] font-semibold cursor-pointer"
                          >
                            Gửi
                          </button>
                        </div>
                      )}
                    </form>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {q.options.map((opt) => {
                        const isPicked = selectedIndex === opt.index;
                        let optCls =
                          'bg-white/[0.08] hover:bg-indigo-500/28 border-white/10 hover:border-indigo-300/45 text-slate-100';
                        if (feedback !== null) {
                          if (opt.isCorrect) {
                            optCls =
                              'bg-emerald-500/28 border-emerald-400/70 text-emerald-100';
                          } else if (isPicked) {
                            optCls = 'bg-rose-500/28 border-rose-400/70 text-rose-100';
                          } else {
                            optCls = 'bg-white/[0.03] border-white/5 text-slate-500 opacity-50';
                          }
                        }
                        const keyLabel = OPTION_KEYS[opt.index] ?? String(opt.index + 1);
                        return (
                          <button
                            key={opt.index}
                            type="button"
                            tabIndex={-1}
                            onMouseDown={preventFocusMouseDown}
                            onClick={() => handleSelectOption(opt)}
                            className={`flex items-center gap-3 px-4 py-3 rounded-2xl border text-left text-[14px] font-medium transition-all cursor-pointer ${optCls}`}
                          >
                            <span className="font-mono-num text-[12px] w-6 h-6 rounded-lg bg-white/12 text-sky-300 flex items-center justify-center shrink-0">
                              {keyLabel}
                            </span>
                            <span className="leading-snug">
                              {formatOptionLabel(opt.label, q.questionType)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Feedback / Footer */}
                  <div className="min-h-[20px] flex items-center justify-between text-[12px] pt-1 border-t border-white/[0.08]">
                    {feedback === 'correct' ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{feedbackText}</span>
                      </span>
                    ) : feedback === 'wrong' ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-rose-300">
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{feedbackText}</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        Bấm trực tiếp bằng chuột hoặc phím tắt Alt+A/B/C · Alt+S hoãn
                      </span>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            /* ============================================================
               COMPANION SPACIOUS VOCABULARY CARD (Always-Clickable Study Desk!)
               ============================================================ */
            <div
              key={`${currentWord.id}-${theme}`}
              className={`animate-card-reveal mx-4 mb-4 rounded-[24px] bg-[#0a0f1d]/76 backdrop-blur-xl border border-white/13 p-5 shadow-2xl flex flex-col gap-3.5 overflow-y-auto ${
                !isStudioArt ? 'my-auto' : ''
              }`}
            >
              {/* Row 1: Meta pills + Direct-click UK / US / Favorite */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-white/10"
                    style={{
                      backgroundColor: themeMeta.accentSoft,
                      color: themeMeta.accentHex,
                    }}
                  >
                    {formatItemBadge(currentWord.itemType, currentWord.pos)}
                  </span>
                  {currentWord.cefrRef && (
                    <span className="font-mono-num text-[11px] px-2 py-0.5 rounded-full bg-white/[0.08] text-slate-200 font-medium">
                      {currentWord.cefrRef}
                    </span>
                  )}
                  {currentWord.topic && (
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/[0.06] text-slate-300">
                      {currentWord.topic}
                    </span>
                  )}
                  {currentWord.id > 0 && (
                    <span
                      title="Cần trả lời đúng 3 lần trắc nghiệm để ghi nhận Đã nhớ"
                      className={`font-mono-num text-[10.5px] px-2 py-0.5 rounded-full font-semibold border ${
                        currentWord.quizCorrectCount >= 3 || currentWord.status === 'mastered'
                          ? 'bg-emerald-500/22 border-emerald-400/50 text-emerald-200'
                          : currentWord.quizCorrectCount > 0
                            ? 'bg-amber-500/18 border-amber-400/45 text-amber-200'
                            : 'bg-white/[0.06] border-white/10 text-slate-300'
                      }`}
                    >
                      {currentWord.quizCorrectCount >= 3 || currentWord.status === 'mastered'
                        ? '✓ Đã nhớ 3/3'
                        : `Nhớ ${Math.min(currentWord.quizCorrectCount ?? 0, 3)}/3`}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void handlePlayAudio('uk')}
                    title={
                      ukHasNativeVoice
                        ? `Phát âm Anh-Anh (${settings.hotkeyReplayAudio || 'Alt+3'} đọc lại)`
                        : `Phát âm UK — tạm dùng giọng US offline (${settings.hotkeyReplayAudio || 'Alt+3'} đọc lại)`
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.09] hover:bg-sky-500/25 border border-white/10 text-sky-200 text-[11.5px] font-medium transition-colors cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>UK</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void handlePlayAudio('us')}
                    title="Phát âm Anh-Mỹ (US offline)"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.09] hover:bg-indigo-500/25 border border-white/10 text-indigo-200 text-[11.5px] font-medium transition-colors cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>US</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={currentWord.id <= 0}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void vocabToggleFavorite(currentWord.id)}
                    title={currentWord.isFavorite ? 'Bỏ yêu thích' : 'Lưu vào Yêu thích'}
                    className="p-1.5 rounded-xl bg-white/[0.09] hover:bg-white/[0.16] border border-white/10 transition-colors cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        currentWord.isFavorite
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Row 2: Hero Headword & Oxford IPA (multi-word phrases support click-to-lookup per word!) */}
              <div className="flex flex-col gap-2">
                <div>
                  <h1
                    className={`font-bold tracking-[-0.025em] leading-[1.18] text-white break-words ${
                      currentWord.lemma.length > 26
                        ? 'text-[23px]'
                        : currentWord.lemma.length > 16
                          ? 'text-[27px]'
                          : 'text-[32px]'
                    }`}
                  >
                    <ClickablePhraseText
                      text={currentWord.lemma}
                      selectedToken={phraseLookup.selectedToken}
                      onSelectToken={phraseLookup.selectToken}
                      enabled={currentWord.id > 0}
                    />
                  </h1>
                  <div className="flex items-center justify-between gap-2 flex-wrap mt-1">
                    {currentWord.ipaUk ? (
                      <div className={`font-ipa text-[15.5px] tracking-[0.01em] ${textIpa}`}>
                        {currentWord.ipaUk}
                      </div>
                    ) : (
                      <span />
                    )}
                    {isMultiWordPhrase(currentWord.lemma) && (
                      <span className="text-[10.5px] text-slate-400/90">
                        Bấm từng từ để xem nghĩa
                      </span>
                    )}
                  </div>
                </div>

                <WordTokenInspector
                  token={phraseLookup.selectedToken}
                  loading={phraseLookup.loading}
                  entry={phraseLookup.entry}
                  adding={phraseLookup.adding}
                  addedToDeck={phraseLookup.addedToDeck}
                  onPlayAudio={(w) => void playWordAudio(w, settings.autoSpeakAccent)}
                  onAddToDeck={() => void phraseLookup.addSelectedToDeck()}
                  onClose={phraseLookup.clear}
                />
              </div>

              {/* Row 3: Crystal-clear Vietnamese Meaning */}
              <div className={`text-[19px] font-semibold leading-snug ${textMeaning}`}>
                {currentWord.meaningVi}
              </div>

              {/* Row 4: IELTS Example Quote + Collocation Chip + Optional Audio Notice */}
              {(audioNote || currentWord.exampleEn || currentWord.collocation) && (
                <div className="rounded-2xl bg-white/[0.05] border border-white/[0.08] px-4 py-3 flex flex-col gap-2">
                  {currentWord.exampleEn && (
                    <div className="flex flex-col gap-1">
                      <p className="text-[13.5px] italic leading-relaxed text-slate-100/95">
                        “{currentWord.exampleEn}”
                      </p>
                      {currentWord.exampleVi && (
                        <p className="text-[12.5px] leading-relaxed text-slate-300/90">
                          → {currentWord.exampleVi}
                        </p>
                      )}
                    </div>
                  )}
                  {audioNote && (
                    <div className="text-[11.5px] text-amber-200 bg-amber-500/12 border border-amber-400/25 rounded-lg px-2.5 py-1">
                      🔊 {audioNote}
                    </div>
                  )}
                  {currentWord.collocation && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-0.5 rounded-full bg-white/[0.08] text-slate-200">
                        <Sparkles
                          className="w-3 h-3 shrink-0"
                          style={{ color: themeMeta.accentHex }}
                        />
                        <span>
                          Collocation:{' '}
                          <ClickablePhraseText
                            text={currentWord.collocation}
                            selectedToken={phraseLookup.selectedToken}
                            onSelectToken={phraseLookup.selectToken}
                            enabled={currentWord.id > 0}
                            allowSingleWord={true}
                          />
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Row 5: Direct-Click Action Controls (always clickable on left laptop screen!) */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void vocabNavigate(-1)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/10 text-slate-100 text-[12.5px] font-medium transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Trước</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void vocabNavigate(1)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/10 text-slate-100 text-[12.5px] font-medium transition-colors cursor-pointer"
                  >
                    <span>Tiếp theo</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={currentWord.id <= 0}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => {
                      if (currentWord.id > 0) void vocabMarkStatus(currentWord.id, 'known');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[12.5px] font-semibold transition-all cursor-pointer disabled:opacity-40 ${
                      isMarkedKnown
                        ? 'bg-emerald-500/28 border-emerald-400/60 text-emerald-200'
                        : 'bg-white/[0.08] hover:bg-emerald-500/20 border-white/10 text-slate-100'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Đã biết</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={currentWord.id <= 0}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => {
                      if (currentWord.id > 0) void vocabMarkStatus(currentWord.id, 'learning');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[12.5px] font-semibold transition-all cursor-pointer disabled:opacity-40 ${
                      isLearningState
                        ? 'bg-amber-500/28 border-amber-400/60 text-amber-200'
                        : 'bg-white/[0.08] hover:bg-amber-500/20 border-white/10 text-slate-100'
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Chưa rõ</span>
                  </button>
                </div>
              </div>

              {/* Row 6: Sleek Daily Progress & Live Study Stats */}
              <div className="flex flex-col gap-1.5 pt-1.5 border-t border-white/[0.08]">
                <div className="h-[4px] w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      background: `linear-gradient(90deg, ${themeMeta.accentHex}, #818cf8)`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    Hôm nay:{' '}
                    <strong className="font-mono-num text-slate-100">
                      {dailyProgressCount}/{dailyProgressTarget}
                    </strong>{' '}
                    từ mới · <span className="font-mono text-sky-300">{settings.hotkeyReplayAudio || 'Alt+3'}</span> đọc lại
                  </span>
                  <span>
                    Ôn tập:{' '}
                    <strong className="font-mono-num text-amber-300">
                      {learningSummary.dueReviewsCount}
                    </strong>{' '}
                    · Thành thạo:{' '}
                    <strong className="font-mono-num text-emerald-300">
                      {learningSummary.masteredTotal}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </FrameChrome>
    );
  }

  // =========================================================================
  // IN-PLACE ACTIVE RECALL / TRẮC NGHIỆM MODE (Compact Widget Mode)
  // =========================================================================
  if (isQuizActive && activeQuestion) {
    const q = activeQuestion;
    const mascotMood =
      feedback === 'correct' ? 'happy' : feedback === 'wrong' ? 'retry' : 'curious';

    const optionShapeClass = isHud
      ? 'chamfer-answer-plate'
      : isRibbon
        ? 'ribbon-answer-strip'
        : isFox || isCloud
          ? 'rounded-xl'
          : 'rounded-xl';

    const renderOptionButton = (opt: ReviewOptionDto) => {
      const isPicked = selectedIndex === opt.index;
      let style = isLight
        ? 'bg-slate-900/[0.05] hover:bg-indigo-500/15 text-slate-900'
        : 'bg-white/[0.07] hover:bg-indigo-500/25 text-slate-100';
      if (feedback !== null) {
        if (opt.isCorrect) {
          style = isLight
            ? 'bg-emerald-500/20 text-emerald-900 ring-1 ring-emerald-500/50'
            : 'bg-emerald-500/28 text-emerald-100 ring-1 ring-emerald-400/60';
        } else if (isPicked) {
          style = isLight
            ? 'bg-rose-500/20 text-rose-900 ring-1 ring-rose-500/50'
            : 'bg-rose-500/28 text-rose-100 ring-1 ring-rose-400/60';
        } else {
          style = isLight
            ? 'bg-slate-900/[0.02] text-slate-400 opacity-55'
            : 'bg-white/[0.03] text-slate-500 opacity-50';
        }
      }
      const keyLabel = OPTION_KEYS[opt.index] ?? String(opt.index + 1);
      return (
        <button
          key={opt.index}
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusMouseDown}
          onClick={() => handleSelectOption(opt)}
          className={`flex items-center gap-2.5 px-3 py-1.5 text-left text-[12px] font-medium transition-all cursor-pointer ${optionShapeClass} ${style}`}
        >
          <span
            className={`font-mono-num text-[10px] w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
              isLight ? 'bg-slate-900/10 text-indigo-700' : 'bg-white/10 text-sky-300'
            }`}
          >
            {keyLabel}
          </span>
          <span className="truncate">{formatOptionLabel(opt.label, q.questionType)}</span>
        </button>
      );
    };

    const footerHint =
      q.questionType === 'self_recall'
        ? flipped
          ? 'Bấm hoặc Alt+A..D · Alt+S hoãn'
          : 'Alt+H lật đáp án · Alt+S hoãn'
        : q.questionType === 'typing_recall'
          ? typingFocusActive
            ? 'Enter gửi · Esc thoát'
            : 'Alt+T để gõ · Alt+S hoãn'
          : 'Bấm đáp án hoặc Alt+A/B/C · Alt+S hoãn';

    return (
      <FrameChrome
        label="vocab-overlay"
        theme={theme}
        colorScheme={settings.colorScheme}
        displayLayout={settings.displayLayout}
        alwaysInteractive={settings.alwaysInteractive}
        opacity={Math.max(settings.opacity, 0.9)}
        borderOpacity={settings.borderOpacity}
        interactive={interactiveMode}
        positionLocked={settings.vocabOverlay.positionLocked}
        mascotMood={mascotMood}
        hideTooltip="Hoãn câu hỏi (Alt+S)"
        onQuickHide={() => void snoozeReview()}
        hudTag={q.questionTypeLabel}
        progressPct={progressPct}
      >
        <div className="animate-card-reveal flex flex-col justify-between h-full gap-1.5 min-h-0">
          {/* Quiz Top Header */}
          <div className={`flex items-center gap-1.5 ${isCloud ? 'justify-center' : 'justify-between'}`}>
            <span className={`text-[9.5px] font-semibold uppercase tracking-[0.09em] truncate ${textIpa}`}>
              {q.questionTypeLabel}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {!(
                feedback === null &&
                (q.questionType === 'vi_to_en' ||
                  q.questionType === 'sentence_cloze' ||
                  q.questionType === 'collocation_match')
              ) && (
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void handlePlayAudio('uk', q.lemma)}
                  title="Nghe phát âm (Alt+R)"
                  className={`p-1 rounded-full transition-colors cursor-pointer ${
                    isLight ? 'hover:bg-slate-900/10 text-sky-700' : 'hover:bg-white/10 text-sky-300'
                  }`}
                >
                  <Volume2 className="w-3 h-3" />
                </button>
              )}
              {q.hintText && q.questionType !== 'self_recall' && !showHint && (
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={feedback !== null}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => setShowHint(true)}
                  title="Gợi ý (Alt+H)"
                  className={`p-1 rounded-full transition-colors cursor-pointer ${
                    isLight ? 'hover:bg-slate-900/10 text-amber-600' : 'hover:bg-white/10 text-amber-300'
                  }`}
                >
                  <Lightbulb className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                tabIndex={-1}
                disabled={feedback !== null}
                onMouseDown={preventFocusMouseDown}
                onClick={() => void snoozeReview()}
                title="Hoãn câu hỏi (không tính sai)"
                className={`text-[10px] px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                  isLight
                    ? 'bg-slate-900/[0.06] hover:bg-slate-900/12 text-slate-600'
                    : 'bg-white/[0.08] hover:bg-white/15 text-slate-300'
                }`}
              >
                Hoãn
              </button>
            </div>
          </div>

          {/* Prompt */}
          <div className={isCloud ? 'text-center' : ''}>
            <div className={`text-[14px] font-semibold leading-snug line-clamp-2 ${textPrimary}`}>
              {q.prompt}
            </div>
            {(q.promptSub || (showHint && q.hintText)) && (
              <div className={`text-[11px] truncate mt-0.5 ${textSecondary}`}>
                {showHint && q.hintText ? `Gợi ý: ${q.hintText}` : q.promptSub}
              </div>
            )}
          </div>

          {/* Interactive Action Area */}
          <div className="flex flex-col gap-1.5">
            {q.questionType === 'self_recall' ? (
              !flipped ? (
                <div className="flex flex-col gap-2">
                  <div className={`px-3 py-2 rounded-xl text-[11.5px] leading-snug ${isLight ? 'bg-slate-900/[0.04] text-slate-600' : 'bg-white/[0.05] text-slate-300'}`}>
                    Hãy tự nhẩm nghĩa tiếng Việt và cách dùng trước khi lật đáp án.
                  </div>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => setFlipped(true)}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-500/25 hover:bg-indigo-500/35 text-[12px] font-medium cursor-pointer ${optionShapeClass} ${textPrimary}`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Lật đáp án (Alt+H)</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className={`px-2.5 py-1.5 rounded-xl ${isLight ? 'bg-slate-900/[0.04]' : 'bg-white/[0.06]'}`}>
                    <div className={`text-[13px] font-semibold truncate ${textMeaning}`}>
                      {q.meaningVi}
                    </div>
                    {q.exampleEn && (
                      <div className={`text-[10.5px] italic truncate ${textSecondary}`}>
                        {q.exampleEn}
                      </div>
                    )}
                    {q.exampleVi && (
                      <div className={`text-[10px] truncate ${textMuted}`}>
                        → {q.exampleVi}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {SELF_RECALL_RATINGS.map((r) => (
                      <button
                        key={r.rating}
                        type="button"
                        tabIndex={-1}
                        disabled={feedback !== null}
                        onMouseDown={preventFocusMouseDown}
                        onClick={() => handleSelfRecallRate(r.rating)}
                        className={`flex flex-col items-center py-1 px-1 rounded-lg text-[10px] font-medium cursor-pointer ${
                          isLight
                            ? 'bg-slate-900/[0.05] hover:bg-indigo-500/15 text-slate-800'
                            : 'bg-white/[0.07] hover:bg-indigo-500/25 text-slate-100'
                        }`}
                      >
                        <span>
                          {r.key}·{r.label}
                        </span>
                        <span className="text-[8.5px] opacity-70">{r.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : q.questionType === 'typing_recall' ? (
              <form onSubmit={handleSubmitTyping} className="flex flex-col gap-1.5">
                {q.maskedHint && (
                  <div className={`font-mono-num text-[11px] truncate ${textIpa}`}>
                    {q.maskedHint}
                  </div>
                )}
                {!typingFocusActive ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={feedback !== null}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void enterReviewTypingFocus()}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 border border-dashed text-[12px] cursor-pointer ${optionShapeClass} ${
                      isLight
                        ? 'border-sky-600/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-900'
                        : 'border-sky-400/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Keyboard className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Bấm đây hoặc Alt+T để gõ...</span>
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={inputRef}
                      type="text"
                      value={typedText}
                      disabled={feedback !== null}
                      onChange={(e) => setTypedText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          void exitReviewTypingFocus();
                        }
                      }}
                      placeholder="Gõ từ rồi Enter..."
                      className={`flex-1 px-2.5 py-1.5 rounded-lg text-[12.5px] outline-none ${
                        isLight
                          ? 'bg-white border border-sky-500 text-slate-900'
                          : 'bg-[#090d18] border border-sky-400/70 text-white'
                      }`}
                    />
                    <button
                      type="submit"
                      disabled={feedback !== null || !typedText.trim()}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11.5px] font-medium cursor-pointer"
                    >
                      Gửi
                    </button>
                  </div>
                )}
              </form>
            ) : (
              <div className="flex flex-col gap-1.5">
                {q.options.map((opt) => renderOptionButton(opt))}
              </div>
            )}
          </div>

          {/* Feedback / Hint Footer */}
          <div className={`min-h-[15px] flex items-center text-[10.5px] ${isCloud ? 'justify-center' : 'justify-between'}`}>
            {feedback === 'correct' ? (
              <span className={`inline-flex items-center gap-1 font-medium truncate ${textMeaning}`}>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{feedbackText}</span>
              </span>
            ) : feedback === 'wrong' ? (
              <span className="inline-flex items-center gap-1 font-medium text-rose-400 truncate">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{feedbackText}</span>
              </span>
            ) : (
              <span className={`text-[10px] truncate ${textMuted}`}>{footerHint}</span>
            )}
          </div>
        </div>
      </FrameChrome>
    );
  }

  // =========================================================================
  // PASSIVE VOCABULARY MODE (Silky Borderless Frosted Card — 1-Second Glanceable!)
  // =========================================================================
  return (
    <FrameChrome
      label="vocab-overlay"
      theme={theme}
      colorScheme={settings.colorScheme}
      displayLayout={settings.displayLayout}
      alwaysInteractive={settings.alwaysInteractive}
      opacity={settings.opacity}
      borderOpacity={settings.borderOpacity}
      interactive={interactiveMode}
      positionLocked={settings.vocabOverlay.positionLocked}
      mascotMood="idle"
      hudTag={`IELTS // ${currentWord.cefrRef || currentWord.pos.toUpperCase()}`}
      collocationBadge={currentWord.collocation || currentWord.topic || undefined}
      progressPct={progressPct}
    >
      <div
        key={`${currentWord.id}-${mode}-${theme}`}
        className={`animate-card-reveal flex flex-col justify-between h-full gap-1 min-h-0 ${
          isCloud ? 'text-center items-center' : ''
        }`}
      >
        {/* Row 1: Headword + subtle POS pill + minimal actions */}
        <div
          className={`flex items-start gap-2 w-full min-w-0 ${
            isCloud ? 'justify-center flex-wrap' : 'justify-between'
          }`}
        >
          <div
            className={`flex items-baseline gap-1.5 min-w-0 ${
              isCloud ? 'justify-center flex-wrap' : 'flex-wrap'
            }`}
          >
            <h1
              className={`font-semibold tracking-[-0.02em] leading-tight break-words ${textPrimary} ${
                isCloud && currentWord.lemma.length > 20
                  ? 'text-[13.5px]'
                  : isCloud && currentWord.lemma.length > 14
                    ? 'text-[15px]'
                    : isPhrase && currentWord.lemma.length > 22
                      ? 'text-[15px]'
                      : 'text-[17.5px]'
              }`}
              title={
                showDirectControls && isMultiWordPhrase(currentWord.lemma)
                  ? `${currentWord.lemma} — Bấm từng từ để xem nghĩa`
                  : currentWord.lemma
              }
            >
              <ClickablePhraseText
                text={currentWord.lemma}
                selectedToken={phraseLookup.selectedToken}
                onSelectToken={phraseLookup.selectToken}
                enabled={showDirectControls && currentWord.id > 0}
                isLight={isLight}
              />
            </h1>
            {mode !== 'micro' && (
              <span
                className={`text-[9.5px] font-medium px-1.5 py-[1px] rounded-md shrink-0 ${posBadgeClass}`}
              >
                {formatItemBadge(currentWord.itemType, currentWord.pos)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {interactiveMode && hotkeyWarnings.length > 0 && (
              <span title={hotkeyWarnings.join('\n')} className="p-0.5 text-amber-400">
                <AlertTriangle className="w-3 h-3" />
              </span>
            )}
            {mode === 'micro' ? (
              <span className={`w-2 h-2 rounded-full ${statusDotColor}`} title={currentWord.status} />
            ) : showDirectControls ? (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void handlePlayAudio('uk')}
                  title={
                    ukHasNativeVoice
                      ? 'Phát âm Anh-Anh (UK offline)'
                      : 'Phát âm UK (tạm dùng giọng US offline)'
                  }
                  className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md cursor-pointer ${
                    isLight
                      ? 'bg-slate-900/[0.06] hover:bg-slate-900/12 text-sky-700'
                      : 'bg-white/[0.07] hover:bg-white/15 text-sky-300'
                  }`}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>UK</span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void handlePlayAudio('us')}
                  title="Phát âm Anh-Mỹ (US offline)"
                  className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md cursor-pointer ${
                    isLight
                      ? 'bg-slate-900/[0.06] hover:bg-slate-900/12 text-indigo-700'
                      : 'bg-white/[0.07] hover:bg-white/15 text-indigo-300'
                  }`}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>US</span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={currentWord.id <= 0}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void vocabToggleFavorite(currentWord.id)}
                  title={currentWord.isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                  className="p-0.5 rounded-md hover:bg-white/10 cursor-pointer"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      currentWord.isFavorite ? 'fill-amber-400 text-amber-400' : textMuted
                    }`}
                  />
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Row 2: Clean Oxford IPA + quiet CEFR/Topic */}
        {mode !== 'micro' && (
          <div
            className={`flex items-center gap-2 text-[12.5px] leading-tight w-full min-w-0 ${
              isCloud ? 'justify-center' : 'justify-between'
            }`}
          >
            <span className={`font-ipa tracking-[0.01em] truncate ${textIpa}`}>{currentWord.ipaUk}</span>
            {!isCloud && currentWord.cefrRef && (
              <span className={`font-mono-num text-[9.5px] shrink-0 ${textMuted}`}>
                {currentWord.cefrRef} · {currentWord.topic}
              </span>
            )}
          </div>
        )}

        {/* Row 2b: Compact Inline Phrase-Word Inspector (when a word in a phrase is clicked) */}
        {phraseLookup.selectedToken && (
          <WordTokenInspector
            token={phraseLookup.selectedToken}
            loading={phraseLookup.loading}
            entry={phraseLookup.entry}
            adding={phraseLookup.adding}
            addedToDeck={phraseLookup.addedToDeck}
            onPlayAudio={(w) => void playWordAudio(w, settings.autoSpeakAccent)}
            onAddToDeck={() => void phraseLookup.addSelectedToDeck()}
            onClose={phraseLookup.clear}
            compact={true}
            isLight={isLight}
          />
        )}

        {/* Row 3: Concise Vietnamese Meaning */}
        <div
          className={`font-medium leading-snug line-clamp-2 w-full ${textMeaning} ${
            mode === 'micro' ? 'text-[13px]' : 'text-[13.5px]'
          }`}
          title={currentWord.meaningVi}
        >
          {currentWord.meaningVi}
        </div>

        {/* Row 4: Natural IELTS Example Sentence + Vietnamese translation */}
        {mode !== 'micro' && (
          <div className="flex flex-col gap-0.5 w-full">
            <div
              className={`text-[11.5px] italic leading-snug w-full ${textSecondary} ${
                isCloud || (interactiveMode && mode === 'compact') ? 'line-clamp-1 text-[11px]' : 'line-clamp-2'
              } ${isCloud ? 'px-2' : ''}`}
              title={audioNote ?? currentWord.exampleEn}
            >
              {audioNote ?? currentWord.exampleEn}
            </div>
            {!audioNote && currentWord.exampleVi && !(interactiveMode && mode === 'compact') && (
              <div
                className={`text-[10.5px] leading-snug line-clamp-1 w-full ${textMuted} ${
                  isCloud ? 'px-2' : ''
                }`}
                title={currentWord.exampleVi}
              >
                → {currentWord.exampleVi}
              </div>
            )}
          </div>
        )}

        {/* Row 5: Subtle Collocation Tag (hidden while Alt+1 edit controls occupy compact footer to prevent crowding) */}
        {currentWord.collocation &&
          !isHud &&
          !(interactiveMode && mode === 'compact') &&
          (mode === 'full' || isFox || isRibbon) &&
          mode !== 'micro' && (
            <div className={`flex items-center gap-1.5 pt-0.5 ${isCloud ? 'justify-center' : ''}`}>
              <span
                className={`inline-flex items-center gap-1 text-[10.5px] px-2 py-[1.5px] rounded-full truncate max-w-full ${
                  isLight
                    ? 'bg-slate-900/[0.05] text-slate-700'
                    : 'bg-white/[0.06] text-slate-300'
                }`}
              >
                <Sparkles className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                <span className="truncate">{currentWord.collocation}</span>
              </span>
            </div>
          )}

        {/* Footer: Interactive Controls (in Alt+1 OR Always-Interactive) + Quiet Progress Hairline */}
        <div className="pt-1 flex flex-col gap-1 w-full">
          {showDirectControls && mode !== 'micro' && (
            <div
              className={`flex items-center justify-between gap-1 pt-1 border-t text-[10.5px] ${
                isLight ? 'border-slate-900/10' : 'border-white/[0.08]'
              }`}
            >
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void vocabNavigate(-1)}
                  title="Từ trước"
                  className={`p-1 rounded-md cursor-pointer ${
                    isLight ? 'hover:bg-slate-900/10 text-slate-700' : 'hover:bg-white/10 text-slate-300'
                  }`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void vocabNavigate(1)}
                  title="Từ tiếp theo"
                  className={`p-1 rounded-md cursor-pointer ${
                    isLight ? 'hover:bg-slate-900/10 text-slate-700' : 'hover:bg-white/10 text-slate-300'
                  }`}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={currentWord.id <= 0}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => {
                    if (currentWord.id > 0) void vocabMarkStatus(currentWord.id, 'known');
                  }}
                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-40 ${
                    isMarkedKnown
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isLight
                        ? 'bg-slate-900/[0.06] hover:bg-slate-900/12 text-slate-700'
                        : 'bg-white/[0.07] hover:bg-white/15 text-slate-300'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  <span>Đã biết</span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={currentWord.id <= 0}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => {
                    if (currentWord.id > 0) void vocabMarkStatus(currentWord.id, 'learning');
                  }}
                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-40 ${
                    isLearningState
                      ? 'bg-amber-500/20 text-amber-300'
                      : isLight
                        ? 'bg-slate-900/[0.06] hover:bg-slate-900/12 text-slate-700'
                        : 'bg-white/[0.07] hover:bg-white/15 text-slate-300'
                  }`}
                >
                  <HelpCircle className="w-3 h-3" />
                  <span>Chưa rõ</span>
                </button>
              </div>
            </div>
          )}

          {isCloud ? (
            <div className="flex items-center justify-center">
              <span className={`font-mono-num text-[9.5px] ${textMuted}`}>
                {currentWord.cefrRef ? `${currentWord.cefrRef} · ` : ''}
                {dailyProgressCount}/{dailyProgressTarget} hôm nay
              </span>
            </div>
          ) : (
            <div className={`flex items-center gap-2 ${interactiveMode ? 'pr-5' : ''}`}>
              <div className="progress-track flex-1">
                <div className={progressFillClass} style={{ width: `${progressPct}%` }} />
              </div>
              <span className={`font-mono-num text-[9.5px] shrink-0 ${textMuted}`}>
                {dailyProgressCount}/{dailyProgressTarget}
              </span>
            </div>
          )}
        </div>
      </div>
    </FrameChrome>
  );
};
