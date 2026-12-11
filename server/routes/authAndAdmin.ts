import crypto from 'crypto';
import path from 'path';
import express from 'express';
import multer from 'multer';
import {
  getRolePermissionMap,
  getUserProfileById,
  hashPassword,
  logActivity,
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  signSessionToken,
  verifyPassword,
  type AuthedRequest,
} from '../auth.ts';
import {
  createCategory,
  createLoginSlide,
  createPrimarySuperAdmin,
  createUser,
  deleteCategory,
  deleteLoginSlide,
  deleteUser,
  exportBackupSnapshot,
  getAppSettings,
  getCategoryById,
  getLoginSlideById,
  getPasswordHashById,
  getRoleByCode,
  getRoleById,
  getSchoolSettings,
  getUserAccountByEmail,
  hasPrimarySuperAdmin,
  isCategoryNameTaken,
  isEmailTaken,
  listActivityLogs,
  listCategories,
  listLoginSlides,
  listRolesWithPermissions,
  listUsers,
  reorderLoginSlides,
  restoreBackupSnapshot,
  touchLastLogin,
  updateAppSettings,
  updateCategory,
  updateLoginSlide,
  updateOwnProfile,
  updatePasswordHash,
  updateRolePermissions,
  updateSchoolSettings,
  updateUser,
} from '../store.ts';
import { deleteBinaryFile, readBinaryFile, saveBinaryFile } from '../supabase.ts';
import type { AppSettings, UserProfile } from '../../src/types/esidara.ts';

export const authAndAdminRouter = express.Router();

const ALLOWED_LOGO_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

const ALLOWED_SLIDE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const EXT_CONTENT_TYPE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function guessImageContentType(filename: string, fallback?: string): string {
  const ext = path.extname(filename).toLowerCase();
  return EXT_CONTENT_TYPE[ext] || fallback || 'application/octet-stream';
}

const slideUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_SLIDE_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format foto slide harus PNG, JPG, atau WEBP (maksimal 5 MB).'));
    }
  },
});

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_LOGO_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format logo tidak didukung. Gunakan PNG, JPG, WEBP, atau SVG.'));
    }
  },
});

function getEnvAdminOverride(): { email: string; password: string } | null {
  const password = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  if (!password || password.length < 8 || password.startsWith('MY_') || password.includes('PLACEHOLDER')) {
    return null;
  }
  const rawEmail = process.env.ADMIN_INITIAL_EMAIL?.trim() || '';
  const email = (
    rawEmail && !rawEmail.startsWith('MY_') ? rawEmail : 'superadmin@smpn1sukamara.sch.id'
  ).toLowerCase();
  return { email, password };
}

async function ensureEnvSuperAdminProfile(email: string, password: string): Promise<UserProfile> {
  const existing = await getUserAccountByEmail(email);
  if (existing) {
    return (await getUserProfileById(existing.id))!;
  }

  const superRole = await getRoleByCode('super_admin');
  if (!superRole) {
    throw new Error('Role super_admin tidak ditemukan pada database.');
  }

  const createdId = await createPrimarySuperAdmin({
    email: email.toLowerCase(),
    full_name: 'Super Admin Utama',
    nip: '',
    position: 'Super Administrator',
    password_hash: hashPassword(password),
    role_id: superRole.id,
    touchLogin: false,
  });

  return (await getUserProfileById(createdId))!;
}

// Public bootstrap info for Login screen, favicon, and initial claim check
authAndAdminRouter.get('/public/bootstrap', async (_req, res) => {
  try {
    const [appSettings, fullSchool, loginSlides, hasAdmin] = await Promise.all([
      getAppSettings(),
      getSchoolSettings(),
      listLoginSlides(true),
      hasPrimarySuperAdmin(),
    ]);
    const school = {
      school_name: fullSchool.school_name,
      npsn: fullSchool.npsn,
      regency: fullSchool.regency,
      province: fullSchool.province,
    };
    const envOverride = getEnvAdminOverride();
    const needsInitialSetup = !hasAdmin;

    res.json({
      needsInitialSetup,
      hasEnvAdminOverride: Boolean(envOverride),
      appSettings,
      school,
      loginSlides,
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    const raw = err instanceof Error ? err.message : '';
    let message = 'Gagal memuat konfigurasi awal aplikasi.';
    if (/could not find the table|does not exist|schema cache|relation/i.test(raw)) {
      message =
        'Tabel database Supabase belum dibuat. Jalankan skrip supabase/schema.sql di Supabase SQL Editor terlebih dahulu.';
    } else if (/invalid api key|jwt|unauthorized|apikey|forbidden|permission denied/i.test(raw)) {
      message =
        'Kunci API Supabase (SUPABASE_SERVICE_ROLE_KEY) tidak valid atau belum memiliki akses penuh. Pastikan menggunakan Secret key (sb_secret_...) atau service_role key.';
    } else if (/cannot coerce|0 rows|multiple \(or no\) rows|pgrst116/i.test(raw)) {
      message =
        'Data awal (school_settings / app_settings) belum terisi di Supabase. Jalankan ulang skrip supabase/schema.sql di Supabase SQL Editor.';
    } else if (/fetch failed|enotfound|econnrefused|network|timeout/i.test(raw)) {
      message = 'Gagal menjangkau server Supabase. Periksa kembali nilai SUPABASE_URL di Secrets.';
    }
    res.status(500).json({ error: message });
  }
});

// Serve uploaded logos safely (Supabase Storage or path-confined local disk)
authAndAdminRouter.get('/public/logos/:filename', async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName !== req.params.filename) {
      res.status(400).json({ error: 'Nama file logo tidak valid.' });
      return;
    }
    const file = await readBinaryFile('logos', safeName);
    if (!file) {
      res.status(404).json({ error: 'Logo tidak ditemukan.' });
      return;
    }
    res.setHeader('Content-Type', guessImageContentType(safeName, file.contentType));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(file.buffer);
  } catch (err) {
    console.error('Serve logo error:', err);
    res.status(500).json({ error: 'Gagal memuat logo.' });
  }
});

