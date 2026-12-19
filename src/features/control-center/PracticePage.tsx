import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  QuestionType,
  ReviewOptionDto,
  ReviewQuestionDto,
  ReviewSubmissionResult,
} from '../../lib/types';
import {
  getPracticeQuestion,
  playWordAudio,
  submitPracticeAnswer,
} from '../../lib/ipc';
import {
  ClickablePhraseText,
  usePhraseWordLookup,
  WordTokenInspector,
} from '../overlays/PhraseWordLookup';

const TOPICS = [
  'Education',
  'Technology',
  'Environment',
  'Health',
  'Work',
  'Society',
  'Economy',
  'Transportation',
  'Culture',
  'Science',
  'Daily Life',
  'Media',
];

const QUESTION_TYPES: Array<{ id: string; label: string }> = [
  { id: 'adaptive', label: 'Tự động thích ứng (FSRS)' },
  { id: 'en_to_vi', label: '1. Anh → Nghĩa Việt' },
  { id: 'vi_to_en', label: '2. Việt → Từ Tiếng Anh' },
  { id: 'sentence_cloze', label: '3. Điền từ vào câu' },
  { id: 'collocation_match', label: '4. Chọn Collocation' },
  { id: 'audio_recognition', label: '5. Nghe & Nhận diện từ' },
  { id: 'typing_recall', label: '6. Gõ lại từ từ nghĩa' },
  { id: 'self_recall', label: '7. Tự nhớ & Lật thẻ' },
];

