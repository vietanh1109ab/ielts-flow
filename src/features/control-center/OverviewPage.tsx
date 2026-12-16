import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  Clock,
  Flame,
  Layers,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import type {
  ContentFocusMode,
  OverviewDashboardDto,
  StudyIntensity,
  UiSyncPayload,
  VocabPackDto,
} from '../../lib/types';
import {
  getOverviewDashboard,
  listVocabPacks,
  setLearningMode,
  toggleVocabPack,
} from '../../lib/ipc';
import type { ControlCenterTab } from './ControlCenterApp';

interface OverviewPageProps {
  syncState: UiSyncPayload;
  onNavigate: (tab: ControlCenterTab) => void;
  onOpenPlacement?: () => void;
}

const INTENSITY_OPTIONS: Array<{ id: StudyIntensity; title: string; desc: string }> = [
  { id: 'ambient_chill', title: 'Chill · 8 từ', desc: '8 mới/ngày · 20p' },
  { id: 'balanced_ielts', title: 'Balanced · 16 từ', desc: '16 mới/ngày · 12p' },
  { id: 'intensive_sprint', title: 'Intensive · 24 từ', desc: '24 mới/ngày · 8p' },
  { id: 'review_only', title: 'Review Only', desc: '0 mới · Ôn nợ' },
  { id: 'passive_only', title: 'Passive', desc: 'Chỉ hiện Vocab' },
];

const FOCUS_OPTIONS: Array<{ id: ContentFocusMode; title: string; desc: string }> = [
  { id: 'mixed_ielts', title: 'Trộn 60/40 IELTS', desc: 'Từ đơn + Cụm từ' },
  { id: 'words_only', title: 'Chỉ Từ đơn', desc: 'Core Words' },
  { id: 'phrases_and_chunks', title: 'Chuyên Cụm từ', desc: 'Collocation & Chunks' },
];

