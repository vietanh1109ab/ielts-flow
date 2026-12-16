import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Keyboard,
  Lightbulb,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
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
} from '../../lib/ipc';
import { FrameChrome } from './FrameChrome';

const preventFocusMouseDown = (e: React.MouseEvent) => {
  e.preventDefault();
};

const SELF_RECALL_RATINGS = [
  { rating: 1, key: '1', label: 'Quên', hint: '5p', tone: 'rose' },
  { rating: 2, key: '2', label: 'Mờ', hint: '30p', tone: 'amber' },
  { rating: 3, key: '3', label: 'Nhớ', hint: 'FSRS', tone: 'emerald' },
  { rating: 4, key: '4', label: 'Dễ', hint: 'Dài', tone: 'sky' },
] as const;

export const ReviewOverlayApp: React.FC = () => {
  const [state, setState] = useState<UiSyncPayload | null>(null);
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

  const currentQuestion: ReviewQuestionDto | undefined = state?.reviewPreview;
  const questionIdentity =
    currentQuestion && currentQuestion.wordId > 0
      ? `${currentQuestion.wordId}:${currentQuestion.questionType}:${currentQuestion.prompt}`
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

  // Focus input cleanly when Rust signals opt-in typing focus is active
  useEffect(() => {
    if (state?.typingFocusActive && inputRef.current) {
      inputRef.current.focus();
    }
  }, [state?.typingFocusActive]);

  const commitImmediately = useCallback(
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
        console.error('Failed to submit review answer:', err);
        submittingRef.current = false;
      }
    },
    [],
  );

  const handleSelectOption = useCallback(
    (opt: ReviewOptionDto) => {
      const q = stateRef.current?.reviewPreview;
      if (!q || q.wordId === 0 || submittingRef.current) return;
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      setSelectedIndex(opt.index);
      void commitImmediately({
        wordId: q.wordId,
        questionType: q.questionType,
        isCorrect: opt.isCorrect,
        usedHint: showHintRef.current,
        responseMs,
      });
    },
    [commitImmediately],
  );

  const handleSelfRecallRate = useCallback(
    (rating: number) => {
      const q = stateRef.current?.reviewPreview;
      if (!q || q.wordId === 0 || submittingRef.current || !flippedRef.current) return;
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      void commitImmediately({
        wordId: q.wordId,
        questionType: q.questionType,
        isCorrect: rating >= 2,
        usedHint: showHintRef.current,
        responseMs,
        explicitRating: rating,
      });
    },
    [commitImmediately],
  );

  const handleSubmitTyping = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const q = stateRef.current?.reviewPreview;
      const cleaned = typedText.trim();
      // Never penalize accidental empty Enter press!
      if (!q || q.wordId === 0 || submittingRef.current || !cleaned) return;
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      void commitImmediately({
        wordId: q.wordId,
        questionType: q.questionType,
        isCorrect: false, // Authoritatively graded server-side in Rust via grade_typing_answer
        usedHint: showHintRef.current,
        responseMs,
        typedAnswer: cleaned,
      });
    },
    [commitImmediately, typedText],
  );

  const handleSnooze = useCallback(async () => {
    if (submittingRef.current) return;
    await snoozeReview();
  }, []);

  useEffect(() => {
    let active = true;
    let unlistenState: (() => void) | null = null;
    let unlistenHotkeys: (() => void) | null = null;

    void (async () => {
      try {
        const initial = await getBootstrapState();
        if (!active) return;
        setState(initial);

        const uState = await subscribeStateSync((next) => {
          if (active) setState(next);
        });
        if (!active) {
          uState();
          return;
        }
        unlistenState = uState;

        const uHotkeys = await subscribeReviewHotkeyAction(
          (ev: ReviewHotkeyActionPayload) => {
            if (!active) return;
            const q = stateRef.current?.reviewPreview;
            if (!q || q.wordId === 0) return;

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
          },
        );
        if (!active) {
          uHotkeys();
          return;
        }
        unlistenHotkeys = uHotkeys;
      } catch (err) {
        console.error('Failed to bootstrap review overlay:', err);
      }
    })();

    return () => {
      active = false;
      if (unlistenState) unlistenState();
      if (unlistenHotkeys) unlistenHotkeys();
    };
  }, [handleSelectOption, handleSelfRecallRate]);

  if (!state || !currentQuestion || currentQuestion.wordId === 0) return null;

  const { settings, interactiveMode, typingFocusActive } = state;
  const q = currentQuestion;
  const theme = settings.theme;
  const isCapsule = theme === 'dynamic_capsule';
  const isFox = theme === 'chibi_fox_bubble';
  const isHud = theme === 'chamfer_hud';
  const isCloud = theme === 'frosted_cloud';
  const isRibbon = theme === 'ribbon_bookmark';
  const isLightTheme =
    settings.colorScheme === 'light' &&
    (theme === 'obsidian_glass' ||
      theme === 'chibi_owl' ||
      theme === 'dynamic_capsule' ||
      theme === 'cozy_chibi_cat');

  const mascotMood =
    feedback === 'correct'
      ? 'happy'
      : feedback === 'wrong'
        ? 'retry'
        : 'curious';

  const optionShapeClass = isHud
    ? 'chamfer-answer-plate'
    : isRibbon
      ? 'ribbon-answer-strip'
      : isFox || isCloud
        ? 'rounded-full'
        : 'rounded-lg';

  const renderOptionButton = (opt: ReviewOptionDto, staggerIdx = 0) => {
    const isPicked = selectedIndex === opt.index;
    let stateStyle = isFox
      ? 'bg-[#141a2b]/90 border-sky-300/35 hover:bg-sky-500/20 hover:border-sky-300/75 text-slate-100 shadow-lg'
      : isHud
        ? 'bg-[#131b2e]/90 border-cyan-400/30 hover:bg-cyan-500/20 hover:border-cyan-300/75 text-slate-100'
        : isRibbon
          ? 'bg-white/[0.06] border-amber-300/25 hover:bg-amber-400/20 hover:border-amber-300/70 text-slate-100'
          : isLightTheme
            ? 'bg-slate-900/[0.04] border-slate-900/15 hover:bg-indigo-500/15 hover:border-indigo-500/50 text-slate-900'
            : 'bg-white/[0.06] border-white/[0.11] hover:bg-indigo-500/18 hover:border-indigo-400/50 text-[var(--text-primary)]';

    if (feedback !== null) {
      if (opt.isCorrect) {
        stateStyle = isLightTheme
          ? 'bg-emerald-500/20 border-emerald-600/70 text-emerald-900'
          : 'bg-emerald-500/25 border-emerald-400/70 text-emerald-100';
      } else if (isPicked) {
        stateStyle = isLightTheme
          ? 'bg-rose-500/20 border-rose-600/70 text-rose-900'
          : 'bg-rose-500/25 border-rose-400/70 text-rose-100';
      } else {
        stateStyle = isLightTheme
          ? 'bg-slate-900/[0.02] border-slate-900/10 text-slate-400 opacity-65'
          : 'bg-white/[0.03] border-white/[0.06] text-[var(--text-muted)] opacity-60';
      }
    }

    const staggerStyle = isHud ? { marginLeft: `${staggerIdx * 10}px` } : undefined;

    return (
      <button
        key={opt.index}
        type="button"
        tabIndex={-1}
        style={staggerStyle}
        onMouseDown={preventFocusMouseDown}
        onClick={() => handleSelectOption(opt)}
        className={`flex items-center gap-2 px-3 py-1.5 border text-left text-[12px] font-medium transition-all cursor-pointer ${optionShapeClass} ${stateStyle}`}
      >
        <span
          className={`font-mono-num text-[10px] px-1.5 py-[1px] rounded shrink-0 ${
            isLightTheme
              ? 'bg-slate-900/10 text-slate-700'
              : 'bg-white/[0.09] text-[var(--text-secondary)]'
          }`}
        >
          {opt.index + 1}
        </span>
        <span className="truncate">{opt.label}</span>
      </button>
    );
  };

  const renderActionArea = () => {
    // Type 7: Self-Recall Flip Card
    if (q.questionType === 'self_recall') {
      if (!flipped) {
        return (
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] text-[var(--text-secondary)] italic text-center">
              Tự nhớ nghĩa trước khi lật đáp án
            </div>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={preventFocusMouseDown}
              onClick={() => setFlipped(true)}
              className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 border text-[12px] font-medium cursor-pointer transition-all ${optionShapeClass} ${
                isLightTheme
                  ? 'bg-indigo-500/15 border-indigo-500/50 hover:bg-indigo-500/25 text-indigo-900'
                  : 'bg-indigo-500/20 border-indigo-400/45 hover:bg-indigo-500/30 text-indigo-100'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Lật đáp án (Alt+H)</span>
            </button>
          </div>
        );
      }

      return (
        <div className="flex flex-col gap-1.5">
          <div
            className={`px-2.5 py-1.5 rounded-lg border ${
              isLightTheme
                ? 'bg-slate-900/[0.04] border-slate-900/12'
                : 'bg-white/[0.06] border-white/[0.1]'
            }`}
          >
            <div
              className={`text-[12.5px] font-semibold truncate ${
                isLightTheme ? 'text-emerald-700' : 'text-emerald-200'
              }`}
            >
              {q.meaningVi}
            </div>
            {!isCapsule && (
              <>
                <div className="text-[10.5px] italic text-[var(--text-secondary)] truncate">
                  {q.exampleEn}
                </div>
                {q.exampleVi && (
                  <div className="text-[10px] text-[var(--text-muted)] truncate">
                    → {q.exampleVi}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {SELF_RECALL_RATINGS.map((r) => {
              const toneClass = isLightTheme
                ? r.tone === 'rose'
                  ? 'border-rose-500/45 hover:bg-rose-500/15 text-rose-700'
                  : r.tone === 'amber'
                    ? 'border-amber-500/45 hover:bg-amber-500/15 text-amber-800'
                    : r.tone === 'sky'
                      ? 'border-sky-500/45 hover:bg-sky-500/15 text-sky-800'
                      : 'border-emerald-500/45 hover:bg-emerald-500/15 text-emerald-800'
                : r.tone === 'rose'
                  ? 'border-rose-400/35 hover:bg-rose-500/25 text-rose-200'
                  : r.tone === 'amber'
                    ? 'border-amber-400/35 hover:bg-amber-500/25 text-amber-200'
                    : r.tone === 'sky'
                      ? 'border-sky-400/35 hover:bg-sky-500/25 text-sky-200'
                      : 'border-emerald-400/35 hover:bg-emerald-500/25 text-emerald-200';
              return (
                <button
                  key={r.rating}
                  type="button"
                  tabIndex={-1}
                  disabled={feedback !== null}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => handleSelfRecallRate(r.rating)}
                  className={`flex flex-col items-center py-1 px-1 rounded-lg border text-[10.5px] font-medium cursor-pointer transition-colors ${
                    isLightTheme ? 'bg-slate-900/[0.03]' : 'bg-white/[0.05]'
                  } ${toneClass}`}
                >
                  <span>
                    {r.key}·{r.label}
                  </span>
                  <span className="text-[9px] opacity-70">{r.hint}</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    // Type 6: Opt-In Typing Recall (Zero Focus Theft unless user clicks input or presses Alt+T!)
    if (q.questionType === 'typing_recall') {
      return (
        <form onSubmit={handleSubmitTyping} className="flex flex-col gap-1.5">
          {q.maskedHint && (
            <div
              className={`font-mono-num text-[11px] tracking-wide px-1 truncate ${
                isLightTheme ? 'text-sky-700' : 'text-sky-200/90'
              }`}
            >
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
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 border border-dashed text-[12px] cursor-pointer transition-all ${optionShapeClass} ${
                isLightTheme
                  ? 'border-sky-600/50 bg-sky-500/10 hover:bg-sky-500/20 text-sky-900'
                  : 'border-sky-400/45 bg-sky-500/10 hover:bg-sky-500/20 text-sky-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Keyboard className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Bấm đây hoặc Alt+T để gõ...</span>
              </span>
              <span className="text-[10px] opacity-75 shrink-0">An toàn focus</span>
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
                placeholder="Gõ từ rồi nhấn Enter (Esc thoát)..."
                className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[12.5px] outline-none ${
                  isLightTheme
                    ? 'bg-white border-sky-600/70 text-slate-900 placeholder:text-slate-400'
                    : 'bg-[#0d1220] border-sky-400/70 text-white placeholder:text-slate-400'
                }`}
              />
              <button
                type="submit"
                disabled={feedback !== null || !typedText.trim()}
                className={`px-2.5 py-1.5 rounded-lg border text-[11.5px] font-medium disabled:opacity-45 cursor-pointer ${
                  isLightTheme
                    ? 'bg-sky-600 hover:bg-sky-700 border-sky-700 text-white'
                    : 'bg-sky-500/30 hover:bg-sky-500/45 border-sky-300/60 text-white'
                }`}
              >
                Gửi
              </button>
            </div>
          )}
        </form>
      );
    }

    // Types 1-5: 3-Option Smart Distractor MCQ
    return (
      <>
        {q.questionType === 'audio_recognition' && (
          <div className={`flex ${isCloud ? 'justify-center' : 'justify-start'}`}>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={preventFocusMouseDown}
              onClick={() => void playWordAudio(q.lemma, 'uk')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                isLightTheme
                  ? 'bg-indigo-500/15 border-indigo-500/45 hover:bg-indigo-500/25 text-indigo-900'
                  : 'bg-indigo-500/22 border-indigo-400/45 hover:bg-indigo-500/35 text-indigo-100'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Nghe lại phát âm (Alt+R)</span>
            </button>
          </div>
        )}
        {isCloud ? (
          <div className="flex flex-col items-center gap-1.5">
            <div className="grid grid-cols-2 gap-1.5 w-full">
              {q.options.slice(0, 2).map((opt) => renderOptionButton(opt))}
            </div>
            {q.options[2] && (
              <div className="w-3/5">{renderOptionButton(q.options[2])}</div>
            )}
          </div>
        ) : (
          <div
            className={
              isCapsule ? 'grid grid-cols-3 gap-1.5' : 'flex flex-col gap-1.5'
            }
          >
            {q.options.map((opt, idx) => renderOptionButton(opt, idx))}
          </div>
        )}
      </>
    );
  };

  const renderTopControls = () => (
    <div className="flex items-center gap-1 shrink-0">
      {q.questionType !== 'audio_recognition' && (
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={preventFocusMouseDown}
          onClick={() => void playWordAudio(q.lemma, 'uk')}
          className={`p-0.5 rounded transition-colors ${
            isLightTheme
              ? 'bg-slate-900/[0.06] hover:bg-slate-900/15 text-slate-600 hover:text-slate-900'
              : 'bg-white/[0.07] hover:bg-white/15 text-[var(--text-secondary)] hover:text-white'
          }`}
          title="Nghe phát âm (Alt+R)"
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
          className={`p-0.5 rounded transition-colors disabled:opacity-45 ${
            isLightTheme
              ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-700'
              : 'bg-white/[0.07] hover:bg-white/15 text-amber-200/80 hover:text-amber-100'
          }`}
          title="Xem gợi ý (Alt+H)"
        >
          <Lightbulb className="w-3 h-3" />
        </button>
      )}
      <button
        type="button"
        tabIndex={-1}
        disabled={feedback !== null}
        onMouseDown={preventFocusMouseDown}
        onClick={() => void handleSnooze()}
        className={`text-[10px] px-1.5 py-0.5 rounded-full transition-colors disabled:opacity-50 ${
          isLightTheme
            ? 'bg-slate-900/[0.07] hover:bg-slate-900/15 text-slate-700'
            : 'bg-white/[0.08] hover:bg-white/15 text-slate-300 hover:text-white'
        }`}
        title="Hoãn câu hỏi 15 phút (không tính sai)"
      >
        Alt+S
      </button>
    </div>
  );

  const footerShortcutHint =
    q.questionType === 'self_recall'
      ? flipped
        ? 'Alt+1..4 đánh giá · Alt+S hoãn'
        : 'Alt+H lật đáp án · Alt+S hoãn'
      : q.questionType === 'typing_recall'
        ? typingFocusActive
          ? 'Enter gửi · Esc trả focus lại app cũ'
          : 'Alt+T gõ · Alt+H gợi ý · Alt+S hoãn'
        : 'Alt+1..3 chọn · Alt+R nghe · Alt+S hoãn';

  return (
    <FrameChrome
      label="review-overlay"
      theme={theme}
      colorScheme={settings.colorScheme}
      opacity={settings.opacity}
      interactive={interactiveMode}
      positionLocked={settings.reviewOverlay.positionLocked}
      mascotMood={mascotMood}
      hideTooltip="Hoãn câu hỏi (không tính sai)"
      onQuickHide={() => void handleSnooze()}
      hudTag={q.questionTypeLabel}
    >
      <div className="animate-card-reveal flex flex-col justify-between h-full gap-1.5">
        {isFox ? (
          <>
            <div className="relative">
              <div className="fox-thought-bubble px-3.5 py-2">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-sky-200/80 truncate">
                    {q.questionTypeLabel}
                  </span>
                  {renderTopControls()}
                </div>
                <div className="text-[13.5px] font-semibold leading-snug text-white">
                  {q.prompt}
                </div>
                {q.promptSub && (
                  <div className="text-[10.5px] text-sky-200/75 truncate mt-0.5">
                    {showHint && q.hintText ? `💡 ${q.hintText}` : q.promptSub}
                  </div>
                )}
              </div>
              <span className="absolute -left-2 -bottom-1.5 w-2.5 h-2.5 rounded-full bg-slate-800/90 border border-sky-300/45" />
              <span className="absolute -left-4 -bottom-3.5 w-1.5 h-1.5 rounded-full bg-slate-800/90 border border-sky-300/40" />
            </div>

            <div className="flex flex-col gap-1.5 pl-1">{renderActionArea()}</div>
          </>
        ) : (
          <>
            <div
              className={`flex items-center gap-2 ${
                isCloud ? 'justify-center' : 'justify-between'
              }`}
            >
              {!isHud && (
                <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)] truncate">
                  {q.questionTypeLabel}
                </span>
              )}
              {renderTopControls()}
            </div>

            <div>
              <div
                className={`text-[13.5px] font-semibold leading-snug text-[var(--text-primary)] ${
                  isCloud ? 'text-center' : ''
                }`}
              >
                {q.prompt}
              </div>
              {(q.promptSub || (showHint && q.hintText)) && (
                <div
                  className={`text-[10.5px] text-[var(--text-secondary)] truncate mt-0.5 ${
                    isCloud ? 'text-center' : ''
                  }`}
                >
                  {showHint && q.hintText ? `💡 ${q.hintText}` : q.promptSub}
                </div>
              )}
            </div>

            {renderActionArea()}
          </>
        )}

        {/* Micro-feedback bar */}
        <div
          className={`min-h-[15px] flex items-center text-[10.5px] ${
            isCloud ? 'justify-center' : 'justify-between'
          }`}
        >
          {feedback === 'correct' ? (
            <span
              className={`inline-flex items-center gap-1 font-medium truncate ${
                isLightTheme ? 'text-emerald-700' : 'text-emerald-300'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{feedbackText}</span>
            </span>
          ) : feedback === 'wrong' ? (
            <span
              className={`inline-flex items-center gap-1 font-medium truncate ${
                isLightTheme ? 'text-rose-700' : 'text-rose-300'
              }`}
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{feedbackText}</span>
            </span>
          ) : (
            <span className="text-[var(--text-muted)] truncate">
              {footerShortcutHint}
            </span>
          )}
        </div>
      </div>
    </FrameChrome>
  );
};