// Serve uploaded login slide photos safely (Supabase Storage or path-confined local disk)
authAndAdminRouter.get('/public/slides/:filename', async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName !== req.params.filename) {
      res.status(400).json({ error: 'Nama file foto slide tidak valid.' });
      return;
    }
    const file = await readBinaryFile('slides', safeName);
    if (!file) {
      res.status(404).json({ error: 'Foto slide tidak ditemukan.' });
      return;
    }
    res.setHeader('Content-Type', guessImageContentType(safeName, file.contentType));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(file.buffer);
  } catch (err) {
    console.error('Serve slide error:', err);
    res.status(500).json({ error: 'Gagal memuat foto slide.' });
  }
});

// First-run atomic Super Admin claim (locks once claimed or env override is configured)
authAndAdminRouter.post('/auth/setup-admin', async (req, res) => {
  try {
    if (await hasPrimarySuperAdmin()) {
      res.status(409).json({
        error: 'Akun Super Admin Utama sudah aktif. Silakan masuk melalui halaman login.',
      });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.full_name || '').trim();
    const nip = String(req.body?.nip || '').trim();
    const password = String(req.body?.password || '');

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
      return;
    }
    if (fullName.length < 3) {
      res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password minimal 8 karakter.' });
      return;
    }

    const superRole = await getRoleByCode('super_admin');
    if (!superRole) {
      res.status(500).json({ error: 'Tabel role belum terinisialisasi pada database.' });
      return;
    }

    const createdId = await createPrimarySuperAdmin({
      email,
      full_name: fullName,
      nip,
      position: 'Super Administrator Utama',
      password_hash: hashPassword(password),
      role_id: superRole.id,
      touchLogin: true,
    });

    const user = (await getUserProfileById(createdId))!;
    const permissions = await getRolePermissionMap(user.role_id);
    const token = signSessionToken(user);

    logActivity(
      req,
      user,
      'SETUP_ADMIN',
      'auth',
      `Aktivasi akun Super Admin Utama (${user.email}).`,
      user.id
    );

    res.status(201).json({ token, user, permissions });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      res.status(409).json({ error: 'Akun Super Admin Utama sudah diaktifkan.' });
      return;
    }
    console.error('Setup admin failed:', err);
    res.status(500).json({ error: 'Gagal mengaktifkan akun Super Admin.' });
  }
});

// Login
authAndAdminRouter.post('/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email dan password wajib diisi.' });
      return;
    }

    const envOverride = getEnvAdminOverride();
    if (envOverride && email === envOverride.email) {
      const a = Buffer.from(password, 'utf8');
      const b = Buffer.from(envOverride.password, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const user = await ensureEnvSuperAdminProfile(envOverride.email, envOverride.password);
        await touchLastLogin(user.id);
        const refreshed = (await getUserProfileById(user.id))!;
        const permissions = await getRolePermissionMap(refreshed.role_id);
        const token = signSessionToken(refreshed);
        logActivity(req, refreshed, 'LOGIN', 'auth', `Masuk ke sistem E-SIDARA (${refreshed.email}).`, refreshed.id);
        res.json({ token, user: refreshed, permissions });
        return;
      }
    }

    const account = await getUserAccountByEmail(email);

    if (!account || !verifyPassword(password, account.password_hash)) {
      res.status(401).json({ error: 'Email atau password tidak sesuai.' });
      return;
    }

    if (!account.is_active) {
      res.status(403).json({ error: 'Akun ini dinonaktifkan. Hubungi Super Admin.' });
      return;
    }

    await touchLastLogin(account.id);
    const user = (await getUserProfileById(account.id))!;
    const permissions = await getRolePermissionMap(user.role_id);
    const token = signSessionToken(user);

    logActivity(req, user, 'LOGIN', 'auth', `Masuk ke sistem E-SIDARA (${user.email}).`, user.id);
    res.json({ token, user, permissions });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Terjadi kesalahan saat proses masuk.' });
  }
});

authAndAdminRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user, permissions: req.permissions });
});

authAndAdminRouter.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.user) {
    logActivity(req, req.user, 'LOGOUT', 'auth', `Keluar dari sistem (${req.user.email}).`, req.user.id);
  }
  res.json({ ok: true });
});

// Own profile & password change
authAndAdminRouter.put('/profile', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const fullName = String(req.body?.full_name || '').trim();
    const nip = String(req.body?.nip || '').trim();
    const position = String(req.body?.position || '').trim();
    const phone = String(req.body?.phone || '').trim();

    if (fullName.length < 3) {
      res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
      return;
    }

    const updated = await updateOwnProfile(req.user!.id, {
      full_name: fullName,
      nip,
      position,
      phone,
    });
    logActivity(req, updated, 'UPDATE_PROFILE', 'system_settings', 'Memperbarui profil akun pribadi.', updated.id);
    res.json({ user: updated });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Gagal memperbarui profil.' });
  }
});

authAndAdminRouter.put('/profile/password', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const currentPassword = String(req.body?.current_password || '');
    const newPassword = String(req.body?.new_password || '');

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
      return;
    }

    const storedHash = await getPasswordHashById(req.user!.id);
    if (!storedHash || !verifyPassword(currentPassword, storedHash)) {
      res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    await updatePasswordHash(req.user!.id, hashPassword(newPassword));
    logActivity(req, req.user!, 'CHANGE_PASSWORD', 'system_settings', 'Mengganti password akun pribadi.', req.user!.id);
    res.json({ ok: true, message: 'Password berhasil diperbarui.' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Gagal mengubah password.' });
  }
});

// ======================== USER MANAGEMENT ========================
authAndAdminRouter.get('/users', requireAuth, requirePermission('users', 'view'), async (_req, res) => {
  try {
    const users = await listUsers();
    res.json({ users });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Gagal mengambil daftar pengguna.' });
  }
});

authAndAdminRouter.post('/users', requireAuth, requirePermission('users', 'create'), async (req: AuthedRequest, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.full_name || '').trim();
    const nip = String(req.body?.nip || '').trim();
    const position = String(req.body?.position || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    const roleId = Number(req.body?.role_id);
    const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Alamat email tidak valid.' });
      return;
    }
    if (fullName.length < 3) {
      res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password awal minimal 8 karakter.' });
      return;
    }

    const role = await getRoleById(roleId);
    if (!role) {
      res.status(400).json({ error: 'Role pengguna tidak valid.' });
      return;
    }

    if (await isEmailTaken(email)) {
      res.status(409).json({ error: 'Email sudah terdaftar pada akun lain.' });
      return;
    }

    const created = await createUser({
      email,
      full_name: fullName,
      nip,
      position,
      phone,
      password_hash: hashPassword(password),
      role_id: role.id,
      is_active: isActive,
    });

    logActivity(
      req,
      req.user!,
      'CREATE_USER',
      'users',
      `Menambahkan akun pengguna ${created.full_name} (${created.email}) sebagai ${created.role_name}.`,
      created.id
    );
    res.status(201).json({ user: created });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'Gagal menambahkan pengguna.' });
  }
});

authAndAdminRouter.put('/users/:id', requireAuth, requirePermission('users', 'edit'), async (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const target = await getUserProfileById(id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const email = String(req.body?.email || target.email).trim().toLowerCase();
    const fullName = String(req.body?.full_name || target.full_name).trim();
    const nip = String(req.body?.nip ?? target.nip).trim();
    const position = String(req.body?.position ?? target.position).trim();
    const phone = String(req.body?.phone ?? target.phone).trim();
    const roleId = Number(req.body?.role_id ?? target.role_id);
    const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Alamat email tidak valid.' });
      return;
    }

    const role = await getRoleById(roleId);
    if (!role) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }

    // Protect Primary Super Admin from role downgrade or deactivation
    if (target.is_primary_super_admin === 1) {
      if (role.code !== 'super_admin') {
        res.status(403).json({ error: 'Akun Super Admin Utama dilindungi dan rolenya tidak dapat diturunkan.' });
        return;
      }
      if (isActive === 0) {
        res.status(403).json({ error: 'Akun Super Admin Utama dilindungi dan tidak dapat dinonaktifkan.' });
        return;
      }
    }

    if (await isEmailTaken(email, id)) {
      res.status(409).json({ error: 'Email sudah digunakan oleh akun lain.' });
      return;
    }

    const updated = await updateUser(id, {
      email,
      full_name: fullName,
      nip,
      position,
      phone,
      role_id: role.id,
      is_active: isActive,
    });

    logActivity(
      req,
      req.user!,
      'UPDATE_USER',
      'users',
      `Memperbarui akun ${updated.full_name} (${updated.role_name}, status: ${updated.is_active ? 'Aktif' : 'Nonaktif'}).`,
      updated.id
    );
    res.json({ user: updated });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Gagal memperbarui data pengguna.' });
  }
});

