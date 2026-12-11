import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Settings,
  Tag,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTimeID } from '../lib/exportEngine.ts';
import type { ActivityLog, AppSettings, LetterCategory, UserProfile } from '../types/esidara.ts';

interface SystemSettingsViewProps {
  initialTab?: 'profile' | 'config' | 'categories' | 'backup' | 'logs';
  currentUser: UserProfile;
  appSettings: AppSettings;
  categories: LetterCategory[];
  canEditSystem: boolean;
  canViewLogs: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onAppSettingsUpdated: (settings: AppSettings) => void;
  onCategoriesChanged: () => Promise<void>;
  onAfterRestore?: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function SystemSettingsView({
  initialTab = 'profile',
  currentUser,
  appSettings,
  categories,
  canEditSystem,
  canViewLogs,
  onUserUpdated,
  onAppSettingsUpdated,
  onCategoriesChanged,
  onAfterRestore,
  onNotify,
}: SystemSettingsViewProps) {
  const resolveAllowedTab = (
    requested: 'profile' | 'config' | 'categories' | 'backup' | 'logs'
  ): 'profile' | 'config' | 'categories' | 'backup' | 'logs' => {
    if (requested === 'logs' && !canViewLogs) return 'profile';
    if ((requested === 'config' || requested === 'categories') && !canEditSystem) return 'profile';
    if (requested === 'backup' && currentUser.role_code !== 'super_admin') return 'profile';
    return requested;
  };

  const [tab, setTab] = useState<'profile' | 'config' | 'categories' | 'backup' | 'logs'>(() =>
    resolveAllowedTab(initialTab)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(resolveAllowedTab(initialTab));
  }, [initialTab, canViewLogs, canEditSystem, currentUser.role_code]);

