import type { AppSettings, SchoolSettings } from '../types/esidara.ts';
import { formatTanggalID } from './exportEngine.ts';
import type { PrintDocumentData } from '../components/PrintReportSheet.tsx';

function createHiddenPrintFrame(): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  return iframe;
}

function waitForImages(doc: Document): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          setTimeout(done, 2500);
        })
    )
  ).then(() => undefined);
}

/**
 * Prints an array of crisp image data URLs (from rendered PDF.js pages or uploaded images)
 * using a same-origin hidden iframe so browser print never hits cross-origin SecurityError.
 */
export async function printImagePagesDirectly(
  pageDataUrls: string[],
  title: string
): Promise<boolean> {
  if (pageDataUrls.length === 0) return false;
  const iframe = createHiddenPrintFrame();
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;

  if (!doc || !win) {
    iframe.remove();
    return false;
  }

  doc.title = title;
  const style = doc.createElement('style');
  style.textContent = `
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; background: #fff; }
    .page-wrap {
      width: 100%;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      page-break-after: always;
      break-after: page;
    }
    .page-wrap:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    img {
      max-width: 100%;
      max-height: 278mm;
      object-fit: contain;
      display: block;
    }
  `;
  doc.head.appendChild(style);

  for (const src of pageDataUrls) {
    const wrap = doc.createElement('div');
    wrap.className = 'page-wrap';
    const img = doc.createElement('img');
    img.src = src;
    wrap.appendChild(img);
    doc.body.appendChild(wrap);
  }

  await waitForImages(doc);

  return new Promise<boolean>((resolve) => {
    const cleanup = () => {
      setTimeout(() => iframe.remove(), 1200);
    };
    win.addEventListener('afterprint', cleanup, { once: true });
    try {
      win.focus();
      win.print();
      setTimeout(cleanup, 15000);
      resolve(true);
    } catch {
      iframe.remove();
      resolve(false);
    }
  });
}

/**
 * Builds and prints an official A4 school report/card with repeating Kop Surat (via table thead)
 * inside a clean same-origin hidden iframe using safe DOM creation APIs.
 */
