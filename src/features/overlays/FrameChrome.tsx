import React, { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { EyeOff, GripHorizontal, Lock, Unlock } from 'lucide-react';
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
  hideTooltip = 'Tạm ẩn (Alt+Shift+H)',
  onQuickHide,
  hudTag,
  collocationBadge,
  progressPct = 0,
  children,
}) => {
  const variant = label === 'vocab-overlay' ? 'vocab' : 'review';
  const resizeStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);
  const moveSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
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
          }, 180);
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
  }, [interactive, positionLocked, label]);

  const handleDragMouseDown = async (e: React.MouseEvent) => {
    if (!interactive || positionLocked || e.button !== 0) return;
    e.preventDefault();
    draggingRef.current = true;
    try {
      await startWindowDrag();
    } catch {
      draggingRef.current = false;
    }
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || positionLocked || e.button !== 0) return;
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

  const stopHeaderButtonMouseDown = (e: React.MouseEvent) => {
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

  const renderInteractiveChrome = (compact = false) => (
    <div
      onMouseDown={handleDragMouseDown}
      title={
        interactive
          ? positionLocked
            ? 'Vị trí đang khóa'
            : 'Kéo để di chuyển khung'
          : undefined
      }
      className={`flex items-center justify-between gap-2 ${compact ? 'mb-0.5 min-h-[14px]' : 'mb-1 min-h-[16px]'} ${
        interactive && !positionLocked ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      <div className="flex items-center gap-1.5">
        {interactive ? (
          <span className="inline-flex items-center gap-1 text-[9.5px] font-medium tracking-wider uppercase px-1.5 py-[1px] rounded-full bg-indigo-500/30 text-indigo-100 border border-indigo-400/45">
            Interactive
          </span>
        ) : theme === 'dynamic_capsule' ? (
          <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold tracking-wider uppercase text-slate-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            IELTS FLOW
          </span>
        ) : (
          <span className="h-[8px]" />
        )}
      </div>

      <div className="flex items-center gap-1 text-slate-400">
        {interactive && !positionLocked && (
          <GripHorizontal className="w-3.5 h-3.5 opacity-75" />
        )}
        {interactive && (
          <>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={stopHeaderButtonMouseDown}
              onClick={handleLockClick}
              title={positionLocked ? 'Mở khóa vị trí' : 'Khóa vị trí'}
              className="p-0.5 rounded hover:bg-white/10 hover:text-white transition-colors"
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
              onMouseDown={stopHeaderButtonMouseDown}
              onClick={handleHideClick}
              title={hideTooltip}
              className="p-0.5 rounded hover:bg-white/10 hover:text-white transition-colors"
            >
              <EyeOff className="w-3 h-3" />
            </button>
          </>
        )}
      </div>
    </div>
  );

  const renderResizeHandle = () =>
    interactive && !positionLocked ? (
      <div
        onPointerDown={handleResizePointerDown}
        onPointerUp={(e) => void finishResize(e, true)}
        onPointerCancel={(e) => void finishResize(e, false)}
        title="Kéo góc để đổi kích thước"
        className="absolute right-1.5 bottom-1.5 z-30 w-3.5 h-3.5 cursor-nwse-resize opacity-70 hover:opacity-100"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path
            d="M8 2L2 8M9 5.5L5.5 9"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            className="text-indigo-300"
          />
        </svg>
      </div>
    ) : null;

  const rootStyle = {
    '--overlay-opacity': String(opacity),
  } as React.CSSProperties;

  // =========================================================================
  // OPTION E — CHIBI FOX SPEECH BUBBLE (Non-Rectangular Organic Bubble + Fox)
  // =========================================================================
  if (theme === 'chibi_fox_bubble') {
    if (variant === 'vocab') {
      return (
        <div
          data-color-scheme={colorScheme}
          style={rootStyle}
          className="relative w-full h-full box-border p-1.5 flex items-center gap-1"
        >
          <div className="relative flex-1 h-full flex flex-col">
            <div
              data-interactive={interactive ? 'true' : 'false'}
              className="fox-speech-bubble flex-1 w-full flex flex-col justify-between px-4 py-2.5 box-border"
            >
              {renderInteractiveChrome(true)}
              <div className="flex-1 flex flex-col justify-between min-h-0">
                {children}
              </div>
              {renderResizeHandle()}
            </div>
            {/* Organic curved speech tail pointing directly to chibi fox */}
            <svg
              className="absolute -right-[13px] top-1/2 -translate-y-1/2 pointer-events-none z-10"
              width="16"
              height="24"
              viewBox="0 0 16 24"
              fill="none"
            >
              <path
                d="M1 4 C7 6, 12 9, 15 12 C11 15, 6 18, 1 20"
                fill={`rgba(18, 22, 36, ${opacity})`}
                stroke="rgba(154, 216, 244, 0.45)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div className="shrink-0 -ml-0.5 self-center">
            <ChibiMascot theme="chibi_fox_bubble" variant="vocab" mood={mascotMood} />
          </div>
        </div>
      );
    }

    // Review variant: Curious Chibi Fox on left + Thought Bubble & Floating Pills on right
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        className="relative w-full h-full box-border p-1.5 flex items-end gap-1.5"
      >
        <div className="shrink-0 -mr-1 pb-1">
          <ChibiMascot theme="chibi_fox_bubble" variant="review" mood={mascotMood} />
        </div>
        <div className="relative flex-1 h-full flex flex-col justify-between min-h-0">
          {renderInteractiveChrome(true)}
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {children}
          </div>
          {renderResizeHandle()}
        </div>
      </div>
    );
  }

  // =========================================================================
  // OPTION F — CHAMFERED SCI-FI HUD SHARD (45° Cut-Corner Polygonal HUD)
  // =========================================================================
  if (theme === 'chamfer_hud') {
    const isVocab = variant === 'vocab';
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        className="relative w-full h-full box-border px-1.5 pt-4 pb-5 flex flex-col"
      >
        {/* Top Angled Header Cap ("IELTS // B2" or "ACTIVE RECALL") */}
        <div
          onMouseDown={handleDragMouseDown}
          className={`absolute top-[2px] ${isVocab ? 'left-7' : 'left-5'} z-20 p-[1px] chamfer-cap ${
            interactive && !positionLocked ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
          style={{
            background: 'linear-gradient(90deg, rgba(34,211,238,0.8), rgba(129,140,248,0.7))',
          }}
        >
          <div className="chamfer-cap bg-[#0e1422]/95 px-3 py-[2px] text-[9.5px] font-mono font-semibold tracking-widest text-cyan-200 uppercase">
            {hudTag ?? (isVocab ? 'IELTS // B2' : 'ACTIVE RECALL')}
          </div>
        </div>

        {/* Double-Bevel Polygonal Shard */}
        <div
          className={`flex-1 p-[1.5px] ${isVocab ? 'chamfer-vocab-shell' : 'chamfer-review-shell'} shadow-2xl`}
          style={{
            background: interactive
              ? 'linear-gradient(135deg, rgba(34,211,238,0.95) 0%, rgba(129,140,248,0.95) 100%)'
              : 'linear-gradient(135deg, rgba(34,211,238,0.75) 0%, rgba(99,102,241,0.55) 55%, rgba(34,211,238,0.28) 100%)',
          }}
        >
          <div
            className={`w-full h-full ${isVocab ? 'chamfer-vocab-shell' : 'chamfer-review-shell'} px-4 py-2.5 flex flex-col justify-between box-border`}
            style={{ backgroundColor: `rgba(13, 18, 30, ${opacity})` }}
          >
            {renderInteractiveChrome(true)}
            <div className="flex-1 flex flex-col justify-between min-h-0">
              {children}
            </div>
            {renderResizeHandle()}
          </div>
        </div>

        {/* Bottom Detached Angled Phrase Shard */}
        {isVocab && collocationBadge && (
          <div
            className="absolute right-5 bottom-[1px] z-20 p-[1px] chamfer-shard-pill"
            style={{
              background: 'linear-gradient(90deg, rgba(34,211,238,0.6), rgba(129,140,248,0.5))',
            }}
          >
            <div className="chamfer-shard-pill bg-[#0f1726]/95 px-3 py-[2px] text-[10.5px] font-medium text-cyan-200 truncate max-w-[230px]">
              {collocationBadge}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // OPTION G — FROSTED CLOUD & CRESCENT MOON (Sculpted Puffy Cloud SVG)
  // =========================================================================
  if (theme === 'frosted_cloud') {
    const isVocab = variant === 'vocab';
    // Progress dot position along bottom cloud wave (x from 80..280)
    const clampedPct = Math.max(0, Math.min(100, progressPct));
    const beadX = 82 + (196 * clampedPct) / 100;
    const beadY = 201 + Math.sin((clampedPct / 100) * Math.PI * 2) * 3.2;

    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        className="relative w-full h-full box-border flex flex-col items-center justify-center"
      >
        {/* Full Sculpted Cloud Silhouette SVG */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 368 232"
          preserveAspectRatio="none"
          fill="none"
          style={{ filter: 'drop-shadow(0 12px 24px rgba(5, 8, 22, 0.55))' }}
        >
          <defs>
            <linearGradient id={`cloudFill-${variant}`} x1="0" y1="0" x2="368" y2="232" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1e2238" stopOpacity={opacity} />
              <stop offset="100%" stopColor="#121526" stopOpacity={Math.min(0.95, opacity + 0.05)} />
            </linearGradient>
            <linearGradient id={`cloudStroke-${variant}`} x1="20" y1="20" x2="348" y2="212" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={interactive ? '#67e8f9' : '#c4b5fd'} stopOpacity="0.72" />
              <stop offset="55%" stopColor="#818cf8" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#fde68a" stopOpacity="0.62" />
            </linearGradient>
          </defs>
          <path
            d="M78 206 C38 206 14 182 14 148 C14 118 36 94 64 90 C74 52 108 26 148 26 C180 26 208 42 222 66 C234 56 250 50 268 50 C306 50 334 78 338 112 C352 122 358 138 358 156 C358 186 334 206 298 206 Z"
            fill={`url(#cloudFill-${variant})`}
            stroke={`url(#cloudStroke-${variant})`}
            strokeWidth={interactive ? '2.2' : '1.7'}
          />
          {isVocab && (
            <>
              {/* Golden 3D-shaded crescent moon + sparkling stars on top-right cloud dome */}
              <path
                d="M274 22 A15 15 0 1 0 294 42 A11.5 11.5 0 1 1 274 22 Z"
                fill="#FDE68A"
                stroke="#F59E0B"
                strokeWidth="0.9"
              />
              <path d="M302 24 L304 29 L309 31 L304 33 L302 38 L300 33 L295 31 L300 29 Z" fill="#FEF08A" />
              <path d="M254 20 L255.2 23 L258 24.2 L255.2 25.4 L254 28.4 L252.8 25.4 L250 24.2 L252.8 23 Z" fill="#DDD6FE" />
              {/* Wavy glowing progress curve hugging bottom cloud edge */}
              <path
                d="M82 201 Q132 194 180 201 T278 201"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d={`M82 201 Q132 194 ${beadX} ${beadY}`}
                stroke="#c4b5fd"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <circle cx={beadX} cy={beadY} r="4.2" fill="#FDE68A" />
              <circle cx={beadX} cy={beadY} r="7.5" fill="#FDE68A" opacity="0.28" />
            </>
          )}
        </svg>

        {/* Clean inner content centered inside the wide belly of the cloud */}
        <div className="relative z-10 w-full h-full px-11 pt-10 pb-8 flex flex-col justify-between box-border">
          {renderInteractiveChrome(true)}
          <div className="flex-1 flex flex-col justify-between min-h-0">
            {children}
          </div>
          {renderResizeHandle()}
        </div>
      </div>
    );
  }

  // =========================================================================
  // OPTION H — SWALLOWTAIL RIBBON BOOKMARK (V-Cut Origami Ribbon + Eyelet)
  // =========================================================================
  if (theme === 'ribbon_bookmark') {
    const isVocab = variant === 'vocab';
    return (
      <div
        data-color-scheme={colorScheme}
        style={rootStyle}
        className="relative w-full h-full box-border p-1.5 flex flex-col"
      >
        <div
          className={`relative flex-1 p-[1.5px] ${isVocab ? 'ribbon-vocab-shell' : 'ribbon-review-shell'} shadow-2xl`}
          style={{
            background: interactive
              ? 'linear-gradient(90deg, rgba(251,191,36,0.95), rgba(129,140,248,0.9))'
              : 'linear-gradient(90deg, rgba(212,175,55,0.75) 0%, rgba(245,215,130,0.55) 50%, rgba(212,175,55,0.75) 100%)',
          }}
        >
          <div
            className={`relative w-full h-full ${isVocab ? 'ribbon-vocab-shell' : 'ribbon-review-shell'} ${
              isVocab ? 'pl-8 pr-4' : 'pl-4 pr-8'
            } py-2.5 flex flex-col justify-between box-border`}
            style={{ backgroundColor: `rgba(22, 25, 34, ${opacity})` }}
          >
            {/* Gold eyelet pin + subtle origami fold accent */}
            <div
              className={`absolute top-2.5 ${isVocab ? 'right-3' : 'right-6'} pointer-events-none flex items-center gap-1`}
            >
              <span className="w-3 h-3 rounded-full border-[1.8px] border-amber-300/85 bg-[#0d1018] shadow-inner inline-block" />
            </div>

            {renderInteractiveChrome(true)}
            <div className="flex-1 flex flex-col justify-between min-h-0">
              {children}
            </div>
            {renderResizeHandle()}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CLASSIC COMPACT STYLES (OPTIONS A, B, C, D)
  // =========================================================================
  const hasTopMascot =
    (theme === 'chibi_owl' && (variant === 'vocab' || variant === 'review')) ||
    (theme === 'cozy_chibi_cat' && variant === 'vocab');
  const hasLeftMascot = theme === 'cozy_chibi_cat' && variant === 'review';

  return (
    <div
      data-color-scheme={colorScheme}
      style={{
        ...rootStyle,
        paddingTop: hasTopMascot ? '38px' : '6px',
        paddingLeft: hasLeftMascot ? '40px' : '6px',
        paddingRight: '6px',
        paddingBottom: '6px',
      }}
      className="relative w-full h-full box-border flex flex-col"
    >
      {hasTopMascot && (
        <div
          className={`absolute z-20 pointer-events-none ${
            theme === 'chibi_owl' && variant === 'vocab'
              ? 'top-[0px] left-[16px]'
              : theme === 'chibi_owl' && variant === 'review'
                ? 'top-[0px] right-[18px]'
                : 'top-[2px] left-1/2 -translate-x-1/2'
          }`}
        >
          <ChibiMascot theme={theme} variant={variant} mood={mascotMood} />
        </div>
      )}

      {hasLeftMascot && (
        <div className="absolute z-20 left-[2px] bottom-[16px] pointer-events-none">
          <ChibiMascot theme={theme} variant="review" mood={mascotMood} />
        </div>
      )}

      <div
        data-frame-theme={theme}
        data-interactive={interactive ? 'true' : 'false'}
        className="overlay-card flex-1 w-full flex flex-col justify-between px-3.5 py-2.5 box-border"
      >
        {renderInteractiveChrome(false)}
        <div className="flex-1 flex flex-col justify-between min-h-0">
          {children}
        </div>
        {renderResizeHandle()}
      </div>
    </div>
  );
};
