import React from 'react';
import type { FrameTheme } from '../../lib/types';

interface ChibiMascotProps {
  theme: FrameTheme;
  variant: 'vocab' | 'review';
  mood?: 'idle' | 'curious' | 'happy' | 'retry';
}

/**
 * Studio-craft DPI-independent SVG chibi mascots with generous safe viewBox margins
 * so ears, paws, and tails NEVER clip at window edges.
 */
export const ChibiMascot: React.FC<ChibiMascotProps> = ({
  theme,
  variant,
  mood = 'idle',
}) => {
  if (theme === 'chibi_fox_bubble') {
    const isHappy = mood === 'happy' || (variant === 'vocab' && mood === 'idle');
    const isRetry = mood === 'retry';

    // 3-tailed snow spirit fox sitting cleanly on the LEFT, facing gently RIGHT toward the speech bubble!
    // All geometry sits strictly within x=[6..92], y=[8..104] -> zero clipping at window edges!
    return (
      <svg
        width="82"
        height="94"
        viewBox="0 0 98 110"
        fill="none"
        aria-hidden="true"
        className="chibi-mascot"
      >
        <defs>
          <linearGradient id="foxTail1" x1="8" y1="36" x2="40" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#BAE6FD" />
            <stop offset="100%" stopColor="#F8FAFC" />
          </linearGradient>
          <linearGradient id="foxEarIn" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="100%" stopColor="#C4B5FD" />
          </linearGradient>
        </defs>

        {/* Three fluffy spirit tails fanned gracefully behind her on the LEFT (x >= 7, never clipped!) */}
        <path
          d="M42 74 C22 62, 8 48, 12 36 C16 30, 26 38, 34 52"
          fill="url(#foxTail1)"
          stroke="#334155"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M40 82 C16 78, 7 66, 12 56 C18 52, 28 60, 36 70"
          fill="#F1F5F9"
          stroke="#334155"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M42 88 C22 92, 12 84, 16 74 C22 72, 30 78, 38 82"
          fill="#E0F2FE"
          stroke="#334155"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Soft cozy sitting body */}
        <ellipse cx="56" cy="82" rx="16" ry="17" fill="#F8FAFC" stroke="#334155" strokeWidth="2.1" />
        <ellipse cx="57" cy="84" rx="9.5" ry="11" fill="#E0F2FE" />
        {/* Little paws */}
        <ellipse cx="48" cy="97" rx="5.4" ry="3.8" fill="#E0F2FE" stroke="#334155" strokeWidth="1.9" />
        <ellipse cx="64" cy="97" rx="5.4" ry="3.8" fill="#E0F2FE" stroke="#334155" strokeWidth="1.9" />
        <ellipse
          cx="69"
          cy="73"
          rx="5.2"
          ry="4.2"
          transform="rotate(18 69 73)"
          fill="#FFFFFF"
          stroke="#334155"
          strokeWidth="1.9"
        />

        {/* Big fluffy fox ears */}
        <path d="M38 38 L29 12 L52 25 Z" fill="#FFFFFF" stroke="#334155" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M38 32 L33.5 18 L47 26 Z" fill="url(#foxEarIn)" />
        <path d="M74 38 L83 12 L60 25 Z" fill="#FFFFFF" stroke="#334155" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M74 32 L78.5 18 L65 26 Z" fill="url(#foxEarIn)" />

        {/* Fluffy head */}
        <ellipse cx="56" cy="48" rx="22" ry="19" fill="#FFFFFF" stroke="#334155" strokeWidth="2.2" />
        {/* Cheek fur tufts */}
        <path d="M34 49 L29 52 L36 55" fill="#FFFFFF" stroke="#334155" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M78 49 L83 52 L76 55" fill="#FFFFFF" stroke="#334155" strokeWidth="1.8" strokeLinejoin="round" />
        {/* Forehead tuft */}
        <path d="M51 29 Q56 24 61 29" fill="#E0F2FE" stroke="#60A5FA" strokeWidth="1.4" strokeLinecap="round" />

        {/* Expressive eyes */}
        {isHappy ? (
          <>
            <path d="M44 48 C46 43.5, 50 43.5, 52 48" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M61 48 C63 43.5, 67 43.5, 69 48" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
          </>
        ) : isRetry ? (
          <>
            <path d="M44 45 L51 50 M51 45 L44 50" stroke="#334155" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M62 45 L69 50 M69 45 L62 50" stroke="#334155" strokeWidth="2.1" strokeLinecap="round" />
          </>
        ) : (
          <>
            {/* Sparkling curious blue eyes looking slightly right toward the question */}
            <circle cx="48" cy="48" r="4.6" fill="#0F172A" />
            <circle cx="48.5" cy="49.1" r="2.7" fill="#60A5FA" />
            <circle cx="49.8" cy="46.2" r="1.4" fill="#FFFFFF" />
            <circle cx="65" cy="48" r="4.6" fill="#0F172A" />
            <circle cx="65.5" cy="49.1" r="2.7" fill="#60A5FA" />
            <circle cx="66.8" cy="46.2" r="1.4" fill="#FFFFFF" />
          </>
        )}

        {/* Rosy blush cheeks */}
        <ellipse cx="41.5" cy="54" rx="3.8" ry="2.2" fill="#FDA4AF" opacity="0.7" />
        <ellipse cx="71.5" cy="54" rx="3.8" ry="2.2" fill="#FDA4AF" opacity="0.7" />

        {/* Smile */}
        {isHappy ? (
          <path d="M53 54 Q56.5 59 60 54 Z" fill="#FB7185" stroke="#334155" strokeWidth="1.2" strokeLinejoin="round" />
        ) : (
          <path d="M54 55 Q56.5 57.5 59 55" stroke="#334155" strokeWidth="1.8" strokeLinecap="round" />
        )}
      </svg>
    );
  }

  if (theme === 'chibi_owl') {
    const isHappy = mood === 'happy';
    return (
      <svg
        width="54"
        height="50"
        viewBox="0 0 64 60"
        fill="none"
        aria-hidden="true"
        className="chibi-mascot"
      >
        <path d="M18 14L14 5L25 10Z" fill="#7C85B8" stroke="#2D3250" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M46 14L50 5L39 10Z" fill="#7C85B8" stroke="#2D3250" strokeWidth="2.2" strokeLinejoin="round" />
        <ellipse cx="32" cy="31" rx="20" ry="20" fill="#8E97C9" stroke="#2D3250" strokeWidth="2.2" />
        <ellipse cx="32" cy="38" rx="13" ry="11" fill="#ECEEFB" />
        <ellipse cx="24" cy="24" rx="8.5" ry="8" fill="#F8F9FF" />
        <ellipse cx="40" cy="24" rx="8.5" ry="8" fill="#F8F9FF" />
        <circle cx="24" cy="24" r="6.8" stroke="#312E81" strokeWidth="2" fill="rgba(199,210,254,0.22)" />
        <circle cx="40" cy="24" r="6.8" stroke="#312E81" strokeWidth="2" fill="rgba(199,210,254,0.22)" />
        <line x1="30.8" y1="24" x2="33.2" y2="24" stroke="#312E81" strokeWidth="2" />
        {isHappy ? (
          <>
            <path d="M21 24.5C22.5 22 25.5 22 27 24.5" stroke="#1E1B4B" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M37 24.5C38.5 22 41.5 22 43 24.5" stroke="#1E1B4B" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="24.5" cy="24.5" r="2.7" fill="#1E1B4B" />
            <circle cx="25.6" cy="23.4" r="0.9" fill="#FFFFFF" />
            <circle cx="39.5" cy="24.5" r="2.7" fill="#1E1B4B" />
            <circle cx="40.6" cy="23.4" r="0.9" fill="#FFFFFF" />
          </>
        )}
        <path d="M30 27.5L34 27.5L32 31.5Z" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M23 39L32 42L41 39L43 49L32 52L21 49Z" fill="#6366F1" stroke="#2D3250" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M24.5 40.5L32 43L39.5 40.5L40.8 47.6L32 49.8L23.2 47.6Z" fill="#EEF2FF" />
        <line x1="32" y1="42.5" x2="32" y2="50.5" stroke="#818CF8" strokeWidth="1.4" />
        <path d="M23 51C23 53.5 27 53.5 27 51" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        <path d="M37 51C37 53.5 41 53.5 41 51" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }

  if (theme === 'cozy_chibi_cat') {
    const isHappy = mood === 'happy';
    return (
      <svg
        width="60"
        height="46"
        viewBox="0 0 72 56"
        fill="none"
        aria-hidden="true"
        className="chibi-mascot"
      >
        <path d="M16 24L13 6L29 14Z" fill="#F6C88F" stroke="#5C3D2E" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M17.5 20L16 10.5L25 15Z" fill="#F9A8B8" />
        <path d="M56 24L59 6L43 14Z" fill="#F6C88F" stroke="#5C3D2E" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M54.5 20L56 10.5L47 15Z" fill="#F9A8B8" />
        <ellipse cx="36" cy="30" rx="22" ry="18" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2.2" />
        <path d="M22 15C28 11.5 44 11.5 50 15C47 21 41 22 36 18C31 22 25 21 22 15Z" fill="#F6C88F" />
        <path d="M50 14L51.8 17.6L55.8 18.2L52.9 21L53.6 25L50 23.1L46.4 25L47.1 21L44.2 18.2L48.2 17.6Z" fill="#FBBF24" stroke="#92400E" strokeWidth="1.2" />
        {isHappy ? (
          <>
            <path d="M24 31C25.5 28.5 28.5 28.5 30 31" stroke="#3B2317" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M42 31C43.5 28.5 46.5 28.5 48 31" stroke="#3B2317" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="27" cy="31" r="2.7" fill="#3B2317" />
            <circle cx="28" cy="30" r="0.9" fill="#FFFFFF" />
            <circle cx="45" cy="31" r="2.7" fill="#3B2317" />
            <circle cx="46" cy="30" r="0.9" fill="#FFFFFF" />
          </>
        )}
        <ellipse cx="21" cy="34.5" rx="3.4" ry="2" fill="#FDA4AF" opacity="0.7" />
        <ellipse cx="51" cy="34.5" rx="3.4" ry="2" fill="#FDA4AF" opacity="0.7" />
        <path d="M33 34.5C34.2 36 35.4 36 36 34.8C36.6 36 37.8 36 39 34.5" stroke="#5C3D2E" strokeWidth="1.8" strokeLinecap="round" />
        <ellipse cx="20" cy="46.5" rx="6.5" ry="4.5" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2" />
        <ellipse cx="52" cy="46.5" rx="6.5" ry="4.5" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2" />
      </svg>
    );
  }

  return null;
};
