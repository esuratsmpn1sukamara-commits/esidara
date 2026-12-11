import { useCallback, useEffect, useState } from 'react';
import {
  Eye,
  FileDown,
  FileSpreadsheet,
  Printer,
  Table as TableIcon,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  downloadOfficialReportPdf,
  exportRowsToExcel,
  formatTanggalID,
} from '../lib/exportEngine.ts';
import type { AppSettings, LetterCategory, SchoolSettings } from '../types/esidara.ts';
import { PrintReportSheet, type PrintDocumentData } from './PrintReportSheet.tsx';

interface ReportRow {
  id: number;
  letter_type: 'incoming' | 'outgoing';
  letter_type_label: string;
  agenda_number: string;
  letter_number: string;
  letter_date: string;
  recorded_date: string;
  party: string;
  subject: string;
  category_code: string;
  category_name: string;
  status: string;
  archive_code: string | null;
  cabinet_location: string | null;
  shelf_location: string | null;
  folder_box: string | null;
}

interface ReportsViewProps {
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

export function ReportsView({
  categories,
  school,
  appSettings,
  permissions,
  onPrintData,
  onNotify,
}: ReportsViewProps) {
  const now = new Date();
  const [reportType, setReportType] = useState<'combined' | 'incoming' | 'outgoing'>('combined');
  const [periodMode, setPeriodMode] = useState<'all' | 'range' | 'monthly' | 'yearly'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [month, setMonth] = useState(now.toISOString().slice(0, 7));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [categoryId, setCategoryId] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'a4'>('table');

  const [items, setItems] = useState<ReportRow[]>([]);
  const [summary, setSummary] = useState({ total: 0, incoming_count: 0, outgoing_count: 0 });
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        type: reportType,
        period_mode: periodMode,
      });
      if (periodMode === 'range') {
        if (dateFrom) params.set('date_from', dateFrom);
        if (dateTo) params.set('date_to', dateTo);
      } else if (periodMode === 'monthly') {
        params.set('month', month);
      } else if (periodMode === 'yearly') {
        params.set('year', year);
      }
      if (categoryId) params.set('category_id', categoryId);

      const res = await apiRequest<{
        items: ReportRow[];
        summary: { total: number; incoming_count: number; outgoing_count: number };
      }>(`/api/reports?${params.toString()}`);

      setItems(res.items);
      setSummary(res.summary);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat data laporan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [reportType, periodMode, dateFrom, dateTo, month, year, categoryId, onNotify]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const reportTitle =
    reportType === 'incoming'
      ? 'Laporan Arsip Surat Masuk'
      : reportType === 'outgoing'
      ? 'Laporan Arsip Surat Keluar'
      : 'Laporan Gabungan Surat Masuk dan Surat Keluar';

  const periodLabel =
    periodMode === 'monthly'
      ? `Rekap Bulanan (${month})`
      : periodMode === 'yearly'
      ? `Rekap Tahunan (${year})`
      : periodMode === 'range'
      ? `${dateFrom ? formatTanggalID(dateFrom) : 'Awal'} s.d. ${dateTo ? formatTanggalID(dateTo) : 'Sekarang'}`
      : 'Seluruh Periode';

  const columns = [
    { header: 'No', key: 'no' },
    { header: 'Jenis', key: 'jenis' },
    { header: 'No. Agenda', key: 'agenda' },
    { header: 'Nomor Surat', key: 'nomor_surat' },
    { header: 'Tanggal', key: 'tanggal' },
    { header: reportType === 'incoming' ? 'Asal Surat' : reportType === 'outgoing' ? 'Tujuan Surat' : 'Asal / Tujuan', key: 'pihak' },
    { header: 'Perihal', key: 'perihal' },
    { header: 'Kategori', key: 'kategori' },
    { header: 'Kode Arsip', key: 'arsip' },
  ];

  const mappedRows = items.map((r, i) => ({
    no: i + 1,
    jenis: r.letter_type_label,
    agenda: r.agenda_number,
    nomor_surat: r.letter_number,
    tanggal: formatTanggalID(r.letter_date),
    pihak: r.party,
    perihal: r.subject,
    kategori: r.category_name,
    arsip: r.archive_code || '-',
  }));

  const printPayload: PrintDocumentData = {
    title: reportTitle,
    periodLabel,
    columns,
    rows: mappedRows,
  };

  const handleDownloadPdf = async () => {
    try {
      await downloadOfficialReportPdf({
        ...printPayload,
        school,
        appSettings,
        fileName: `laporan-arsip-${reportType}-${new Date().toISOString().slice(0, 10)}.pdf`,
        orientation: 'landscape',
      });
      onNotify('Laporan resmi PDF (A4 dengan kop setiap halaman) berhasil diunduh.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunduh laporan PDF.', 'error');
    }
  };

  const handleExportExcel = async () => {
    try {
      await exportRowsToExcel({
        sheetName: 'Laporan Persuratan',
        title: reportTitle,
        periodLabel,
        schoolName: school.school_name,
        columns,
        rows: mappedRows,
        fileName: `laporan-arsip-${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      });
      onNotify('Laporan Excel berhasil diekspor.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengekspor laporan Excel.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B2A5B]">Laporan Arsip Persuratan</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Rekapitulasi resmi surat masuk, surat keluar, dan laporan gabungan berformat A4 dengan kop sekolah.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 bg-[#EFF6FF] rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#0B3B8C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              Tabel
            </button>
            <button
              type="button"
              onClick={() => setViewMode('a4')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                viewMode === 'a4' ? 'bg-white text-[#0B3B8C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Pratinjau Kop A4
            </button>
          </div>

          {permissions.print && (
            <button
              type="button"
              onClick={() => onPrintData(printPayload)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#CFE0F5] rounded-xl hover:bg-[#EFF6FF] cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Langsung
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
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F5132] bg-[#E8F7EF] border border-[#B7E4C7] rounded-xl hover:bg-[#D8F3E5] cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Ekspor Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter bar */}
      <div className="esidara-card rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Jenis Laporan</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as 'combined' | 'incoming' | 'outgoing')}
              className="w-full px-3 py-2 text-xs font-medium border border-[#D4E3F3] rounded-xl bg-white"
            >
              <option value="combined">Laporan Gabungan (Masuk & Keluar)</option>
              <option value="incoming">Laporan Surat Masuk</option>
              <option value="outgoing">Laporan Surat Keluar</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Periode Rekap</label>
            <select
              value={periodMode}
              onChange={(e) => setPeriodMode(e.target.value as 'all' | 'range' | 'monthly' | 'yearly')}
              className="w-full px-3 py-2 text-xs font-medium border border-[#D4E3F3] rounded-xl bg-white"
            >
              <option value="all">Seluruh Data</option>
              <option value="monthly">Rekap Bulanan</option>
              <option value="yearly">Rekap Tahunan</option>
              <option value="range">Rentang Tanggal</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Kategori Surat</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium border border-[#D4E3F3] rounded-xl bg-white"
            >
              <option value="">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {periodMode === 'monthly'
                ? 'Pilih Bulan'
                : periodMode === 'yearly'
                ? 'Pilih Tahun'
                : periodMode === 'range'
                ? 'Rentang Tanggal'
                : 'Ringkasan Data'}
            </label>
            {periodMode === 'monthly' && (
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
              />
            )}
            {periodMode === 'yearly' && (
              <input
                type="number"
                min={2020}
                max={2035}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl bg-white"
              />
            )}
            {periodMode === 'range' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-1/2 px-2 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-1/2 px-2 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
                />
              </div>
            )}
            {periodMode === 'all' && (
              <div className="px-3 py-2 text-xs text-[#0B2A5B] font-semibold bg-[#F8FBFF] border border-[#E6EEF8] rounded-xl tabular-nums">
                Total: {summary.total} ({summary.incoming_count} Masuk · {summary.outgoing_count} Keluar)
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Report Content: either Data Table or Live A4 Kop Preview */}
      {viewMode === 'a4' ? (
        <div className="bg-[#E6EEF8]/60 p-4 sm:p-6 rounded-2xl overflow-x-auto">
          <PrintReportSheet
            data={printPayload}
            school={school}
            appSettings={appSettings}
            previewMode
          />
        </div>
      ) : (
        <div className="esidara-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6EEF8] bg-[#F8FBFF] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#0B2A5B]">
              {reportTitle} — <span className="font-normal text-slate-500">{periodLabel}</span>
            </span>
            <span className="text-slate-600 tabular-nums">
              Masuk: <strong>{summary.incoming_count}</strong> · Keluar:{' '}
              <strong>{summary.outgoing_count}</strong> · Total: <strong>{summary.total}</strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFCFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                  {columns.map((c) => (
                    <th key={c.key} className="py-3 px-4 whitespace-nowrap">
                      {c.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4FA] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={columns.length} className="py-12 text-center text-slate-400">
                      Menyusun laporan persuratan...
                    </td>
                  </tr>
                ) : mappedRows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className="py-12 text-center text-slate-500">
                      Tidak ada data surat pada filter laporan yang dipilih.
                    </td>
                  </tr>
                ) : (
                  mappedRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#F8FBFF]">
                      <td className="py-3 px-4 tabular-nums text-slate-500">{row.no}</td>
                      <td className="py-3 px-4 whitespace-nowrap font-semibold text-[#0B3B8C]">
                        {row.jenis}
                      </td>
                      <td className="py-3 px-4 font-mono-num whitespace-nowrap">{row.agenda}</td>
                      <td className="py-3 px-4 font-mono-num whitespace-nowrap">{row.nomor_surat}</td>
                      <td className="py-3 px-4 whitespace-nowrap tabular-nums">{row.tanggal}</td>
                      <td className="py-3 px-4 max-w-[180px] truncate">{row.pihak}</td>
                      <td className="py-3 px-4 max-w-[240px]">{row.perihal}</td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600">{row.kategori}</td>
                      <td className="py-3 px-4 font-mono-num whitespace-nowrap text-slate-600">
                        {row.arsip}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
