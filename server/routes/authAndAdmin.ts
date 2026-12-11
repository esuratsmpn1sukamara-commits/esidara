import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import multer from 'multer';
import { db, LOGOS_UPLOAD_DIR, SLIDES_UPLOAD_DIR } from '../db.ts';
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
import type { AppSettings, LoginSlide, RoleCode, SchoolSettings, UserProfile } from '../../src/types/esidara.ts';

export const authAndAdminRouter = express.Router();

const ALLOWED_LOGO_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

const ALLOWED_SLIDE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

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

function safeUnlinkSlide(filePath: string | null | undefined) {
  if (!filePath) return;
  const safeName = path.basename(filePath);
  const resolved = path.resolve(SLIDES_UPLOAD_DIR, safeName);
  if (resolved.startsWith(SLIDES_UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore unlink error
    }
  }
}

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

function hasPrimarySuperAdmin(): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM profiles WHERE is_primary_super_admin = 1`)
    .get() as { cnt: number };
  return row.cnt > 0;
}

function getEnvAdminOverride(): { email: string; password: string } | null {
  const password = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  if (!password) return null;
  const email = (process.env.ADMIN_INITIAL_EMAIL?.trim() || 'superadmin@smpn1sukamara.sch.id').toLowerCase();
  return { email, password };
}

function ensureEnvSuperAdminProfile(email: string, password: string): UserProfile {
  const existing = db
    .prepare(`SELECT id FROM profiles WHERE lower(email) = ?`)
    .get(email.toLowerCase()) as { id: number } | undefined;

  if (existing) {
    return getUserProfileById(existing.id)!;
  }

  const superRole = db.prepare(`SELECT id FROM roles WHERE code = 'super_admin'`).get() as { id: number };
  const result = db
    .prepare(`
      INSERT INTO profiles (
        email, full_name, nip, position, phone, password_hash, role_id, is_active, is_primary_super_admin
      ) VALUES (?, ?, '', 'Super Administrator', '', ?, ?, 1, 1)
    `)
    .run(email.toLowerCase(), 'Super Admin Utama', hashPassword(password), superRole.id);

  return getUserProfileById(Number(result.lastInsertRowid))!;
}

// Public bootstrap info for Login screen, favicon, and initial claim check
authAndAdminRouter.get('/public/bootstrap', (_req, res) => {
  try {
    const appSettings = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
    const school = db
      .prepare(`SELECT school_name, npsn, regency, province FROM school_settings WHERE id = 1`)
      .get() as Partial<SchoolSettings>;
    const loginSlides = db
      .prepare(`SELECT * FROM login_slides WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
      .all() as LoginSlide[];
    const envOverride = getEnvAdminOverride();
    const needsInitialSetup = !hasPrimarySuperAdmin() && !envOverride;

    res.json({
      needsInitialSetup,
      hasEnvAdminOverride: Boolean(envOverride),
      appSettings,
      school,
      loginSlides,
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ error: 'Gagal memuat konfigurasi awal aplikasi.' });
  }
});

// Serve uploaded logos safely with strict path confinement
authAndAdminRouter.get('/public/logos/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  if (!safeName || safeName !== req.params.filename) {
    res.status(400).json({ error: 'Nama file logo tidak valid.' });
    return;
  }
  const resolved = path.resolve(LOGOS_UPLOAD_DIR, safeName);
  if (!resolved.startsWith(LOGOS_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Logo tidak ditemukan.' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(resolved);
});

// Serve uploaded login slide photos safely with strict path confinement
authAndAdminRouter.get('/public/slides/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  if (!safeName || safeName !== req.params.filename) {
    res.status(400).json({ error: 'Nama file foto slide tidak valid.' });
    return;
  }
  const resolved = path.resolve(SLIDES_UPLOAD_DIR, safeName);
  if (!resolved.startsWith(SLIDES_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Foto slide tidak ditemukan.' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(resolved);
});

