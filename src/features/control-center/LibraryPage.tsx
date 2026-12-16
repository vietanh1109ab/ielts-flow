import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Edit3,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  LibrarySearchQuery,
  LibraryWordRow,
  UiSyncPayload,
  UpsertWordInput,
} from '../../lib/types';
import {
  deleteCustomVocabularyWord,
  exportVocabularyData,
  importVocabularyData,
  playWordAudio,
  resetVocabularyProgress,
  searchVocabularyLibrary,
  setVocabularyIgnored,
  upsertVocabularyWord,
  vocabToggleFavorite,
} from '../../lib/ipc';

interface LibraryPageProps {
  syncState: UiSyncPayload;
}

const TOPICS = [
  'Education', 'Technology', 'Environment', 'Health', 'Work', 'Society',
  'Economy', 'Transportation', 'Culture', 'Science', 'Daily Life', 'Media',
];

const PAGE_SIZE = 30;

const EMPTY_FORM: UpsertWordInput = {
  id: null,
  lemma: '',
  pos: 'noun',
  itemType: 'word',
  ipaUk: '',
  ipaUs: '',
  meaningVi: '',
  meaningViDetail: '',
  exampleEn: '',
  exampleVi: '',
  collocation: '',
  stage: 'intermediate',
  cefrRef: 'B2',
  topic: 'Technology',
};

