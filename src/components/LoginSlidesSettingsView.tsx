import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AppSettings, LoginSlide, SchoolSettings } from '../types/esidara.ts';
import { LoginShadowSlidePanel } from './LoginShadowSlidePanel.tsx';

interface LoginSlidesSettingsViewProps {
  appSettings: AppSettings;
  school: SchoolSettings;
  onAppSettingsUpdated: (settings: AppSettings) => void;
  onSlidesChanged: (activeSlides: LoginSlide[]) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function LoginSlidesSettingsView({
  appSettings,
  school,
  onAppSettingsUpdated,
  onSlidesChanged,
  onNotify,
}: LoginSlidesSettingsViewProps) {
  const [slides, setSlides] = useState<LoginSlide[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Display mode draft state
  const [mode, setMode] = useState<'shadow_slide' | 'classic'>(
    appSettings.login_left_mode || 'shadow_slide'
  );
  const [shadowStyle, setShadowStyle] = useState<'soft' | 'medium' | 'deep'>(
    appSettings.login_shadow_style || 'medium'
  );
  const [intervalSec, setIntervalSec] = useState<number>(appSettings.login_slide_interval || 5);

  // New slide form state
  const [newTitle, setNewTitle] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [newFile, setNewFile] = useState<File | null>(null);
  const [newPreviewUrl, setNewPreviewUrl] = useState<string | null>(null);

  // Edit slide modal state
  const [editingSlide, setEditingSlide] = useState<LoginSlide | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editFile, setEditFile] = useState<File | null>(null);
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  useEffect(() => {
    setMode(appSettings.login_left_mode || 'shadow_slide');
    setShadowStyle(appSettings.login_shadow_style || 'medium');
    setIntervalSec(appSettings.login_slide_interval || 5);
  }, [appSettings.login_left_mode, appSettings.login_shadow_style, appSettings.login_slide_interval]);

  const loadSlides = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ slides: LoginSlide[]; appSettings: AppSettings }>(
        '/api/settings/login-slides'
      );
      setSlides(res.slides);
      onSlidesChanged(res.slides.filter((s) => s.is_active === 1));
    } catch (err: unknown) {
      onNotify(
        err instanceof Error ? err.message : 'Gagal memuat pengaturan slide halaman login.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify, onSlidesChanged]);

  useEffect(() => {
    loadSlides();
  }, [loadSlides]);

  useEffect(() => {
    return () => {
      if (newPreviewUrl) URL.revokeObjectURL(newPreviewUrl);
    };
  }, [newPreviewUrl]);

  useEffect(() => {
    return () => {
      if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    };
  }, [editPreviewUrl]);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ appSettings: AppSettings }>('/api/settings/login-slides/config', {
        method: 'PUT',
        body: JSON.stringify({
          login_left_mode: mode,
          login_shadow_style: shadowStyle,
          login_slide_interval: intervalSec,
        }),
      });
      onAppSettingsUpdated(res.appSettings);
      onNotify('Mode tampilan panel kiri halaman login berhasil disimpan.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan mode tampilan.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreateSlide = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFile) {
      onNotify('Silakan pilih file foto terlebih dahulu (PNG, JPG, atau WEBP).', 'error');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('title', newTitle.trim());
      form.append('caption', newCaption.trim());
      form.append('is_active', '1');
      form.append('image', newFile);

      const res = await apiRequest<{ slide: LoginSlide; slides: LoginSlide[] }>(
        '/api/settings/login-slides',
        { method: 'POST', body: form }
      );
      setSlides(res.slides);
      onSlidesChanged(res.slides.filter((s) => s.is_active === 1));
      setNewTitle('');
      setNewCaption('');
      setNewFile(null);
      if (newPreviewUrl) {
        URL.revokeObjectURL(newPreviewUrl);
        setNewPreviewUrl(null);
      }
      onNotify('Foto slide baru berhasil ditambahkan ke halaman login.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunggah foto slide.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleActive = async (slide: LoginSlide) => {
    try {
      const form = new FormData();
      form.append('title', slide.title);
      form.append('caption', slide.caption);
      form.append('is_active', slide.is_active === 1 ? '0' : '1');
      const res = await apiRequest<{ slides: LoginSlide[] }>(
        `/api/settings/login-slides/${slide.id}`,
        { method: 'PUT', body: form }
      );
      setSlides(res.slides);
      onSlidesChanged(res.slides.filter((s) => s.is_active === 1));
      onNotify(
        slide.is_active === 1
          ? `Slide "${slide.title}" disembunyikan dari halaman login.`
          : `Slide "${slide.title}" ditampilkan pada halaman login.`
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengubah status slide.', 'error');
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= slides.length) return;
    const reordered = [...slides];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setSlides(reordered);

    try {
      const res = await apiRequest<{ slides: LoginSlide[] }>('/api/settings/login-slides/reorder', {
        method: 'PUT',
        body: JSON.stringify({ ordered_ids: reordered.map((s) => s.id) }),
      });
      setSlides(res.slides);
      onSlidesChanged(res.slides.filter((s) => s.is_active === 1));
      onNotify('Urutan foto slide berhasil diperbarui.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui urutan slide.', 'error');
      loadSlides();
    }
  };

  const openEditModal = (slide: LoginSlide) => {
    setEditingSlide(slide);
    setEditTitle(slide.title);
    setEditCaption(slide.caption);
    setEditActive(slide.is_active === 1);
    setEditFile(null);
    if (editPreviewUrl) {
      URL.revokeObjectURL(editPreviewUrl);
      setEditPreviewUrl(null);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSlide) return;
    setSavingEdit(true);
    try {
      const form = new FormData();
      form.append('title', editTitle.trim());
      form.append('caption', editCaption.trim());
      form.append('is_active', editActive ? '1' : '0');
      if (editFile) form.append('image', editFile);

      const res = await apiRequest<{ slides: LoginSlide[] }>(
        `/api/settings/login-slides/${editingSlide.id}`,
        { method: 'PUT', body: form }
      );
      setSlides(res.slides);
      onSlidesChanged(res.slides.filter((s) => s.is_active === 1));
      setEditingSlide(null);
      onNotify('Perubahan foto slide berhasil disimpan.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui foto slide.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await apiRequest<{ slides: LoginSlide[] }>(`/api/settings/login-slides/${id}`, {
        method: 'DELETE',
      });
      setSlides(res.slides);
      onSlidesChanged(res.slides.filter((s) => s.is_active === 1));
      setConfirmDeleteId(null);
      onNotify('Foto slide berhasil dihapus.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus foto slide.', 'error');
    }
  };

  const previewAppSettings: AppSettings = {
    ...appSettings,
    login_left_mode: mode,
    login_shadow_style: shadowStyle,
    login_slide_interval: intervalSec,
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B2A5B]">Slide Halaman Login (Admin Utama)</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Atur mode tampilan Shadow Slide foto pada panel kiri halaman login, intensitas bayangan, kecepatan slide, serta kelola koleksi foto sekolah.
        </p>
      </div>

      {/* Mode Settings + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveConfig}
          className="xl:col-span-5 esidara-card rounded-2xl p-6 space-y-5"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B] pb-3 border-b border-[#E6EEF8]">
            <Layers className="w-4 h-4 text-[#0284C7]" />
            Mode Panel Kiri Halaman Login
          </div>

          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#0F2442]">Pilih Mode Tampilan</label>
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => setMode('shadow_slide')}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  mode === 'shadow_slide'
                    ? 'border-[#0284C7] bg-[#F0F7FF]'
                    : 'border-[#DCE8F5] bg-white hover:bg-[#FAFCFF]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B2A5B]">Mode Shadow Slide Foto</span>
                  {mode === 'shadow_slide' && <Check className="w-4 h-4 text-[#0284C7]" />}
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                  Menampilkan rangkaian foto sekolah bergaya tumpukan slide berbayang (shadow slide) otomatis dengan latar bergradasi biru tua.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('classic')}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  mode === 'classic'
                    ? 'border-[#0284C7] bg-[#F0F7FF]'
                    : 'border-[#DCE8F5] bg-white hover:bg-[#FAFCFF]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B2A5B]">Mode Biru Klasik Institusi</span>
                  {mode === 'classic' && <Check className="w-4 h-4 text-[#0284C7]" />}
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                  Menampilkan panel identitas biru tua klasik tanpa slide foto.
                </p>
              </button>
            </div>
          </div>

          {mode === 'shadow_slide' && (
            <>
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#0F2442]">
                  Kedalaman Gaya Bayangan (Shadow Depth)
                </label>
                <div className="grid grid-cols-3 gap-2 p-1 bg-[#F4F8FC] border border-[#DCE8F5] rounded-xl">
                  {(
                    [
                      { id: 'soft', label: 'Halus' },
                      { id: 'medium', label: 'Sedang' },
                      { id: 'deep', label: 'Dramatis' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setShadowStyle(opt.id)}
                      className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        shadowStyle === opt.id
                          ? 'bg-[#0B3B8C] text-white shadow-sm'
                          : 'text-slate-600 hover:text-[#0B2A5B]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#0F2442]">
                    Durasi Perpindahan Slide
                  </label>
                  <span className="text-xs font-mono-num font-bold text-[#0B3B8C] tabular-nums">
                    {intervalSec} detik
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={15}
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Number(e.target.value))}
                  className="w-full accent-[#0B3B8C] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>3 dtk (Cepat)</span>
                  <span>15 dtk (Tenang)</span>
                </div>
              </div>
            </>
          )}

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] disabled:opacity-60 rounded-xl esidara-btn-shadow cursor-pointer whitespace-nowrap"
            >
              {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Simpan Mode Tampilan
            </button>
          </div>
        </form>

        {/* Live Preview Panel */}
        <div className="xl:col-span-7 esidara-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0B2A5B]">Pratinjau Langsung Panel Kiri Login</h3>
              <p className="text-[11px] text-slate-500">
                Arahkan kursor ke pratinjau untuk menjeda slide atau klik kartu di belakang untuk berganti foto.
              </p>
            </div>
            <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
              {slides.filter((s) => s.is_active === 1).length} slide aktif
            </span>
          </div>

          <LoginShadowSlidePanel
            appSettings={previewAppSettings}
            schoolSummary={school}
            slides={slides}
            compact
          />
        </div>
      </div>

      {/* Add Photo Form + Slide Collection */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleCreateSlide}
          className="xl:col-span-4 esidara-card rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B] pb-3 border-b border-[#E6EEF8]">
            <Plus className="w-4 h-4 text-[#0284C7]" />
            Tambah Foto Slide Baru
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
              Pilih Foto (PNG, JPG, WEBP · Maks 5 MB)
            </label>
            <label className="block border border-dashed border-[#B7D0EC] hover:border-[#0284C7] rounded-xl p-4 bg-[#F8FBFF] cursor-pointer transition-colors text-center">
              {newPreviewUrl ? (
                <div className="space-y-2">
                  <img
                    src={newPreviewUrl}
                    alt="Pratinjau foto baru"
                    className="w-full h-36 object-cover rounded-lg border border-[#DCE8F5]"
                  />
                  <span className="text-[11px] font-medium text-[#0284C7] inline-block">
                    Klik untuk ganti foto ({newFile?.name})
                  </span>
                </div>
              ) : (
                <div className="py-4 flex flex-col items-center gap-1.5 text-slate-500">
                  <Upload className="w-6 h-6 text-[#0284C7]" />
                  <span className="text-xs font-semibold text-[#0B2A5B]">Pilih File Foto Sekolah</span>
                  <span className="text-[11px] text-slate-400">Rasio ideal 4:3 atau lanskap</span>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (newPreviewUrl) URL.revokeObjectURL(newPreviewUrl);
                  setNewFile(file);
                  setNewPreviewUrl(file ? URL.createObjectURL(file) : null);
                }}
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Judul Foto Slide</label>
            <input
              type="text"
              required
              maxLength={120}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Contoh: Halaman Utama SMPN 1 Sukamara"
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">
              Keterangan Singkat (Opsional)
            </label>
            <textarea
              rows={3}
              maxLength={240}
              value={newCaption}
              onChange={(e) => setNewCaption(e.target.value)}
              placeholder="Deskripsi singkat yang tampil di bagian bawah foto slide..."
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25"
            />
          </div>

          <button
            type="submit"
            disabled={uploading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] disabled:opacity-60 rounded-xl esidara-btn-shadow cursor-pointer"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Unggah & Tambahkan Slide
          </button>
        </form>

        {/* Slide List */}
        <div className="xl:col-span-8 esidara-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#0B2A5B]">Daftar Foto Slide Halaman Login</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Atur urutan, aktif/nonaktifkan tampilan, ubah teks, atau hapus foto slide.
              </p>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{slides.length} foto tersimpan</span>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
              Memuat daftar foto slide...
            </div>
          ) : slides.length === 0 ? (
            <div className="py-12 text-center px-6">
              <ImageIcon className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#0B2A5B]">Belum ada foto slide</p>
              <p className="text-xs text-slate-500 mt-1">
                Unggah minimal satu foto sekolah melalui formulir di samping untuk menampilkan Shadow Slide.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#EEF4FA]">
              {slides.map((slide, idx) => (
                <div
                  key={slide.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-[#FAFCFF] transition-colors"
                >
                  <div className="w-full sm:w-32 h-24 rounded-xl overflow-hidden border border-[#DCE8F5] bg-[#EAF2FB] shrink-0">
                    <img
                      src={slide.image_url}
                      alt={slide.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                      <span className="font-mono-num tabular-nums">Urutan #{idx + 1}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          slide.is_active === 1
                            ? 'font-semibold text-emerald-700'
                            : 'font-medium text-slate-400'
                        }
                      >
                        {slide.is_active === 1 ? 'Aktif di Login' : 'Disembunyikan'}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-[#0B2A5B] truncate">{slide.title}</h4>
                    <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                      {slide.caption || 'Tanpa keterangan tambahan.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      title="Geser ke atas"
                      className="p-2 rounded-lg border border-[#DCE8F5] text-slate-600 hover:bg-[#EFF6FF] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === slides.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      title="Geser ke bawah"
                      className="p-2 rounded-lg border border-[#DCE8F5] text-slate-600 hover:bg-[#EFF6FF] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(slide)}
                      title={slide.is_active === 1 ? 'Sembunyikan slide' : 'Tampilkan slide'}
                      className="p-2 rounded-lg border border-[#DCE8F5] text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] cursor-pointer"
                    >
                      {slide.is_active === 1 ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(slide)}
                      title="Edit foto & teks"
                      className="p-2 rounded-lg border border-[#DCE8F5] text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === slide.id ? (
                      <div className="inline-flex items-center gap-1 pl-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(slide.id)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(slide.id)}
                        title="Hapus slide"
                        className="p-2 rounded-lg border border-[#DCE8F5] text-slate-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Edit Slide Modal */}
      {editingSlide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2A5B]/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Foto Slide Login"
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl border border-[#DCE8F5] shadow-2xl w-full max-w-lg overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6EEF8] bg-[#F8FBFF]">
              <h3 className="text-sm font-bold text-[#0B2A5B]">Edit Foto Slide Login</h3>
              <button
                type="button"
                onClick={() => setEditingSlide(null)}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
                  Foto Slide (Klik gambar untuk mengganti)
                </label>
                <label className="block relative rounded-xl overflow-hidden border border-[#D4E3F3] cursor-pointer group">
                  <img
                    src={editPreviewUrl || editingSlide.image_url}
                    alt={editTitle}
                    referrerPolicy="no-referrer"
                    className="w-full h-44 object-cover"
                  />
                  <div className="absolute inset-0 bg-[#0B2A5B]/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs font-semibold text-white gap-1.5">
                    <Upload className="w-4 h-4" />
                    Ganti Foto
                  </div>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
                      setEditFile(f);
                      setEditPreviewUrl(f ? URL.createObjectURL(f) : null);
                    }}
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">Judul Slide</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">Keterangan</label>
                <textarea
                  rows={3}
                  maxLength={240}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F2442] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="rounded border-[#CFE0F5] accent-[#0B3B8C]"
                />
                Tampilkan slide ini di halaman login
              </label>
            </div>

            <div className="px-6 py-4 bg-[#FAFCFF] border-t border-[#E6EEF8] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSlide(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-[#DCE8F5] rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] disabled:opacity-60 rounded-xl cursor-pointer"
              >
                {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
