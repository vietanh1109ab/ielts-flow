import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileText,
  HardDrive,
  Power,
  RotateCcw,
  Settings,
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
  createManualBackup,
  getAutostartStatus,
  getDataLicenses,
  installPiperVoice,
  listDatabaseBackups,
  playWordAudio,
  restoreDatabaseBackup,
  setAutostartEnabled,
  subscribePiperProgress,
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