function formatDuration(secs: number): string {
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} phút`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${h}g ${rem}p`;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  syncState,
  onNavigate,
  onOpenPlacement,
}) => {
  const [dash, setDash] = useState<OverviewDashboardDto | null>(null);
  const [packs, setPacks] = useState<VocabPackDto[]>([]);
  const [busyMode, setBusyMode] = useState(false);
  const [customDailyInput, setCustomDailyInput] = useState<string>(
    String(syncState.settings.learningMode.dailyNewOverride ?? 20),
  );

  useEffect(() => {
    if (syncState.settings.learningMode.dailyNewOverride !== null) {
      setCustomDailyInput(String(syncState.settings.learningMode.dailyNewOverride));
    }
  }, [syncState.settings.learningMode.dailyNewOverride]);

  const loadData = useCallback(async () => {
    try {
      const [d, p] = await Promise.all([getOverviewDashboard(), listVocabPacks()]);
      setDash(d);
      setPacks(p);
    } catch (err) {
      console.error('Failed to load overview:', err);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncState.learningSummary.reviewsCompletedToday, syncState.learningSummary.newWordsToday]);

  const mode = syncState.settings.learningMode;

  const updateMode = async (partial: Partial<typeof mode>) => {
    setBusyMode(true);
    try {
      await setLearningMode({ ...mode, ...partial });
      await loadData();
    } finally {
      setBusyMode(false);
    }
  };

  const handleTogglePack = async (pack: VocabPackDto) => {
    try {
      await toggleVocabPack(pack.slug, !pack.isEnabled);
      await loadData();
    } catch (err) {
      console.error('Toggle pack failed:', err);
    }
  };

  if (!dash) {
    return <div className="text-sm text-slate-400 py-8">Đang tải thống kê học tập...</div>;
  }

  const maxActivity = Math.max(
    5,
    ...dash.dailyHistory.map((d) => d.reviewsCompleted + d.newWords),
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Smart Hide / Placement Banner */}
      {!syncState.settings.placementCompleted && onOpenPlacement && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-indigo-500/18 via-sky-500/12 to-emerald-500/12 border border-indigo-400/35 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[13.5px] font-semibold text-white">
              Cá nhân hóa lộ trình từ vựng với Placement Test (~2 phút)
            </div>
            <div className="text-[12px] text-slate-300 mt-0.5">
              16 câu hỏi thích ứng giúp lọc từ quá dễ hoặc quá khó cho bạn (có thể bỏ qua bất cứ lúc nào).
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPlacement}
            className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12px] font-medium cursor-pointer shrink-0"
          >
            Làm Placement Test
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Tổng quan học tập
          </h1>
          <p className="text-[12.5px] text-slate-400 mt-0.5">
            Theo dõi trí nhớ dài hạn FSRS-6, chuỗi ngày học và tùy biến chế độ học IELTS Flow.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('practice')}
            className="px-3.5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12px] font-medium transition-colors cursor-pointer"
          >
            Luyện tập chủ động
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-slate-200 text-[12px] font-medium transition-colors cursor-pointer"
          >
            Tùy chỉnh Overlay
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[#121520] border border-white/[0.07]">
          <div className="flex items-center justify-between text-slate-400 text-[11.5px]">
            <span>Từ mới hôm nay</span>
            <Sparkles className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono-num text-2xl font-semibold text-white">
              {dash.newWordsToday}
            </span>
            <span className="font-mono-num text-xs text-slate-500">
              / {dash.effectiveNewCap} mục tiêu
            </span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-sky-400 rounded-full"
              style={{
                width: `${Math.min(100, Math.round((dash.newWordsToday / Math.max(1, dash.effectiveNewCap)) * 100))}%`,
              }}
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#121520] border border-white/[0.07]">
          <div className="flex items-center justify-between text-slate-400 text-[11.5px]">
            <span>Đã ôn & Chính xác</span>
            <Target className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-semibold text-white">
              {dash.reviewsToday}
            </span>
            <span className="text-xs text-emerald-300 font-medium">
              {dash.accuracyPct}% đúng
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            Đến hạn ôn: <span className="font-mono-num text-amber-300">{dash.dueCount}</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#121520] border border-white/[0.07]">
          <div className="flex items-center justify-between text-slate-400 text-[11.5px]">
            <span>Đã nhớ (3/3 lần đúng)</span>
            <Award className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-semibold text-white">
              {dash.masteredTotal}
            </span>
            <span className="text-xs text-slate-400">
              · {dash.learningTotal} đang học
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            Kho tổng: <span className="font-mono-num text-slate-200">{dash.totalDeckSize.toLocaleString()}</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#121520] border border-white/[0.07]">
          <div className="flex items-center justify-between text-slate-400 text-[11.5px]">
            <span>Chuỗi & Thời gian thật</span>
            <Flame className="w-4 h-4 text-orange-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-semibold text-white">
              {dash.streakDays} ngày
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-500" />
              {formatDuration(dash.activeStudySecondsToday)}
            </span>
            <span className="inline-flex items-center gap-1 text-rose-300">
              <AlertCircle className="w-3 h-3" />
              {dash.strugglingCount} khó
            </span>
          </div>
        </div>
      </div>

      {/* Charts Row: 14-Day Activity + 4-Stage Mastery */}
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-7 p-5 rounded-2xl bg-[#121520] border border-white/[0.07]">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-400" />
              <h2 className="text-[13.5px] font-semibold text-white">
                Tiến độ 14 ngày gần nhất
              </h2>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-indigo-400" /> Ôn tập
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm bg-sky-400" /> Từ mới
              </span>
            </div>
          </div>

          <div className="h-[156px] flex items-end justify-between gap-2 pt-4">
            {dash.dailyHistory.map((pt) => {
              const revH = Math.round((pt.reviewsCompleted / maxActivity) * 116);
              const newH = Math.round((pt.newWords / maxActivity) * 116);
              const dayLabel = pt.dateYmd.slice(8, 10);
              return (
                <div
                  key={pt.dateYmd}
                  className="flex-1 flex flex-col items-center gap-1.5 group"
                  title={`${pt.dateYmd}: ${pt.reviewsCompleted} lượt ôn (${pt.reviewsCorrect} đúng), ${pt.newWords} từ mới, ${formatDuration(pt.activeStudySeconds)}`}
                >
                  <div className="w-full h-[120px] flex flex-col justify-end items-center gap-[2px]">
                    {pt.newWords > 0 && (
                      <div
                        className="w-full max-w-[20px] rounded-t bg-sky-400/85 group-hover:bg-sky-300 transition-colors"
                        style={{ height: `${Math.max(4, newH)}px` }}
                      />
                    )}
                    <div
                      className={`w-full max-w-[20px] rounded-t transition-colors ${
                        pt.reviewsCompleted > 0
                          ? 'bg-indigo-500/85 group-hover:bg-indigo-400'
                          : 'bg-white/[0.05]'
                      }`}
                      style={{ height: `${Math.max(4, revH)}px` }}
                    />
                  </div>
                  <span className="font-mono-num text-[10px] text-slate-500">
                    {dayLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="col-span-5 p-5 rounded-2xl bg-[#121520] border border-white/[0.07] flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-sky-400" />
            <h2 className="text-[13.5px] font-semibold text-white">
              Lộ trình 4 giai đoạn IELTS
            </h2>
          </div>

          <div className="flex flex-col gap-3.5">
            {dash.stageBreakdown.map((st) => {
              const learnedPct = Math.round((st.learned / Math.max(1, st.total)) * 100);
              const masteredPct = Math.round((st.mastered / Math.max(1, st.total)) * 100);
              return (
                <div key={st.stage}>
                  <div className="flex items-center justify-between text-[11.5px] mb-1">
                    <span className="text-slate-200 font-medium">{st.label}</span>
                    <span className="font-mono-num text-[10.5px] text-slate-400">
                      {st.mastered} thuộc · {st.learned}/{st.total}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden relative">
                    <div
                      className="absolute inset-y-0 left-0 bg-indigo-500/50 rounded-full"
                      style={{ width: `${learnedPct}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-emerald-400 rounded-full"
                      style={{ width: `${masteredPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Learning Mode & Modular Packs Selector */}
      <div className="p-5 rounded-2xl bg-[#121520] border border-white/[0.07] flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[14px] font-semibold text-white">
              Chế độ học (Mod & Lộ trình cá nhân)
            </h2>
            <p className="text-[11.5px] text-slate-400">
              Chuyển đổi cường độ, tỷ lệ từ/cụm từ và bật/tắt các gói từ vựng ngay lập tức.
            </p>
          </div>
          {busyMode && <span className="text-xs text-indigo-300">Đang lưu...</span>}
        </div>

        <div className="grid grid-cols-5 gap-2">
          {INTENSITY_OPTIONS.map((opt) => {
            const active = mode.intensity === opt.id && mode.dailyNewOverride === null;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busyMode}
                onClick={() => void updateMode({ intensity: opt.id, dailyNewOverride: null })}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-indigo-500/20 border-indigo-400/55 text-white'
                    : 'bg-white/[0.02] border-white/[0.07] text-slate-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="text-[12px] font-semibold">{opt.title}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {/* Daily New Word Goal: 8 / 16 / 24 / Manual Custom Input */}
        <div className="p-3 rounded-xl bg-white/[0.025] border border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[12px] font-semibold text-white">
              Số từ mới mỗi ngày (8 / 16 / 24 / Tự nhập tay)
            </div>
            <div className="text-[10.5px] text-slate-400">
              Mỗi từ cần trả lời đúng <strong className="text-emerald-300">3 lần trắc nghiệm</strong> mới được tính là Đã nhớ.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { n: 8, intensity: 'ambient_chill' as StudyIntensity },
                { n: 16, intensity: 'balanced_ielts' as StudyIntensity },
                { n: 24, intensity: 'intensive_sprint' as StudyIntensity },
              ] as const
            ).map((preset) => {
              const isPresetActive =
                mode.dailyNewOverride === null && mode.intensity === preset.intensity;
              return (
                <button
                  key={preset.n}
                  type="button"
                  disabled={busyMode}
                  onClick={() =>
                    void updateMode({ intensity: preset.intensity, dailyNewOverride: null })
                  }
                  className={`px-3 py-1.5 rounded-lg border font-mono-num text-[12px] font-semibold transition-all cursor-pointer ${
                    isPresetActive
                      ? 'bg-indigo-500/25 border-indigo-400/60 text-white'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  {preset.n} từ
                </button>
              );
            })}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Math.max(
                  1,
                  Math.min(100, Math.round(Number(customDailyInput) || 16)),
                );
                setCustomDailyInput(String(parsed));
                void updateMode({ dailyNewOverride: parsed });
              }}
              className={`inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg border ${
                mode.dailyNewOverride !== null
                  ? 'bg-emerald-500/18 border-emerald-400/55 text-emerald-100'
                  : 'bg-[#0b0e17] border-white/[0.1] text-slate-300'
              }`}
            >
              <span className="text-[11px] font-medium">Tự nhập:</span>
              <input
                type="number"
                min={1}
                max={100}
                value={customDailyInput}
                onChange={(e) => setCustomDailyInput(e.target.value)}
                className="w-12 px-1.5 py-0.5 rounded bg-black/40 border border-white/15 text-center font-mono-num text-[12px] text-white outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={busyMode}
                className="px-2.5 py-1 rounded-md bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/45 text-emerald-100 text-[11px] font-semibold cursor-pointer"
              >
                Lưu
              </button>
            </form>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {FOCUS_OPTIONS.map((opt) => {
            const active = mode.contentFocus === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busyMode}
                onClick={() => void updateMode({ contentFocus: opt.id })}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-teal-500/18 border-teal-400/50 text-white'
                    : 'bg-white/[0.02] border-white/[0.07] text-slate-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="text-[12px] font-semibold">{opt.title}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {/* CEFR Upper Ceiling Selector */}
        <div>
          <div className="text-[11.5px] font-medium text-slate-300 mb-2">
            Giới hạn trình độ CEFR (lọc toàn bộ Overlay, Trắc nghiệm & Practice)
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'B1', title: 'B1 quay đầu (A1–B1)', desc: '950 từ nền tảng cơ bản' },
                { id: 'B2', title: 'B2 quay đầu (A1–B2)', desc: '2,569 từ thiết yếu · Bỏ C1/C2' },
                { id: null, title: 'Tất cả đến C2', desc: 'Đầy đủ 4,197 mục học thuật' },
              ] as Array<{ id: string | null; title: string; desc: string }>
            ).map((opt) => {
              const currentCap = mode.maxCefrLevel ?? null;
              const active = currentCap === opt.id;
              return (
                <button
                  key={opt.id ?? 'all'}
                  type="button"
                  disabled={busyMode}
                  onClick={() => void updateMode({ maxCefrLevel: opt.id })}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-500/20 border-sky-400/55 text-white'
                      : 'bg-white/[0.02] border-white/[0.07] text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="text-[12px] font-semibold">{opt.title}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Modular Packs Toggle Pills */}
        <div>
          <div className="text-[11.5px] font-medium text-slate-300 mb-2">
            Gói từ vựng Modular ({packs.filter((p) => p.isEnabled).length}/{packs.length} đang bật)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {packs.map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => void handleTogglePack(p)}
                title={p.description}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                  p.isEnabled
                    ? 'bg-indigo-500/15 border-indigo-400/40 text-indigo-100'
                    : 'bg-white/[0.02] border-white/[0.06] text-slate-500 line-through hover:text-slate-300'
                }`}
              >
                <span>{p.name}</span>
                <span className="font-mono-num text-[9.5px] opacity-75">
                  {p.wordCount}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