export async function printOfficialReportDirectly(
  data: PrintDocumentData,
  school: SchoolSettings,
  appSettings: AppSettings
): Promise<boolean> {
  const iframe = createHiddenPrintFrame();
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;

  if (!doc || !win) {
    iframe.remove();
    return false;
  }

  const todayStr = formatTanggalID(new Date().toISOString().slice(0, 10));
  const leftSize = Math.min(92, Math.max(48, appSettings.logo_kabupaten_size || 72));
  const rightSize = Math.min(92, Math.max(48, appSettings.logo_school_size || 72));

  doc.title = `${data.title} — ${school.school_name}`;
  const style = doc.createElement('style');
  style.textContent = `
    @page { size: A4 portrait; margin: 12mm 14mm 15mm 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    table.outer-layout { width: 100%; border-collapse: collapse; }
    table.outer-layout > thead { display: table-header-group; }
    table.outer-layout > tfoot { display: table-footer-group; }
    .kop-wrap {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 3px solid #0B2A5B;
    }
    .kop-subline {
      border-bottom: 1px solid #0B2A5B;
      margin-top: 2px;
      margin-bottom: 14px;
    }
    .kop-center { flex: 1; text-align: center; line-height: 1.3; }
    .kop-l1 { font-size: 11px; font-weight: 700; text-transform: uppercase; margin: 0; }
    .kop-l2 { font-size: 11px; font-weight: 700; text-transform: uppercase; margin: 1px 0 0; }
    .kop-school { font-size: 15px; font-weight: 800; text-transform: uppercase; color: #0B2A5B; margin: 2px 0 0; }
    .kop-addr { font-size: 9.5px; color: #334155; margin: 3px 0 0; }
    .kop-contact { font-size: 9px; color: #475569; margin: 1px 0 0; }
    .report-heading { text-align: center; margin: 6px 0 14px; }
    .report-title { font-size: 13px; font-weight: 700; text-transform: uppercase; color: #0B2A5B; margin: 0; }
    .report-period { font-size: 10.5px; color: #475569; margin: 3px 0 0; }
    table.data-grid { width: 100%; border-collapse: collapse; font-size: 10px; }
    table.data-grid th {
      background: #0B3B8C;
      color: #ffffff;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border: 1px solid #cbd5e1;
    }
    table.data-grid td {
      padding: 5.5px 8px;
      border: 1px solid #cbd5e1;
      vertical-align: top;
      color: #0f172a;
    }
    table.data-grid tbody tr:nth-child(even) td { background: #f8fafc; }
    table.data-grid tr { page-break-inside: avoid; break-inside: avoid; }
    .sig-section { display: flex; justify-content: flex-end; margin-top: 26px; page-break-inside: avoid; }
    .sig-box { width: 230px; font-size: 10.5px; line-height: 1.4; }
    .sig-space { height: 58px; }
    .sig-name { font-weight: 700; text-decoration: underline; margin: 0; }
    .sig-nip { font-size: 10px; margin: 2px 0 0; }
    .footer-bar {
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #64748b;
      border-top: 1px solid #e2e8f0;
      padding-top: 6px;
      margin-top: 16px;
    }
  `;
  doc.head.appendChild(style);

  const outer = doc.createElement('table');
  outer.className = 'outer-layout';

  // THEAD: Repeating Kop Surat
  const thead = doc.createElement('thead');
  const headTr = doc.createElement('tr');
  const headTh = doc.createElement('th');
  headTh.style.fontWeight = 'normal';
  headTh.style.textAlign = 'left';

  const kopWrap = doc.createElement('div');
  kopWrap.className = 'kop-wrap';

  const leftImg = doc.createElement('img');
  leftImg.src = new URL(appSettings.logo_kabupaten_url, window.location.origin).href;
  leftImg.style.width = `${leftSize}px`;
  leftImg.style.height = `${leftSize}px`;
  leftImg.style.objectFit = 'contain';
  kopWrap.appendChild(leftImg);

  const kopCenter = doc.createElement('div');
  kopCenter.className = 'kop-center';
  const addP = (parent: HTMLElement, cls: string, txt: string) => {
    const p = doc.createElement('p');
    p.className = cls;
    p.textContent = txt;
    parent.appendChild(p);
  };
  addP(kopCenter, 'kop-l1', `PEMERINTAH KABUPATEN ${school.regency.toUpperCase()}`);
  addP(kopCenter, 'kop-l2', 'DINAS PENDIDIKAN DAN KEBUDAYAAN');
  addP(kopCenter, 'kop-school', school.school_name.toUpperCase());
  addP(
    kopCenter,
    'kop-addr',
    `${school.address}, Kel./Desa ${school.village}, Kec. ${school.district}, Kab. ${school.regency}, ${school.province} ${school.postal_code}`
  );
  addP(
    kopCenter,
    'kop-contact',
    `NPSN: ${school.npsn}  |  Telp: ${school.phone}  |  Email: ${school.email}`
  );
  kopWrap.appendChild(kopCenter);

  const rightImg = doc.createElement('img');
  rightImg.src = new URL(appSettings.logo_school_url, window.location.origin).href;
  rightImg.style.width = `${rightSize}px`;
  rightImg.style.height = `${rightSize}px`;
  rightImg.style.objectFit = 'contain';
  kopWrap.appendChild(rightImg);

  headTh.appendChild(kopWrap);
  const subline = doc.createElement('div');
  subline.className = 'kop-subline';
  headTh.appendChild(subline);
  headTr.appendChild(headTh);
  thead.appendChild(headTr);
  outer.appendChild(thead);

  // TBODY: Report Title, Table, Signature
  const tbody = doc.createElement('tbody');
  const bodyTr = doc.createElement('tr');
  const bodyTd = doc.createElement('td');

  const heading = doc.createElement('div');
  heading.className = 'report-heading';
  addP(heading, 'report-title', data.title);
  addP(heading, 'report-period', `Periode: ${data.periodLabel}`);
  bodyTd.appendChild(heading);

  const dataTable = doc.createElement('table');
  dataTable.className = 'data-grid';
  const dHead = doc.createElement('thead');
  const dHeadRow = doc.createElement('tr');
  for (const col of data.columns) {
    const th = doc.createElement('th');
    th.textContent = col.header;
    dHeadRow.appendChild(th);
  }
  dHead.appendChild(dHeadRow);
  dataTable.appendChild(dHead);

  const dBody = doc.createElement('tbody');
  if (data.rows.length === 0) {
    const tr = doc.createElement('tr');
    const td = doc.createElement('td');
    td.colSpan = Math.max(1, data.columns.length);
    td.style.textAlign = 'center';
    td.style.padding = '18px';
    td.textContent = 'Tidak ada data pada periode ini.';
    tr.appendChild(td);
    dBody.appendChild(tr);
  } else {
    for (const row of data.rows) {
      const tr = doc.createElement('tr');
      for (const col of data.columns) {
        const td = doc.createElement('td');
        td.textContent = String(row[col.key] ?? '-');
        tr.appendChild(td);
      }
      dBody.appendChild(tr);
    }
  }
  dataTable.appendChild(dBody);
  bodyTd.appendChild(dataTable);

  // Signature block
  const sigSec = doc.createElement('div');
  sigSec.className = 'sig-section';
  const sigBox = doc.createElement('div');
  sigBox.className = 'sig-box';
  addP(sigBox, '', `${school.regency}, ${todayStr}`);
  addP(sigBox, '', `Kepala ${school.school_name},`);
  const spacer = doc.createElement('div');
  spacer.className = 'sig-space';
  sigBox.appendChild(spacer);
  addP(sigBox, 'sig-name', school.principal_name);
  addP(sigBox, 'sig-nip', `NIP. ${school.principal_nip}`);
  sigSec.appendChild(sigBox);
  bodyTd.appendChild(sigSec);

  bodyTr.appendChild(bodyTd);
  tbody.appendChild(bodyTr);
  outer.appendChild(tbody);

  // TFOOT: Footer bar
  const tfoot = doc.createElement('tfoot');
  const footTr = doc.createElement('tr');
  const footTd = doc.createElement('td');
  const footBar = doc.createElement('div');
  footBar.className = 'footer-bar';
  const fLeft = doc.createElement('span');
  fLeft.textContent = `Dicetak melalui ${appSettings.app_name} — ${school.school_name}`;
  const fRight = doc.createElement('span');
  fRight.textContent = `Tanggal cetak: ${todayStr}`;
  footBar.appendChild(fLeft);
  footBar.appendChild(fRight);
  footTd.appendChild(footBar);
  footTr.appendChild(footTd);
  tfoot.appendChild(footTr);
  outer.appendChild(tfoot);

  doc.body.appendChild(outer);

  await waitForImages(doc);

  return new Promise<boolean>((resolve) => {
    const cleanup = () => {
      setTimeout(() => iframe.remove(), 1200);
    };
    win.addEventListener('afterprint', cleanup, { once: true });
    try {
      win.focus();
      win.print();
      setTimeout(cleanup, 15000);
      resolve(true);
    } catch {
      iframe.remove();
      resolve(false);
    }
  });
}
