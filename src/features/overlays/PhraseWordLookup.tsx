import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Plus, Volume2, X } from 'lucide-react';
import type { QuickDictEntryDto } from '../../lib/types';
import { quickDictAddWord, quickDictLookup } from '../../lib/ipc';

const preventFocusMouseDown = (e: React.MouseEvent) => {
  e.stopPropagation();
  e.preventDefault();
};

export interface PhraseSegment {
  text: string;
  isWord: boolean;
  lookupKey: string;
}

const TOKEN_SPLIT_RE = /([A-Za-z]+(?:['’][A-Za-z]+)?)/g;

/**
 * Splits a phrase into display segments while identifying clickable English word tokens.
 * Examples:
 * - "raise public awareness" -> ["raise", " ", "public", " ", "awareness"]
 * - "state-of-the-art" -> ["state", "-", "of", "-", "the", "-", "art"]
 * - "one's best" -> ["one's", " ", "best"]
 */
export function tokenizePhrase(text: string): PhraseSegment[] {
  if (!text) return [];
  const segments: PhraseSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_SPLIT_RE.lastIndex = 0;

  while ((match = TOKEN_SPLIT_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, match.index),
        isWord: false,
        lookupKey: '',
      });
    }
    const raw = match[0];
    segments.push({
      text: raw,
      isWord: true,
      lookupKey: raw.replace(/’/g, "'").toLowerCase(),
    });
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    segments.push({
      text: text.slice(lastIndex),
      isWord: false,
      lookupKey: '',
    });
  }

  return segments;
}

/** Returns true when a phrase contains 2 or more clickable alphabetic words. */
export function isMultiWordPhrase(text: string): boolean {
  let count = 0;
  for (const seg of tokenizePhrase(text)) {
    if (seg.isWord) {
      count += 1;
      if (count >= 2) return true;
    }
  }
  return false;
}

export interface PhraseWordLookupState {
  selectedToken: string | null;
  loading: boolean;
  entry: QuickDictEntryDto | null;
  adding: boolean;
  addedToDeck: boolean;
  selectToken: (token: string) => void;
  addSelectedToDeck: () => Promise<void>;
  clear: () => void;
}

/**
 * Stateful offline word-token lookup hook with automatic stale-request cancellation
 * and automatic reset whenever the displayed card changes.
 */
export function usePhraseWordLookup(resetKey: string | number): PhraseWordLookupState {
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [entry, setEntry] = useState<QuickDictEntryDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});
  const reqIdRef = useRef(0);

  useEffect(() => {
    reqIdRef.current += 1;
    setSelectedToken(null);
    setLoading(false);
    setEntry(null);
    setAdding(false);
  }, [resetKey]);

  const clear = useCallback(() => {
    reqIdRef.current += 1;
    setSelectedToken(null);
    setLoading(false);
    setEntry(null);
  }, []);

  const selectToken = useCallback(
    (rawToken: string) => {
      const cleaned = rawToken.trim();
      if (!cleaned) return;
      const norm = cleaned.replace(/’/g, "'").toLowerCase();

      // Toggle off when clicking the already-open word
      if (selectedToken && selectedToken.toLowerCase() === norm) {
        clear();
        return;
      }

      const reqId = ++reqIdRef.current;
      setSelectedToken(cleaned);
      setLoading(true);
      setEntry(null);

      void (async () => {
        try {
          const res = await quickDictLookup(cleaned);
          if (reqId !== reqIdRef.current) return;
          const best = res.exact ?? res.suggestions[0] ?? null;
          setEntry(best);
        } catch (err) {
          console.error('Phrase word token lookup failed:', err);
          if (reqId === reqIdRef.current) {
            setEntry(null);
          }
        } finally {
          if (reqId === reqIdRef.current) {
            setLoading(false);
          }
        }
      })();
    },
    [selectedToken, clear],
  );

  const addSelectedToDeck = useCallback(async () => {
    if (!entry || adding) return;
    setAdding(true);
    try {
      await quickDictAddWord(entry);
      const key = entry.headword.toLowerCase();
      setAddedKeys((prev) => ({ ...prev, [key]: true }));
      setEntry((cur) =>
        cur && cur.headword.toLowerCase() === key
          ? { ...cur, inLearningDeck: true }
          : cur,
      );
    } catch (err) {
      console.error('Failed to add clicked word to deck:', err);
    } finally {
      setAdding(false);
    }
  }, [entry, adding]);

  const addedToDeck = Boolean(
    entry && (entry.inLearningDeck || addedKeys[entry.headword.toLowerCase()]),
  );

  return {
    selectedToken,
    loading,
    entry,
    adding,
    addedToDeck,
    selectToken,
    addSelectedToDeck,
    clear,
  };
}

