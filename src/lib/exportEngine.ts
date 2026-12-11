import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import type { AppSettings, SchoolSettings } from '../types/esidara.ts';

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function formatTanggalID(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!year || month < 0 || month > 11 || !day) return dateStr;
  return `${day} ${BULAN_ID[month]} ${year}`;
}

export function formatHariTanggalID(date: Date = new Date()): string {
  return `${HARI_ID[date.getDay()]}, ${date.getDate()} ${BULAN_ID[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatDateTimeID(dtStr: string | null | undefined): string {
  if (!dtStr) return '-';
  const parsed = new Date(dtStr.includes('T') ? dtStr : `${dtStr.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return dtStr;
  const d = parsed.getDate();
  const m = BULAN_ID[parsed.getMonth()]?.slice(0, 3) || '';
  const y = parsed.getFullYear();
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  return `${d} ${m} ${y}, ${hh}:${mm}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function loadImageAsPngDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 128, img.naturalHeight || 128));
    canvas.width = Math.max(64, Math.round((img.naturalWidth || 128) * scale));
    canvas.height = Math.max(64, Math.round((img.naturalHeight || 128) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export interface ReportPdfColumn {
  header: string;
  key: string;
}

export interface OfficialReportPayload {
  title: string;
  periodLabel: string;
  columns: ReportPdfColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
  school: SchoolSettings;
  appSettings: AppSettings;
  fileName: string;
  orientation?: 'portrait' | 'landscape';
}

export async function downloadOfficialReportPdf(payload: OfficialReportPayload): Promise<void> {
  const orientation = payload.orientation || 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;

  const [leftLogo, rightLogo] = await Promise.all([
    loadImageAsPngDataUrl(payload.appSettings.logo_kabupaten_url),
    loadImageAsPngDataUrl(payload.appSettings.logo_school_url),
  ]);

  const leftSizeMm = Math.min(24, Math.max(14, Math.round((payload.appSettings.logo_kabupaten_size || 72) * 0.28)));
  const rightSizeMm = Math.min(24, Math.max(14, Math.round((payload.appSettings.logo_school_size || 72) * 0.28)));

  const drawKopSurat = () => {
    const topY = 10;
    if (leftLogo) {
      doc.addImage(leftLogo, 'PNG', marginX, topY, leftSizeMm, leftSizeMm);
    }
    if (rightLogo) {
      doc.addImage(rightLogo, 'PNG', pageWidth - marginX - rightSizeMm, topY, rightSizeMm, rightSizeMm);
    }

    const centerX = pageWidth / 2;
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`PEMERINTAH KABUPATEN ${payload.school.regency.toUpperCase()}`, centerX, topY + 5, { align: 'center' });
    doc.setFontSize(10);
    doc.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', centerX, topY + 10, { align: 'center' });
    doc.setFontSize(13.5);
    doc.text(payload.school.school_name.toUpperCase(), centerX, topY + 16, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    const addrLine = `${payload.school.address}, Kel./Desa ${payload.school.village}, Kec. ${payload.school.district}, Kab. ${payload.school.regency}, ${payload.school.province} ${payload.school.postal_code}`;
    doc.text(addrLine, centerX, topY + 21, { align: 'center' });
    const contactLine = `NPSN: ${payload.school.npsn}  |  Telp: ${payload.school.phone}  |  Email: ${payload.school.email}`;
    doc.text(contactLine, centerX, topY + 25.2, { align: 'center' });

    // Official double line under letterhead
    doc.setDrawColor(11, 42, 91);
    doc.setLineWidth(0.9);
    doc.line(marginX, topY + 28.5, pageWidth - marginX, topY + 28.5);
    doc.setLineWidth(0.3);
    doc.line(marginX, topY + 29.8, pageWidth - marginX, topY + 29.8);
  };

  const head = [payload.columns.map((c) => c.header)];
  const body = payload.rows.map((row) =>
    payload.columns.map((c) => String(row[c.key] ?? '-'))
  );

  // Title section on page 1
  drawKopSurat();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(11, 42, 91);
  doc.text(payload.title.toUpperCase(), pageWidth / 2, 47, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Periode: ${payload.periodLabel}`, pageWidth / 2, 52.5, { align: 'center' });

  autoTable(doc, {
    startY: 57,
    margin: { top: 44, left: marginX, right: marginX, bottom: 20 },
    head,
    body: body.length > 0 ? body : [payload.columns.map((_, i) => (i === 0 ? '-' : i === 1 ? 'Tidak ada data pada periode ini.' : ''))],
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [11, 59, 140],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: [244, 248, 252],
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawKopSurat();
      }
    },
  });

  // Signature block on final page
  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 80;
  let sigY = finalY + 12;
  if (sigY + 38 > pageHeight - 16) {
    doc.addPage();
    drawKopSurat();
    sigY = 48;
  }

  const sigX = pageWidth - marginX - 66;
  const todayStr = formatTanggalID(new Date().toISOString().slice(0, 10));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${payload.school.regency}, ${todayStr}`, sigX, sigY);
  doc.text(`Kepala ${payload.school.school_name},`, sigX, sigY + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.text(payload.school.principal_name, sigX, sigY + 26);
  doc.setLineWidth(0.3);
  doc.line(sigX, sigY + 27.2, sigX + 60, sigY + 27.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`NIP. ${payload.school.principal_nip}`, sigX, sigY + 32);

  // Page numbering footer on all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Dicetak melalui ${payload.appSettings.app_name} — ${payload.school.school_name}`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  doc.save(payload.fileName.endsWith('.pdf') ? payload.fileName : `${payload.fileName}.pdf`);
}

