import React from 'react';
import type { FrameTheme } from '../../lib/types';

interface ChibiMascotProps {
  theme: FrameTheme;
  variant: 'vocab' | 'review';
  mood?: 'idle' | 'curious' | 'happy' | 'retry';
}

/**
 * Razor-sharp DPI-independent SVG chibi mascots matching Concepts B (Chibi Owl),
 * D (Cozy Chibi Cat), E (3-Tailed Chibi White Spirit Fox), and G (Golden Crescent Moon).
 */
export const ChibiMascot: React.FC<ChibiMascotProps> = ({
  theme,
  variant,
  mood = 'idle',
}) => {
  if (theme === 'chibi_fox_bubble') {
    if (variant === 'vocab') {
      // Adorable 3-tailed white chibi spirit fox floating cheerfully beside the speech bubble
      return (
        <svg
          width="86"
          height="94"
          viewBox="0 0 96 104"
          fill="none"
          aria-hidden="true"
          className="chibi-mascot"
        >
          {/* Three fluffy spirit tails with icy cyan tips */}
          <path
            d="M58 64 C78 52, 92 40, 88 28 C84 22, 74 30, 68 44"
            fill="#E0F2FE"
            stroke="#3B4F75"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M62 72 C84 68, 94 56, 90 46 C84 42, 74 52, 66 60"
            fill="#F1F5F9"
            stroke="#3B4F75"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M60 78 C78 82, 90 74, 86 64 C80 62, 72 68, 64 72"
            fill="#BAE6FD"
            stroke="#3B4F75"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Small floating body & paws */}
          <ellipse cx="44" cy="74" rx="15" ry="15" fill="#F8FAFC" stroke="#3B4F75" strokeWidth="2.1" />
          <path d="M35 66 Q44 74 53 66" fill="#E0F2FE" />
          {/* Little floating paws */}
          <ellipse cx="29" cy="70" rx="5.5" ry="4" transform="rotate(-20 29 70)" fill="#E0F2FE" stroke="#3B4F75" strokeWidth="1.9" />
          <ellipse cx="36" cy="86" rx="5" ry="3.8" fill="#E0F2FE" stroke="#3B4F75" strokeWidth="1.9" />
          <ellipse cx="52" cy="86" rx="5" ry="3.8" fill="#E0F2FE" stroke="#3B4F75" strokeWidth="1.9" />

          {/* Big fluffy fox ears with frosty blue gradient */}
          <path d="M24 34 L16 8 L38 22 Z" fill="#F8FAFC" stroke="#3B4F75" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M23 28 L19.5 14 L33 23 Z" fill="#93C5FD" />
          <path d="M62 34 L70 8 L48 22 Z" fill="#F8FAFC" stroke="#3B4F75" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M63 28 L66.5 14 L53 23 Z" fill="#93C5FD" />

          {/* Fluffy head */}
          <ellipse cx="43" cy="43" rx="22" ry="19" fill="#FFFFFF" stroke="#3B4F75" strokeWidth="2.2" />
          {/* Cheek fur tufts */}
          <path d="M21 44 L16 47 L23 50" fill="#FFFFFF" stroke="#3B4F75" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M65 44 L70 47 L63 50" fill="#FFFFFF" stroke="#3B4F75" strokeWidth="1.8" strokeLinejoin="round" />
          {/* Forehead tuft */}
          <path d="M38 24 Q43 19 48 24" fill="#E0F2FE" stroke="#60A5FA" strokeWidth="1.4" strokeLinecap="round" />

          {/* Happy sparkling crescent eyes */}
          <path d="M31 44 C33 40, 37 40, 39 44" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M47 44 C49 40, 53 40, 55 44" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
          {/* Rosy cheeks */}
          <ellipse cx="29" cy="49" rx="3.8" ry="2.2" fill="#FDA4AF" opacity="0.65" />
          <ellipse cx="57" cy="49" rx="3.8" ry="2.2" fill="#FDA4AF" opacity="0.65" />
          {/* Happy open smile */}
          <path d="M40 49 Q43 54 46 49 Z" fill="#FB7185" stroke="#3B4F75" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );
    }

    // Review variant: Curious chibi fox sitting on the left with big starry eyes looking up!
    return (
      <svg
        width="82"
        height="96"
        viewBox="0 0 92 108"
        fill="none"
        aria-hidden="true"
        className="chibi-mascot"
      >
        {/* Fluffy tails fanning left */}
        <path
          d="M34 78 C12 72, 4 58, 10 46 C16 44, 24 56, 32 66"
          fill="#E0F2FE"
          stroke="#3B4F75"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M32 86 C10 86, 4 74, 12 66 C18 64, 24 72, 32 78"
          fill="#BAE6FD"
          stroke="#3B4F75"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Sitting body */}
        <ellipse cx="48" cy="80" rx="15" ry="17" fill="#F8FAFC" stroke="#3B4F75" strokeWidth="2.1" />
        <ellipse cx="48" cy="82" rx="9" ry="11" fill="#E0F2FE" />
        {/* Curious paw raised to chin */}
        <ellipse cx="60" cy="68" rx="5.2" ry="4.4" fill="#FFFFFF" stroke="#3B4F75" strokeWidth="1.9" />
        <ellipse cx="41" cy="95" rx="5.2" ry="3.8" fill="#E0F2FE" stroke="#3B4F75" strokeWidth="1.9" />
        <ellipse cx="55" cy="95" rx="5.2" ry="3.8" fill="#E0F2FE" stroke="#3B4F75" strokeWidth="1.9" />

        {/* Ears */}
        <path d="M30 34 L22 10 L44 22 Z" fill="#F8FAFC" stroke="#3B4F75" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M29 28 L25.5 15 L39 23 Z" fill="#93C5FD" />
        <path d="M66 34 L76 10 L54 22 Z" fill="#F8FAFC" stroke="#3B4F75" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M67 28 L71.5 15 L58 23 Z" fill="#93C5FD" />

        {/* Head */}
        <ellipse cx="49" cy="44" rx="22" ry="19" fill="#FFFFFF" stroke="#3B4F75" strokeWidth="2.2" />
        {mood === 'happy' ? (
          <>
            <path d="M37 44 C39 40, 43 40, 45 44" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M53 44 C55 40, 59 40, 61 44" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
          </>
        ) : (
          <>
            {/* Big sparkling blue eyes looking up-right toward the question */}
            <circle cx="41" cy="44" r="4.6" fill="#1E293B" />
            <circle cx="41" cy="45.2" r="2.8" fill="#60A5FA" />
            <circle cx="42.5" cy="42.2" r="1.4" fill="#FFFFFF" />
            <circle cx="58" cy="44" r="4.6" fill="#1E293B" />
            <circle cx="58" cy="45.2" r="2.8" fill="#60A5FA" />
            <circle cx="59.5" cy="42.2" r="1.4" fill="#FFFFFF" />
          </>
        )}
        <ellipse cx="34" cy="50" rx="3.4" ry="2" fill="#FDA4AF" opacity="0.65" />
        <ellipse cx="64" cy="50" rx="3.4" ry="2" fill="#FDA4AF" opacity="0.65" />
        <path d="M47 50 Q49.5 52 52 50" stroke="#3B4F75" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (theme === 'chibi_owl') {
    if (variant === 'vocab') {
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
          <circle cx="24.5" cy="24.5" r="2.7" fill="#1E1B4B" />
          <circle cx="25.6" cy="23.4" r="0.9" fill="#FFFFFF" />
          <circle cx="39.5" cy="24.5" r="2.7" fill="#1E1B4B" />
          <circle cx="40.6" cy="23.4" r="0.9" fill="#FFFFFF" />
          <path d="M30 27.5L34 27.5L32 31.5Z" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M23 39L32 42L41 39L43 49L32 52L21 49Z" fill="#6366F1" stroke="#2D3250" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M24.5 40.5L32 43L39.5 40.5L40.8 47.6L32 49.8L23.2 47.6Z" fill="#EEF2FF" />
          <line x1="32" y1="42.5" x2="32" y2="50.5" stroke="#818CF8" strokeWidth="1.4" />
          <path d="M23 51C23 53.5 27 53.5 27 51" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
          <path d="M37 51C37 53.5 41 53.5 41 51" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    }

    const bubbleChar = mood === 'happy' ? '✓' : mood === 'retry' ? '!' : '?';
    const bubbleColor = mood === 'happy' ? '#34D399' : mood === 'retry' ? '#F87171' : '#6366F1';
    return (
      <svg
        width="68"
        height="52"
        viewBox="0 0 80 60"
        fill="none"
        aria-hidden="true"
        className="chibi-mascot"
      >
        <circle cx="15" cy="18" r="11" fill="#F8FAFC" stroke={bubbleColor} strokeWidth="2.2" />
        <circle cx="25" cy="27" r="2.8" fill="#F8FAFC" stroke={bubbleColor} strokeWidth="1.5" />
        <text x="15" y="22.5" textAnchor="middle" fill={bubbleColor} fontSize="14" fontWeight="800" fontFamily="Inter, sans-serif">
          {bubbleChar}
        </text>
        <path d="M40 16L36 7L47 12Z" fill="#7C85B8" stroke="#2D3250" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M64 16L68 7L57 12Z" fill="#7C85B8" stroke="#2D3250" strokeWidth="2.2" strokeLinejoin="round" />
        <ellipse cx="52" cy="34" rx="19" ry="19" fill="#8E97C9" stroke="#2D3250" strokeWidth="2.2" />
        <ellipse cx="52" cy="42" rx="12" ry="9" fill="#ECEEFB" />
        <ellipse cx="45" cy="27" rx="8" ry="7.5" fill="#F8F9FF" />
        <ellipse cx="59" cy="27" rx="8" ry="7.5" fill="#F8F9FF" />
        <circle cx="45" cy="27" r="6.3" stroke="#312E81" strokeWidth="2" fill="rgba(199,210,254,0.22)" />
        <circle cx="59" cy="27" r="6.3" stroke="#312E81" strokeWidth="2" fill="rgba(199,210,254,0.22)" />
        <line x1="51.3" y1="27" x2="52.7" y2="27" stroke="#312E81" strokeWidth="2" />
        {mood === 'happy' ? (
          <>
            <path d="M42 27.5C43.5 25 46.5 25 48 27.5" stroke="#1E1B4B" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M56 27.5C57.5 25 60.5 25 62 27.5" stroke="#1E1B4B" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="45.4" cy="27.4" r="2.5" fill="#1E1B4B" />
            <circle cx="46.4" cy="26.4" r="0.8" fill="#FFFFFF" />
            <circle cx="58.6" cy="27.4" r="2.5" fill="#1E1B4B" />
            <circle cx="59.6" cy="26.4" r="0.8" fill="#FFFFFF" />
          </>
        )}
        <path d="M50 30.5L54 30.5L52 34Z" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M44 52C44 54.5 48 54.5 48 52" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        <path d="M56 52C56 54.5 60 54.5 60 52" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }

  if (theme === 'cozy_chibi_cat') {
    if (variant === 'vocab') {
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
          <circle cx="27" cy="31" r="2.7" fill="#3B2317" />
          <circle cx="28" cy="30" r="0.9" fill="#FFFFFF" />
          <circle cx="45" cy="31" r="2.7" fill="#3B2317" />
          <circle cx="46" cy="30" r="0.9" fill="#FFFFFF" />
          <ellipse cx="21" cy="34.5" rx="3.4" ry="2" fill="#FDA4AF" opacity="0.7" />
          <ellipse cx="51" cy="34.5" rx="3.4" ry="2" fill="#FDA4AF" opacity="0.7" />
          <path d="M33 34.5C34.2 36 35.4 36 36 34.8C36.6 36 37.8 36 39 34.5" stroke="#5C3D2E" strokeWidth="1.8" strokeLinecap="round" />
          <ellipse cx="20" cy="46.5" rx="6.5" ry="4.5" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2" />
          <ellipse cx="52" cy="46.5" rx="6.5" ry="4.5" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2" />
        </svg>
      );
    }

    return (
      <svg
        width="48"
        height="64"
        viewBox="0 0 58 76"
        fill="none"
        aria-hidden="true"
        className="chibi-mascot"
      >
        <path d="M20 66C10 64 7 55 13 49" stroke="#F6C88F" strokeWidth="6" strokeLinecap="round" />
        <path d="M20 66C10 64 7 55 13 49" stroke="#5C3D2E" strokeWidth="2" strokeLinecap="round" />
        <ellipse cx="34" cy="54" rx="16" ry="16" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2.2" />
        <path d="M18 26L14 10L29 17Z" fill="#F6C88F" stroke="#5C3D2E" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M46 22L50 8L37 15Z" fill="#F6C88F" stroke="#5C3D2E" strokeWidth="2.2" strokeLinejoin="round" />
        <ellipse cx="33" cy="31" rx="19" ry="16" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2.2" />
        <path d="M20 18C27 14 39 14 45 18C42 23 36 23 32 20C28 23 23 22 20 18Z" fill="#F6C88F" />
        {mood === 'happy' ? (
          <>
            <path d="M24 31.5C25.5 29 28.5 29 30 31.5" stroke="#3B2317" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M38 31.5C39.5 29 42.5 29 44 31.5" stroke="#3B2317" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="27" cy="31.5" r="2.6" fill="#3B2317" />
            <circle cx="28" cy="30.5" r="0.9" fill="#FFFFFF" />
            <circle cx="41" cy="31.5" r="2.6" fill="#3B2317" />
            <circle cx="42" cy="30.5" r="0.9" fill="#FFFFFF" />
          </>
        )}
        <ellipse cx="22" cy="35" rx="3" ry="1.8" fill="#FDA4AF" opacity="0.75" />
        <ellipse cx="45" cy="35" rx="3" ry="1.8" fill="#FDA4AF" opacity="0.75" />
        <path d="M31 35C32.2 36.5 33.4 36.5 34 35.2C34.6 36.5 35.8 36.5 37 35" stroke="#5C3D2E" strokeWidth="1.8" strokeLinecap="round" />
        <ellipse cx="49" cy="48" rx="6" ry="4.8" fill="#FFF4E4" stroke="#5C3D2E" strokeWidth="2" />
      </svg>
    );
  }

  return null;
};
