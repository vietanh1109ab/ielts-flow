import React, { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  EyeOff,
  GripHorizontal,
  Lock,
  Minus,
  Plus,
  Unlock,
  Zap,
} from 'lucide-react';
import type { ColorScheme, DisplayLayout, FrameTheme } from '../../lib/types';
import {
  resizeOverlayBy,
  saveCurrentOverlayRect,
  startWindowDrag,
  temporaryHideOverlays,
  togglePositionLock,
  triggerReviewNow,
} from '../../lib/ipc';
import { ChibiMascot } from './ChibiMascot';
import { isStudioArtworkTheme, THEME_MAP } from './themeRegistry';

interface FrameChromeProps {
  label: 'vocab-overlay' | 'review-overlay';
  theme: FrameTheme;
  colorScheme: ColorScheme;
  displayLayout?: DisplayLayout;
  alwaysInteractive?: boolean;
  opacity: number;
  borderOpacity?: number;
  interactive: boolean;
  positionLocked: boolean;
  mascotMood?: 'idle' | 'curious' | 'happy' | 'retry';
  hideTooltip?: string;
  onQuickHide?: () => void;
  hudTag?: string;
  collocationBadge?: string;
  progressPct?: number;
  previewOnly?: boolean;
  children: React.ReactNode;
}

