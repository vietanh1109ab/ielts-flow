import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  PlacementAnswerRecord,
  PlacementQuestionDto,
  PlacementSummaryDto,
} from '../../lib/types';
import {
  placementEvaluate,
  placementFinish,
  placementNextQuestion,
  placementSkip,
} from '../../lib/ipc';

interface PlacementModalProps {
  onClose: () => void;
}

export const PlacementModal: React.FC<PlacementModalProps> = ({ onClose }) => {
  const [phase, setPhase] = useState<'intro' | 'testing' | 'summary'>('intro');
  const [history, setHistory] = useState<PlacementAnswerRecord[]>([]);
  const [current, setCurrent] = useState<PlacementQuestionDto | null>(null);
  const [summary, setSummary] = useState<PlacementSummaryDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNext = useCallback(async (nextHistory: PlacementAnswerRecord[]) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const q = await placementNextQuestion(nextHistory);
      if (!q) {
        const sum = await placementEvaluate(nextHistory);
        setSummary(sum);
        setPhase('summary');
      } else {
        setCurrent(q);
      }
    } catch (err) {
      setErrorMsg(`Không thể tải câu hỏi Placement Test: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, []);

  const handleStart = () => {
    setHistory([]);
    setSummary(null);
    setCurrent(null);
    setErrorMsg(null);
    setPhase('testing');
    void loadNext([]);
  };

  const handleAnswer = async (isCorrect: boolean) => {
    if (!current || busy) return;
    const nextHist: PlacementAnswerRecord[] = [
      ...history,
      {
        wordId: current.question.wordId,
        stageIdx: current.stageIdx,
        isCorrect,
      },
    ];
    setHistory(nextHist);
    await loadNext(nextHist);
  };

  const handleSkip = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await placementSkip();
      onClose();
    } catch (err) {
      setErrorMsg(`Không thể bỏ qua Placement Test: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async (applyRec: boolean) => {
    if (!summary || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await placementFinish(summary, applyRec);
      onClose();
    } catch (err) {
      setErrorMsg(`Không thể lưu kết quả Placement Test: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl bg-[#111524] border border-white/15 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2 text-white font-semibold text-[15px]">
            <Compass className="w-4.5 h-4.5 text-indigo-400" />
            <span>Placement Test — Cá nhân hóa lộ trình từ vựng</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px] flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => void loadNext(history)}
                className="px-2.5 py-1 rounded-lg bg-white/10 text-white text-[11px] cursor-pointer shrink-0"
              >
                Thử lại
              </button>
            </div>
          )}

          {phase === 'testing' && !current && !errorMsg && (
            <div className="py-10 text-center text-[13px] text-slate-400">
              Đang chuẩn bị câu hỏi thích ứng...
            </div>
          )}

          {phase === 'intro' && (
            <>
              <div className="text-[13.5px] text-slate-200 leading-relaxed">
                Bài kiểm tra nhanh gồm <strong className="text-white">16 câu hỏi thích ứng</strong> (~2 phút) giúp IELTS Flow ước lượng nhóm từ bạn đã quen thuộc để tránh lãng phí thời gian vào từ quá dễ hoặc quá khó.
              </div>
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-[12px] text-amber-100 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  Đây <strong>không phải</strong> bài kiểm tra IELTS chính thức và không dùng để khẳng định band điểm IELTS chính thức — chỉ dùng để thiết lập giai đoạn học khởi đầu phù hợp.
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSkip()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 text-[12.5px] cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Bỏ qua, tự chọn sau</span>
                </button>
                <button
                  type="button"
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12.5px] font-medium cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Bắt đầu kiểm tra (16 câu)</span>
                </button>
              </div>
            </>
          )}

          {phase === 'testing' && current && (
            <>
              {/* Progress */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-indigo-300 font-medium">{current.stageLabel}</span>
                  <span className="font-mono-num text-slate-400">
                    Câu {current.stepIndex + 1} / {current.totalQuestions}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-all duration-300"
                    style={{
                      width: `${Math.round(((current.stepIndex + 1) / current.totalQuestions) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="py-1">
                <div className="text-[19px] font-semibold text-white leading-snug">
                  {current.question.prompt}
                </div>
                {current.question.promptSub && (
                  <div className="text-[13px] text-slate-400 mt-1">
                    {current.question.promptSub}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {current.question.options.map((opt, idx) => (
                  <button
                    key={opt.index}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAnswer(opt.isCorrect)}
                    className="w-full px-4 py-3 rounded-xl bg-white/[0.04] hover:bg-indigo-500/20 border border-white/[0.09] hover:border-indigo-400/50 text-left text-[13.5px] text-slate-100 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <span className="w-6 h-6 rounded-lg bg-black/35 border border-white/10 flex items-center justify-center text-[11px] font-mono text-indigo-300 shrink-0">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{opt.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAnswer(false)}
                  className="mt-1 self-end text-[12px] text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Tôi chưa biết từ này →
                </button>
              </div>
            </>
          )}

          {phase === 'summary' && summary && (
            <>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-[12px] text-slate-400">
                    Đúng {summary.correctAnswers} / {summary.totalQuestions} câu thích ứng
                  </div>
                  <div className="text-[17px] font-semibold text-white">
                    Mức khởi đầu đề xuất: {summary.estimatedStageLabel}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                {summary.stageAccuracy.map((st) => (
                  <div
                    key={st.stage}
                    className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07]"
                  >
                    <div className="text-[10.5px] uppercase text-slate-400">{st.stage}</div>
                    <div className="text-[14px] font-mono-num font-semibold text-white mt-0.5">
                      {st.correct}/{st.asked}
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-500/12 border border-indigo-400/30 text-[12.5px] text-indigo-100">
                <div>
                  <strong>Lộ trình đề xuất:</strong> Bật giai đoạn{' '}
                  <span className="font-mono text-white">
                    {summary.recommendedStages.join(' + ')}
                  </span>{' '}
                  với mục tiêu <strong className="text-white">{summary.recommendedDailyCap} từ mới/ngày</strong>.
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[11.5px] text-slate-400 leading-relaxed">
                {summary.disclaimer}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleApply(false)}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 text-[12.5px] cursor-pointer"
                >
                  Giữ lộ trình hiện tại
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleApply(true)}
                  className="px-5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12.5px] font-medium cursor-pointer"
                >
                  Áp dụng lộ trình đề xuất
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