export async function downloadSingleLetterPdf(opts: {
  title: string;
  fields: Array<{ label: string; value: string }>;
  school: SchoolSettings;
  appSettings: AppSettings;
  fileName: string;
}): Promise<void> {
  await downloadOfficialReportPdf({
    title: opts.title,
    periodLabel: `Dicetak ${formatTanggalID(new Date().toISOString().slice(0, 10))}`,
    columns: [
      { header: 'Rincian Data Surat', key: 'label' },
      { header: 'Keterangan', key: 'value' },
    ],
    rows: opts.fields.map((f) => ({ label: f.label, value: f.value || '-' })),
    school: opts.school,
    appSettings: opts.appSettings,
    fileName: opts.fileName,
    orientation: 'portrait',
  });
}

export async function exportRowsToExcel(opts: {
  sheetName: string;
  title: string;
  periodLabel: string;
  schoolName: string;
  columns: ReportPdfColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
  fileName: string;
}): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'E-SIDARA SMPN 1 Sukamara';
  wb.created = new Date();

  const ws = wb.addWorksheet(opts.sheetName.slice(0, 31));
  const colCount = Math.max(1, opts.columns.length);

  ws.addRow([opts.schoolName.toUpperCase()]);
  ws.mergeCells(1, 1, 1, colCount);
  ws.getRow(1).font = { bold: true, size: 13, color: { argb: 'FF0B2A5B' } };

  ws.addRow([opts.title.toUpperCase()]);
  ws.mergeCells(2, 1, 2, colCount);
  ws.getRow(2).font = { bold: true, size: 11, color: { argb: 'FF0B3B8C' } };

  ws.addRow([`Periode: ${opts.periodLabel} · Dicetak: ${formatTanggalID(new Date().toISOString().slice(0, 10))}`]);
  ws.mergeCells(3, 1, 3, colCount);
  ws.getRow(3).font = { size: 10, color: { argb: 'FF475569' } };

  ws.addRow([]);

  const headerRow = ws.addRow(opts.columns.map((c) => c.header));
  headerRow.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0B3B8C' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  for (const row of opts.rows) {
    const dataRow = ws.addRow(
      opts.columns.map((c) => {
        const v = row[c.key];
        return v === null || v === undefined ? '-' : v;
      })
    );
    dataRow.font = { size: 10, color: { argb: 'FF0F172A' } };
    dataRow.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  }

  ws.columns = opts.columns.map((col, idx) => {
    const maxLen = Math.max(
      col.header.length + 4,
      ...opts.rows.map((r) => String(r[col.key] ?? '').length + 2),
      idx === 0 ? 6 : 16
    );
    return { width: Math.min(46, maxLen) };
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.fileName.endsWith('.xlsx') ? opts.fileName : `${opts.fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
