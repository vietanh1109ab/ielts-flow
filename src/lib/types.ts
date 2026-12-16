export type FrameTheme =
  // 12 High-Craft Studio Artwork & Chibi Themes (v1.2.0)
  | 'spirit_fox_studio'
  | 'shiba_cafe'
  | 'starlight_cat'
  | 'scholar_owl_studio'
  | 'sakura_night'
  | 'lofi_study'
  | 'aurora_nordic'
  | 'cyber_deck'
  | 'matcha_zen'
  | 'oxford_academia'
  | 'twilight_cloud'
  | 'ocean_abyss'
  // 8 Classic Minimal & Vector Themes
  | 'obsidian_glass'
  | 'chibi_owl'
  | 'dynamic_capsule'
  | 'cozy_chibi_cat'
  | 'chibi_fox_bubble'
  | 'chamfer_hud'
  | 'frosted_cloud'
  | 'ribbon_bookmark';

export type ScreenRegion = 'full' | 'left_half' | 'right_half';

export type DisplayLayout = 'widget' | 'companion_panel';

export interface MonitorInfoDto {
  id: string;
  friendlyName: string;
  positionLabel: string;
  isPrimary: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  scaleFactor: number;
  recommendedLeftHalf: boolean;
}

export interface OnboardingSetupPayload {
  monitorId: string | null;
  region: ScreenRegion;
  displayLayout: DisplayLayout;
  alwaysInteractive: boolean;
  theme: FrameTheme;
  colorScheme: ColorScheme;
  vocabMode: VocabDisplayMode;
  learningMode?: LearningModeConfig;
  closeWizard?: boolean;
}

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
  maxCefrLevel?: string | null;
  dailyNewOverride: number | null;
}

export interface OverlayPlacement {
  monitorId: string | null;
  region: ScreenRegion;
  anchor: AnchorCorner;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  visible: boolean;
  positionLocked: boolean;
}

export interface AiConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
}

export interface AppSettings {
  theme: FrameTheme;
  colorScheme: ColorScheme;
  opacity: number;
  borderOpacity: number;
  vocabMode: VocabDisplayMode;
  rotationIntervalSec: number;
  interactiveTimeoutSec: number;
  hotkeyInteractive: string;
  hotkeyQuickHide: string;
  hotkeyReplayAudio: string;
  hotkeyQuickDict: string;
  autoSpeakOnWordChange: boolean;
  autoSpeakAccent: Accent;
  reviewIntervalMin: number | null;
  reviewAutoHideSec: number;
  idleThresholdSec: number;
  snoozeMinutes: number;
  smartHideEnabled: boolean;
  smartHideAllMonitors: boolean;
  dndUntilEpoch: number | null;
  excludedProcesses: string[];
  aiConfig: AiConfig;
  placementCompleted: boolean;
  displayLayout: DisplayLayout;
  alwaysInteractive: boolean;
  onboardingCompletedV2: boolean;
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
  exampleVi: string;
  collocation: string;
  stage: string;
  cefrRef: string;
  topic: string;
  isFavorite: boolean;
  status: string;
  quizCorrectCount: number;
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
  exampleVi: string;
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
  smartHideActive: boolean;
  smartHideReason: string | null;
  aiKeyConfigured: boolean;
  reviewActive: boolean;
  typingFocusActive: boolean;
  currentWord: WordCardDto;
  dailyProgressCount: number;
  dailyProgressTarget: number;
  reviewPreview: ReviewQuestionDto;
  learningSummary: LearningSummaryDto;
  hotkeyWarnings: string[];
}

export interface DailyMetricPoint {
  dateYmd: string;
  newWords: number;
  reviewsCompleted: number;
  reviewsCorrect: number;
  activeStudySeconds: number;
}

export interface StageProgressPoint {
  stage: string;
  label: string;
  total: number;
  learned: number;
  mastered: number;
}

export interface OverviewDashboardDto {
  totalDeckSize: number;
  newWordsToday: number;
  effectiveNewCap: number;
  reviewsToday: number;
  reviewsCorrectToday: number;
  accuracyPct: number;
  masteredTotal: number;
  learningTotal: number;
  dueCount: number;
  strugglingCount: number;
  streakDays: number;
  activeStudySecondsToday: number;
  dailyHistory: DailyMetricPoint[];
  stageBreakdown: StageProgressPoint[];
}