interface ClickablePhraseTextProps {
  text: string;
  selectedToken: string | null;
  onSelectToken: (token: string) => void;
  /** Disable interactive buttons (e.g., when Widget is in click-through mode). */
  enabled?: boolean;
  /** Make tokens clickable even for single-word strings (useful for Collocation pills). */
  allowSingleWord?: boolean;
  isLight?: boolean;
  tokenClassName?: string;
}

/**
 * Renders each word in a phrase as a zero-focus-theft clickable button with subtle visual affordance.
 */
export const ClickablePhraseText: React.FC<ClickablePhraseTextProps> = ({
  text,
  selectedToken,
  onSelectToken,
  enabled = true,
  allowSingleWord = false,
  isLight = false,
  tokenClassName = '',
}) => {
  if (!enabled || (!allowSingleWord && !isMultiWordPhrase(text))) {
    return <>{text}</>;
  }

  const segments = tokenizePhrase(text);
  const selectedNorm = selectedToken?.replace(/’/g, "'").toLowerCase() ?? null;

  return (
    <>
      {segments.map((seg, idx) => {
        if (!seg.isWord) {
          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        }
        const isActive = selectedNorm === seg.lookupKey;
        const baseStyle = isActive
          ? isLight
            ? 'bg-sky-500/22 text-sky-900 ring-1 ring-sky-500/60 no-underline'
            : 'bg-sky-400/24 text-sky-100 ring-1 ring-sky-400/65 no-underline'
          : isLight
            ? 'underline decoration-dotted decoration-slate-500/45 underline-offset-[4px] hover:decoration-sky-600 hover:text-sky-800 hover:bg-sky-500/12'
            : 'underline decoration-dotted decoration-white/30 underline-offset-[5px] hover:decoration-sky-300/90 hover:text-sky-200 hover:bg-sky-400/14';

        return (
          <button
            key={`${seg.lookupKey}-${idx}`}
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusMouseDown}
            onClick={(e) => {
              e.stopPropagation();
              onSelectToken(seg.text);
            }}
            title={`Bấm để xem nghĩa từ “${seg.text}”`}
            className={`inline font-inherit leading-inherit rounded-md px-0.5 -mx-0.5 transition-all cursor-pointer align-baseline ${baseStyle} ${tokenClassName}`}
          >
            {seg.text}
          </button>
        );
      })}
    </>
  );
};

interface WordTokenInspectorProps {
  token: string | null;
  loading: boolean;
  entry: QuickDictEntryDto | null;
  adding: boolean;
  addedToDeck: boolean;
  onPlayAudio: (word: string) => void;
  onAddToDeck: () => void;
  onClose: () => void;
  compact?: boolean;
  isLight?: boolean;
}

/**
 * Compact inline glass popover displaying the clicked single word's IPA, POS, Vietnamese meaning,
 * instant offline audio playback, and 1-click Add-to-FSRS deck button.
 */
