import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Clock,
  FileText,
  FolderArchive,
  Inbox,
  Plus,
  Send,
  Eye,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import { formatDateTimeID, formatTanggalID } from '../lib/exportEngine.ts';
import type { DashboardSummary, MenuKey } from '../types/esidara.ts';
import type { PreviewTarget } from './DocumentPreviewModal.tsx';

interface DashboardViewProps {
  onNavigate: (menu: MenuKey) => void;
  onPreviewDocument: (target: PreviewTarget) => void;
  canCreateIncoming: boolean;
  canCreateOutgoing: boolean;
  canAccessMenu: (menu: MenuKey) => boolean;
  getDocumentActions: (letterType: 'incoming' | 'outgoing') => {
    canDownload: boolean;
    canPrint: boolean;
  };
}

export function DashboardView({
  onNavigate,
  onPreviewDocument,
  canCreateIncoming,
  canCreateOutgoing,
  canAccessMenu,
  getDocumentActions,
}: DashboardViewProps) {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(String(currentYear));
  const [chartMode, setChartMode] = useState<'monthly' | 'yearly'>('monthly');
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<DashboardSummary>(`/api/dashboard?year=${encodeURIComponent(selectedYear)}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat statistik.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedYear]);

  const yearOptions = [
    String(currentYear),
    String(currentYear - 1),
    String(currentYear - 2),
    String(currentYear - 3),
  ];

  const kpiCards = [
    {
      label: 'Total Surat Masuk',
      value: data?.totals.incoming_letters ?? 0,
      sub: `Bulan ini: ${data?.totals.this_month_incoming ?? 0} · Tahun ${selectedYear}: ${data?.totals.this_year_incoming ?? 0}`,
      icon: Inbox,
      target: 'incoming_letters' as MenuKey,
      accentBg: 'bg-[#EFF6FF] text-[#0B3B8C]',
    },
    {
      label: 'Total Surat Keluar',
      value: data?.totals.outgoing_letters ?? 0,
      sub: `Bulan ini: ${data?.totals.this_month_outgoing ?? 0} · Tahun ${selectedYear}: ${data?.totals.this_year_outgoing ?? 0}`,
      icon: Send,
      target: 'outgoing_letters' as MenuKey,
      accentBg: 'bg-[#E0F2FE] text-[#0284C7]',
    },
    {
      label: 'Arsip Surat Masuk',
      value: data?.totals.archive_incoming ?? 0,
      sub: 'Terkoneksi langsung dengan surat masuk',
      icon: Archive,
      target: 'archive_incoming' as MenuKey,
      accentBg: 'bg-[#F0F7FF] text-[#1D4ED8]',
    },
    {
      label: 'Arsip Surat Keluar',
      value: data?.totals.archive_outgoing ?? 0,
      sub: 'Terkoneksi langsung dengan surat keluar',
      icon: FolderArchive,
      target: 'archive_outgoing' as MenuKey,
      accentBg: 'bg-[#E8F4FD] text-[#0369A1]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Intro & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B2A5B]">Ringkasan Administrasi Persuratan</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Data persuratan, pengarsipan dokumen, dan aktivitas operasional tercatat langsung dari database.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {canCreateIncoming && (
            <button
              type="button"
              onClick={() => onNavigate('incoming_letters')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#CFE0F5] rounded-xl hover:bg-[#EFF6FF] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Surat Masuk
            </button>
          )}
          {canCreateOutgoing && (
            <button
              type="button"
              onClick={() => onNavigate('outgoing_letters')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-xl hover:bg-[#082D6B] transition-colors whitespace-nowrap esidara-btn-shadow cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Surat Keluar
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* 4 KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const allowed = canAccessMenu(card.target);
          return (
            <button
              key={card.label}
              type="button"
              disabled={!allowed}
              onClick={() => allowed && onNavigate(card.target)}
              className={`text-left esidara-card rounded-2xl p-5 transition-all group ${
                allowed ? 'hover:border-[#93C5FD] cursor-pointer' : 'cursor-default'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${card.accentBg}`}>
                  <Icon className="w-5 h-5" />
                </div>
                {allowed && (
                  <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-[#0284C7] transition-colors" />
                )}
              </div>
              <p className="text-xs font-medium text-slate-500 mt-4">{card.label}</p>
              <p className="text-3xl font-bold text-[#0B2A5B] mt-1 tabular-nums font-display">
                {loading ? '—' : card.value.toLocaleString('id-ID')}
              </p>
              <p className="text-[11px] text-slate-500 mt-2 truncate">{card.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Charts + Recent Activities Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Monthly / Yearly Chart */}
        <div className="xl:col-span-2 esidara-card rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-bold text-[#0B2A5B]">
                Grafik Persuratan {chartMode === 'monthly' ? `Bulanan (${selectedYear})` : 'Tahunan (5 Tahun Terakhir)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan volume surat masuk dan surat keluar berdasarkan tanggal pencatatan.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center p-1 bg-[#EFF6FF] rounded-lg">
                <button
                  type="button"
                  onClick={() => setChartMode('monthly')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    chartMode === 'monthly'
                      ? 'bg-white text-[#0B3B8C] shadow-xs'
                      : 'text-slate-600 hover:text-[#0B3B8C]'
                  }`}
                >
                  Bulanan
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('yearly')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    chartMode === 'yearly'
                      ? 'bg-white text-[#0B3B8C] shadow-xs'
                      : 'text-slate-600 hover:text-[#0B3B8C]'
                  }`}
                >
                  Tahunan
                </button>
              </div>
              {chartMode === 'monthly' && (
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  aria-label="Pilih Tahun Statistik"
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0B2A5B] bg-white border border-[#D4E3F3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={
                  chartMode === 'monthly'
                    ? (data?.monthly_stats || []).map((item) => ({
                        name: item.label,
                        incoming: item.incoming,
                        outgoing: item.outgoing,
                      }))
                    : (data?.yearly_stats || []).map((item) => ({
                        name: item.year,
                        incoming: item.incoming,
                        outgoing: item.outgoing,
                      }))
                }
                margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E6EEF8" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={{ stroke: '#DCE8F5' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE8F5',
                    boxShadow: '0 8px 24px -6px rgba(11,42,91,0.12)',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="incoming"
                  name="Surat Masuk"
                  fill="#0B3B8C"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={32}
                />
                <Bar
                  dataKey="outgoing"
                  name="Surat Keluar"
                  fill="#38BDF8"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={32}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Activities */}
        <div className="esidara-card rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#0B2A5B]">Aktivitas Terbaru</h3>
              <p className="text-xs text-slate-500 mt-0.5">Jejak operasional pengguna</p>
            </div>
            {canAccessMenu('activity_logs') && (
              <button
                type="button"
                onClick={() => onNavigate('activity_logs')}
                className="text-xs font-semibold text-[#0284C7] hover:text-[#0B3B8C] whitespace-nowrap cursor-pointer"
              >
                Lihat Semua
              </button>
            )}
          </div>

          <div className="flex-1 divide-y divide-[#EEF4FA] overflow-y-auto max-h-[290px] pr-1">
            {loading ? (
              <div className="py-10 text-center text-xs text-slate-400">Memuat aktivitas...</div>
            ) : !data?.recent_activities.length ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Belum ada riwayat aktivitas tercatat.
              </div>
            ) : (
              data.recent_activities.map((log) => (
                <div key={log.id} className="py-3 first:pt-0">
                  <p className="text-xs font-medium text-[#0F2442] leading-snug">
                    {log.description}
                  </p>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1">
                    <span className="font-medium text-slate-600">{log.user_name}</span>
                    <span aria-hidden="true">·</span>
                    <Clock className="w-3 h-3" />
                    <span className="tabular-nums">{formatDateTimeID(log.created_at)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Documents Table */}
      <div className="esidara-card rounded-2xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-6 py-4 border-b border-[#E6EEF8]">
          <div>
            <h3 className="text-base font-bold text-[#0B2A5B]">Ringkasan Dokumen Terbaru</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Surat masuk dan surat keluar terakhir yang diinput beserta kode arsipnya.
            </p>
          </div>
          {canAccessMenu('search_tracking') && (
            <button
              type="button"
              onClick={() => onNavigate('search_tracking')}
              className="text-xs font-semibold text-[#0284C7] hover:text-[#0B3B8C] whitespace-nowrap cursor-pointer"
            >
              Pencarian Global
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-5">Jenis & Agenda</th>
                <th className="py-3 px-4">Nomor Surat</th>
                <th className="py-3 px-4">Asal / Tujuan</th>
                <th className="py-3 px-4">Perihal</th>
                <th className="py-3 px-4">Tanggal</th>
                <th className="py-3 px-4">Kode Arsip</th>
                <th className="py-3 px-5 text-right">Lampiran</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4FA] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Memuat dokumen terbaru...
                  </td>
                </tr>
              ) : !data?.recent_documents.length ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <FileText className="w-9 h-9 text-slate-300 mx-auto mb-2.5" />
                    <p className="text-sm font-semibold text-[#0B2A5B]">
                      Belum ada dokumen surat tercatat
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Mulai tambahkan Surat Masuk atau Surat Keluar untuk mengisi buku agenda dan arsip digital.
                    </p>
                  </td>
                </tr>
              ) : (
                data.recent_documents.map((doc) => (
                  <tr key={`${doc.letter_type}-${doc.id}`} className="hover:bg-[#F8FBFF] transition-colors">
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          doc.letter_type === 'incoming' ? 'text-[#0B3B8C]' : 'text-[#0284C7]'
                        }`}
                      >
                        {doc.letter_type === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'}
                      </span>
                      <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                        {doc.agenda_number}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-[#0F2442] whitespace-nowrap">
                      {doc.letter_number}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 max-w-[180px] truncate">{doc.party}</td>
                    <td className="py-3.5 px-4 text-[#0F2442] font-medium max-w-[260px] truncate">
                      {doc.subject}
                      <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                        {doc.category_name}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatTanggalID(doc.letter_date)}
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                      {doc.archive_code || '-'}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      {doc.file_name ? (
                        <button
                          type="button"
                          onClick={() => {
                            const docActions = getDocumentActions(doc.letter_type);
                            onPreviewDocument({
                              letterType: doc.letter_type,
                              id: doc.id,
                              title: `${doc.letter_number} — ${doc.subject}`,
                              fileName: doc.file_name,
                              canDownload: docActions.canDownload,
                              canPrint: docActions.canPrint,
                            });
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0284C7] hover:text-[#0B3B8C] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Pratinjau
                        </button>
                      ) : (
                        <span className="text-slate-400">Tanpa file</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
