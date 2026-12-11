import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Bell,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  FileBarChart2,
  FolderArchive,
  GalleryHorizontalEnd,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Search,
  Send,
  Settings,
  User,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api.ts';
import { formatDateTimeID, formatHariTanggalID } from './lib/exportEngine.ts';
import type {
  ActivityLog,
  AppSettings,
  AuthSession,
  LetterCategory,
  LoginSlide,
  MenuKey,
  SchoolSettings,
  UserProfile,
} from './types/esidara.ts';
import { LoginScreen } from './components/LoginScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { LettersModule } from './components/LettersModule.tsx';
import { AgendasView } from './components/AgendasView.tsx';
import { ArchivesView } from './components/ArchivesView.tsx';
import { SearchTrackingView } from './components/SearchTrackingView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { UsersRolesView } from './components/UsersRolesView.tsx';
import { LogoSettingsView, SchoolIdentityView } from './components/SchoolLogoSettingsView.tsx';
import { LoginSlidesSettingsView } from './components/LoginSlidesSettingsView.tsx';
import { SystemSettingsView } from './components/SystemSettingsView.tsx';
import { DocumentPreviewModal, type PreviewTarget } from './components/DocumentPreviewModal.tsx';
import { PrintReportSheet, type PrintDocumentData } from './components/PrintReportSheet.tsx';
import { PrintPreviewModal } from './components/PrintPreviewModal.tsx';

interface BootstrapResponse {
  needsInitialSetup: boolean;
  hasEnvAdminOverride: boolean;
  appSettings: AppSettings;
  school: Partial<SchoolSettings>;
  loginSlides?: LoginSlide[];
}

const DEFAULT_APP_SETTINGS: AppSettings = {
  id: 1,
  app_name: 'E-SIDARA',
  app_subtitle: 'Elektronik Sistem Informasi Dokumen dan Arsip — SMPN 1 Sukamara',
  logo_kabupaten_url: '/emblems/logo-kabupaten-sukamara.svg',
  logo_kabupaten_size: 72,
  logo_kabupaten_position: 'left',
  logo_school_url: '/src/assets/images/logo_smpn1_sukamara_1796949229832.jpg',
  logo_school_size: 72,
  logo_school_position: 'right',
  logo_app_url: '/src/assets/images/logo_esidara_app_1796949230756.jpg',
  logo_app_size: 44,
  logo_app_position: 'left',
  agenda_in_format: 'AG-M/{NO4}/{TAHUN}',
  agenda_out_format: 'AG-K/{NO4}/{TAHUN}',
  outgoing_number_format: '{KODE}/{NO3}/SMPN1-SKM/{BULAN_ROMAWI}/{TAHUN}',
  max_upload_mb: 10,
  allowed_mime_types: 'application/pdf,image/jpeg,image/png',
  login_left_mode: 'shadow_slide',
  login_slide_interval: 5,
  login_shadow_style: 'medium',
  updated_at: '',
};

const DEFAULT_SCHOOL: SchoolSettings = {
  id: 1,
  school_name: 'SMP NEGERI 1 SUKAMARA',
  npsn: '30202635',
  address: 'Jl. Tjilik Riwut No. 01',
  village: 'Mendawai',
  district: 'Sukamara',
  regency: 'Sukamara',
  province: 'Kalimantan Tengah',
  postal_code: '74712',
  phone: '(0532) 26101',
  email: 'smpn1sukamara@gmail.com',
  website: 'https://smpn1sukamara.sch.id',
  principal_name: 'Kepala Sekolah SMPN 1 Sukamara',
  principal_nip: '197001011998021001',
  updated_at: '',
};

const MENU_TITLES: Record<MenuKey, string> = {
  dashboard: 'Dashboard',
  incoming_letters: 'Surat Masuk',
  outgoing_letters: 'Surat Keluar',
  letter_agendas: 'Agenda Persuratan',
  archive_incoming: 'Arsip Dokumen Surat Masuk',
  archive_outgoing: 'Arsip Dokumen Surat Keluar',
  search_tracking: 'Pencarian & Pelacakan Surat',
  reports: 'Laporan Arsip Persuratan',
  users: 'Manajemen Pengguna & Hak Akses',
  school_settings: 'Identitas Sekolah',
  logo_settings: 'Pengaturan Logo',
  login_slides: 'Slide Halaman Login',
  system_settings: 'Pengaturan Sistem',
  activity_logs: 'Riwayat Aktivitas',
};

