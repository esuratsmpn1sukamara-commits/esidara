import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, User, IdCard, ArrowRight, Loader2 } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { AppSettings, AuthSession, LoginSlide, SchoolSettings } from '../types/esidara.ts';
import { LoginShadowSlidePanel } from './LoginShadowSlidePanel.tsx';

interface LoginScreenProps {
  needsInitialSetup: boolean;
  appSettings: AppSettings;
  schoolSummary: Partial<SchoolSettings>;
  loginSlides: LoginSlide[];
  onAuthenticated: (session: AuthSession) => void;
}

export function LoginScreen({
  needsInitialSetup,
  appSettings,
  schoolSummary,
  loginSlides,
  onAuthenticated,
}: LoginScreenProps) {
  const [setupMode, setSetupMode] = useState(needsInitialSetup);
  const [email, setEmail] = useState(needsInitialSetup ? 'superadmin@smpn1sukamara.sch.id' : '');
  const [fullName, setFullName] = useState(needsInitialSetup ? 'Administrator TU SMPN 1 Sukamara' : '');
  const [nip, setNip] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (setupMode) {
      if (password.length < 8) {
        setError('Password Super Admin minimal 8 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password tidak cocok.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = setupMode ? '/api/auth/setup-admin' : '/api/auth/login';
      const body = setupMode
        ? { email, full_name: fullName, nip, password }
        : { email, password };

      const session = await apiRequest<AuthSession>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      setAuthToken(session.token);
      onAuthenticated(session);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal memproses autentikasi.';
      setError(message);
      if (setupMode && message.includes('sudah aktif')) {
        setSetupMode(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8FC] flex flex-col lg:flex-row">
      {/* Left institutional / shadow-slide photo panel */}
      <LoginShadowSlidePanel
        appSettings={appSettings}
        schoolSummary={schoolSummary}
        slides={loginSlides}
      />

      {/* Right form container */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-14">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#DCE8F5] shadow-[0_12px_40px_-14px_rgba(11,42,91,0.12)] p-8">
          <div className="mb-7">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0284C7] mb-2">
              <ShieldCheck className="w-4 h-4" />
              <span>{setupMode ? 'Aktivasi Awal Sistem' : 'Autentikasi Pengguna'}</span>
            </div>
            <h2 className="text-2xl font-bold text-[#0B2A5B]">
              {setupMode ? 'Buat Akun Super Admin Utama' : 'Masuk ke E-SIDARA'}
            </h2>
            <p className="text-sm text-slate-500 mt-1.5">
              {setupMode
                ? 'Langkah pertama untuk mengaktifkan sistem. Akun Super Admin Utama dilindungi dan memegang kendali penuh aplikasi.'
                : 'Masukkan email dan password akun resmi Anda untuk mengakses administrasi persuratan.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {setupMode && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
                    Nama Lengkap Super Admin
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nama lengkap pengelola utama"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30 focus:border-[#0284C7] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
                    NIP (Opsional)
                  </label>
                  <div className="relative">
                    <IdCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={nip}
                      onChange={(e) => setNip(e.target.value)}
                      placeholder="Contoh: 198501012010011002"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono-num border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30 focus:border-[#0284C7] transition-colors"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
                Alamat Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@smpn1sukamara.sch.id"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30 focus:border-[#0284C7] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={setupMode ? 'Minimal 8 karakter' : 'Masukkan password'}
                  className="w-full pl-10 pr-10 py-2.5 text-sm border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30 focus:border-[#0284C7] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {setupMode && (
              <div>
                <label className="block text-xs font-semibold text-[#0F2442] mb-1.5">
                  Konfirmasi Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-[#D4E3F3] rounded-xl bg-[#FAFCFF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30 focus:border-[#0284C7] transition-colors"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold text-white bg-[#0B3B8C] hover:bg-[#082D6B] disabled:opacity-60 transition-colors esidara-btn-shadow cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Memproses...
                </>
              ) : (
                <>
                  {setupMode ? 'Aktifkan Super Admin & Masuk' : 'Masuk ke Aplikasi'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E6EEF8] text-center text-xs text-slate-500">
            {setupMode ? (
              <span>Formulir aktivasi otomatis terkunci setelah akun Super Admin Utama dibuat.</span>
            ) : (
              <span>Lupa password? Hubungi Super Admin TU untuk melakukan reset akun.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