authAndAdminRouter.post(
  '/users/:id/reset-password',
  requireAuth,
  requirePermission('users', 'edit'),
  async (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const target = await getUserProfileById(id);
      if (!target) {
        res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
        return;
      }
      if (target.is_primary_super_admin === 1 && req.user!.id !== target.id) {
        res.status(403).json({ error: 'Password Super Admin Utama hanya dapat diubah oleh akun tersebut sendiri.' });
        return;
      }

      const newPassword = String(req.body?.new_password || '');
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
        return;
      }

      await updatePasswordHash(id, hashPassword(newPassword));

      logActivity(
        req,
        req.user!,
        'RESET_PASSWORD',
        'users',
        `Mereset password pengguna ${target.full_name} (${target.email}).`,
        target.id
      );
      res.json({ ok: true, message: 'Password pengguna berhasil direset.' });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'Gagal mereset password pengguna.' });
    }
  }
);

authAndAdminRouter.delete('/users/:id', requireAuth, requirePermission('users', 'delete'), async (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const target = await getUserProfileById(id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    if (target.is_primary_super_admin === 1) {
      res.status(403).json({ error: 'Akun Super Admin Utama dilindungi dan tidak dapat dihapus.' });
      return;
    }
    if (target.id === req.user!.id) {
      res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan.' });
      return;
    }

    await deleteUser(id);
    logActivity(
      req,
      req.user!,
      'DELETE_USER',
      'users',
      `Menghapus akun pengguna ${target.full_name} (${target.email}).`,
      target.id
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Gagal menghapus pengguna.' });
  }
});

// ======================== ROLES & PERMISSIONS MATRIX ========================
authAndAdminRouter.get('/roles', requireAuth, requirePermission('users', 'view'), async (_req, res) => {
  try {
    const roles = await listRolesWithPermissions();
    res.json({ roles });
  } catch (err) {
    console.error('List roles error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar role dan hak akses.' });
  }
});

authAndAdminRouter.put('/roles/:id/permissions', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    const roleId = Number(req.params.id);
    const role = await getRoleById(roleId);
    if (!role) {
      res.status(404).json({ error: 'Role tidak ditemukan.' });
      return;
    }

    const matrix = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    await updateRolePermissions(roleId, role.code, matrix);

    logActivity(
      req,
      req.user!,
      'UPDATE_PERMISSIONS',
      'users',
      `Memperbarui matriks hak akses untuk role ${role.name}.`,
      role.id
    );

    const permissions = await getRolePermissionMap(req.user!.role_id);
    res.json({ ok: true, permissions });
  } catch (err) {
    console.error('Update role permissions error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan hak akses.' });
  }
});

// ======================== SCHOOL SETTINGS ========================
authAndAdminRouter.get('/settings/school', requireAuth, async (_req, res) => {
  try {
    const school = await getSchoolSettings();
    res.json({ school });
  } catch (err) {
    console.error('Get school settings error:', err);
    res.status(500).json({ error: 'Gagal memuat identitas sekolah.' });
  }
});

authAndAdminRouter.put(
  '/settings/school',
  requireAuth,
  requirePermission('school_settings', 'edit'),
  async (req: AuthedRequest, res) => {
    try {
      const fields = {
        school_name: String(req.body?.school_name || '').trim(),
        npsn: String(req.body?.npsn || '').trim(),
        address: String(req.body?.address || '').trim(),
        village: String(req.body?.village || '').trim(),
        district: String(req.body?.district || '').trim(),
        regency: String(req.body?.regency || '').trim(),
        province: String(req.body?.province || '').trim(),
        postal_code: String(req.body?.postal_code || '').trim(),
        phone: String(req.body?.phone || '').trim(),
        email: String(req.body?.email || '').trim(),
        website: String(req.body?.website || '').trim(),
        principal_name: String(req.body?.principal_name || '').trim(),
        principal_nip: String(req.body?.principal_nip || '').trim(),
      };

      if (!fields.school_name) {
        res.status(400).json({ error: 'Nama sekolah wajib diisi.' });
        return;
      }

      const school = await updateSchoolSettings(fields);
      logActivity(req, req.user!, 'UPDATE_SCHOOL', 'school_settings', `Memperbarui identitas sekolah (${school.school_name}).`, 1);
      res.json({ school });
    } catch (err) {
      console.error('Update school settings error:', err);
      res.status(500).json({ error: 'Gagal menyimpan identitas sekolah.' });
    }
  }
);

