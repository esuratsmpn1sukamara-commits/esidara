import type DatabaseType from 'better-sqlite3';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import type { MenuKey, RoleCode } from '../src/types/esidara.ts';

export const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'esidara-data')
  : path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const DOCS_UPLOAD_DIR = path.join(UPLOADS_DIR, 'documents');
export const LOGOS_UPLOAD_DIR = path.join(UPLOADS_DIR, 'logos');
export const SLIDES_UPLOAD_DIR = path.join(UPLOADS_DIR, 'slides');
export const DB_PATH = path.join(DATA_DIR, 'esidara.db');

let _dbInstance: DatabaseType.Database | null = null;

function ensureLocalDirs(): void {
  for (const dir of [DATA_DIR, UPLOADS_DIR, DOCS_UPLOAD_DIR, LOGOS_UPLOAD_DIR, SLIDES_UPLOAD_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function getDbInstance(): DatabaseType.Database {
  if (!_dbInstance) {
    ensureLocalDirs();
    const require = createRequire(import.meta.url);
    const Database = require('better-sqlite3') as typeof DatabaseType;
    _dbInstance = new Database(DB_PATH);
    _dbInstance.pragma('journal_mode = WAL');
    _dbInstance.pragma('foreign_keys = ON');
  }
  return _dbInstance;
}

export const db: DatabaseType.Database = new Proxy({} as DatabaseType.Database, {
  get(_target, prop) {
    const instance = getDbInstance();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

const DEFAULT_MENUS: Array<{ key: MenuKey; label: string; order: number }> = [
  { key: 'dashboard', label: 'Dashboard', order: 1 },
  { key: 'incoming_letters', label: 'Surat Masuk', order: 2 },
  { key: 'outgoing_letters', label: 'Surat Keluar', order: 3 },
  { key: 'letter_agendas', label: 'Agenda Persuratan', order: 4 },
  { key: 'archive_incoming', label: 'Arsip Surat Masuk', order: 5 },
  { key: 'archive_outgoing', label: 'Arsip Surat Keluar', order: 6 },
  { key: 'search_tracking', label: 'Pencarian & Pelacakan', order: 7 },
  { key: 'reports', label: 'Laporan Arsip Persuratan', order: 8 },
  { key: 'users', label: 'Manajemen Pengguna & Hak Akses', order: 9 },
  { key: 'school_settings', label: 'Identitas Sekolah', order: 10 },
  { key: 'logo_settings', label: 'Pengaturan Logo', order: 11 },
  { key: 'login_slides', label: 'Slide Halaman Login', order: 12 },
  { key: 'system_settings', label: 'Pengaturan Sistem', order: 13 },
  { key: 'activity_logs', label: 'Riwayat Aktivitas', order: 14 },
];

const DEFAULT_ROLES: Array<{ code: RoleCode; name: string; description: string }> = [
  {
    code: 'super_admin',
    name: 'Super Admin',
    description: 'Akses penuh seluruh modul, manajemen pengguna, hak akses, identitas sekolah, logo, dan backup sistem.',
  },
  {
    code: 'admin_tu',
    name: 'Admin TU',
    description: 'Mengelola operasional surat masuk, surat keluar, agenda persuratan, arsip dokumen, dan laporan.',
  },
  {
    code: 'operator_tu',
    name: 'Operator TU',
    description: 'Input dan pembaruan data surat masuk, surat keluar, arsip, serta pencetakan sesuai hak akses.',
  },
  {
    code: 'kepala_sekolah',
    name: 'Kepala Sekolah',
    description: 'Melihat dashboard, seluruh dokumen surat, arsip, pelacakan, dan mencetak atau mengunduh laporan.',
  },
  {
    code: 'viewer',
    name: 'Viewer',
    description: 'Akses baca terbatas untuk melihat ringkasan dan dokumen yang diizinkan.',
  },
];

const DEFAULT_CATEGORIES: Array<{
  code: string;
  name: string;
  classification_code: string;
  description: string;
}> = [
  { code: 'UND', name: 'Undangan & Rapat Dinas', classification_code: '', description: 'Undangan rapat dinas, sosialisasi, lokakarya, dan kegiatan instansi.' },
  { code: 'SARPRAS', name: 'Sarana dan Prasarana', classification_code: '', description: 'Inventaris barang, pemeliharaan gedung, dan pengadaan aset sekolah.' },
  { code: 'TU', name: 'Administrasi & Tata Usaha', classification_code: '', description: 'Administrasi umum, surat keterangan, dan korespondensi rutin sekolah.' },
  { code: 'KUR', name: 'Kurikulum & Kesiswaan', classification_code: '', description: 'Kegiatan belajar mengajar, ujian, PPDB, ekstrakurikuler, dan prestasi siswa.' },
  { code: 'GTK', name: 'Kepegawaian & GTK', classification_code: '', description: 'SK penugasan, cuti, mutasi, sertifikasi guru, dan administrasi kepegawaian.' },
  { code: 'KEU', name: 'Keuangan & BOS', classification_code: '', description: 'Pelaporan dana BOS, RKAS, SPJ, dan administrasi keuangan sekolah.' },
];

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_system INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      menu_key TEXT NOT NULL UNIQUE,
      menu_label TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      can_view INTEGER NOT NULL DEFAULT 0,
      can_create INTEGER NOT NULL DEFAULT 0,
      can_edit INTEGER NOT NULL DEFAULT 0,
      can_delete INTEGER NOT NULL DEFAULT 0,
      can_print INTEGER NOT NULL DEFAULT 0,
      can_download INTEGER NOT NULL DEFAULT 0,
      UNIQUE(role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      nip TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_primary_super_admin INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      school_name TEXT NOT NULL,
      npsn TEXT NOT NULL,
      address TEXT NOT NULL,
      village TEXT NOT NULL,
      district TEXT NOT NULL,
      regency TEXT NOT NULL,
      province TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      website TEXT NOT NULL DEFAULT '',
      principal_name TEXT NOT NULL,
      principal_nip TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      app_name TEXT NOT NULL,
      app_subtitle TEXT NOT NULL,
      logo_kabupaten_url TEXT NOT NULL,
      logo_kabupaten_size INTEGER NOT NULL DEFAULT 72,
      logo_kabupaten_position TEXT NOT NULL DEFAULT 'left',
      logo_school_url TEXT NOT NULL,
      logo_school_size INTEGER NOT NULL DEFAULT 72,
      logo_school_position TEXT NOT NULL DEFAULT 'right',
      logo_app_url TEXT NOT NULL,
      logo_app_size INTEGER NOT NULL DEFAULT 44,
      logo_app_position TEXT NOT NULL DEFAULT 'left',
      agenda_in_format TEXT NOT NULL DEFAULT 'AG-M/{NO4}/{TAHUN}',
      agenda_out_format TEXT NOT NULL DEFAULT 'AG-K/{NO4}/{TAHUN}',
      outgoing_number_format TEXT NOT NULL DEFAULT '{KODE}/{NO3}/SMPN1-SKM/{BULAN_ROMAWI}/{TAHUN}',
      max_upload_mb INTEGER NOT NULL DEFAULT 10,
      allowed_mime_types TEXT NOT NULL DEFAULT 'application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      login_left_mode TEXT NOT NULL DEFAULT 'shadow_slide',
      login_slide_interval INTEGER NOT NULL DEFAULT 5,
      login_shadow_style TEXT NOT NULL DEFAULT 'medium',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_slides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      file_path TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS letter_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      classification_code TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS incoming_letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      letter_number TEXT NOT NULL,
      agenda_number TEXT NOT NULL UNIQUE,
      letter_date TEXT NOT NULL,
      received_date TEXT NOT NULL,
      sender TEXT NOT NULL,
      subject TEXT NOT NULL,
      category_id INTEGER REFERENCES letter_categories(id) ON DELETE SET NULL,
      disposition TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'biasa',
      status TEXT NOT NULL DEFAULT 'diterima',
      notes TEXT NOT NULL DEFAULT '',
      file_path TEXT,
      file_name TEXT,
      file_mime TEXT,
      file_size INTEGER,
      created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS outgoing_letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      letter_number TEXT NOT NULL UNIQUE,
      agenda_number TEXT NOT NULL UNIQUE,
      letter_date TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      category_id INTEGER REFERENCES letter_categories(id) ON DELETE SET NULL,
      signer_name TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'biasa',
      status TEXT NOT NULL DEFAULT 'terkirim',
      notes TEXT NOT NULL DEFAULT '',
      file_path TEXT,
      file_name TEXT,
      file_mime TEXT,
      file_size INTEGER,
      created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS letter_agendas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      letter_type TEXT NOT NULL CHECK (letter_type IN ('incoming', 'outgoing')),
      letter_id INTEGER NOT NULL,
      agenda_number TEXT NOT NULL,
      letter_number TEXT NOT NULL,
      recorded_date TEXT NOT NULL,
      letter_date TEXT NOT NULL,
      party TEXT NOT NULL,
      subject TEXT NOT NULL,
      category_id INTEGER REFERENCES letter_categories(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(letter_type, letter_id)
    );

    CREATE TABLE IF NOT EXISTS document_archives (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      archive_code TEXT NOT NULL UNIQUE,
      letter_type TEXT NOT NULL CHECK (letter_type IN ('incoming', 'outgoing')),
      letter_id INTEGER NOT NULL,
      category_id INTEGER REFERENCES letter_categories(id) ON DELETE SET NULL,
      classification_code TEXT NOT NULL DEFAULT '',
      cabinet_location TEXT NOT NULL DEFAULT 'Lemari A',
      shelf_location TEXT NOT NULL DEFAULT 'Rak 1',
      folder_box TEXT NOT NULL DEFAULT 'Ordner 01',
      retention_years INTEGER NOT NULL DEFAULT 5,
      file_path TEXT,
      file_name TEXT,
      file_mime TEXT,
      file_size INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      archived_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      archived_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(letter_type, letter_id)
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      entity_id TEXT,
      description TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_incoming_dates ON incoming_letters(received_date, letter_date);
    CREATE INDEX IF NOT EXISTS idx_outgoing_dates ON outgoing_letters(letter_date);
    CREATE INDEX IF NOT EXISTS idx_agendas_type_date ON letter_agendas(letter_type, recorded_date);
    CREATE INDEX IF NOT EXISTS idx_archives_type ON document_archives(letter_type);
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);
  `);

  seedSystemDefaults();
}

function getDefaultMatrix(roleCode: RoleCode, menuKey: MenuKey) {
  if (roleCode === 'super_admin') {
    return { v: 1, c: 1, e: 1, d: 1, p: 1, dl: 1 };
  }
  if (roleCode === 'admin_tu') {
    const adminBlocked: MenuKey[] = ['users', 'school_settings', 'logo_settings', 'login_slides'];
    if (adminBlocked.includes(menuKey)) {
      return { v: 0, c: 0, e: 0, d: 0, p: 0, dl: 0 };
    }
    if (menuKey === 'system_settings' || menuKey === 'activity_logs') {
      return { v: 1, c: 0, e: 1, d: 0, p: 1, dl: 1 };
    }
    return { v: 1, c: 1, e: 1, d: 1, p: 1, dl: 1 };
  }
  if (roleCode === 'operator_tu') {
    const allowed: MenuKey[] = [
      'dashboard',
      'incoming_letters',
      'outgoing_letters',
      'letter_agendas',
      'archive_incoming',
      'archive_outgoing',
      'search_tracking',
      'reports',
    ];
    if (!allowed.includes(menuKey)) {
      return { v: 0, c: 0, e: 0, d: 0, p: 0, dl: 0 };
    }
    if (menuKey === 'incoming_letters' || menuKey === 'outgoing_letters') {
      return { v: 1, c: 1, e: 1, d: 0, p: 1, dl: 1 };
    }
    if (menuKey === 'archive_incoming' || menuKey === 'archive_outgoing') {
      return { v: 1, c: 1, e: 1, d: 0, p: 1, dl: 1 };
    }
    return { v: 1, c: 0, e: 0, d: 0, p: 1, dl: 1 };
  }
  if (roleCode === 'kepala_sekolah') {
    const allowed: MenuKey[] = [
      'dashboard',
      'incoming_letters',
      'outgoing_letters',
      'letter_agendas',
      'archive_incoming',
      'archive_outgoing',
      'search_tracking',
      'reports',
      'activity_logs',
    ];
    if (!allowed.includes(menuKey)) {
      return { v: 0, c: 0, e: 0, d: 0, p: 0, dl: 0 };
    }
    return { v: 1, c: 0, e: 0, d: 0, p: 1, dl: 1 };
  }
  // viewer
  const viewerAllowed: MenuKey[] = [
    'dashboard',
    'incoming_letters',
    'outgoing_letters',
    'letter_agendas',
    'archive_incoming',
    'archive_outgoing',
    'search_tracking',
  ];
  if (!viewerAllowed.includes(menuKey)) {
    return { v: 0, c: 0, e: 0, d: 0, p: 0, dl: 0 };
  }
  return { v: 1, c: 0, e: 0, d: 0, p: 0, dl: 0 };
}

function seedSystemDefaults() {
  const insertRole = db.prepare(
    `INSERT OR IGNORE INTO roles (code, name, description, is_system) VALUES (?, ?, ?, 1)`
  );
  const insertPermission = db.prepare(
    `INSERT OR IGNORE INTO permissions (menu_key, menu_label, sort_order) VALUES (?, ?, ?)`
  );
  const insertRolePerm = db.prepare(
    `INSERT OR IGNORE INTO role_permissions (role_id, permission_id, can_view, can_create, can_edit, can_delete, can_print, can_download)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const tx = db.transaction(() => {
    for (const r of DEFAULT_ROLES) {
      insertRole.run(r.code, r.name, r.description);
    }
    for (const m of DEFAULT_MENUS) {
      insertPermission.run(m.key, m.label, m.order);
    }

    const roles = db.prepare(`SELECT id, code FROM roles`).all() as Array<{ id: number; code: RoleCode }>;
    const perms = db.prepare(`SELECT id, menu_key FROM permissions`).all() as Array<{ id: number; menu_key: MenuKey }>;

    for (const r of roles) {
      for (const p of perms) {
        const def = getDefaultMatrix(r.code, p.menu_key);
        insertRolePerm.run(r.id, p.id, def.v, def.c, def.e, def.d, def.p, def.dl);
      }
    }

    const existingSchool = db.prepare(`SELECT id FROM school_settings WHERE id = 1`).get();
    if (!existingSchool) {
      db.prepare(`
        INSERT INTO school_settings (
          id, school_name, npsn, address, village, district, regency, province,
          postal_code, phone, email, website, principal_name, principal_nip
        ) VALUES (
          1,
          'SMP NEGERI 1 SUKAMARA',
          '30202635',
          'Jl. Tjilik Riwut No. 01',
          'Mendawai',
          'Sukamara',
          'Sukamara',
          'Kalimantan Tengah',
          '74712',
          '(0532) 26101',
          'smpn1sukamara@gmail.com',
          'https://smpn1sukamara.sch.id',
          'Kepala Sekolah SMPN 1 Sukamara',
          '197001011998021001'
        )
      `).run();
    }

    const existingApp = db.prepare(`SELECT id FROM app_settings WHERE id = 1`).get();
    if (!existingApp) {
      db.prepare(`
        INSERT INTO app_settings (
          id, app_name, app_subtitle,
          logo_kabupaten_url, logo_kabupaten_size, logo_kabupaten_position,
          logo_school_url, logo_school_size, logo_school_position,
          logo_app_url, logo_app_size, logo_app_position,
          agenda_in_format, agenda_out_format, outgoing_number_format,
          max_upload_mb, allowed_mime_types
        ) VALUES (
          1,
          'E-SIDARA',
          'Elektronik Sistem Informasi Dokumen dan Arsip — SMPN 1 Sukamara',
          '/emblems/logo-kabupaten-sukamara.svg', 72, 'left',
          '/src/assets/images/logo_smpn1_sukamara_1796949229832.jpg', 72, 'right',
          '/src/assets/images/logo_esidara_app_1796949230756.jpg', 44, 'left',
          'AG-M/{NO4}/{TAHUN}',
          'AG-K/{NO4}/{TAHUN}',
          '{KODE}/{NO3}/SMPN1-SKM/{BULAN_ROMAWI}/{TAHUN}',
          10,
          'application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )
      `).run();
    }

    // Ensure new login slide configuration columns exist on pre-existing databases
    const appCols = (db.prepare(`PRAGMA table_info(app_settings)`).all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    if (!appCols.includes('login_left_mode')) {
      db.exec(`ALTER TABLE app_settings ADD COLUMN login_left_mode TEXT NOT NULL DEFAULT 'shadow_slide'`);
    }
    if (!appCols.includes('login_slide_interval')) {
      db.exec(`ALTER TABLE app_settings ADD COLUMN login_slide_interval INTEGER NOT NULL DEFAULT 5`);
    }
    if (!appCols.includes('login_shadow_style')) {
      db.exec(`ALTER TABLE app_settings ADD COLUMN login_shadow_style TEXT NOT NULL DEFAULT 'medium'`);
    }

    // Seed default login slides if none exist yet
    const slideCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM login_slides`).get() as { cnt: number }).cnt;
    if (slideCount === 0) {
      const insertSlide = db.prepare(`
        INSERT INTO login_slides (title, caption, image_url, file_path, sort_order, is_active)
        VALUES (?, ?, ?, NULL, ?, 1)
      `);
      insertSlide.run(
        'Lingkungan SMPN 1 Sukamara',
        'Tata kelola administrasi sekolah yang tertib, transparan, dan terintegrasi secara digital.',
        '/src/assets/images/slide_gedung_sekolah_1796955175775.jpg',
        1
      );
      insertSlide.run(
        'Pengarsipan Dokumen Terpadu',
        'Pencatatan surat masuk, surat keluar, buku agenda otomatis, serta pelacakan lokasi arsip fisik.',
        '/src/assets/images/slide_ruang_arsip_1796955174765.jpg',
        2
      );
      insertSlide.run(
        'Akses Cepat & Laporan Berkop Resmi',
        'Pratinjau dokumen instan, cetak A4 berkop resmi setiap halaman, dan ekspor PDF serta Excel.',
        '/src/assets/images/slide_perpustakaan_sekolah_1796955177835.jpg',
        3
      );
    }

    // Ensure deprecated default category is removed from existing databases
    db.prepare(
      `DELETE FROM letter_categories WHERE lower(name) = 'pendidikan menengah pertama' OR code = '421.3'`
    ).run();
    db.prepare(
      `UPDATE letter_categories SET name = 'Sarana dan Prasarana' WHERE lower(name) = 'sarana & prasarana'`
    ).run();

    const catCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM letter_categories`).get() as { cnt: number }).cnt;
    if (catCount === 0) {
      const insertCat = db.prepare(
        `INSERT OR IGNORE INTO letter_categories (code, name, classification_code, description) VALUES (?, ?, ?, ?)`
      );
      for (const c of DEFAULT_CATEGORIES) {
        insertCat.run(c.code, c.name, c.classification_code, c.description);
      }
    }
  });

  tx();
}

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function formatSequencePattern(
  pattern: string,
  seq: number,
  dateStr: string,
  categoryCode = 'SMPN1'
): string {
  const parsed = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  const validDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const year = String(validDate.getFullYear());
  const monthIdx = validDate.getMonth();
  const monthNum = String(monthIdx + 1).padStart(2, '0');
  const roman = ROMAN_MONTHS[monthIdx] ?? 'I';

  return pattern
    .replaceAll('{NO4}', String(seq).padStart(4, '0'))
    .replaceAll('{NO3}', String(seq).padStart(3, '0'))
    .replaceAll('{NO}', String(seq))
    .replaceAll('{KODE}', categoryCode || 'SMPN1')
    .replaceAll('{BULAN_ROMAWI}', roman)
    .replaceAll('{BULAN}', monthNum)
    .replaceAll('{TAHUN}', year);
}

export function generateNextIncomingAgenda(dateStr: string): string {
  const settings = db.prepare(`SELECT agenda_in_format FROM app_settings WHERE id = 1`).get() as { agenda_in_format: string };
  const year = (dateStr || new Date().toISOString().slice(0, 10)).slice(0, 4);
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM incoming_letters WHERE substr(received_date, 1, 4) = ?`)
    .get(year) as { cnt: number };
  let seq = countRow.cnt + 1;
  let candidate = formatSequencePattern(settings.agenda_in_format, seq, dateStr);
  while (db.prepare(`SELECT 1 FROM incoming_letters WHERE agenda_number = ?`).get(candidate)) {
    seq += 1;
    candidate = formatSequencePattern(settings.agenda_in_format, seq, dateStr);
  }
  return candidate;
}

export function generateNextOutgoingNumbers(dateStr: string, categoryCode = 'SMPN1'): {
  agendaNumber: string;
  letterNumber: string;
} {
  const settings = db
    .prepare(`SELECT agenda_out_format, outgoing_number_format FROM app_settings WHERE id = 1`)
    .get() as { agenda_out_format: string; outgoing_number_format: string };
  const year = (dateStr || new Date().toISOString().slice(0, 10)).slice(0, 4);
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM outgoing_letters WHERE substr(letter_date, 1, 4) = ?`)
    .get(year) as { cnt: number };
  let seq = countRow.cnt + 1;
  let agendaNumber = formatSequencePattern(settings.agenda_out_format, seq, dateStr, categoryCode);
  let letterNumber = formatSequencePattern(settings.outgoing_number_format, seq, dateStr, categoryCode);

  while (
    db.prepare(`SELECT 1 FROM outgoing_letters WHERE agenda_number = ? OR letter_number = ?`).get(agendaNumber, letterNumber)
  ) {
    seq += 1;
    agendaNumber = formatSequencePattern(settings.agenda_out_format, seq, dateStr, categoryCode);
    letterNumber = formatSequencePattern(settings.outgoing_number_format, seq, dateStr, categoryCode);
  }

  return { agendaNumber, letterNumber };
}

export function generateArchiveCode(letterType: 'incoming' | 'outgoing', letterId: number, dateStr: string): string {
  const year = (dateStr || new Date().toISOString().slice(0, 10)).slice(0, 4);
  const prefix = letterType === 'incoming' ? 'ARS-M' : 'ARS-K';
  let seq = letterId;
  let code = `${prefix}/${year}/${String(seq).padStart(4, '0')}`;
  while (db.prepare(`SELECT 1 FROM document_archives WHERE archive_code = ?`).get(code)) {
    seq += 1;
    code = `${prefix}/${year}/${String(seq).padStart(4, '0')}`;
  }
  return code;
}