export interface LibrarySearchQuery {
  search: string;
  stage: string;
  topic: string;
  itemType: string;
  statusFilter: string;
  limit: number;
  offset: number;
}

export interface LibraryWordRow {
  id: number;
  lemma: string;
  pos: string;
  itemType: string;
  ipaUk: string;
  ipaUs: string;
  meaningVi: string;
  meaningViDetail: string;
  exampleEn: string;
  exampleVi: string;
  collocation: string;
  stage: string;
  cefrRef: string;
  topic: string;
  isCustom: boolean;
  verificationStatus: string;
  isFavorite: boolean;
  isIgnored: boolean;
  status: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  quizCorrectCount: number;
  recognitionScore: number;
  productionScore: number;
  dueAtEpoch: number;
}

export interface LibrarySearchResponse {
  items: LibraryWordRow[];
  totalCount: number;
}

export interface UpsertWordInput {
  id: number | null;
  lemma: string;
  pos: string;
  itemType: string;
  ipaUk: string;
  ipaUs: string;
  meaningVi: string;
  meaningViDetail: string;
  exampleEn: string;
  exampleVi?: string;
  collocation: string;
  stage: string;
  cefrRef: string;
  topic: string;
}

export interface StudioSettingsPatch {
  theme?: FrameTheme;
  colorScheme?: ColorScheme;
  opacity?: number;
  borderOpacity?: number;
  vocabMode?: VocabDisplayMode;
  rotationIntervalSec?: number;
  reviewIntervalMin?: number;
  reviewAutoHideSec?: number;
  interactiveTimeoutSec?: number;
  idleThresholdSec?: number;
  snoozeMinutes?: number;
  hotkeyInteractive?: string;
  hotkeyQuickHide?: string;
  hotkeyReplayAudio?: string;
  hotkeyQuickDict?: string;
  autoSpeakOnWordChange?: boolean;
  autoSpeakAccent?: Accent;
  vocabVisible?: boolean;
  vocabLocked?: boolean;
  vocabAnchor?: AnchorCorner;
  vocabMonitorId?: string;
  vocabRegion?: ScreenRegion;
  displayLayout?: DisplayLayout;
  alwaysInteractive?: boolean;
  vocabWidth?: number;
  vocabHeight?: number;
  reviewLocked?: boolean;
  reviewAnchor?: AnchorCorner;
}

export interface BackupFileDto {
  filename: string;
  sizeBytes: number;
}

export interface PiperInstallProgress {
  accent: string;
  stage: string;
  percent: number;
  message: string;
}

// --- Phase 5 Smart Features DTOs ---

export interface QuickDictEntryDto {
  source: string;
  wordId: number | null;
  headword: string;
  pos: string;
  ipaUk: string;
  ipaUs: string;
  meaningVi: string;
  meaningDetail: string;
  exampleEn: string;
  collocation: string;
  stage: string | null;
  cefrRef: string | null;
  topic: string | null;
  inLearningDeck: boolean;
}

export interface QuickDictLookupResponse {
  query: string;
  exact: QuickDictEntryDto | null;
  suggestions: QuickDictEntryDto[];
  dictTotalEntries: number;
}

export interface SmartHideSettingsPatch {
  smartHideEnabled?: boolean;
  smartHideAllMonitors?: boolean;
  excludedProcesses?: string[];
}

export interface PlacementAnswerRecord {
  wordId: number;
  stageIdx: number;
  isCorrect: boolean;
}

export interface PlacementQuestionDto {
  stepIndex: number;
  totalQuestions: number;
  stageIdx: number;
  stageLabel: string;
  question: ReviewQuestionDto;
}

export interface StagePlacementStat {
  stage: string;
  asked: number;
  correct: number;
}

export interface PlacementSummaryDto {
  totalQuestions: number;
  correctAnswers: number;
  estimatedStage: string;
  estimatedStageLabel: string;
  recommendedStages: string[];
  recommendedDailyCap: number;
  skipFoundationWords: boolean;
  disclaimer: string;
  stageAccuracy: StagePlacementStat[];
}

export interface AiExplanationResponse {
  word: string;
  explanationMd: string;
  modelUsed: string;
  verificationStatus: string;
}
