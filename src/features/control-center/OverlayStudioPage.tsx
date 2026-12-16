import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Keyboard,
  Lock,
  Moon,
  Sliders,
  Sun,
  Unlock,
} from 'lucide-react';
import type {
  AnchorCorner,
  ColorScheme,
  FrameTheme,
  StudioSettingsPatch,
  UiSyncPayload,
  VocabDisplayMode,
} from '../../lib/types';
import { updateStudioSettings } from '../../lib/ipc';
import { FrameChrome } from '../overlays/FrameChrome';

const THEMES: Array<{
  id: FrameTheme;
  name: string;
  tag: string;
  desc: string;
}> = [
  { id: 'chibi_fox_bubble', name: 'Cáo Chibi & Bong bóng', tag: 'Mặc định', desc: 'Cáo tuyết 3 đuôi + bong bóng lời thoại mềm mại' },
  { id: 'chamfer_hud', name: 'Chamfered HUD Shard', tag: 'Non-Rect', desc: 'Khung vát góc 45° kiểu Sci-Fi tối giản' },
  { id: 'frosted_cloud', name: 'Frosted Cloud & Moon', tag: 'Non-Rect', desc: 'Đám mây kính mờ cùng trăng khuyết phát sáng' },
  { id: 'ribbon_bookmark', name: 'Ribbon Bookmark', tag: 'Non-Rect', desc: 'Dải ruy-băng cắt đuôi én gắn khuy vàng' },
  { id: 'obsidian_glass', name: 'Obsidian Glass', tag: 'Minimal', desc: 'Kính tối sang trọng theo ngôn ngữ Linear/Raycast' },
  { id: 'chibi_owl', name: 'Cú Chibi Học giả', tag: 'Chibi', desc: 'Bé cú đeo kính ngồi trên nóc thẻ từ vựng' },
  { id: 'dynamic_capsule', name: 'Dynamic Capsule', tag: 'Minimal', desc: 'Thanh viên thuốc mảnh hiện đại' },
  { id: 'cozy_chibi_cat', name: 'Mèo Chibi Ấm áp', tag: 'Chibi', desc: 'Mèo cam nằm gọn cạnh khung học bài' },
];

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
                width: Math.min(430, Math.max(270, widthDraft)),
                height: Math.min(245, Math.max(150, heightDraft)),
              }}
              className="pointer-events-none"
            >
              <FrameChrome
                label="vocab-overlay"
                theme={settings.theme}
                colorScheme={settings.colorScheme}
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
                <div className={`flex flex-col justify-between h-full ${settings.theme === 'frosted_cloud' ? 'text-center items-center' : 'text-left'}`}>
                  <div>
                    <div className={`flex items-baseline gap-1.5 flex-wrap ${settings.theme === 'frosted_cloud' ? 'justify-center' : ''}`}>
                      <span className={`text-[16px] font-semibold ${settings.colorScheme === 'light' ? 'text-slate-900' : 'text-slate-50'}`}>
                        {currentWord.lemma}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-400/18 text-indigo-200 shrink-0">
                        {currentWord.pos}
                      </span>
                    </div>
                    {settings.vocabMode !== 'micro' && currentWord.ipaUk && (
                      <div className="text-[11px] font-ipa text-sky-300/85 mt-0.5">
                        {currentWord.ipaUk}
                      </div>
                    )}
                    <div className="text-[13px] font-medium text-emerald-200/95 mt-0.5 line-clamp-1">
                      {currentWord.meaningVi}
                    </div>
                  </div>
                  {settings.vocabMode !== 'micro' && currentWord.exampleEn && (
                    <div className="text-[11px] text-slate-400 italic line-clamp-2">
                      {currentWord.exampleEn}
                    </div>
                  )}
                </div>
              </FrameChrome>
            </div>
          </div>

          {/* Preview State 2: In-place Active Recall Quiz */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-400">
              Trạng thái 2 · Tự chuyển Trắc nghiệm (cùng 1 khung)
            </span>
            <div style={{ width: 390, height: 245 }} className="pointer-events-none">
              <FrameChrome
                label="vocab-overlay"
                theme={settings.theme}
                colorScheme={settings.colorScheme}
                opacity={opacityDraft / 100}
                borderOpacity={borderOpacityDraft / 100}
                interactive={false}
                positionLocked={true}
                previewOnly={true}
                mascotMood="curious"
                hudTag="ACTIVE RECALL"
              >
                <div className="flex flex-col justify-between h-full text-left">
                  <div>
                    <div className="text-[9.5px] uppercase tracking-wider text-sky-300 font-semibold">
                      {reviewPreview.questionTypeLabel}
                    </div>
                    <div className={`text-[13.5px] font-semibold mt-0.5 line-clamp-2 ${settings.colorScheme === 'light' ? 'text-slate-900' : 'text-slate-50'}`}>
                      {reviewPreview.prompt}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 mt-1">
                    {reviewPreview.options.slice(0, 3).map((opt, idx) => (
                      <div
                        key={opt.index}
                        className="px-2.5 py-1 rounded-xl bg-white/[0.07] text-[11px] text-slate-100 truncate"
                      >
                        <span className="text-sky-300 font-mono mr-1.5">
                          {String.fromCharCode(65 + idx)}
                        </span>
                        {opt.label}
                      </div>
                    ))}
                  </div>
                </div>
              </FrameChrome>
            </div>
          </div>
        </div>
      </div>

      {/* 8 Frame Theme Selector */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-white">Chọn khung hiển thị (8 thiết kế)</h2>
          <div className="flex items-center gap-2">
            {(['dark', 'light'] as ColorScheme[]).map((scheme) => (
              <button
                key={scheme}
                type="button"
                onClick={() => void applyPatch({ colorScheme: scheme }, 'Đã đổi chế độ màu')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] border cursor-pointer ${
                  settings.colorScheme === scheme
                    ? 'bg-indigo-500/25 border-indigo-400/50 text-white'
                    : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-white'
                }`}
              >
                {scheme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span>{scheme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {THEMES.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={saving}
                onClick={() => void applyPatch({ theme: t.id }, `Đã áp dụng ${t.name}`)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-indigo-500/20 border-indigo-400/60 shadow-md shadow-indigo-500/10'
                    : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[12.5px] font-semibold text-white truncate">
                    {t.name}
                  </span>
                  <span className="text-[9.5px] px-1.5 py-0.5 rounded-md bg-white/[0.08] text-indigo-200 shrink-0">
                    {t.tag}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 leading-snug">{t.desc}</p>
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
            <div className="flex items-center gap-1.5 text-[12px] text-slate-300 font-medium">
              <Keyboard className="w-3.5 h-3.5 text-indigo-400" />
              <span>Phím tắt toàn cục</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-[12px]">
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
                <span className="text-slate-400">Tra từ nhanh (tùy chọn)</span>
                <input
                  type="text"
                  placeholder="Để trống = tắt"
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
