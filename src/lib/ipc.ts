import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  Accent,
  AudioPlayResponse,
  FrameTheme,
  LearningModeConfig,
  UiSyncPayload,
  VocabDisplayMode,
  VocabPackDto,
} from './types';

export const STATE_SYNC_EVENT = 'ieltsflow://state-sync';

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
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('resize_overlay_by', {
    label,
    deltaWidth,
    deltaHeight,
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

export async function submitReviewPreviewAnswer(
  wordId: number,
  isCorrect: boolean,
  responseMs?: number,
): Promise<UiSyncPayload> {
  return invoke<UiSyncPayload>('submit_review_preview_answer', {
    wordId,
    isCorrect,
    responseMs: responseMs ?? null,
  });
}
