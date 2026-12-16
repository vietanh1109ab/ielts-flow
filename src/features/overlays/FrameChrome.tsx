import React, { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  EyeOff,
  GripHorizontal,
  Lock,
  Minus,
  Plus,
  Unlock,
} from 'lucide-react';
import type { ColorScheme, FrameTheme } from '../../lib/types';
import {
  resizeOverlayBy,
  saveCurrentOverlayRect,
  startWindowDrag,
  temporaryHideOverlays,
  togglePositionLock,
} from '../../lib/ipc';
import { ChibiMascot } from './ChibiMascot';

interface FrameChromeProps {
  label: 'vocab-overlay' | 'review-overlay';
  theme: FrameTheme;
  colorScheme: ColorScheme;
  opacity: number;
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
  opacity,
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
  const safeOpacity = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 0));
  const variant = mascotMood === 'idle' ? 'vocab' : 'review';
  const resizeStartRef = useRef<{ x: number; y: number } | null>(null);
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
    if (previewOnly || !interactive || positionLocked || e.button !== 0) return;
    // Allow clicking buttons/inputs inside interactive mode without hijacking click into drag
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
    resizeStartRef.current = { x: e.screenX, y: e.screenY };
    e.currentTarget.setPointerCapture(e.pointerId);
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
    if (Math.abs(dx) >= 4 || Math.abs(dy) >= 4) {
      await resizeOverlayBy(label, dx, dy);
    }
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
    await resizeOverlayBy(label, dw, dh);
  };

  // Floating translucent edit controls shown ONLY when Alt+1 Edit Mode is active!
  const renderEditToolbar = () =>
    interactive && !previewOnly ? (
      <div className="absolute top-1.5 right-2 z-30 flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b1020]/85 border border-cyan-300/60 shadow-lg text-[10px] text-cyan-100">
        {!positionLocked && <GripHorizontal className="w-3 h-3 text-cyan-300" />}
        <span className="font-medium tracking-wide">
          {positionLocked ? 'Đã khóa' : 'Kéo thả'}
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

  // Bright, easy-to-grab corner resize grip shown whenever Alt+1 Edit Mode is active!
  const renderResizeHandle = () =>
    interactive && !positionLocked && !previewOnly ? (
      <div
        data-no-drag="true"
        onPointerDown={handleResizePointerDown}
        onPointerUp={(e) => void finishResize(e, true)}
        onPointerCancel={(e) => void finishResize(e, false)}
        title="Kéo góc này để đổi kích thước tự do"
        className="absolute right-1 bottom-1 z-30 w-6 h-6 rounded-br-xl rounded-tl-lg bg-cyan-500/35 hover:bg-cyan-400/55 border border-cyan-300/80 flex items-center justify-center cursor-nwse-resize shadow-md transition-colors"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M9.5 2.5L2.5 9.5M10.5 6.5L6.5 10.5"
            stroke="#e0f2fe"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </div>
    ) : null;

  const editGuideOverlay =
    interactive && !previewOnly ? (
      <div className="pointer-events-none absolute inset-0.5 z-20 rounded-2xl border border-dashed border-cyan-300/65" />
    ) : null;

  const rootStyle = {
    '--overlay-opacity': String(safeOpacity),
  } as React.CSSProperties;

  const dragClass =
    interactive && !positionLocked && !previewOnly
      ? 'cursor-grab active:cursor-grabbing'
      : '';

  // =========================================================================
  // OPTION E — CHIBI FOX SPEECH BUBBLE (Top-Left Native: Fox Left + Crystal Bubble)
  // =========================================================================
  if (theme === 'chibi_fox_bubble') {
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border p-1.5 flex items-center gap-1.5 ${dragClass}`}
      >
        {editGuideOverlay}
        {renderEditToolbar()}

        {/* Adorable 3-tailed Chibi White Spirit Fox hugging the top-left corner! */}
        <div className="shrink-0 self-center -mr-1">
          <ChibiMascot theme="chibi_fox_bubble" variant={variant} mood={mascotMood} />
        </div>

        {/* Crystal 100%-transparent speech bubble */}
        <div className="relative flex-1 h-full flex flex-col min-w-0">
          {/* Curved speech tail pointing left to Chibi Fox */}
          <svg
            className="absolute -left-[12px] top-1/2 -translate-y-1/2 pointer-events-none z-10"
            width="14"
            height="22"
            viewBox="0 0 14 22"
            fill="none"
          >
            <path
              d="M13 3 C7 5, 3 8, 1 11 C4 14, 8 17, 13 19"
              fill={safeOpacity > 0.01 ? `rgba(16, 20, 34, ${safeOpacity})` : 'none'}
              stroke="rgba(147, 217, 252, 0.72)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <div
            data-interactive={interactive ? 'true' : 'false'}
            className="fox-speech-bubble flex-1 w-full flex flex-col justify-between px-4 py-3 box-border min-h-0"
          >
            <div className="flex-1 flex flex-col justify-between min-h-0">{children}</div>
          </div>
        </div>

        {renderResizeHandle()}
      </div>
    );
  }

  // =========================================================================
  // OPTION F — CHAMFERED SCI-FI HUD SHARD (100% Crystal Transparent Polygonal HUD)
  // =========================================================================
  if (theme === 'chamfer_hud') {
    const strokeCol = interactive
      ? 'rgba(34, 211, 238, 0.95)'
      : 'rgba(56, 189, 248, 0.72)';
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border px-2 pt-4 pb-5 flex flex-col ${dragClass}`}
      >
        {editGuideOverlay}
        {renderEditToolbar()}

        {/* Top Angled Header Cap */}
        <div
          className="absolute top-[2px] left-7 z-20 p-[1px] chamfer-cap"
          style={{
            background: 'linear-gradient(90deg, rgba(34,211,238,0.85), rgba(129,140,248,0.75))',
          }}
        >
          <div className="chamfer-cap bg-[#0b1120]/75 px-3 py-[1.5px] text-[9.5px] font-mono font-semibold tracking-widest text-cyan-200 uppercase">
            {hudTag ?? 'IELTS // FLOW'}
          </div>
        </div>

        {/* True transparent polygonal SVG outline (never uses an opaque gradient wrapper!) */}
        <div className="relative flex-1 w-full min-h-0">
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 380 200"
            preserveAspectRatio="none"
            fill="none"
            style={{ filter: 'drop-shadow(0 0 8px rgba(34,211,238,0.28))' }}
          >
            <polygon
              points="20,1 366,1 379,14 379,180 360,199 14,199 1,186 1,20"
              fill={safeOpacity > 0.01 ? `rgba(11, 17, 30, ${safeOpacity})` : 'none'}
              stroke={strokeCol}
              strokeWidth={interactive ? '2' : '1.5'}
            />
          </svg>
          <div className="relative z-10 w-full h-full px-5 py-3 flex flex-col justify-between box-border">
            {children}
          </div>
        </div>

        {/* Bottom Detached Angled Phrase Shard */}
        {collocationBadge && (
          <div
            className="absolute right-6 bottom-[1px] z-20 p-[1px] chamfer-shard-pill"
            style={{
              background: 'linear-gradient(90deg, rgba(34,211,238,0.65), rgba(129,140,248,0.55))',
            }}
          >
            <div className="chamfer-shard-pill bg-[#0b1222]/75 px-3 py-[2px] text-[10.5px] font-medium text-cyan-200 truncate max-w-[240px]">
              {collocationBadge}
            </div>
          </div>
        )}

        {renderResizeHandle()}
      </div>
    );
  }

  // =========================================================================
  // OPTION G — CRYSTAL CLOUD & CRESCENT MOON (Redesigned Wide-Belly 100% Transparent Cloud)
  // =========================================================================
  if (theme === 'frosted_cloud') {
    const clampedPct = Math.max(0, Math.min(100, progressPct));
    const beadX = 88 + (244 * clampedPct) / 100;
    const beadY = 212 + Math.sin((clampedPct / 100) * Math.PI * 2) * 3.0;
    const gradId = `cloudStroke-${previewOnly ? 'prev' : 'live'}`;
    const fillId = `cloudFill-${previewOnly ? 'prev' : 'live'}`;

    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border flex flex-col items-center justify-center ${dragClass}`}
      >
        {editGuideOverlay}
        {renderEditToolbar()}

        {/* Sculpted wide-belly crystal cloud outline — 100% transparent interior when opacity = 0! */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 420 236"
          preserveAspectRatio="none"
          fill="none"
          style={{ filter: 'drop-shadow(0 0 10px rgba(167, 139, 250, 0.34))' }}
        >
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="420" y2="236" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#171c30" stopOpacity={safeOpacity} />
              <stop offset="100%" stopColor="#0f1324" stopOpacity={safeOpacity} />
            </linearGradient>
            <linearGradient id={gradId} x1="20" y1="20" x2="400" y2="216" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={interactive ? '#67e8f9' : '#c4b5fd'} stopOpacity="0.88" />
              <stop offset="50%" stopColor="#93c5fd" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#fde68a" stopOpacity="0.82" />
            </linearGradient>
          </defs>
          <path
            d="M68 214 C28 214 10 186 12 150 C14 116 36 90 68 84 C82 44 120 22 168 22 C208 22 240 40 258 64 C272 52 292 46 314 48 C356 52 384 82 388 118 C404 130 410 148 406 168 C400 198 372 214 334 214 Z"
            fill={safeOpacity > 0.01 ? `url(#${fillId})` : 'none'}
            stroke={`url(#${gradId})`}
            strokeWidth={interactive ? '2.2' : '1.7'}
          />
          {/* Gleaming Crescent Moon & Sparkle Stars perched neatly above right dome */}
          <path
            d="M320 14 A14 14 0 1 0 339 33 A10.5 10.5 0 1 1 320 14 Z"
            fill="#FDE68A"
            stroke="#F59E0B"
            strokeWidth="0.9"
          />
          <path d="M348 18 L350 23 L355 25 L350 27 L348 32 L346 27 L341 25 L346 23 Z" fill="#FEF08A" />
          <path d="M298 16 L299.4 19.2 L302.5 20.5 L299.4 21.8 L298 25 L296.6 21.8 L293.5 20.5 L296.6 19.2 Z" fill="#DDD6FE" />

          {/* Glowing wavy progress line hugging bottom edge */}
          <path
            d="M88 212 Q150 205 210 212 T332 212"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d={`M88 212 Q150 205 ${beadX} ${beadY}`}
            stroke="#c4b5fd"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx={beadX} cy={beadY} r="4.2" fill="#FDE68A" />
          <circle cx={beadX} cy={beadY} r="7.5" fill="#FDE68A" opacity="0.32" />
        </svg>

        {/* Generous safe inner canvas so long collocations wrap neatly INSIDE the cloud! */}
        <div className="relative z-10 w-full h-full px-14 pt-12 pb-8 flex flex-col justify-between box-border overflow-hidden">
          {children}
        </div>

        {renderResizeHandle()}
      </div>
    );
  }

  // =========================================================================
  // OPTION H — SWALLOWTAIL RIBBON BOOKMARK (100% Crystal Transparent Origami Ribbon)
  // =========================================================================
  if (theme === 'ribbon_bookmark') {
    const strokeCol = interactive
      ? 'rgba(251, 191, 36, 0.95)'
      : 'rgba(245, 215, 130, 0.78)';
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        onMouseDown={handleDragMouseDown}
        className={`overlay-root-clean relative w-full h-full box-border p-1.5 flex flex-col ${dragClass}`}
      >
        {editGuideOverlay}
        {renderEditToolbar()}

        <div className="relative flex-1 w-full min-h-0">
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 380 200"
            preserveAspectRatio="none"
            fill="none"
            style={{ filter: 'drop-shadow(0 0 8px rgba(245, 215, 130, 0.25))' }}
          >
            <polygon
              points="1,1 356,1 378,100 356,199 1,199"
              fill={safeOpacity > 0.01 ? `rgba(20, 23, 34, ${safeOpacity})` : 'none'}
              stroke={strokeCol}
              strokeWidth={interactive ? '2' : '1.6'}
            />
          </svg>
          {/* Gold eyelet pin */}
          <div className="absolute top-3 right-8 pointer-events-none">
            <span className="w-3 h-3 rounded-full border-[1.8px] border-amber-300/90 inline-block" />
          </div>
          <div className="relative z-10 w-full h-full pl-5 pr-10 py-3 flex flex-col justify-between box-border">
            {children}
          </div>
        </div>

        {renderResizeHandle()}
      </div>
    );
  }

  // =========================================================================
  // CLASSIC COMPACT STYLES (OPTIONS A, B, C, D — 100% Transparent Crystal Borders)
  // =========================================================================
  const hasTopMascot = theme === 'chibi_owl' || theme === 'cozy_chibi_cat';

  return (
    <div
      data-color-scheme={colorScheme}
      style={{
        ...rootStyle,
        paddingTop: hasTopMascot ? '38px' : '6px',
        paddingLeft: '6px',
        paddingRight: '6px',
        paddingBottom: '6px',
      }}
      onMouseDown={handleDragMouseDown}
      className={`overlay-root-clean relative w-full h-full box-border flex flex-col ${dragClass}`}
    >
      {editGuideOverlay}
      {renderEditToolbar()}

      {hasTopMascot && (
        <div
          className={`absolute z-20 pointer-events-none ${
            theme === 'chibi_owl' ? 'top-[0px] left-[18px]' : 'top-[2px] left-1/2 -translate-x-1/2'
          }`}
        >
          <ChibiMascot theme={theme} variant={variant} mood={mascotMood} />
        </div>
      )}

      <div
        data-frame-theme={theme}
        data-interactive={interactive ? 'true' : 'false'}
        className="overlay-card flex-1 w-full flex flex-col justify-between px-4 py-3 box-border min-h-0"
      >
        <div className="flex-1 flex flex-col justify-between min-h-0">{children}</div>
      </div>

      {renderResizeHandle()}
    </div>
  );
};
