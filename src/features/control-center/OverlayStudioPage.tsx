import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Keyboard,
  LayoutPanelLeft,
  Lock,
  Monitor,
  Moon,
  MousePointerClick,
  Sliders,
  Sun,
  Unlock,
} from 'lucide-react';
import type {
  AnchorCorner,
  ColorScheme,
  DisplayLayout,
  MonitorInfoDto,
  ScreenRegion,
  StudioSettingsPatch,
  UiSyncPayload,
  VocabDisplayMode,
} from '../../lib/types';
import { listMonitors, updateStudioSettings } from '../../lib/ipc';
import { FrameChrome } from '../overlays/FrameChrome';
import {
  isStudioArtworkTheme,
  THEME_CATALOG,
  THEME_MAP,
  type ThemeCategory,
} from '../overlays/themeRegistry';

const ANCHORS: Array<{ id: AnchorCorner; label: string }> = [
  { id: 'top_left', label: 'Trên Trái' },
  { id: 'top_right', label: 'Trên Phải' },
  { id: 'bottom_left', label: 'Dưới Trái' },
  { id: 'bottom_right', label: 'Dưới Phải' },
];

interface OverlayStudioPageProps {
  syncState: UiSyncPayload;
}

export const OverlayStudioPage: React.FC<OverlayStudioPageProps> = ({ syncState }) => {
  const { settings, currentWord, reviewPreview, hotkeyWarnings } = syncState;

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [monitors, setMonitors] = useState<MonitorInfoDto[]>([]);
  const [themeCat, setThemeCat] = useState<'all' | ThemeCategory>('all');

  useEffect(() => {
    void listMonitors()
      .then(setMonitors)
      .catch(() => {});
  }, []);

  const themeMeta = THEME_MAP[settings.theme] ?? THEME_MAP.spirit_fox_studio;
  const filteredThemes =
    themeCat === 'all'
      ? THEME_CATALOG
      : THEME_CATALOG.filter((item) => item.category === themeCat);

  // Local draft fields with dirty tracking so ambient word rotation NEVER wipes in-progress edits!
  const [opacityDraft, setOpacityDraft] = useState(Math.round(settings.opacity * 100));
  const [borderOpacityDraft, setBorderOpacityDraft] = useState(
    Math.round((settings.borderOpacity ?? 0) * 100),
  );
  const [widthDraft, setWidthDraft] = useState(Math.round(settings.vocabOverlay.width));
  const [heightDraft, setHeightDraft] = useState(Math.round(settings.vocabOverlay.height));
  const opacityTimerRef = useRef<number | null>(null);
  const borderTimerRef = useRef<number | null>(null);
  const sizeTimerRef = useRef<number | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [revMinDirty, setRevMinDirty] = useState(false);

  const [hkInteractive, setHkInteractive] = useState(settings.hotkeyInteractive);
  const [hkQuickHide, setHkQuickHide] = useState(settings.hotkeyQuickHide);
  const [hkReplayAudio, setHkReplayAudio] = useState(settings.hotkeyReplayAudio || 'Alt+3');
  const [hkQuickDict, setHkQuickDict] = useState(settings.hotkeyQuickDict);
  const [rotSec, setRotSec] = useState(settings.rotationIntervalSec);
  const [revMin, setRevMin] = useState<string>(
    settings.reviewIntervalMin !== null ? String(settings.reviewIntervalMin) : '',
  );
  const [autoHideSec, setAutoHideSec] = useState(settings.reviewAutoHideSec);
  const [interactiveSec, setInteractiveSec] = useState(settings.interactiveTimeoutSec);
  const [idleSec, setIdleSec] = useState(settings.idleThresholdSec);
  const [snoozeMin, setSnoozeMin] = useState(settings.snoozeMinutes);

  useEffect(() => {
    setOpacityDraft(Math.round(settings.opacity * 100));
  }, [settings.opacity]);

  useEffect(() => {
    setBorderOpacityDraft(Math.round((settings.borderOpacity ?? 0) * 100));
  }, [settings.borderOpacity]);

  useEffect(() => {
    setWidthDraft(Math.round(settings.vocabOverlay.width));
    setHeightDraft(Math.round(settings.vocabOverlay.height));
  }, [settings.vocabOverlay.width, settings.vocabOverlay.height]);

  useEffect(() => {
    if (formDirty) return;
    setHkInteractive(settings.hotkeyInteractive);
    setHkQuickHide(settings.hotkeyQuickHide);
    setHkReplayAudio(settings.hotkeyReplayAudio || 'Alt+3');
    setHkQuickDict(settings.hotkeyQuickDict);
    setRotSec(settings.rotationIntervalSec);
    setRevMin(settings.reviewIntervalMin !== null ? String(settings.reviewIntervalMin) : '');
    setAutoHideSec(settings.reviewAutoHideSec);
    setInteractiveSec(settings.interactiveTimeoutSec);
    setIdleSec(settings.idleThresholdSec);
    setSnoozeMin(settings.snoozeMinutes);
  }, [
    formDirty,
    settings.hotkeyInteractive,
    settings.hotkeyQuickHide,
    settings.hotkeyReplayAudio,
    settings.hotkeyQuickDict,
    settings.rotationIntervalSec,
    settings.reviewIntervalMin,
    settings.reviewAutoHideSec,
    settings.interactiveTimeoutSec,
    settings.idleThresholdSec,
    settings.snoozeMinutes,
  ]);

  useEffect(() => {
    return () => {
      if (opacityTimerRef.current !== null) {
        window.clearTimeout(opacityTimerRef.current);
      }
      if (borderTimerRef.current !== null) {
        window.clearTimeout(borderTimerRef.current);
      }
      if (sizeTimerRef.current !== null) {
        window.clearTimeout(sizeTimerRef.current);
      }
    };
  }, []);

  const applyPatch = async (patch: StudioSettingsPatch, toastMsg?: string) => {
    setSaving(true);
    try {
      await updateStudioSettings(patch);
      if (toastMsg) {
        setSavedToast(toastMsg);
        window.setTimeout(() => setSavedToast(null), 2200);
      }
    } catch (err) {
      setSavedToast(`Lỗi: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-indigo-400" />
            <span>Overlay Studio</span>
          </h1>
          <p className="text-[12.5px] text-slate-400 mt-0.5">
            Tùy chỉnh giao diện, vị trí, độ trong suốt, chu kỳ học và phím tắt với live preview ngay lập tức.
          </p>
        </div>
        {savedToast && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[12px]">
            <Check className="w-3.5 h-3.5" />
            <span>{savedToast}</span>
          </div>
        )}
      </div>

      {/* Live Preview Stage */}
      <div className="rounded-2xl border border-white/[0.09] overflow-hidden shadow-2xl">
        <div className="px-4 py-2 bg-[#141827] border-b border-white/[0.07] flex items-center justify-between text-[11.5px] text-slate-400">
          <span>Live Preview — 1 khung duy nhất (tự chuyển sang Trắc nghiệm khi đến lượt)</span>
          <span className="font-mono text-slate-300">
            Nền thẻ: {opacityDraft}% · Viền: {borderOpacityDraft === 0 ? 'Trong suốt 100%' : `${borderOpacityDraft}%`} · Cỡ: {widthDraft}×{heightDraft}px
          </span>
        </div>

        <div
          className={`relative min-h-[290px] p-5 flex flex-wrap items-center justify-between gap-6 ${
            settings.colorScheme === 'light'
              ? 'bg-gradient-to-br from-slate-200 via-sky-100 to-indigo-200'
              : 'bg-[radial-gradient(ellipse_at_top_left,_rgba(99,102,241,0.3),_transparent_50%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.24),_transparent_50%),linear-gradient(135deg,#0d111d_0%,#141b2d_100%)]'
          }`}
        >
          {/* Preview State 1: Passive Vocabulary */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-400">
              Trạng thái 1 · Học từ vựng ({ANCHORS.find((a) => a.id === settings.vocabOverlay.anchor)?.label})
            </span>
            <div
              style={{
                width:
                  settings.displayLayout === 'companion_panel'
                    ? 290
                    : Math.min(430, Math.max(270, widthDraft)),
                height:
                  settings.displayLayout === 'companion_panel'
                    ? 365
                    : Math.min(245, Math.max(150, heightDraft)),
              }}
              className="pointer-events-none"
            >
              <FrameChrome
                label="vocab-overlay"
                theme={settings.theme}
                colorScheme={settings.colorScheme}
                displayLayout={settings.displayLayout}
                alwaysInteractive={settings.alwaysInteractive}
                opacity={opacityDraft / 100}
                borderOpacity={borderOpacityDraft / 100}
                interactive={false}
                positionLocked={true}
                previewOnly={true}
                mascotMood="idle"
                hudTag={`IELTS // ${currentWord.cefrRef || 'B2'}`}
                collocationBadge={currentWord.collocation || undefined}
                progressPct={58}
              >
                <div
                  className={`flex flex-col justify-between h-full ${
                    settings.displayLayout === 'companion_panel' ? 'p-3.5 justify-end' : ''
                  } ${settings.theme === 'frosted_cloud' && settings.displayLayout !== 'companion_panel' ? 'text-center items-center' : 'text-left'}`}
                >
                  <div
                    className={
                      settings.displayLayout === 'companion_panel'
                        ? 'rounded-2xl bg-[#0a0f1d]/80 border border-white/12 p-3 flex flex-col gap-1'
                        : ''
                    }
                  >
                    <div
                      className={`flex items-baseline gap-1.5 flex-wrap ${
                        settings.theme === 'frosted_cloud' && settings.displayLayout !== 'companion_panel'
                          ? 'justify-center'
                          : ''
                      }`}
                    >
                      <span
                        className={`text-[16px] font-semibold ${
                          settings.colorScheme === 'light' && !isStudioArtworkTheme(settings.theme)
                            ? 'text-slate-900'
                            : 'text-slate-50'
                        }`}
                      >
                        {currentWord.lemma}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-400/18 text-indigo-200 shrink-0">
                        {currentWord.pos}
                      </span>
                    </div>
                    {settings.vocabMode !== 'micro' && currentWord.ipaUk && (
                      <div className={`text-[11px] font-ipa mt-0.5 ${themeMeta.ipaClass}`}>
                        {currentWord.ipaUk}
                      </div>
                    )}
                    <div className={`text-[13px] font-medium mt-0.5 line-clamp-1 ${themeMeta.meaningClass}`}>
                      {currentWord.meaningVi}
                    </div>
                    {settings.vocabMode !== 'micro' && currentWord.exampleEn && (
                      <div className="mt-0.5 flex flex-col gap-0.5">
                        <div className="text-[11px] text-slate-200/90 italic line-clamp-1">
                          {currentWord.exampleEn}
                        </div>
                        {currentWord.exampleVi && (
                          <div className="text-[10px] text-slate-400 line-clamp-1">
                            → {currentWord.exampleVi}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </FrameChrome>
            </div>
          </div>

          {/* Preview State 2: In-place Active Recall Quiz */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-400">
              Trạng thái 2 · Tự chuyển Trắc nghiệm (cùng 1 khung)
            </span>
            <div
              style={{
                width: settings.displayLayout === 'companion_panel' ? 290 : 390,
                height: settings.displayLayout === 'companion_panel' ? 365 : 245,
              }}
              className="pointer-events-none"
            >
              <FrameChrome
                label="vocab-overlay"
                theme={settings.theme}
                colorScheme={settings.colorScheme}
                displayLayout={settings.displayLayout}
                alwaysInteractive={settings.alwaysInteractive}
                opacity={opacityDraft / 100}
                borderOpacity={borderOpacityDraft / 100}
                interactive={false}
                positionLocked={true}
                previewOnly={true}
                mascotMood="curious"
                hudTag="ACTIVE RECALL"
              >
                <div
                  className={`flex flex-col justify-between h-full text-left ${
                    settings.displayLayout === 'companion_panel' ? 'p-3.5 justify-end' : ''
                  }`}
                >
                  <div
                    className={
                      settings.displayLayout === 'companion_panel'
                        ? 'rounded-2xl bg-[#0a0f1d]/82 border border-white/12 p-3 flex flex-col gap-1.5'
                        : 'flex flex-col justify-between h-full'
                    }
                  >
                    <div>
                      <div className="text-[9.5px] uppercase tracking-wider text-sky-300 font-semibold">
                        {reviewPreview.questionTypeLabel}
                      </div>
                      <div
                        className={`text-[13.5px] font-semibold mt-0.5 line-clamp-2 ${
                          settings.colorScheme === 'light' && !isStudioArtworkTheme(settings.theme)
                            ? 'text-slate-900'
                            : 'text-slate-50'
                        }`}
                      >
                        {reviewPreview.prompt}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 mt-1">
                      {reviewPreview.options.slice(0, 3).map((opt, idx) => (
                        <div
                          key={opt.index}
                          className="px-2.5 py-1 rounded-xl bg-white/[0.08] text-[11px] text-slate-100 truncate"
                        >
                          <span className="text-sky-300 font-mono mr-1.5">
                            {String.fromCharCode(65 + idx)}
                          </span>
                          {opt.label}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </FrameChrome>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Monitor, Half-Screen Region & Direct Interaction Panel */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-[14px] font-semibold text-white flex items-center gap-2">
            <Monitor className="w-4 h-4 text-emerald-400" />
            <span>Màn hình đích, Vùng 1/2 màn phụ & Quyền thao tác chuột</span>
          </h2>
          <span className="text-[11px] text-slate-400">
            Tận dụng màn hình phụ không dùng mà không vướng màn hình làm việc chính
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Target Monitor */}
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-slate-300 font-medium">Màn hình hiển thị</span>
            <select
              value={settings.vocabOverlay.monitorId ?? ''}
              onChange={(e) =>
                void applyPatch(
                  { vocabMonitorId: e.target.value },
                  'Đã chuyển màn hình hiển thị',
                )
              }
              className="px-3 py-2 rounded-xl bg-[#0b0e18] border border-white/10 text-[12px] text-slate-100 outline-none focus:border-indigo-400"
            >
              <option value="">Tự động (Màn hình chính)</option>
              {monitors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.friendlyName} — {m.positionLabel}
                </option>
              ))}
            </select>
          </label>

          {/* Screen Region */}
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-slate-300 font-medium">Vùng màn hình</span>
            <select
              value={settings.vocabOverlay.region}
              onChange={(e) =>
                void applyPatch(
                  { vocabRegion: e.target.value as ScreenRegion },
                  'Đã cập nhật vùng hiển thị',
                )
              }
              className="px-3 py-2 rounded-xl bg-[#0b0e18] border border-white/10 text-[12px] text-slate-100 outline-none focus:border-indigo-400"
            >
              <option value="left_half">Chỉ 1/2 Bên Trái (Khuyên dùng cho màn phụ)</option>
              <option value="full">Toàn màn hình</option>
              <option value="right_half">Chỉ 1/2 Bên Phải</option>
            </select>
          </label>

          {/* Display Layout */}
          <div className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-slate-300 font-medium flex items-center gap-1">
              <LayoutPanelLeft className="w-3.5 h-3.5 text-sky-300" />
              <span>Bố cục hiển thị</span>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'companion_panel' as DisplayLayout, label: 'Companion' },
                  { id: 'widget' as DisplayLayout, label: 'Widget nhỏ' },
                ]
              ).map((lay) => (
                <button
                  key={lay.id}
                  type="button"
                  onClick={() =>
                    void applyPatch(
                      { displayLayout: lay.id },
                      lay.id === 'companion_panel'
                        ? 'Đã bật Bảng học Companion'
                        : 'Đã chuyển về Thẻ nổi Widget',
                    )
                  }
                  className={`py-2 px-2 rounded-xl border text-[11.5px] font-medium cursor-pointer transition-all ${
                    settings.displayLayout === lay.id
                      ? 'bg-indigo-500/25 border-indigo-400/60 text-white'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-white'
                  }`}
                >
                  {lay.label}
                </button>
              ))}
            </div>
          </div>

          {/* Always Interactive Permission */}
          <div className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-slate-300 font-medium flex items-center gap-1">
              <MousePointerClick className="w-3.5 h-3.5 text-amber-300" />
              <span>Thao tác chuột trực tiếp</span>
            </span>
            <button
              type="button"
              onClick={() =>
                void applyPatch(
                  { alwaysInteractive: !settings.alwaysInteractive },
                  !settings.alwaysInteractive
                    ? 'Đã bật thao tác chuột trực tiếp (không cần Alt+1)'
                    : 'Đã chuyển về Click-through (dùng Alt+1 khi cần)',
                )
              }
              className={`py-2 px-3 rounded-xl border text-[11.5px] font-semibold flex items-center justify-between cursor-pointer transition-all ${
                settings.alwaysInteractive
                  ? 'bg-emerald-500/22 border-emerald-400/55 text-emerald-100'
                  : 'bg-white/[0.04] border-white/[0.08] text-slate-300 hover:bg-white/[0.08]'
              }`}
            >
              <span>{settings.alwaysInteractive ? 'Luôn bấm được' : 'Click-through'}</span>
              <span className="text-[10px] opacity-80">
                {settings.alwaysInteractive ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* 20 Studio Frame Theme Visual Gallery */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-[14px] font-semibold text-white">
              Bộ sưu tập 20 mẫu khung Studio & Chibi
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-0.5">
              12 mẫu minh họa Studio mới siêu sắc nét + 8 mẫu tối giản cổ điển
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'all' as const, label: 'Tất cả (20)' },
                { id: 'chibi_studio' as const, label: '🦊 Chibi (4)' },
                { id: 'art_atmosphere' as const, label: '🎨 Nghệ thuật (8)' },
                { id: 'minimal_hud' as const, label: '✨ Tối giản (8)' },
              ]
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setThemeCat(cat.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium border cursor-pointer transition-all ${
                  themeCat === cat.id
                    ? 'bg-indigo-500/25 border-indigo-400/55 text-white'
                    : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            ))}

            {(['dark', 'light'] as ColorScheme[]).map((scheme) => (
              <button
                key={scheme}
                type="button"
                onClick={() => void applyPatch({ colorScheme: scheme }, 'Đã đổi chế độ màu')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] border cursor-pointer ${
                  settings.colorScheme === scheme
                    ? 'bg-indigo-500/25 border-indigo-400/50 text-white'
                    : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-white'
                }`}
              >
                {scheme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span>{scheme === 'dark' ? 'Dark' : 'Light'}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {filteredThemes.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={saving}
                onClick={() => void applyPatch({ theme: t.id }, `Đã áp dụng ${t.name}`)}
                className={`group relative rounded-2xl overflow-hidden border text-left transition-all cursor-pointer min-h-[146px] flex flex-col justify-end p-3 ${
                  active
                    ? 'border-indigo-300 ring-2 ring-indigo-400/50 shadow-lg shadow-indigo-500/20'
                    : 'border-white/[0.09] hover:border-white/30'
                }`}
                style={{ backgroundColor: '#101524' }}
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
                      background: `radial-gradient(circle at 25% 20%, ${t.accentSoft}, transparent 60%), linear-gradient(155deg, #171e34 0%, #0b0f1c 100%)`,
                    }}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#080c18]/95 via-[#080c18]/45 to-transparent" />

                <span className="absolute top-2.5 left-2.5 z-10 text-[9.5px] px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm border border-white/10 text-indigo-100 font-medium">
                  {t.tag}
                </span>

                {active && (
                  <span className="absolute top-2.5 right-2.5 z-10 w-5 h-5 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow">
                    <Check className="w-3 h-3" />
                  </span>
                )}

                <div className="relative z-10">
                  <div className="text-[12.5px] font-semibold text-white leading-tight truncate">
                    {t.name}
                  </div>
                  <p className="text-[10.5px] text-slate-300/90 mt-0.5 line-clamp-2 leading-snug">
                    {t.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Appearance, Position & Timing Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Opacity, Display Mode & Position */}
        <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-4">
          <h2 className="text-[14px] font-semibold text-white">Hiển thị & Vị trí</h2>

          {/* Card Surface Opacity + Border Transparency (independent controls!) */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-300">Độ rõ nền thẻ</span>
                <span className="font-mono-num text-indigo-300">{opacityDraft}%</span>
              </div>
              <input
                type="range"
                min={35}
                max={100}
                step={1}
                value={opacityDraft}
                onChange={(e) => {
                  const nextPct = Number(e.target.value);
                  setOpacityDraft(nextPct);
                  if (opacityTimerRef.current !== null) {
                    window.clearTimeout(opacityTimerRef.current);
                  }
                  opacityTimerRef.current = window.setTimeout(() => {
                    opacityTimerRef.current = null;
                    void applyPatch({ opacity: nextPct / 100 });
                  }, 150);
                }}
                className="w-full accent-indigo-500 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-300">Độ rõ viền (0% = ẩn viền)</span>
                <span className="font-mono-num text-emerald-300">
                  {borderOpacityDraft === 0 ? '0% (Ẩn)' : `${borderOpacityDraft}%`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={borderOpacityDraft}
                onChange={(e) => {
                  const nextPct = Number(e.target.value);
                  setBorderOpacityDraft(nextPct);
                  if (borderTimerRef.current !== null) {
                    window.clearTimeout(borderTimerRef.current);
                  }
                  borderTimerRef.current = window.setTimeout(() => {
                    borderTimerRef.current = null;
                    void applyPatch({ borderOpacity: nextPct / 100 });
                  }, 150);
                }}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Direct Width & Height Sliders */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-300">Chiều rộng</span>
                <span className="font-mono-num text-sky-300">{widthDraft} px</span>
              </div>
              <input
                type="range"
                min={220}
                max={720}
                step={4}
                value={widthDraft}
                onChange={(e) => {
                  const nw = Number(e.target.value);
                  setWidthDraft(nw);
                  if (sizeTimerRef.current !== null) window.clearTimeout(sizeTimerRef.current);
                  sizeTimerRef.current = window.setTimeout(() => {
                    sizeTimerRef.current = null;
                    void applyPatch({ vocabWidth: nw, vocabHeight: heightDraft });
                  }, 140);
                }}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-300">Chiều cao</span>
                <span className="font-mono-num text-sky-300">{heightDraft} px</span>
              </div>
              <input
                type="range"
                min={110}
                max={520}
                step={4}
                value={heightDraft}
                onChange={(e) => {
                  const nh = Number(e.target.value);
                  setHeightDraft(nh);
                  if (sizeTimerRef.current !== null) window.clearTimeout(sizeTimerRef.current);
                  sizeTimerRef.current = window.setTimeout(() => {
                    sizeTimerRef.current = null;
                    void applyPatch({ vocabWidth: widthDraft, vocabHeight: nh });
                  }, 140);
                }}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Vocab Mode */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-slate-300">Mật độ thông tin Vocabulary Overlay</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'micro', label: 'Micro', sub: 'Từ + Nghĩa' },
                  { id: 'compact', label: 'Compact', sub: 'Từ + IPA + Ví dụ' },
                  { id: 'full', label: 'Full', sub: 'Đủ nút & Collocation' },
                ] as Array<{ id: VocabDisplayMode; label: string; sub: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void applyPatch({ vocabMode: m.id }, `Chế độ ${m.label}`)}
                  className={`p-2 rounded-xl border text-left cursor-pointer ${
                    settings.vocabMode === m.id
                      ? 'bg-indigo-500/22 border-indigo-400/50 text-white'
                      : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="text-[12px] font-semibold">{m.label}</div>
                  <div className="text-[10px] text-slate-400">{m.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Anchor & Visibility Controls */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-white">Vocab Overlay</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      void applyPatch({ vocabVisible: !settings.vocabOverlay.visible })
                    }
                    title={settings.vocabOverlay.visible ? 'Ẩn overlay' : 'Hiện overlay'}
                    className="p-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                  >
                    {settings.vocabOverlay.visible ? (
                      <Eye className="w-3.5 h-3.5 text-emerald-300" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void applyPatch({ vocabLocked: !settings.vocabOverlay.positionLocked })
                    }
                    title={settings.vocabOverlay.positionLocked ? 'Mở khóa vị trí' : 'Khóa vị trí'}
                    className="p-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                  >
                    {settings.vocabOverlay.positionLocked ? (
                      <Lock className="w-3.5 h-3.5 text-amber-300" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </div>
              </div>
              <select
                value={settings.vocabOverlay.anchor}
                onChange={(e) =>
                  void applyPatch(
                    { vocabAnchor: e.target.value as AnchorCorner },
                    'Đã đổi góc Vocab Overlay',
                  )
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#0b0e18] border border-white/10 text-[12px] text-slate-200 outline-none"
              >
                {ANCHORS.map((a) => (
                  <option key={a.id} value={a.id}>
                    Góc: {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-white">Review Overlay</span>
                <button
                  type="button"
                  onClick={() =>
                    void applyPatch({ reviewLocked: !settings.reviewOverlay.positionLocked })
                  }
                  title={settings.reviewOverlay.positionLocked ? 'Mở khóa vị trí' : 'Khóa vị trí'}
                  className="p-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                >
                  {settings.reviewOverlay.positionLocked ? (
                    <Lock className="w-3.5 h-3.5 text-amber-300" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              </div>
              <select
                value={settings.reviewOverlay.anchor}
                onChange={(e) =>
                  void applyPatch(
                    { reviewAnchor: e.target.value as AnchorCorner },
                    'Đã đổi góc Review Overlay',
                  )
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#0b0e18] border border-white/10 text-[12px] text-slate-200 outline-none"
              >
                {ANCHORS.map((a) => (
                  <option key={a.id} value={a.id}>
                    Góc: {a.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Cadence & Hotkeys */}
        <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-4">
          <h2 className="text-[14px] font-semibold text-white">Tần suất & Phím tắt toàn hệ thống</h2>

          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Đổi từ Vocab (giây)</span>
              <input
                type="number"
                min={15}
                max={1800}
                value={rotSec}
                onChange={(e) => {
                  setFormDirty(true);
                  setRotSec(Number(e.target.value));
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white outline-none focus:border-indigo-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Chu kỳ Review (phút · trống = theo Mod)</span>
              <input
                type="number"
                min={2}
                max={120}
                placeholder="Theo Mod (12p)"
                value={revMin}
                onChange={(e) => {
                  setFormDirty(true);
                  setRevMinDirty(true);
                  setRevMin(e.target.value);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white placeholder:text-slate-500 outline-none focus:border-indigo-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Tự ẩn Review sau (giây)</span>
              <input
                type="number"
                min={8}
                max={120}
                value={autoHideSec}
                onChange={(e) => {
                  setFormDirty(true);
                  setAutoHideSec(Number(e.target.value));
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white outline-none focus:border-indigo-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Ngưỡng Idle (giây)</span>
              <input
                type="number"
                min={30}
                max={600}
                value={idleSec}
                onChange={(e) => {
                  setFormDirty(true);
                  setIdleSec(Number(e.target.value));
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white outline-none focus:border-indigo-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Timeout Interactive (giây)</span>
              <input
                type="number"
                min={5}
                max={120}
                value={interactiveSec}
                onChange={(e) => {
                  setFormDirty(true);
                  setInteractiveSec(Number(e.target.value));
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white outline-none focus:border-indigo-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Hoãn Review / Snooze (phút)</span>
              <input
                type="number"
                min={5}
                max={120}
                value={snoozeMin}
                onChange={(e) => {
                  setFormDirty(true);
                  setSnoozeMin(Number(e.target.value));
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white outline-none focus:border-indigo-400"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-white/[0.06] flex flex-col gap-2.5">
            {/* Auto-Speak on Word Change + Default Accent */}
            <div className="flex items-center justify-between gap-2 flex-wrap p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07]">
              <button
                type="button"
                onClick={() =>
                  void applyPatch(
                    { autoSpeakOnWordChange: !settings.autoSpeakOnWordChange },
                    !settings.autoSpeakOnWordChange
                      ? 'Đã bật tự động đọc khi đổi từ'
                      : 'Đã tắt tự động đọc khi đổi từ',
                  )
                }
                className="flex items-center gap-2 text-[12px] font-medium text-white cursor-pointer"
              >
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    settings.autoSpeakOnWordChange
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                      : 'bg-white/10 text-slate-400'
                  }`}
                >
                  {settings.autoSpeakOnWordChange ? 'BẬT' : 'TẮT'}
                </span>
                <span>Tự động đọc phát âm mỗi khi đổi từ</span>
              </button>
              <div className="flex items-center gap-1">
                {(['uk', 'us'] as const).map((acc) => (
                  <button
                    key={acc}
                    type="button"
                    onClick={() =>
                      void applyPatch(
                        { autoSpeakAccent: acc },
                        `Đã đặt giọng tự đọc & Alt+3: ${acc.toUpperCase()}`,
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      settings.autoSpeakAccent === acc
                        ? 'bg-sky-500/25 border-sky-400/60 text-sky-100'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-white'
                    }`}
                  >
                    {acc.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[12px] text-slate-300 font-medium">
              <Keyboard className="w-3.5 h-3.5 text-indigo-400" />
              <span>Phím tắt toàn cục</span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Kéo thả & Đổi cỡ</span>
                <input
                  type="text"
                  value={hkInteractive}
                  onChange={(e) => {
                    setFormDirty(true);
                    setHkInteractive(e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white font-mono outline-none focus:border-indigo-400"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Ẩn / Hiện khung</span>
                <input
                  type="text"
                  value={hkQuickHide}
                  onChange={(e) => {
                    setFormDirty(true);
                    setHkQuickHide(e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white font-mono outline-none focus:border-indigo-400"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Đọc lại từ</span>
                <input
                  type="text"
                  value={hkReplayAudio}
                  onChange={(e) => {
                    setFormDirty(true);
                    setHkReplayAudio(e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white font-mono outline-none focus:border-indigo-400"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Tra từ nhanh</span>
                <input
                  type="text"
                  placeholder="Trống = tắt"
                  value={hkQuickDict}
                  onChange={(e) => {
                    setFormDirty(true);
                    setHkQuickDict(e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0a0d16] border border-white/10 text-white font-mono placeholder:text-slate-600 outline-none focus:border-indigo-400"
                />
              </label>
            </div>

            {hotkeyWarnings.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-200 text-[11.5px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>{hotkeyWarnings.join(' · ')}</div>
              </div>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={() => {
                const parsedRev =
                  revMinDirty && revMin.trim() !== '' && Number.isFinite(Number(revMin))
                    ? Number(revMin)
                    : undefined;
                setFormDirty(false);
                setRevMinDirty(false);
                void applyPatch(
                  {
                    rotationIntervalSec: rotSec,
                    ...(parsedRev !== undefined ? { reviewIntervalMin: parsedRev } : {}),
                    reviewAutoHideSec: autoHideSec,
                    interactiveTimeoutSec: interactiveSec,
                    idleThresholdSec: idleSec,
                    snoozeMinutes: snoozeMin,
                    hotkeyInteractive: hkInteractive,
                    hotkeyQuickHide: hkQuickHide,
                    hotkeyReplayAudio: hkReplayAudio,
                    hotkeyQuickDict: hkQuickDict,
                  },
                  'Đã lưu cấu hình tần suất & phím tắt',
                );
              }}
              className="mt-1 self-end px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12.5px] font-medium cursor-pointer"
            >
              Lưu tần suất & phím tắt
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
