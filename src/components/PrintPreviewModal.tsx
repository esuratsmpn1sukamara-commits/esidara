import { useState } from 'react';
import { FileDown, Loader2, Printer, X } from 'lucide-react';
import type { AppSettings, SchoolSettings } from '../types/esidara.ts';
import { downloadOfficialReportPdf } from '../lib/exportEngine.ts';
import { printOfficialReportDirectly } from '../lib/printHtml.ts';
import { PrintReportSheet, type PrintDocumentData } from './PrintReportSheet.tsx';

interface PrintPreviewModalProps {
  data: PrintDocumentData | null;
  school: SchoolSettings;
  appSettings: AppSettings;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function PrintPreviewModal({
  data,
  school,
  appSettings,
  onClose,
  onNotify,
}: PrintPreviewModalProps) {
  const [printing, setPrinting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  if (!data) return null;

  const handlePrintNow = async () => {
    setPrinting(true);
    try {
      const ok = await printOfficialReportDirectly(data, school, appSettings);
      if (!ok) {
        window.print();
      }
    } catch {
      try {
        window.print();
      } catch {
        onNotify('Dialog cetak diblokir browser. Gunakan tombol Unduh PDF A4 untuk mencetak.', 'error');
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      await downloadOfficialReportPdf({
        title: data.title,
        periodLabel: data.periodLabel,
        columns: data.columns,
        rows: data.rows,
        school,
        appSettings,
        fileName: `${data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.pdf`,
        orientation: data.columns.length > 5 ? 'landscape' : 'portrait',
      });
      onNotify('Dokumen PDF A4 berkop resmi berhasil diunduh.');
    } catch {
      onNotify('Gagal membuat file PDF.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/55 backdrop-blur-[2px] p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau Cetak Dokumen A4"
    >
      <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#0B2A5B] truncate">
              Pratinjau Cetak A4 — {data.title}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Kop surat resmi {school.school_name} otomatis tercetak pada setiap halaman.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B3B8C] bg-white border border-[#CFE0F5] rounded-xl hover:bg-[#EFF6FF] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
              Unduh PDF A4
            </button>
            <button
              type="button"
              disabled={printing}
              onClick={handlePrintNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl esidara-btn-shadow disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              Cetak ke Printer
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Tutup pratinjau cetak"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-[#E6EEF8]/70 p-4 sm:p-6">
          <PrintReportSheet
            data={data}
            school={school}
            appSettings={appSettings}
            previewMode
          />
        </div>
      </div>
    </div>
  );
}
