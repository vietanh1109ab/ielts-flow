import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { ReviewOptionDto, UiSyncPayload } from '../../lib/types';
import {
  dismissReviewPreview,
  getBootstrapState,
  submitReviewPreviewAnswer,
  subscribeStateSync,
} from '../../lib/ipc';
import { FrameChrome } from './FrameChrome';

const preventFocusMouseDown = (e: React.MouseEvent) => {
  e.preventDefault();
};

export const ReviewOverlayApp: React.FC = () => {
  const [state, setState] = useState<UiSyncPayload | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null);
  const submitTimerRef = useRef<number | null>(null);
  const shownAtRef = useRef<number>(Date.now());

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    void (async () => {
      try {
        const initial = await getBootstrapState();
        if (active) setState(initial);
        unlisten = await subscribeStateSync((next) => {
          if (active) setState(next);
        });
      } catch (err) {
        console.error('Failed to bootstrap review overlay:', err);
      }
    })();

    return () => {
      active = false;
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
      }
      if (unlisten) unlisten();
    };
  }, []);

  const currentReviewWordId = state?.reviewPreview.wordId;
  useEffect(() => {
    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
      submitTimerRef.current = null;
    }
    shownAtRef.current = Date.now();
    setSelectedIndex(null);
    setFeedback(null);
  }, [currentReviewWordId]);

  if (!state) return null;

  const { settings, interactiveMode, reviewPreview } = state;
  const theme = settings.theme;
  const isCapsule = theme === 'dynamic_capsule';
  const isFox = theme === 'chibi_fox_bubble';
  const isHud = theme === 'chamfer_hud';
  const isCloud = theme === 'frosted_cloud';
  const isRibbon = theme === 'ribbon_bookmark';

  const handleDismiss = async () => {
    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
      submitTimerRef.current = null;
    }
    await dismissReviewPreview();
  };

  const handleSelectOption = (opt: ReviewOptionDto) => {
    if (feedback !== null) return;
    const responseMs = Math.max(200, Date.now() - shownAtRef.current);
    const targetWordId = reviewPreview.wordId;
    setSelectedIndex(opt.index);
    setFeedback(opt.isCorrect ? 'correct' : 'wrong');

    submitTimerRef.current = window.setTimeout(async () => {
      submitTimerRef.current = null;
      try {
        await submitReviewPreviewAnswer(targetWordId, opt.isCorrect, responseMs);
      } catch (err) {
        console.error('Failed to submit review answer:', err);
      } finally {
        setSelectedIndex(null);
        setFeedback(null);
      }
    }, 1050);
  };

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
          : 'bg-white/[0.06] border-white/[0.11] hover:bg-indigo-500/18 hover:border-indigo-400/50 text-[var(--text-primary)]';

    if (feedback !== null) {
      if (opt.isCorrect) {
        stateStyle = 'bg-emerald-500/25 border-emerald-400/70 text-emerald-100';
      } else if (isPicked) {
        stateStyle = 'bg-rose-500/25 border-rose-400/70 text-rose-100';
      } else {
        stateStyle =
          'bg-white/[0.03] border-white/[0.06] text-[var(--text-muted)] opacity-60';
      }
    }

    const staggerStyle = isHud
      ? { marginLeft: `${staggerIdx * 10}px` }
      : undefined;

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
        <span className="font-mono-num text-[10px] px-1.5 py-[1px] rounded bg-white/[0.09] text-[var(--text-secondary)] shrink-0">
          {opt.index + 1}
        </span>
        <span className="truncate">{opt.label}</span>
      </button>
    );
  };

  return (
    <FrameChrome
      label="review-overlay"
      theme={theme}
      colorScheme={settings.colorScheme}
      opacity={settings.opacity}
      interactive={interactiveMode}
      positionLocked={settings.reviewOverlay.positionLocked}
      mascotMood={mascotMood}
      hideTooltip="Đóng khung Review"
      onQuickHide={() => void handleDismiss()}
      hudTag="ACTIVE RECALL"
    >
      <div className="animate-card-reveal flex flex-col justify-between h-full gap-2">
        {/* Option E (Fox Thought Bubble) wraps ONLY the prompt inside the floating bubble, keeping options floating cleanly below! */}
        {isFox ? (
          <>
            <div className="relative">
              <div className="fox-thought-bubble px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-sky-200/80">
                    {reviewPreview.questionTypeLabel}
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={feedback !== null}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => void handleDismiss()}
                    className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/15 text-slate-300 hover:text-white transition-colors disabled:opacity-50"
                    title="Hoãn câu hỏi (không tính sai)"
                  >
                    Hoãn
                  </button>
                </div>
                <div className="text-[14px] font-semibold leading-snug text-white">
                  {reviewPreview.prompt}
                </div>
              </div>
              {/* Two tiny thought dots leading down-left to chibi fox */}
              <span className="absolute -left-2 -bottom-1.5 w-2.5 h-2.5 rounded-full bg-slate-800/90 border border-sky-300/45" />
              <span className="absolute -left-4 -bottom-3.5 w-1.5 h-1.5 rounded-full bg-slate-800/90 border border-sky-300/40" />
            </div>

            <div className="flex flex-col gap-1.5 pl-1">
              {reviewPreview.options.map((opt) => renderOptionButton(opt))}
            </div>
          </>
        ) : (
          <>
            {/* Standard / HUD / Cloud / Ribbon Header + Prompt */}
            <div
              className={`flex items-center gap-2 ${
                isCloud ? 'justify-center' : 'justify-between'
              }`}
            >
              {!isHud && (
                <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                  {reviewPreview.questionTypeLabel}
                </span>
              )}
              <button
                type="button"
                tabIndex={-1}
                disabled={feedback !== null}
                onMouseDown={preventFocusMouseDown}
                onClick={() => void handleDismiss()}
                className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.07] hover:bg-white/14 text-[var(--text-secondary)] hover:text-white transition-colors disabled:opacity-50"
                title="Hoãn câu hỏi (không tính sai)"
              >
                Hoãn
              </button>
            </div>

            <div
              className={`text-[14px] font-semibold leading-snug text-[var(--text-primary)] ${
                isCloud ? 'text-center' : ''
              }`}
            >
              {reviewPreview.prompt}
            </div>

            {/* Cloud uses 2+1 centered pebble layout; Capsule uses 3-col; HUD staggers slanted plates */}
            {isCloud ? (
              <div className="flex flex-col items-center gap-1.5">
                <div className="grid grid-cols-2 gap-1.5 w-full">
                  {reviewPreview.options.slice(0, 2).map((opt) => renderOptionButton(opt))}
                </div>
                {reviewPreview.options[2] && (
                  <div className="w-3/5">{renderOptionButton(reviewPreview.options[2])}</div>
                )}
              </div>
            ) : (
              <div
                className={
                  isCapsule ? 'grid grid-cols-3 gap-1.5' : 'flex flex-col gap-1.5'
                }
              >
                {reviewPreview.options.map((opt, idx) =>
                  renderOptionButton(opt, idx),
                )}
              </div>
            )}
          </>
        )}

        {/* Micro-feedback bar */}
        <div
          className={`min-h-[15px] flex items-center text-[10.5px] ${
            isCloud ? 'justify-center' : 'justify-between'
          }`}
        >
          {feedback === 'correct' ? (
            <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Chính xác · Tự động ẩn
            </span>
          ) : feedback === 'wrong' ? (
            <span className="inline-flex items-center gap-1 text-rose-300 font-medium">
              <XCircle className="w-3.5 h-3.5" />
              Sẽ ôn lại sau 5 phút
            </span>
          ) : (
            <span className="text-[var(--text-muted)]">
              Click đáp án · Không cướp focus
            </span>
          )}
        </div>
      </div>
    </FrameChrome>
  );
};