export const LibraryPage: React.FC<LibraryPageProps> = ({ syncState }) => {
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const [topic, setTopic] = useState('all');
  const [itemType, setItemType] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [offset, setOffset] = useState(0);

  const [rows, setRows] = useState<LibraryWordRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [editModal, setEditModal] = useState<UpsertWordInput | null>(null);
  const [importModal, setImportModal] = useState(false);
  const [importFormat, setImportFormat] = useState<'csv' | 'json'>('csv');
  const [importPackName, setImportPackName] = useState('My IELTS Pack');
  const [importText, setImportText] = useState('');

  const buildQuery = useCallback(
    (overrideOffset = offset): LibrarySearchQuery => ({
      search,
      stage,
      topic,
      itemType,
      statusFilter,
      limit: PAGE_SIZE,
      offset: overrideOffset,
    }),
    [search, stage, topic, itemType, statusFilter, offset],
  );

  const refresh = useCallback(
    async (overrideOffset = offset) => {
      setLoading(true);
      try {
        const res = await searchVocabularyLibrary(buildQuery(overrideOffset));
        setRows(res.items);
        setTotalCount(res.totalCount);
      } catch (err) {
        console.error('Library search failed:', err);
      } finally {
        setLoading(false);
      }
    },
    [buildQuery, offset],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      setOffset(0);
      void refresh(0);
    }, 180);
    return () => window.clearTimeout(t);
  }, [search, stage, topic, itemType, statusFilter]);

  useEffect(() => {
    void refresh(offset);
  }, [offset, syncState.learningSummary.totalDeckSize]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const handleSaveWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    try {
      await upsertVocabularyWord(editModal);
      setEditModal(null);
      setToast('Đã lưu từ vựng thành công!');
      await refresh(offset);
    } catch (err) {
      setToast(`Lỗi lưu từ: ${String(err)}`);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      const content = await exportVocabularyData(format, buildQuery(0));
      const blob = new Blob([content], {
        type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ielts-flow-vocabulary.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setToast(`Đã xuất ${totalCount} mục sang ${format.toUpperCase()}`);
    } catch (err) {
      setToast(`Lỗi xuất file: ${String(err)}`);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importText.trim()) return;
    try {
      const count = await importVocabularyData(importFormat, importText, importPackName);
      setImportModal(false);
      setImportText('');
      setToast(`Đã nhập ${count} từ/cụm từ vào gói "${importPackName}"`);
      await refresh(0);
    } catch (err) {
      setToast(`Lỗi nhập dữ liệu: ${String(err)}`);
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.json')) setImportFormat('json');
    else setImportFormat('csv');
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result ?? ''));
    reader.readAsText(file, 'utf-8');
  };

  const openEditRow = (w: LibraryWordRow) => {
    setEditModal({
      id: w.id,
      lemma: w.lemma,
      pos: w.pos,
      itemType: w.itemType,
      ipaUk: w.ipaUk,
      ipaUs: w.ipaUs,
      meaningVi: w.meaningVi,
      meaningViDetail: w.meaningViDetail,
      exampleEn: w.exampleEn,
      exampleVi: w.exampleVi,
      collocation: w.collocation,
      stage: w.stage,
      cefrRef: w.cefrRef,
      topic: w.topic,
    });
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <div className="flex flex-col gap-4">
      {/* Header + Actions */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Vocabulary Library
          </h1>
          <p className="text-[12.5px] text-slate-400 mt-0.5">
            Tìm kiếm tức thời FTS5 trên {totalCount.toLocaleString()} kết quả · Thêm/sửa từ · Import & Export CSV/JSON.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-[12px] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport('json')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-[12px] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setImportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-[12px] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={() => setEditModal({ ...EMPTY_FORM })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12px] font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm từ mới</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="px-3.5 py-2 rounded-xl bg-indigo-500/18 border border-indigo-400/35 text-indigo-100 text-[12px]">
          {toast}
        </div>
      )}

      {/* Search & Multi-Facet Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#121520] border border-white/[0.07] flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm từ tiếng Anh, cụm từ, nghĩa tiếng Việt hoặc collocation..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0b0d14] border border-white/[0.08] text-[12.5px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400/60"
            />
          </div>

          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="px-2.5 py-2 rounded-xl bg-[#0b0d14] border border-white/[0.08] text-[12px] text-slate-200 outline-none"
          >
            <option value="all">Mọi Stage</option>
            <option value="foundation">Foundation</option>
            <option value="intermediate">Intermediate</option>
            <option value="academic">Academic</option>
            <option value="advanced">Advanced</option>
          </select>

          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="px-2.5 py-2 rounded-xl bg-[#0b0d14] border border-white/[0.08] text-[12px] text-slate-200 outline-none"
          >
            <option value="all">Mọi Chủ đề (12)</option>
            {TOPICS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={itemType}
            onChange={(e) => setItemType(e.target.value)}
            className="px-2.5 py-2 rounded-xl bg-[#0b0d14] border border-white/[0.08] text-[12px] text-slate-200 outline-none"
          >
            <option value="all">Từ + Cụm từ</option>
            <option value="word">Core Words</option>
            <option value="collocation">Collocations</option>
            <option value="phrasal_verb">Phrasal Verbs</option>
            <option value="academic_chunk">Academic Chunks</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            ['all', 'Tất cả'],
            ['favorites', '★ Yêu thích'],
            ['struggling', 'Hay sai / Khó'],
            ['learning', 'Đang học'],
            ['mastered', 'Đã thành thạo'],
            ['unseen', 'Chưa học'],
            ['custom', 'Từ tự thêm'],
            ['ignored', 'Đã ẩn'],
          ].map(([key, lbl]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                statusFilter === key
                  ? 'bg-indigo-500/20 border-indigo-400/50 text-white'
                  : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Dense Vocabulary Table */}
      <div className="rounded-2xl bg-[#121520] border border-white/[0.07] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.06] text-[11px] uppercase tracking-wider text-slate-500 bg-white/[0.02]">
                <th className="py-2.5 px-3.5">Từ / Cụm từ</th>
                <th className="py-2.5 px-3">Nghĩa tiếng Việt & Ví dụ</th>
                <th className="py-2.5 px-3">Cấp độ</th>
                <th className="py-2.5 px-3">Trạng thái FSRS</th>
                <th className="py-2.5 px-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-[12px]">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Đang tìm kiếm...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Không tìm thấy từ vựng phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                rows.map((w) => (
                  <tr
                    key={w.id}
                    className={`hover:bg-white/[0.025] transition-colors ${
                      w.isIgnored ? 'opacity-50' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3.5 align-top max-w-[240px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-white">{w.lemma}</span>
                        <span className="text-[10px] px-1.5 py-[1px] rounded bg-white/[0.06] text-slate-300">
                          {w.itemType === 'word' ? w.pos : w.itemType.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="font-ipa text-[11px] text-slate-400 mt-0.5 truncate">
                        {w.ipaUk}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top max-w-[330px]">
                      <div className="text-slate-100 font-medium">{w.meaningVi}</div>
                      <div className="text-[11px] italic text-slate-300 truncate mt-0.5" title={w.exampleEn}>
                        {w.exampleEn}
                      </div>
                      {w.exampleVi && (
                        <div className="text-[10.5px] text-slate-400 truncate" title={w.exampleVi}>
                          → {w.exampleVi}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap">
                      <div className="text-[11px] text-slate-200 capitalize">
                        {w.stage} · {w.cefrRef}
                      </div>
                      <div className="text-[10.5px] text-slate-500">{w.topic}</div>
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap">
                      <span
                        className={`inline-block text-[10.5px] px-2 py-0.5 rounded-full border ${
                          w.status === 'mastered'
                            ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                            : w.status === 'relearning' || w.lapses >= 2
                              ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                              : w.status === 'unseen'
                                ? 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                                : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                        }`}
                      >
                        {w.status === 'mastered' ? '✓ Đã nhớ (3/3)' : w.status}
                      </span>
                      <div className="font-mono-num text-[10px] text-slate-400 mt-0.5">
                        Nhớ {Math.min(w.quizCorrectCount ?? 0, 3)}/3
                        {w.reps > 0 ? ` · S=${w.stability.toFixed(1)}d` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void playWordAudio(w.lemma, 'uk')}
                          title="Phát âm UK"
                          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await vocabToggleFavorite(w.id);
                            await refresh(offset);
                          }}
                          title="Yêu thích"
                          className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              w.isFavorite ? 'fill-amber-400 text-amber-400' : 'text-slate-500'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditRow(w)}
                          title="Chỉnh sửa"
                          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await setVocabularyIgnored(w.id, !w.isIgnored);
                            await refresh(offset);
                          }}
                          title={w.isIgnored ? 'Hiện lại từ này' : 'Ẩn khỏi lộ trình'}
                          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-amber-300 cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                        </button>
                        {w.reps > 0 && (
                          <button
                            type="button"
                            onClick={async () => {
                              await resetVocabularyProgress(w.id);
                              await refresh(offset);
                            }}
                            title="Reset tiến độ FSRS"
                            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-sky-300 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {w.isCustom && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteCustomVocabularyWord(w.id);
                              await refresh(offset);
                            }}
                            title="Xóa từ tự thêm"
                            className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/[0.06] text-[11.5px] text-slate-400">
          <span>
            Trang <strong className="text-slate-200">{currentPage}</strong> / {totalPages} (
            {totalCount.toLocaleString()} mục)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 cursor-pointer"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= totalCount}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 cursor-pointer"
            >
              Sau
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveWord}
            className="w-full max-w-[540px] rounded-2xl bg-[#131724] border border-white/[0.12] p-5 flex flex-col gap-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-white">
                {editModal.id ? 'Chỉnh sửa từ vựng' : 'Thêm từ / cụm từ mới'}
              </h3>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Từ / Cụm từ tiếng Anh *</span>
                <input
                  required
                  value={editModal.lemma}
                  onChange={(e) => setEditModal({ ...editModal, lemma: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Nghĩa tiếng Việt ngắn *</span>
                <input
                  required
                  value={editModal.meaningVi}
                  onChange={(e) => setEditModal({ ...editModal, meaningVi: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Loại mục</span>
                <select
                  value={editModal.itemType}
                  onChange={(e) => setEditModal({ ...editModal, itemType: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                >
                  <option value="word">word</option>
                  <option value="collocation">collocation</option>
                  <option value="phrasal_verb">phrasal_verb</option>
                  <option value="academic_chunk">academic_chunk</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Từ loại (POS)</span>
                <input
                  value={editModal.pos}
                  onChange={(e) => setEditModal({ ...editModal, pos: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">IPA (UK)</span>
                <input
                  value={editModal.ipaUk}
                  onChange={(e) => setEditModal({ ...editModal, ipaUk: e.target.value })}
                  placeholder="/sɪɡˈnɪf.ɪ.kənt/"
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Collocation</span>
                <input
                  value={editModal.collocation}
                  onChange={(e) => setEditModal({ ...editModal, collocation: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 col-span-2">
                <span className="text-slate-400">Ví dụ ngắn tiếng Anh</span>
                <input
                  value={editModal.exampleEn}
                  onChange={(e) => setEditModal({ ...editModal, exampleEn: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 col-span-2">
                <span className="text-slate-400">Nghĩa tiếng Việt của câu ví dụ</span>
                <input
                  value={editModal.exampleVi ?? ''}
                  onChange={(e) => setEditModal({ ...editModal, exampleVi: e.target.value })}
                  placeholder="Dịch nghĩa tự nhiên của câu ví dụ..."
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Stage</span>
                <select
                  value={editModal.stage}
                  onChange={(e) => setEditModal({ ...editModal, stage: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                >
                  <option value="foundation">foundation</option>
                  <option value="intermediate">intermediate</option>
                  <option value="academic">academic</option>
                  <option value="advanced">advanced</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Chủ đề IELTS</span>
                <select
                  value={editModal.topic}
                  onChange={(e) => setEditModal({ ...editModal, topic: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                >
                  {TOPICS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] text-slate-300 text-[12px] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[12px] font-medium cursor-pointer"
              >
                Lưu vào SQLite
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CSV / JSON Import Modal */}
      {importModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleImportSubmit}
            className="w-full max-w-[540px] rounded-2xl bg-[#131724] border border-white/[0.12] p-5 flex flex-col gap-3 shadow-2xl text-[12px]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-white">
                Import CSV / JSON (Custom Pack Mod)
              </h3>
              <button
                type="button"
                onClick={() => setImportModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Tên gói từ (Pack Mod)</span>
                <input
                  value={importPackName}
                  onChange={(e) => setImportPackName(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Định dạng</span>
                <select
                  value={importFormat}
                  onChange={(e) => setImportFormat(e.target.value as 'csv' | 'json')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b0d14] border border-white/[0.1] text-white outline-none"
                >
                  <option value="csv">CSV (lemma,meaningViShort,pos,...)</option>
                  <option value="json">JSON Array</option>
                </select>
              </label>
            </div>

            <input
              type="file"
              accept=".csv,.json,.txt"
              onChange={handleImportFile}
              className="text-slate-300 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:text-indigo-200 cursor-pointer"
            />

            <textarea
              rows={7}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'lemma,meaningViShort,pos,stage,topic\n"mitigate","giảm thiểu",verb,academic,Environment'}
              className="p-2.5 rounded-xl bg-[#0b0d14] border border-white/[0.1] text-slate-200 font-mono text-[11px] outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModal(false)}
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] text-slate-300 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-medium cursor-pointer"
              >
                Nhập & Tạo Pack
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
