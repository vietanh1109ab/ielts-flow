import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Sparkles,
  Star,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  Accent,
  ReviewHotkeyActionPayload,
  ReviewOptionDto,
  ReviewQuestionDto,
  UiSyncPayload,
} from '../../lib/types';
import {
  enterReviewTypingFocus,
  exitReviewTypingFocus,
  getBootstrapState,
  playWordAudio,
  snoozeReview,
  submitReviewAnswer,
  subscribeReviewHotkeyAction,
  subscribeStateSync,
  vocabMarkStatus,
  vocabNavigate,
  vocabToggleFavorite,
} from '../../lib/ipc';
import { FrameChrome } from './FrameChrome';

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

export const VocabOverlayApp: React.FC = () => {
  const [state, setState] = useState<UiSyncPayload | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);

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
  const isLight = settings.colorScheme === 'light';
  const isCloud = theme === 'frosted_cloud';
  const isHud = theme === 'chamfer_hud';
  const isFox = theme === 'chibi_fox_bubble';
  const isRibbon = theme === 'ribbon_bookmark';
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
  const textIpa = isLight ? 'text-sky-700' : 'text-sky-300';
  const textMeaning = isLight ? 'text-emerald-700' : 'text-emerald-300';
  const textSecondary = isLight ? 'text-slate-700' : 'text-slate-300';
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

  // =========================================================================
  // IN-PLACE ACTIVE RECALL / TRẮC NGHIỆM MODE (clean frosted glass, zero clutter!)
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
          <span className="truncate">{opt.label}</span>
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
              title={currentWord.lemma}
            >
              {currentWord.lemma}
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
            ) : interactiveMode ? (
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

        {/* Row 3: Concise Vietnamese Meaning */}
        <div
          className={`font-medium leading-snug line-clamp-2 w-full ${textMeaning} ${
            mode === 'micro' ? 'text-[13px]' : 'text-[13.5px]'
          }`}
          title={currentWord.meaningVi}
        >
          {currentWord.meaningVi}
        </div>

        {/* Row 4: Natural IELTS Example Sentence (shown cleanly across ALL themes including Frosted Cloud!) */}
        {mode !== 'micro' && (
          <div
            className={`text-[11.5px] italic leading-snug w-full ${textSecondary} ${
              isCloud || (interactiveMode && mode === 'compact') ? 'line-clamp-1 text-[11px]' : 'line-clamp-2'
            } ${isCloud ? 'px-2' : ''}`}
            title={audioNote ?? currentWord.exampleEn}
          >
            {audioNote ?? currentWord.exampleEn}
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

        {/* Footer: Interactive Controls (only in Alt+1) + Quiet Progress Hairline */}
        <div className="pt-1 flex flex-col gap-1 w-full">
          {interactiveMode && mode !== 'micro' && (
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