// ======================== APP SETTINGS & LOGOS ========================
authAndAdminRouter.get('/settings/app', requireAuth, async (_req, res) => {
  try {
    const appSettings = await getAppSettings();
    res.json({ appSettings });
  } catch (err) {
    console.error('Get app settings error:', err);
    res.status(500).json({ error: 'Gagal memuat pengaturan aplikasi.' });
  }
});

authAndAdminRouter.put(
  '/settings/app',
  requireAuth,
  requirePermission('system_settings', 'edit'),
  async (req: AuthedRequest, res) => {
    try {
      const current = await getAppSettings();
      const validPos = (val: unknown, fallback: 'left' | 'center' | 'right'): 'left' | 'center' | 'right' =>
        val === 'left' || val === 'center' || val === 'right' ? val : fallback;
      const clampSize = (val: unknown, fallback: number) => {
        const n = Number(val);
        return Number.isFinite(n) ? Math.min(140, Math.max(24, Math.round(n))) : fallback;
      };
      const maxUploadMb = Math.min(50, Math.max(1, Number(req.body?.max_upload_mb ?? current.max_upload_mb) || 10));

      const appSettings = await updateAppSettings({
        app_name: String(req.body?.app_name ?? current.app_name).trim() || current.app_name,
        app_subtitle: String(req.body?.app_subtitle ?? current.app_subtitle).trim() || current.app_subtitle,
        logo_kabupaten_size: clampSize(req.body?.logo_kabupaten_size, current.logo_kabupaten_size),
        logo_kabupaten_position: validPos(req.body?.logo_kabupaten_position, current.logo_kabupaten_position),
        logo_school_size: clampSize(req.body?.logo_school_size, current.logo_school_size),
        logo_school_position: validPos(req.body?.logo_school_position, current.logo_school_position),
        logo_app_size: clampSize(req.body?.logo_app_size, current.logo_app_size),
        logo_app_position: validPos(req.body?.logo_app_position, current.logo_app_position),
        agenda_in_format: String(req.body?.agenda_in_format ?? current.agenda_in_format).trim() || current.agenda_in_format,
        agenda_out_format: String(req.body?.agenda_out_format ?? current.agenda_out_format).trim() || current.agenda_out_format,
        outgoing_number_format:
          String(req.body?.outgoing_number_format ?? current.outgoing_number_format).trim() || current.outgoing_number_format,
        max_upload_mb: maxUploadMb,
        allowed_mime_types:
          String(req.body?.allowed_mime_types ?? current.allowed_mime_types).trim() || current.allowed_mime_types,
      });

      logActivity(req, req.user!, 'UPDATE_SETTINGS', 'system_settings', 'Memperbarui konfigurasi sistem & penomoran surat.', 1);
      res.json({ appSettings });
    } catch (err) {
      console.error('Update app settings error:', err);
      res.status(500).json({ error: 'Gagal menyimpan pengaturan sistem.' });
    }
  }
);

