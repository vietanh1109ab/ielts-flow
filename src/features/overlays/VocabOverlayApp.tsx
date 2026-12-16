import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Sparkles,
  Star,
  Volume2,
} from 'lucide-react';
import type { Accent, UiSyncPayload } from '../../lib/types';
import {
  getBootstrapState,
  playWordAudio,
  subscribeStateSync,
  vocabMarkStatus,
  vocabNavigate,
  vocabToggleFavorite,
} from '../../lib/ipc';
import { FrameChrome } from './FrameChrome';

const preventFocusMouseDown = (e: React.MouseEvent) => {
  e.preventDefault();
};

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
        console.error('Failed to bootstrap vocab overlay:', err);
      }
    })();

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!audioNote) return;
    const t = window.setTimeout(() => setAudioNote(null), 2600);
    return () => window.clearTimeout(t);
  }, [audioNote]);

  if (!state) return null;

  const {
    settings,
    interactiveMode,
    currentWord,
    dailyProgressCount,
    dailyProgressTarget,
    learningSummary,
    hotkeyWarnings,
  } = state;
  const mode = settings.vocabMode;
  const theme = settings.theme;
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

  const posBadgeClass = isPhrase
    ? 'bg-teal-500/20 text-teal-200 border border-teal-400/35'
    : isHud
      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35 font-mono uppercase'
      : isRibbon || theme === 'cozy_chibi_cat'
        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
        : 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/25';

  const ukHasNativeVoice =
    learningSummary.audioStatus.piperUkInstalled ||
    learningSummary.audioStatus.winrtUkInstalled;

  const handlePlayAudio = async (accent: Accent) => {
    try {
      const res = await playWordAudio(currentWord.lemma, accent);
      if (!res.ok) {
        setAudioNote(res.message ?? 'Không thể phát âm thanh lúc này');
      } else if (res.usedFallbackAccent) {
        setAudioNote('Tạm dùng giọng US offline (chưa cài gói UK)');
      }
    } catch (err) {
      console.error('Native audio playback failed:', err);
      setAudioNote('Lỗi phát âm thanh offline');
    }
  };

  return (
    <FrameChrome
      label="vocab-overlay"
      theme={theme}
      colorScheme={settings.colorScheme}
      opacity={settings.opacity}
      interactive={interactiveMode}
      positionLocked={settings.vocabOverlay.positionLocked}
      hudTag={`IELTS // ${currentWord.cefrRef || currentWord.pos.toUpperCase()}`}
      collocationBadge={currentWord.collocation || currentWord.topic || undefined}
      progressPct={progressPct}
    >
      <div
        key={`${currentWord.id}-${mode}-${theme}`}
        className={`animate-card-reveal flex flex-col justify-between h-full gap-1 ${
          isCloud ? 'text-center' : ''
        }`}
      >
        {/* Row 1: Headword/Phrase + POS/Type Badge + Audio / Favorite */}
        <div
          className={`flex items-center gap-2 ${
            isCloud ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h1
              className={`font-semibold tracking-[-0.015em] leading-tight truncate text-[var(--text-primary)] ${
                isPhrase && currentWord.lemma.length > 22
                  ? 'text-[14.5px]'
                  : 'text-[16.5px]'
              }`}
              title={currentWord.lemma}
            >
              {currentWord.lemma}
            </h1>
            {mode !== 'micro' && (
              <span
                className={`text-[10px] font-medium px-1.5 py-[1px] rounded-md shrink-0 ${posBadgeClass}`}
              >
                {formatItemBadge(currentWord.itemType, currentWord.pos)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {interactiveMode && hotkeyWarnings.length > 0 && (
              <span
                title={hotkeyWarnings.join('\n')}
                className="p-0.5 text-amber-300"
              >
                <AlertTriangle className="w-3 h-3" />
              </span>
            )}
            {mode === 'micro' ? (
              <span
                className={`w-2 h-2 rounded-full ${statusDotColor}`}
                title={currentWord.status}
              />
            ) : (
              <>
                {interactiveMode && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={preventFocusMouseDown}
                      onClick={() => void handlePlayAudio('uk')}
                      title={
                        ukHasNativeVoice
                          ? 'Phát âm Anh-Anh (UK offline)'
                          : 'Phát âm UK (tạm dùng giọng US offline — có thể tải Piper UK)'
                      }
                      className="inline-flex items-center gap-0.5 text-[10px] px-1 py-0.5 rounded hover:bg-white/10 text-[var(--text-secondary)] hover:text-white transition-colors"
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
                      className="inline-flex items-center gap-0.5 text-[10px] px-1 py-0.5 rounded hover:bg-white/10 text-[var(--text-secondary)] hover:text-white transition-colors"
                    >
                      <span>US</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={!interactiveMode || currentWord.id === 0}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void vocabToggleFavorite(currentWord.id)}
                  title={currentWord.isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                  className={`p-0.5 rounded transition-colors ${
                    interactiveMode ? 'hover:bg-white/10 cursor-pointer' : ''
                  } ${isRibbon ? 'mr-4' : ''}`}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      currentWord.isFavorite
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-500'
                    }`}
                  />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: IPA + CEFR/Topic hint */}
        {mode !== 'micro' && (
          <div
            className={`flex items-center gap-2 text-[11.5px] leading-tight min-w-0 ${
              isCloud ? 'justify-center' : 'justify-between'
            }`}
          >
            <span
              className={`font-ipa truncate ${
                isFox ? 'text-sky-200/80' : 'text-[var(--text-secondary)]'
              }`}
            >
              {currentWord.ipaUk}
            </span>
            {!isCloud && currentWord.cefrRef && (
              <span className="font-mono-num text-[9.5px] text-[var(--text-muted)] shrink-0">
                {currentWord.cefrRef} · {currentWord.topic}
              </span>
            )}
          </div>
        )}

        {/* Row 3: Concise Vietnamese Meaning */}
        <div
          className={`font-medium leading-snug text-[var(--text-primary)] truncate ${
            mode === 'micro' ? 'text-[12.5px] opacity-90' : 'text-[13.5px]'
          }`}
          title={currentWord.meaningVi}
        >
          {currentWord.meaningVi}
        </div>

        {/* Row 4: Short Example (or active audio note on every theme including Cloud Compact) */}
        {mode !== 'micro' && (audioNote !== null || !(isCloud && mode === 'compact')) && (
          <div
            className="text-[11px] italic text-[var(--text-secondary)] truncate"
            title={audioNote ?? currentWord.exampleEn}
          >
            {audioNote ?? currentWord.exampleEn}
          </div>
        )}

        {/* Row 5: Collocation / Phrase Pill (always highlighted in Fox/Cloud/Ribbon + Full mode!) */}
        {currentWord.collocation &&
          !isHud &&
          (mode === 'full' || isFox || isCloud || isRibbon) &&
          mode !== 'micro' && (
            <div
              className={`flex items-center gap-1.5 pt-0.5 ${
                isCloud ? 'justify-center' : ''
              }`}
            >
              <span
                className={`inline-flex items-center gap-1 text-[10.5px] px-2.5 py-[2px] rounded-full truncate ${
                  isFox
                    ? 'bg-sky-400/12 border border-sky-300/25 text-sky-100'
                    : isRibbon
                      ? 'bg-amber-400/10 border border-amber-300/25 text-amber-100 italic'
                      : 'bg-white/[0.06] border border-white/[0.09] text-[var(--text-secondary)]'
                }`}
              >
                {isFox ? (
                  <Sparkles className="w-2.5 h-2.5 text-sky-300 shrink-0" />
                ) : (
                  <span className="text-indigo-300">▸</span>
                )}
                <span className="truncate">{currentWord.collocation}</span>
              </span>
            </div>
          )}

        {/* Footer: Interactive Controls + Progress Hairline */}
        <div className="pt-1 flex flex-col gap-1">
          {interactiveMode && mode !== 'micro' && (
            <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-white/[0.08] text-[10.5px]">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void vocabNavigate(-1)}
                  title="Từ trước"
                  className="p-1 rounded hover:bg-white/10 text-[var(--text-secondary)] hover:text-white transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void vocabNavigate(1)}
                  title="Từ tiếp theo"
                  className="p-1 rounded hover:bg-white/10 text-[var(--text-secondary)] hover:text-white transition-colors"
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
                  title="Đưa vào kiểm tra xác nhận nhanh"
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border transition-colors disabled:opacity-40 ${
                    isMarkedKnown
                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                      : 'border-white/10 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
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
                  title="Ưu tiên ôn tập sớm"
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border transition-colors disabled:opacity-40 ${
                    isLearningState
                      ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                      : 'border-white/10 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <HelpCircle className="w-3 h-3" />
                  <span>Chưa rõ</span>
                </button>
              </div>
            </div>
          )}

          {/* Progress bar (Cloud uses the SVG glowing wave built into FrameChrome!) */}
          {!isCloud && (
            <div
              className="flex items-center gap-2"
              title={`Kho: ${learningSummary.totalDeckSize} mục · Đến hạn ôn: ${learningSummary.dueReviewsCount} · Đã thuộc: ${learningSummary.masteredTotal}`}
            >
              <div className="progress-track flex-1">
                <div
                  className={progressFillClass}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="font-mono-num text-[10px] text-[var(--text-muted)] shrink-0">
                {dailyProgressCount}/{dailyProgressTarget}
              </span>
            </div>
          )}
        </div>
      </div>
    </FrameChrome>
  );
};
