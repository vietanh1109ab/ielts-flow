import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  LayoutPanelLeft,
  Monitor,
  MousePointerClick,
  Palette,
  Rocket,
  Sparkles,
  Square,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  ContentFocusMode,
  DisplayLayout,
  FrameTheme,
  MonitorInfoDto,
  ScreenRegion,
  StudyIntensity,
  UiSyncPayload,
} from '../../lib/types';
import { completeOnboarding, listMonitors } from '../../lib/ipc';
import { FrameChrome } from '../overlays/FrameChrome';
import {
  isStudioArtworkTheme,
  THEME_CATALOG,
  THEME_MAP,
  type ThemeCategory,
} from '../overlays/themeRegistry';

interface OnboardingWizardProps {
  syncState: UiSyncPayload;
  onFinishAndOpenControlCenter: (openPlacement?: boolean) => void;
}

const INTENSITY_OPTIONS: Array<{
  id: StudyIntensity;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'ambient_chill',
    title: 'Nhẹ nhàng (8 từ)',
    badge: '8 từ mới/ngày',
    desc: 'Nhẹ nhàng, ít gián đoạn — đổi từ mỗi 3 phút, trắc nghiệm mỗi 20 phút.',
  },
  {
    id: 'balanced_ielts',
    title: 'Cân bằng (16 từ)',
    badge: 'Khuyên dùng · 16 từ/ngày',
    desc: 'Cân bằng hoàn hảo giữa học thụ động & Active Recall mỗi 12 phút.',
  },
  {
    id: 'intensive_sprint',
    title: 'Tăng tốc (24 từ)',
    badge: '24 từ mới/ngày',
    desc: 'Tăng tốc trước kỳ thi — đổi từ nhanh, kiểm tra chủ động mỗi 8 phút.',
  },
];

