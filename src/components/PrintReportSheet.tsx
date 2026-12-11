import type { AppSettings, SchoolSettings } from '../types/esidara.ts';
import { formatTanggalID, type ReportPdfColumn } from '../lib/exportEngine.ts';

export interface PrintDocumentData {
  title: string;
  periodLabel: string;
  columns: ReportPdfColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
}

interface PrintReportSheetProps {
  data: PrintDocumentData | null;
  school: SchoolSettings;
  appSettings: AppSettings;
  previewMode?: boolean;
}

export function PrintReportSheet({
  data,
  school,
  appSettings,
  previewMode = false,
}: PrintReportSheetProps) {
  if (!data) return null;

  const todayStr = formatTanggalID(new Date().toISOString().slice(0, 10));
  const leftLogoSize = Math.min(100, Math.max(48, appSettings.logo_kabupaten_size || 72));
  const rightLogoSize = Math.min(100, Math.max(48, appSettings.logo_school_size || 72));

  return (
    <div
      className={
        previewMode
          ? 'bg-white text-slate-900 p-8 border border-[#E2ECF7] rounded-xl shadow-sm max-w-[210mm] mx-auto'
          : 'hidden print:block print-only-sheet bg-white text-black'
      }
    >
      <table className="print-report-wrapper w-full border-collapse">
        <thead>
          <tr>
            <th colSpan={data.columns.length} className="pb-4 font-normal text-left">
              {/* Official Kop Surat — repeats on every printed page */}
              <div className="flex items-center justify-between gap-4 pb-3 border-b-[3px] border-[#0B2A5B]">
                <div className="shrink-0 flex items-center justify-center" style={{ width: `${leftLogoSize + 10}px` }}>
                  <img
                    src={appSettings.logo_kabupaten_url}
                    alt={`Logo Kabupaten ${school.regency}`}
                    referrerPolicy="no-referrer"
                    style={{ width: `${leftLogoSize}px`, height: `${leftLogoSize}px` }}
                    className="object-contain"
                  />
                </div>
                <div className="flex-1 text-center leading-snug">
                  <p className="text-[12px] font-bold tracking-wide uppercase text-slate-900">
                    PEMERINTAH KABUPATEN {school.regency.toUpperCase()}
                  </p>
                  <p className="text-[11.5px] font-bold tracking-wide uppercase text-slate-800">
                    DINAS PENDIDIKAN DAN KEBUDAYAAN
                  </p>
                  <p className="text-[16px] font-extrabold tracking-tight uppercase text-[#0B2A5B] mt-0.5">
                    {school.school_name}
                  </p>
                  <p className="text-[10px] text-slate-700 mt-0.5">
                    {school.address}, Kel./Desa {school.village}, Kec. {school.district}, Kab. {school.regency},{' '}
                    {school.province} {school.postal_code}
                  </p>
                  <p className="text-[9.5px] text-slate-600">
                    NPSN: {school.npsn} · Telp: {school.phone} · Email: {school.email}
                  </p>
                </div>
                <div className="shrink-0 flex items-center justify-center" style={{ width: `${rightLogoSize + 10}px` }}>
                  <img
                    src={appSettings.logo_school_url}
                    alt={`Logo ${school.school_name}`}
                    referrerPolicy="no-referrer"
                    style={{ width: `${rightLogoSize}px`, height: `${rightLogoSize}px` }}
                    className="object-contain"
                  />
                </div>
              </div>
              <div className="border-b border-[#0B2A5B] mt-[2px]" />
            </th>
          </tr>
        </thead>

        <tbody>
          <tr>
            <td colSpan={data.columns.length} className="pt-2 pb-4 text-center">
              <h2 className="text-[14px] font-bold uppercase tracking-wide text-[#0B2A5B]">
                {data.title}
              </h2>
              <p className="text-[11px] text-slate-600 mt-0.5">Periode: {data.periodLabel}</p>
            </td>
          </tr>

          <tr>
            <td colSpan={data.columns.length}>
              <table className="w-full border-collapse text-[10.5px]">
                <thead>
                  <tr className="bg-[#0B3B8C] text-white">
                    {data.columns.map((col) => (
                      <th
                        key={col.key}
                        className="border border-slate-300 px-2.5 py-2 text-left font-semibold"
                      >
                        {col.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={data.columns.length}
                        className="border border-slate-300 px-3 py-6 text-center text-slate-500"
                      >
                        Belum ada data untuk ditampilkan pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    data.rows.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                        {data.columns.map((col) => (
                          <td
                            key={col.key}
                            className="border border-slate-300 px-2.5 py-1.5 align-top text-slate-800"
                          >
                            {String(row[col.key] ?? '-')}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </td>
          </tr>

          <tr>
            <td colSpan={data.columns.length} className="pt-8">
              <div className="flex justify-end">
                <div className="w-64 text-[11px] text-slate-900">
                  <p>
                    {school.regency}, {todayStr}
                  </p>
                  <p className="mt-0.5">Kepala {school.school_name},</p>
                  <div className="h-16" />
                  <p className="font-bold underline">{school.principal_name}</p>
                  <p className="text-[10.5px] font-mono-num">NIP. {school.principal_nip}</p>
                </div>
              </div>
            </td>
          </tr>
        </tbody>

        <tfoot>
          <tr>
            <td colSpan={data.columns.length} className="pt-6 text-[9.5px] text-slate-500">
              <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                <span>
                  Dicetak melalui {appSettings.app_name} — {school.school_name}
                </span>
                <span>Tanggal cetak: {todayStr}</span>
              </div>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