export const PracticePage: React.FC = () => {
  const [scope, setScope] = useState<'due' | 'struggling' | 'all'>('due');
  const [stage, setStage] = useState<string>('all');
  const [topic, setTopic] = useState<string>('all');
  const [forcedType, setForcedType] = useState<string>('adaptive');
  const [step, setStep] = useState<number>(0);

  const [question, setQuestion] = useState<ReviewQuestionDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [usedHint, setUsedHint] = useState<boolean>(false);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [typedInput, setTypedInput] = useState<string>('');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [result, setResult] = useState<ReviewSubmissionResult | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [sessionAnswered, setSessionAnswered] = useState<number>(0);
  const [sessionCorrect, setSessionCorrect] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);

  const shownAtRef = useRef<number>(Date.now());
  const typingRef = useRef<HTMLInputElement | null>(null);
  const phraseLookup = usePhraseWordLookup(
    `${question?.wordId ?? 0}:${step}`,
  );

  const loadQuestion = useCallback(
    async (nextStep: number) => {
      setLoading(true);
      setErrorMsg(null);
      setUsedHint(false);
      setFlipped(false);
      setTypedInput('');
      setSelectedIdx(null);
      setResult(null);

      try {
        const q = await getPracticeQuestion({
          scope,
          stage: stage === 'all' ? undefined : stage,
          topic: topic === 'all' ? undefined : topic,
          forcedType,
          step: nextStep,
        });
        setQuestion(q);
        shownAtRef.current = Date.now();
        if (q?.autoPlayAudio) {
          void playWordAudio(q.lemma, 'uk');
        }
      } catch (err) {
        setErrorMsg(`Không thể tải câu hỏi: ${String(err)}`);
        setQuestion(null);
      } finally {
        setLoading(false);
      }
    },
    [scope, stage, topic, forcedType],
  );

  useEffect(() => {
    setStep(0);
    void loadQuestion(0);
  }, [loadQuestion]);

  useEffect(() => {
    if (question?.questionType === 'typing_recall' && !result) {
      window.setTimeout(() => typingRef.current?.focus(), 40);
    }
  }, [question, result]);

  const handleSubmit = useCallback(
    async (params: {
      isCorrect: boolean;
      explicitRating?: number;
      typedAnswer?: string;
      pickedIndex?: number;
    }) => {
      if (!question || submitting || result) return;
      setSubmitting(true);
      if (params.pickedIndex !== undefined) {
        setSelectedIdx(params.pickedIndex);
      }
      const responseMs = Math.max(200, Date.now() - shownAtRef.current);
      try {
        const res = await submitPracticeAnswer({
          wordId: question.wordId,
          questionType: question.questionType as QuestionType,
          isCorrect: params.isCorrect,
          usedHint,
          responseMs,
          explicitRating: params.explicitRating,
          typedAnswer: params.typedAnswer,
        });
        setResult(res);
        setSessionAnswered((n) => n + 1);
        if (res.isCorrect) {
          setSessionCorrect((n) => n + 1);
          setStreak((s) => s + 1);
        } else {
          setStreak(0);
        }
      } catch (err) {
        setErrorMsg(`Lỗi ghi nhận câu trả lời: ${String(err)}`);
      } finally {
        setSubmitting(false);
      }
    },
    [question, submitting, result, usedHint],
  );

  const handleNext = useCallback(() => {
    const next = step + 1;
    setStep(next);
    void loadQuestion(next);
  }, [step, loadQuestion]);

  // Keyboard shortcuts inside Practice Mode (1..3 for MCQ, Enter for Next, Space to flip)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (result) {
        if (e.key === 'Enter' && !inInput) {
          e.preventDefault();
          handleNext();
        }
        return;
      }

      if (!question || inInput) return;

      if (question.questionType === 'self_recall') {
        if (e.code === 'Space' && !flipped) {
          e.preventDefault();
          setFlipped(true);
        } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
          e.preventDefault();
          const rating = Number(e.key);
          void handleSubmit({ isCorrect: rating >= 2, explicitRating: rating });
        }
        return;
      }

      if (question.questionType !== 'typing_recall' && ['1', '2', '3'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        const opt = question.options[idx];
        if (opt) {
          e.preventDefault();
          void handleSubmit({ isCorrect: opt.isCorrect, pickedIndex: idx });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [question, result, flipped, handleNext, handleSubmit]);

  const accuracy =
    sessionAnswered > 0 ? Math.round((sessionCorrect / sessionAnswered) * 100) : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Session Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-indigo-400" />
            <span>Practice Mode — Luyện tập chủ động</span>
          </h1>
          <p className="text-[12.5px] text-slate-400 mt-0.5">
            Tất cả câu trả lời đều cập nhật trực tiếp vào lịch ôn tập FSRS của bạn.
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-[12px]">
          <div className="px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <span className="text-slate-400">Phiên này: </span>
            <span className="font-mono-num font-semibold text-white">{sessionAnswered}</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <span className="text-slate-400">Đúng: </span>
            <span className="font-mono-num font-semibold text-emerald-300">{accuracy}%</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <span className="text-slate-400">Chuỗi: </span>
            <span className="font-mono-num font-semibold text-amber-300">{streak}</span>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="p-3.5 rounded-2xl bg-[#121624] border border-white/[0.07] flex flex-wrap items-center gap-2.5">
        <div className="inline-flex rounded-xl bg-black/30 p-1 border border-white/[0.06]">
          {(
            [
              { id: 'due', label: 'Đến hạn ôn' },
              { id: 'struggling', label: 'Từ hay sai' },
              { id: 'all', label: 'Tự do (Toàn kho)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                scope === item.id
                  ? 'bg-indigo-500/30 text-indigo-100 border border-indigo-400/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <select
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          className="px-3 py-1.5 rounded-xl bg-[#0b0e18] border border-white/[0.09] text-[12px] text-slate-200 outline-none focus:border-indigo-400/50"
        >
          <option value="all">Mọi giai đoạn</option>
          <option value="foundation">Foundation</option>
          <option value="intermediate">Intermediate</option>
          <option value="academic">Academic</option>
          <option value="advanced">Advanced</option>
        </select>

        <select
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          className="px-3 py-1.5 rounded-xl bg-[#0b0e18] border border-white/[0.09] text-[12px] text-slate-200 outline-none focus:border-indigo-400/50"
        >
          <option value="all">Mọi chủ đề</option>
          {TOPICS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          value={forcedType}
          onChange={(e) => setForcedType(e.target.value)}
          className="px-3 py-1.5 rounded-xl bg-[#0b0e18] border border-white/[0.09] text-[12px] text-slate-200 outline-none focus:border-indigo-400/50"
        >
          {QUESTION_TYPES.map((qt) => (
            <option key={qt.id} value={qt.id}>
              {qt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleNext}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-[12px] text-slate-200 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Đổi câu</span>
        </button>
      </div>

      {/* Main Question Card */}
      <div className="rounded-2xl bg-[#121624] border border-white/[0.08] p-6 min-h-[340px] flex flex-col justify-between shadow-xl">
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
            Đang chọn câu hỏi phù hợp từ FSRS...
          </div>
        ) : errorMsg ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-rose-300 text-sm">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadQuestion(step)}
              className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : !question ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-400" />
            <div className="text-base font-medium text-white">
              Không còn từ đến hạn trong bộ lọc hiện tại!
            </div>
            <p className="text-xs text-slate-400 max-w-md">
              Bạn đã hoàn thành các từ đến hạn ôn. Chuyển sang chế độ &ldquo;Tự do (Toàn kho)&rdquo; để tiếp tục luyện thêm.
            </p>
            <button
              type="button"
              onClick={() => setScope('all')}
              className="mt-1 px-4 py-2 rounded-xl bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/40 text-indigo-100 text-xs font-medium cursor-pointer"
            >
              Luyện tự do toàn kho
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Meta row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-[11px] font-medium">
                  {question.questionTypeLabel}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-slate-300 text-[11px]">
                  Tier {question.questionTier}
                </span>
                <span className="text-[11px] text-slate-400">
                  {question.pos} · {question.itemType}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {question.questionType !== 'vi_to_en' && question.questionType !== 'typing_recall' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void playWordAudio(question.lemma, 'uk')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] text-sky-200 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>UK</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void playWordAudio(question.lemma, 'us')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] text-indigo-200 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>US</span>
                    </button>
                  </>
                )}

                {!result && (question.hintText || question.maskedHint) && (
                  <button
                    type="button"
                    onClick={() => setUsedHint(true)}
                    disabled={usedHint}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11.5px] cursor-pointer ${
                      usedHint
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                        : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-300'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>Gợi ý</span>
                  </button>
                )}
              </div>
            </div>

            {/* Prompt */}
            <div className="py-2">
              <div className="text-[22px] font-semibold tracking-tight text-white leading-snug select-text">
                {question.prompt}
              </div>
              {question.promptSub && (
                <div className="text-[13.5px] text-slate-300 mt-1.5 leading-relaxed">
                  {question.promptSub}
                </div>
              )}
              {usedHint && (question.maskedHint || question.hintText) && (
                <div className="mt-3 px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-400/30 text-amber-100 text-[12.5px]">
                  <span className="font-semibold">Gợi ý: </span>
                  <span className="font-mono">{question.maskedHint ?? question.hintText}</span>
                </div>
              )}
            </div>

            {/* Audio Recognition prominent player */}
            {question.questionType === 'audio_recognition' && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void playWordAudio(question.lemma, 'uk')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-100 text-[13px] font-medium cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Nghe lại phát âm (UK)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void playWordAudio(question.lemma, 'us')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-100 text-[13px] font-medium cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Nghe phát âm (US)</span>
                </button>
              </div>
            )}

            {/* Answer Interaction Area */}
            {question.questionType === 'typing_recall' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!typedInput.trim()) return;
                  void handleSubmit({
                    isCorrect: false,
                    typedAnswer: typedInput.trim(),
                  });
                }}
                className="flex items-center gap-2.5"
              >
                <input
                  ref={typingRef}
                  type="text"
                  value={typedInput}
                  disabled={Boolean(result) || submitting}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder="Gõ từ hoặc cụm từ tiếng Anh rồi nhấn Enter..."
                  className="flex-1 px-4 py-3 rounded-xl bg-[#0a0d16] border border-white/15 text-[15px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400"
                />
                <button
                  type="submit"
                  disabled={Boolean(result) || submitting || !typedInput.trim()}
                  className="px-5 py-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-45 text-white text-[13px] font-medium cursor-pointer"
                >
                  Kiểm tra
                </button>
              </form>
            ) : question.questionType === 'self_recall' ? (
              !flipped ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setFlipped(true)}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/45 text-indigo-100 text-[13.5px] font-medium cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Lật đáp án (Space)</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.09]">
                    <div className="text-base font-semibold text-white">
                      <ClickablePhraseText
                        text={question.lemma}
                        selectedToken={phraseLookup.selectedToken}
                        onSelectToken={phraseLookup.selectToken}
                      />{' '}
                      <span className="text-xs font-normal text-sky-300 ml-1">
                        {question.ipaUk}
                      </span>
                    </div>
                    {phraseLookup.selectedToken && !result && (
                      <div className="mt-2">
                        <WordTokenInspector
                          token={phraseLookup.selectedToken}
                          loading={phraseLookup.loading}
                          entry={phraseLookup.entry}
                          adding={phraseLookup.adding}
                          addedToDeck={phraseLookup.addedToDeck}
                          onPlayAudio={(w) => void playWordAudio(w, 'uk')}
                          onAddToDeck={() => void phraseLookup.addSelectedToDeck()}
                          onClose={phraseLookup.clear}
                        />
                      </div>
                    )}
                    <div className="text-[14px] text-emerald-200 mt-1">
                      {question.meaningVi}
                    </div>
                    {question.exampleEn && (
                      <div className="text-[12.5px] text-slate-200 mt-1.5 italic">
                        &ldquo;{question.exampleEn}&rdquo;
                      </div>
                    )}
                    {question.exampleVi && (
                      <div className="text-[12px] text-slate-400 mt-0.5">
                        → {question.exampleVi}
                      </div>
                    )}
                  </div>

                  {!result && (
                    <div className="grid grid-cols-4 gap-2.5">
                      {[
                        { r: 1, label: '1. Chưa nhớ', cls: 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/40 text-rose-100' },
                        { r: 2, label: '2. Mang máng', cls: 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/40 text-amber-100' },
                        { r: 3, label: '3. Đã nhớ', cls: 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-100' },
                        { r: 4, label: '4. Quá dễ', cls: 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/40 text-sky-100' },
                      ].map((btn) => (
                        <button
                          key={btn.r}
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            void handleSubmit({
                              isCorrect: btn.r >= 2,
                              explicitRating: btn.r,
                            })
                          }
                          className={`py-2.5 px-3 rounded-xl border text-[12.5px] font-medium transition-colors cursor-pointer ${btn.cls}`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 gap-2.5">
                {question.options.map((opt: ReviewOptionDto, idx: number) => {
                  const isPicked = selectedIdx === idx;
                  let style =
                    'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.09] text-slate-100';
                  if (result) {
                    if (opt.isCorrect) {
                      style = 'bg-emerald-500/22 border-emerald-400/60 text-emerald-100';
                    } else if (isPicked && !opt.isCorrect) {
                      style = 'bg-rose-500/22 border-rose-400/60 text-rose-100';
                    } else {
                      style = 'bg-white/[0.02] border-white/[0.05] text-slate-500';
                    }
                  }
                  return (
                    <button
                      key={opt.index}
                      type="button"
                      disabled={Boolean(result) || submitting}
                      onClick={() =>
                        void handleSubmit({
                          isCorrect: opt.isCorrect,
                          pickedIndex: idx,
                        })
                      }
                      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${style}`}
                    >
                      <span className="w-6 h-6 rounded-lg bg-black/30 border border-white/10 flex items-center justify-center text-[11.5px] font-mono font-semibold shrink-0">
                        {idx + 1}
                      </span>
                      <span className="text-[14px] leading-snug">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Post-Answer Feedback & Context Reveal */}
            {result && (
              <div
                className={`mt-2 p-4 rounded-xl border flex flex-col gap-2.5 ${
                  result.isCorrect
                    ? 'bg-emerald-500/12 border-emerald-400/35'
                    : 'bg-rose-500/12 border-rose-400/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium text-[13.5px]">
                    {result.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400" />
                    )}
                    <span className={result.isCorrect ? 'text-emerald-200' : 'text-rose-200'}>
                      {result.feedbackMessage}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12.5px] font-medium cursor-pointer"
                  >
                    <span>Câu tiếp theo (Enter)</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-[12.5px] text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-white">
                    <ClickablePhraseText
                      text={question.lemma}
                      selectedToken={phraseLookup.selectedToken}
                      onSelectToken={phraseLookup.selectToken}
                    />
                  </span>
                  {question.ipaUk && <span className="text-sky-300 font-mono text-[11.5px]">{question.ipaUk}</span>}
                  <span className="text-slate-300">— {question.meaningVi}</span>
                  <button
                    type="button"
                    onClick={() => void playWordAudio(question.lemma, 'uk')}
                    className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" /> UK
                  </button>
                  <button
                    type="button"
                    onClick={() => void playWordAudio(question.lemma, 'us')}
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" /> US
                  </button>
                </div>

                {phraseLookup.selectedToken && (
                  <WordTokenInspector
                    token={phraseLookup.selectedToken}
                    loading={phraseLookup.loading}
                    entry={phraseLookup.entry}
                    adding={phraseLookup.adding}
                    addedToDeck={phraseLookup.addedToDeck}
                    onPlayAudio={(w) => void playWordAudio(w, 'uk')}
                    onAddToDeck={() => void phraseLookup.addSelectedToDeck()}
                    onClose={phraseLookup.clear}
                  />
                )}

                {question.exampleEn && (
                  <div className="flex flex-col gap-0.5">
                    <div className="text-[12px] text-slate-200 italic">
                      Ví dụ: &ldquo;{question.exampleEn}&rdquo;
                    </div>
                    {question.exampleVi && (
                      <div className="text-[11.5px] text-slate-300/90">
                        → {question.exampleVi}
                      </div>
                    )}
                  </div>
                )}
                {question.collocation && (
                  <div className="text-[11.5px] text-indigo-200">
                    Collocation:{' '}
                    <span className="font-medium">
                      <ClickablePhraseText
                        text={question.collocation}
                        selectedToken={phraseLookup.selectedToken}
                        onSelectToken={phraseLookup.selectToken}
                        allowSingleWord={true}
                      />
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