const FOCUS_OPTIONS: Array<{
  id: ContentFocusMode;
  title: string;
  desc: string;
}> = [
  {
    id: 'mixed_ielts',
    title: 'Trộn Từ đơn + Cụm từ (60/40)',
    desc: 'Khuyên dùng cho IELTS Writing & Speaking tự nhiên.',
  },
  {
    id: 'phrases_and_chunks',
    title: 'Chuyên Cụm từ & Collocations',
    desc: 'Tập trung cụm động từ, collocations & academic chunks.',
  },
  {
    id: 'words_only',
    title: 'Chỉ Từ vựng đơn lẻ',
    desc: 'Xây nền từ vựng cốt lõi nhanh gọn theo cấp độ CEFR.',
  },
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  syncState,
  onFinishAndOpenControlCenter,
}) => {
  const { settings } = syncState;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [monitors, setMonitors] = useState<MonitorInfoDto[]>([]);
  const [loadingMonitors, setLoadingMonitors] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Selected configuration state
  const [monitorId, setMonitorId] = useState<string | null>(settings.vocabOverlay.monitorId);
  const [region, setRegion] = useState<ScreenRegion>(settings.vocabOverlay.region ?? 'full');
  const [displayLayout, setDisplayLayout] = useState<DisplayLayout>(
    settings.displayLayout ?? 'widget',
  );
  const [alwaysInteractive, setAlwaysInteractive] = useState<boolean>(
    settings.alwaysInteractive ?? false,
  );
  const [theme, setTheme] = useState<FrameTheme>(
    THEME_MAP[settings.theme] ? settings.theme : 'spirit_fox_studio',
  );
  const [catFilter, setCatFilter] = useState<'all' | ThemeCategory>('all');
  const [intensity, setIntensity] = useState<StudyIntensity>(settings.learningMode.intensity);
  const [contentFocus, setContentFocus] = useState<ContentFocusMode>(
    settings.learningMode.contentFocus,
  );
  const [maxCefrLevel, setMaxCefrLevel] = useState<string | null>(
    settings.learningMode.maxCefrLevel !== undefined
      ? settings.learningMode.maxCefrLevel
      : 'B2',
  );
  const [useCustomDaily, setUseCustomDaily] = useState<boolean>(
    settings.learningMode.dailyNewOverride !== null &&
      settings.learningMode.dailyNewOverride !== undefined,
  );
  const [customDailyInput, setCustomDailyInput] = useState<string>(
    String(settings.learningMode.dailyNewOverride ?? 20),
  );

  const parsedCustomDaily = Math.max(
    1,
    Math.min(100, Math.round(Number(customDailyInput) || 16)),
  );
  const selectedDailyGoal = useCustomDaily
    ? parsedCustomDaily
    : intensity === 'ambient_chill'
      ? 8
      : intensity === 'intensive_sprint'
        ? 24
        : 16;

  // Preload all 12 WebP studio artworks during Step 1 so Step 2 Gallery renders instantaneously (0ms flash!)
  useEffect(() => {
    for (const item of THEME_CATALOG) {
      if (item.artwork) {
        const img = new Image();
        img.decoding = 'async';
        img.src = item.artwork;
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await listMonitors();
        if (!active) return;
        setMonitors(list);

        // Smart default: if user has a secondary monitor on the LEFT (like a laptop beside main display),
        // automatically recommend LeftHalf + CompanionPanel + Always-Interactive!
        const leftSecondary = list.find((m) => m.recommendedLeftHalf);
        const anySecondary = list.find((m) => !m.isPrimary);
        const primary = list.find((m) => m.isPrimary) ?? list[0];

        if (!settings.onboardingCompletedV2) {
          if (leftSecondary) {
            setMonitorId(leftSecondary.id);
            setRegion('left_half');
            setDisplayLayout('companion_panel');
            setAlwaysInteractive(true);
          } else if (anySecondary) {
            setMonitorId(anySecondary.id);
            setRegion('full');
            setDisplayLayout('companion_panel');
            setAlwaysInteractive(true);
          } else if (primary) {
            setMonitorId(primary.id);
            setRegion('full');
            setDisplayLayout('widget');
            setAlwaysInteractive(false);
          }
          // Default to one of the brand-new Nano Banana studio themes on first-time setup
          if (!isStudioArtworkTheme(settings.theme)) {
            setTheme('spirit_fox_studio');
          }
        } else if (primary) {
          const savedStillConnected = Boolean(
            settings.vocabOverlay.monitorId &&
              list.some((m) => m.id === settings.vocabOverlay.monitorId),
          );
          if (!savedStillConnected) {
            setMonitorId(primary.id);
          }
        }
      } catch (err) {
        console.error('Failed to enumerate monitors:', err);
      } finally {
        if (active) setLoadingMonitors(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [settings.onboardingCompletedV2, settings.theme, settings.vocabOverlay.monitorId]);

  const selectedMonitor = useMemo(
    () => monitors.find((m) => m.id === monitorId) ?? monitors[0] ?? null,
    [monitors, monitorId],
  );

  const recommendedLeftMonitor = useMemo(
    () => monitors.find((m) => m.recommendedLeftHalf) ?? null,
    [monitors],
  );

  // Compute proportional bounding box for the visual multi-monitor spatial map
  const spatialBounds = useMemo(() => {
    if (monitors.length === 0) {
      return { minX: 0, minY: 0, totalW: 1920, totalH: 1080 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of monitors) {
      minX = Math.min(minX, m.left);
      minY = Math.min(minY, m.top);
      maxX = Math.max(maxX, m.left + m.width);
      maxY = Math.max(maxY, m.top + m.height);
    }
    return {
      minX,
      minY,
      totalW: Math.max(1, maxX - minX),
      totalH: Math.max(1, maxY - minY),
    };
  }, [monitors]);

  const visibleThemes = useMemo(
    () =>
      catFilter === 'all'
        ? THEME_CATALOG
        : THEME_CATALOG.filter((item) => item.category === catFilter),
    [catFilter],
  );

  const selectedThemeMeta = THEME_MAP[theme] ?? THEME_MAP.spirit_fox_studio;

  const handleSelectMonitor = (mon: MonitorInfoDto) => {
    setMonitorId(mon.id);
    if (mon.recommendedLeftHalf) {
      setRegion('left_half');
      setDisplayLayout('companion_panel');
      setAlwaysInteractive(true);
    } else if (!mon.isPrimary) {
      setRegion('full');
      setDisplayLayout('companion_panel');
      setAlwaysInteractive(true);
    } else {
      setRegion('full');
      setDisplayLayout('widget');
      setAlwaysInteractive(false);
    }
  };

  const handleComplete = async (opts: { closeWizard: boolean; openPlacement?: boolean }) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await completeOnboarding({
        monitorId,
        region,
        displayLayout,
        alwaysInteractive,
        theme,
        colorScheme: isStudioArtworkTheme(theme) ? 'dark' : settings.colorScheme,
        vocabMode: displayLayout === 'companion_panel' ? 'full' : settings.vocabMode,
        learningMode: {
          ...settings.learningMode,
          intensity,
          contentFocus,
          maxCefrLevel,
          dailyNewOverride: useCustomDaily ? parsedCustomDaily : null,
        },
        closeWizard: opts.closeWizard,
      });
      if (!opts.closeWizard) {
        onFinishAndOpenControlCenter(Boolean(opts.openPlacement));
      }
    } catch (err) {
      setErrorMsg(`Không thể lưu thiết lập: ${String(err)}`);
      setSubmitting(false);
    }
  };

  const regionVietnamese =
    region === 'left_half'
      ? '1/2 Bên Trái (Tránh phần bị màn chính che)'
      : region === 'right_half'
        ? '1/2 Bên Phải'
        : 'Toàn màn hình';

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,_rgba(99,102,241,0.16),_transparent_52%),linear-gradient(180deg,#090c14_0%,#0c101d_100%)] text-slate-100 select-none">
      {/* Top Wizard Header */}
      <header className="shrink-0 px-6 py-3 border-b border-white/[0.07] bg-[#0c101b]/85 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-400 flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-[14.5px] font-bold tracking-tight text-white truncate">
              Thiết lập IELTS Flow ban đầu
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Chọn màn hình, mẫu khung Studio & nhịp học hằng ngày
            </div>
          </div>
        </div>

        {/* 3-Step Indicator (strictly single-line, zero wrap!) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(
            [
              { n: 1 as const, label: '1. Màn hình & Vùng' },
              { n: 2 as const, label: '2. Mẫu khung (20)' },
              { n: 3 as const, label: '3. Mục tiêu' },
            ]
          ).map((s) => {
            const active = step === s.n;
            const done = step > s.n;
            return (
              <button
                key={s.n}
                type="button"
                onClick={() => setStep(s.n)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11.5px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-indigo-500/25 border-indigo-400/60 text-white shadow-sm'
                    : done
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-slate-200'
                }`}
              >
                {done && <Check className="w-3 h-3 shrink-0" />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleComplete({ closeWizard: true })}
          className="text-[11.5px] text-slate-400 hover:text-slate-200 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.05] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Dùng nhanh →
        </button>
      </header>

      {/* Main Wizard Content */}
      <main className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
        <div className="max-w-[1060px] mx-auto h-full flex flex-col gap-3">
          {errorMsg && (
            <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[12.5px]">
              {errorMsg}
            </div>
          )}

          {/* ===============================================================
              STEP 1 — REAL DUAL-MONITOR MAP & UNOBSTRUCTED LEFT-HALF SETUP
              =============================================================== */}
          {step === 1 && (
            <div className="flex flex-col gap-3">
              {recommendedLeftMonitor && (
                <div className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500/14 via-indigo-500/14 to-sky-500/12 border border-emerald-400/35 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-white">
                        Gợi ý thông minh: Dùng 1/2 bên trái {recommendedLeftMonitor.friendlyName} (Không vướng màn chính!)
                      </div>
                      <p className="text-[11.5px] text-slate-300 leading-snug truncate">
                        Hiển thị IELTS ở nửa trái màn laptop + bật thao tác chuột trực tiếp 24/7 mà không cướp con trỏ gõ chữ.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectMonitor(recommendedLeftMonitor)}
                    className="shrink-0 px-3 py-1.5 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-100 text-[11.5px] font-semibold cursor-pointer transition-colors"
                  >
                    Áp dụng gợi ý
                  </button>
                </div>
              )}

              {/* Interactive Spatial Dual-Monitor Diagram */}
              <section className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] px-4 py-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-[13.5px] font-semibold text-white flex items-center gap-2">
                      <Monitor className="w-4 h-4 text-sky-400" />
                      <span>Sơ đồ màn hình thực tế trên Windows ({monitors.length} màn hình)</span>
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Bấm chọn màn hình đặt IELTS Flow. Phần phát sáng xanh là vùng hiển thị thực tế.
                    </p>
                  </div>
                  {selectedMonitor && (
                    <span className="font-mono-num text-[11px] px-2.5 py-1 rounded-lg bg-white/[0.06] text-slate-300">
                      {selectedMonitor.width}×{selectedMonitor.height} · DPI{' '}
                      {Math.round(selectedMonitor.scaleFactor * 100)}%
                    </span>
                  )}
                </div>

                {loadingMonitors ? (
                  <div className="h-[158px] flex items-center justify-center text-slate-400 text-[12.5px]">
                    Đang nhận diện các màn hình Windows...
                  </div>
                ) : (
                  <div className="relative w-full h-[162px] rounded-2xl bg-[#080b13] border border-white/[0.06] flex items-center justify-center p-3 overflow-hidden">
                    <div
                      className="relative"
                      style={{
                        width: Math.min(720, Math.max(300, spatialBounds.totalW * 0.165)),
                        height: Math.min(138, Math.max(105, spatialBounds.totalH * 0.128)),
                      }}
                    >
                      {monitors.map((mon) => {
                        const leftPct = ((mon.left - spatialBounds.minX) / spatialBounds.totalW) * 100;
                        const topPct = ((mon.top - spatialBounds.minY) / spatialBounds.totalH) * 100;
                        const widthPct = (mon.width / spatialBounds.totalW) * 100;
                        const heightPct = (mon.height / spatialBounds.totalH) * 100;
                        const isSelected = selectedMonitor?.id === mon.id;

                        return (
                          <button
                            key={mon.id}
                            type="button"
                            onClick={() => handleSelectMonitor(mon)}
                            style={{
                              left: `${leftPct}%`,
                              top: `${topPct}%`,
                              width: `calc(${widthPct}% - 6px)`,
                              height: `calc(${heightPct}% - 4px)`,
                            }}
                            className={`absolute rounded-xl overflow-hidden border-2 transition-all cursor-pointer text-left group ${
                              isSelected
                                ? 'border-indigo-400 shadow-[0_0_24px_rgba(99,102,241,0.35)] bg-[#141c33]'
                                : 'border-white/15 hover:border-white/35 bg-[#101524]'
                            }`}
                          >
                            {/* Visual Active Zone Shading inside the Selected Monitor */}
                            {isSelected && (
                              <>
                                {region === 'left_half' && (
                                  <>
                                    <div className="absolute inset-y-1.5 left-1.5 w-[calc(50%-4px)] rounded-lg bg-gradient-to-br from-emerald-500/35 via-indigo-500/35 to-sky-500/30 border border-emerald-300/65 flex flex-col items-center justify-center p-1.5 text-center">
                                      <Sparkles className="w-4 h-4 text-emerald-200 mb-0.5" />
                                      <span className="text-[10px] font-bold text-white leading-tight">
                                        IELTS Flow
                                      </span>
                                      <span className="text-[8.5px] text-emerald-100/90">
                                        1/2 Bên Trái
                                      </span>
                                    </div>
                                    <div
                                      className="absolute inset-y-1.5 right-1.5 w-[calc(50%-4px)] rounded-lg border border-dashed border-slate-500/40 flex flex-col items-center justify-center p-1 text-center opacity-70"
                                      style={{
                                        backgroundImage:
                                          'repeating-linear-gradient(135deg, rgba(148,163,184,0.12) 0px, rgba(148,163,184,0.12) 6px, transparent 6px, transparent 12px)',
                                      }}
                                    >
                                      <span className="text-[9px] text-slate-400 leading-tight px-1">
                                        Phần bị che · Tránh 100%
                                      </span>
                                    </div>
                                  </>
                                )}
                                {region === 'right_half' && (
                                  <>
                                    <div
                                      className="absolute inset-y-1.5 left-1.5 w-[calc(50%-4px)] rounded-lg border border-dashed border-slate-500/40 flex items-center justify-center opacity-65"
                                      style={{
                                        backgroundImage:
                                          'repeating-linear-gradient(135deg, rgba(148,163,184,0.12) 0px, rgba(148,163,184,0.12) 6px, transparent 6px, transparent 12px)',
                                      }}
                                    >
                                      <span className="text-[9px] text-slate-400">Trống</span>
                                    </div>
                                    <div className="absolute inset-y-1.5 right-1.5 w-[calc(50%-4px)] rounded-lg bg-gradient-to-br from-emerald-500/35 via-indigo-500/35 to-sky-500/30 border border-emerald-300/65 flex flex-col items-center justify-center p-1.5 text-center">
                                      <Sparkles className="w-4 h-4 text-emerald-200 mb-0.5" />
                                      <span className="text-[10px] font-bold text-white leading-tight">
                                        IELTS Flow
                                      </span>
                                      <span className="text-[8.5px] text-emerald-100/90">
                                        1/2 Bên Phải
                                      </span>
                                    </div>
                                  </>
                                )}
                                {region === 'full' && (
                                  <div className="absolute inset-1.5 rounded-lg bg-indigo-500/18 border border-indigo-400/50 flex flex-col items-center justify-center">
                                    <span className="text-[10px] font-semibold text-indigo-100">
                                      {displayLayout === 'companion_panel'
                                        ? 'Bảng học Toàn màn hình'
                                        : 'Thẻ nổi góc màn hình'}
                                    </span>
                                  </div>
                                )}
                              </>
                            )}

                            {/* Monitor Footer Label */}
                            <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-[#070a12]/95 via-[#070a12]/75 to-transparent flex items-center justify-between gap-1">
                              <div className="min-w-0">
                                <div className="text-[10.5px] font-semibold text-white truncate">
                                  {mon.friendlyName}
                                </div>
                                <div className="text-[9px] text-slate-400 truncate">
                                  {mon.positionLabel}
                                </div>
                              </div>
                              {mon.recommendedLeftHalf && (
                                <span className="text-[8.5px] px-1.5 py-0.5 rounded-md bg-emerald-500/25 text-emerald-200 font-semibold shrink-0">
                                  Gợi ý
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Region, Display Layout & Direct Interaction Controls */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {/* 1. Screen Region */}
                <div className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] p-3.5 flex flex-col gap-2">
                  <div className="text-[12.5px] font-semibold text-white">
                    1. Vùng hiển thị trên màn đã chọn
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {(
                      [
                        {
                          id: 'left_half' as ScreenRegion,
                          label: 'Chỉ 1/2 Bên Trái',
                          sub: 'Tránh 100% phần phải bị màn chính che',
                        },
                        {
                          id: 'full' as ScreenRegion,
                          label: 'Toàn bộ màn hình',
                          sub: 'Dùng toàn bộ bề ngang màn đã chọn',
                        },
                        {
                          id: 'right_half' as ScreenRegion,
                          label: 'Chỉ 1/2 Bên Phải',
                          sub: 'Dành cho màn phụ đặt bên phải',
                        },
                      ]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRegion(opt.id)}
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          region === opt.id
                            ? 'bg-indigo-500/22 border-indigo-400/60 text-white'
                            : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="text-[11.5px] font-semibold leading-tight">{opt.label}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">{opt.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Display Layout */}
                <div className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] p-3.5 flex flex-col gap-2">
                  <div className="text-[12.5px] font-semibold text-white">
                    2. Kiểu khung học tập
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDisplayLayout('companion_panel');
                        setAlwaysInteractive(true);
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2 ${
                        displayLayout === 'companion_panel'
                          ? 'bg-indigo-500/22 border-indigo-400/60 text-white'
                          : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <LayoutPanelLeft className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-[12px] font-semibold leading-tight">
                          Bảng học Companion (Khuyên dùng)
                        </div>
                        <div className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">
                          Tràn gọn 1/2 màn phụ, tranh Studio & chữ lớn dễ đọc, đổi khung 1 chạm.
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDisplayLayout('widget')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2 ${
                        displayLayout === 'widget'
                          ? 'bg-indigo-500/22 border-indigo-400/60 text-white'
                          : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <Square className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-[12px] font-semibold leading-tight">
                          Thẻ nổi nhỏ gọn (Widget)
                        </div>
                        <div className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">
                          Khung nhỏ góc màn hình, tự do kéo thả & đổi cỡ bằng Alt+1.
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* 3. Always-Interactive Permission */}
                <div className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] p-3.5 flex flex-col justify-between gap-2.5">
                  <div className="flex flex-col gap-1.5">
                    <div className="text-[12.5px] font-semibold text-white flex items-center gap-1.5">
                      <MousePointerClick className="w-4 h-4 text-amber-300" />
                      <span>3. Quyền thao tác trực tiếp</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Di chuột sang màn phụ và bấm phát âm UK/US, đổi từ, chọn A/B/C ngay mà{' '}
                      <strong className="text-slate-200">không cần Alt+1</strong>.
                    </p>
                    <p className="text-[10.5px] text-emerald-300/90 leading-snug bg-emerald-500/10 border border-emerald-400/25 rounded-xl px-2.5 py-1.5">
                      ✓ Focus Protection luôn bật: bấm trên màn phụ không bao giờ cướp focus gõ code!
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setAlwaysInteractive((prev) => !prev)}
                    className={`w-full px-3 py-2 rounded-xl border text-[11.5px] font-semibold flex items-center justify-between transition-all cursor-pointer ${
                      alwaysInteractive
                        ? 'bg-emerald-500/22 border-emerald-400/60 text-emerald-100'
                        : 'bg-white/[0.04] border-white/[0.1] text-slate-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    <span>Luôn tương tác trực tiếp</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] ${
                        alwaysInteractive
                          ? 'bg-emerald-400/25 text-emerald-100'
                          : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {alwaysInteractive ? 'ĐANG BẬT' : 'Click-through'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              STEP 2 — STUDIO FRAME GALLERY (20 THEMES + LIVE PREVIEW!)
              =============================================================== */}
          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full min-h-[470px]">
              {/* Left 7 cols: Category tabs + Artwork Cards */}
              <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: 'all' as const, label: 'Tất cả (20)' },
                        { id: 'chibi_studio' as const, label: '🦊 Chibi Studio (4)' },
                        { id: 'art_atmosphere' as const, label: '🎨 Nghệ thuật & Lo-Fi (8)' },
                        { id: 'minimal_hud' as const, label: '✨ Tối giản & HUD (8)' },
                      ]
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCatFilter(cat.id)}
                        className={`px-3 py-1.5 rounded-xl text-[11.5px] font-medium border transition-all cursor-pointer ${
                          catFilter === cat.id
                            ? 'bg-indigo-500/28 border-indigo-400/60 text-white'
                            : 'bg-white/[0.04] border-white/[0.08] text-slate-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 overflow-y-auto pr-1 max-h-[455px]">
                  {visibleThemes.map((t) => {
                    const selected = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id)}
                        className={`group relative rounded-2xl overflow-hidden text-left border transition-all cursor-pointer min-h-[142px] flex flex-col justify-end p-2.5 ${
                          selected
                            ? 'border-indigo-300 ring-2 ring-indigo-400/55 shadow-lg shadow-indigo-500/20'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                        style={{ backgroundColor: '#111626' }}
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
                              background: `radial-gradient(circle at 25% 20%, ${t.accentSoft}, transparent 60%), linear-gradient(155deg, #171d32 0%, #0b0f1c 100%)`,
                            }}
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#070b15]/95 via-[#070b15]/40 to-transparent" />

                        <span className="absolute top-2 left-2 z-10 text-[9px] px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm border border-white/10 text-slate-200 font-medium">
                          {t.tag}
                        </span>
                        {selected && (
                          <span className="absolute top-2 right-2 z-10 w-5 h-5 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow-md">
                            <Check className="w-3 h-3" />
                          </span>
                        )}

                        <div className="relative z-10">
                          <div className="text-[12px] font-semibold text-white leading-tight truncate">
                            {t.name}
                          </div>
                          <div className="text-[10px] text-slate-300/85 line-clamp-1 mt-0.5">
                            {t.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right 5 cols: Live Preview of Selected Studio Frame */}
              <div className="lg:col-span-5 rounded-2xl bg-[#0e1322] border border-white/[0.08] p-4 flex flex-col items-center justify-between gap-3">
                <div className="w-full flex items-center justify-between text-[11.5px]">
                  <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Xem trước: {selectedThemeMeta.name}</span>
                  </span>
                  <span className="text-[10.5px] text-slate-400">
                    {displayLayout === 'companion_panel' ? 'Bảng 1/2 màn hình' : 'Thẻ Widget'}
                  </span>
                </div>

                {/* Live rendered FrameChrome preview */}
                <div className="flex-1 w-full flex items-center justify-center">
                  {displayLayout === 'companion_panel' ? (
                    <div style={{ width: 292, height: 396 }} className="pointer-events-none">
                      <FrameChrome
                        label="vocab-overlay"
                        theme={theme}
                        colorScheme="dark"
                        displayLayout="companion_panel"
                        opacity={0.94}
                        borderOpacity={0}
                        interactive={false}
                        positionLocked={true}
                        previewOnly={true}
                      >
                        <div className="flex flex-col h-full justify-between p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-black/55 border border-white/15 text-slate-100 font-semibold">
                              IELTS FLOW · 1/2 Trái
                            </span>
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-black/55 border border-white/15 text-amber-200">
                              ⚡ Quiz
                            </span>
                          </div>

                          <div className="rounded-[18px] bg-[#0a0f1d]/80 border border-white/14 p-3.5 flex flex-col gap-2">
                            <div className="flex items-center justify-between">
                              <span
                                className="text-[9.5px] font-semibold px-2 py-0.5 rounded-full"
                                style={{
                                  backgroundColor: selectedThemeMeta.accentSoft,
                                  color: selectedThemeMeta.accentHex,
                                }}
                              >
                                adj · B2 · Academic
                              </span>
                              <span className="inline-flex items-center gap-1 text-[9.5px] text-sky-300">
                                <Volume2 className="w-3 h-3" /> UK · US
                              </span>
                            </div>
                            <div>
                              <div className="text-[20px] font-bold text-white leading-tight">
                                Substantial
                              </div>
                              <div className={`font-ipa text-[11.5px] ${selectedThemeMeta.ipaClass}`}>
                                /səbˈstæn.ʃəl/
                              </div>
                            </div>
                            <div className={`text-[13.5px] font-semibold ${selectedThemeMeta.meaningClass}`}>
                              Đáng kể, lớn lao, quan trọng
                            </div>
                            <div className="text-[10.5px] text-slate-300 bg-white/[0.05] rounded-xl px-2.5 py-1.5 flex flex-col gap-0.5">
                              <span className="italic">
                                “There has been a substantial increase in renewable energy investment.”
                              </span>
                              <span className="text-[9.5px] text-slate-400">
                                → Đã có sự gia tăng đáng kể trong đầu tư năng lượng tái tạo.
                              </span>
                            </div>
                            <div className="h-[3px] w-full rounded-full bg-white/10 overflow-hidden mt-0.5">
                              <div
                                className="h-full w-[58%] rounded-full"
                                style={{ backgroundColor: selectedThemeMeta.accentHex }}
                              />
                            </div>
                          </div>
                        </div>
                      </FrameChrome>
                    </div>
                  ) : (
                    <div style={{ width: 356, height: 210 }} className="pointer-events-none">
                      <FrameChrome
                        label="vocab-overlay"
                        theme={theme}
                        colorScheme="dark"
                        displayLayout="widget"
                        opacity={0.94}
                        borderOpacity={0}
                        interactive={false}
                        positionLocked={true}
                        previewOnly={true}
                        progressPct={58}
                      >
                        <div className="flex flex-col justify-between h-full text-left">
                          <div>
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-[17px] font-bold text-white">Substantial</span>
                              <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-indigo-400/20 text-indigo-200">
                                adj
                              </span>
                            </div>
                            <div className={`font-ipa text-[12px] mt-0.5 ${selectedThemeMeta.ipaClass}`}>
                              /səbˈstæn.ʃəl/
                            </div>
                            <div className={`text-[13.5px] font-medium mt-1 ${selectedThemeMeta.meaningClass}`}>
                              Đáng kể, lớn lao, quan trọng
                            </div>
                          </div>
                          <div className="text-[11px] italic text-slate-300 line-clamp-2">
                            There has been a substantial increase in renewable energy investment.
                          </div>
                        </div>
                      </FrameChrome>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-400 text-center">
                  Bạn có thể đổi nhanh giữa tất cả 20 mẫu khung bất cứ lúc nào ngay trên màn hình học!
                </p>
              </div>
            </div>
          )}

          {/* ===============================================================
              STEP 3 — LEARNING INTENSITY, FOCUS & SUMMARY LAUNCH
              =============================================================== */}
          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left 7 cols: Intensity, CEFR Ceiling & Content Focus */}
              <div className="lg:col-span-7 flex flex-col gap-3">
                <section className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] p-3.5 flex flex-col gap-2">
                  <div className="text-[13px] font-semibold text-white flex items-center gap-2">
                    <Zap className="w-4 h-4 text-amber-300" />
                    <span>Mục tiêu mỗi ngày (8 / 16 / 24 / Tự nhập tay)</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {INTENSITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setIntensity(opt.id);
                          setUseCustomDaily(false);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                          !useCustomDaily && intensity === opt.id
                            ? 'bg-indigo-500/22 border-indigo-400/60 text-white'
                            : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div>
                          <div className="text-[12.5px] font-semibold leading-tight">{opt.title}</div>
                          <span className="inline-block text-[9.5px] px-1.5 py-0.5 mt-1 rounded-full bg-white/10 text-indigo-200">
                            {opt.badge}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-slate-400 leading-snug">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                  <div
                    className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border transition-all ${
                      useCustomDaily
                        ? 'bg-emerald-500/15 border-emerald-400/55 text-white'
                        : 'bg-white/[0.025] border-white/[0.07] text-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setUseCustomDaily(true)}
                      className="text-left cursor-pointer"
                    >
                      <div className="text-[12px] font-semibold">Tự nhập tay số từ mới / ngày</div>
                      <div className="text-[10px] text-slate-400">
                        Nhập bất kỳ từ 1–100 từ/ngày (đúng 3 lần trắc nghiệm mới tính Đã nhớ).
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={customDailyInput}
                        onFocus={() => setUseCustomDaily(true)}
                        onChange={(e) => {
                          setUseCustomDaily(true);
                          setCustomDailyInput(e.target.value);
                        }}
                        className="w-16 px-2 py-1 rounded-lg bg-[#090d16] border border-white/15 text-center font-mono-num text-[12.5px] text-white outline-none focus:border-emerald-400"
                      />
                      <span className="text-[11px] text-slate-400">từ/ngày</span>
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] p-3.5 flex flex-col gap-2">
                  <div className="text-[13px] font-semibold text-white">
                    Giới hạn trình độ CEFR (Tránh từ quá khó)
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'B2',
                          title: 'B2 quay đầu (A1–B2)',
                          desc: 'Khuyên dùng · 2,569 từ & cụm thiết yếu, bỏ C1/C2.',
                        },
                        {
                          id: 'B1',
                          title: 'B1 quay đầu (A1–B1)',
                          desc: '950 từ nền tảng giao tiếp & cơ bản.',
                        },
                        {
                          id: null,
                          title: 'Tất cả đến C2',
                          desc: 'Toàn bộ 4,197 mục học thuật nâng cao.',
                        },
                      ] as Array<{ id: string | null; title: string; desc: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id ?? 'all'}
                        type="button"
                        onClick={() => setMaxCefrLevel(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          maxCefrLevel === opt.id
                            ? 'bg-sky-500/20 border-sky-400/60 text-white'
                            : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="text-[12px] font-semibold leading-snug">{opt.title}</div>
                        <p className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="rounded-2xl bg-[#111625]/90 border border-white/[0.08] p-4 flex flex-col gap-2.5">
                  <div className="text-[13.5px] font-semibold text-white">
                    Trọng tâm nội dung học
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {FOCUS_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setContentFocus(opt.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          contentFocus === opt.id
                            ? 'bg-emerald-500/18 border-emerald-400/55 text-white'
                            : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="text-[12px] font-semibold leading-snug">{opt.title}</div>
                        <p className="text-[10.5px] text-slate-400 mt-1 leading-snug">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                </section>
              </div>

              {/* Right 5 cols: Configuration Summary Card */}
              <div className="lg:col-span-5 rounded-2xl bg-[#111625]/90 border border-indigo-400/30 p-5 flex flex-col justify-between gap-4 shadow-xl">
                <div className="flex flex-col gap-3.5">
                  <div className="text-[14.5px] font-bold text-white">
                    Tóm tắt cấu hình của bạn
                  </div>

                  <div className="relative h-[118px] rounded-xl overflow-hidden border border-white/12">
                    {selectedThemeMeta.artwork ? (
                      <img
                        src={selectedThemeMeta.artwork}
                        alt={selectedThemeMeta.name}
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <div
                        className="w-full h-full"
                        style={{
                          background: `radial-gradient(circle at 25% 25%, ${selectedThemeMeta.accentSoft}, transparent 65%), linear-gradient(145deg, #171f36 0%, #0b0f1d 100%)`,
                        }}
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#090d1a]/92 via-transparent to-transparent" />
                    <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-white truncate">
                        {selectedThemeMeta.name}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/15 text-white shrink-0">
                        {selectedThemeMeta.tag}
                      </span>
                    </div>
                  </div>

                  <dl className="flex flex-col gap-1.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2 py-1 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Mẫu khung</dt>
                      <dd className="text-indigo-200 font-semibold text-right">
                        {selectedThemeMeta.name}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Màn hình đích</dt>
                      <dd className="text-white font-medium text-right">
                        {selectedMonitor ? selectedMonitor.friendlyName : 'Màn hình chính'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Vùng hiển thị</dt>
                      <dd className="text-emerald-300 font-semibold text-right">
                        {regionVietnamese}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Bố cục</dt>
                      <dd className="text-sky-200 font-medium text-right">
                        {displayLayout === 'companion_panel'
                          ? 'Bảng học Companion'
                          : 'Thẻ nổi Widget'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Thao tác chuột</dt>
                      <dd className="text-white font-medium text-right">
                        {alwaysInteractive
                          ? 'Luôn bấm trực tiếp (Không cướp focus)'
                          : 'Click-through (Nhấn Alt+1 khi cần)'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Trình độ CEFR</dt>
                      <dd className="text-sky-300 font-semibold text-right">
                        {maxCefrLevel === 'B2'
                          ? 'B2 quay đầu (A1–B2)'
                          : maxCefrLevel === 'B1'
                            ? 'B1 quay đầu (A1–B1)'
                            : 'Tất cả đến C2'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1 border-b border-white/[0.06]">
                      <dt className="text-slate-400">Mục tiêu & Ghi nhớ</dt>
                      <dd className="text-emerald-300 font-semibold text-right">
                        {selectedDailyGoal} từ/ngày · Đúng 3/3 = Đã nhớ
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1">
                      <dt className="text-slate-400">Phát âm & Phím tắt</dt>
                      <dd className="font-mono text-indigo-200 text-right">
                        Tự đọc · {settings.hotkeyReplayAudio || 'Alt+3'} đọc lại · {settings.hotkeyQuickHide} ẩn
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleComplete({ closeWizard: true })}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-500 to-sky-500 hover:from-indigo-400 hover:to-sky-400 text-white text-[13.5px] font-bold shadow-lg shadow-indigo-500/25 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Rocket className="w-4 h-4" />
                    <span>{submitting ? 'Đang khởi chạy...' : 'Hoàn tất & Bắt đầu học ngay'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      void handleComplete({ closeWizard: false, openPlacement: true })
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-slate-200 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Compass className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Lưu & Làm bài kiểm tra trình độ (Placement Test)</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Bottom Wizard Footer Navigation */}
      <footer className="shrink-0 px-7 py-3.5 border-t border-white/[0.07] bg-[#0c101b]/90 flex items-center justify-between">
        <div>
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-[12.5px] font-medium cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại</span>
            </button>
          ) : (
            <span className="text-[11.5px] text-slate-500">
              Bạn luôn có thể mở lại Thiết lập này từ khay hệ thống hoặc Control Center.
            </span>
          )}
        </div>

        <div>
          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => (prev === 1 ? 2 : 3))}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[13px] font-semibold shadow-md shadow-indigo-500/20 cursor-pointer"
            >
              <span>Tiếp theo: {step === 1 ? 'Chọn mẫu khung' : 'Mục tiêu học'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleComplete({ closeWizard: true })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[13px] font-bold shadow-md shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
            >
              <Rocket className="w-4 h-4" />
              <span>Bắt đầu học ngay</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};
