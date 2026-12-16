import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  Accent,
  AiConfig,
  AiExplanationResponse,
  AudioPlayResponse,
  BackupFileDto,
  FrameTheme,
  LearningModeConfig,
  LibrarySearchQuery,
  LibrarySearchResponse,
  MonitorInfoDto,
  OnboardingSetupPayload,
  OverviewDashboardDto,
  PiperInstallProgress,
  PlacementAnswerRecord,
  PlacementQuestionDto,
  PlacementSummaryDto,
  QuestionType,
  QuickDictEntryDto,
  QuickDictLookupResponse,
  ReviewHotkeyActionPayload,
  ReviewQuestionDto,
  ReviewSubmissionResult,
  SmartHideSettingsPatch,
  StudioSettingsPatch,
  UiSyncPayload,
  UpsertWordInput,
  VocabDisplayMode,
  VocabPackDto,
} from './types';

export const STATE_SYNC_EVENT = 'ieltsflow://state-sync';
export const REVIEW_HOTKEY_ACTION_EVENT = 'ieltsflow://review-hotkey-action';
export const CONTROL_CENTER_NAV_EVENT = 'ieltsflow://cc-navigate';
export const PIPER_PROGRESS_EVENT = 'ieltsflow://piper-progress';
export const QUICK_DICT_QUERY_EVENT = 'ieltsflow://quick-dict-query';

export async function getBootstrapState(): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('get_bootstrap_state');
}

export async function subscribeStateSync(
  handler: (payload: UiSyncPayload) => void,
): Promise<UnlistenFn> {
  return listen<UiSyncPayload>(STATE_SYNC_EVENT, (event) => {
    handler(event.payload);
  });
}

export async function subscribeReviewHotkeyAction(
  handler: (payload: ReviewHotkeyActionPayload) => void,
): Promise<UnlistenFn> {
  return listen<ReviewHotkeyActionPayload>(REVIEW_HOTKEY_ACTION_EVENT, (event) => {
    handler(event.payload);
  });
}

export async function setFrameTheme(theme: FrameTheme): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('set_frame_theme', { theme });
}

export async function setVocabMode(
  mode: VocabDisplayMode,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('set_vocab_mode', { mode });
}

export async function setLearningMode(
  mode: LearningModeConfig,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('set_learning_mode', { mode });
}

export async function playWordAudio(
  text: string,
  accent: Accent,
): Promise<AudioPlayResponse> {
  return invoke<AudioPlayResponse>('play_word_audio', { text, accent });
}

export async function listVocabPacks(): Promise<VocabPackDto[]> {
  return invoke<VocabPackDto[]>('list_vocab_packs');
}

export async function toggleVocabPack(
  slug: string,
  enabled: boolean,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('toggle_vocab_pack', { slug, enabled });
}

export async function toggleInteractiveMode(): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('toggle_interactive_mode');
}

export async function temporaryHideOverlays(
  minutes: number | null,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('temporary_hide_overlays', { minutes });
}

export async function togglePositionLock(
  label: 'vocab-overlay' | 'review-overlay',
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('toggle_position_lock', { label });
}

export async function saveCurrentOverlayRect(
  label: 'vocab-overlay' | 'review-overlay',
): Promise<void> {
  const win = getCurrentWindow();
  const [pos, size] = await Promise.all([win.outerPosition(), win.outerSize()]);
  await invoke('save_overlay_rect', {
    label,
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
  });
}

export async function resizeOverlayBy(
  label: 'vocab-overlay' | 'review-overlay',
  deltaWidth: number,
  deltaHeight: number,
  persist = true,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('resize_overlay_by', {
    label,
    deltaWidth,
    deltaHeight,
    persist,
  });
}

export async function startWindowDrag(): Promise<void> {
  await getCurrentWindow().startDragging();
}

export async function vocabNavigate(delta: number): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('vocab_navigate', { delta });
}

export async function vocabToggleFavorite(
  wordId: number,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('vocab_toggle_favorite', { wordId });
}

export async function vocabMarkStatus(
  wordId: number,
  status: 'known' | 'learning',
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('vocab_mark_status', { wordId, status });
}

export async function dismissReviewPreview(): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('dismiss_review_preview');
}

export async function snoozeReview(): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('snooze_review');
}

