import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  downloadOfficialReportPdf,
  exportRowsToExcel,
  formatTanggalID,
} from '../lib/exportEngine.ts';
import type { AppSettings, LetterAgenda, LetterCategory, SchoolSettings } from '../types/esidara.ts';
import type { PrintDocumentData } from './PrintReportSheet.tsx';

interface AgendasViewProps {
  categories: LetterCategory[];
  school: SchoolSettings;
  appSettings: AppSettings;
  permissions: {
    print: boolean;
    download: boolean;
  };
  onPrintData: (data: PrintDocumentData) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function AgendasView({
  categories,
  school,
  appSettings,
  permissions,
  onPrintData,
  onNotify,
}: AgendasViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [items, setItems] = useState<LetterAgenda[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadAgendas = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        type: typeFilter,
        page: String(page),
        page_size: String(pageSize),
      });
      if (q.trim()) params.set('q', q.trim());
      if (categoryId) params.set('category_id', categoryId);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);

      const res = await apiRequest<{ items: LetterAgenda[]; total: number }>(
        `/api/agendas?${params.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat agenda.', 'error');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, q, categoryId, dateFrom, dateTo, page, onNotify]);

  useEffect(() => {
    setPage(1);
  }, [typeFilter, q, categoryId, dateFrom, dateTo]);

  useEffect(() => {
    loadAgendas();
  }, [loadAgendas]);

  const fetchAllFilteredForExport = async (): Promise<LetterAgenda[]> => {
    const params = new URLSearchParams({
      type: typeFilter,
      page: '1',
      page_size: '500',
    });
    if (q.trim()) params.set('q', q.trim());
    if (categoryId) params.set('category_id', categoryId);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    const res = await apiRequest<{ items: LetterAgenda[] }>(`/api/agendas?${params.toString()}`);
    return res.items;
  };

  const getReportMeta = () => {
    const title =
      typeFilter === 'incoming'
        ? 'Buku Agenda Surat Masuk'
        : typeFilter === 'outgoing'
        ? 'Buku Agenda Surat Keluar'
        : 'Buku Agenda Persuratan (Masuk & Keluar)';
    const periodLabel =
      dateFrom && dateTo
        ? `${formatTanggalID(dateFrom)} s.d. ${formatTanggalID(dateTo)}`
        : dateFrom
        ? `Mulai ${formatTanggalID(dateFrom)}`
        : dateTo
        ? `Sampai ${formatTanggalID(dateTo)}`
        : 'Seluruh Periode';
    return { title, periodLabel };
  };

  const mapRows = (rows: LetterAgenda[]) =>
    rows.map((r, idx) => ({
      no: idx + 1,
      agenda: r.agenda_number,
      jenis: r.letter_type === 'incoming' ? 'Masuk' : 'Keluar',
      tanggal_catat: formatTanggalID(r.recorded_date),
      nomor_surat: r.letter_number,
      pihak: r.party,
      perihal: r.subject,
      kategori: r.category_name || 'Umum',
    }));

  const columns = [
    { header: 'No', key: 'no' },
    { header: 'No. Agenda', key: 'agenda' },
    { header: 'Jenis', key: 'jenis' },
    { header: 'Tgl. Pencatatan', key: 'tanggal_catat' },
    { header: 'Nomor Surat', key: 'nomor_surat' },
    { header: 'Asal / Tujuan', key: 'pihak' },
    { header: 'Perihal', key: 'perihal' },
    { header: 'Kategori', key: 'kategori' },
  ];

  const handlePrint = async () => {
    try {
      const all = await fetchAllFilteredForExport();
      const meta = getReportMeta();
      onPrintData({
        title: meta.title,
        periodLabel: meta.periodLabel,
        columns,
        rows: mapRows(all),
      });
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyiapkan cetak agenda.', 'error');
    }
  };

  const handleDownloadPdf = async () => {
    try {
      const all = await fetchAllFilteredForExport();
      const meta = getReportMeta();
      await downloadOfficialReportPdf({
        title: meta.title,
        periodLabel: meta.periodLabel,
        columns,
        rows: mapRows(all),
        school,
        appSettings,
        fileName: `agenda-persuratan-${typeFilter}-${new Date().toISOString().slice(0, 10)}.pdf`,
        orientation: 'landscape',
      });
      onNotify('Agenda PDF berhasil diunduh.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunduh agenda PDF.', 'error');
    }
  };

  const handleDownloadExcel = async () => {
    try {
      const all = await fetchAllFilteredForExport();
      const meta = getReportMeta();
      await exportRowsToExcel({
        sheetName: 'Agenda Persuratan',
        title: meta.title,
        periodLabel: meta.periodLabel,
        schoolName: school.school_name,
        columns,
        rows: mapRows(all),
        fileName: `agenda-persuratan-${typeFilter}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      });
      onNotify('Agenda Excel berhasil diekspor.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengekspor agenda Excel.', 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B2A5B]">Agenda Persuratan</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Buku agenda otomatis yang mencatat setiap surat masuk dan surat keluar secara kronologis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {permissions.print && (
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#CFE0F5] rounded-xl hover:bg-[#EFF6FF] cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak A4
            </button>
          )}
          {permissions.download && (
            <>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-xl hover:bg-[#082D6B] cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                Unduh PDF
              </button>
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F5132] bg-[#E8F7EF] border border-[#B7E4C7] rounded-xl hover:bg-[#D8F3E5] cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Ekspor Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Type Segmented Tabs + Filters */}
      <div className="esidara-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-[#EFF6FF] rounded-xl">
            {(
              [
                { id: 'all', label: 'Semua Agenda' },
                { id: 'incoming', label: 'Agenda Surat Masuk' },
                { id: 'outgoing', label: 'Agenda Surat Keluar' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  typeFilter === tab.id
                    ? 'bg-white text-[#0B3B8C] shadow-xs'
                    : 'text-slate-600 hover:text-[#0B3B8C]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-slate-500 tabular-nums">
            Total tercatat: <strong className="text-[#0B2A5B]">{total}</strong> agenda
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nomor agenda, nomor surat, pihak, atau perihal..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filter Kategori Agenda"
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
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Periode Mulai"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          />

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Periode Selesai"
              className="flex-1 min-w-0 px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
            />
            {(q || categoryId || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setQ('');
                  setCategoryId('');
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

      {/* Agenda Table */}
      <div className="esidara-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                <th className="py-3.5 px-5">Nomor Agenda</th>
                <th className="py-3.5 px-4">Jenis</th>
                <th className="py-3.5 px-4">Tgl. Pencatatan</th>
                <th className="py-3.5 px-4">Nomor Surat</th>
                <th className="py-3.5 px-4">Asal / Tujuan</th>
                <th className="py-3.5 px-4">Perihal</th>
                <th className="py-3.5 px-5">Kode Arsip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4FA] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Memuat buku agenda persuratan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-[#0B2A5B]">Belum ada catatan agenda</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Agenda terisi otomatis setiap kali surat masuk atau surat keluar ditambahkan.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBFF] transition-colors">
                    <td className="py-3.5 px-5 font-mono-num font-semibold text-[#0B3B8C] whitespace-nowrap">
                      {item.agenda_number}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          item.letter_type === 'incoming' ? 'text-[#0B3B8C]' : 'text-[#0284C7]'
                        }`}
                      >
                        {item.letter_type === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatTanggalID(item.recorded_date)}
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-[#0F2442] whitespace-nowrap">
                      {item.letter_number}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 max-w-[190px] truncate">{item.party}</td>
                    <td className="py-3.5 px-4 text-[#0F2442] font-medium max-w-[260px]">
                      <div className="line-clamp-2">{item.subject}</div>
                      <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                        {item.category_name || 'Umum'}
                      </div>
                    </td>
                    <td className="py-3.5 px-5 font-mono-num text-slate-600 whitespace-nowrap">
                      {item.archive_code || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#E6EEF8] bg-[#FAFCFF] text-xs text-slate-600">
          <span className="tabular-nums">
            Halaman {page} dari {totalPages} · Total {total} agenda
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
    </div>
  );
}
