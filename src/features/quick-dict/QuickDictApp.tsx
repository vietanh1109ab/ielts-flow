import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AiExplanationResponse,
  QuickDictEntryDto,
  QuickDictLookupResponse,
} from '../../lib/types';
import {
  closeQuickDict,
  explainWordWithAi,
  playWordAudio,
  quickDictAddWord,
  quickDictLookup,
  startWindowDrag,
  subscribeQuickDictQuery,
} from '../../lib/ipc';

function readInitialQuery(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('q') ?? '';
}

export const QuickDictApp: React.FC = () => {
  const [query, setQuery] = useState<string>(readInitialQuery);
  const [data, setData] = useState<QuickDictLookupResponse | null>(null);
  const [selected, setSelected] = useState<QuickDictEntryDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [addedWords, setAddedWords] = useState<Record<string, boolean>>({});
  const [addError, setAddError] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiExplanationResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const lookupReqIdRef = useRef<number>(0);
  const aiReqIdRef = useRef<number>(0);

  const runLookup = useCallback(async (q: string) => {
    const reqId = ++lookupReqIdRef.current;
    aiReqIdRef.current += 1; // Invalidate any in-flight AI explanation from a prior word
    setAiLoading(false);
    setAiResult(null);
    setAiError(null);
    setAddError(null);
    try {
      const res = await quickDictLookup(q);
      if (reqId !== lookupReqIdRef.current) return;
      setData(res);
      if (res.exact) {
        setSelected(res.exact);
      } else if (res.suggestions.length > 0) {
        setSelected(res.suggestions[0]);
      } else {
        setSelected(null);
      }
    } catch (err) {
      if (reqId !== lookupReqIdRef.current) return;
      console.error('Quick Dict lookup failed:', err);
    }
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
    const timer = window.setTimeout(() => {
      void runLookup(query);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [query, runLookup]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    void subscribeQuickDictQuery((nextQ) => {
      if (!active) return;
      setQuery(nextQ);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void closeQuickDict();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
      if (unlisten) unlisten();
    };
  }, []);

  const handleAdd = async (entry: QuickDictEntryDto) => {
    if (adding) return;
    setAdding(true);
    setAddError(null);
    try {
      await quickDictAddWord(entry);
      setAddedWords((prev) => ({ ...prev, [entry.headword.toLowerCase()]: true }));
      setSelected((cur) =>
        cur && cur.headword.toLowerCase() === entry.headword.toLowerCase()
          ? { ...cur, inLearningDeck: true }
          : cur,
      );
    } catch (err) {
      setAddError(`Không thể thêm từ vào FSRS: ${String(err)}`);
    } finally {
      setAdding(false);
    }
  };

  const handleAiExplain = async () => {
    const targetWord = selected?.headword ?? query.trim();
    if (!targetWord || aiLoading) return;
    const reqId = ++aiReqIdRef.current;
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await explainWordWithAi(targetWord, selected?.meaningVi);
      if (reqId !== aiReqIdRef.current) return;
      setAiResult(resp);
    } catch (err) {
      if (reqId !== aiReqIdRef.current) return;
      setAiError(String(err));
    } finally {
      if (reqId === aiReqIdRef.current) {
        setAiLoading(false);
      }
    }
  };

  const isInDeck = Boolean(
    selected &&
      (selected.inLearningDeck || addedWords[selected.headword.toLowerCase()]),
  );

  return (
    <div className="h-screen w-screen p-1.5 box-border select-none">
      <div className="w-full h-full rounded-2xl bg-[#111522]/96 border border-indigo-400/30 shadow-2xl flex flex-col overflow-hidden backdrop-blur-xl">
        {/* Draggable Top Bar */}
        <div
          onMouseDown={(e) => {
            if (e.button === 0) void startWindowDrag();
          }}
          className="px-3.5 py-2 border-b border-white/[0.07] bg-white/[0.02] flex items-center justify-between cursor-grab active:cursor-grabbing"
        >
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-indigo-200">
            <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
            <span>Quick Dictionary (Offline)</span>
            {data && data.dictTotalEntries > 0 && (
              <span className="text-[10px] text-slate-500 font-mono">
                · {(data.dictTotalEntries + 3849).toLocaleString()} mục
              </span>
            )}
          </div>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => void closeQuickDict()}
            title="Đóng (Esc)"
            className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Search Box */}
        <div className="px-3.5 py-2.5 border-b border-white/[0.06]">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Gõ hoặc copy từ tiếng Anh để tra offline..."
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#090c15] border border-white/12 text-[13.5px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 p-0.5 rounded hover:bg-white/10 text-slate-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-3">
          {!query.trim() ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-400 text-[12px] gap-1.5 py-6">
              <Search className="w-6 h-6 text-slate-600" />
              <div>Copy một từ bất kỳ rồi nhấn phím tắt, hoặc gõ trực tiếp ở trên.</div>
              <div className="text-[11px] text-slate-500">
                100% tra cứu cục bộ offline — không bao giờ tự gửi clipboard ra ngoài.
              </div>
            </div>
          ) : selected ? (
            <>
              {/* Headword Card */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-[20px] font-bold text-white tracking-tight select-text">
                        {selected.headword}
                      </span>
                      <span className="text-[11.5px] text-indigo-300 font-medium">
                        {selected.pos}
                      </span>
                      {selected.cefrRef && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200">
                          {selected.cefrRef}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-[11.5px] font-mono">
                      {selected.ipaUk && (
                        <button
                          type="button"
                          onClick={() => void playWordAudio(selected.headword, 'uk')}
                          className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>UK {selected.ipaUk}</span>
                        </button>
                      )}
                      {selected.ipaUs && (
                        <button
                          type="button"
                          onClick={() => void playWordAudio(selected.headword, 'us')}
                          className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>US {selected.ipaUs}</span>
                        </button>
                      )}
                      {!selected.ipaUk && !selected.ipaUs && (
                        <button
                          type="button"
                          onClick={() => void playWordAudio(selected.headword, 'uk')}
                          className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Phát âm UK</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-[14.5px] font-semibold text-emerald-200 mt-1 select-text">
                  {selected.meaningVi}
                </div>
                {selected.meaningDetail &&
                  selected.meaningDetail !== selected.meaningVi && (
                    <div className="text-[12px] text-slate-300 leading-relaxed select-text">
                      {selected.meaningDetail}
                    </div>
                  )}

                {selected.exampleEn && (
                  <div className="mt-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.06] text-[12px] text-slate-200 italic select-text">
                    &ldquo;{selected.exampleEn}&rdquo;
                  </div>
                )}

                {selected.collocation && (
                  <div className="text-[11.5px] text-indigo-200">
                    Collocation:{' '}
                    <span className="font-medium text-white">{selected.collocation}</span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    disabled={adding || isInDeck}
                    onClick={() => void handleAdd(selected)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-medium border transition-colors cursor-pointer ${
                      isInDeck
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'bg-indigo-500 hover:bg-indigo-400 border-indigo-400/50 text-white'
                    }`}
                  >
                    {isInDeck ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Đã có trong lịch FSRS</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm vào lộ trình FSRS</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void handleAiExplain()}
                    title="Chỉ gọi AI khi bạn chủ động bấm nút này"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[12px] text-amber-200 cursor-pointer"
                  >
                    {aiLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Giải thích AI</span>
                  </button>
                </div>
              </div>

              {/* Optional AI Deep Explanation Box */}
              {addError && (
                <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-400/30 text-rose-200 text-[11.5px]">
                  {addError}
                </div>
              )}
              {aiError && (
                <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-400/30 text-amber-200 text-[11.5px]">
                  {aiError}
                </div>
              )}
              {aiResult && (
                <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-400/30 flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10.5px] text-indigo-200 font-medium">
                    <span>AI Deep Note ({aiResult.modelUsed})</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                      AI Draft
                    </span>
                  </div>
                  <div className="text-[12px] text-slate-200 whitespace-pre-wrap leading-relaxed select-text">
                    {aiResult.explanationMd}
                  </div>
                </div>
              )}

              {/* Suggestions List */}
              {data && data.suggestions.length > 0 && (
                <div className="pt-2 border-t border-white/[0.06] flex flex-col gap-1">
                  <div className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold">
                    Từ liên quan (Offline)
                  </div>
                  {data.suggestions.slice(0, 5).map((s) => (
                    <button
                      key={`${s.source}-${s.headword}`}
                      type="button"
                      onClick={() => {
                        setSelected(s);
                        setAiResult(null);
                        setAiError(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-[12px] cursor-pointer ${
                        selected.headword === s.headword
                          ? 'bg-indigo-500/20 text-white'
                          : 'hover:bg-white/[0.05] text-slate-300'
                      }`}
                    >
                      <span className="font-medium truncate">{s.headword}</span>
                      <span className="text-[11px] text-slate-400 truncate max-w-[210px]">
                        {s.meaningVi}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2.5 py-6 text-center">
              <div className="text-[13px] text-slate-300">
                Không tìm thấy &ldquo;<span className="font-semibold text-white">{query}</span>&rdquo; trong từ điển offline.
              </div>
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void handleAiExplain()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/40 text-indigo-100 text-[12px] cursor-pointer"
              >
                {aiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Hỏi AI giải thích từ này (chủ động)</span>
              </button>
              {aiError && <div className="text-[11.5px] text-amber-300">{aiError}</div>}
              {aiResult && (
                <div className="w-full text-left p-3 rounded-xl bg-indigo-500/10 border border-indigo-400/30 text-[12px] text-slate-200 whitespace-pre-wrap select-text">
                  {aiResult.explanationMd}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