export async function enterReviewTypingFocus(): Promise<void> {
  return invoke<void>('enter_review_typing_focus');
}

export async function exitReviewTypingFocus(): Promise<void> {
  return invoke<void>('exit_review_typing_focus');
}

export async function submitReviewAnswer(params: {
  wordId: number;
  questionType: QuestionType;
  isCorrect: boolean;
  usedHint: boolean;
  responseMs: number;
  explicitRating?: number;
  typedAnswer?: string;
}): Promise<ReviewSubmissionResult> {
  return invoke<ReviewSubmissionResult>('submit_review_answer', {
    wordId: params.wordId,
    questionType: params.questionType,
    isCorrect: params.isCorrect,
    usedHint: params.usedHint,
    responseMs: params.responseMs,
    explicitRating: params.explicitRating ?? null,
    typedAnswer: params.typedAnswer ?? null,
  });
}

export async function submitReviewPreviewAnswer(
  wordId: number,
  isCorrect: boolean,
  responseMs?: number,
): Promise<ReviewSubmissionResult> {
  return invoke<ReviewSubmissionResult>('submit_review_preview_answer', {
    wordId,
    isCorrect,
    responseMs: responseMs ?? null,
  });
}

// --- Phase 4 Control Center IPC ---

export async function openControlCenter(initialTab?: string): Promise<void> {
  return invoke<void>('open_control_center', { initialTab: initialTab ?? null });
}

export async function listMonitors(): Promise<MonitorInfoDto[]> {
  return invoke<MonitorInfoDto[]>('list_monitors_cmd');
}

export async function completeOnboarding(
  setup: OnboardingSetupPayload,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('complete_onboarding_cmd', { setup });
}

export async function subscribeControlCenterNav(
  handler: (tab: string) => void,
): Promise<UnlistenFn> {
  return listen<string>(CONTROL_CENTER_NAV_EVENT, (ev) => handler(ev.payload));
}

export async function subscribePiperProgress(
  handler: (progress: PiperInstallProgress) => void,
): Promise<UnlistenFn> {
  return listen<PiperInstallProgress>(PIPER_PROGRESS_EVENT, (ev) => handler(ev.payload));
}

export async function getOverviewDashboard(): Promise<OverviewDashboardDto> {
  return invoke<OverviewDashboardDto>('get_overview_dashboard_cmd');
}

export async function searchVocabularyLibrary(
  query: LibrarySearchQuery,
): Promise<LibrarySearchResponse> {
  return invoke<LibrarySearchResponse>('search_vocabulary_library_cmd', { query });
}

export async function upsertVocabularyWord(input: UpsertWordInput): Promise<number> {
  return invoke<number>('upsert_vocabulary_word_cmd', { input });
}

export async function deleteCustomVocabularyWord(wordId: number): Promise<boolean> {
  return invoke<boolean>('delete_custom_vocabulary_word_cmd', { wordId });
}

export async function setVocabularyIgnored(
  wordId: number,
  ignored: boolean,
): Promise<void> {
  return invoke<void>('set_vocabulary_ignored_cmd', { wordId, ignored });
}

export async function resetVocabularyProgress(wordId: number): Promise<void> {
  return invoke<void>('reset_vocabulary_progress_cmd', { wordId });
}

export async function exportVocabularyData(
  format: 'csv' | 'json',
  query: LibrarySearchQuery,
): Promise<string> {
  return invoke<string>('export_vocabulary_data_cmd', { format, query });
}

export async function importVocabularyData(
  format: 'csv' | 'json',
  content: string,
  packName: string,
): Promise<number> {
  return invoke<number>('import_vocabulary_data_cmd', {
    format,
    content,
    packName,
  });
}

export async function getPracticeQuestion(req: {
  scope: string;
  stage?: string;
  topic?: string;
  forcedType?: string;
  step: number;
}): Promise<ReviewQuestionDto | null> {
  return invoke<ReviewQuestionDto | null>('get_practice_question_cmd', { req });
}

