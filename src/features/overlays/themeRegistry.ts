import spiritFoxArt from '../../assets/frames/spirit_fox_studio.webp';
import shibaCafeArt from '../../assets/frames/shiba_cafe.webp';
import starlightCatArt from '../../assets/frames/starlight_cat.webp';
import scholarOwlArt from '../../assets/frames/scholar_owl_studio.webp';
import sakuraNightArt from '../../assets/frames/sakura_night.webp';
import lofiStudyArt from '../../assets/frames/lofi_study.webp';
import auroraNordicArt from '../../assets/frames/aurora_nordic.webp';
import cyberDeckArt from '../../assets/frames/cyber_deck.webp';
import matchaZenArt from '../../assets/frames/matcha_zen.webp';
import oxfordAcademiaArt from '../../assets/frames/oxford_academia.webp';
import twilightCloudArt from '../../assets/frames/twilight_cloud.webp';
import oceanAbyssArt from '../../assets/frames/ocean_abyss.webp';
import type { FrameTheme } from '../../lib/types';

export type ThemeCategory = 'chibi_studio' | 'art_atmosphere' | 'minimal_hud';

export interface ThemeMeta {
  id: FrameTheme;
  name: string;
  tag: string;
  desc: string;
  category: ThemeCategory;
  artwork?: string;
  /** True when the artwork's hero subject sits in the top ~34% (companion cards leave top artwork unobstructed!) */
  heroTopArt?: boolean;
  accentHex: string;
  accentSoft: string;
  meaningClass: string;
  ipaClass: string;
  scrimTop: string;
  scrimMid: string;
  scrimBottom: string;
}

