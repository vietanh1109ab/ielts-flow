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

export type QuestionType =
  | 'en_to_vi'
  | 'vi_to_en'
  | 'sentence_cloze'
  | 'collocation_match'
  | 'audio_recognition'
  | 'typing_recall'
  | 'self_recall';

export interface ReviewHotkeyActionPayload {
  action: 'pick_option' | 'flip_or_hint' | 'focus_typing';
  index: number | null;
}

export interface ReviewSubmissionResult {
  accepted: boolean;
  isCorrect: boolean;
  rating: number;
  feedbackMessage: string;
}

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
  reviewIntervalMin: number | null;
  reviewAutoHideSec: number;
  idleThresholdSec: number;
  snoozeMinutes: number;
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

export interface ReviewQuestionDto {
  wordId: number;
  questionType: QuestionType;
  questionTier: number;
  questionTypeLabel: string;
  prompt: string;
  promptSub: string | null;
  options: ReviewOptionDto[];
  exampleEn: string;
  lemma: string;
  pos: string;
  itemType: string;
  ipaUk: string;
  meaningVi: string;
  collocation: string;
  hintText: string | null;
  maskedHint: string | null;
  expectedAnswer: string | null;
  autoPlayAudio: boolean;
}

export interface UiSyncPayload {
  settings: AppSettings;
  interactiveMode: boolean;
  temporarilyHidden: boolean;
  typingFocusActive: boolean;
  currentWord: WordCardDto;
  dailyProgressCount: number;
  dailyProgressTarget: number;
  reviewPreview: ReviewQuestionDto;
  learningSummary: LearningSummaryDto;
  hotkeyWarnings: string[];
}