export const FrameChrome: React.FC<FrameChromeProps> = ({
  label,
  theme,
  colorScheme,
  displayLayout = 'widget',
  alwaysInteractive = false,
  opacity,
  borderOpacity = 0,
  interactive,
  positionLocked,
  mascotMood = 'idle',
  hideTooltip = 'Ẩn / Hiện (Alt+2)',
  onQuickHide,
  hudTag,
  collocationBadge,
  progressPct = 0,
  previewOnly = false,
  children,
}) => {
  const isCompanion = displayLayout === 'companion_panel';
  const themeMeta = THEME_MAP[theme] ?? THEME_MAP.spirit_fox_studio;
  const isStudioArt = isStudioArtworkTheme(theme);
  const isLight = colorScheme === 'light' && !isStudioArt;
  const rawOpacity = Math.max(0.35, Math.min(1, Number.isFinite(opacity) ? opacity : 0.93));
  // Enforce a high-legibility matte frosted floor on Light mode (since SVG windows lack DWM blur)
  const safeOpacity = isLight ? Math.max(rawOpacity, 0.95) : rawOpacity;
  const safeBorder = Math.max(0, Math.min(1, Number.isFinite(borderOpacity) ? borderOpacity : 0));
  // Edit chrome (drag pill + resize grip) is shown ONLY in Alt+1 edit mode (not permanent companion mode)
  const showEditChrome = interactive && !previewOnly && !isCompanion;

  const fillRgb = isLight ? '250, 252, 255' : '15, 19, 31';
  const fillTopHex = isLight ? '#fcfdff' : '#171c2e';
  const fillBotHex = isLight ? '#f2f6fc' : '#0e1220';
  const variant = mascotMood === 'idle' ? 'vocab' : 'review';

  const resizeStartRef = useRef<{ x: number; y: number; lastSendMs: number } | null>(null);
  const draggingRef = useRef(false);
  const moveSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (previewOnly) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void (async () => {
      try {
        unlisten = await getCurrentWindow().onMoved(() => {
          if (!active || !interactive || positionLocked || !draggingRef.current) {
            return;
          }
          if (moveSaveTimerRef.current !== null) {
            window.clearTimeout(moveSaveTimerRef.current);
          }
          moveSaveTimerRef.current = window.setTimeout(() => {
            moveSaveTimerRef.current = null;
            draggingRef.current = false;
            void saveCurrentOverlayRect(label);
          }, 160);
        });
      } catch {
        // Non-Tauri preview context
      }
    })();

    return () => {
      active = false;
      if (moveSaveTimerRef.current !== null) {
        window.clearTimeout(moveSaveTimerRef.current);
      }
      if (unlisten) unlisten();
    };
  }, [interactive, positionLocked, label, previewOnly]);

  const handleDragMouseDown = async (e: React.MouseEvent) => {
    if (previewOnly || isCompanion || !interactive || positionLocked || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, [data-no-drag="true"]')) {
      return;
    }
    e.preventDefault();
    draggingRef.current = true;
    try {
      await startWindowDrag();
    } catch {
      draggingRef.current = false;
    }
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewOnly || !interactive || positionLocked || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    resizeStartRef.current = { x: e.screenX, y: e.screenY, lastSendMs: performance.now() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = resizeStartRef.current;
    if (!start) return;
    const now = performance.now();
    const dx = Math.round(e.screenX - start.x);
    const dy = Math.round(e.screenY - start.y);
    if ((Math.abs(dx) >= 10 || Math.abs(dy) >= 10) && now - start.lastSendMs >= 55) {
      resizeStartRef.current = { x: e.screenX, y: e.screenY, lastSendMs: now };
      // Live smooth resize without spamming SQLite on every pointermove frame!
      void resizeOverlayBy(label, dx, dy, false);
    }
  };

  const finishResize = async (
    e: React.PointerEvent<HTMLDivElement>,
    applyDelta: boolean,
  ) => {
    const start = resizeStartRef.current;
    if (!start) return;
    resizeStartRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    if (!applyDelta) return;
    const dx = Math.round(e.screenX - start.x);
    const dy = Math.round(e.screenY - start.y);
    // Commit final size & persist once to SQLite
    await resizeOverlayBy(label, dx, dy, true);
  };

  const stopButtonMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const handleHideClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onQuickHide) {
      onQuickHide();
    } else {
      await temporaryHideOverlays(null);
    }
  };

  const handleLockClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await togglePositionLock(label);
  };

  const handleQuickResize = async (e: React.MouseEvent, dw: number, dh: number) => {
    e.stopPropagation();
    await resizeOverlayBy(label, dw, dh, true);
  };

  const handleQuickQuiz = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await triggerReviewNow();
  };

  // Compact edit toolbar ONLY shown during Alt+1 Edit Mode (Widget mode)
  const renderEditToolbar = (posClass = 'top-1.5 right-2.5') =>
    showEditChrome ? (
      <div
        className={`absolute ${posClass} z-30 flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b1020]/95 border border-indigo-400/50 shadow-lg text-[10px] text-indigo-100 whitespace-nowrap`}
      >
        {!positionLocked && <GripHorizontal className="w-3 h-3 text-sky-300 shrink-0" />}
        <span className="font-medium tracking-wide">
          {positionLocked ? 'Đã khóa' : 'Alt+1 Kéo thả'}
        </span>
        {!positionLocked && (
          <>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={stopButtonMouseDown}
              onClick={(e) => void handleQuickResize(e, -28, -18)}
              title="Thu nhỏ khung"
              className="p-0.5 rounded-full hover:bg-white/15 text-slate-200 hover:text-white cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={stopButtonMouseDown}
              onClick={(e) => void handleQuickResize(e, 28, 18)}
              title="Phóng to khung"
              className="p-0.5 rounded-full hover:bg-white/15 text-slate-200 hover:text-white cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
          </>
        )}
        {mascotMood === 'idle' && (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={stopButtonMouseDown}
            onClick={handleQuickQuiz}
            title="Kiểm tra trắc nghiệm ngay"
            className="p-0.5 rounded-full hover:bg-white/15 text-amber-300 hover:text-amber-200 cursor-pointer"
          >
            <Zap className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={stopButtonMouseDown}
          onClick={handleLockClick}
          title={positionLocked ? 'Mở khóa vị trí' : 'Khóa vị trí'}
          className="p-0.5 rounded-full hover:bg-white/15 text-slate-200 hover:text-white cursor-pointer"
        >
          {positionLocked ? (
            <Lock className="w-3 h-3 text-amber-300" />
          ) : (
            <Unlock className="w-3 h-3" />
          )}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={stopButtonMouseDown}
          onClick={handleHideClick}
          title={hideTooltip}
          className="p-0.5 rounded-full hover:bg-white/15 text-slate-200 hover:text-white cursor-pointer"
        >
          <EyeOff className="w-3 h-3" />
        </button>
      </div>
    ) : null;

  const renderResizeHandle = (posClass = 'right-0 bottom-0 rounded-br-[22px] rounded-tl-xl') =>
    showEditChrome && !positionLocked ? (
      <div
        data-no-drag="true"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={(e) => void finishResize(e, true)}
        onPointerCancel={(e) => void finishResize(e, false)}
        title="Kéo góc này để đổi kích thước tự do"
        className={`absolute ${posClass} z-30 w-6 h-6 bg-indigo-500/50 hover:bg-indigo-400/75 border-t border-l border-indigo-200/70 flex items-center justify-center cursor-nwse-resize shadow-md transition-colors`}
      >
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
          <path
            d="M9.5 2.5L2.5 9.5M10.5 6.5L6.5 10.5"
            stroke="#eef2ff"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </div>
    ) : null;

  const rootStyle = {
    '--overlay-opacity': String(safeOpacity),
    '--border-opacity': String(safeBorder),
  } as React.CSSProperties;

  const dragClass =
    showEditChrome && !positionLocked
      ? 'cursor-grab active:cursor-grabbing'
      : '';

  // Suppress unused variable warning for alwaysInteractive (available for future badge/hover state)
  void alwaysInteractive;

  // =========================================================================
  // HIGH-CRAFT STUDIO ARTWORK THEMES (12 Nano Banana Painted WebP Frames!)
  // =========================================================================
  if (isStudioArt && themeMeta.artwork) {
    const borderCss =
      safeBorder > 0.01 ? `1.5px solid ${themeMeta.accentHex}` : 'none';

    // 1) DEDICATED COMPANION PANEL (Full unobstructed left 50% of secondary laptop screen!)
    if (isCompanion) {
      const scrimGradient = themeMeta.heroTopArt
        ? `linear-gradient(180deg, ${themeMeta.scrimTop} 0%, rgba(9, 13, 25, 0.05) 28%, ${themeMeta.scrimMid} 45%, ${themeMeta.scrimBottom} 76%, rgba(7, 10, 20, 0.96) 100%)`
        : `linear-gradient(180deg, ${themeMeta.scrimTop} 0%, ${themeMeta.scrimMid} 46%, ${themeMeta.scrimBottom} 100%)`;

      return (
        <div
          data-color-scheme="dark"
          style={rootStyle}
          className="overlay-root-clean relative w-full h-full box-border p-1.5 flex flex-col"
        >
          <div
            className="relative flex-1 w-full rounded-[28px] overflow-hidden flex flex-col min-h-0"
            style={{
              backgroundColor: '#0b0f1d',
              border: borderCss,
              boxShadow:
                '0 18px 42px rgba(0, 0, 0, 0.50), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
            }}
          >
            {/* Full-bleed Studio Artwork Canvas */}
            <img
              src={themeMeta.artwork}
              alt={themeMeta.name}
              draggable={false}
              className={`absolute inset-0 w-full h-full object-cover pointer-events-none select-none ${
                themeMeta.heroTopArt ? 'object-top' : 'object-center'
              }`}
              style={{ opacity: Math.max(0.75, safeOpacity) }}
            />

            {/* Theme-calibrated smooth scrim: keeps hero chibi vivid at top, razor-sharp dark stage below */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{ background: scrimGradient }}
            />

            {/* Subtle top accent sheen */}
            <div
              className="absolute inset-x-0 top-0 h-[2px] pointer-events-none opacity-65"
              style={{
                background: `linear-gradient(90deg, transparent 5%, ${themeMeta.accentHex} 50%, transparent 95%)`,
              }}
            />

            <div className="relative z-10 flex-1 w-full flex flex-col min-h-0">
              {children}
            </div>
          </div>
        </div>
      );
    }

    // 2) COMPACT WIDGET MODE — CHIBI STUDIO PORTRAIT SPLIT CARD (unclipped adorable chibi left + crisp text right!)
    if (themeMeta.category === 'chibi_studio') {
      const cardOpacity = Math.max(0.84, safeOpacity);
      return (
        <div
          data-color-scheme="dark"
          style={rootStyle}
          onMouseDown={handleDragMouseDown}
          className={`overlay-root-clean relative w-full h-full box-border p-1.5 flex flex-col ${dragClass}`}
        >
          <div
            className="relative flex-1 w-full rounded-[22px] overflow-hidden flex min-h-0"
            style={{
              backgroundColor: `rgba(11, 15, 28, ${cardOpacity})`,
              border: borderCss,
              boxShadow:
                '0 12px 28px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.11)',
            }}
          >
            {/* Left Portrait Hero Strip — showcases the Chibi head & shoulders crisply! */}
            <div className="relative w-[114px] shrink-0 overflow-hidden bg-[#0c1020]">
              <img
                src={themeMeta.artwork}
                alt={themeMeta.name}
                draggable={false}
                className="w-full h-full object-cover object-top scale-[1.18] origin-top pointer-events-none select-none"
              />
              {/* Soft right-edge blend into the reading pane */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(90deg, transparent 58%, rgba(11, 15, 28, ${cardOpacity}) 100%), linear-gradient(180deg, transparent 70%, rgba(11, 15, 28, 0.55) 100%)`,
                }}
              />
            </div>

            {/* Right Reading Surface */}
            <div
              className={`relative flex-1 min-w-0 flex flex-col justify-between px-3.5 pb-3 box-border ${
                showEditChrome ? 'pt-7' : 'pt-3'
              }`}
              style={{
                background: `radial-gradient(circle at 90% 10%, ${themeMeta.accentSoft}, transparent 60%)`,
              }}
            >
              {children}
            </div>

            {showEditChrome && (
              <div className="pointer-events-none absolute inset-0 z-20 rounded-[22px] border border-dashed border-sky-300/65" />
            )}
            {renderEditToolbar('top-1.5 right-2')}
            {renderResizeHandle('right-0 bottom-0 rounded-br-[21px] rounded-tl-xl')}
          </div>
        </div>
      );
    }

    // 3) COMPACT WIDGET MODE — ATMOSPHERIC STUDIO ARTWORK CARD (full-bleed painted art + crisp dark frosted scrim!)
    return (
      <div
        data-color-scheme="dark"
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border p-1.5 flex flex-col ${dragClass}`}
      >
        <div
          className="relative flex-1 w-full rounded-[22px] overflow-hidden flex flex-col min-h-0"
          style={{
            backgroundColor: '#0b0f1d',
            border: borderCss,
            boxShadow:
              '0 12px 28px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.12)',
          }}
        >
          <img
            src={themeMeta.artwork}
            alt={themeMeta.name}
            draggable={false}
            className={`absolute inset-0 w-full h-full object-cover pointer-events-none select-none ${
              themeMeta.heroTopArt ? 'object-top' : 'object-center'
            }`}
            style={{ opacity: Math.max(0.72, safeOpacity) }}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `linear-gradient(155deg, ${themeMeta.scrimMid} 0%, ${themeMeta.scrimBottom} 100%)`,
            }}
          />

          {showEditChrome && (
            <div className="pointer-events-none absolute inset-0 z-20 rounded-[22px] border border-dashed border-sky-300/65" />
          )}
          {renderEditToolbar('top-1.5 right-2.5')}

          <div
            className={`relative z-10 flex-1 w-full flex flex-col justify-between px-4 pb-3 box-border min-h-0 ${
              showEditChrome ? 'pt-7' : 'pt-3.5'
            }`}
          >
            {children}
          </div>

          {renderResizeHandle('right-0 bottom-0 rounded-br-[21px] rounded-tl-xl')}
        </div>
      </div>
    );
  }

  // =========================================================================
  // COMPANION PANEL FALLBACK FOR CLASSIC / MINIMAL VECTOR THEMES
  // =========================================================================
  if (isCompanion) {
    const compBg = isLight
      ? `linear-gradient(160deg, rgba(252, 253, 255, ${safeOpacity}) 0%, rgba(241, 245, 252, 0.98) 100%)`
      : `radial-gradient(circle at 18% 8%, ${themeMeta.accentSoft}, transparent 48%), linear-gradient(160deg, rgba(18, 23, 38, ${safeOpacity}) 0%, rgba(10, 14, 24, 0.97) 100%)`;
    const compBorder =
      safeBorder > 0.01 ? `1.5px solid ${themeMeta.accentHex}` : 'none';

    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        className="overlay-root-clean relative w-full h-full box-border p-1.5 flex flex-col"
      >
        <div
          className="relative flex-1 w-full rounded-[28px] overflow-hidden flex flex-col min-h-0"
          style={{
            background: compBg,
            border: compBorder,
            boxShadow: isLight
              ? '0 14px 36px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255,255,255,0.85)'
              : '0 18px 42px rgba(0, 0, 0, 0.50), inset 0 1px 0 rgba(255,255,255,0.10)',
          }}
        >
          <div
            className="absolute inset-x-0 top-0 h-[2.5px] pointer-events-none opacity-80"
            style={{
              background: `linear-gradient(90deg, transparent 5%, ${themeMeta.accentHex} 50%, transparent 95%)`,
            }}
          />
          <div className="relative z-10 flex-1 w-full flex flex-col min-h-0">
            {children}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // OPTION E — CHIBI FOX SPEECH BUBBLE (Non-Stretched Razor-Sharp Bubble + Tail!)
  // =========================================================================
  if (theme === 'chibi_fox_bubble') {
    const foxBubbleBg = isLight
      ? `linear-gradient(155deg, rgba(252, 253, 255, ${safeOpacity}) 0%, rgba(243, 246, 252, ${Math.min(0.99, safeOpacity + 0.02)}) 100%)`
      : `linear-gradient(155deg, rgba(22, 27, 44, ${safeOpacity}) 0%, rgba(13, 17, 29, ${Math.min(0.98, safeOpacity + 0.03)}) 100%)`;
    const foxTailFill = isLight
      ? `rgba(249, 251, 254, ${safeOpacity})`
      : `rgba(18, 23, 38, ${safeOpacity})`;
    const foxBorderCss =
      safeBorder > 0.01 ? `1.5px solid rgba(147, 217, 252, ${safeBorder})` : 'none';

    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border px-2 py-2 flex items-center gap-3 ${dragClass}`}
      >
        {/* Unclipped 3-tailed Chibi White Spirit Fox hugging Top-Left */}
        <div className="shrink-0 self-center">
          <ChibiMascot theme="chibi_fox_bubble" variant={variant} mood={mascotMood} />
        </div>

        {/* Crisp CSS rounded-[24px] frosted card + non-stretched fixed-aspect speech tail! */}
        <div
          className="relative flex-1 h-full rounded-[24px] flex flex-col min-w-0"
          style={{
            background: foxBubbleBg,
            border: foxBorderCss,
            boxShadow: isLight
              ? '0 10px 24px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.85)'
              : '0 10px 26px rgba(0, 0, 0, 0.40), inset 0 1px 0 rgba(255, 255, 255, 0.07)',
          }}
        >
          {/* Fixed-aspect non-stretched left speech tail — stays sleek & proportionate at ANY height! */}
          <svg
            width="13"
            height="24"
            viewBox="0 0 13 24"
            preserveAspectRatio="xMidYMid meet"
            fill="none"
            className="absolute -left-[12px] top-1/2 -translate-y-1/2 pointer-events-none"
          >
            <path
              d="M13 0 C9 6, 4 9.5, 0.5 12 C4 14.5, 9 18, 13 24 Z"
              fill={foxTailFill}
            />
            {safeBorder > 0.01 && (
              <path
                d="M12.5 1 C8.5 6.5, 4 9.7, 0.9 12 C4 14.3, 8.5 17.5, 12.5 23"
                stroke={`rgba(147, 217, 252, ${safeBorder})`}
                strokeWidth="1.4"
                strokeLinecap="round"
                fill="none"
              />
            )}
          </svg>

          {/* Dashed edit guide hugs ONLY the speech bubble card tightly! */}
          {interactive && !previewOnly && (
            <div className="pointer-events-none absolute inset-0 z-20 rounded-[24px] border border-dashed border-sky-300/65" />
          )}

          {renderEditToolbar('top-1.5 right-2.5')}

          <div
            className={`relative z-10 flex-1 w-full flex flex-col justify-between px-4 pb-3 box-border min-h-0 ${
              interactive && !previewOnly ? 'pt-7' : 'pt-3.5'
            }`}
          >
            {children}
          </div>

          {renderResizeHandle('right-0 bottom-0 rounded-br-[23px] rounded-tl-xl')}
        </div>
      </div>
    );
  }

  // =========================================================================
  // OPTION F — CHAMFERED SCI-FI HUD SHARD (Borderless Matte Glass Polygon)
  // =========================================================================
  if (theme === 'chamfer_hud') {
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border px-2.5 pt-4 pb-5 flex flex-col ${dragClass}`}
      >
        {/* Minimal Header Cap */}
        <div className="absolute top-[3px] left-7 z-20 chamfer-cap bg-cyan-500/20 px-3 py-[2px] text-[9.5px] font-mono font-semibold tracking-widest text-cyan-200 uppercase">
          {hudTag ?? 'IELTS // FLOW'}
        </div>

        <div className="relative flex-1 w-full min-h-0">
          {interactive && !previewOnly && (
            <div className="pointer-events-none absolute inset-0 z-20 rounded-xl border border-dashed border-cyan-300/60" />
          )}
          {renderEditToolbar('top-1.5 right-3')}

          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 380 200"
            preserveAspectRatio="none"
            fill="none"
            style={{ filter: 'drop-shadow(0 8px 18px rgba(0,0,0,0.34))' }}
          >
            <polygon
              points="20,2 364,2 378,16 378,180 358,198 16,198 2,184 2,20"
              fill={`rgba(${fillRgb}, ${safeOpacity})`}
              stroke={safeBorder > 0.01 ? `rgba(56, 189, 248, ${safeBorder})` : 'none'}
              strokeWidth={safeBorder > 0.01 ? '1.5' : '0'}
            />
          </svg>
          <div
            className={`relative z-10 w-full h-full px-5 pb-3.5 flex flex-col justify-between box-border ${
              interactive && !previewOnly ? 'pt-8' : 'pt-3.5'
            }`}
          >
            {children}
          </div>

          {renderResizeHandle('right-1 bottom-1 rounded-br-lg rounded-tl-lg')}
        </div>

        {collocationBadge && !(interactive && !previewOnly) && (
          <div className="absolute right-6 bottom-[2px] z-20 chamfer-shard-pill bg-[#0e1526]/95 px-3 py-[2px] text-[10.5px] font-medium text-cyan-200 truncate max-w-[240px]">
            {collocationBadge}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // OPTION G — FROSTED CLOUD & CRESCENT MOON (Exact Cubic Wave + Non-Stretched Moon!)
  // =========================================================================
  if (theme === 'frosted_cloud') {
    const clampedPct = Math.max(0, Math.min(100, progressPct));
    const t = clampedPct / 100;
    const u = 1 - t;
    // Exact cubic Bezier B(t) for M92 206 C150 199 270 213 328 206 — golden bead rides PIXEL-EXACT on the curve!
    const beadX =
      u * u * u * 92 + 3 * u * u * t * 150 + 3 * u * t * t * 270 + t * t * t * 328;
    const beadY =
      u * u * u * 206 + 3 * u * u * t * 199 + 3 * u * t * t * 213 + t * t * t * 206;
    const uid = previewOnly ? 'prev-cloud' : 'live-cloud';

    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border flex flex-col items-center justify-center ${dragClass}`}
      >
        {interactive && !previewOnly && (
          <div className="pointer-events-none absolute inset-3 z-20 rounded-[44px] border border-dashed border-violet-300/45" />
        )}
        {/* Centered top edit pill so it NEVER collides with the right-side Golden Crescent Moon! */}
        {renderEditToolbar('top-1.5 left-1/2 -translate-x-1/2')}

        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 420 236"
          preserveAspectRatio="none"
          fill="none"
          style={{
            filter: isLight
              ? 'drop-shadow(0 8px 18px rgba(15, 23, 42, 0.14))'
              : 'drop-shadow(0 10px 22px rgba(0, 0, 0, 0.38))',
          }}
        >
          <defs>
            <linearGradient id={`${uid}-fill`} x1="20" y1="20" x2="400" y2="216" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={fillTopHex} stopOpacity={safeOpacity} />
              <stop offset="100%" stopColor={fillBotHex} stopOpacity={Math.min(0.98, safeOpacity + 0.03)} />
            </linearGradient>
          </defs>
          <path
            d="M62 214 C22 214 10 184 12 146 C14 104 34 72 72 60 C92 24 134 15 190 17 C230 17 260 26 278 38 C296 30 320 30 344 40 C380 52 400 84 402 122 C414 136 414 158 406 178 C396 202 370 214 336 214 Z"
            fill={`url(#${uid}-fill)`}
            stroke={safeBorder > 0.01 ? `rgba(196, 181, 253, ${safeBorder})` : 'none'}
            strokeWidth={safeBorder > 0.01 ? '1.6' : '0'}
          />

          {/* Pixel-exact Cubic Progress Wave + Golden Bead (shown in passive vocab mode; hidden in quiz mode so quiz hints never touch the wave!) */}
          {mascotMood === 'idle' && (
            <>
              <path
                d="M92 206 C150 199 270 213 328 206"
                stroke="rgba(148,163,184,0.24)"
                strokeWidth="2.3"
                strokeLinecap="round"
              />
              <path
                d="M92 206 C150 199 270 213 328 206"
                pathLength={100}
                strokeDasharray={`${clampedPct} 100`}
                stroke="#c4b5fd"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx={beadX} cy={beadY} r="4.1" fill="#FDE68A" stroke="#F59E0B" strokeWidth="0.9" />
            </>
          )}
        </svg>

        {/* Non-stretched Golden Crescent Moon & Sparkles — stays perfectly circular at ANY resize ratio! */}
        <svg
          width="68"
          height="34"
          viewBox="0 0 68 34"
          preserveAspectRatio="xMidYMid meet"
          fill="none"
          className="absolute top-[5px] right-[38px] z-20 pointer-events-none"
        >
          <path
            d="M28 6 A12.5 12.5 0 1 0 44.5 22.5 A9.4 9.4 0 1 1 28 6 Z"
            fill="#FDE68A"
            stroke="#F59E0B"
            strokeWidth="0.8"
          />
          <path d="M53 10 L54.8 14.2 L59 16 L54.8 17.8 L53 22 L51.2 17.8 L47 16 L51.2 14.2 Z" fill="#FEF08A" />
          <path d="M8 8 L9.2 10.8 L12 12 L9.2 13.2 L8 16 L6.8 13.2 L4 12 L6.8 10.8 Z" fill="#DDD6FE" />
        </svg>

        <div
          className={`relative z-10 w-full h-full px-11 flex flex-col justify-between box-border overflow-hidden ${
            mascotMood !== 'idle'
              ? 'pt-[56px] pb-9'
              : interactive && !previewOnly
                ? 'pt-12 pb-8'
                : 'pt-11 pb-8'
          }`}
        >
          {children}
        </div>

        {renderResizeHandle('right-3 bottom-3 rounded-br-2xl rounded-tl-xl')}
      </div>
    );
  }

  // =========================================================================
  // OPTION H — SWALLOWTAIL RIBBON BOOKMARK (Borderless Matte Origami Ribbon)
  // =========================================================================
  if (theme === 'ribbon_bookmark') {
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border p-2.5 flex flex-col ${dragClass}`}
      >
        <div className="relative flex-1 w-full min-h-0">
          {interactive && !previewOnly && (
            <div className="pointer-events-none absolute inset-0 z-20 rounded-xl border border-dashed border-amber-300/60" />
          )}
          {renderEditToolbar('top-1.5 right-9')}

          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 380 200"
            preserveAspectRatio="none"
            fill="none"
            style={{ filter: 'drop-shadow(0 8px 18px rgba(0, 0, 0, 0.34))' }}
          >
            <polygon
              points="2,2 356,2 378,100 356,198 2,198"
              fill={`rgba(${fillRgb}, ${safeOpacity})`}
              stroke={safeBorder > 0.01 ? `rgba(245, 215, 130, ${safeBorder})` : 'none'}
              strokeWidth={safeBorder > 0.01 ? '1.5' : '0'}
            />
          </svg>
          <div className="absolute top-3.5 right-7 pointer-events-none">
            <span className="w-2.5 h-2.5 rounded-full border-[1.6px] border-amber-300/80 inline-block" />
          </div>
          <div
            className={`relative z-10 w-full h-full pl-5 pr-10 pb-3.5 flex flex-col justify-between box-border ${
              interactive && !previewOnly ? 'pt-8' : 'pt-3.5'
            }`}
          >
            {children}
          </div>

          {renderResizeHandle('right-5 bottom-0 rounded-br-lg rounded-tl-xl')}
        </div>
      </div>
    );
  }

  // =========================================================================
  // CLASSIC STYLES (OPTIONS A, B, C, D — Borderless Matte Glass + Chibi Owl/Cat)
  // =========================================================================
  const hasTopMascot = theme === 'chibi_owl' || theme === 'cozy_chibi_cat';
  const topPadClass =
    interactive && !previewOnly
      ? 'pt-8'
      : theme === 'cozy_chibi_cat'
        ? 'pt-5'
        : 'pt-3.5';

  return (
    <div
      data-color-scheme={colorScheme}
      style={{
        ...rootStyle,
        paddingTop: hasTopMascot ? '40px' : '10px',
        paddingLeft: '10px',
        paddingRight: '10px',
        paddingBottom: '10px',
      }}
      onMouseDown={handleDragMouseDown}
      className={`overlay-root-clean relative w-full h-full box-border flex flex-col ${dragClass}`}
    >
      {hasTopMascot && (
        <div
          className={`absolute z-20 pointer-events-none ${
            theme === 'chibi_owl' ? 'top-[2px] left-[20px]' : 'top-[4px] left-1/2 -translate-x-1/2'
          }`}
        >
          <ChibiMascot theme={theme} variant={variant} mood={mascotMood} />
        </div>
      )}

      <div
        data-frame-theme={theme}
        data-interactive={interactive ? 'true' : 'false'}
        className={`overlay-card relative flex-1 w-full flex flex-col justify-between px-4 pb-3.5 box-border min-h-0 ${topPadClass}`}
      >
        {interactive && !previewOnly && (
          <div className="pointer-events-none absolute inset-0 z-20 rounded-[inherit] border border-dashed border-sky-300/65" />
        )}
        {renderEditToolbar('top-1.5 right-2.5')}

        <div className="flex-1 flex flex-col justify-between min-h-0">{children}</div>

        {renderResizeHandle('right-0 bottom-0 rounded-br-[18px] rounded-tl-xl')}
      </div>
    </div>
  );
};
