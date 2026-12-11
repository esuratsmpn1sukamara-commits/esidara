import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileSearch,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, triggerDocumentDownload } from '../lib/api.ts';
import { formatFileSize, formatTanggalID } from '../lib/exportEngine.ts';
import type { LetterCategory } from '../types/esidara.ts';
import type { PreviewTarget } from './DocumentPreviewModal.tsx';
import type { PrintDocumentData } from './PrintReportSheet.tsx';

interface SearchResultRow {
  letter_id: number;
  letter_type: 'incoming' | 'outgoing';
  letter_number: string;
  agenda_number: string;
  letter_date: string;
  recorded_date: string;
  party: string;
  subject: string;
  category_code: string;
  category_name: string;
  priority: string;
  status: string;
  notes: string;
  file_name: string | null;
  file_size: number | null;
  archive_code: string | null;
  classification_code: string | null;
  cabinet_location: string | null;
  shelf_location: string | null;
  folder_box: string | null;
  retention_years: number | null;
}

interface SearchTrackingViewProps {
  categories: LetterCategory[];
  permissions: {
    print: boolean;
    download: boolean;
  };
  onPreviewDocument: (target: PreviewTarget) => void;
  onPrintData: (data: PrintDocumentData) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function SearchTrackingView({
  categories,
  permissions,
  onPreviewDocument,
  onPrintData,
  onNotify,
}: SearchTrackingViewProps) {
  const [q, setQ] = useState('');
  const [letterNumber, setLetterNumber] = useState('');
  const [subject, setSubject] = useState('');
  const [party, setParty] = useState('');
  const [type, setType] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [categoryId, setCategoryId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [results, setResults] = useState<SearchResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SearchResultRow | null>(null);

  const runSearch = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ type });
      if (q.trim()) params.set('q', q.trim());
      if (letterNumber.trim()) params.set('letter_number', letterNumber.trim());
      if (subject.trim()) params.set('subject', subject.trim());
      if (party.trim()) params.set('party', party.trim());
      if (categoryId) params.set('category_id', categoryId);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);

      const res = await apiRequest<{ items: SearchResultRow[] }>(`/api/search?${params.toString()}`);
      setResults(res.items);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menjalankan pencarian.', 'error');
    } finally {
      setLoading(false);
    }
  }, [q, letterNumber, subject, party, type, categoryId, dateFrom, dateTo, onNotify]);

  useEffect(() => {
    const timer = setTimeout(() => {
      runSearch();
    }, 180);
    return () => clearTimeout(timer);
  }, [runSearch]);

  const handleReset = () => {
    setQ('');
    setLetterNumber('');
    setSubject('');
    setParty('');
    setType('all');
    setCategoryId('');
    setDateFrom('');
    setDateTo('');
  };

  const handlePrintResult = (row: SearchResultRow) => {
    onPrintData({
      title: `Lembar Pelacakan ${row.letter_type === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'}`,
      periodLabel: `Kode Arsip ${row.archive_code || '-'}`,
      columns: [
        { header: 'Atribut Dokumen', key: 'label' },
        { header: 'Informasi', key: 'value' },
      ],
      rows: [
        { label: 'Jenis Surat', value: row.letter_type === 'incoming' ? 'Surat Masuk' : 'Surat Keluar' },
        { label: 'Nomor Agenda', value: row.agenda_number },
        { label: 'Nomor Surat', value: row.letter_number },
        { label: 'Tanggal Surat', value: formatTanggalID(row.letter_date) },
        { label: row.letter_type === 'incoming' ? 'Asal Surat' : 'Tujuan Surat', value: row.party },
        { label: 'Perihal', value: row.subject },
        { label: 'Kategori', value: row.category_name },
        { label: 'Kode Arsip', value: row.archive_code || '-' },
        {
          label: 'Lokasi Fisik Arsip',
          value: `${row.cabinet_location || '-'} / ${row.shelf_location || '-'} / ${row.folder_box || '-'}`,
        },
        { label: 'Lampiran Digital', value: row.file_name || 'Tidak ada lampiran' },
        { label: 'Keterangan', value: row.notes || '-' },
      ],
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#0B2A5B]">Pencarian & Pelacakan Surat</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Telusuri seluruh surat masuk, surat keluar, serta lacak lokasi fisik lemari dan arsip digitalnya.
        </p>
      </div>

      {/* Multi-field global search form */}
      <div className="esidara-card rounded-2xl p-5 space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Pencarian cepat global: nomor surat, agenda, kode arsip, asal/tujuan, perihal, atau catatan..."
            className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#CFE0F5] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            value={letterNumber}
            onChange={(e) => setLetterNumber(e.target.value)}
            placeholder="Filter nomor surat / agenda"
            className="px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl bg-white"
          />
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Filter perihal surat"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          />
          <input
            type="text"
            value={party}
            onChange={(e) => setParty(e.target.value)}
            placeholder="Filter asal atau tujuan surat"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'all' | 'incoming' | 'outgoing')}
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          >
            <option value="all">Semua Jenis Surat</option>
            <option value="incoming">Hanya Surat Masuk</option>
            <option value="outgoing">Hanya Surat Keluar</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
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
            aria-label="Dari tanggal"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Sampai tanggal"
            className="px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-white"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500 tabular-nums">
              Ditemukan <strong className="text-[#0B2A5B]">{results.length}</strong> surat
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B3B8C] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-xl cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="esidara-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                <th className="py-3.5 px-5">Jenis & Nomor Surat</th>
                <th className="py-3.5 px-4">Tanggal</th>
                <th className="py-3.5 px-4">Asal / Tujuan & Perihal</th>
                <th className="py-3.5 px-4">Lokasi Arsip</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4FA] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    Menelusuri arsip surat...
                  </td>
                </tr>
              ) : results.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-14 text-center">
                    <FileSearch className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-[#0B2A5B]">
                      Tidak ada surat yang cocok dengan kriteria pencarian
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Coba ubah kata kunci atau rentang tanggal pencarian.
                    </p>
                  </td>
                </tr>
              ) : (
                results.map((row) => (
                  <tr key={`${row.letter_type}-${row.letter_id}`} className="hover:bg-[#F8FBFF]">
                    <td className="py-3.5 px-5 align-top whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          row.letter_type === 'incoming' ? 'text-[#0B3B8C]' : 'text-[#0284C7]'
                        }`}
                      >
                        {row.letter_type === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'}
                      </span>
                      <div className="font-mono-num text-[#0F2442] mt-0.5">{row.letter_number}</div>
                      <div className="text-[11px] font-mono-num text-slate-500">{row.agenda_number}</div>
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums text-slate-600">
                      {formatTanggalID(row.letter_date)}
                    </td>
                    <td className="py-3.5 px-4 align-top max-w-[300px]">
                      <div className="font-semibold text-[#0F2442] line-clamp-1">{row.subject}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 truncate">{row.party}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {row.category_name}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="font-mono-num font-semibold text-[#0B3B8C]">
                        {row.archive_code || '-'}
                      </div>
                      <div className="inline-flex items-center gap-1 text-[11px] text-slate-600 mt-0.5">
                        <MapPin className="w-3 h-3 text-[#0284C7]" />
                        {row.cabinet_location || '-'} / {row.shelf_location || '-'} / {row.folder_box || '-'}
                      </div>
                    </td>
                    <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelected(row)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3B8C] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg cursor-pointer"
                        >
                          Lacak Detail
                        </button>
                        {row.file_name && (
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewDocument({
                                letterType: row.letter_type,
                                id: row.letter_id,
                                title: `${row.letter_number} — ${row.subject}`,
                                fileName: row.file_name,
                                canDownload: permissions.download,
                                canPrint: permissions.print,
                              })
                            }
                            title="Preview Dokumen"
                            className="p-1.5 text-[#0284C7] hover:bg-[#E0F2FE] rounded-lg cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        {row.file_name && permissions.download && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await triggerDocumentDownload(row.letter_type, row.letter_id, row.file_name);
                              } catch (err: unknown) {
                                onNotify(
                                  err instanceof Error ? err.message : 'Gagal mengunduh file lampiran.',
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
                        {permissions.print && (
                          <button
                            type="button"
                            onClick={() => handlePrintResult(row)}
                            title="Cetak Lembar Pelacakan"
                            className="p-1.5 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-lg cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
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
      </div>

      {/* Tracking Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/45 p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
              <div>
                <h3 className="text-base font-bold text-[#0B2A5B]">Detail & Lokasi Arsip Surat</h3>
                <p className="text-xs font-mono-num text-slate-500 mt-0.5">
                  {selected.archive_code || '-'} · {selected.letter_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-4 rounded-xl bg-[#F0F7FF] border border-[#CFE0F5]">
                <p className="font-semibold text-[#0B3B8C] flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" />
                  Lokasi Fisik Arsip
                </p>
                <p className="text-sm font-bold text-[#0B2A5B] mt-1">
                  {selected.cabinet_location || '-'} · {selected.shelf_location || '-'} ·{' '}
                  {selected.folder_box || '-'}
                </p>
                <p className="text-[11px] text-slate-600 mt-1">
                  Kode Arsip: <span className="font-mono-num">{selected.archive_code || '-'}</span> ·
                  Klasifikasi:{' '}
                  <span>{selected.classification_code || selected.category_name || '-'}</span> ·
                  Retensi {selected.retention_years || 5} tahun
                </p>
              </div>

              <dl className="divide-y divide-[#EEF4FA]">
                <div className="py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500 font-medium">Jenis & Agenda</dt>
                  <dd className="col-span-2 font-semibold text-[#0F2442]">
                    {selected.letter_type === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'} ({selected.agenda_number})
                  </dd>
                </div>
                <div className="py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500 font-medium">
                    {selected.letter_type === 'incoming' ? 'Asal Surat' : 'Tujuan Surat'}
                  </dt>
                  <dd className="col-span-2 text-[#0F2442]">{selected.party}</dd>
                </div>
                <div className="py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500 font-medium">Perihal</dt>
                  <dd className="col-span-2 text-[#0F2442]">{selected.subject}</dd>
                </div>
                <div className="py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500 font-medium">Tanggal Surat</dt>
                  <dd className="col-span-2 text-[#0F2442] tabular-nums">
                    {formatTanggalID(selected.letter_date)}
                  </dd>
                </div>
                <div className="py-2 grid grid-cols-3 gap-2">
                  <dt className="text-slate-500 font-medium">File Lampiran</dt>
                  <dd className="col-span-2 text-[#0F2442]">
                    {selected.file_name
                      ? `${selected.file_name} (${formatFileSize(selected.file_size)})`
                      : 'Tidak ada file terlampir'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 px-6 py-4 border-t border-[#E6EEF8] bg-[#FAFCFF]">
              {selected.file_name && (
                <button
                  type="button"
                  onClick={() =>
                    onPreviewDocument({
                      letterType: selected.letter_type,
                      id: selected.letter_id,
                      title: `${selected.letter_number} — ${selected.subject}`,
                      fileName: selected.file_name,
                      canDownload: permissions.download,
                      canPrint: permissions.print,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0284C7] bg-[#E0F2FE] rounded-xl cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Preview PDF
                </button>
              )}
              {selected.file_name && permissions.download && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await triggerDocumentDownload(
                        selected.letter_type,
                        selected.letter_id,
                        selected.file_name
                      );
                    } catch (err: unknown) {
                      onNotify(
                        err instanceof Error ? err.message : 'Gagal mengunduh file lampiran.',
                        'error'
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#D4E3F3] rounded-xl cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Asli
                </button>
              )}
              {permissions.print && (
                <button
                  type="button"
                  onClick={() => handlePrintResult(selected)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-xl cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak Lembar
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
