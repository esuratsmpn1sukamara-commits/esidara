import { useEffect, useState } from 'react';
import { Download, FileText, Loader2, Printer, X, ZoomIn, ZoomOut } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fetchDocumentBlob, triggerDocumentDownload } from '../lib/api.ts';
import { printImagePagesDirectly } from '../lib/printHtml.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PreviewTarget {
  letterType: 'incoming' | 'outgoing';
  id: number;
  title: string;
  fileName: string | null;
  canDownload?: boolean;
  canPrint?: boolean;
}

interface DocumentPreviewModalProps {
  target: PreviewTarget | null;
  onClose: () => void;
}

export function DocumentPreviewModal({ target, onClose }: DocumentPreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [pdfPageImages, setPdfPageImages] = useState<string[]>([]);
  const [zoom, setZoom] = useState(100);

  useEffect(() => {
    if (!target) return;
    let active = true;
    let createdUrl: string | null = null;

    setLoading(true);
    setError(null);
    setImageUrl(null);
    setPdfPageImages([]);
    setZoom(100);

    fetchDocumentBlob(target.letterType, target.id, false)
      .then(async ({ blob, contentType }) => {
        if (!active) return;
        setMimeType(contentType);

        const isPdf =
          contentType.includes('pdf') ||
          (target.fileName || '').toLowerCase().endsWith('.pdf');
        const isImg = contentType.startsWith('image/');

        if (isPdf) {
          const buffer = await blob.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
          try {
            const pdfDoc = await loadingTask.promise;
            const renderedPages: string[] = [];

            for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
              if (!active) break;
              const page = await pdfDoc.getPage(pageNum);
              const viewport = page.getViewport({ scale: 1.75 });
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              if (!ctx) continue;
              canvas.width = Math.floor(viewport.width);
              canvas.height = Math.floor(viewport.height);
              await page.render({ canvasContext: ctx, viewport, canvas }).promise;
              renderedPages.push(canvas.toDataURL('image/png'));
            }

            if (active) {
              setPdfPageImages(renderedPages);
            }
          } finally {
            await loadingTask.destroy().catch(() => {});
          }
        } else if (isImg) {
          createdUrl = URL.createObjectURL(blob);
          setImageUrl(createdUrl);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat pratinjau dokumen.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [target]);

  if (!target) return null;

  const isPdf =
    mimeType.includes('pdf') || (target.fileName || '').toLowerCase().endsWith('.pdf');
  const isImage = mimeType.startsWith('image/');
  const canPrintNow = (isPdf && pdfPageImages.length > 0) || (isImage && Boolean(imageUrl));

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const pages = isPdf ? pdfPageImages : imageUrl ? [imageUrl] : [];
      if (pages.length > 0) {
        const ok = await printImagePagesDirectly(pages, target.title);
        if (!ok) window.print();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mencetak dokumen.');
    } finally {
      setPrinting(false);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await triggerDocumentDownload(target.letterType, target.id, target.fileName);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh dokumen asli.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/55 backdrop-blur-[2px] p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau Dokumen"
    >
      <div className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#0B2A5B] truncate">{target.title}</h3>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {target.fileName || 'Dokumen Lampiran'}
              {pdfPageImages.length > 0 ? ` · ${pdfPageImages.length} halaman` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canPrintNow && (
              <div className="hidden sm:inline-flex items-center border border-[#D4E3F3] rounded-lg bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(60, z - 15))}
                  title="Perkecil"
                  className="p-2 text-slate-600 hover:bg-[#EFF6FF] cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-[11px] font-mono-num text-slate-600 tabular-nums">
                  {zoom}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(180, z + 15))}
                  title="Perbesar"
                  className="p-2 text-slate-600 hover:bg-[#EFF6FF] cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {target.canPrint !== false && canPrintNow && (
              <button
                type="button"
                disabled={printing}
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B2A5B] bg-white border border-[#D4E3F3] rounded-lg hover:bg-[#EFF6FF] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
              >
                {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                Cetak
              </button>
            )}

            {target.canDownload !== false && (
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082D6B] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
              >
                {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Unduh Asli
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              aria-label="Tutup pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#E6EEF8]/80 overflow-auto p-4 sm:p-6">
          {loading && (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-600">
              <Loader2 className="w-7 h-7 animate-spin text-[#0284C7]" />
              <p className="text-sm font-medium">Merender pratinjau dokumen...</p>
            </div>
          )}

          {!loading && error && (
            <div className="h-full flex items-center justify-center">
              <div className="bg-white border border-red-200 rounded-xl p-6 max-w-md text-center">
                <FileText className="w-10 h-10 text-red-400 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-800">{error}</p>
              </div>
            </div>
          )}

          {!loading && !error && isPdf && pdfPageImages.length > 0 && (
            <div className="flex flex-col items-center gap-5">
              {pdfPageImages.map((src, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-lg shadow-md border border-[#D4E3F3] overflow-hidden"
                  style={{ width: `${Math.round((780 * zoom) / 100)}px`, maxWidth: '100%' }}
                >
                  <img
                    src={src}
                    alt={`Halaman ${idx + 1} — ${target.title}`}
                    className="w-full h-auto block"
                  />
                  <div className="px-3 py-1.5 bg-[#F8FBFF] border-t border-[#E6EEF8] text-[11px] text-slate-500 text-right tabular-nums">
                    Halaman {idx + 1} dari {pdfPageImages.length}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !error && isImage && imageUrl && (
            <div className="flex justify-center">
              <img
                src={imageUrl}
                alt={target.fileName || target.title}
                referrerPolicy="no-referrer"
                style={{ width: `${Math.round((760 * zoom) / 100)}px`, maxWidth: '100%' }}
                className="h-auto object-contain rounded-lg shadow-md bg-white p-2 border border-[#D4E3F3]"
              />
            </div>
          )}

          {!loading && !error && !canPrintNow && (
            <div className="h-full flex items-center justify-center">
              <div className="bg-white border border-[#DCE8F5] rounded-xl p-8 max-w-md text-center">
                <FileText className="w-12 h-12 text-[#0284C7] mx-auto mb-3" />
                <p className="text-sm font-semibold text-[#0B2A5B] mb-1">
                  Format dokumen tidak dapat dipratinjau langsung
                </p>
                <p className="text-xs text-slate-500 mb-5">
                  File ({target.fileName}) tersimpan di server dan dapat langsung diunduh untuk dibuka.
                </p>
                {target.canDownload !== false && (
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={handleDownload}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B3B8C] rounded-xl hover:bg-[#082D6B] disabled:opacity-60 cursor-pointer"
                  >
                    {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    Unduh File Asli
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