export const WordTokenInspector: React.FC<WordTokenInspectorProps> = ({
  token,
  loading,
  entry,
  adding,
  addedToDeck,
  onPlayAudio,
  onAddToDeck,
  onClose,
  compact = false,
  isLight = false,
}) => {
  if (!token) return null;

  const containerCls = isLight
    ? 'bg-sky-50/95 border-sky-400/45 text-slate-900 shadow-sm'
    : 'bg-[#0e172a]/92 border-sky-400/35 text-slate-100 shadow-lg shadow-sky-950/40';

  const tokenNorm = token.replace(/’/g, "'").toLowerCase();
  const lemmaDiffers =
    entry && entry.headword.toLowerCase() !== tokenNorm;

  return (
    <div
      className={`animate-card-reveal rounded-2xl border backdrop-blur-md flex flex-col ${
        compact ? 'px-2.5 py-1.5 gap-1' : 'px-3.5 py-2.5 gap-1.5'
      } ${containerCls}`}
      onMouseDown={preventFocusMouseDown}
    >
      {/* Top row: Headword + POS + IPA + Actions */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
          <span
            className={`font-bold ${compact ? 'text-[12.5px]' : 'text-[14.5px]'} ${
              isLight ? 'text-sky-950' : 'text-sky-200'
            }`}
          >
            {entry ? entry.headword : token}
          </span>
          {lemmaDiffers && (
            <span className={`text-[10.5px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              (từ “{token}”)
            </span>
          )}
          {entry?.pos && (
            <span
              className={`text-[10px] font-semibold px-1.5 py-[1px] rounded-full ${
                isLight
                  ? 'bg-sky-500/15 text-sky-800'
                  : 'bg-sky-400/16 text-sky-200 border border-sky-300/25'
              }`}
            >
              {entry.pos}
            </span>
          )}
          {entry?.cefrRef && (
            <span
              className={`font-mono-num text-[10px] px-1.5 py-[1px] rounded-full ${
                isLight
                  ? 'bg-slate-900/8 text-slate-700'
                  : 'bg-white/[0.08] text-slate-200'
              }`}
            >
              {entry.cefrRef}
            </span>
          )}
          {entry?.ipaUk && (
            <span
              className={`font-ipa ${compact ? 'text-[11px]' : 'text-[12.5px]'} ${
                isLight ? 'text-sky-700' : 'text-sky-300/90'
              }`}
            >
              {entry.ipaUk}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {entry && (
            <>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={preventFocusMouseDown}
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayAudio(entry.headword);
                }}
                title={`Nghe phát âm “${entry.headword}”`}
                className={`p-1 rounded-lg transition-colors cursor-pointer ${
                  isLight
                    ? 'bg-sky-500/12 hover:bg-sky-500/22 text-sky-700'
                    : 'bg-white/[0.08] hover:bg-sky-500/25 text-sky-200'
                }`}
              >
                <Volume2 className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
              </button>

              {!compact && (
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={adding || addedToDeck}
                  onMouseDown={preventFocusMouseDown}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddToDeck();
                  }}
                  title={
                    addedToDeck
                      ? 'Từ này đã có trong kho học của bạn'
                      : 'Thêm từ đơn này vào lịch ôn tập FSRS'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold transition-colors border ${
                    addedToDeck
                      ? isLight
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-800 cursor-default'
                        : 'bg-emerald-500/18 border-emerald-400/35 text-emerald-200 cursor-default'
                      : isLight
                        ? 'bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-500/35 text-indigo-800 cursor-pointer'
                        : 'bg-indigo-500/20 hover:bg-indigo-500/35 border-indigo-400/40 text-indigo-100 cursor-pointer'
                  }`}
                >
                  {adding ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : addedToDeck ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Plus className="w-3 h-3" />
                  )}
                  <span>{addedToDeck ? 'Trong kho' : 'Học từ này'}</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusMouseDown}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="Đóng tra từ nhanh"
            className={`p-1 rounded-lg transition-colors cursor-pointer ${
              isLight
                ? 'hover:bg-slate-900/10 text-slate-500 hover:text-slate-900'
                : 'hover:bg-white/12 text-slate-400 hover:text-white'
            }`}
          >
            <X className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          </button>
        </div>
      </div>

      {/* Bottom row: Vietnamese meaning */}
      {loading ? (
        <div
          className={`flex items-center gap-1.5 ${
            compact ? 'text-[11px]' : 'text-[12.5px]'
          } ${isLight ? 'text-slate-500' : 'text-slate-400'}`}
        >
          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
          <span>Đang tra nghĩa “{token}”...</span>
        </div>
      ) : entry ? (
        <div
          className={`font-medium leading-snug ${
            compact ? 'text-[11.5px] line-clamp-2' : 'text-[13.5px]'
          } ${isLight ? 'text-emerald-800' : 'text-emerald-200'}`}
        >
          {entry.meaningVi}
        </div>
      ) : (
        <div
          className={`${compact ? 'text-[11px]' : 'text-[12px]'} ${
            isLight ? 'text-slate-500' : 'text-slate-400'
          }`}
        >
          Chưa tìm thấy từ “{token}” trong từ điển offline.
        </div>
      )}
    </div>
  );
};