export default function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [school, setSchool] = useState<SchoolSettings>(DEFAULT_SCHOOL);
  const [categories, setCategories] = useState<LetterCategory[]>([]);
  const [loginSlides, setLoginSlides] = useState<LoginSlide[]>([]);

  const [activeMenu, setActiveMenu] = useState<MenuKey>('dashboard');
  const [systemInitialTab, setSystemInitialTab] = useState<
    'profile' | 'config' | 'categories' | 'backup' | 'logs'
  >('profile');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState<ActivityLog[]>([]);

  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [printData, setPrintData] = useState<PrintDocumentData | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  // Sync dynamic favicon and page title whenever appSettings change
  useEffect(() => {
    const link = document.getElementById('dynamic-favicon') as HTMLLinkElement | null;
    if (link && appSettings.logo_app_url) {
      link.href = appSettings.logo_app_url;
    }
    document.title = `${appSettings.app_name} — ${school.school_name}`;
  }, [appSettings.logo_app_url, appSettings.app_name, school.school_name]);

  const refreshPublicBootstrap = useCallback(async () => {
    try {
      const res = await apiRequest<BootstrapResponse>('/api/public/bootstrap');
      setNeedsInitialSetup(res.needsInitialSetup);
      if (res.appSettings) setAppSettings(res.appSettings);
      if (res.school) setSchool((prev) => ({ ...prev, ...res.school }));
      if (Array.isArray(res.loginSlides)) setLoginSlides(res.loginSlides);
    } catch (err) {
      console.error('Bootstrap failed:', err);
    }
  }, []);

  // Initial public bootstrap
  useEffect(() => {
    refreshPublicBootstrap().finally(() => setBootstrapping(false));
  }, [refreshPublicBootstrap]);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [schoolRes, appRes, catRes] = await Promise.all([
        apiRequest<{ school: SchoolSettings }>('/api/settings/school'),
        apiRequest<{ appSettings: AppSettings }>('/api/settings/app'),
        apiRequest<{ categories: LetterCategory[] }>('/api/categories'),
      ]);
      setSchool(schoolRes.school);
      setAppSettings(appRes.appSettings);
      setCategories(catRes.categories);
    } catch (err) {
      console.error('Failed loading workspace settings:', err);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: ActivityLog[] }>('/api/activity-logs?page=1&page_size=6');
      setRecentNotifs(res.items);
    } catch {
      setRecentNotifs([]);
    }
  }, []);

  const handleAuthenticated = async (authSession: AuthSession) => {
    setSession(authSession);
    setNeedsInitialSetup(false);
    setActiveMenu('dashboard');
    await loadWorkspaceData();
  };

  const handleRefreshPermissions = async () => {
    try {
      const me = await apiRequest<{ user: UserProfile; permissions: AuthSession['permissions'] }>(
        '/api/auth/me'
      );
      setSession((prev) => (prev ? { ...prev, user: me.user, permissions: me.permissions } : null));
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setSession(null);
    setActiveMenu('dashboard');
    setProfileOpen(false);
    setNotifOpen(false);
    await refreshPublicBootstrap();
  };

  const hasPerm = (menu: MenuKey, action: 'view' | 'create' | 'edit' | 'delete' | 'print' | 'download' = 'view') => {
    if (!session) return false;
    if (session.user.role_code === 'super_admin' && session.user.is_primary_super_admin === 1) {
      return true;
    }
    return Boolean(session.permissions?.[menu]?.[action]);
  };

  const getMenuPerm = (menu: MenuKey) => ({
    view: hasPerm(menu, 'view'),
    create: hasPerm(menu, 'create'),
    edit: hasPerm(menu, 'edit'),
    delete: hasPerm(menu, 'delete'),
    print: hasPerm(menu, 'print'),
    download: hasPerm(menu, 'download'),
  });

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-[#F4F8FC] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-[#0B2A5B]">
          <Loader2 className="w-8 h-8 animate-spin text-[#0284C7]" />
          <p className="text-sm font-medium">Memuat E-SIDARA SMPN 1 Sukamara...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <LoginScreen
        needsInitialSetup={needsInitialSetup}
        appSettings={appSettings}
        schoolSummary={school}
        loginSlides={loginSlides}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const navGroups: Array<{
    label: string;
    items: Array<{ key: MenuKey; label: string; icon: typeof LayoutDashboard }>;
  }> = [
    {
      label: 'Utama',
      items: [{ key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
    },
    {
      label: 'Persuratan & Arsip',
      items: [
        { key: 'incoming_letters', label: 'Surat Masuk', icon: Inbox },
        { key: 'outgoing_letters', label: 'Surat Keluar', icon: Send },
        { key: 'letter_agendas', label: 'Agenda Persuratan', icon: BookOpen },
        { key: 'archive_incoming', label: 'Arsip Surat Masuk', icon: Archive },
        { key: 'archive_outgoing', label: 'Arsip Surat Keluar', icon: FolderArchive },
        { key: 'search_tracking', label: 'Pencarian & Pelacakan', icon: Search },
        { key: 'reports', label: 'Laporan Persuratan', icon: FileBarChart2 },
      ],
    },
    {
      label: 'Administrasi & Pengaturan',
      items: [
        { key: 'users', label: 'Pengguna & Hak Akses', icon: Users },
        { key: 'school_settings', label: 'Identitas Sekolah', icon: Building2 },
        { key: 'logo_settings', label: 'Pengaturan Logo', icon: ImageIcon },
        { key: 'login_slides', label: 'Slide Halaman Login', icon: GalleryHorizontalEnd },
        { key: 'system_settings', label: 'Pengaturan Sistem', icon: Settings },
        { key: 'activity_logs', label: 'Riwayat Aktivitas', icon: Activity },
      ],
    },
  ];

  const canAccessMenu = (key: MenuKey): boolean => {
    if (key === 'login_slides') return session.user.role_code === 'super_admin';
    if (key === 'system_settings') return true;
    return hasPerm(key, 'view');
  };

  const getDocumentActions = (letterType: 'incoming' | 'outgoing') => {
    const primaryKey: MenuKey = letterType === 'incoming' ? 'incoming_letters' : 'outgoing_letters';
    const archiveKey: MenuKey = letterType === 'incoming' ? 'archive_incoming' : 'archive_outgoing';
    return {
      canDownload:
        hasPerm(primaryKey, 'download') ||
        hasPerm(archiveKey, 'download') ||
        hasPerm('search_tracking', 'download'),
      canPrint:
        hasPerm(primaryKey, 'print') ||
        hasPerm(archiveKey, 'print') ||
        hasPerm('search_tracking', 'print'),
    };
  };

  const handleSelectNav = (key: MenuKey) => {
    if (!canAccessMenu(key)) {
      notify('Anda tidak memiliki hak akses untuk membuka menu tersebut.', 'error');
      return;
    }
    if (key === 'activity_logs') {
      setSystemInitialTab('logs');
    } else if (key === 'system_settings') {
      setSystemInitialTab('profile');
    }
    setActiveMenu(key);
    setMobileNavOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0B2A5B] text-white">
      {/* Brand header */}
      <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
        <div
          className="rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-sm"
          style={{
            width: `${Math.min(48, Math.max(36, appSettings.logo_app_size || 44))}px`,
            height: `${Math.min(48, Math.max(36, appSettings.logo_app_size || 44))}px`,
          }}
        >
          <img
            src={appSettings.logo_app_url}
            alt={`Logo ${appSettings.app_name}`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <div className="text-base font-extrabold tracking-tight text-white truncate">
            {appSettings.app_name}
          </div>
          <div className="text-[11px] text-sky-200/90 truncate">{school.school_name}</div>
        </div>
      </div>

      {/* Navigation list */}
      <nav className="flex-1 overflow-y-auto px-3.5 py-4 space-y-5" aria-label="Menu Utama">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((item) => {
            if (item.key === 'login_slides') {
              return session.user.role_code === 'super_admin';
            }
            if (item.key === 'system_settings') {
              return true; // everyone can access Profil & Ganti Password inside System Settings
            }
            return hasPerm(item.key, 'view');
          });
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="px-3 mb-2 text-[11px] font-semibold text-sky-300/75 tracking-wide">
                {group.label}
              </p>
              <div className="space-y-1">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeMenu === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleSelectNav(item.key)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer text-left ${
                        active
                          ? 'bg-[#0284C7] text-white shadow-sm'
                          : 'text-sky-100/85 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom user summary */}
      <div className="p-4 border-t border-white/10 bg-[#08224A]">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{session.user.full_name}</p>
            <p className="text-[11px] text-sky-200/80 truncate">{session.user.role_name}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Keluar dari Aplikasi"
            className="p-2 text-sky-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="min-h-screen bg-[#F4F8FC] flex no-print">
        {/* Desktop permanent left sidebar */}
        <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
          {SidebarContent}
        </aside>

        {/* Mobile slide-over sidebar */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-[#0B2A5B]/50 backdrop-blur-[1px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative w-[272px] max-w-[85vw] h-full z-10 shadow-2xl">
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="absolute right-3 top-4 p-1.5 text-sky-200 hover:text-white rounded-lg"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
              {SidebarContent}
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Topbar */}
          <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#DCE8F5] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-2 text-[#0B2A5B] hover:bg-[#EFF6FF] rounded-xl cursor-pointer"
                aria-label="Buka navigasi"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-[#0B2A5B] truncate">
                  {MENU_TITLES[activeMenu]}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              {/* Current date */}
              <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
                <Calendar className="w-3.5 h-3.5 text-[#0284C7]" />
                <span>{formatHariTanggalID()}</span>
              </div>

              {/* Notifications dropdown (only for roles permitted to view activity logs) */}
              {hasPerm('activity_logs', 'view') && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !notifOpen;
                      setNotifOpen(next);
                      setProfileOpen(false);
                      if (next) loadNotifications();
                    }}
                    aria-label="Notifikasi Aktivitas"
                    className="p-2 text-slate-600 hover:text-[#0B3B8C] hover:bg-[#EFF6FF] rounded-xl transition-colors cursor-pointer"
                  >
                    <Bell className="w-4 h-4" />
                  </button>

                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl border border-[#DCE8F5] shadow-xl overflow-hidden z-40">
                      <div className="px-4 py-3 border-b border-[#E6EEF8] bg-[#F8FBFF] flex items-center justify-between">
                        <span className="text-xs font-bold text-[#0B2A5B]">Notifikasi Aktivitas</span>
                        <button
                          type="button"
                          onClick={() => handleSelectNav('activity_logs')}
                          className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                        >
                          Lihat Riwayat
                        </button>
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-[#EEF4FA]">
                        {recentNotifs.length === 0 ? (
                          <p className="p-4 text-xs text-slate-400 text-center">
                            Belum ada notifikasi terbaru.
                          </p>
                        ) : (
                          recentNotifs.map((n) => (
                            <div key={n.id} className="px-4 py-3 text-xs">
                              <p className="text-[#0F2442] font-medium leading-snug">{n.description}</p>
                              <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                                {n.user_name} · {formatDateTimeID(n.created_at)}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* User Profile dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen((v) => !v);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-xl border border-[#DCE8F5] hover:bg-[#F8FBFF] transition-colors cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-lg bg-[#0B3B8C] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {session.user.full_name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="hidden sm:block text-left leading-tight">
                    <p className="text-xs font-semibold text-[#0B2A5B] max-w-[130px] truncate">
                      {session.user.full_name}
                    </p>
                    <p className="text-[11px] text-slate-500">{session.user.role_name}</p>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl border border-[#DCE8F5] shadow-xl py-1.5 z-40 text-xs">
                    <div className="px-4 py-2.5 border-b border-[#EEF4FA]">
                      <p className="font-semibold text-[#0B2A5B] truncate">{session.user.full_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{session.user.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSystemInitialTab('profile');
                        handleSelectNav('system_settings');
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-slate-700 hover:bg-[#F8FBFF] cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5 text-[#0284C7]" />
                      Profil & Ganti Password
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Keluar
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
            {activeMenu === 'dashboard' && (
              <DashboardView
                onNavigate={handleSelectNav}
                onPreviewDocument={setPreviewTarget}
                canCreateIncoming={hasPerm('incoming_letters', 'create')}
                canCreateOutgoing={hasPerm('outgoing_letters', 'create')}
                canAccessMenu={canAccessMenu}
                getDocumentActions={getDocumentActions}
              />
            )}

            {activeMenu === 'incoming_letters' && (
              <LettersModule
                key="incoming"
                mode="incoming"
                categories={categories}
                school={school}
                appSettings={appSettings}
                permissions={getMenuPerm('incoming_letters')}
                onPreviewDocument={setPreviewTarget}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'outgoing_letters' && (
              <LettersModule
                key="outgoing"
                mode="outgoing"
                categories={categories}
                school={school}
                appSettings={appSettings}
                permissions={getMenuPerm('outgoing_letters')}
                onPreviewDocument={setPreviewTarget}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'letter_agendas' && (
              <AgendasView
                categories={categories}
                school={school}
                appSettings={appSettings}
                permissions={{
                  print: hasPerm('letter_agendas', 'print'),
                  download: hasPerm('letter_agendas', 'download'),
                }}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'archive_incoming' && (
              <ArchivesView
                key="archive-in"
                letterType="incoming"
                categories={categories}
                permissions={{
                  view: hasPerm('archive_incoming', 'view'),
                  edit: hasPerm('archive_incoming', 'edit'),
                  print: hasPerm('archive_incoming', 'print'),
                  download: hasPerm('archive_incoming', 'download'),
                }}
                onPreviewDocument={setPreviewTarget}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'archive_outgoing' && (
              <ArchivesView
                key="archive-out"
                letterType="outgoing"
                categories={categories}
                permissions={{
                  view: hasPerm('archive_outgoing', 'view'),
                  edit: hasPerm('archive_outgoing', 'edit'),
                  print: hasPerm('archive_outgoing', 'print'),
                  download: hasPerm('archive_outgoing', 'download'),
                }}
                onPreviewDocument={setPreviewTarget}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'search_tracking' && (
              <SearchTrackingView
                categories={categories}
                permissions={{
                  print: hasPerm('search_tracking', 'print'),
                  download: hasPerm('search_tracking', 'download'),
                }}
                onPreviewDocument={setPreviewTarget}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'reports' && (
              <ReportsView
                categories={categories}
                school={school}
                appSettings={appSettings}
                permissions={{
                  print: hasPerm('reports', 'print'),
                  download: hasPerm('reports', 'download'),
                }}
                onPrintData={setPrintData}
                onNotify={notify}
              />
            )}

            {activeMenu === 'users' && (
              <UsersRolesView
                currentUser={session.user}
                onRefreshSessionPermissions={handleRefreshPermissions}
                onNotify={notify}
              />
            )}

            {activeMenu === 'school_settings' && (
              <SchoolIdentityView
                school={school}
                appSettings={appSettings}
                canEdit={hasPerm('school_settings', 'edit')}
                onSchoolUpdated={setSchool}
                onNotify={notify}
              />
            )}

            {activeMenu === 'logo_settings' && (
              <LogoSettingsView
                appSettings={appSettings}
                canEdit={hasPerm('logo_settings', 'edit')}
                onAppSettingsUpdated={setAppSettings}
                onNotify={notify}
              />
            )}

            {activeMenu === 'login_slides' && session.user.role_code === 'super_admin' && (
              <LoginSlidesSettingsView
                appSettings={appSettings}
                school={school}
                onAppSettingsUpdated={setAppSettings}
                onSlidesChanged={setLoginSlides}
                onNotify={notify}
              />
            )}

            {(activeMenu === 'system_settings' || activeMenu === 'activity_logs') && (
              <SystemSettingsView
                initialTab={activeMenu === 'activity_logs' ? 'logs' : systemInitialTab}
                currentUser={session.user}
                appSettings={appSettings}
                categories={categories}
                canEditSystem={hasPerm('system_settings', 'edit')}
                canViewLogs={hasPerm('activity_logs', 'view')}
                onUserUpdated={(updatedUser) =>
                  setSession((prev) => (prev ? { ...prev, user: updatedUser } : null))
                }
                onAppSettingsUpdated={setAppSettings}
                onCategoriesChanged={loadWorkspaceData}
                onAfterRestore={refreshPublicBootstrap}
                onNotify={notify}
              />
            )}
          </main>
        </div>
      </div>

      {/* Global Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl shadow-lg border text-xs font-medium no-print flex items-center gap-3 ${
            toast.tone === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-[#0B2A5B] border-[#0B3B8C] text-white'
          }`}
        >
          <span className="flex-1">{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Authenticated Document Preview Modal (PDF.js + Image + Direct Print) */}
      <DocumentPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />

      {/* Interactive A4 Print Preview & Direct Printer Modal */}
      <PrintPreviewModal
        data={printData}
        school={school}
        appSettings={appSettings}
        onClose={() => setPrintData(null)}
        onNotify={notify}
      />

      {/* A4 Official Print Sheet fallback for Ctrl+P */}
      <PrintReportSheet data={printData} school={school} appSettings={appSettings} />
    </>
  );
}