authAndAdminRouter.post(
  '/settings/logos/:slot',
  requireAuth,
  requirePermission('logo_settings', 'edit'),
  logoUpload.single('logo'),
  async (req: AuthedRequest, res) => {
    try {
      const slot = req.params.slot;
      if (slot !== 'kabupaten' && slot !== 'school' && slot !== 'app') {
        res.status(400).json({ error: 'Slot logo tidak valid.' });
        return;
      }

      const current = await getAppSettings();
      const sizeCol =
        slot === 'kabupaten'
          ? 'logo_kabupaten_size'
          : slot === 'school'
          ? 'logo_school_size'
          : 'logo_app_size';
      const posCol =
        slot === 'kabupaten'
          ? 'logo_kabupaten_position'
          : slot === 'school'
          ? 'logo_school_position'
          : 'logo_app_position';
      const urlCol =
        slot === 'kabupaten'
          ? 'logo_kabupaten_url'
          : slot === 'school'
          ? 'logo_school_url'
          : 'logo_app_url';

      const prevUrl = current[urlCol as keyof AppSettings] as string;
      let nextUrl = prevUrl;
      if (req.file) {
        const extMap: Record<string, string> = {
          'image/png': '.png',
          'image/jpeg': '.jpg',
          'image/webp': '.webp',
          'image/svg+xml': '.svg',
        };
        const ext = extMap[req.file.mimetype] || '.png';
        const fileName = `logo-${slot}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        await saveBinaryFile('logos', fileName, req.file.buffer, req.file.mimetype);
        nextUrl = `/api/public/logos/${fileName}`;
        if (prevUrl && prevUrl.startsWith('/api/public/logos/')) {
          await deleteBinaryFile('logos', path.basename(prevUrl));
        }
      }

      const rawSize = Number(req.body?.size);
      const nextSize = Number.isFinite(rawSize)
        ? Math.min(140, Math.max(24, Math.round(rawSize)))
        : (current[sizeCol as keyof AppSettings] as number);
      const rawPos = req.body?.position;
      const nextPos: 'left' | 'center' | 'right' =
        rawPos === 'left' || rawPos === 'center' || rawPos === 'right'
          ? rawPos
          : (current[posCol as keyof AppSettings] as 'left' | 'center' | 'right');

      const patch: Partial<Omit<AppSettings, 'id' | 'updated_at'>> =
        slot === 'kabupaten'
          ? { logo_kabupaten_url: nextUrl, logo_kabupaten_size: nextSize, logo_kabupaten_position: nextPos }
          : slot === 'school'
          ? { logo_school_url: nextUrl, logo_school_size: nextSize, logo_school_position: nextPos }
          : { logo_app_url: nextUrl, logo_app_size: nextSize, logo_app_position: nextPos };

      const appSettings = await updateAppSettings(patch);
      const labelMap = {
        kabupaten: 'Logo Kabupaten Sukamara',
        school: 'Logo SMPN 1 Sukamara',
        app: 'Logo Utama Aplikasi E-SIDARA',
      };
      logActivity(req, req.user!, 'UPDATE_LOGO', 'logo_settings', `Memperbarui ${labelMap[slot]}.`, slot);
      res.json({ appSettings });
    } catch (err) {
      console.error('Upload logo error:', err);
      res.status(500).json({ error: 'Gagal menyimpan logo.' });
    }
  }
);

// ======================== LOGIN SHADOW SLIDES (SUPER ADMIN) ========================
authAndAdminRouter.get('/settings/login-slides', requireAuth, requireSuperAdmin, async (_req, res) => {
  try {
    const [slides, appSettings] = await Promise.all([listLoginSlides(false), getAppSettings()]);
    res.json({ slides, appSettings });
  } catch (err) {
    console.error('List login slides error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar foto slide login.' });
  }
});

authAndAdminRouter.put('/settings/login-slides/config', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    const current = await getAppSettings();
    const rawMode = req.body?.login_left_mode;
    const mode: 'shadow_slide' | 'classic' =
      rawMode === 'shadow_slide' || rawMode === 'classic' ? rawMode : current.login_left_mode || 'shadow_slide';

    const rawShadow = req.body?.login_shadow_style;
    const shadowStyle: 'soft' | 'medium' | 'deep' =
      rawShadow === 'soft' || rawShadow === 'medium' || rawShadow === 'deep'
        ? rawShadow
        : current.login_shadow_style || 'medium';

    const rawInterval = Number(req.body?.login_slide_interval);
    const intervalSec = Number.isFinite(rawInterval)
      ? Math.min(20, Math.max(3, Math.round(rawInterval)))
      : current.login_slide_interval || 5;

    const appSettings = await updateAppSettings({
      login_left_mode: mode,
      login_slide_interval: intervalSec,
      login_shadow_style: shadowStyle,
    });

    logActivity(
      req,
      req.user!,
      'UPDATE_LOGIN_SLIDE_CONFIG',
      'login_slides',
      `Mengubah mode panel kiri login ke ${mode === 'shadow_slide' ? 'Shadow Slide Foto' : 'Biru Klasik'} (interval ${intervalSec} detik, bayangan ${shadowStyle}).`,
      1
    );
    res.json({ appSettings });
  } catch (err) {
    console.error('Update login slide config error:', err);
    res.status(500).json({ error: 'Gagal menyimpan mode tampilan halaman login.' });
  }
});

authAndAdminRouter.put('/settings/login-slides/reorder', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    const orderedIds = Array.isArray(req.body?.ordered_ids)
      ? req.body.ordered_ids.map((v: unknown) => Number(v)).filter((v: number) => Number.isInteger(v) && v > 0)
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'Daftar urutan slide tidak valid.' });
      return;
    }

    const slides = await reorderLoginSlides(orderedIds);
    logActivity(req, req.user!, 'REORDER_LOGIN_SLIDES', 'login_slides', 'Memperbarui urutan foto slide halaman login.', null);
    res.json({ slides });
  } catch (err) {
    console.error('Reorder login slides error:', err);
    res.status(500).json({ error: 'Gagal mengubah urutan slide.' });
  }
});

authAndAdminRouter.post('/settings/login-slides', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  slideUpload.single('image')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah file foto slide.';
      res.status(400).json({ error: msg });
      return;
    }
    let savedFileName: string | null = null;
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Silakan pilih file foto (PNG, JPG, atau WEBP) terlebih dahulu.' });
        return;
      }

      const title = String(req.body?.title || '').trim();
      const caption = String(req.body?.caption || '').trim();
      const isActive = req.body?.is_active === '0' || req.body?.is_active === false ? 0 : 1;

      if (!title) {
        res.status(400).json({ error: 'Judul foto slide wajib diisi.' });
        return;
      }

      const extMap: Record<string, string> = {
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'image/webp': '.webp',
      };
      const ext = extMap[req.file.mimetype] || '.jpg';
      const fileName = `slide-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      await saveBinaryFile('slides', fileName, req.file.buffer, req.file.mimetype);
      savedFileName = fileName;

      const imageUrl = `/api/public/slides/${fileName}`;
      const slide = await createLoginSlide({
        title,
        caption,
        image_url: imageUrl,
        file_path: fileName,
        is_active: isActive,
      });

      logActivity(req, req.user!, 'CREATE_LOGIN_SLIDE', 'login_slides', `Menambahkan foto slide login "${title}".`, slide.id);
      const slides = await listLoginSlides(false);
      res.status(201).json({ slide, slides });
    } catch (err) {
      if (savedFileName) await deleteBinaryFile('slides', savedFileName);
      console.error('Create login slide error:', err);
      res.status(500).json({ error: 'Gagal menambahkan foto slide login.' });
    }
  });
});

