import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, Image as ImageIcon, Loader2, Save, Upload } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AppSettings, SchoolSettings } from '../types/esidara.ts';

interface SchoolSettingsViewProps {
  school: SchoolSettings;
  appSettings: AppSettings;
  canEdit: boolean;
  onSchoolUpdated: (school: SchoolSettings) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function SchoolIdentityView({
  school,
  appSettings,
  canEdit,
  onSchoolUpdated,
  onNotify,
}: SchoolSettingsViewProps) {
  const [form, setForm] = useState<SchoolSettings>(school);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(school);
  }, [school]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ school: SchoolSettings }>('/api/settings/school', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      onSchoolUpdated(res.school);
      onNotify('Identitas resmi sekolah berhasil disimpan dan langsung diperbarui pada kop cetak.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan identitas sekolah.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B2A5B]">Pengaturan Identitas Sekolah</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Data resmi sekolah yang tampil secara otomatis pada kop surat, laporan A4, PDF, dan penandatanganan.
        </p>
      </div>

      {/* Live Kop Surat Preview */}
      <div className="esidara-card rounded-2xl p-6">
        <p className="text-xs font-semibold text-[#0284C7] mb-3">Pratinjau Kop Laporan Resmi (Live)</p>
        <div className="border border-[#DCE8F5] rounded-xl p-5 bg-white">
          <div className="flex items-center justify-between gap-4 pb-3 border-b-[3px] border-[#0B2A5B]">
            <img
              src={appSettings.logo_kabupaten_url}
              alt="Logo Kabupaten"
              referrerPolicy="no-referrer"
              style={{
                width: `${appSettings.logo_kabupaten_size}px`,
                height: `${appSettings.logo_kabupaten_size}px`,
              }}
              className="object-contain shrink-0"
            />
            <div className="flex-1 text-center leading-snug">
              <p className="text-xs font-bold uppercase text-slate-800">
                PEMERINTAH KABUPATEN {(form.regency || 'SUKAMARA').toUpperCase()}
              </p>
              <p className="text-xs font-bold uppercase text-slate-700">
                DINAS PENDIDIKAN DAN KEBUDAYAAN
              </p>
              <p className="text-lg font-extrabold uppercase text-[#0B2A5B] mt-0.5">
                {form.school_name}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {form.address}, Kel./Desa {form.village}, Kec. {form.district}, Kab. {form.regency},{' '}
                {form.province} {form.postal_code}
              </p>
              <p className="text-[11px] text-slate-500">
                NPSN: {form.npsn} · Telp: {form.phone} · Email: {form.email}
              </p>
            </div>
            <img
              src={appSettings.logo_school_url}
              alt="Logo Sekolah"
              referrerPolicy="no-referrer"
              style={{
                width: `${appSettings.logo_school_size}px`,
                height: `${appSettings.logo_school_size}px`,
              }}
              className="object-contain shrink-0"
            />
          </div>
          <div className="border-b border-[#0B2A5B] mt-[2px]" />
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit} className="esidara-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B] pb-3 border-b border-[#E6EEF8]">
          <Building2 className="w-4 h-4 text-[#0284C7]" />
          Formulir Identitas Sekolah
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Nama Sekolah</label>
            <input
              type="text"
              required
              disabled={!canEdit}
              value={form.school_name}
              onChange={(e) => setForm({ ...form, school_name: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">NPSN</label>
            <input
              type="text"
              required
              disabled={!canEdit}
              value={form.npsn}
              onChange={(e) => setForm({ ...form, npsn: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0F2442] mb-1">Alamat Sekolah</label>
          <input
            type="text"
            required
            disabled={!canEdit}
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Desa / Kelurahan</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.village}
              onChange={(e) => setForm({ ...form, village: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Kecamatan</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Kabupaten</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.regency}
              onChange={(e) => setForm({ ...form, regency: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Provinsi</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.province}
              onChange={(e) => setForm({ ...form, province: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Kode Pos</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.postal_code}
              onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Nomor Telepon</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">Email Sekolah</label>
            <input
              type="email"
              disabled={!canEdit}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#EEF4FA]">
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">
              Nama Kepala Sekolah
            </label>
            <input
              type="text"
              required
              disabled={!canEdit}
              value={form.principal_name}
              onChange={(e) => setForm({ ...form, principal_name: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2442] mb-1">
              NIP Kepala Sekolah
            </label>
            <input
              type="text"
              required
              disabled={!canEdit}
              value={form.principal_nip}
              onChange={(e) => setForm({ ...form, principal_nip: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono-num border border-[#D4E3F3] rounded-xl disabled:bg-slate-50"
            />
          </div>
        </div>

        {canEdit && (
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl esidara-btn-shadow disabled:opacity-60 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Simpan Identitas Sekolah
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

interface LogoSettingsViewProps {
  appSettings: AppSettings;
  canEdit: boolean;
  onAppSettingsUpdated: (settings: AppSettings) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type LogoSlot = 'kabupaten' | 'school' | 'app';

export function LogoSettingsView({
  appSettings,
  canEdit,
  onAppSettingsUpdated,
  onNotify,
}: LogoSettingsViewProps) {
  const [files, setFiles] = useState<Record<LogoSlot, File | null>>({
    kabupaten: null,
    school: null,
    app: null,
  });
  const [previews, setPreviews] = useState<Record<LogoSlot, string>>({
    kabupaten: appSettings.logo_kabupaten_url,
    school: appSettings.logo_school_url,
    app: appSettings.logo_app_url,
  });
  const [sizes, setSizes] = useState<Record<LogoSlot, number>>({
    kabupaten: appSettings.logo_kabupaten_size,
    school: appSettings.logo_school_size,
    app: appSettings.logo_app_size,
  });
  const [positions, setPositions] = useState<Record<LogoSlot, 'left' | 'center' | 'right'>>({
    kabupaten: appSettings.logo_kabupaten_position,
    school: appSettings.logo_school_position,
    app: appSettings.logo_app_position,
  });
  const [savingSlot, setSavingSlot] = useState<LogoSlot | null>(null);
  const blobUrlsRef = useRef<Partial<Record<LogoSlot, string>>>({});
  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(() => {
    setPreviews((prev) => ({
      kabupaten: filesRef.current.kabupaten ? prev.kabupaten : appSettings.logo_kabupaten_url,
      school: filesRef.current.school ? prev.school : appSettings.logo_school_url,
      app: filesRef.current.app ? prev.app : appSettings.logo_app_url,
    }));
    setSizes({
      kabupaten: appSettings.logo_kabupaten_size,
      school: appSettings.logo_school_size,
      app: appSettings.logo_app_size,
    });
    setPositions({
      kabupaten: appSettings.logo_kabupaten_position,
      school: appSettings.logo_school_position,
      app: appSettings.logo_app_position,
    });
  }, [appSettings]);

  useEffect(() => {
    return () => {
      Object.values(blobUrlsRef.current).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, []);

  const handleSelectFile = (slot: LogoSlot, file: File | null) => {
    if (blobUrlsRef.current[slot]) {
      URL.revokeObjectURL(blobUrlsRef.current[slot]!);
      delete blobUrlsRef.current[slot];
    }
    setFiles((prev) => ({ ...prev, [slot]: file }));
    if (file) {
      const url = URL.createObjectURL(file);
      blobUrlsRef.current[slot] = url;
      setPreviews((prev) => ({ ...prev, [slot]: url }));
    } else {
      const serverUrl =
        slot === 'kabupaten'
          ? appSettings.logo_kabupaten_url
          : slot === 'school'
          ? appSettings.logo_school_url
          : appSettings.logo_app_url;
      setPreviews((prev) => ({ ...prev, [slot]: serverUrl }));
    }
  };

  const handleSaveSlot = async (slot: LogoSlot) => {
    setSavingSlot(slot);
    try {
      const fd = new FormData();
      if (files[slot]) {
        fd.append('logo', files[slot]!);
      }
      fd.append('size', String(sizes[slot]));
      fd.append('position', positions[slot]);

      const res = await apiRequest<{ appSettings: AppSettings }>(`/api/settings/logos/${slot}`, {
        method: 'POST',
        body: fd,
      });
      setFiles((prev) => ({ ...prev, [slot]: null }));
      onAppSettingsUpdated(res.appSettings);
      onNotify('Logo dan pengaturannya berhasil disimpan secara permanen.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan logo.', 'error');
    } finally {
      setSavingSlot(null);
    }
  };

  const cards: Array<{
    slot: LogoSlot;
    title: string;
    usage: string;
  }> = [
    {
      slot: 'kabupaten',
      title: 'A. Logo Kabupaten Sukamara',
      usage: 'Digunakan di sisi kiri Kop Laporan Resmi dan setiap halaman cetak A4 / PDF.',
    },
    {
      slot: 'school',
      title: 'B. Logo SMPN 1 Sukamara',
      usage: 'Digunakan di sisi kanan Kop Laporan Resmi dan setiap halaman cetak A4 / PDF.',
    },
    {
      slot: 'app',
      title: 'C. Logo Utama Aplikasi E-SIDARA',
      usage: 'Digunakan pada halaman Login, Sidebar navigasi, dan Favicon browser.',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B2A5B]">Pengaturan Logo Terpisah</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Unggah, pratinjau, serta atur ukuran dan posisi masing-masing logo instansi dan aplikasi secara permanen.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {cards.map(({ slot, title, usage }) => (
          <div key={slot} className="esidara-card rounded-2xl p-6 flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B2A5B]">
                <ImageIcon className="w-4 h-4 text-[#0284C7]" />
                {title}
              </div>
              <p className="text-xs text-slate-500 mt-1">{usage}</p>

              {/* Preview Box */}
              <div
                className={`mt-4 h-40 rounded-xl border border-[#DCE8F5] bg-[#F8FBFF] p-4 flex items-center ${
                  positions[slot] === 'left'
                    ? 'justify-start'
                    : positions[slot] === 'right'
                    ? 'justify-end'
                    : 'justify-center'
                }`}
              >
                <img
                  src={previews[slot]}
                  alt={title}
                  referrerPolicy="no-referrer"
                  style={{ width: `${sizes[slot]}px`, height: `${sizes[slot]}px` }}
                  className="object-contain transition-all"
                />
              </div>

              {/* Upload input */}
              {canEdit && (
                <div className="mt-4 space-y-3">
                  <label className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[#0B3B8C] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#CFE0F5] rounded-xl cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    {files[slot] ? files[slot]!.name : 'Pilih File Logo Baru (PNG/JPG/SVG)'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={(e) => handleSelectFile(slot, e.target.files?.[0] || null)}
                    />
                  </label>

                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                      <span>Ukuran Logo</span>
                      <span className="font-mono-num font-semibold text-[#0B2A5B]">{sizes[slot]} px</span>
                    </div>
                    <input
                      type="range"
                      min={32}
                      max={110}
                      value={sizes[slot]}
                      onChange={(e) =>
                        setSizes((prev) => ({ ...prev, [slot]: Number(e.target.value) }))
                      }
                      className="w-full accent-[#0B3B8C]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Posisi Logo</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['left', 'center', 'right'] as const).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => setPositions((prev) => ({ ...prev, [slot]: pos }))}
                          className={`py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                            positions[slot] === pos
                              ? 'bg-[#0B3B8C] text-white border-[#0B3B8C]'
                              : 'bg-white text-slate-600 border-[#D4E3F3] hover:bg-[#F8FBFF]'
                          }`}
                        >
                          {pos === 'left' ? 'Kiri' : pos === 'center' ? 'Tengah' : 'Kanan'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {canEdit && (
              <button
                type="button"
                disabled={savingSlot === slot}
                onClick={() => handleSaveSlot(slot)}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] rounded-xl disabled:opacity-60 cursor-pointer"
              >
                {savingSlot === slot ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan Logo
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