  // Profile & password
  const [pName, setPName] = useState(currentUser.full_name);
  const [pNip, setPNip] = useState(currentUser.nip || '');
  const [pPos, setPPos] = useState(currentUser.position || '');
  const [pPhone, setPPhone] = useState(currentUser.phone || '');
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confPwd, setConfPwd] = useState('');

  // App config
  const [cfg, setCfg] = useState<AppSettings>(appSettings);
  useEffect(() => setCfg(appSettings), [appSettings]);

  // Category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Activity logs
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [logPage, setLogPage] = useState(1);
  const [logQ, setLogQ] = useState('');
  const [logLoading, setLogLoading] = useState(false);

  const loadLogs = useCallback(async () => {
    setLogLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(logPage),
        page_size: '20',
      });
      if (logQ.trim()) params.set('q', logQ.trim());
      const res = await apiRequest<{ items: ActivityLog[]; total: number }>(
        `/api/activity-logs?${params.toString()}`
      );
      setLogs(res.items);
      setLogTotal(res.total);
    } catch {
      // ignore if user doesn't have log view permission
    } finally {
      setLogLoading(false);
    }
  }, [logPage, logQ]);

  useEffect(() => {
    if (tab === 'logs' && canViewLogs) loadLogs();
  }, [tab, canViewLogs, loadLogs]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: pName,
          nip: pNip,
          position: pPos,
          phone: pPhone,
        }),
      });
      onUserUpdated(res.user);
      onNotify('Profil pengguna berhasil diperbarui.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui profil.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPwd !== confPwd) {
      onNotify('Konfirmasi password baru tidak sesuai.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/profile/password', {
        method: 'PUT',
        body: JSON.stringify({ current_password: curPwd, new_password: newPwd }),
      });
      setCurPwd('');
      setNewPwd('');
      setConfPwd('');
      onNotify('Password akun Anda berhasil diubah.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengganti password.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAppConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ appSettings: AppSettings }>('/api/settings/app', {
        method: 'PUT',
        body: JSON.stringify(cfg),
      });
      onAppSettingsUpdated(res.appSettings);
      onNotify('Pengaturan aplikasi, format nomor, dan upload file berhasil disimpan.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: catName,
          description: catDesc,
        }),
      });
      setCatName('');
      setCatDesc('');
      await onCategoriesChanged();
      onNotify('Kategori surat baru berhasil ditambahkan.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menambah kategori.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (id: number) => {
    try {
      await apiRequest(`/api/categories/${id}`, { method: 'DELETE' });
      await onCategoriesChanged();
      onNotify('Kategori surat berhasil dihapus.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus kategori.', 'error');
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/system/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-esidara-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify('File backup database E-SIDARA berhasil diunduh.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat backup.', 'error');
    }
  };

  const handleRestoreBackup = async (file: File | null) => {
    if (!file) return;
    setSaving(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await apiRequest('/api/system/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      await onCategoriesChanged();
      if (onAfterRestore) await onAfterRestore();
      onNotify('Pemulihan database berhasil dilakukan.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memulihkan file backup.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const isSuperAdmin = currentUser.role_code === 'super_admin';

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#0B2A5B]">Pengaturan Sistem & Keamanan</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Kelola profil pribadi, kata sandi, format penomoran surat, kategori arsip, backup database, dan riwayat aktivitas.
        </p>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-[#DCE8F5] rounded-2xl w-fit">
        {(
          [
            { id: 'profile', label: 'Profil & Password', icon: User, show: true },
            { id: 'config', label: 'Penomoran & Upload', icon: Settings, show: canEditSystem },
            { id: 'categories', label: 'Kategori Surat', icon: Tag, show: canEditSystem },
            { id: 'backup', label: 'Backup & Pemulihan', icon: Database, show: isSuperAdmin },
            { id: 'logs', label: 'Riwayat Aktivitas', icon: Activity, show: canViewLogs },
          ] as const
        )
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-[#0B3B8C] text-white'
                    : 'text-slate-600 hover:text-[#0B3B8C] hover:bg-[#F0F7FF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* TAB 1: Profile & Change Password */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveProfile} className="esidara-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B] pb-3 border-b border-[#E6EEF8]">
              <User className="w-4 h-4 text-[#0284C7]" />
              Profil Pengguna
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">Email Akun</label>
              <input
                type="email"
                disabled
                value={currentUser.email}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-slate-50 text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">NIP</label>
                <input
                  type="text"
                  value={pNip}
                  onChange={(e) => setPNip(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">No. Telepon</label>
                <input
                  type="text"
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">Jabatan</label>
              <input
                type="text"
                value={pPos}
                onChange={(e) => setPPos(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Simpan Profil
              </button>
            </div>
          </form>

          <form onSubmit={handleChangePassword} className="esidara-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B] pb-3 border-b border-[#E6EEF8]">
              <KeyRound className="w-4 h-4 text-[#0284C7]" />
              Ganti Password
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                Password Saat Ini
              </label>
              <input
                type="password"
                required
                value={curPwd}
                onChange={(e) => setCurPwd(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                Password Baru (Minimal 8 karakter)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                Konfirmasi Password Baru
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confPwd}
                onChange={(e) => setConfPwd(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Perbarui Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2: App & Numbering & Upload Config */}
      {tab === 'config' && (
        <form onSubmit={handleSaveAppConfig} className="esidara-card rounded-2xl p-6 space-y-5 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">Nama Aplikasi</label>
              <input
                type="text"
                value={cfg.app_name}
                onChange={(e) => setCfg({ ...cfg, app_name: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">Subjudul Aplikasi</label>
              <input
                type="text"
                value={cfg.app_subtitle}
                onChange={(e) => setCfg({ ...cfg, app_subtitle: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#EEF4FA] space-y-3">
            <p className="text-xs font-bold text-[#0B2A5B]">Format Penomoran Otomatis</p>
            <p className="text-[11px] text-slate-500">
              Token tersedia: <code className="font-mono-num">{'{NO3}'}</code>,{' '}
              <code className="font-mono-num">{'{NO4}'}</code>,{' '}
              <code className="font-mono-num">{'{KODE}'}</code>,{' '}
              <code className="font-mono-num">{'{BULAN_ROMAWI}'}</code>,{' '}
              <code className="font-mono-num">{'{BULAN}'}</code>,{' '}
              <code className="font-mono-num">{'{TAHUN}'}</code>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Format Agenda Masuk
                </label>
                <input
                  type="text"
                  value={cfg.agenda_in_format}
                  onChange={(e) => setCfg({ ...cfg, agenda_in_format: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Format Agenda Keluar
                </label>
                <input
                  type="text"
                  value={cfg.agenda_out_format}
                  onChange={(e) => setCfg({ ...cfg, agenda_out_format: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Format Nomor Surat Keluar
                </label>
                <input
                  type="text"
                  value={cfg.outgoing_number_format}
                  onChange={(e) => setCfg({ ...cfg, outgoing_number_format: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#EEF4FA] space-y-3">
            <p className="text-xs font-bold text-[#0B2A5B]">Kebijakan Upload Dokumen</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Ukuran Maksimal (MB)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={cfg.max_upload_mb}
                  onChange={(e) => setCfg({ ...cfg, max_upload_mb: Number(e.target.value) || 10 })}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                  Jenis File Diizinkan (MIME Types, pisahkan koma)
                </label>
                <input
                  type="text"
                  value={cfg.allowed_mime_types}
                  onChange={(e) => setCfg({ ...cfg, allowed_mime_types: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Simpan Pengaturan Sistem
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Categories */}
      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddCategory} className="esidara-card rounded-2xl p-6 space-y-4 h-fit">
            <h3 className="text-sm font-bold text-[#0B2A5B]">Tambah Kategori Surat</h3>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">
                Nama Kategori (Teks)
              </label>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Contoh: Undangan & Rapat Dinas"
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1">Deskripsi</label>
              <textarea
                rows={3}
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Keterangan singkat jenis surat dalam kategori ini..."
                className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Kategori
            </button>
          </form>

          <div className="lg:col-span-2 esidara-card rounded-2xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-5">Nama Kategori</th>
                  <th className="py-3 px-4">Deskripsi</th>
                  <th className="py-3 px-5 text-right">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4FA]">
                {categories.map((cat) => (
                  <tr key={cat.id} className="hover:bg-[#F8FBFF]">
                    <td className="py-3 px-5 font-semibold text-[#0B2A5B] whitespace-nowrap">
                      {cat.name}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{cat.description || '-'}</td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        title="Hapus kategori"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Backup & Restore */}
      {tab === 'backup' && isSuperAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
          <div className="esidara-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B]">
              <Download className="w-4 h-4 text-[#0284C7]" />
              Cadangkan Database (Backup)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Unduh seluruh data identitas sekolah, kategori, surat masuk, surat keluar, buku agenda,
              arsip dokumen, serta matriks hak akses dalam format JSON terstruktur.
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Unduh File Backup (.json)
            </button>
          </div>

          <div className="esidara-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B]">
              <Upload className="w-4 h-4 text-[#0284C7]" />
              Pemulihan Database (Restore)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Pulihkan seluruh catatan surat, agenda, dan arsip dari file backup JSON E-SIDARA. Akun
              Super Admin aktif tetap dipertahankan agar akses tidak terputus.
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B3B8C] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#CFE0F5] rounded-xl cursor-pointer">
              <Upload className="w-4 h-4" />
              {saving ? 'Memulihkan...' : 'Pilih File Backup (.json)'}
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                disabled={saving}
                onChange={(e) => handleRestoreBackup(e.target.files?.[0] || null)}
              />
            </label>
          </div>
        </div>
      )}

      {/* TAB 5: Activity Logs */}
      {tab === 'logs' && (
        <div className="esidara-card rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-[#E6EEF8] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <input
              type="text"
              value={logQ}
              onChange={(e) => {
                setLogQ(e.target.value);
                setLogPage(1);
              }}
              placeholder="Cari nama pengguna, aksi, atau deskripsi aktivitas..."
              className="w-full sm:w-80 px-3.5 py-2 text-xs border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white"
            />
            <span className="text-xs text-slate-500 tabular-nums">
              Total {logTotal} catatan aktivitas
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FBFF] border-b border-[#E6EEF8] text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-5">Waktu</th>
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Aksi & Modul</th>
                  <th className="py-3 px-5">Deskripsi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4FA]">
                {logLoading ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-400">
                      Memuat riwayat aktivitas...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-400">
                      Belum ada riwayat aktivitas.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#F8FBFF]">
                      <td className="py-3 px-5 whitespace-nowrap tabular-nums text-slate-500">
                        {formatDateTimeID(l.created_at)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-[#0F2442]">{l.user_name}</div>
                        <div className="text-[11px] text-slate-500">{l.user_role}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono-num text-[#0B3B8C]">
                        {l.action}
                        <div className="text-[11px] font-sans text-slate-400">{l.module}</div>
                      </td>
                      <td className="py-3 px-5 text-slate-700">{l.description}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between px-5 py-3 border-t border-[#E6EEF8] bg-[#FAFCFF] text-xs text-slate-600">
            <span className="tabular-nums">
              Halaman {logPage} dari {Math.max(1, Math.ceil(logTotal / 20))}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={logPage <= 1}
                onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4E3F3] bg-white disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={logPage >= Math.max(1, Math.ceil(logTotal / 20))}
                onClick={() => setLogPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4E3F3] bg-white disabled:opacity-40 cursor-pointer"
              >
                Berikutnya
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