authAndAdminRouter.put('/settings/login-slides/:id', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  slideUpload.single('image')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah foto pengganti.';
      res.status(400).json({ error: msg });
      return;
    }
    let savedFileName: string | null = null;
    try {
      const id = Number(req.params.id);
      const existing = await getLoginSlideById(id);
      if (!existing) {
        res.status(404).json({ error: 'Foto slide tidak ditemukan.' });
        return;
      }

      const title = String(req.body?.title ?? existing.title).trim();
      const caption = String(req.body?.caption ?? existing.caption).trim();
      const isActive =
        req.body?.is_active === undefined
          ? existing.is_active
          : req.body.is_active === '0' || req.body.is_active === 0 || req.body.is_active === false
          ? 0
          : 1;

      if (!title) {
        res.status(400).json({ error: 'Judul foto slide wajib diisi.' });
        return;
      }

      let nextImageUrl = existing.image_url;
      let nextFilePath = existing.file_path;

      if (req.file) {
        const extMap: Record<string, string> = {
          'image/png': '.png',
          'image/jpeg': '.jpg',
          'image/webp': '.webp',
        };
        const ext = extMap[req.file.mimetype] || '.jpg';
        const fileName = `slide-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        await saveBinaryFile('slides', fileName, req.file.buffer, req.file.mimetype);
        savedFileName = fileName;
        nextImageUrl = `/api/public/slides/${fileName}`;
        nextFilePath = fileName;
      }

      const slide = await updateLoginSlide(id, {
        title,
        caption,
        image_url: nextImageUrl,
        file_path: nextFilePath,
        is_active: isActive,
      });

      if (savedFileName && existing.file_path) {
        await deleteBinaryFile('slides', existing.file_path);
      }

      logActivity(req, req.user!, 'UPDATE_LOGIN_SLIDE', 'login_slides', `Memperbarui foto slide login "${title}".`, id);
      const slides = await listLoginSlides(false);
      res.json({ slide, slides });
    } catch (err) {
      if (savedFileName) await deleteBinaryFile('slides', savedFileName);
      console.error('Update login slide error:', err);
      res.status(500).json({ error: 'Gagal memperbarui foto slide login.' });
    }
  });
});

authAndAdminRouter.delete('/settings/login-slides/:id', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await getLoginSlideById(id);
    if (!existing) {
      res.status(404).json({ error: 'Foto slide tidak ditemukan.' });
      return;
    }

    await deleteLoginSlide(id);
    await deleteBinaryFile('slides', existing.file_path);
    logActivity(req, req.user!, 'DELETE_LOGIN_SLIDE', 'login_slides', `Menghapus foto slide login "${existing.title}".`, id);
    const slides = await listLoginSlides(false);
    res.json({ ok: true, slides });
  } catch (err) {
    console.error('Delete login slide error:', err);
    res.status(500).json({ error: 'Gagal menghapus foto slide login.' });
  }
});

// ======================== CATEGORIES ========================
authAndAdminRouter.get('/categories', requireAuth, async (_req, res) => {
  try {
    const categories = await listCategories();
    res.json({ categories });
  } catch (err) {
    console.error('List categories error:', err);
    res.status(500).json({ error: 'Gagal mengambil kategori surat.' });
  }
});

authAndAdminRouter.post(
  '/categories',
  requireAuth,
  requirePermission('system_settings', 'edit'),
  async (req: AuthedRequest, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      const rawCode = String(req.body?.code || '').trim();
      const classificationCode = String(req.body?.classification_code || '').trim();
      const description = String(req.body?.description || '').trim();

      if (!name) {
        res.status(400).json({ error: 'Nama kategori wajib diisi.' });
        return;
      }

      if (await isCategoryNameTaken(name)) {
        res.status(409).json({ error: 'Kategori dengan nama tersebut sudah ada.' });
        return;
      }

      const code =
        rawCode ||
        `CAT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const category = await createCategory({
        code,
        name,
        classification_code: classificationCode,
        description,
      });

      logActivity(req, req.user!, 'CREATE_CATEGORY', 'system_settings', `Menambah kategori surat ${name}.`, category.id);
      res.status(201).json({ category });
    } catch (err) {
      console.error('Create category error:', err);
      res.status(500).json({ error: 'Gagal menambah kategori surat.' });
    }
  }
);