// First-run atomic Super Admin claim (locks once claimed or env override is configured)
authAndAdminRouter.post('/auth/setup-admin', (req, res) => {
  try {
    if (getEnvAdminOverride() || hasPrimarySuperAdmin()) {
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

    const superRole = db.prepare(`SELECT id FROM roles WHERE code = 'super_admin'`).get() as { id: number };
    const passwordHash = hashPassword(password);

    const createdId = db.transaction(() => {
      if (hasPrimarySuperAdmin()) {
        throw new Error('ALREADY_CLAIMED');
      }
      const resInsert = db
        .prepare(`
          INSERT INTO profiles (
            email, full_name, nip, position, phone, password_hash, role_id, is_active, is_primary_super_admin, last_login_at
          ) VALUES (?, ?, ?, 'Super Administrator Utama', '', ?, ?, 1, 1, datetime('now'))
        `)
        .run(email, fullName, nip, passwordHash, superRole.id);
      return Number(resInsert.lastInsertRowid);
    })();

    const user = getUserProfileById(createdId)!;
    const permissions = getRolePermissionMap(user.role_id);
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
authAndAdminRouter.post('/auth/login', (req, res) => {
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
        const user = ensureEnvSuperAdminProfile(envOverride.email, envOverride.password);
        db.prepare(`UPDATE profiles SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);
        const refreshed = getUserProfileById(user.id)!;
        const permissions = getRolePermissionMap(refreshed.role_id);
        const token = signSessionToken(refreshed);
        logActivity(req, refreshed, 'LOGIN', 'auth', `Masuk ke sistem E-SIDARA (${refreshed.email}).`, refreshed.id);
        res.json({ token, user: refreshed, permissions });
        return;
      }
    }

    const account = db
      .prepare(`SELECT id, password_hash, is_active FROM profiles WHERE lower(email) = ?`)
      .get(email) as { id: number; password_hash: string; is_active: number } | undefined;

    if (!account || !verifyPassword(password, account.password_hash)) {
      res.status(401).json({ error: 'Email atau password tidak sesuai.' });
      return;
    }

    if (!account.is_active) {
      res.status(403).json({ error: 'Akun ini dinonaktifkan. Hubungi Super Admin.' });
      return;
    }

    db.prepare(`UPDATE profiles SET last_login_at = datetime('now') WHERE id = ?`).run(account.id);
    const user = getUserProfileById(account.id)!;
    const permissions = getRolePermissionMap(user.role_id);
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
authAndAdminRouter.put('/profile', requireAuth, (req: AuthedRequest, res) => {
  try {
    const fullName = String(req.body?.full_name || '').trim();
    const nip = String(req.body?.nip || '').trim();
    const position = String(req.body?.position || '').trim();
    const phone = String(req.body?.phone || '').trim();

    if (fullName.length < 3) {
      res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
      return;
    }

    db.prepare(`
      UPDATE profiles
      SET full_name = ?, nip = ?, position = ?, phone = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(fullName, nip, position, phone, req.user!.id);

    const updated = getUserProfileById(req.user!.id)!;
    logActivity(req, updated, 'UPDATE_PROFILE', 'system_settings', 'Memperbarui profil akun pribadi.', updated.id);
    res.json({ user: updated });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Gagal memperbarui profil.' });
  }
});

authAndAdminRouter.put('/profile/password', requireAuth, (req: AuthedRequest, res) => {
  try {
    const currentPassword = String(req.body?.current_password || '');
    const newPassword = String(req.body?.new_password || '');

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
      return;
    }

    const row = db
      .prepare(`SELECT password_hash FROM profiles WHERE id = ?`)
      .get(req.user!.id) as { password_hash: string };

    if (!verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    db.prepare(`
      UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?
    `).run(hashPassword(newPassword), req.user!.id);

    logActivity(req, req.user!, 'CHANGE_PASSWORD', 'system_settings', 'Mengganti password akun pribadi.', req.user!.id);
    res.json({ ok: true, message: 'Password berhasil diperbarui.' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Gagal mengubah password.' });
  }
});

// ======================== USER MANAGEMENT ========================
authAndAdminRouter.get('/users', requireAuth, requirePermission('users', 'view'), (_req, res) => {
  try {
    const users = db
      .prepare(`
        SELECT
          p.id, p.email, p.full_name, p.nip, p.position, p.phone,
          p.role_id, r.code AS role_code, r.name AS role_name,
          p.is_active, p.is_primary_super_admin, p.last_login_at,
          p.created_at, p.updated_at
        FROM profiles p
        INNER JOIN roles r ON r.id = p.role_id
        ORDER BY p.is_primary_super_admin DESC, p.created_at ASC
      `)
      .all();
    res.json({ users });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Gagal mengambil daftar pengguna.' });
  }
});

authAndAdminRouter.post('/users', requireAuth, requirePermission('users', 'create'), (req: AuthedRequest, res) => {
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

    const role = db.prepare(`SELECT id, code FROM roles WHERE id = ?`).get(roleId) as
      | { id: number; code: RoleCode }
      | undefined;
    if (!role) {
      res.status(400).json({ error: 'Role pengguna tidak valid.' });
      return;
    }

    const exists = db.prepare(`SELECT 1 FROM profiles WHERE lower(email) = ?`).get(email);
    if (exists) {
      res.status(409).json({ error: 'Email sudah terdaftar pada akun lain.' });
      return;
    }

    const result = db
      .prepare(`
        INSERT INTO profiles (email, full_name, nip, position, phone, password_hash, role_id, is_active, is_primary_super_admin)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `)
      .run(email, fullName, nip, position, phone, hashPassword(password), role.id, isActive);

    const created = getUserProfileById(Number(result.lastInsertRowid))!;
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

authAndAdminRouter.put('/users/:id', requireAuth, requirePermission('users', 'edit'), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const target = getUserProfileById(id);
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

    const role = db.prepare(`SELECT id, code FROM roles WHERE id = ?`).get(roleId) as
      | { id: number; code: RoleCode }
      | undefined;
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

    const dup = db
      .prepare(`SELECT 1 FROM profiles WHERE lower(email) = ? AND id != ?`)
      .get(email, id);
    if (dup) {
      res.status(409).json({ error: 'Email sudah digunakan oleh akun lain.' });
      return;
    }

    db.prepare(`
      UPDATE profiles
      SET email = ?, full_name = ?, nip = ?, position = ?, phone = ?, role_id = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(email, fullName, nip, position, phone, role.id, isActive, id);

    const updated = getUserProfileById(id)!;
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
  (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const target = getUserProfileById(id);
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

      db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
        hashPassword(newPassword),
        id
      );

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

authAndAdminRouter.delete('/users/:id', requireAuth, requirePermission('users', 'delete'), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const target = getUserProfileById(id);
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

    db.prepare(`DELETE FROM profiles WHERE id = ?`).run(id);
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
authAndAdminRouter.get('/roles', requireAuth, requirePermission('users', 'view'), (_req, res) => {
  try {
    const roles = db.prepare(`SELECT * FROM roles ORDER BY id ASC`).all() as Array<{
      id: number;
      code: RoleCode;
      name: string;
      description: string;
      is_system: number;
    }>;

    const permsStmt = db.prepare(`
      SELECT
        perm.id AS permission_id,
        perm.menu_key,
        perm.menu_label,
        COALESCE(rp.can_view, 0) AS can_view,
        COALESCE(rp.can_create, 0) AS can_create,
        COALESCE(rp.can_edit, 0) AS can_edit,
        COALESCE(rp.can_delete, 0) AS can_delete,
        COALESCE(rp.can_print, 0) AS can_print,
        COALESCE(rp.can_download, 0) AS can_download
      FROM permissions perm
      LEFT JOIN role_permissions rp
        ON rp.permission_id = perm.id AND rp.role_id = ?
      ORDER BY perm.sort_order ASC
    `);

    const result = roles.map((role) => ({
      ...role,
      permissions: (permsStmt.all(role.id) as Array<Record<string, unknown>>).map((row) => ({
        permission_id: Number(row.permission_id),
        menu_key: String(row.menu_key),
        menu_label: String(row.menu_label),
        can_view: Boolean(row.can_view),
        can_create: Boolean(row.can_create),
        can_edit: Boolean(row.can_edit),
        can_delete: Boolean(row.can_delete),
        can_print: Boolean(row.can_print),
        can_download: Boolean(row.can_download),
      })),
    }));

    res.json({ roles: result });
  } catch (err) {
    console.error('List roles error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar role dan hak akses.' });
  }
});

authAndAdminRouter.put('/roles/:id/permissions', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  try {
    const roleId = Number(req.params.id);
    const role = db.prepare(`SELECT * FROM roles WHERE id = ?`).get(roleId) as
      | { id: number; code: RoleCode; name: string }
      | undefined;

    if (!role) {
      res.status(404).json({ error: 'Role tidak ditemukan.' });
      return;
    }

    const matrix = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const upsert = db.prepare(`
      INSERT INTO role_permissions (role_id, permission_id, can_view, can_create, can_edit, can_delete, can_print, can_download)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(role_id, permission_id) DO UPDATE SET
        can_view = excluded.can_view,
        can_create = excluded.can_create,
        can_edit = excluded.can_edit,
        can_delete = excluded.can_delete,
        can_print = excluded.can_print,
        can_download = excluded.can_download
    `);

    const tx = db.transaction(() => {
      for (const item of matrix) {
        const permId = Number(item.permission_id);
        if (!permId) continue;
        // Keep super_admin users & dashboard locked on
        const permRow = db.prepare(`SELECT menu_key FROM permissions WHERE id = ?`).get(permId) as
          | { menu_key: string }
          | undefined;
        if (!permRow) continue;

        const isLoginSlides = permRow.menu_key === 'login_slides';
        const forceFull =
          role.code === 'super_admin' &&
          (permRow.menu_key === 'users' ||
            permRow.menu_key === 'dashboard' ||
            permRow.menu_key === 'system_settings' ||
            isLoginSlides);
        const forceDisabled = role.code !== 'super_admin' && isLoginSlides;

        upsert.run(
          roleId,
          permId,
          forceDisabled ? 0 : forceFull ? 1 : item.can_view ? 1 : 0,
          forceDisabled ? 0 : forceFull ? 1 : item.can_create ? 1 : 0,
          forceDisabled ? 0 : forceFull ? 1 : item.can_edit ? 1 : 0,
          forceDisabled ? 0 : forceFull ? 1 : item.can_delete ? 1 : 0,
          forceDisabled ? 0 : forceFull ? 1 : item.can_print ? 1 : 0,
          forceDisabled ? 0 : forceFull ? 1 : item.can_download ? 1 : 0
        );
      }
    });
    tx();

    logActivity(
      req,
      req.user!,
      'UPDATE_PERMISSIONS',
      'users',
      `Memperbarui matriks hak akses untuk role ${role.name}.`,
      role.id
    );

    res.json({ ok: true, permissions: getRolePermissionMap(req.user!.role_id) });
  } catch (err) {
    console.error('Update role permissions error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan hak akses.' });
  }
});

// ======================== SCHOOL SETTINGS ========================
authAndAdminRouter.get('/settings/school', requireAuth, (_req, res) => {
  try {
    const school = db.prepare(`SELECT * FROM school_settings WHERE id = 1`).get() as SchoolSettings;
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
  (req: AuthedRequest, res) => {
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

      db.prepare(`
        UPDATE school_settings SET
          school_name = ?, npsn = ?, address = ?, village = ?, district = ?,
          regency = ?, province = ?, postal_code = ?, phone = ?, email = ?,
          website = ?, principal_name = ?, principal_nip = ?, updated_at = datetime('now')
        WHERE id = 1
      `).run(
        fields.school_name,
        fields.npsn,
        fields.address,
        fields.village,
        fields.district,
        fields.regency,
        fields.province,
        fields.postal_code,
        fields.phone,
        fields.email,
        fields.website,
        fields.principal_name,
        fields.principal_nip
      );

      const school = db.prepare(`SELECT * FROM school_settings WHERE id = 1`).get() as SchoolSettings;
      logActivity(req, req.user!, 'UPDATE_SCHOOL', 'school_settings', `Memperbarui identitas sekolah (${school.school_name}).`, 1);
      res.json({ school });
    } catch (err) {
      console.error('Update school settings error:', err);
      res.status(500).json({ error: 'Gagal menyimpan identitas sekolah.' });
    }
  }
);

// ======================== APP SETTINGS & LOGOS ========================
authAndAdminRouter.get('/settings/app', requireAuth, (_req, res) => {
  try {
    const appSettings = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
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
  (req: AuthedRequest, res) => {
    try {
      const current = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
      const validPos = (val: unknown, fallback: string) =>
        val === 'left' || val === 'center' || val === 'right' ? val : fallback;
      const clampSize = (val: unknown, fallback: number) => {
        const n = Number(val);
        return Number.isFinite(n) ? Math.min(140, Math.max(24, Math.round(n))) : fallback;
      };
      const maxUploadMb = Math.min(50, Math.max(1, Number(req.body?.max_upload_mb ?? current.max_upload_mb) || 10));

      db.prepare(`
        UPDATE app_settings SET
          app_name = ?,
          app_subtitle = ?,
          logo_kabupaten_size = ?,
          logo_kabupaten_position = ?,
          logo_school_size = ?,
          logo_school_position = ?,
          logo_app_size = ?,
          logo_app_position = ?,
          agenda_in_format = ?,
          agenda_out_format = ?,
          outgoing_number_format = ?,
          max_upload_mb = ?,
          allowed_mime_types = ?,
          updated_at = datetime('now')
        WHERE id = 1
      `).run(
        String(req.body?.app_name ?? current.app_name).trim() || current.app_name,
        String(req.body?.app_subtitle ?? current.app_subtitle).trim() || current.app_subtitle,
        clampSize(req.body?.logo_kabupaten_size, current.logo_kabupaten_size),
        validPos(req.body?.logo_kabupaten_position, current.logo_kabupaten_position),
        clampSize(req.body?.logo_school_size, current.logo_school_size),
        validPos(req.body?.logo_school_position, current.logo_school_position),
        clampSize(req.body?.logo_app_size, current.logo_app_size),
        validPos(req.body?.logo_app_position, current.logo_app_position),
        String(req.body?.agenda_in_format ?? current.agenda_in_format).trim() || current.agenda_in_format,
        String(req.body?.agenda_out_format ?? current.agenda_out_format).trim() || current.agenda_out_format,
        String(req.body?.outgoing_number_format ?? current.outgoing_number_format).trim() || current.outgoing_number_format,
        maxUploadMb,
        String(req.body?.allowed_mime_types ?? current.allowed_mime_types).trim() || current.allowed_mime_types
      );

      const appSettings = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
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
  (req: AuthedRequest, res) => {
    try {
      const slot = req.params.slot;
      if (slot !== 'kabupaten' && slot !== 'school' && slot !== 'app') {
        res.status(400).json({ error: 'Slot logo tidak valid.' });
        return;
      }

      const current = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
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

      let nextUrl = current[urlCol as keyof AppSettings] as string;
      if (req.file) {
        const extMap: Record<string, string> = {
          'image/png': '.png',
          'image/jpeg': '.jpg',
          'image/webp': '.webp',
          'image/svg+xml': '.svg',
        };
        const ext = extMap[req.file.mimetype] || '.png';
        const fileName = `logo-${slot}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        const targetPath = path.resolve(LOGOS_UPLOAD_DIR, fileName);
        if (!targetPath.startsWith(LOGOS_UPLOAD_DIR + path.sep)) {
          res.status(400).json({ error: 'Lokasi penyimpanan logo tidak valid.' });
          return;
        }
        fs.writeFileSync(targetPath, req.file.buffer);
        nextUrl = `/api/public/logos/${fileName}`;
      }

      const rawSize = Number(req.body?.size);
      const nextSize = Number.isFinite(rawSize)
        ? Math.min(140, Math.max(24, Math.round(rawSize)))
        : (current[sizeCol as keyof AppSettings] as number);
      const rawPos = req.body?.position;
      const nextPos =
        rawPos === 'left' || rawPos === 'center' || rawPos === 'right'
          ? rawPos
          : (current[posCol as keyof AppSettings] as string);

      if (slot === 'kabupaten') {
        db.prepare(`
          UPDATE app_settings
          SET logo_kabupaten_url = ?, logo_kabupaten_size = ?, logo_kabupaten_position = ?, updated_at = datetime('now')
          WHERE id = 1
        `).run(nextUrl, nextSize, nextPos);
      } else if (slot === 'school') {
        db.prepare(`
          UPDATE app_settings
          SET logo_school_url = ?, logo_school_size = ?, logo_school_position = ?, updated_at = datetime('now')
          WHERE id = 1
        `).run(nextUrl, nextSize, nextPos);
      } else {
        db.prepare(`
          UPDATE app_settings
          SET logo_app_url = ?, logo_app_size = ?, logo_app_position = ?, updated_at = datetime('now')
          WHERE id = 1
        `).run(nextUrl, nextSize, nextPos);
      }

      const appSettings = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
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
function getAllLoginSlides(): LoginSlide[] {
  return db.prepare(`SELECT * FROM login_slides ORDER BY sort_order ASC, id ASC`).all() as LoginSlide[];
}

authAndAdminRouter.get('/settings/login-slides', requireAuth, requireSuperAdmin, (_req, res) => {
  try {
    const slides = getAllLoginSlides();
    const appSettings = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
    res.json({ slides, appSettings });
  } catch (err) {
    console.error('List login slides error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar foto slide login.' });
  }
});

authAndAdminRouter.put('/settings/login-slides/config', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  try {
    const current = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
    const rawMode = req.body?.login_left_mode;
    const mode = rawMode === 'shadow_slide' || rawMode === 'classic' ? rawMode : current.login_left_mode || 'shadow_slide';

    const rawShadow = req.body?.login_shadow_style;
    const shadowStyle =
      rawShadow === 'soft' || rawShadow === 'medium' || rawShadow === 'deep'
        ? rawShadow
        : current.login_shadow_style || 'medium';

    const rawInterval = Number(req.body?.login_slide_interval);
    const intervalSec = Number.isFinite(rawInterval)
      ? Math.min(20, Math.max(3, Math.round(rawInterval)))
      : current.login_slide_interval || 5;

    db.prepare(`
      UPDATE app_settings
      SET login_left_mode = ?, login_slide_interval = ?, login_shadow_style = ?, updated_at = datetime('now')
      WHERE id = 1
    `).run(mode, intervalSec, shadowStyle);

    const appSettings = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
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

authAndAdminRouter.put('/settings/login-slides/reorder', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  try {
    const orderedIds = Array.isArray(req.body?.ordered_ids)
      ? req.body.ordered_ids.map((v: unknown) => Number(v)).filter((v: number) => Number.isInteger(v) && v > 0)
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'Daftar urutan slide tidak valid.' });
      return;
    }

    const updateStmt = db.prepare(`UPDATE login_slides SET sort_order = ?, updated_at = datetime('now') WHERE id = ?`);
    const tx = db.transaction(() => {
      orderedIds.forEach((id: number, idx: number) => {
        updateStmt.run(idx + 1, id);
      });
    });
    tx();

    logActivity(req, req.user!, 'REORDER_LOGIN_SLIDES', 'login_slides', 'Memperbarui urutan foto slide halaman login.', null);
    res.json({ slides: getAllLoginSlides() });
  } catch (err) {
    console.error('Reorder login slides error:', err);
    res.status(500).json({ error: 'Gagal mengubah urutan slide.' });
  }
});

authAndAdminRouter.post('/settings/login-slides', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  slideUpload.single('image')(req, res, (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah file foto slide.';
      res.status(400).json({ error: msg });
      return;
    }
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
      const targetPath = path.resolve(SLIDES_UPLOAD_DIR, fileName);
      if (!targetPath.startsWith(SLIDES_UPLOAD_DIR + path.sep)) {
        res.status(400).json({ error: 'Lokasi penyimpanan foto slide tidak valid.' });
        return;
      }

      fs.writeFileSync(targetPath, req.file.buffer);
      const imageUrl = `/api/public/slides/${fileName}`;

      const maxOrderRow = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM login_slides`).get() as {
        max_order: number;
      };
      const nextOrder = maxOrderRow.max_order + 1;

      const result = db
        .prepare(`
          INSERT INTO login_slides (title, caption, image_url, file_path, sort_order, is_active)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(title, caption, imageUrl, fileName, nextOrder, isActive);

      const slide = db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(result.lastInsertRowid) as LoginSlide;
      logActivity(req, req.user!, 'CREATE_LOGIN_SLIDE', 'login_slides', `Menambahkan foto slide login "${title}".`, slide.id);
      res.status(201).json({ slide, slides: getAllLoginSlides() });
    } catch (err) {
      console.error('Create login slide error:', err);
      res.status(500).json({ error: 'Gagal menambahkan foto slide login.' });
    }
  });
});

authAndAdminRouter.put('/settings/login-slides/:id', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  slideUpload.single('image')(req, res, (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah foto pengganti.';
      res.status(400).json({ error: msg });
      return;
    }
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(id) as LoginSlide | undefined;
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
        const targetPath = path.resolve(SLIDES_UPLOAD_DIR, fileName);
        if (!targetPath.startsWith(SLIDES_UPLOAD_DIR + path.sep)) {
          res.status(400).json({ error: 'Lokasi penyimpanan foto slide tidak valid.' });
          return;
        }
        fs.writeFileSync(targetPath, req.file.buffer);
        safeUnlinkSlide(existing.file_path);
        nextImageUrl = `/api/public/slides/${fileName}`;
        nextFilePath = fileName;
      }

      db.prepare(`
        UPDATE login_slides
        SET title = ?, caption = ?, image_url = ?, file_path = ?, is_active = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(title, caption, nextImageUrl, nextFilePath, isActive, id);

      const slide = db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(id) as LoginSlide;
      logActivity(req, req.user!, 'UPDATE_LOGIN_SLIDE', 'login_slides', `Memperbarui foto slide login "${title}".`, id);
      res.json({ slide, slides: getAllLoginSlides() });
    } catch (err) {
      console.error('Update login slide error:', err);
      res.status(500).json({ error: 'Gagal memperbarui foto slide login.' });
    }
  });
});

authAndAdminRouter.delete('/settings/login-slides/:id', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(id) as LoginSlide | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Foto slide tidak ditemukan.' });
      return;
    }

    db.prepare(`DELETE FROM login_slides WHERE id = ?`).run(id);
    safeUnlinkSlide(existing.file_path);
    logActivity(req, req.user!, 'DELETE_LOGIN_SLIDE', 'login_slides', `Menghapus foto slide login "${existing.title}".`, id);
    res.json({ ok: true, slides: getAllLoginSlides() });
  } catch (err) {
    console.error('Delete login slide error:', err);
    res.status(500).json({ error: 'Gagal menghapus foto slide login.' });
  }
});

// ======================== CATEGORIES ========================
authAndAdminRouter.get('/categories', requireAuth, (_req, res) => {
  try {
    const categories = db
      .prepare(`SELECT * FROM letter_categories ORDER BY name ASC`)
      .all();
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
  (req: AuthedRequest, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      const rawCode = String(req.body?.code || '').trim();
      const classificationCode = String(req.body?.classification_code || '').trim();
      const description = String(req.body?.description || '').trim();

      if (!name) {
        res.status(400).json({ error: 'Nama kategori wajib diisi.' });
        return;
      }

      const dupName = db
        .prepare(`SELECT 1 FROM letter_categories WHERE lower(name) = lower(?)`)
        .get(name);
      if (dupName) {
        res.status(409).json({ error: 'Kategori dengan nama tersebut sudah ada.' });
        return;
      }

      const code =
        rawCode ||
        `CAT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const result = db
        .prepare(`
          INSERT INTO letter_categories (code, name, classification_code, description, is_active)
          VALUES (?, ?, ?, ?, 1)
        `)
        .run(code, name, classificationCode, description);

      const category = db.prepare(`SELECT * FROM letter_categories WHERE id = ?`).get(result.lastInsertRowid);
      logActivity(req, req.user!, 'CREATE_CATEGORY', 'system_settings', `Menambah kategori surat ${name}.`, Number(result.lastInsertRowid));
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
  (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT code FROM letter_categories WHERE id = ?`).get(id) as
        | { code: string }
        | undefined;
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

      const dupName = db
        .prepare(`SELECT 1 FROM letter_categories WHERE lower(name) = lower(?) AND id != ?`)
        .get(name, id);
      if (dupName) {
        res.status(409).json({ error: 'Kategori dengan nama tersebut sudah ada.' });
        return;
      }

      db.prepare(`
        UPDATE letter_categories
        SET code = ?, name = ?, classification_code = ?, description = ?, is_active = ?
        WHERE id = ?
      `).run(code, name, classificationCode, description, isActive, id);

      const category = db.prepare(`SELECT * FROM letter_categories WHERE id = ?`).get(id);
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
  (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const cat = db.prepare(`SELECT * FROM letter_categories WHERE id = ?`).get(id) as
        | { id: number; code: string; name: string }
        | undefined;
      if (!cat) {
        res.status(404).json({ error: 'Kategori tidak ditemukan.' });
        return;
      }
      db.prepare(`DELETE FROM letter_categories WHERE id = ?`).run(id);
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
  (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const moduleFilter = String(req.query.module || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(req.query.page_size) || 20));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (q) {
        conditions.push(`(user_name LIKE ? OR action LIKE ? OR description LIKE ?)`);
        const like = `%${q}%`;
        params.push(like, like, like);
      }
      if (moduleFilter && moduleFilter !== 'all') {
        conditions.push(`module = ?`);
        params.push(moduleFilter);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM activity_logs ${whereClause}`)
        .get(...params) as { cnt: number };

      const items = db
        .prepare(`
          SELECT * FROM activity_logs
          ${whereClause}
          ORDER BY created_at DESC, id DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, pageSize, offset);

      res.json({
        items,
        total: totalRow.cnt,
        page,
        page_size: pageSize,
      });
    } catch (err) {
      console.error('Activity logs error:', err);
      res.status(500).json({ error: 'Gagal memuat riwayat aktivitas.' });
    }
  }
);

// ======================== BACKUP & RESTORE (SUPER ADMIN) ========================
authAndAdminRouter.get('/system/backup', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  try {
    const snapshot = {
      exported_at: new Date().toISOString(),
      schema_version: 1,
      app: 'E-SIDARA SMPN 1 Sukamara',
      tables: {
        school_settings: db.prepare(`SELECT * FROM school_settings`).all(),
        app_settings: db.prepare(`SELECT * FROM app_settings`).all(),
        login_slides: db.prepare(`SELECT * FROM login_slides`).all(),
        letter_categories: db.prepare(`SELECT * FROM letter_categories`).all(),
        incoming_letters: db.prepare(`SELECT * FROM incoming_letters`).all(),
        outgoing_letters: db.prepare(`SELECT * FROM outgoing_letters`).all(),
        letter_agendas: db.prepare(`SELECT * FROM letter_agendas`).all(),
        document_archives: db.prepare(`SELECT * FROM document_archives`).all(),
        role_permissions: db.prepare(`SELECT * FROM role_permissions`).all(),
      },
    };

    logActivity(req, req.user!, 'BACKUP_DB', 'system_settings', 'Mengunduh file backup database E-SIDARA (JSON).', null);
    res.setHeader('Content-Disposition', `attachment; filename="backup-esidara-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(snapshot);
  } catch (err) {
    console.error('Backup error:', err);
    res.status(500).json({ error: 'Gagal membuat backup database.' });
  }
});

authAndAdminRouter.post('/system/restore', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
  try {
    const backup = req.body;
    if (!backup || backup.schema_version !== 1 || !backup.tables) {
      res.status(400).json({ error: 'Format file backup tidak valid.' });
      return;
    }

    const tables = backup.tables;
    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM document_archives`).run();
      db.prepare(`DELETE FROM letter_agendas`).run();
      db.prepare(`DELETE FROM incoming_letters`).run();
      db.prepare(`DELETE FROM outgoing_letters`).run();

      if (Array.isArray(tables.letter_categories) && tables.letter_categories.length > 0) {
        db.prepare(`DELETE FROM letter_categories`).run();
        const ins = db.prepare(`
          INSERT INTO letter_categories (id, code, name, classification_code, description, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const c of tables.letter_categories) {
          ins.run(c.id, c.code, c.name, c.classification_code ?? '', c.description ?? '', c.is_active ?? 1, c.created_at ?? new Date().toISOString());
        }
      }

      if (Array.isArray(tables.school_settings) && tables.school_settings[0]) {
        const s = tables.school_settings[0];
        db.prepare(`
          UPDATE school_settings SET
            school_name = ?, npsn = ?, address = ?, village = ?, district = ?,
            regency = ?, province = ?, postal_code = ?, phone = ?, email = ?,
            website = ?, principal_name = ?, principal_nip = ?, updated_at = datetime('now')
          WHERE id = 1
        `).run(
          s.school_name, s.npsn, s.address, s.village, s.district,
          s.regency, s.province, s.postal_code, s.phone, s.email,
          s.website ?? '', s.principal_name, s.principal_nip
        );
      }

      if (Array.isArray(tables.incoming_letters)) {
        const ins = db.prepare(`
          INSERT INTO incoming_letters (
            id, letter_number, agenda_number, letter_date, received_date, sender, subject,
            category_id, disposition, priority, status, notes, file_path, file_name, file_mime, file_size,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of tables.incoming_letters) {
          ins.run(
            r.id, r.letter_number, r.agenda_number, r.letter_date, r.received_date, r.sender, r.subject,
            r.category_id ?? null, r.disposition ?? '', r.priority ?? 'biasa', r.status ?? 'diterima', r.notes ?? '',
            r.file_path ? path.basename(String(r.file_path)) : null,
            r.file_name ? path.basename(String(r.file_name)) : null,
            r.file_mime ?? null, r.file_size ?? null,
            req.user!.id, r.created_at ?? new Date().toISOString(), r.updated_at ?? new Date().toISOString()
          );
        }
      }

      if (Array.isArray(tables.outgoing_letters)) {
        const ins = db.prepare(`
          INSERT INTO outgoing_letters (
            id, letter_number, agenda_number, letter_date, recipient, subject,
            category_id, signer_name, priority, status, notes, file_path, file_name, file_mime, file_size,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of tables.outgoing_letters) {
          ins.run(
            r.id, r.letter_number, r.agenda_number, r.letter_date, r.recipient, r.subject,
            r.category_id ?? null, r.signer_name ?? '', r.priority ?? 'biasa', r.status ?? 'terkirim', r.notes ?? '',
            r.file_path ? path.basename(String(r.file_path)) : null,
            r.file_name ? path.basename(String(r.file_name)) : null,
            r.file_mime ?? null, r.file_size ?? null,
            req.user!.id, r.created_at ?? new Date().toISOString(), r.updated_at ?? new Date().toISOString()
          );
        }
      }

      if (Array.isArray(tables.letter_agendas)) {
        const ins = db.prepare(`
          INSERT INTO letter_agendas (
            id, letter_type, letter_id, agenda_number, letter_number, recorded_date, letter_date,
            party, subject, category_id, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of tables.letter_agendas) {
          ins.run(
            r.id, r.letter_type, r.letter_id, r.agenda_number, r.letter_number, r.recorded_date, r.letter_date,
            r.party, r.subject, r.category_id ?? null, req.user!.id, r.created_at ?? new Date().toISOString()
          );
        }
      }

      if (Array.isArray(tables.document_archives)) {
        const ins = db.prepare(`
          INSERT INTO document_archives (
            id, archive_code, letter_type, letter_id, category_id, classification_code,
            cabinet_location, shelf_location, folder_box, retention_years,
            file_path, file_name, file_mime, file_size, notes, archived_by, archived_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of tables.document_archives) {
          ins.run(
            r.id, r.archive_code, r.letter_type, r.letter_id, r.category_id ?? null, r.classification_code ?? '',
            r.cabinet_location ?? 'Lemari A', r.shelf_location ?? 'Rak 1', r.folder_box ?? 'Ordner 01',
            r.retention_years ?? 5,
            r.file_path ? path.basename(String(r.file_path)) : null,
            r.file_name ? path.basename(String(r.file_name)) : null,
            r.file_mime ?? null, r.file_size ?? null,
            r.notes ?? '', req.user!.id, r.archived_at ?? new Date().toISOString(), r.updated_at ?? new Date().toISOString()
          );
        }
      }

      if (Array.isArray(tables.login_slides) && tables.login_slides.length > 0) {
        db.prepare(`DELETE FROM login_slides`).run();
        const ins = db.prepare(`
          INSERT INTO login_slides (id, title, caption, image_url, file_path, sort_order, is_active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const sl of tables.login_slides) {
          const safeFilePath = sl.file_path ? path.basename(String(sl.file_path)) : null;
          const imgUrl = String(sl.image_url || '');
          const safeUrl =
            imgUrl.startsWith('/api/public/slides/') || imgUrl.startsWith('/src/assets/images/')
              ? imgUrl
              : '/src/assets/images/slide_gedung_sekolah_1796955175775.jpg';
          ins.run(
            sl.id,
            String(sl.title || 'Slide Login'),
            String(sl.caption || ''),
            safeUrl,
            safeFilePath,
            Number(sl.sort_order ?? 0),
            sl.is_active ? 1 : 0,
            sl.created_at ?? new Date().toISOString(),
            sl.updated_at ?? new Date().toISOString()
          );
        }
      }
    });

    tx();
    logActivity(req, req.user!, 'RESTORE_DB', 'system_settings', 'Memulihkan database E-SIDARA dari file backup JSON.', null);
    res.json({ ok: true, message: 'Pemulihan database berhasil dilakukan.' });
  } catch (err) {
    console.error('Restore error:', err);
    res.status(500).json({ error: 'Gagal memulihkan database. Pastikan format file backup benar.' });
  }
});
