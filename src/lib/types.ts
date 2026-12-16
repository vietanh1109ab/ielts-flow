export type FrameTheme =
  | 'obsidian_glass'
  | 'chibi_owl'
  | 'dynamic_capsule'
  | 'cozy_chibi_cat'
  | 'chibi_fox_bubble'
  | 'chamfer_hud'
  | 'frosted_cloud'
  | 'ribbon_bookmark';

export type ColorScheme = 'dark' | 'light';

export type VocabDisplayMode = 'micro' | 'compact' | 'full';

export type AnchorCorner =
  | 'top_right'
  | 'top_left'
  | 'bottom_left'
  | 'bottom_right';

export type StudyIntensity =
  | 'ambient_chill'
  | 'balanced_ielts'
  | 'intensive_sprint'
  | 'review_only'
  | 'passive_only';

export type ContentFocusMode =
  | 'mixed_ielts'
  | 'words_only'
  | 'phrases_and_chunks';

export type Accent = 'uk' | 'us';

export interface LearningModeConfig {
  intensity: StudyIntensity;
  contentFocus: ContentFocusMode;
  activeStages: string[];
  activeTopics: string[];
  dailyNewOverride: number | null;
}

export interface OverlayPlacement {
  monitorId: string | null;
  anchor: AnchorCorner;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  visible: boolean;
  positionLocked: boolean;
}

export interface AppSettings {
  theme: FrameTheme;
  colorScheme: ColorScheme;
  opacity: number;
  vocabMode: VocabDisplayMode;
  rotationIntervalSec: number;
  interactiveTimeoutSec: number;
  hotkeyInteractive: string;
  hotkeyQuickHide: string;
  learningMode: LearningModeConfig;
  vocabOverlay: OverlayPlacement;
  reviewOverlay: OverlayPlacement;
}

export interface WordCardDto {
  id: number;
  lemma: string;
  pos: string;
  itemType: string;
  ipaUk: string;
  ipaUs: string;
  meaningVi: string;
  exampleEn: string;
  collocation: string;
  stage: string;
  cefrRef: string;
  topic: string;
  isFavorite: boolean;
  status: string;
}

export interface AudioCapabilityStatus {
  winrtUkInstalled: boolean;
  winrtUsInstalled: boolean;
  piperUkInstalled: boolean;
  piperUsInstalled: boolean;
  cacheDir: string;
}

export interface AudioPlayResponse {
  ok: boolean;
  tierUsed: string;
  usedFallbackAccent: boolean;
  message: string | null;
}

export interface LearningSummaryDto {
  totalDeckSize: number;
  newWordsToday: number;
  effectiveNewCap: number;
  dueReviewsCount: number;
  reviewsCompletedToday: number;
  masteredTotal: number;
  audioStatus: AudioCapabilityStatus;
}

export interface VocabPackDto {
  id: number;
  slug: string;
  name: string;
  description: string;
  packType: string;
  isEnabled: boolean;
  isBuiltin: boolean;
  wordCount: number;
}

export interface ReviewOptionDto {
  index: number;
  label: string;
  isCorrect: boolean;
}

export interface ReviewPreviewDto {
  wordId: number;
  prompt: string;
  questionTypeLabel: string;
  options: ReviewOptionDto[];
  exampleEn: string;
}

export interface UiSyncPayload {
  settings: AppSettings;
  interactiveMode: boolean;
  temporarilyHidden: boolean;
  currentWord: WordCardDto;
  dailyProgressCount: number;
  dailyProgressTarget: number;
  reviewPreview: ReviewPreviewDto;
  learningSummary: LearningSummaryDto;
  hotkeyWarnings: string[];
}
