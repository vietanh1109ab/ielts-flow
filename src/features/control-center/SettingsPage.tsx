import React, { useCallback, useEffect, useState } from 'react';
import {
  BellOff,
  CheckCircle2,
  Database,
  Download,
  FileText,
  HardDrive,
  KeyRound,
  Plus,
  Power,
  RotateCcw,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  Accent,
  BackupFileDto,
  PiperInstallProgress,
  UiSyncPayload,
} from '../../lib/types';
import {
  clearAiApiKey,
  createManualBackup,
  getAutostartStatus,
  getDataLicenses,
  installPiperVoice,
  listDatabaseBackups,
  playWordAudio,
  restoreDatabaseBackup,
  saveAiSettings,
  setAutostartEnabled,
  setDndMinutes,
  subscribePiperProgress,
  updateSmartHideSettings,
} from '../../lib/ipc';

interface SettingsPageProps {
  syncState: UiSyncPayload;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ syncState }) => {
  const { audioStatus } = syncState.learningSummary;

  const [autostart, setAutostart] = useState<boolean>(false);
  const [backups, setBackups] = useState<BackupFileDto[]>([]);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [installingAccent, setInstallingAccent] = useState<Accent | null>(null);
  const [piperProgress, setPiperProgress] = useState<PiperInstallProgress | null>(null);

  const [licensesText, setLicensesText] = useState<string | null>(null);

  // Phase 5: Smart Hide & App Exclusion & Optional AI (dirty guard prevents background sync overwrites!)
  const [newExeInput, setNewExeInput] = useState<string>('');
  const [aiDirty, setAiDirty] = useState<boolean>(false);
  const [aiEnabled, setAiEnabled] = useState<boolean>(syncState.settings.aiConfig.enabled);
  const [aiBaseUrl, setAiBaseUrl] = useState<string>(syncState.settings.aiConfig.baseUrl);
  const [aiModel, setAiModel] = useState<string>(syncState.settings.aiConfig.model);
  const [aiKeyDraft, setAiKeyDraft] = useState<string>('');

  useEffect(() => {
    if (aiDirty) return;
    setAiEnabled(syncState.settings.aiConfig.enabled);
    setAiBaseUrl(syncState.settings.aiConfig.baseUrl);
    setAiModel(syncState.settings.aiConfig.model);
  }, [
    aiDirty,
    syncState.settings.aiConfig.enabled,
    syncState.settings.aiConfig.baseUrl,
    syncState.settings.aiConfig.model,
  ]);

  const refreshBackups = useCallback(async () => {
    try {
      const list = await listDatabaseBackups();
      setBackups(list);
    } catch (err) {
      setStatusMessage(`Lỗi đọc sao lưu: ${String(err)}`);
    }
  }, []);

  useEffect(() => {
    void getAutostartStatus().then(setAutostart).catch(() => {});
    void refreshBackups();

    let active = true;
    let unlisten: (() => void) | null = null;
    void subscribePiperProgress((prog) => {
      if (active) setPiperProgress(prog);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [refreshBackups]);

  const handleToggleAutostart = async () => {
    try {
      const next = await setAutostartEnabled(!autostart);
      setAutostart(next);
      setStatusMessage(
        next ? 'Đã bật tự khởi động cùng Windows.' : 'Đã tắt tự khởi động cùng Windows.',
      );
    } catch (err) {
      setStatusMessage(`Không thể cập nhật Auto-Start: ${String(err)}`);
    }
  };

  const handleCreateBackup = async () => {
    try {
      const created = await createManualBackup();
      setStatusMessage(`Đã tạo sao lưu ${created.filename} (${formatBytes(created.sizeBytes)}).`);
      await refreshBackups();
    } catch (err) {
      setStatusMessage(`Sao lưu thất bại: ${String(err)}`);
    }
  };

  const handleRestore = async (filename: string) => {
    try {
      await restoreDatabaseBackup(filename);
      setConfirmRestore(null);
      setStatusMessage(`Đã khôi phục dữ liệu từ ${filename} thành công.`);
      await refreshBackups();
    } catch (err) {
      setStatusMessage(`Khôi phục thất bại: ${String(err)}`);
    }
  };

  const handleInstallPiper = async (accent: Accent) => {
    if (installingAccent) return;
    setInstallingAccent(accent);
    setPiperProgress({
      accent,
      stage: 'starting',
      percent: 2,
      message: `Đang kết nối tải giọng Piper ${accent.toUpperCase()}...`,
    });
    try {
      const msg = await installPiperVoice(accent);
      setStatusMessage(msg);
    } catch (err) {
      setStatusMessage(`Cài Piper ${accent.toUpperCase()} thất bại: ${String(err)}`);
    } finally {
      setInstallingAccent(null);
    }
  };

  const handleOpenLicenses = async () => {
    try {
      const md = await getDataLicenses();
      setLicensesText(md);
    } catch (err) {
      setStatusMessage(`Không đọc được giấy phép dữ liệu: ${String(err)}`);
    }
  };

  const handleAddExcludedProcess = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newExeInput.trim().toLowerCase();
    if (!cleaned) return;
    const next = Array.from(new Set([...syncState.settings.excludedProcesses, cleaned]));
    try {
      await updateSmartHideSettings({ excludedProcesses: next });
      setNewExeInput('');
      setStatusMessage(`Đã thêm ${cleaned} vào danh sách loại trừ.`);
    } catch (err) {
      setStatusMessage(`Lỗi cập nhật App Exclusion: ${String(err)}`);
    }
  };

  const handleRemoveExcludedProcess = async (exe: string) => {
    const next = syncState.settings.excludedProcesses.filter((p) => p !== exe);
    try {
      await updateSmartHideSettings({ excludedProcesses: next });
    } catch (err) {
      setStatusMessage(`Lỗi cập nhật App Exclusion: ${String(err)}`);
    }
  };

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveAiSettings(
        { enabled: aiEnabled, baseUrl: aiBaseUrl, model: aiModel },
        aiKeyDraft.trim() ? aiKeyDraft.trim() : undefined,
      );
      setAiKeyDraft('');
      setAiDirty(false);
      setStatusMessage('Đã lưu cấu hình AI (API key lưu an toàn trong Windows Credential Manager).');
    } catch (err) {
      setStatusMessage(`Lỗi lưu AI API: ${String(err)}`);
    }
  };

  const handleClearAiKey = async () => {
    try {
      await clearAiApiKey();
      setStatusMessage('Đã xóa API key khỏi Windows Credential Manager.');
    } catch (err) {
      setStatusMessage(`Lỗi xóa API key: ${String(err)}`);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-indigo-400" />
          <span>Settings — Hệ thống, Âm thanh & Dữ liệu</span>
        </h1>
        <p className="text-[12.5px] text-slate-400 mt-0.5">
          100% offline-first: toàn bộ dữ liệu học và âm thanh đều lưu cục bộ trên máy tính của bạn.
        </p>
      </div>

      {statusMessage && (
        <div className="px-4 py-2.5 rounded-xl bg-indigo-500/15 border border-indigo-400/35 text-indigo-100 text-[12.5px] flex items-center justify-between">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3-Tier Offline Audio Engine */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-white flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-sky-400" />
              <span>Phát âm Anh-Anh (UK) & Anh-Mỹ (US) Offline</span>
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-0.5">
              Ưu tiên Cache cục bộ → Piper Neural TTS (chất lượng cao offline) → Windows WinRT Speech.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void playWordAudio('significant', 'uk')}
              className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 text-[12px] cursor-pointer"
            >
              Nghe thử UK
            </button>
            <button
              type="button"
              onClick={() => void playWordAudio('significant', 'us')}
              className="px-3 py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-indigo-100 text-[12px] cursor-pointer"
            >
              Nghe thử US
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* UK Voice Card */}
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-white">Giọng Anh-Anh (en-GB)</span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full ${
                  audioStatus.piperUkInstalled
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : audioStatus.winrtUkInstalled
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                {audioStatus.piperUkInstalled
                  ? 'Piper Neural UK ✓'
                  : audioStatus.winrtUkInstalled
                    ? 'Windows WinRT UK'
                    : 'Chưa có giọng UK riêng'}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-400">
              Model mã nguồn mở <span className="font-mono text-slate-300">en_GB-alba-medium</span> (~63 MB), chạy 100% offline.
            </p>
            <button
              type="button"
              disabled={Boolean(installingAccent)}
              onClick={() => void handleInstallPiper('uk')}
              className="mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-45 text-[12px] text-white font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {audioStatus.piperUkInstalled
                  ? 'Cài lại Piper UK'
                  : 'Tải giọng Anh-Anh (Piper UK)'}
              </span>
            </button>
          </div>

          {/* US Voice Card */}
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-white">Giọng Anh-Mỹ (en-US)</span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full ${
                  audioStatus.piperUsInstalled
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : audioStatus.winrtUsInstalled
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                {audioStatus.piperUsInstalled
                  ? 'Piper Neural US ✓'
                  : audioStatus.winrtUsInstalled
                    ? 'Windows WinRT US'
                    : 'Chưa có giọng US'}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-400">
              Model mã nguồn mở <span className="font-mono text-slate-300">en_US-lessac-medium</span> (~63 MB), phát âm chuẩn tự nhiên.
            </p>
            <button
              type="button"
              disabled={Boolean(installingAccent)}
              onClick={() => void handleInstallPiper('us')}
              className="mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-45 text-[12px] text-white font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {audioStatus.piperUsInstalled
                  ? 'Cài lại Piper US'
                  : 'Tải giọng Anh-Mỹ (Piper US)'}
              </span>
            </button>
          </div>
        </div>

        {piperProgress && (
          <div className="p-3 rounded-xl bg-[#0a0d16] border border-indigo-400/30 flex flex-col gap-1.5">
            <div className="flex justify-between text-[11.5px] text-indigo-200">
              <span>{piperProgress.message}</span>
              <span className="font-mono-num">{piperProgress.percent}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, piperProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        <div className="text-[11px] text-slate-500 font-mono truncate">
          Cache thư mục: {audioStatus.cacheDir}
        </div>
      </section>

      {/* Phase 5: Smart Hide, App Exclusion & Do Not Disturb */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Smart Hide, Chống làm phiền (DND) & Loại trừ ứng dụng</span>
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-0.5">
              Tự động ẩn an toàn khi chơi game, xem video toàn màn hình hoặc trình chiếu — tuyệt đối không inject DLL hay hook vào tiến trình game.
            </p>
          </div>
          {syncState.smartHideActive && syncState.smartHideReason && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[11px] shrink-0">
              {syncState.smartHideReason}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-medium text-white">Tự ẩn khi toàn màn hình / Game</div>
              <div className="text-[11px] text-slate-400">Phát hiện Direct3D, Borderless & Presentation</div>
            </div>
            <button
              type="button"
              onClick={() =>
                void updateSmartHideSettings({
                  smartHideEnabled: !syncState.settings.smartHideEnabled,
                })
              }
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border cursor-pointer ${
                syncState.settings.smartHideEnabled
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                  : 'bg-white/[0.05] border-white/10 text-slate-400'
              }`}
            >
              {syncState.settings.smartHideEnabled ? 'Đang BẬT' : 'Đang TẮT'}
            </button>
          </div>

          <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-medium text-white">Ẩn trên tất cả màn hình (Multi-monitor)</div>
              <div className="text-[11px] text-slate-400">
                Tắt = chỉ ẩn khung nằm cùng màn hình với app toàn màn hình
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void updateSmartHideSettings({
                  smartHideAllMonitors: !syncState.settings.smartHideAllMonitors,
                })
              }
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border cursor-pointer ${
                syncState.settings.smartHideAllMonitors
                  ? 'bg-indigo-500/25 border-indigo-400/45 text-indigo-100'
                  : 'bg-white/[0.05] border-white/10 text-slate-300'
              }`}
            >
              {syncState.settings.smartHideAllMonitors ? 'Mọi màn hình' : 'Theo từng màn hình'}
            </button>
          </div>
        </div>

        {/* Do Not Disturb Quick Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-300 mr-1">
            <BellOff className="w-3.5 h-3.5 text-amber-300" />
            <span>Do Not Disturb:</span>
          </span>
          {[
            { mins: 30, label: '30 phút' },
            { mins: 60, label: '1 giờ' },
            { mins: 480, label: '8 giờ' },
          ].map((opt) => (
            <button
              key={opt.mins}
              type="button"
              onClick={() =>
                void setDndMinutes(opt.mins).then(() =>
                  setStatusMessage(`Đã bật Không làm phiền (DND) trong ${opt.label}.`),
                )
              }
              className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-amber-500/20 border border-white/10 text-[11.5px] text-slate-200 cursor-pointer"
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              void setDndMinutes(null).then(() =>
                setStatusMessage('Đã tắt chế độ Không làm phiền (DND).'),
              )
            }
            className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-[11.5px] text-emerald-200 cursor-pointer"
          >
            Tắt DND ngay
          </button>
        </div>

        {/* App Exclusion Editor */}
        <div className="flex flex-col gap-2 pt-1 border-t border-white/[0.06]">
          <div className="text-[12px] font-medium text-slate-300">
            Danh sách tiến trình loại trừ (.exe) — Tự động ẩn khi ứng dụng đang mở ở tiền cảnh:
          </div>
          <form onSubmit={handleAddExcludedProcess} className="flex items-center gap-2">
            <input
              type="text"
              value={newExeInput}
              onChange={(e) => setNewExeInput(e.target.value)}
              placeholder="Ví dụ: valorant-win64-shipping.exe, vlc.exe, zoom.exe..."
              className="flex-1 px-3 py-1.5 rounded-xl bg-[#0a0d16] border border-white/10 text-[12px] text-white font-mono placeholder:text-slate-500 outline-none focus:border-indigo-400"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-[12px] text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm .exe</span>
            </button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {syncState.settings.excludedProcesses.map((exe) => (
              <span
                key={exe}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0a0d16] border border-white/10 text-[11px] font-mono text-slate-300"
              >
                <span>{exe}</span>
                <button
                  type="button"
                  onClick={() => void handleRemoveExcludedProcess(exe)}
                  className="text-slate-500 hover:text-rose-300 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Phase 5: Optional OpenAI-Compatible AI API (Windows Credential Manager) */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>Tích hợp AI API tùy chọn (OpenAI-compatible / Ollama)</span>
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-0.5">
              Chỉ dùng khi bạn chủ động bấm &ldquo;Giải thích AI&rdquo; trong Quick Dictionary. Tuyệt đối không tự gửi clipboard hay nội dung màn hình.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] shrink-0 ${
              syncState.aiKeyConfigured
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                : 'bg-white/[0.06] text-slate-400'
            }`}
          >
            {syncState.aiKeyConfigured ? 'Key đã lưu an toàn (Credential Manager)' : 'Chưa lưu API Key'}
          </span>
        </div>

        <form onSubmit={handleSaveAi} className="flex flex-col gap-3 text-[12px]">
          <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => {
                setAiDirty(true);
                setAiEnabled(e.target.checked);
              }}
              className="accent-indigo-500 w-4 h-4"
            />
            <span>Cho phép gọi AI giải thích sâu khi tôi bấm nút trong Quick Dictionary</span>
          </label>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">API Base URL (HTTPS hoặc localhost)</span>
              <input
                type="text"
                value={aiBaseUrl}
                onChange={(e) => {
                  setAiDirty(true);
                  setAiBaseUrl(e.target.value);
                }}
                placeholder="https://api.openai.com/v1"
                className="px-3 py-1.5 rounded-xl bg-[#0a0d16] border border-white/10 text-white font-mono outline-none focus:border-indigo-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Model</span>
              <input
                type="text"
                value={aiModel}
                onChange={(e) => {
                  setAiDirty(true);
                  setAiModel(e.target.value);
                }}
                placeholder="gpt-4o-mini"
                className="px-3 py-1.5 rounded-xl bg-[#0a0d16] border border-white/10 text-white font-mono outline-none focus:border-indigo-400"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-amber-300" />
              <span>API Key (để trống nếu giữ nguyên key cũ; lưu bằng Windows Credential Manager)</span>
            </span>
            <input
              type="password"
              value={aiKeyDraft}
              onChange={(e) => setAiKeyDraft(e.target.value)}
              placeholder={syncState.aiKeyConfigured ? '•••••••••••••••• (đã lưu)' : 'sk-...'}
              className="px-3 py-1.5 rounded-xl bg-[#0a0d16] border border-white/10 text-white font-mono outline-none focus:border-indigo-400"
            />
          </label>

          <div className="flex items-center justify-end gap-2">
            {syncState.aiKeyConfigured && (
              <button
                type="button"
                onClick={() => void handleClearAiKey()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa Key</span>
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-medium cursor-pointer"
            >
              Lưu cấu hình AI
            </button>
          </div>
        </form>
      </section>

      {/* Windows System & Auto-Start */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-300">
            <Power className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[13.5px] font-semibold text-white">
              Tự khởi động cùng Windows (Auto-Start)
            </div>
            <div className="text-[12px] text-slate-400 mt-0.5">
              Chạy nền nhẹ trong System Tray ngay khi bạn mở máy tính để duy trì thói quen học mỗi ngày.
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleAutostart()}
          className={`px-4 py-2 rounded-xl text-[12.5px] font-medium border transition-colors cursor-pointer shrink-0 ${
            autostart
              ? 'bg-emerald-500/22 border-emerald-400/50 text-emerald-100'
              : 'bg-white/[0.05] border-white/10 text-slate-300 hover:text-white'
          }`}
        >
          {autostart ? 'Đang BẬT' : 'Đang TẮT'}
        </button>
      </section>

      {/* Database Backup & Restore */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-400" />
              <span>Sao lưu & Khôi phục dữ liệu SQLite</span>
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-0.5">
              Ứng dụng tự sao lưu an toàn hằng ngày bằng <span className="font-mono">VACUUM INTO</span> và kiểm tra <span className="font-mono">PRAGMA integrity_check</span> trước khi khôi phục.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-100 text-[12px] font-medium cursor-pointer shrink-0"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Tạo bản sao lưu ngay</span>
          </button>
        </div>

        <div className="divide-y divide-white/[0.06] rounded-xl bg-[#0a0d16] border border-white/[0.07] max-h-[220px] overflow-y-auto">
          {backups.length === 0 ? (
            <div className="p-4 text-center text-[12px] text-slate-500">
              Chưa có tệp sao lưu nào.
            </div>
          ) : (
            backups.map((b) => (
              <div
                key={b.filename}
                className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]"
              >
                <div className="min-w-0">
                  <div className="font-mono text-slate-200 truncate">{b.filename}</div>
                  <div className="text-[10.5px] text-slate-500">{formatBytes(b.sizeBytes)}</div>
                </div>
                {confirmRestore === b.filename ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRestore(b.filename)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500 text-white text-[11px] font-medium cursor-pointer"
                    >
                      Xác nhận khôi phục
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRestore(null)}
                      className="px-2 py-1 rounded-lg bg-white/10 text-slate-300 text-[11px] cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(b.filename)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[11.5px] cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Khôi phục</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Open Data Licenses */}
      <section className="rounded-2xl bg-[#121624] border border-white/[0.07] p-5 flex items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-sky-500/15 text-sky-300">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[13.5px] font-semibold text-white">
              Nguồn dữ liệu & Giấy phép mã nguồn mở
            </div>
            <div className="text-[12px] text-slate-400 mt-0.5">
              NGSL / NAWL (CC BY-SA 4.0), Free Vietnamese Dictionary Project (GPL/GFDL), ipa-dict (MIT), Piper Voices.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleOpenLicenses()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[12px] text-slate-200 cursor-pointer shrink-0"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-sky-300" />
          <span>Xem giấy phép</span>
        </button>
      </section>

      {/* Licenses Modal */}
      {licensesText && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-2xl max-h-[80vh] rounded-2xl bg-[#121624] border border-white/15 flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <span className="font-semibold text-white text-sm">
                Giấy phép Nguồn dữ liệu (DATA_LICENSES.md)
              </span>
              <button
                type="button"
                onClick={() => setLicensesText(null)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-5 overflow-y-auto text-[12px] text-slate-300 whitespace-pre-wrap font-mono leading-relaxed select-text">
              {licensesText}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
