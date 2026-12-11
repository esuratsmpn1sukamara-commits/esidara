import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, triggerDocumentDownload } from '../lib/api.ts';
import {
  downloadSingleLetterPdf,
  formatFileSize,
  formatTanggalID,
} from '../lib/exportEngine.ts';
import type {
  AppSettings,
  IncomingLetter,
  LetterCategory,
  OutgoingLetter,
  SchoolSettings,
} from '../types/esidara.ts';
import type { PreviewTarget } from './DocumentPreviewModal.tsx';
import type { PrintDocumentData } from './PrintReportSheet.tsx';

interface LettersModuleProps {
  mode: 'incoming' | 'outgoing';
  categories: LetterCategory[];
  school: SchoolSettings;
  appSettings: AppSettings;
  permissions: {
    view: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
    print: boolean;
    download: boolean;
  };
  onPreviewDocument: (target: PreviewTarget) => void;
  onPrintData: (data: PrintDocumentData) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type LetterItem = IncomingLetter | OutgoingLetter;

export function LettersModule({
  mode,
  categories,
  school,
  appSettings,
  permissions,
  onPreviewDocument,
  onPrintData,
  onNotify,
}: LettersModuleProps) {
  const isIncoming = mode === 'incoming';
  const apiBase = isIncoming ? '/api/incoming-letters' : '/api/outgoing-letters';

  const [items, setItems] = useState<LetterItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 12;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal states
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<LetterItem | null>(null);
  const [detailItem, setDetailItem] = useState<LetterItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LetterItem | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const today = new Date().toISOString().slice(0, 10);
  const [letterNumber, setLetterNumber] = useState('');
  const [agendaNumber, setAgendaNumber] = useState('');
  const [letterDate, setLetterDate] = useState(today);
  const [receivedDate, setReceivedDate] = useState(today);
  const [party, setParty] = useState('');
  const [subject, setSubject] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [dispositionOrSigner, setDispositionOrSigner] = useState('');
  const [priority, setPriority] = useState<'biasa' | 'penting' | 'segera' | 'rahasia'>('biasa');
  const [status, setStatus] = useState<string>(isIncoming ? 'diterima' : 'terkirim');
  const [notes, setNotes] = useState('');
  const [cabinetLocation, setCabinetLocation] = useState(isIncoming ? 'Lemari A' : 'Lemari B');
  const [shelfLocation, setShelfLocation] = useState('Rak 1');
  const [folderBox, setFolderBox] = useState(isIncoming ? 'Ordner Surat Masuk' : 'Ordner Surat Keluar');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const loadLetters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      });
      if (q.trim()) params.set('q', q.trim());
      if (categoryId) params.set('category_id', categoryId);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);

      const res = await apiRequest<{ items: LetterItem[]; total: number }>(
        `${apiBase}?${params.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data surat.');
    } finally {
      setLoading(false);
    }
  }, [apiBase, page, q, categoryId, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    setPage(1);
  }, [mode, q, categoryId, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    loadLetters();
  }, [loadLetters]);

  const fetchAutoNumbers = async (dateVal: string, catVal: string) => {
    try {
      if (isIncoming) {
        const res = await apiRequest<{ agenda_number: string }>(
          `/api/incoming-letters/next-agenda?date=${encodeURIComponent(dateVal)}`
        );
        setAgendaNumber(res.agenda_number);
      } else {
        const params = new URLSearchParams({ date: dateVal });
        if (catVal) params.set('category_id', catVal);
        const res = await apiRequest<{ agenda_number: string; letter_number: string }>(
          `/api/outgoing-letters/next-numbers?${params.toString()}`
        );
        setAgendaNumber(res.agenda_number);
        setLetterNumber(res.letter_number);
      }
    } catch {
      // ignore suggestion error
    }
  };

  const openCreateModal = () => {
    const defaultCat = categories[0]?.id ? String(categories[0].id) : '';
    setEditingItem(null);
    setLetterNumber('');
    setAgendaNumber('');
    setLetterDate(today);
    setReceivedDate(today);
    setParty('');
    setSubject('');
    setFormCategoryId(defaultCat);
    setDispositionOrSigner(isIncoming ? '' : school.principal_name);
    setPriority('biasa');
    setStatus(isIncoming ? 'diterima' : 'terkirim');
    setNotes('');
    setCabinetLocation(isIncoming ? 'Lemari A' : 'Lemari B');
    setShelfLocation('Rak 1');
    setFolderBox(isIncoming ? 'Ordner Surat Masuk' : 'Ordner Surat Keluar');
    setSelectedFile(null);
    setShowForm(true);
    fetchAutoNumbers(today, defaultCat);
  };

  const openEditModal = (item: LetterItem) => {
    setEditingItem(item);
    setLetterNumber(item.letter_number);
    setAgendaNumber(item.agenda_number);
    setLetterDate(item.letter_date);
    setReceivedDate(isIncoming ? (item as IncomingLetter).received_date : item.letter_date);
    setParty(isIncoming ? (item as IncomingLetter).sender : (item as OutgoingLetter).recipient);
    setSubject(item.subject);
    setFormCategoryId(item.category_id ? String(item.category_id) : '');
    setDispositionOrSigner(
      isIncoming ? (item as IncomingLetter).disposition : (item as OutgoingLetter).signer_name
    );
    setPriority(item.priority);
    setStatus(item.status);
    setNotes(item.notes || '');
    setCabinetLocation(item.cabinet_location || (isIncoming ? 'Lemari A' : 'Lemari B'));
    setShelfLocation(item.shelf_location || 'Rak 1');
    setFolderBox(item.folder_box || (isIncoming ? 'Ordner Surat Masuk' : 'Ordner Surat Keluar'));
    setSelectedFile(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('letter_number', letterNumber.trim());
      fd.append('agenda_number', agendaNumber.trim());
      fd.append('letter_date', letterDate);
      if (isIncoming) {
        fd.append('received_date', receivedDate);
        fd.append('sender', party.trim());
        fd.append('disposition', dispositionOrSigner.trim());
      } else {
        fd.append('recipient', party.trim());
        fd.append('signer_name', dispositionOrSigner.trim());
      }
      fd.append('subject', subject.trim());
      if (formCategoryId) fd.append('category_id', formCategoryId);
      fd.append('priority', priority);
      fd.append('status', status);
      fd.append('notes', notes.trim());
      fd.append('cabinet_location', cabinetLocation.trim());
      fd.append('shelf_location', shelfLocation.trim());
      fd.append('folder_box', folderBox.trim());
      if (selectedFile) {
        fd.append('file', selectedFile);
      }

      if (editingItem) {
        await apiRequest(`${apiBase}/${editingItem.id}`, { method: 'PUT', body: fd });
        onNotify(`${isIncoming ? 'Surat masuk' : 'Surat keluar'} berhasil diperbarui.`);
      } else {
        await apiRequest(apiBase, { method: 'POST', body: fd });
        onNotify(`${isIncoming ? 'Surat masuk' : 'Surat keluar'} berhasil dicatat dan diarsipkan.`);
      }

      setShowForm(false);
      await loadLetters();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan surat.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiRequest(`${apiBase}/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify(`${isIncoming ? 'Surat masuk' : 'Surat keluar'} berhasil dihapus.`);
      setDeleteTarget(null);
      if (detailItem?.id === deleteTarget.id) setDetailItem(null);
      await loadLetters();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus surat.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const buildLetterDetailFields = (item: LetterItem) => {
    const base = [
      { label: 'Nomor Agenda', value: item.agenda_number },
      { label: 'Nomor Surat', value: item.letter_number },
      { label: 'Tanggal Surat', value: formatTanggalID(item.letter_date) },
    ];
    if (isIncoming) {
      const inc = item as IncomingLetter;
      base.push(
        { label: 'Tanggal Diterima', value: formatTanggalID(inc.received_date) },
        { label: 'Asal Surat', value: inc.sender },
        { label: 'Disposisi', value: inc.disposition || '-' }
      );
    } else {
      const out = item as OutgoingLetter;
      base.push(
        { label: 'Tujuan Surat', value: out.recipient },
        { label: 'Penandatangan', value: out.signer_name || school.principal_name }
      );
    }
    base.push(
      { label: 'Perihal', value: item.subject },
      {
        label: 'Kategori Surat',
        value: item.category_name || 'Umum',
      },
      { label: 'Sifat / Prioritas', value: item.priority.toUpperCase() },
      { label: 'Status', value: item.status.toUpperCase() },
      {
        label: 'Kode & Lokasi Arsip',
        value: `${item.archive_code || '-'} (${item.cabinet_location || '-'} / ${item.shelf_location || '-'} / ${item.folder_box || '-'})`,
      },
      { label: 'Dokumen Lampiran', value: item.file_name || 'Tidak ada lampiran' },
      { label: 'Keterangan', value: item.notes || '-' }
    );
    return base;
  };

  const handlePrintSingle = (item: LetterItem) => {
    const fields = buildLetterDetailFields(item);
    onPrintData({
      title: isIncoming ? 'Kartu Kendali Surat Masuk' : 'Kartu Kendali Surat Keluar',
      periodLabel: `Nomor Agenda ${item.agenda_number}`,
      columns: [
        { header: 'Rincian Data', key: 'label' },
        { header: 'Keterangan', key: 'value' },
      ],
      rows: fields,
    });
  };

  const handleDownloadSinglePdf = async (item: LetterItem) => {
    try {
      await downloadSingleLetterPdf({
        title: isIncoming ? 'Kartu Kendali Surat Masuk' : 'Kartu Kendali Surat Keluar',
        fields: buildLetterDetailFields(item),
        school,
        appSettings,
        fileName: `${isIncoming ? 'surat-masuk' : 'surat-keluar'}-${item.agenda_number.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`,
      });
      onNotify('Kartu kendali PDF berhasil diunduh.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunduh PDF surat.', 'error');
    }
  };

  const handleDownloadAttachment = async (item: LetterItem) => {
    try {
      await triggerDocumentDownload(mode, item.id, item.file_name);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunduh file lampiran.', 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B2A5B]">
            {isIncoming ? 'Administrasi Surat Masuk' : 'Administrasi Surat Keluar'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {isIncoming
              ? 'Pencatatan surat masuk dengan nomor agenda otomatis, lampiran dokumen digital, dan sinkronisasi arsip.'
              : 'Pencatatan nomor surat keluar teratur, tujuan surat, lampiran dokumen, dan arsip resmi sekolah.'}
          </p>
        </div>

        {permissions.create && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl esidara-btn-shadow transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {isIncoming ? 'Tambah Surat Masuk' : 'Tambah Surat Keluar'}
          </button>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="esidara-card rounded-2xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Cari nomor surat, agenda, ${isIncoming ? 'asal' : 'tujuan'}, perihal...`}
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filter Kategori"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
          >
            <option value="">Semua Kategori</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter Status"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
          >
            <option value="all">Semua Status</option>
            {isIncoming ? (
              <>
                <option value="diterima">Diterima</option>
                <option value="diproses">Diproses</option>
                <option value="diarsipkan">Diarsipkan</option>
              </>
            ) : (
              <>
                <option value="konsep">Konsep</option>
                <option value="terkirim">Terkirim</option>
                <option value="diarsipkan">Diarsipkan</option>
              </>
            )}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Tanggal Mulai"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
          />

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Tanggal Akhir"
              className="flex-1 min-w-0 px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
            />
            {(q || categoryId || statusFilter !== 'all' || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setQ('');
                  setCategoryId('');
                  setStatusFilter('all');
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

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Data Table */}
      <div className="esidara-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                <th className="py-3.5 px-5">Agenda & Nomor Surat</th>
                <th className="py-3.5 px-4">{isIncoming ? 'Tanggal & Diterima' : 'Tanggal Surat'}</th>
                <th className="py-3.5 px-4">{isIncoming ? 'Asal Surat' : 'Tujuan Surat'}</th>
                <th className="py-3.5 px-4">Perihal & Kategori</th>
                <th className="py-3.5 px-4">Lampiran</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4FA] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Memuat data {isIncoming ? 'surat masuk' : 'surat keluar'}...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 text-center">
                    <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-[#0B2A5B]">
                      Belum ada data {isIncoming ? 'surat masuk' : 'surat keluar'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 mb-4">
                      Tambahkan surat pertama agar nomor agenda dan arsip tercatat otomatis.
                    </p>
                    {permissions.create && (
                      <button
                        type="button"
                        onClick={openCreateModal}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-xl hover:bg-[#082D6B] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {isIncoming ? 'Catat Surat Masuk Pertama' : 'Catat Surat Keluar Pertama'}
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const partyVal = isIncoming
                    ? (item as IncomingLetter).sender
                    : (item as OutgoingLetter).recipient;
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FBFF] transition-colors">
                      <td className="py-3.5 px-5 align-top whitespace-nowrap">
                        <div className="font-mono-num font-semibold text-[#0B3B8C]">
                          {item.agenda_number}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-600 mt-0.5">
                          {item.letter_number}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums">
                        <div className="text-[#0F2442]">{formatTanggalID(item.letter_date)}</div>
                        {isIncoming && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Diterima: {formatTanggalID((item as IncomingLetter).received_date)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-slate-700 max-w-[190px]">
                        <div className="font-medium text-[#0F2442] line-clamp-2">{partyVal}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                          {item.status} · {item.priority}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-[260px]">
                        <div className="font-medium text-[#0F2442] line-clamp-2">{item.subject}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.category_name || 'Umum'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        {item.file_name ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewDocument({
                                  letterType: mode,
                                  id: item.id,
                                  title: `${item.letter_number} — ${item.subject}`,
                                  fileName: item.file_name,
                                  canDownload: permissions.download,
                                  canPrint: permissions.print,
                                })
                              }
                              className="inline-flex items-center gap-1 text-[#0284C7] hover:text-[#0B3B8C] font-medium cursor-pointer"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                              Lihat File
                            </button>
                            {permissions.download && (
                              <button
                                type="button"
                                onClick={() => handleDownloadAttachment(item)}
                                title="Unduh file asli"
                                className="p-1 text-slate-500 hover:text-[#0B3B8C] cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">Belum diunggah</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            title="Lihat Detail"
                            className="p-1.5 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-lg transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {permissions.print && (
                            <button
                              type="button"
                              onClick={() => handlePrintSingle(item)}
                              title="Cetak Data Surat"
                              className="p-1.5 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          {permissions.edit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Edit Surat"
                              className="p-1.5 text-slate-600 hover:text-[#0284C7] hover:bg-[#E0F2FE] rounded-lg transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {permissions.delete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              title="Hapus Surat"
                              className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#E6EEF8] bg-[#FAFCFF] text-xs text-slate-600">
          <span className="tabular-nums">
            Menampilkan {items.length} dari {total} data · Halaman {page} dari {totalPages}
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

      {/* Add / Edit Modal */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 backdrop-blur-[2px] p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
              <div>
                <h3 className="text-base font-bold text-[#0B2A5B]">
                  {editingItem
                    ? `Edit ${isIncoming ? 'Surat Masuk' : 'Surat Keluar'}`
                    : `Tambah ${isIncoming ? 'Surat Masuk' : 'Surat Keluar'}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Data otomatis terhubung dengan buku agenda dan arsip dokumen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Nomor Agenda {isIncoming ? '(Otomatis)' : '(Teratur)'}
                  </label>
                  <input
                    type="text"
                    required
                    value={agendaNumber}
                    onChange={(e) => setAgendaNumber(e.target.value)}
                    placeholder="AG-M/0001/2026"
                    className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Nomor Surat <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={letterNumber}
                    onChange={(e) => setLetterNumber(e.target.value)}
                    placeholder={isIncoming ? '005/125/DISDIK/2026' : '001/SMPN1-SKM/XII/2026'}
                    className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Tanggal Surat <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={letterDate}
                    onChange={(e) => {
                      setLetterDate(e.target.value);
                      if (!editingItem && !isIncoming) {
                        fetchAutoNumbers(e.target.value, formCategoryId);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                  />
                </div>
                {isIncoming ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                      Tanggal Diterima <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={receivedDate}
                      onChange={(e) => {
                        setReceivedDate(e.target.value);
                        if (!editingItem) fetchAutoNumbers(e.target.value, formCategoryId);
                      }}
                      className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                      Kategori Surat
                    </label>
                    <select
                      value={formCategoryId}
                      onChange={(e) => {
                        setFormCategoryId(e.target.value);
                        if (!editingItem) fetchAutoNumbers(letterDate, e.target.value);
                      }}
                      className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                    >
                      <option value="">-- Pilih Kategori --</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    {isIncoming ? 'Asal Surat' : 'Tujuan Surat'} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={party}
                    onChange={(e) => setParty(e.target.value)}
                    placeholder={
                      isIncoming
                        ? 'Contoh: Dinas Pendidikan dan Kebudayaan Kab. Sukamara'
                        : 'Contoh: Kepala Dinas Pendidikan Kab. Sukamara'
                    }
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                  />
                </div>
                {isIncoming ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                      Kategori Surat
                    </label>
                    <select
                      value={formCategoryId}
                      onChange={(e) => setFormCategoryId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                    >
                      <option value="">-- Pilih Kategori --</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                      Penandatangan
                    </label>
                    <input
                      type="text"
                      value={dispositionOrSigner}
                      onChange={(e) => setDispositionOrSigner(e.target.value)}
                      placeholder={school.principal_name}
                      className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Perihal Surat <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ringkasan pokok isi surat..."
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                    Prioritas
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as 'biasa' | 'penting' | 'segera' | 'rahasia')}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                  >
                    <option value="biasa">Biasa</option>
                    <option value="penting">Penting</option>
                    <option value="segera">Segera</option>
                    <option value="rahasia">Rahasia</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                  >
                    {isIncoming ? (
                      <>
                        <option value="diterima">Diterima</option>
                        <option value="diproses">Diproses</option>
                        <option value="diarsipkan">Diarsipkan</option>
                      </>
                    ) : (
                      <>
                        <option value="konsep">Konsep</option>
                        <option value="terkirim">Terkirim</option>
                        <option value="diarsipkan">Diarsipkan</option>
                      </>
                    )}
                  </select>
                </div>
                {isIncoming && (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                      Disposisi / Tujuan Internal
                    </label>
                    <input
                      type="text"
                      value={dispositionOrSigner}
                      onChange={(e) => setDispositionOrSigner(e.target.value)}
                      placeholder="Contoh: Wakasek Kurikulum"
                      className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                    />
                  </div>
                )}
              </div>

              {/* Physical Archive Location */}
              <div className="pt-2 border-t border-[#EEF4FA]">
                <p className="text-xs font-semibold text-[#0B2A5B] mb-2">Lokasi Penyimpanan Arsip Fisik</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={cabinetLocation}
                    onChange={(e) => setCabinetLocation(e.target.value)}
                    placeholder="Lemari (cth: Lemari A)"
                    className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                  />
                  <input
                    type="text"
                    value={shelfLocation}
                    onChange={(e) => setShelfLocation(e.target.value)}
                    placeholder="Rak (cth: Rak 1)"
                    className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                  />
                  <input
                    type="text"
                    value={folderBox}
                    onChange={(e) => setFolderBox(e.target.value)}
                    placeholder="Ordner / Map"
                    className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Keterangan Tambahan
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan tambahan terkait surat atau tindak lanjut..."
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                />
              </div>

              {/* File Upload */}
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Upload Dokumen PDF / File Pendukung (Maks. {appSettings.max_upload_mb} MB)
                </label>
                <label className="flex items-center justify-between gap-3 px-4 py-3 border border-dashed border-[#93C5FD] rounded-xl bg-[#F8FBFF] hover:bg-[#EFF6FF] cursor-pointer transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Upload className="w-4 h-4 text-[#0284C7] shrink-0" />
                    <span className="text-xs text-slate-700 truncate">
                      {selectedFile
                        ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                        : editingItem?.file_name
                        ? `File saat ini: ${editingItem.file_name} — klik untuk mengganti`
                        : 'Pilih dokumen PDF, gambar (JPG/PNG), atau DOCX'}
                    </span>
                  </div>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                    className="hidden"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E6EEF8]">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingItem ? 'Simpan Perubahan' : 'Simpan & Arsipkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 backdrop-blur-[2px] p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
              <div>
                <h3 className="text-base font-bold text-[#0B2A5B]">
                  Detail {isIncoming ? 'Surat Masuk' : 'Surat Keluar'}
                </h3>
                <p className="text-xs font-mono-num text-slate-500 mt-0.5">
                  {detailItem.agenda_number} · {detailItem.letter_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <dl className="divide-y divide-[#EEF4FA] text-xs">
                {buildLetterDetailFields(detailItem).map((row) => (
                  <div key={row.label} className="py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="font-semibold text-slate-500">{row.label}</dt>
                    <dd className="sm:col-span-2 text-[#0F2442] font-medium">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-t border-[#E6EEF8] bg-[#FAFCFF]">
              <div className="flex items-center gap-2">
                {detailItem.file_name && (
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewDocument({
                        letterType: mode,
                        id: detailItem.id,
                        title: `${detailItem.letter_number} — ${detailItem.subject}`,
                        fileName: detailItem.file_name,
                        canDownload: permissions.download,
                        canPrint: permissions.print,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0284C7] bg-[#E0F2FE] hover:bg-[#BAE6FD] rounded-xl cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview Lampiran
                  </button>
                )}
                {detailItem.file_name && permissions.download && (
                  <button
                    type="button"
                    onClick={() => handleDownloadAttachment(detailItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#D4E3F3] hover:bg-[#EFF6FF] rounded-xl cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh File Asli
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {permissions.download && (
                  <button
                    type="button"
                    onClick={() => handleDownloadSinglePdf(detailItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#D4E3F3] hover:bg-[#EFF6FF] rounded-xl cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF Surat
                  </button>
                )}
                {permissions.print && (
                  <button
                    type="button"
                    onClick={() => handlePrintSingle(detailItem)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Cetak Kartu
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-xl max-w-md w-full p-6">
            <h3 className="text-base font-bold text-[#0B2A5B]">Hapus Data Surat?</h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Surat bernomor <span className="font-mono-num font-semibold">{deleteTarget.letter_number}</span>{' '}
              beserta catatan agenda dan arsip terkaitnya akan dihapus secara permanen dari database.
            </p>
            <div className="flex items-center justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