export const THEME_CATALOG: ThemeMeta[] = [
  // =========================================================================
  // CHIBI STUDIO (Nano Banana Hand-Painted Illustrations)
  // =========================================================================
  {
    id: 'spirit_fox_studio',
    name: 'Cáo Tuyết 9 Đuôi Studio',
    tag: 'Mới · Hot',
    desc: 'Cáo tuyết anime 9 đuôi quàng khăn len trên mây tuyết đêm sao',
    category: 'chibi_studio',
    artwork: spiritFoxArt,
    heroTopArt: true,
    accentHex: '#7dd3fc',
    accentSoft: 'rgba(125, 211, 252, 0.20)',
    meaningClass: 'text-emerald-200',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(10, 15, 32, 0.04)',
    scrimMid: 'rgba(11, 17, 36, 0.56)',
    scrimBottom: 'rgba(10, 14, 30, 0.90)',
  },
  {
    id: 'shiba_cafe',
    name: 'Shiba Cafe Học Giả',
    tag: 'Mới · Ấm áp',
    desc: 'Cún Shiba đeo kính tròn bên ly latte nóng dưới ánh đèn vàng cafe',
    category: 'chibi_studio',
    artwork: shibaCafeArt,
    heroTopArt: true,
    accentHex: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.20)',
    meaningClass: 'text-amber-200',
    ipaClass: 'text-orange-200',
    scrimTop: 'rgba(20, 12, 8, 0.05)',
    scrimMid: 'rgba(22, 15, 11, 0.58)',
    scrimBottom: 'rgba(18, 12, 9, 0.92)',
  },
  {
    id: 'starlight_cat',
    name: 'Mèo Sao Đêm Cozy',
    tag: 'Mới · Dịu mắt',
    desc: 'Mèo tam thể ngủ ngoan trên gối nhung bay giữa bầu trời sao đêm',
    category: 'chibi_studio',
    artwork: starlightCatArt,
    heroTopArt: true,
    accentHex: '#fde68a',
    accentSoft: 'rgba(253, 230, 138, 0.20)',
    meaningClass: 'text-emerald-200',
    ipaClass: 'text-amber-200',
    scrimTop: 'rgba(9, 15, 29, 0.04)',
    scrimMid: 'rgba(10, 16, 31, 0.56)',
    scrimBottom: 'rgba(8, 12, 24, 0.92)',
  },
  {
    id: 'scholar_owl_studio',
    name: 'Cú Học Giả Midnight',
    tag: 'Mới · IELTS',
    desc: 'Bé cú đeo kính vàng cầm bút lông sao trên cành sồi đêm',
    category: 'chibi_studio',
    artwork: scholarOwlArt,
    heroTopArt: true,
    accentHex: '#fcd34d',
    accentSoft: 'rgba(252, 211, 77, 0.20)',
    meaningClass: 'text-amber-200',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(11, 14, 34, 0.05)',
    scrimMid: 'rgba(13, 17, 40, 0.62)',
    scrimBottom: 'rgba(11, 14, 34, 0.92)',
  },

  // =========================================================================
  // ART & ATMOSPHERE (Studio Illustrated Mood Backdrops)
  // =========================================================================
  {
    id: 'sakura_night',
    name: 'Kyoto Hoa Anh Đào',
    tag: 'Anime',
    desc: 'Đêm Kyoto với tán hoa anh đào hồng dịu và ánh đèn lồng vàng',
    category: 'art_atmosphere',
    artwork: sakuraNightArt,
    heroTopArt: false,
    accentHex: '#f9a8d4',
    accentSoft: 'rgba(249, 168, 212, 0.20)',
    meaningClass: 'text-pink-200',
    ipaClass: 'text-sky-200',
    scrimTop: 'rgba(14, 17, 40, 0.14)',
    scrimMid: 'rgba(14, 18, 42, 0.42)',
    scrimBottom: 'rgba(12, 14, 32, 0.72)',
  },
  {
    id: 'lofi_study',
    name: 'Lo-Fi Đêm Mưa Tokyo',
    tag: 'Tập trung',
    desc: 'Cửa sổ mưa đêm, đèn bàn học màu hổ phách và tách cà phê nóng',
    category: 'art_atmosphere',
    artwork: lofiStudyArt,
    heroTopArt: false,
    accentHex: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.20)',
    meaningClass: 'text-amber-200',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(12, 16, 24, 0.12)',
    scrimMid: 'rgba(13, 18, 27, 0.44)',
    scrimBottom: 'rgba(10, 14, 21, 0.74)',
  },
  {
    id: 'aurora_nordic',
    name: 'Cực Quang Bắc Cực',
    tag: 'Luxury',
    desc: 'Dải cực quang ngọc lục bảo & tím thanh tao kiểu Apple macOS',
    category: 'art_atmosphere',
    artwork: auroraNordicArt,
    heroTopArt: true,
    accentHex: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.20)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-teal-200',
    scrimTop: 'rgba(7, 13, 22, 0.08)',
    scrimMid: 'rgba(7, 13, 22, 0.60)',
    scrimBottom: 'rgba(6, 10, 18, 0.86)',
  },
  {
    id: 'cyber_deck',
    name: 'Neo-Tokyo Cyber Deck',
    tag: 'Dev / Sci-Fi',
    desc: 'Khung tối Carbon kèm dải sáng Cyan-Violet sắc nét cho dân lập trình',
    category: 'art_atmosphere',
    artwork: cyberDeckArt,
    heroTopArt: false,
    accentHex: '#22d3ee',
    accentSoft: 'rgba(34, 211, 238, 0.18)',
    meaningClass: 'text-cyan-200',
    ipaClass: 'text-violet-300',
    scrimTop: 'rgba(8, 11, 19, 0.04)',
    scrimMid: 'rgba(8, 11, 19, 0.26)',
    scrimBottom: 'rgba(7, 10, 17, 0.56)',
  },
  {
    id: 'matcha_zen',
    name: 'Zen Matcha Trúc Xanh',
    tag: 'Dịu mắt',
    desc: 'Khu vườn trúc xanh ngọc trầm lắng cùng đốm sáng đom đóm nhẹ nhàng',
    category: 'art_atmosphere',
    artwork: matchaZenArt,
    heroTopArt: false,
    accentHex: '#6ee7b7',
    accentSoft: 'rgba(110, 231, 183, 0.18)',
    meaningClass: 'text-emerald-200',
    ipaClass: 'text-lime-200',
    scrimTop: 'rgba(8, 22, 18, 0.14)',
    scrimMid: 'rgba(8, 24, 20, 0.40)',
    scrimBottom: 'rgba(7, 19, 16, 0.68)',
  },
  {
    id: 'oxford_academia',
    name: 'Thư Viện Oxford Cổ Điển',
    tag: 'Academic',
    desc: 'Gỗ óc chó trầm, ánh đèn vàng thư viện và hoa văn góc mạ vàng cổ điển',
    category: 'art_atmosphere',
    artwork: oxfordAcademiaArt,
    heroTopArt: false,
    accentHex: '#e7c27d',
    accentSoft: 'rgba(231, 194, 125, 0.18)',
    meaningClass: 'text-amber-200',
    ipaClass: 'text-stone-300',
    scrimTop: 'rgba(22, 15, 10, 0.16)',
    scrimMid: 'rgba(22, 15, 10, 0.44)',
    scrimBottom: 'rgba(18, 12, 8, 0.76)',
  },
  {
    id: 'twilight_cloud',
    name: 'Mây Hoàng Hôn Ghibli',
    tag: 'Mộng mơ',
    desc: 'Trăng lưỡi liềm vàng rực rỡ và tầng mây tím hồng êm dịu',
    category: 'art_atmosphere',
    artwork: twilightCloudArt,
    heroTopArt: true,
    accentHex: '#c4b5fd',
    accentSoft: 'rgba(196, 181, 253, 0.20)',
    meaningClass: 'text-amber-200',
    ipaClass: 'text-violet-200',
    scrimTop: 'rgba(15, 20, 44, 0.14)',
    scrimMid: 'rgba(17, 23, 50, 0.64)',
    scrimBottom: 'rgba(18, 22, 46, 0.82)',
  },
  {
    id: 'ocean_abyss',
    name: 'Đại Dương Phát Quang',
    tag: 'Thư giãn',
    desc: 'Sứa phát quang xanh ngọc dịu mắt giữa lòng đại dương tĩnh lặng',
    category: 'art_atmosphere',
    artwork: oceanAbyssArt,
    heroTopArt: true,
    accentHex: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.20)',
    meaningClass: 'text-cyan-200',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(5, 18, 30, 0.08)',
    scrimMid: 'rgba(5, 19, 34, 0.62)',
    scrimBottom: 'rgba(4, 14, 26, 0.90)',
  },

  // =========================================================================
  // MINIMAL & VECTOR SHAPES (Ultra-Light Classic Styles)
  // =========================================================================
  {
    id: 'obsidian_glass',
    name: 'Obsidian Glass Minimal',
    tag: 'Tối giản',
    desc: 'Kính mờ tối không viền phong cách Linear / Raycast siêu gọn',
    category: 'minimal_hud',
    accentHex: '#818cf8',
    accentSoft: 'rgba(129, 140, 248, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'frosted_cloud',
    name: 'Đám Mây & Trăng Khuyết',
    tag: 'Phi chữ nhật',
    desc: 'Khung hình đám mây kính mờ cắt bo tròn cùng vệt sóng tiến độ',
    category: 'minimal_hud',
    accentHex: '#c4b5fd',
    accentSoft: 'rgba(196, 181, 253, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'chamfer_hud',
    name: 'Chamfered HUD Vát Góc',
    tag: 'Sci-Fi',
    desc: 'Khung vát góc 45° kiểu bảng điều khiển công nghệ',
    category: 'minimal_hud',
    accentHex: '#22d3ee',
    accentSoft: 'rgba(34, 211, 238, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-cyan-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'dynamic_capsule',
    name: 'Dynamic Capsule',
    tag: 'Tối giản',
    desc: 'Thanh thẻ bo tròn mảnh kèm viền phát sáng trái tinh tế',
    category: 'minimal_hud',
    accentHex: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'ribbon_bookmark',
    name: 'Ribbon Bookmark',
    tag: 'Origami',
    desc: 'Thẻ đánh dấu sách cắt đuôi én kèm khuy vàng thanh lịch',
    category: 'minimal_hud',
    accentHex: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-amber-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'chibi_fox_bubble',
    name: 'Cáo Vector & Bong Bóng',
    tag: 'Cổ điển',
    desc: 'Cáo tuyết vector 3 đuôi gọn nhẹ kèm bong bóng lời thoại',
    category: 'minimal_hud',
    accentHex: '#7dd3fc',
    accentSoft: 'rgba(125, 211, 252, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'chibi_owl',
    name: 'Cú Vector Học Giả',
    tag: 'Cổ điển',
    desc: 'Bé cú vector ngồi trên nóc thẻ tối giản',
    category: 'minimal_hud',
    accentHex: '#a5b4fc',
    accentSoft: 'rgba(165, 180, 252, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
  {
    id: 'cozy_chibi_cat',
    name: 'Mèo Vector Ấm Áp',
    tag: 'Cổ điển',
    desc: 'Mèo cam vector nằm gọn trên mép thẻ học bài',
    category: 'minimal_hud',
    accentHex: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.18)',
    meaningClass: 'text-emerald-300',
    ipaClass: 'text-sky-300',
    scrimTop: 'rgba(15, 19, 31, 0.92)',
    scrimMid: 'rgba(15, 19, 31, 0.94)',
    scrimBottom: 'rgba(12, 16, 27, 0.96)',
  },
];

export const THEME_MAP: Record<FrameTheme, ThemeMeta> = Object.fromEntries(
  THEME_CATALOG.map((item) => [item.id, item]),
) as Record<FrameTheme, ThemeMeta>;

export function isStudioArtworkTheme(theme: FrameTheme): boolean {
  return Boolean(THEME_MAP[theme]?.artwork);
}