export async function submitPracticeAnswer(params: {
  wordId: number;
  questionType: QuestionType;
  isCorrect: boolean;
  usedHint: boolean;
  responseMs: number;
  explicitRating?: number;
  typedAnswer?: string;
}): Promise<ReviewSubmissionResult> {
  return invoke<ReviewSubmissionResult>('submit_practice_answer_cmd', {
    wordId: params.wordId,
    questionType: params.questionType,
    isCorrect: params.isCorrect,
    usedHint: params.usedHint,
    responseMs: params.responseMs,
    explicitRating: params.explicitRating ?? null,
    typedAnswer: params.typedAnswer ?? null,
  });
}

export async function updateStudioSettings(
  patch: StudioSettingsPatch,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('update_studio_settings_cmd', { patch });
}

export async function listDatabaseBackups(): Promise<BackupFileDto[]> {
  return invoke<BackupFileDto[]>('list_database_backups_cmd');
}

export async function createManualBackup(): Promise<BackupFileDto> {
  return invoke<BackupFileDto>('create_manual_backup_cmd');
}

export async function restoreDatabaseBackup(filename: string): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('restore_database_backup_cmd', { filename });
}

export async function getAutostartStatus(): Promise<boolean> {
  return invoke<boolean>('get_autostart_status_cmd');
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  return invoke<boolean>('set_autostart_enabled_cmd', { enabled });
}

export async function installPiperVoice(accent: Accent): Promise<string> {
  return invoke<string>('install_piper_voice_cmd', { accent });
}

export async function getDataLicenses(): Promise<string> {
  return invoke<string>('get_data_licenses_cmd');
}

export async function triggerReviewNow(forcedType?: string): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('trigger_review_now', {
    forcedType: forcedType ?? null,
  });
}

// --- Phase 5 Smart Features IPC ---

export async function openQuickDict(query?: string): Promise<void> {
  return invoke<void>('open_quick_dict_cmd', { query: query ?? null });
}

export async function closeQuickDict(): Promise<void> {
  return invoke<void>('close_quick_dict_cmd');
}

export async function subscribeQuickDictQuery(
  handler: (q: string) => void,
): Promise<UnlistenFn> {
  return listen<string>(QUICK_DICT_QUERY_EVENT, (ev) => handler(ev.payload));
}

export async function quickDictLookup(query: string): Promise<QuickDictLookupResponse> {
  return invoke<QuickDictLookupResponse>('quick_dict_lookup_cmd', { query });
}

export async function quickDictAddWord(entry: QuickDictEntryDto): Promise<number> {
  return invoke<number>('quick_dict_add_word_cmd', {
    input: {
      headword: entry.headword,
      pos: entry.pos,
      ipaUk: entry.ipaUk,
      ipaUs: entry.ipaUs,
      meaningVi: entry.meaningVi,
      meaningDetail: entry.meaningDetail,
      exampleEn: entry.exampleEn,
      collocation: entry.collocation,
    },
  });
}

export async function updateSmartHideSettings(
  patch: SmartHideSettingsPatch,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('update_smart_hide_settings_cmd', { patch });
}

export async function setDndMinutes(minutes: number | null): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('set_dnd_minutes_cmd', { minutes });
}

export async function placementNextQuestion(
  history: PlacementAnswerRecord[],
): Promise<PlacementQuestionDto | null> {
  return invoke<PlacementQuestionDto | null>('placement_next_question_cmd', { history });
}

export async function placementEvaluate(
  history: PlacementAnswerRecord[],
): Promise<PlacementSummaryDto> {
  return invoke<PlacementSummaryDto>('placement_evaluate_cmd', { history });
}

export async function placementFinish(
  summary: PlacementSummaryDto,
  applyRecommendation: boolean,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('placement_finish_cmd', {
    summary,
    applyRecommendation,
  });
}

export async function placementSkip(): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('placement_skip_cmd');
}

export async function saveAiSettings(
  config: AiConfig,
  apiKey?: string,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('save_ai_settings_cmd', {
    config,
    apiKey: apiKey ?? null,
  });
}

export async function clearAiApiKey(): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('clear_ai_api_key_cmd');
}

export async function hasAiApiKey(): Promise<boolean> {
  return invoke<boolean>('has_ai_api_key_cmd');
}

export async function explainWordWithAi(
  word: string,
  offlineMeaning?: string,
): Promise<AiExplanationResponse> {
  return invoke<AiExplanationResponse>('explain_word_with_ai_cmd', {
    word,
    offlineMeaning: offlineMeaning ?? null,
  });
}
