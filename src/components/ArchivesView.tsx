import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  Loader2,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, triggerDocumentDownload } from '../lib/api.ts';
import { formatFileSize, formatTanggalID } from '../lib/exportEngine.ts';
import type { DocumentArchive, LetterCategory } from '../types/esidara.ts';
import type { PreviewTarget } from './DocumentPreviewModal.tsx';
import type { PrintDocumentData } from './PrintReportSheet.tsx';

interface ArchivesViewProps {
  letterType: 'incoming' | 'outgoing';
  categories: LetterCategory[];
  permissions: {
    view: boolean;
    edit: boolean;
    print: boolean;
    download: boolean;
  };
  onPreviewDocument: (target: PreviewTarget) => void;
  onPrintData: (data: PrintDocumentData) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function ArchivesView({
  letterType,
  categories,
  permissions,
  onPreviewDocument,
  onPrintData,
  onNotify,
}: ArchivesViewProps) {
  const isIncoming = letterType === 'incoming';
  const [items, setItems] = useState<DocumentArchive[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [classification, setClassification] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Edit archive modal
  const [editing, setEditing] = useState<DocumentArchive | null>(null);
  const [saving, setSaving] = useState(false);
  const [formClass, setFormClass] = useState('');
  const [formCabinet, setFormCabinet] = useState('');
  const [formShelf, setFormShelf] = useState('');
  const [formFolder, setFormFolder] = useState('');
  const [formRetention, setFormRetention] = useState(5);
  const [formNotes, setFormNotes] = useState('');
  const [formFile, setFormFile] = useState<File | null>(null);

  const loadArchives = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        type: letterType,
        page: String(page),
        page_size: String(pageSize),
      });
      if (q.trim()) params.set('q', q.trim());
      if (categoryId) params.set('category_id', categoryId);
      if (classification.trim()) params.set('classification', classification.trim());
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);

      const res = await apiRequest<{ items: DocumentArchive[]; total: number }>(
        `/api/archives?${params.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat daftar arsip.', 'error');
    } finally {
      setLoading(false);
    }
  }, [letterType, q, categoryId, classification, dateFrom, dateTo, page, onNotify]);

  useEffect(() => {
    setPage(1);
  }, [letterType, q, categoryId, classification, dateFrom, dateTo]);

  useEffect(() => {
    loadArchives();
  }, [loadArchives]);

  const openEditModal = (item: DocumentArchive) => {
    setEditing(item);
    setFormClass(item.classification_code || '');
    setFormCabinet(item.cabinet_location || 'Lemari A');
    setFormShelf(item.shelf_location || 'Rak 1');
    setFormFolder(item.folder_box || 'Ordner 01');
    setFormRetention(item.retention_years || 5);
    setFormNotes(item.notes || '');
    setFormFile(null);
  };

  const handleSaveArchive = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('classification_code', formClass.trim());
      fd.append('cabinet_location', formCabinet.trim());
      fd.append('shelf_location', formShelf.trim());
      fd.append('folder_box', formFolder.trim());
      fd.append('retention_years', String(formRetention));
      fd.append('notes', formNotes.trim());
      if (formFile) fd.append('file', formFile);

      await apiRequest(`/api/archives/${editing.id}`, { method: 'PUT', body: fd });
      onNotify(`Data arsip ${editing.archive_code} berhasil diperbarui.`);
      setEditing(null);
      await loadArchives();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui arsip.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePrintArchiveList = () => {
    onPrintData({
      title: isIncoming ? 'Daftar Arsip Dokumen Surat Masuk' : 'Daftar Arsip Dokumen Surat Keluar',
      periodLabel:
        dateFrom && dateTo
          ? `${formatTanggalID(dateFrom)} s.d. ${formatTanggalID(dateTo)}`
          : 'Seluruh Arsip Tercatat',
      columns: [
        { header: 'No', key: 'no' },
        { header: 'Kode Arsip', key: 'archive_code' },
        { header: 'Klasifikasi', key: 'classification' },
        { header: 'Nomor Surat', key: 'letter_number' },
        { header: 'Tanggal', key: 'letter_date' },
        { header: isIncoming ? 'Asal Surat' : 'Tujuan Surat', key: 'party' },
        { header: 'Perihal', key: 'subject' },
        { header: 'Lokasi Fisik', key: 'location' },
      ],
      rows: items.map((r, i) => ({
        no: i + 1,
        archive_code: r.archive_code,
        classification: r.classification_code || r.category_name || '-',
        letter_number: r.letter_number,
        letter_date: formatTanggalID(r.letter_date),
        party: r.party,
        subject: r.subject,
        location: `${r.cabinet_location} / ${r.shelf_location} / ${r.folder_box}`,
      })),
    });
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B2A5B]">
            {isIncoming ? 'Arsip Dokumen Surat Masuk' : 'Arsip Dokumen Surat Keluar'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Repositori digital dan pemetaan lokasi penyimpanan fisik arsip{' '}
            {isIncoming ? 'surat masuk' : 'surat keluar'}.
          </p>
        </div>

        {permissions.print && (
          <button
            type="button"
            onClick={handlePrintArchiveList}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#CFE0F5] rounded-xl hover:bg-[#EFF6FF] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Daftar Arsip
          </button>
        )}
      </div>

      {/* Search & Classification Filter */}
      <div className="esidara-card rounded-2xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Cari kode arsip, nomor surat, perihal, ${isIncoming ? 'asal' : 'tujuan'}...`}
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filter Kategori Arsip"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          >
            <option value="">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={classification}
            onChange={(e) => setClassification(e.target.value)}
            placeholder="Kode klasifikasi (cth: UMUM / SARPRAS)"
            className="px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl bg-white"
          />

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Dari Tanggal"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          />

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Sampai Tanggal"
              className="flex-1 min-w-0 px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
            />
            {(q || categoryId || classification || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setQ('');
                  setCategoryId('');
                  setClassification('');
                  setDateFrom('');
                  setDateTo('');
                }}
                title="Reset filter"
                className="p-2 text-slate-500 hover:text-[#0B3B8C] bg-[#EFF6FF] rounded-xl cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="esidara-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                <th className="py-3.5 px-5">Kode Arsip & Klasifikasi</th>
                <th className="py-3.5 px-4">Nomor & Tanggal Surat</th>
                <th className="py-3.5 px-4">{isIncoming ? 'Asal Surat' : 'Tujuan Surat'} & Perihal</th>
                <th className="py-3.5 px-4">Lokasi Penyimpanan</th>
                <th className="py-3.5 px-4">File Digital</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4FA] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Memuat data arsip dokumen...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 text-center">
                    <Archive className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-[#0B2A5B]">
                      Belum ada arsip {isIncoming ? 'surat masuk' : 'surat keluar'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Arsip otomatis terbentuk setiap kali data surat ditambahkan.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBFF] transition-colors">
                    <td className="py-3.5 px-5 align-top whitespace-nowrap">
                      <div className="font-mono-num font-semibold text-[#0B3B8C]">
                        {item.archive_code}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Klasifikasi: <span className="font-mono-num">{item.classification_code || '-'}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="font-mono-num text-[#0F2442]">{item.letter_number}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {formatTanggalID(item.letter_date)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 align-top max-w-[260px]">
                      <div className="font-medium text-[#0F2442] line-clamp-1">{item.subject}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {item.party} · {item.category_name || 'Umum'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 text-[#0F2442] font-medium">
                        <MapPin className="w-3.5 h-3.5 text-[#0284C7]" />
                        {item.cabinet_location} / {item.shelf_location}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.folder_box} · Retensi {item.retention_years} thn
                      </div>
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      {item.file_name ? (
                        <div>
                          <div className="text-[#0F2442] font-medium max-w-[160px] truncate">
                            {item.file_name}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {formatFileSize(item.file_size)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Belum ada file</span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {item.file_name && (
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewDocument({
                                letterType,
                                id: item.letter_id,
                                title: `${item.archive_code} — ${item.subject}`,
                                fileName: item.file_name,
                                canDownload: permissions.download,
                                canPrint: permissions.print,
                              })
                            }
                            title="Preview PDF / Dokumen"
                            className="p-1.5 text-[#0284C7] hover:bg-[#E0F2FE] rounded-lg cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        {item.file_name && permissions.download && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await triggerDocumentDownload(letterType, item.letter_id, item.file_name);
                              } catch (err: unknown) {
                                onNotify(
                                  err instanceof Error ? err.message : 'Gagal mengunduh file arsip.',
                                  'error'
                                );
                              }
                            }}
                            title="Unduh File Asli"
                            className="p-1.5 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-lg cursor-pointer"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        )}
                        {permissions.edit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            title="Atur Klasifikasi, Lokasi & File Arsip"
                            className="p-1.5 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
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

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#E6EEF8] bg-[#FAFCFF] text-xs text-slate-600">
          <span className="tabular-nums">
            Halaman {page} dari {totalPages} · Total {total} arsip
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4E3F3] bg-white hover:bg-[#EFF6FF] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4E3F3] bg-white hover:bg-[#EFF6FF] disabled:opacity-40 cursor-pointer"
            >
              Berikutnya
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Edit Archive Metadata & File Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
              <div>
                <h3 className="text-base font-bold text-[#0B2A5B]">Kelola Klasifikasi & Lokasi Arsip</h3>
                <p className="text-xs font-mono-num text-slate-500 mt-0.5">
                  {editing.archive_code} · {editing.letter_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveArchive} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Kode Klasifikasi
                  </label>
                  <input
                    type="text"
                    value={formClass}
                    onChange={(e) => setFormClass(e.target.value)}
                    placeholder="Contoh: UMUM / SARPRAS"
                    className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Masa Retensi (Tahun)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={formRetention}
                    onChange={(e) => setFormRetention(Number(e.target.value) || 5)}
                    className="w-full px-3 py-2 text-xs tabular-nums border border-[#D4E3F3] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">Lemari</label>
                  <input
                    type="text"
                    required
                    value={formCabinet}
                    onChange={(e) => setFormCabinet(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">Rak</label>
                  <input
                    type="text"
                    required
                    value={formShelf}
                    onChange={(e) => setFormShelf(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">Map / Ordner</label>
                  <input
                    type="text"
                    required
                    value={formFolder}
                    onChange={(e) => setFormFolder(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Catatan Arsip
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Unggah / Perbarui File Digital
                </label>
                <label className="flex items-center gap-2.5 px-4 py-3 border border-dashed border-[#93C5FD] rounded-xl bg-[#F8FBFF] hover:bg-[#EFF6FF] cursor-pointer">
                  <Upload className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span className="text-xs text-slate-700 truncate">
                    {formFile
                      ? formFile.name
                      : editing.file_name
                      ? `Saat ini: ${editing.file_name} (klik untuk ganti)`
                      : 'Pilih file PDF / dokumen'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                    className="hidden"
                    onChange={(e) => setFormFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6EEF8]">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