authAndAdminRouter.put(
  '/categories/:id',
  requireAuth,
  requirePermission('system_settings', 'edit'),
  async (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await getCategoryById(id);
      if (!existing) {
        res.status(404).json({ error: 'Kategori tidak ditemukan.' });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const code = String(req.body?.code || existing.code).trim();
      const classificationCode = String(req.body?.classification_code || '').trim();
      const description = String(req.body?.description || '').trim();
      const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

      if (!name) {
        res.status(400).json({ error: 'Nama kategori wajib diisi.' });
        return;
      }

      if (await isCategoryNameTaken(name, id)) {
        res.status(409).json({ error: 'Kategori dengan nama tersebut sudah ada.' });
        return;
      }

      const category = await updateCategory(id, {
        code,
        name,
        classification_code: classificationCode,
        description,
        is_active: isActive,
      });

      logActivity(req, req.user!, 'UPDATE_CATEGORY', 'system_settings', `Memperbarui kategori surat ${name}.`, id);
      res.json({ category });
    } catch (err) {
      console.error('Update category error:', err);
      res.status(500).json({ error: 'Gagal memperbarui kategori surat.' });
    }
  }
);

authAndAdminRouter.delete(
  '/categories/:id',
  requireAuth,
  requirePermission('system_settings', 'edit'),
  async (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const cat = await getCategoryById(id);
      if (!cat) {
        res.status(404).json({ error: 'Kategori tidak ditemukan.' });
        return;
      }
      await deleteCategory(id);
      logActivity(req, req.user!, 'DELETE_CATEGORY', 'system_settings', `Menghapus kategori surat ${cat.code} - ${cat.name}.`, id);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete category error:', err);
      res.status(500).json({ error: 'Gagal menghapus kategori surat.' });
    }
  }
);

// ======================== ACTIVITY LOGS ========================
authAndAdminRouter.get(
  '/activity-logs',
  requireAuth,
  requirePermission('activity_logs', 'view'),
  async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const moduleFilter = String(req.query.module || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(req.query.page_size) || 20));

      const data = await listActivityLogs({ q, module: moduleFilter, page, pageSize });
      res.json(data);
    } catch (err) {
      console.error('Activity logs error:', err);
      res.status(500).json({ error: 'Gagal memuat riwayat aktivitas.' });
    }
  }
);

// ======================== BACKUP & RESTORE (SUPER ADMIN) ========================
authAndAdminRouter.get('/system/backup', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await exportBackupSnapshot();
    logActivity(req, req.user!, 'BACKUP_DB', 'system_settings', 'Mengunduh file backup database E-SIDARA (JSON).', null);
    res.setHeader('Content-Disposition', `attachment; filename="backup-esidara-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(snapshot);
  } catch (err) {
    console.error('Backup error:', err);
    res.status(500).json({ error: 'Gagal membuat backup database.' });
  }
});

authAndAdminRouter.post('/system/restore', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    const backup = req.body;
    if (!backup || backup.schema_version !== 1 || !backup.tables) {
      res.status(400).json({ error: 'Format file backup tidak valid.' });
      return;
    }

    await restoreBackupSnapshot(backup.tables, req.user!.id);
    logActivity(req, req.user!, 'RESTORE_DB', 'system_settings', 'Memulihkan database E-SIDARA dari file backup JSON.', null);
    res.json({ ok: true, message: 'Pemulihan database berhasil dilakukan.' });
  } catch (err) {
    console.error('Restore error:', err);
    res.status(500).json({ error: 'Gagal memulihkan database. Pastikan format file backup benar.' });
  }
});
