import path from 'path';
import {
  db,
  formatSequencePattern,
  generateArchiveCode as sqliteGenerateArchiveCode,
  generateNextIncomingAgenda as sqliteGenerateNextIncomingAgenda,
  generateNextOutgoingNumbers as sqliteGenerateNextOutgoingNumbers,
} from './db.ts';
import { getSupabaseAdmin } from './supabase.ts';
import type {
  ActivityLog,
  AppSettings,
  LetterCategory,
  LoginSlide,
  MenuKey,
  PermissionMatrixEntry,
  RoleCode,
  RoleRecord,
  SchoolSettings,
  UserProfile,
} from '../src/types/esidara.ts';

type PermissionMap = Record<
  MenuKey,
  { view: boolean; create: boolean; edit: boolean; delete: boolean; print: boolean; download: boolean }
>;

function nowIso(): string {
  return new Date().toISOString();
}

function throwIfSbError(
  error: { message?: string; code?: string; details?: string; hint?: string } | null,
  fallback: string
): void {
  if (!error) return;
  if (error.code === '23505') {
    throw new Error('UNIQUE constraint failed');
  }
  const detail = [error.message, error.details, error.hint, error.code].filter(Boolean).join(' — ');
  throw new Error(detail || fallback);
}

// =============================================================================
// AUTH, PROFILES & ROLES
// =============================================================================

export async function hasPrimarySuperAdmin(): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('profiles')
      .select('id')
      .eq('is_primary_super_admin', 1)
      .limit(1);
    throwIfSbError(error, 'Gagal memeriksa akun Super Admin.');
    return (data?.length ?? 0) > 0;
  }
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM profiles WHERE is_primary_super_admin = 1`)
    .get() as { cnt: number };
  return row.cnt > 0;
}

export async function getUserProfileById(id: number): Promise<UserProfile | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: p, error } = await sb
      .from('profiles')
      .select(
        'id, email, full_name, nip, position, phone, role_id, is_active, is_primary_super_admin, last_login_at, created_at, updated_at'
      )
      .eq('id', id)
      .maybeSingle();
    throwIfSbError(error, 'Gagal mengambil profil pengguna.');
    if (!p) return null;
    const { data: role } = await sb.from('roles').select('code, name').eq('id', p.role_id).maybeSingle();
    return {
      ...p,
      role_code: (role?.code || 'viewer') as RoleCode,
      role_name: role?.name || 'Viewer',
    } as UserProfile;
  }

  const row = db
    .prepare(`
      SELECT
        p.id, p.email, p.full_name, p.nip, p.position, p.phone,
        p.role_id, r.code AS role_code, r.name AS role_name,
        p.is_active, p.is_primary_super_admin, p.last_login_at,
        p.created_at, p.updated_at
      FROM profiles p
      INNER JOIN roles r ON r.id = p.role_id
      WHERE p.id = ?
    `)
    .get(id) as UserProfile | undefined;
  return row ?? null;
}

export async function getUserAccountByEmail(
  email: string
): Promise<{ id: number; password_hash: string; is_active: number } | null> {
  const normalized = email.trim().toLowerCase();
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('profiles')
      .select('id, password_hash, is_active')
      .ilike('email', normalized)
      .maybeSingle();
    throwIfSbError(error, 'Gagal memeriksa akun pengguna.');
    return (data as { id: number; password_hash: string; is_active: number } | null) ?? null;
  }

  const row = db
    .prepare(`SELECT id, password_hash, is_active FROM profiles WHERE lower(email) = ?`)
    .get(normalized) as { id: number; password_hash: string; is_active: number } | undefined;
  return row ?? null;
}

export async function getRoleByCode(code: RoleCode): Promise<{ id: number; code: RoleCode; name: string } | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('roles').select('id, code, name').eq('code', code).maybeSingle();
    throwIfSbError(error, 'Gagal mengambil data role.');
    return (data as { id: number; code: RoleCode; name: string } | null) ?? null;
  }
  const row = db.prepare(`SELECT id, code, name FROM roles WHERE code = ?`).get(code) as
    | { id: number; code: RoleCode; name: string }
    | undefined;
  return row ?? null;
}

export async function getRoleById(id: number): Promise<{ id: number; code: RoleCode; name: string } | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('roles').select('id, code, name').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal mengambil data role.');
    return (data as { id: number; code: RoleCode; name: string } | null) ?? null;
  }
  const row = db.prepare(`SELECT id, code, name FROM roles WHERE id = ?`).get(id) as
    | { id: number; code: RoleCode; name: string }
    | undefined;
  return row ?? null;
}

export async function getRolePermissionMap(roleId: number): Promise<PermissionMap> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [{ data: perms, error: pErr }, { data: rpRows, error: rpErr }] = await Promise.all([
      sb.from('permissions').select('id, menu_key, sort_order').order('sort_order', { ascending: true }),
      sb.from('role_permissions').select('*').eq('role_id', roleId),
    ]);
    throwIfSbError(pErr, 'Gagal mengambil daftar hak akses.');
    throwIfSbError(rpErr, 'Gagal mengambil matriks hak akses role.');

    const rpMap = new Map((rpRows || []).map((r) => [Number(r.permission_id), r]));
    const map: Record<
      string,
      { view: boolean; create: boolean; edit: boolean; delete: boolean; print: boolean; download: boolean }
    > = {};
    for (const perm of perms || []) {
      const rp = rpMap.get(Number(perm.id));
      map[String(perm.menu_key)] = {
        view: Boolean(rp?.can_view),
        create: Boolean(rp?.can_create),
        edit: Boolean(rp?.can_edit),
        delete: Boolean(rp?.can_delete),
        print: Boolean(rp?.can_print),
        download: Boolean(rp?.can_download),
      };
    }
    return map as PermissionMap;
  }

  const rows = db
    .prepare(`
      SELECT
        perm.menu_key,
        rp.can_view, rp.can_create, rp.can_edit,
        rp.can_delete, rp.can_print, rp.can_download
      FROM permissions perm
      LEFT JOIN role_permissions rp
        ON rp.permission_id = perm.id AND rp.role_id = ?
      ORDER BY perm.sort_order ASC
    `)
    .all(roleId) as Array<{
      menu_key: MenuKey;
      can_view: number | null;
      can_create: number | null;
      can_edit: number | null;
      can_delete: number | null;
      can_print: number | null;
      can_download: number | null;
    }>;

  const map: Record<
    string,
    { view: boolean; create: boolean; edit: boolean; delete: boolean; print: boolean; download: boolean }
  > = {};
  for (const row of rows) {
    map[row.menu_key] = {
      view: Boolean(row.can_view),
      create: Boolean(row.can_create),
      edit: Boolean(row.can_edit),
      delete: Boolean(row.can_delete),
      print: Boolean(row.can_print),
      download: Boolean(row.can_download),
    };
  }
  return map as PermissionMap;
}

export async function createPrimarySuperAdmin(input: {
  email: string;
  full_name: string;
  nip: string;
  position: string;
  password_hash: string;
  role_id: number;
  touchLogin?: boolean;
}): Promise<number> {
  const sb = getSupabaseAdmin();
  if (sb) {
    if (await hasPrimarySuperAdmin()) {
      throw new Error('ALREADY_CLAIMED');
    }
    const { data, error } = await sb
      .from('profiles')
      .insert({
        email: input.email.toLowerCase(),
        full_name: input.full_name,
        nip: input.nip,
        position: input.position,
        phone: '',
        password_hash: input.password_hash,
        role_id: input.role_id,
        is_active: 1,
        is_primary_super_admin: 1,
        last_login_at: input.touchLogin ? nowIso() : null,
      })
      .select('id')
      .single();
    throwIfSbError(error, 'Gagal membuat akun Super Admin Utama.');
    return Number(data!.id);
  }

  return db.transaction(() => {
    const existing = db
      .prepare(`SELECT COUNT(*) AS cnt FROM profiles WHERE is_primary_super_admin = 1`)
      .get() as { cnt: number };
    if (existing.cnt > 0) {
      throw new Error('ALREADY_CLAIMED');
    }
    const resInsert = db
      .prepare(`
        INSERT INTO profiles (
          email, full_name, nip, position, phone, password_hash, role_id, is_active, is_primary_super_admin, last_login_at
        ) VALUES (?, ?, ?, ?, '', ?, ?, 1, 1, ?)
      `)
      .run(
        input.email.toLowerCase(),
        input.full_name,
        input.nip,
        input.position,
        input.password_hash,
        input.role_id,
        input.touchLogin ? nowIso() : null
      );
    return Number(resInsert.lastInsertRowid);
  })();
}

export async function touchLastLogin(userId: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('profiles').update({ last_login_at: nowIso() }).eq('id', userId);
    return;
  }
  db.prepare(`UPDATE profiles SET last_login_at = datetime('now') WHERE id = ?`).run(userId);
}

export async function updateOwnProfile(
  userId: number,
  input: { full_name: string; nip: string; position: string; phone: string }
): Promise<UserProfile> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('profiles')
      .update({
        full_name: input.full_name,
        nip: input.nip,
        position: input.position,
        phone: input.phone,
        updated_at: nowIso(),
      })
      .eq('id', userId);
    throwIfSbError(error, 'Gagal memperbarui profil.');
    return (await getUserProfileById(userId))!;
  }

  db.prepare(`
    UPDATE profiles
    SET full_name = ?, nip = ?, position = ?, phone = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(input.full_name, input.nip, input.position, input.phone, userId);
  return (await getUserProfileById(userId))!;
}

export async function getPasswordHashById(userId: number): Promise<string | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('profiles')
      .select('password_hash')
      .eq('id', userId)
      .maybeSingle();
    throwIfSbError(error, 'Gagal memverifikasi password.');
    return data?.password_hash ?? null;
  }
  const row = db.prepare(`SELECT password_hash FROM profiles WHERE id = ?`).get(userId) as
    | { password_hash: string }
    | undefined;
  return row?.password_hash ?? null;
}

export async function updatePasswordHash(userId: number, passwordHash: string): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('profiles')
      .update({ password_hash: passwordHash, updated_at: nowIso() })
      .eq('id', userId);
    throwIfSbError(error, 'Gagal memperbarui password.');
    return;
  }
  db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    passwordHash,
    userId
  );
}

export async function listUsers(): Promise<UserProfile[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [{ data: users, error: uErr }, { data: roles, error: rErr }] = await Promise.all([
      sb
        .from('profiles')
        .select(
          'id, email, full_name, nip, position, phone, role_id, is_active, is_primary_super_admin, last_login_at, created_at, updated_at'
        )
        .order('is_primary_super_admin', { ascending: false })
        .order('created_at', { ascending: true }),
      sb.from('roles').select('id, code, name'),
    ]);
    throwIfSbError(uErr, 'Gagal mengambil daftar pengguna.');
    throwIfSbError(rErr, 'Gagal mengambil daftar role.');
    const roleMap = new Map((roles || []).map((r) => [Number(r.id), r]));
    return (users || []).map((u) => {
      const r = roleMap.get(Number(u.role_id));
      return {
        ...u,
        role_code: (r?.code || 'viewer') as RoleCode,
        role_name: r?.name || 'Viewer',
      } as UserProfile;
    });
  }

  return db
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
    .all() as UserProfile[];
}

export async function isEmailTaken(email: string, excludeId?: number): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const sb = getSupabaseAdmin();
  if (sb) {
    let q = sb.from('profiles').select('id').ilike('email', normalized);
    if (excludeId !== undefined) q = q.neq('id', excludeId);
    const { data, error } = await q.limit(1);
    throwIfSbError(error, 'Gagal memeriksa duplikasi email.');
    return (data || []).length > 0;
  }

  const row =
    excludeId !== undefined
      ? db.prepare(`SELECT 1 FROM profiles WHERE lower(email) = ? AND id != ?`).get(normalized, excludeId)
      : db.prepare(`SELECT 1 FROM profiles WHERE lower(email) = ?`).get(normalized);
  return Boolean(row);
}

export async function createUser(input: {
  email: string;
  full_name: string;
  nip: string;
  position: string;
  phone: string;
  password_hash: string;
  role_id: number;
  is_active: number;
}): Promise<UserProfile> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('profiles')
      .insert({
        ...input,
        email: input.email.toLowerCase(),
        is_primary_super_admin: 0,
      })
      .select('id')
      .single();
    throwIfSbError(error, 'Gagal menambahkan pengguna.');
    return (await getUserProfileById(Number(data!.id)))!;
  }

  const result = db
    .prepare(`
      INSERT INTO profiles (email, full_name, nip, position, phone, password_hash, role_id, is_active, is_primary_super_admin)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .run(
      input.email.toLowerCase(),
      input.full_name,
      input.nip,
      input.position,
      input.phone,
      input.password_hash,
      input.role_id,
      input.is_active
    );
  return (await getUserProfileById(Number(result.lastInsertRowid)))!;
}

export async function updateUser(
  id: number,
  input: {
    email: string;
    full_name: string;
    nip: string;
    position: string;
    phone: string;
    role_id: number;
    is_active: number;
  }
): Promise<UserProfile> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('profiles')
      .update({
        ...input,
        email: input.email.toLowerCase(),
        updated_at: nowIso(),
      })
      .eq('id', id);
    throwIfSbError(error, 'Gagal memperbarui data pengguna.');
    return (await getUserProfileById(id))!;
  }

  db.prepare(`
    UPDATE profiles
    SET email = ?, full_name = ?, nip = ?, position = ?, phone = ?, role_id = ?, is_active = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    input.email.toLowerCase(),
    input.full_name,
    input.nip,
    input.position,
    input.phone,
    input.role_id,
    input.is_active,
    id
  );
  return (await getUserProfileById(id))!;
}

export async function deleteUser(id: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('profiles').delete().eq('id', id);
    throwIfSbError(error, 'Gagal menghapus pengguna.');
    return;
  }
  db.prepare(`DELETE FROM profiles WHERE id = ?`).run(id);
}

export async function listRolesWithPermissions(): Promise<RoleRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [{ data: roles, error: rErr }, { data: perms, error: pErr }, { data: rps, error: rpErr }] =
      await Promise.all([
        sb.from('roles').select('*').order('id', { ascending: true }),
        sb.from('permissions').select('*').order('sort_order', { ascending: true }),
        sb.from('role_permissions').select('*'),
      ]);
    throwIfSbError(rErr, 'Gagal memuat role.');
    throwIfSbError(pErr, 'Gagal memuat daftar menu.');
    throwIfSbError(rpErr, 'Gagal memuat matriks hak akses.');

    const rpLookup = new Map<string, Record<string, unknown>>();
    for (const rp of rps || []) {
      rpLookup.set(`${rp.role_id}:${rp.permission_id}`, rp);
    }

    return (roles || []).map((role) => ({
      id: Number(role.id),
      code: role.code as RoleCode,
      name: String(role.name),
      description: String(role.description || ''),
      is_system: Number(role.is_system ?? 1),
      permissions: (perms || []).map((perm): PermissionMatrixEntry => {
        const rp = rpLookup.get(`${role.id}:${perm.id}`);
        return {
          permission_id: Number(perm.id),
          menu_key: perm.menu_key as MenuKey,
          menu_label: String(perm.menu_label),
          can_view: Boolean(rp?.can_view),
          can_create: Boolean(rp?.can_create),
          can_edit: Boolean(rp?.can_edit),
          can_delete: Boolean(rp?.can_delete),
          can_print: Boolean(rp?.can_print),
          can_download: Boolean(rp?.can_download),
        };
      }),
    }));
  }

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

  return roles.map((role) => ({
    ...role,
    permissions: (permsStmt.all(role.id) as Array<Record<string, unknown>>).map((row) => ({
      permission_id: Number(row.permission_id),
      menu_key: String(row.menu_key) as MenuKey,
      menu_label: String(row.menu_label),
      can_view: Boolean(row.can_view),
      can_create: Boolean(row.can_create),
      can_edit: Boolean(row.can_edit),
      can_delete: Boolean(row.can_delete),
      can_print: Boolean(row.can_print),
      can_download: Boolean(row.can_download),
    })),
  }));
}

export async function updateRolePermissions(
  roleId: number,
  roleCode: RoleCode,
  matrix: Array<{
    permission_id: number;
    can_view?: boolean;
    can_create?: boolean;
    can_edit?: boolean;
    can_delete?: boolean;
    can_print?: boolean;
    can_download?: boolean;
  }>
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: perms, error: pErr } = await sb.from('permissions').select('id, menu_key');
    throwIfSbError(pErr, 'Gagal memuat daftar menu.');
    const permKeyMap = new Map((perms || []).map((p) => [Number(p.id), String(p.menu_key)]));

    const rowsToUpsert: Array<Record<string, unknown>> = [];
    for (const item of matrix) {
      const permId = Number(item.permission_id);
      const menuKey = permKeyMap.get(permId);
      if (!permId || !menuKey) continue;

      const isLoginSlides = menuKey === 'login_slides';
      const forceFull =
        roleCode === 'super_admin' &&
        (menuKey === 'users' || menuKey === 'dashboard' || menuKey === 'system_settings' || isLoginSlides);
      const forceDisabled = roleCode !== 'super_admin' && isLoginSlides;

      rowsToUpsert.push({
        role_id: roleId,
        permission_id: permId,
        can_view: forceDisabled ? 0 : forceFull ? 1 : item.can_view ? 1 : 0,
        can_create: forceDisabled ? 0 : forceFull ? 1 : item.can_create ? 1 : 0,
        can_edit: forceDisabled ? 0 : forceFull ? 1 : item.can_edit ? 1 : 0,
        can_delete: forceDisabled ? 0 : forceFull ? 1 : item.can_delete ? 1 : 0,
        can_print: forceDisabled ? 0 : forceFull ? 1 : item.can_print ? 1 : 0,
        can_download: forceDisabled ? 0 : forceFull ? 1 : item.can_download ? 1 : 0,
      });
    }

    if (rowsToUpsert.length > 0) {
      const { error } = await sb
        .from('role_permissions')
        .upsert(rowsToUpsert, { onConflict: 'role_id,permission_id' });
      throwIfSbError(error, 'Gagal menyimpan matriks hak akses.');
    }
    return;
  }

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

  db.transaction(() => {
    for (const item of matrix) {
      const permId = Number(item.permission_id);
      if (!permId) continue;
      const permRow = db.prepare(`SELECT menu_key FROM permissions WHERE id = ?`).get(permId) as
        | { menu_key: string }
        | undefined;
      if (!permRow) continue;

      const isLoginSlides = permRow.menu_key === 'login_slides';
      const forceFull =
        roleCode === 'super_admin' &&
        (permRow.menu_key === 'users' ||
          permRow.menu_key === 'dashboard' ||
          permRow.menu_key === 'system_settings' ||
          isLoginSlides);
      const forceDisabled = roleCode !== 'super_admin' && isLoginSlides;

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
  })();
}

// =============================================================================
// SCHOOL, APP SETTINGS, LOGOS, LOGIN SLIDES & CATEGORIES
// =============================================================================

export async function getSchoolSettings(): Promise<SchoolSettings> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('school_settings').select('*').eq('id', 1).single();
    throwIfSbError(error, 'Gagal memuat identitas sekolah.');
    return data as SchoolSettings;
  }
  return db.prepare(`SELECT * FROM school_settings WHERE id = 1`).get() as SchoolSettings;
}

export async function updateSchoolSettings(
  fields: Omit<SchoolSettings, 'id' | 'updated_at'>
): Promise<SchoolSettings> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('school_settings')
      .update({ ...fields, updated_at: nowIso() })
      .eq('id', 1)
      .select('*')
      .single();
    throwIfSbError(error, 'Gagal menyimpan identitas sekolah.');
    return data as SchoolSettings;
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
  return db.prepare(`SELECT * FROM school_settings WHERE id = 1`).get() as SchoolSettings;
}

export async function getAppSettings(): Promise<AppSettings> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('app_settings').select('*').eq('id', 1).single();
    throwIfSbError(error, 'Gagal memuat pengaturan aplikasi.');
    return data as AppSettings;
  }
  return db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
}

export async function updateAppSettings(
  patch: Partial<Omit<AppSettings, 'id' | 'updated_at'>>
): Promise<AppSettings> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('app_settings')
      .update({ ...patch, updated_at: nowIso() })
      .eq('id', 1)
      .select('*')
      .single();
    throwIfSbError(error, 'Gagal menyimpan pengaturan sistem.');
    return data as AppSettings;
  }

  const current = db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
  const merged = { ...current, ...patch };
  db.prepare(`
    UPDATE app_settings SET
      app_name = ?,
      app_subtitle = ?,
      logo_kabupaten_url = ?,
      logo_kabupaten_size = ?,
      logo_kabupaten_position = ?,
      logo_school_url = ?,
      logo_school_size = ?,
      logo_school_position = ?,
      logo_app_url = ?,
      logo_app_size = ?,
      logo_app_position = ?,
      agenda_in_format = ?,
      agenda_out_format = ?,
      outgoing_number_format = ?,
      max_upload_mb = ?,
      allowed_mime_types = ?,
      login_left_mode = ?,
      login_slide_interval = ?,
      login_shadow_style = ?,
      updated_at = datetime('now')
    WHERE id = 1
  `).run(
    merged.app_name,
    merged.app_subtitle,
    merged.logo_kabupaten_url,
    merged.logo_kabupaten_size,
    merged.logo_kabupaten_position,
    merged.logo_school_url,
    merged.logo_school_size,
    merged.logo_school_position,
    merged.logo_app_url,
    merged.logo_app_size,
    merged.logo_app_position,
    merged.agenda_in_format,
    merged.agenda_out_format,
    merged.outgoing_number_format,
    merged.max_upload_mb,
    merged.allowed_mime_types,
    merged.login_left_mode,
    merged.login_slide_interval,
    merged.login_shadow_style
  );
  return db.prepare(`SELECT * FROM app_settings WHERE id = 1`).get() as AppSettings;
}

export async function listLoginSlides(activeOnly = false): Promise<LoginSlide[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    let q = sb.from('login_slides').select('*');
    if (activeOnly) q = q.eq('is_active', 1);
    const { data, error } = await q.order('sort_order', { ascending: true }).order('id', { ascending: true });
    throwIfSbError(error, 'Gagal memuat foto slide login.');
    return (data || []) as LoginSlide[];
  }
  const sql = activeOnly
    ? `SELECT * FROM login_slides WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
    : `SELECT * FROM login_slides ORDER BY sort_order ASC, id ASC`;
  return db.prepare(sql).all() as LoginSlide[];
}

export async function getLoginSlideById(id: number): Promise<LoginSlide | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('login_slides').select('*').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal memuat detail foto slide.');
    return (data as LoginSlide | null) ?? null;
  }
  const row = db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(id) as LoginSlide | undefined;
  return row ?? null;
}

export async function createLoginSlide(input: {
  title: string;
  caption: string;
  image_url: string;
  file_path: string;
  is_active: number;
}): Promise<LoginSlide> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: existing } = await sb
      .from('login_slides')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = (existing?.[0]?.sort_order ?? 0) + 1;
    const { data, error } = await sb
      .from('login_slides')
      .insert({ ...input, sort_order: nextOrder })
      .select('*')
      .single();
    throwIfSbError(error, 'Gagal menambahkan foto slide login.');
    return data as LoginSlide;
  }

  const maxOrderRow = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM login_slides`).get() as {
    max_order: number;
  };
  const result = db
    .prepare(`
      INSERT INTO login_slides (title, caption, image_url, file_path, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(input.title, input.caption, input.image_url, input.file_path, maxOrderRow.max_order + 1, input.is_active);
  return db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(result.lastInsertRowid) as LoginSlide;
}

export async function updateLoginSlide(
  id: number,
  input: {
    title: string;
    caption: string;
    image_url: string;
    file_path: string | null;
    is_active: number;
  }
): Promise<LoginSlide> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('login_slides')
      .update({ ...input, updated_at: nowIso() })
      .eq('id', id)
      .select('*')
      .single();
    throwIfSbError(error, 'Gagal memperbarui foto slide login.');
    return data as LoginSlide;
  }

  db.prepare(`
    UPDATE login_slides
    SET title = ?, caption = ?, image_url = ?, file_path = ?, is_active = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(input.title, input.caption, input.image_url, input.file_path, input.is_active, id);
  return db.prepare(`SELECT * FROM login_slides WHERE id = ?`).get(id) as LoginSlide;
}

export async function deleteLoginSlide(id: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('login_slides').delete().eq('id', id);
    throwIfSbError(error, 'Gagal menghapus foto slide login.');
    return;
  }
  db.prepare(`DELETE FROM login_slides WHERE id = ?`).run(id);
}

export async function reorderLoginSlides(orderedIds: number[]): Promise<LoginSlide[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    for (let idx = 0; idx < orderedIds.length; idx++) {
      const { error } = await sb
        .from('login_slides')
        .update({ sort_order: idx + 1, updated_at: nowIso() })
        .eq('id', orderedIds[idx]);
      throwIfSbError(error, 'Gagal mengubah urutan slide.');
    }
    return listLoginSlides(false);
  }

  const updateStmt = db.prepare(`UPDATE login_slides SET sort_order = ?, updated_at = datetime('now') WHERE id = ?`);
  db.transaction(() => {
    orderedIds.forEach((id, idx) => updateStmt.run(idx + 1, id));
  })();
  return listLoginSlides(false);
}

export async function listCategories(): Promise<LetterCategory[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('letter_categories').select('*').order('name', { ascending: true });
    throwIfSbError(error, 'Gagal memuat kategori surat.');
    return (data || []) as LetterCategory[];
  }
  return db.prepare(`SELECT * FROM letter_categories ORDER BY name ASC`).all() as LetterCategory[];
}

export async function getCategoryById(id: number): Promise<LetterCategory | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('letter_categories').select('*').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal mengambil kategori.');
    return (data as LetterCategory | null) ?? null;
  }
  const row = db.prepare(`SELECT * FROM letter_categories WHERE id = ?`).get(id) as LetterCategory | undefined;
  return row ?? null;
}

export async function isCategoryNameTaken(name: string, excludeId?: number): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (sb) {
    let q = sb.from('letter_categories').select('id').ilike('name', name.trim());
    if (excludeId !== undefined) q = q.neq('id', excludeId);
    const { data, error } = await q.limit(1);
    throwIfSbError(error, 'Gagal memeriksa kategori.');
    return (data || []).length > 0;
  }
  const row =
    excludeId !== undefined
      ? db.prepare(`SELECT 1 FROM letter_categories WHERE lower(name) = lower(?) AND id != ?`).get(name, excludeId)
      : db.prepare(`SELECT 1 FROM letter_categories WHERE lower(name) = lower(?)`).get(name);
  return Boolean(row);
}

export async function createCategory(input: {
  code: string;
  name: string;
  classification_code: string;
  description: string;
}): Promise<LetterCategory> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('letter_categories')
      .insert({ ...input, is_active: 1 })
      .select('*')
      .single();
    throwIfSbError(error, 'Gagal menambah kategori surat.');
    return data as LetterCategory;
  }
  const res = db
    .prepare(`
      INSERT INTO letter_categories (code, name, classification_code, description, is_active)
      VALUES (?, ?, ?, ?, 1)
    `)
    .run(input.code, input.name, input.classification_code, input.description);
  return db.prepare(`SELECT * FROM letter_categories WHERE id = ?`).get(res.lastInsertRowid) as LetterCategory;
}

export async function updateCategory(
  id: number,
  input: { code: string; name: string; classification_code: string; description: string; is_active: number }
): Promise<LetterCategory> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb
      .from('letter_categories')
      .update(input)
      .eq('id', id)
      .select('*')
      .single();
    throwIfSbError(error, 'Gagal memperbarui kategori surat.');
    return data as LetterCategory;
  }
  db.prepare(`
    UPDATE letter_categories
    SET code = ?, name = ?, classification_code = ?, description = ?, is_active = ?
    WHERE id = ?
  `).run(input.code, input.name, input.classification_code, input.description, input.is_active, id);
  return db.prepare(`SELECT * FROM letter_categories WHERE id = ?`).get(id) as LetterCategory;
}

export async function deleteCategory(id: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('letter_categories').delete().eq('id', id);
    throwIfSbError(error, 'Gagal menghapus kategori surat.');
    return;
  }
  db.prepare(`DELETE FROM letter_categories WHERE id = ?`).run(id);
}

// =============================================================================
// ACTIVITY LOGS & BACKUP/RESTORE
// =============================================================================

export async function insertActivityLog(entry: {
  user_id: number | null;
  user_name: string;
  user_role: string;
  action: string;
  module: string;
  entity_id: string | null;
  description: string;
  ip_address: string;
}): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.from('activity_logs').insert(entry);
    if (error) console.error('Supabase logActivity error:', error.message);
    return;
  }
  db.prepare(`
    INSERT INTO activity_logs (user_id, user_name, user_role, action, module, entity_id, description, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.user_id,
    entry.user_name,
    entry.user_role,
    entry.action,
    entry.module,
    entry.entity_id,
    entry.description,
    entry.ip_address
  );
}

export async function listActivityLogs(filters: {
  q: string;
  module: string;
  page: number;
  pageSize: number;
}): Promise<{ items: ActivityLog[]; total: number; page: number; page_size: number }> {
  const sb = getSupabaseAdmin();
  if (sb) {
    let qBuilder = sb.from('activity_logs').select('*').order('created_at', { ascending: false }).order('id', { ascending: false });
    if (filters.module && filters.module !== 'all') {
      qBuilder = qBuilder.eq('module', filters.module);
    }
    const { data, error } = await qBuilder.limit(1000);
    throwIfSbError(error, 'Gagal memuat riwayat aktivitas.');
    let rows = (data || []) as ActivityLog[];
    if (filters.q) {
      const needle = filters.q.toLowerCase();
      rows = rows.filter(
        (r) =>
          (r.user_name || '').toLowerCase().includes(needle) ||
          (r.action || '').toLowerCase().includes(needle) ||
          (r.description || '').toLowerCase().includes(needle)
      );
    }
    const total = rows.length;
    const offset = (filters.page - 1) * filters.pageSize;
    return {
      items: rows.slice(offset, offset + filters.pageSize),
      total,
      page: filters.page,
      page_size: filters.pageSize,
    };
  }

  const offset = (filters.page - 1) * filters.pageSize;
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.q) {
    conditions.push(`(user_name LIKE ? OR action LIKE ? OR description LIKE ?)`);
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  if (filters.module && filters.module !== 'all') {
    conditions.push(`module = ?`);
    params.push(filters.module);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS cnt FROM activity_logs ${whereClause}`).get(...params) as { cnt: number }).cnt;
  const items = db
    .prepare(`SELECT * FROM activity_logs ${whereClause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, filters.pageSize, offset) as ActivityLog[];
  return { items, total, page: filters.page, page_size: filters.pageSize };
}

export async function exportBackupSnapshot(): Promise<Record<string, unknown>> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [
      schoolRes,
      appRes,
      slidesRes,
      catsRes,
      inRes,
      outRes,
      agRes,
      arRes,
      rpRes,
    ] = await Promise.all([
      sb.from('school_settings').select('*'),
      sb.from('app_settings').select('*'),
      sb.from('login_slides').select('*'),
      sb.from('letter_categories').select('*'),
      sb.from('incoming_letters').select('*'),
      sb.from('outgoing_letters').select('*'),
      sb.from('letter_agendas').select('*'),
      sb.from('document_archives').select('*'),
      sb.from('role_permissions').select('*'),
    ]);
    return {
      exported_at: nowIso(),
      schema_version: 1,
      app: 'E-SIDARA SMPN 1 Sukamara',
      tables: {
        school_settings: schoolRes.data || [],
        app_settings: appRes.data || [],
        login_slides: slidesRes.data || [],
        letter_categories: catsRes.data || [],
        incoming_letters: inRes.data || [],
        outgoing_letters: outRes.data || [],
        letter_agendas: agRes.data || [],
        document_archives: arRes.data || [],
        role_permissions: rpRes.data || [],
      },
    };
  }

  return {
    exported_at: nowIso(),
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
}

export async function restoreBackupSnapshot(
  tables: Record<string, Array<Record<string, unknown>>>,
  actorId: number
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    // Delete dependent correspondence tables first
    await sb.from('document_archives').delete().gte('id', 0);
    await sb.from('letter_agendas').delete().gte('id', 0);
    await sb.from('incoming_letters').delete().gte('id', 0);
    await sb.from('outgoing_letters').delete().gte('id', 0);

    if (Array.isArray(tables.letter_categories) && tables.letter_categories.length > 0) {
      await sb.from('letter_categories').delete().gte('id', 0);
      const { error } = await sb.from('letter_categories').insert(
        tables.letter_categories.map((c) => ({
          id: c.id,
          code: String(c.code || ''),
          name: String(c.name || ''),
          classification_code: String(c.classification_code ?? ''),
          description: String(c.description ?? ''),
          is_active: c.is_active ? 1 : 0,
          created_at: c.created_at || nowIso(),
        }))
      );
      throwIfSbError(error, 'Gagal memulihkan kategori surat.');
    }

    if (Array.isArray(tables.school_settings) && tables.school_settings[0]) {
      const s = tables.school_settings[0];
      const { error } = await sb
        .from('school_settings')
        .update({
          school_name: String(s.school_name || ''),
          npsn: String(s.npsn || ''),
          address: String(s.address || ''),
          village: String(s.village || ''),
          district: String(s.district || ''),
          regency: String(s.regency || ''),
          province: String(s.province || ''),
          postal_code: String(s.postal_code || ''),
          phone: String(s.phone || ''),
          email: String(s.email || ''),
          website: String(s.website ?? ''),
          principal_name: String(s.principal_name || ''),
          principal_nip: String(s.principal_nip || ''),
          updated_at: nowIso(),
        })
        .eq('id', 1);
      throwIfSbError(error, 'Gagal memulihkan identitas sekolah.');
    }

    if (Array.isArray(tables.incoming_letters) && tables.incoming_letters.length > 0) {
      const { error } = await sb.from('incoming_letters').insert(
        tables.incoming_letters.map((r) => ({
          id: r.id,
          letter_number: String(r.letter_number || ''),
          agenda_number: String(r.agenda_number || ''),
          letter_date: String(r.letter_date || ''),
          received_date: String(r.received_date || ''),
          sender: String(r.sender || ''),
          subject: String(r.subject || ''),
          category_id: r.category_id ?? null,
          disposition: String(r.disposition ?? ''),
          priority: String(r.priority ?? 'biasa'),
          status: String(r.status ?? 'diterima'),
          notes: String(r.notes ?? ''),
          file_path: r.file_path ? path.basename(String(r.file_path)) : null,
          file_name: r.file_name ? path.basename(String(r.file_name)) : null,
          file_mime: r.file_mime ?? null,
          file_size: r.file_size ?? null,
          created_by: actorId,
          created_at: r.created_at || nowIso(),
          updated_at: r.updated_at || nowIso(),
        }))
      );
      throwIfSbError(error, 'Gagal memulihkan surat masuk.');
    }

    if (Array.isArray(tables.outgoing_letters) && tables.outgoing_letters.length > 0) {
      const { error } = await sb.from('outgoing_letters').insert(
        tables.outgoing_letters.map((r) => ({
          id: r.id,
          letter_number: String(r.letter_number || ''),
          agenda_number: String(r.agenda_number || ''),
          letter_date: String(r.letter_date || ''),
          recipient: String(r.recipient || ''),
          subject: String(r.subject || ''),
          category_id: r.category_id ?? null,
          signer_name: String(r.signer_name ?? ''),
          priority: String(r.priority ?? 'biasa'),
          status: String(r.status ?? 'terkirim'),
          notes: String(r.notes ?? ''),
          file_path: r.file_path ? path.basename(String(r.file_path)) : null,
          file_name: r.file_name ? path.basename(String(r.file_name)) : null,
          file_mime: r.file_mime ?? null,
          file_size: r.file_size ?? null,
          created_by: actorId,
          created_at: r.created_at || nowIso(),
          updated_at: r.updated_at || nowIso(),
        }))
      );
      throwIfSbError(error, 'Gagal memulihkan surat keluar.');
    }

    if (Array.isArray(tables.letter_agendas) && tables.letter_agendas.length > 0) {
      const { error } = await sb.from('letter_agendas').insert(
        tables.letter_agendas.map((r) => ({
          id: r.id,
          letter_type: r.letter_type,
          letter_id: r.letter_id,
          agenda_number: String(r.agenda_number || ''),
          letter_number: String(r.letter_number || ''),
          recorded_date: String(r.recorded_date || ''),
          letter_date: String(r.letter_date || ''),
          party: String(r.party || ''),
          subject: String(r.subject || ''),
          category_id: r.category_id ?? null,
          created_by: actorId,
          created_at: r.created_at || nowIso(),
        }))
      );
      throwIfSbError(error, 'Gagal memulihkan agenda persuratan.');
    }

    if (Array.isArray(tables.document_archives) && tables.document_archives.length > 0) {
      const { error } = await sb.from('document_archives').insert(
        tables.document_archives.map((r) => ({
          id: r.id,
          archive_code: String(r.archive_code || ''),
          letter_type: r.letter_type,
          letter_id: r.letter_id,
          category_id: r.category_id ?? null,
          classification_code: String(r.classification_code ?? ''),
          cabinet_location: String(r.cabinet_location ?? 'Lemari A'),
          shelf_location: String(r.shelf_location ?? 'Rak 1'),
          folder_box: String(r.folder_box ?? 'Ordner 01'),
          retention_years: Number(r.retention_years ?? 5),
          file_path: r.file_path ? path.basename(String(r.file_path)) : null,
          file_name: r.file_name ? path.basename(String(r.file_name)) : null,
          file_mime: r.file_mime ?? null,
          file_size: r.file_size ?? null,
          notes: String(r.notes ?? ''),
          archived_by: actorId,
          archived_at: r.archived_at || nowIso(),
          updated_at: r.updated_at || nowIso(),
        }))
      );
      throwIfSbError(error, 'Gagal memulihkan arsip dokumen.');
    }

    if (Array.isArray(tables.login_slides) && tables.login_slides.length > 0) {
      await sb.from('login_slides').delete().gte('id', 0);
      const { error } = await sb.from('login_slides').insert(
        tables.login_slides.map((sl) => {
          const imgUrl = String(sl.image_url || '');
          const safeUrl =
            imgUrl.startsWith('/api/public/slides/') || imgUrl.startsWith('/src/assets/images/')
              ? imgUrl
              : '/src/assets/images/slide_gedung_sekolah_1796955175775.jpg';
          return {
            id: sl.id,
            title: String(sl.title || 'Slide Login'),
            caption: String(sl.caption || ''),
            image_url: safeUrl,
            file_path: sl.file_path ? path.basename(String(sl.file_path)) : null,
            sort_order: Number(sl.sort_order ?? 0),
            is_active: sl.is_active ? 1 : 0,
            created_at: sl.created_at || nowIso(),
            updated_at: sl.updated_at || nowIso(),
          };
        })
      );
      throwIfSbError(error, 'Gagal memulihkan foto slide login.');
    }
    return;
  }

  db.transaction(() => {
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
        ins.run(c.id, c.code, c.name, c.classification_code ?? '', c.description ?? '', c.is_active ?? 1, c.created_at ?? nowIso());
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
          actorId, r.created_at ?? nowIso(), r.updated_at ?? nowIso()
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
          actorId, r.created_at ?? nowIso(), r.updated_at ?? nowIso()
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
          r.party, r.subject, r.category_id ?? null, actorId, r.created_at ?? nowIso()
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
          r.notes ?? '', actorId, r.archived_at ?? nowIso(), r.updated_at ?? nowIso()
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
          sl.file_path ? path.basename(String(sl.file_path)) : null,
          Number(sl.sort_order ?? 0),
          sl.is_active ? 1 : 0,
          sl.created_at ?? nowIso(),
          sl.updated_at ?? nowIso()
        );
      }
    }
  })();
}

// =============================================================================
// NUMBERING HELPERS (ASYNC FOR SUPABASE + SQLITE)
// =============================================================================

export async function nextIncomingAgendaNumber(dateStr: string): Promise<string> {
  const sb = getSupabaseAdmin();
  if (!sb) return sqliteGenerateNextIncomingAgenda(dateStr);

  const settings = await getAppSettings();
  const year = (dateStr || nowIso().slice(0, 10)).slice(0, 4);
  const { data, error } = await sb.from('incoming_letters').select('agenda_number, received_date');
  throwIfSbError(error, 'Gagal menghitung nomor agenda masuk.');

  const allRows = data || [];
  const existingSet = new Set(allRows.map((r) => String(r.agenda_number)));
  let seq = allRows.filter((r) => String(r.received_date || '').startsWith(year)).length + 1;
  let candidate = formatSequencePattern(settings.agenda_in_format, seq, dateStr);
  while (existingSet.has(candidate)) {
    seq += 1;
    candidate = formatSequencePattern(settings.agenda_in_format, seq, dateStr);
  }
  return candidate;
}

export async function nextOutgoingNumbers(
  dateStr: string,
  categoryCode = 'SMPN1'
): Promise<{ agendaNumber: string; letterNumber: string }> {
  const sb = getSupabaseAdmin();
  if (!sb) return sqliteGenerateNextOutgoingNumbers(dateStr, categoryCode);

  const settings = await getAppSettings();
  const year = (dateStr || nowIso().slice(0, 10)).slice(0, 4);
  const { data, error } = await sb.from('outgoing_letters').select('agenda_number, letter_number, letter_date');
  throwIfSbError(error, 'Gagal menghitung nomor surat keluar.');

  const allRows = data || [];
  const agendaSet = new Set(allRows.map((r) => String(r.agenda_number)));
  const letterSet = new Set(allRows.map((r) => String(r.letter_number)));
  let seq = allRows.filter((r) => String(r.letter_date || '').startsWith(year)).length + 1;
  let agendaNumber = formatSequencePattern(settings.agenda_out_format, seq, dateStr, categoryCode);
  let letterNumber = formatSequencePattern(settings.outgoing_number_format, seq, dateStr, categoryCode);

  while (agendaSet.has(agendaNumber) || letterSet.has(letterNumber)) {
    seq += 1;
    agendaNumber = formatSequencePattern(settings.agenda_out_format, seq, dateStr, categoryCode);
    letterNumber = formatSequencePattern(settings.outgoing_number_format, seq, dateStr, categoryCode);
  }
  return { agendaNumber, letterNumber };
}

async function nextArchiveCode(
  letterType: 'incoming' | 'outgoing',
  letterId: number,
  dateStr: string
): Promise<string> {
  const sb = getSupabaseAdmin();
  if (!sb) return sqliteGenerateArchiveCode(letterType, letterId, dateStr);

  const year = (dateStr || nowIso().slice(0, 10)).slice(0, 4);
  const prefix = letterType === 'incoming' ? 'ARS-M' : 'ARS-K';
  const { data } = await sb.from('document_archives').select('archive_code');
  const existing = new Set((data || []).map((r) => String(r.archive_code)));
  let seq = letterId;
  let code = `${prefix}/${year}/${String(seq).padStart(4, '0')}`;
  while (existing.has(code)) {
    seq += 1;
    code = `${prefix}/${year}/${String(seq).padStart(4, '0')}`;
  }
  return code;
}

// =============================================================================
// CORRESPONDENCE: DASHBOARD, LETTERS, AGENDAS, ARCHIVES, SEARCH, REPORTS
// =============================================================================

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

async function getSupabaseLookupMaps() {
  const sb = getSupabaseAdmin()!;
  const [{ data: cats }, { data: profiles }, { data: archives }] = await Promise.all([
    sb.from('letter_categories').select('id, code, name, classification_code'),
    sb.from('profiles').select('id, full_name'),
    sb.from('document_archives').select('id, letter_type, letter_id, archive_code, classification_code, cabinet_location, shelf_location, folder_box, retention_years, file_name'),
  ]);

  const catMap = new Map((cats || []).map((c) => [Number(c.id), c]));
  const profileMap = new Map((profiles || []).map((p) => [Number(p.id), String(p.full_name)]));
  const archiveMap = new Map((archives || []).map((a) => [`${a.letter_type}:${a.letter_id}`, a]));
  return { catMap, profileMap, archiveMap };
}

export async function getDashboardSummary(year: string) {
  const nowMonth = nowIso().slice(0, 7);
  const sb = getSupabaseAdmin();

  if (sb) {
    const [{ data: inRows, error: inErr }, { data: outRows, error: outErr }, { data: arRows, error: arErr }, { data: actRows, error: actErr }, { catMap, archiveMap }] =
      await Promise.all([
        sb.from('incoming_letters').select('*'),
        sb.from('outgoing_letters').select('*'),
        sb.from('document_archives').select('id, letter_type'),
        sb.from('activity_logs').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(10),
        getSupabaseLookupMaps(),
      ]);
    throwIfSbError(inErr, 'Gagal memuat surat masuk.');
    throwIfSbError(outErr, 'Gagal memuat surat keluar.');
    throwIfSbError(arErr, 'Gagal memuat arsip.');
    throwIfSbError(actErr, 'Gagal memuat aktivitas.');

    const incoming = inRows || [];
    const outgoing = outRows || [];
    const archives = arRows || [];

    const inMonthMap = new Map<string, number>();
    const outMonthMap = new Map<string, number>();
    const inYearMap = new Map<string, number>();
    const outYearMap = new Map<string, number>();

    for (const r of incoming) {
      const d = String(r.received_date || '');
      const y = d.slice(0, 4);
      const m = d.slice(5, 7);
      if (y) inYearMap.set(y, (inYearMap.get(y) ?? 0) + 1);
      if (y === year && m) inMonthMap.set(m, (inMonthMap.get(m) ?? 0) + 1);
    }
    for (const r of outgoing) {
      const d = String(r.letter_date || '');
      const y = d.slice(0, 4);
      const m = d.slice(5, 7);
      if (y) outYearMap.set(y, (outYearMap.get(y) ?? 0) + 1);
      if (y === year && m) outMonthMap.set(m, (outMonthMap.get(m) ?? 0) + 1);
    }

    const monthlyStats = MONTH_LABELS.map((label, idx) => {
      const m = String(idx + 1).padStart(2, '0');
      return {
        month: `${year}-${m}`,
        label,
        incoming: inMonthMap.get(m) ?? 0,
        outgoing: outMonthMap.get(m) ?? 0,
      };
    });

    const currentYearNum = Number(year) || new Date().getFullYear();
    const yearsRange = [
      String(currentYearNum - 4),
      String(currentYearNum - 3),
      String(currentYearNum - 2),
      String(currentYearNum - 1),
      String(currentYearNum),
    ];
    const yearlyStats = yearsRange.map((y) => ({
      year: y,
      incoming: inYearMap.get(y) ?? 0,
      outgoing: outYearMap.get(y) ?? 0,
    }));

    const recentDocs = [
      ...incoming.map((il) => ({
        id: il.id,
        letter_type: 'incoming',
        letter_number: il.letter_number,
        agenda_number: il.agenda_number,
        letter_date: il.letter_date,
        party: il.sender,
        subject: il.subject,
        category_name: catMap.get(Number(il.category_id))?.name || 'Umum',
        file_name: il.file_name,
        archive_code: archiveMap.get(`incoming:${il.id}`)?.archive_code || null,
        created_at: il.created_at,
      })),
      ...outgoing.map((ol) => ({
        id: ol.id,
        letter_type: 'outgoing',
        letter_number: ol.letter_number,
        agenda_number: ol.agenda_number,
        letter_date: ol.letter_date,
        party: ol.recipient,
        subject: ol.subject,
        category_name: catMap.get(Number(ol.category_id))?.name || 'Umum',
        file_name: ol.file_name,
        archive_code: archiveMap.get(`outgoing:${ol.id}`)?.archive_code || null,
        created_at: ol.created_at,
      })),
    ]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 8);

    return {
      totals: {
        incoming_letters: incoming.length,
        outgoing_letters: outgoing.length,
        archive_incoming: archives.filter((a) => a.letter_type === 'incoming').length,
        archive_outgoing: archives.filter((a) => a.letter_type === 'outgoing').length,
        this_month_incoming: incoming.filter((r) => String(r.received_date || '').startsWith(nowMonth)).length,
        this_month_outgoing: outgoing.filter((r) => String(r.letter_date || '').startsWith(nowMonth)).length,
        this_year_incoming: inYearMap.get(year) ?? 0,
        this_year_outgoing: outYearMap.get(year) ?? 0,
      },
      monthly_stats: monthlyStats,
      yearly_stats: yearlyStats,
      recent_activities: actRows || [],
      recent_documents: recentDocs,
    };
  }

  // SQLite implementation
  const incomingTotal = (db.prepare(`SELECT COUNT(*) AS cnt FROM incoming_letters`).get() as { cnt: number }).cnt;
  const outgoingTotal = (db.prepare(`SELECT COUNT(*) AS cnt FROM outgoing_letters`).get() as { cnt: number }).cnt;
  const archiveInTotal = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM document_archives WHERE letter_type = 'incoming'`).get() as { cnt: number }
  ).cnt;
  const archiveOutTotal = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM document_archives WHERE letter_type = 'outgoing'`).get() as { cnt: number }
  ).cnt;
  const thisMonthIn = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM incoming_letters WHERE substr(received_date, 1, 7) = ?`).get(nowMonth) as { cnt: number }
  ).cnt;
  const thisMonthOut = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM outgoing_letters WHERE substr(letter_date, 1, 7) = ?`).get(nowMonth) as { cnt: number }
  ).cnt;
  const thisYearIn = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM incoming_letters WHERE substr(received_date, 1, 4) = ?`).get(year) as { cnt: number }
  ).cnt;
  const thisYearOut = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM outgoing_letters WHERE substr(letter_date, 1, 4) = ?`).get(year) as { cnt: number }
  ).cnt;

  const monthlyInRows = db
    .prepare(`SELECT substr(received_date, 6, 2) AS m, COUNT(*) AS cnt FROM incoming_letters WHERE substr(received_date, 1, 4) = ? GROUP BY m`)
    .all(year) as Array<{ m: string; cnt: number }>;
  const monthlyOutRows = db
    .prepare(`SELECT substr(letter_date, 6, 2) AS m, COUNT(*) AS cnt FROM outgoing_letters WHERE substr(letter_date, 1, 4) = ? GROUP BY m`)
    .all(year) as Array<{ m: string; cnt: number }>;

  const inMap = new Map(monthlyInRows.map((r) => [r.m, r.cnt]));
  const outMap = new Map(monthlyOutRows.map((r) => [r.m, r.cnt]));
  const monthlyStats = MONTH_LABELS.map((label, idx) => {
    const m = String(idx + 1).padStart(2, '0');
    return { month: `${year}-${m}`, label, incoming: inMap.get(m) ?? 0, outgoing: outMap.get(m) ?? 0 };
  });

  const currentYearNum = Number(year) || new Date().getFullYear();
  const yearsRange = [
    String(currentYearNum - 4),
    String(currentYearNum - 3),
    String(currentYearNum - 2),
    String(currentYearNum - 1),
    String(currentYearNum),
  ];
  const yearlyInRows = db
    .prepare(`SELECT substr(received_date, 1, 4) AS y, COUNT(*) AS cnt FROM incoming_letters GROUP BY y`)
    .all() as Array<{ y: string; cnt: number }>;
  const yearlyOutRows = db
    .prepare(`SELECT substr(letter_date, 1, 4) AS y, COUNT(*) AS cnt FROM outgoing_letters GROUP BY y`)
    .all() as Array<{ y: string; cnt: number }>;

  const yInMap = new Map(yearlyInRows.map((r) => [r.y, r.cnt]));
  const yOutMap = new Map(yearlyOutRows.map((r) => [r.y, r.cnt]));
  const yearlyStats = yearsRange.map((y) => ({ year: y, incoming: yInMap.get(y) ?? 0, outgoing: yOutMap.get(y) ?? 0 }));

  const recentActivities = db
    .prepare(`SELECT * FROM activity_logs ORDER BY created_at DESC, id DESC LIMIT 10`)
    .all();

  const recentDocuments = db
    .prepare(`
      SELECT * FROM (
        SELECT
          il.id, 'incoming' AS letter_type, il.letter_number, il.agenda_number, il.letter_date,
          il.sender AS party, il.subject, COALESCE(lc.name, 'Umum') AS category_name,
          il.file_name, da.archive_code, il.created_at
        FROM incoming_letters il
        LEFT JOIN letter_categories lc ON lc.id = il.category_id
        LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
        UNION ALL
        SELECT
          ol.id, 'outgoing' AS letter_type, ol.letter_number, ol.agenda_number, ol.letter_date,
          ol.recipient AS party, ol.subject, COALESCE(lc.name, 'Umum') AS category_name,
          ol.file_name, da.archive_code, ol.created_at
        FROM outgoing_letters ol
        LEFT JOIN letter_categories lc ON lc.id = ol.category_id
        LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
      )
      ORDER BY created_at DESC
      LIMIT 8
    `)
    .all();

  return {
    totals: {
      incoming_letters: incomingTotal,
      outgoing_letters: outgoingTotal,
      archive_incoming: archiveInTotal,
      archive_outgoing: archiveOutTotal,
      this_month_incoming: thisMonthIn,
      this_month_outgoing: thisMonthOut,
      this_year_incoming: thisYearIn,
      this_year_outgoing: thisYearOut,
    },
    monthly_stats: monthlyStats,
    yearly_stats: yearlyStats,
    recent_activities: recentActivities,
    recent_documents: recentDocuments,
  };
}

export async function listIncomingLetters(filters: {
  q: string;
  categoryId: number | null;
  status: string;
  priority: string;
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize: number;
}) {
  const sb = getSupabaseAdmin();
  if (sb) {
    let qb = sb.from('incoming_letters').select('*').order('received_date', { ascending: false }).order('id', { ascending: false });
    if (filters.categoryId) qb = qb.eq('category_id', filters.categoryId);
    if (filters.status && filters.status !== 'all') qb = qb.eq('status', filters.status);
    if (filters.priority && filters.priority !== 'all') qb = qb.eq('priority', filters.priority);
    if (filters.dateFrom) qb = qb.gte('received_date', filters.dateFrom);
    if (filters.dateTo) qb = qb.lte('received_date', filters.dateTo);

    const [{ data, error }, { catMap, profileMap, archiveMap }] = await Promise.all([qb, getSupabaseLookupMaps()]);
    throwIfSbError(error, 'Gagal memuat daftar surat masuk.');

    let rows = (data || []).map((il) => {
      const cat = catMap.get(Number(il.category_id));
      const ar = archiveMap.get(`incoming:${il.id}`);
      return {
        ...il,
        category_code: cat?.code || null,
        category_name: cat?.name || null,
        classification_code: cat?.classification_code || '',
        archive_id: ar?.id || null,
        archive_code: ar?.archive_code || null,
        cabinet_location: ar?.cabinet_location || null,
        shelf_location: ar?.shelf_location || null,
        folder_box: ar?.folder_box || null,
        created_by_name: profileMap.get(Number(il.created_by)) || null,
      };
    });

    if (filters.q) {
      const needle = filters.q.toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.letter_number || '').toLowerCase().includes(needle) ||
          String(r.agenda_number || '').toLowerCase().includes(needle) ||
          String(r.sender || '').toLowerCase().includes(needle) ||
          String(r.subject || '').toLowerCase().includes(needle) ||
          String(r.notes || '').toLowerCase().includes(needle)
      );
    }

    const total = rows.length;
    const offset = (filters.page - 1) * filters.pageSize;
    return { items: rows.slice(offset, offset + filters.pageSize), total, page: filters.page, page_size: filters.pageSize };
  }

  const offset = (filters.page - 1) * filters.pageSize;
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.q) {
    conditions.push(`(il.letter_number LIKE ? OR il.agenda_number LIKE ? OR il.sender LIKE ? OR il.subject LIKE ? OR il.notes LIKE ?)`);
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  if (filters.categoryId) { conditions.push(`il.category_id = ?`); params.push(filters.categoryId); }
  if (filters.status && filters.status !== 'all') { conditions.push(`il.status = ?`); params.push(filters.status); }
  if (filters.priority && filters.priority !== 'all') { conditions.push(`il.priority = ?`); params.push(filters.priority); }
  if (filters.dateFrom) { conditions.push(`il.received_date >= ?`); params.push(filters.dateFrom); }
  if (filters.dateTo) { conditions.push(`il.received_date <= ?`); params.push(filters.dateTo); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS cnt FROM incoming_letters il ${whereClause}`).get(...params) as { cnt: number }).cnt;
  const items = db
    .prepare(`
      SELECT
        il.*, lc.code AS category_code, lc.name AS category_name, lc.classification_code,
        da.id AS archive_id, da.archive_code, da.cabinet_location, da.shelf_location, da.folder_box,
        p.full_name AS created_by_name
      FROM incoming_letters il
      LEFT JOIN letter_categories lc ON lc.id = il.category_id
      LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
      LEFT JOIN profiles p ON p.id = il.created_by
      ${whereClause}
      ORDER BY il.received_date DESC, il.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, filters.pageSize, offset);

  return { items, total, page: filters.page, page_size: filters.pageSize };
}

export async function getIncomingLetterById(id: number): Promise<Record<string, unknown> | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('incoming_letters').select('*').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal memuat surat masuk.');
    if (!data) return null;
    const { catMap, archiveMap } = await getSupabaseLookupMaps();
    const cat = catMap.get(Number(data.category_id));
    const ar = archiveMap.get(`incoming:${data.id}`);
    return {
      ...data,
      category_code: cat?.code || null,
      category_name: cat?.name || null,
      archive_id: ar?.id || null,
      archive_code: ar?.archive_code || null,
      cabinet_location: ar?.cabinet_location || null,
      shelf_location: ar?.shelf_location || null,
      folder_box: ar?.folder_box || null,
    };
  }
  const row = db
    .prepare(`
      SELECT il.*, lc.code AS category_code, lc.name AS category_name, da.id AS archive_id, da.archive_code,
             da.cabinet_location, da.shelf_location, da.folder_box
      FROM incoming_letters il
      LEFT JOIN letter_categories lc ON lc.id = il.category_id
      LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
      WHERE il.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  return row ?? null;
}

export async function isIncomingAgendaTaken(agendaNumber: string, excludeId?: number): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (sb) {
    let q = sb.from('incoming_letters').select('id').eq('agenda_number', agendaNumber);
    if (excludeId !== undefined) q = q.neq('id', excludeId);
    const { data, error } = await q.limit(1);
    throwIfSbError(error, 'Gagal memeriksa nomor agenda.');
    return (data || []).length > 0;
  }
  const row =
    excludeId !== undefined
      ? db.prepare(`SELECT 1 FROM incoming_letters WHERE agenda_number = ? AND id != ?`).get(agendaNumber, excludeId)
      : db.prepare(`SELECT 1 FROM incoming_letters WHERE agenda_number = ?`).get(agendaNumber);
  return Boolean(row);
}

export async function createIncomingLetter(input: {
  letter_number: string;
  agenda_number: string;
  letter_date: string;
  received_date: string;
  sender: string;
  subject: string;
  category_id: number | null;
  classification_code: string;
  disposition: string;
  priority: string;
  status: string;
  notes: string;
  cabinet_location: string;
  shelf_location: string;
  folder_box: string;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_size: number | null;
  created_by: number;
}): Promise<Record<string, unknown>> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: inserted, error: insErr } = await sb
      .from('incoming_letters')
      .insert({
        letter_number: input.letter_number,
        agenda_number: input.agenda_number,
        letter_date: input.letter_date,
        received_date: input.received_date,
        sender: input.sender,
        subject: input.subject,
        category_id: input.category_id,
        disposition: input.disposition,
        priority: input.priority,
        status: input.status,
        notes: input.notes,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        created_by: input.created_by,
      })
      .select('id')
      .single();
    throwIfSbError(insErr, 'Gagal menyimpan surat masuk.');
    const letterId = Number(inserted!.id);

    try {
      const { error: agErr } = await sb.from('letter_agendas').insert({
        letter_type: 'incoming',
        letter_id: letterId,
        agenda_number: input.agenda_number,
        letter_number: input.letter_number,
        recorded_date: input.received_date,
        letter_date: input.letter_date,
        party: input.sender,
        subject: input.subject,
        category_id: input.category_id,
        created_by: input.created_by,
      });
      throwIfSbError(agErr, 'Gagal menyinkronkan agenda masuk.');

      const archiveCode = await nextArchiveCode('incoming', letterId, input.received_date);
      const { error: arErr } = await sb.from('document_archives').insert({
        archive_code: archiveCode,
        letter_type: 'incoming',
        letter_id: letterId,
        category_id: input.category_id,
        classification_code: input.classification_code,
        cabinet_location: input.cabinet_location,
        shelf_location: input.shelf_location,
        folder_box: input.folder_box,
        retention_years: 5,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        notes: input.notes,
        archived_by: input.created_by,
      });
      throwIfSbError(arErr, 'Gagal menyinkronkan arsip masuk.');
    } catch (syncErr) {
      await sb.from('letter_agendas').delete().eq('letter_type', 'incoming').eq('letter_id', letterId);
      await sb.from('incoming_letters').delete().eq('id', letterId);
      throw syncErr;
    }

    return (await getIncomingLetterById(letterId))!;
  }

  const createdId = db.transaction(() => {
    const result = db
      .prepare(`
        INSERT INTO incoming_letters (
          letter_number, agenda_number, letter_date, received_date, sender, subject,
          category_id, disposition, priority, status, notes,
          file_path, file_name, file_mime, file_size, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.letter_number, input.agenda_number, input.letter_date, input.received_date,
        input.sender, input.subject, input.category_id, input.disposition, input.priority,
        input.status, input.notes, input.file_path, input.file_name, input.file_mime, input.file_size, input.created_by
      );
    const letterId = Number(result.lastInsertRowid);

    db.prepare(`
      INSERT INTO letter_agendas (
        letter_type, letter_id, agenda_number, letter_number, recorded_date, letter_date,
        party, subject, category_id, created_by
      ) VALUES ('incoming', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(letterId, input.agenda_number, input.letter_number, input.received_date, input.letter_date, input.sender, input.subject, input.category_id, input.created_by);

    const archiveCode = sqliteGenerateArchiveCode('incoming', letterId, input.received_date);
    db.prepare(`
      INSERT INTO document_archives (
        archive_code, letter_type, letter_id, category_id, classification_code,
        cabinet_location, shelf_location, folder_box, retention_years,
        file_path, file_name, file_mime, file_size, notes, archived_by
      ) VALUES (?, 'incoming', ?, ?, ?, ?, ?, ?, 5, ?, ?, ?, ?, ?, ?)
    `).run(
      archiveCode, letterId, input.category_id, input.classification_code,
      input.cabinet_location, input.shelf_location, input.folder_box,
      input.file_path, input.file_name, input.file_mime, input.file_size, input.notes, input.created_by
    );
    return letterId;
  })();

  return (await getIncomingLetterById(createdId))!;
}

export async function updateIncomingLetter(
  id: number,
  input: {
    letter_number: string;
    agenda_number: string;
    letter_date: string;
    received_date: string;
    sender: string;
    subject: string;
    category_id: number | null;
    classification_code: string;
    disposition: string;
    priority: string;
    status: string;
    notes: string;
    cabinet_location: string;
    shelf_location: string;
    folder_box: string;
    file_path: string | null;
    file_name: string | null;
    file_mime: string | null;
    file_size: number | null;
  }
): Promise<Record<string, unknown>> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('incoming_letters')
      .update({
        letter_number: input.letter_number,
        agenda_number: input.agenda_number,
        letter_date: input.letter_date,
        received_date: input.received_date,
        sender: input.sender,
        subject: input.subject,
        category_id: input.category_id,
        disposition: input.disposition,
        priority: input.priority,
        status: input.status,
        notes: input.notes,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        updated_at: nowIso(),
      })
      .eq('id', id);
    throwIfSbError(error, 'Gagal memperbarui surat masuk.');

    await sb
      .from('letter_agendas')
      .update({
        agenda_number: input.agenda_number,
        letter_number: input.letter_number,
        recorded_date: input.received_date,
        letter_date: input.letter_date,
        party: input.sender,
        subject: input.subject,
        category_id: input.category_id,
      })
      .eq('letter_type', 'incoming')
      .eq('letter_id', id);

    const arPatch: Record<string, unknown> = {
      category_id: input.category_id,
      file_path: input.file_path,
      file_name: input.file_name,
      file_mime: input.file_mime,
      file_size: input.file_size,
      notes: input.notes,
      updated_at: nowIso(),
    };
    if (input.classification_code) arPatch.classification_code = input.classification_code;
    if (input.cabinet_location) arPatch.cabinet_location = input.cabinet_location;
    if (input.shelf_location) arPatch.shelf_location = input.shelf_location;
    if (input.folder_box) arPatch.folder_box = input.folder_box;

    await sb
      .from('document_archives')
      .update(arPatch)
      .eq('letter_type', 'incoming')
      .eq('letter_id', id);

    return (await getIncomingLetterById(id))!;
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE incoming_letters SET
        letter_number = ?, agenda_number = ?, letter_date = ?, received_date = ?,
        sender = ?, subject = ?, category_id = ?, disposition = ?, priority = ?,
        status = ?, notes = ?, file_path = ?, file_name = ?, file_mime = ?, file_size = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.letter_number, input.agenda_number, input.letter_date, input.received_date,
      input.sender, input.subject, input.category_id, input.disposition, input.priority,
      input.status, input.notes, input.file_path, input.file_name, input.file_mime, input.file_size, id
    );

    db.prepare(`
      UPDATE letter_agendas SET
        agenda_number = ?, letter_number = ?, recorded_date = ?, letter_date = ?,
        party = ?, subject = ?, category_id = ?
      WHERE letter_type = 'incoming' AND letter_id = ?
    `).run(input.agenda_number, input.letter_number, input.received_date, input.letter_date, input.sender, input.subject, input.category_id, id);

    db.prepare(`
      UPDATE document_archives SET
        category_id = ?,
        classification_code = COALESCE(NULLIF(?, ''), classification_code),
        cabinet_location = COALESCE(NULLIF(?, ''), cabinet_location),
        shelf_location = COALESCE(NULLIF(?, ''), shelf_location),
        folder_box = COALESCE(NULLIF(?, ''), folder_box),
        file_path = ?, file_name = ?, file_mime = ?, file_size = ?,
        notes = ?, updated_at = datetime('now')
      WHERE letter_type = 'incoming' AND letter_id = ?
    `).run(
      input.category_id, input.classification_code, input.cabinet_location, input.shelf_location, input.folder_box,
      input.file_path, input.file_name, input.file_mime, input.file_size, input.notes, id
    );
  })();

  return (await getIncomingLetterById(id))!;
}

export async function deleteIncomingLetter(id: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('letter_agendas').delete().eq('letter_type', 'incoming').eq('letter_id', id);
    await sb.from('document_archives').delete().eq('letter_type', 'incoming').eq('letter_id', id);
    const { error } = await sb.from('incoming_letters').delete().eq('id', id);
    throwIfSbError(error, 'Gagal menghapus surat masuk.');
    return;
  }
  db.transaction(() => {
    db.prepare(`DELETE FROM letter_agendas WHERE letter_type = 'incoming' AND letter_id = ?`).run(id);
    db.prepare(`DELETE FROM document_archives WHERE letter_type = 'incoming' AND letter_id = ?`).run(id);
    db.prepare(`DELETE FROM incoming_letters WHERE id = ?`).run(id);
  })();
}

// ======================== OUTGOING LETTERS ========================

export async function listOutgoingLetters(filters: {
  q: string;
  categoryId: number | null;
  status: string;
  priority: string;
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize: number;
}) {
  const sb = getSupabaseAdmin();
  if (sb) {
    let qb = sb.from('outgoing_letters').select('*').order('letter_date', { ascending: false }).order('id', { ascending: false });
    if (filters.categoryId) qb = qb.eq('category_id', filters.categoryId);
    if (filters.status && filters.status !== 'all') qb = qb.eq('status', filters.status);
    if (filters.priority && filters.priority !== 'all') qb = qb.eq('priority', filters.priority);
    if (filters.dateFrom) qb = qb.gte('letter_date', filters.dateFrom);
    if (filters.dateTo) qb = qb.lte('letter_date', filters.dateTo);

    const [{ data, error }, { catMap, profileMap, archiveMap }] = await Promise.all([qb, getSupabaseLookupMaps()]);
    throwIfSbError(error, 'Gagal memuat daftar surat keluar.');

    let rows = (data || []).map((ol) => {
      const cat = catMap.get(Number(ol.category_id));
      const ar = archiveMap.get(`outgoing:${ol.id}`);
      return {
        ...ol,
        category_code: cat?.code || null,
        category_name: cat?.name || null,
        classification_code: cat?.classification_code || '',
        archive_id: ar?.id || null,
        archive_code: ar?.archive_code || null,
        cabinet_location: ar?.cabinet_location || null,
        shelf_location: ar?.shelf_location || null,
        folder_box: ar?.folder_box || null,
        created_by_name: profileMap.get(Number(ol.created_by)) || null,
      };
    });

    if (filters.q) {
      const needle = filters.q.toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.letter_number || '').toLowerCase().includes(needle) ||
          String(r.agenda_number || '').toLowerCase().includes(needle) ||
          String(r.recipient || '').toLowerCase().includes(needle) ||
          String(r.subject || '').toLowerCase().includes(needle) ||
          String(r.notes || '').toLowerCase().includes(needle)
      );
    }

    const total = rows.length;
    const offset = (filters.page - 1) * filters.pageSize;
    return { items: rows.slice(offset, offset + filters.pageSize), total, page: filters.page, page_size: filters.pageSize };
  }

  const offset = (filters.page - 1) * filters.pageSize;
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.q) {
    conditions.push(`(ol.letter_number LIKE ? OR ol.agenda_number LIKE ? OR ol.recipient LIKE ? OR ol.subject LIKE ? OR ol.notes LIKE ?)`);
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  if (filters.categoryId) { conditions.push(`ol.category_id = ?`); params.push(filters.categoryId); }
  if (filters.status && filters.status !== 'all') { conditions.push(`ol.status = ?`); params.push(filters.status); }
  if (filters.priority && filters.priority !== 'all') { conditions.push(`ol.priority = ?`); params.push(filters.priority); }
  if (filters.dateFrom) { conditions.push(`ol.letter_date >= ?`); params.push(filters.dateFrom); }
  if (filters.dateTo) { conditions.push(`ol.letter_date <= ?`); params.push(filters.dateTo); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS cnt FROM outgoing_letters ol ${whereClause}`).get(...params) as { cnt: number }).cnt;
  const items = db
    .prepare(`
      SELECT
        ol.*, lc.code AS category_code, lc.name AS category_name, lc.classification_code,
        da.id AS archive_id, da.archive_code, da.cabinet_location, da.shelf_location, da.folder_box,
        p.full_name AS created_by_name
      FROM outgoing_letters ol
      LEFT JOIN letter_categories lc ON lc.id = ol.category_id
      LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
      LEFT JOIN profiles p ON p.id = ol.created_by
      ${whereClause}
      ORDER BY ol.letter_date DESC, ol.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, filters.pageSize, offset);

  return { items, total, page: filters.page, page_size: filters.pageSize };
}

export async function getOutgoingLetterById(id: number): Promise<Record<string, unknown> | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('outgoing_letters').select('*').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal memuat surat keluar.');
    if (!data) return null;
    const { catMap, archiveMap } = await getSupabaseLookupMaps();
    const cat = catMap.get(Number(data.category_id));
    const ar = archiveMap.get(`outgoing:${data.id}`);
    return {
      ...data,
      category_code: cat?.code || null,
      category_name: cat?.name || null,
      archive_id: ar?.id || null,
      archive_code: ar?.archive_code || null,
      cabinet_location: ar?.cabinet_location || null,
      shelf_location: ar?.shelf_location || null,
      folder_box: ar?.folder_box || null,
    };
  }
  const row = db
    .prepare(`
      SELECT ol.*, lc.code AS category_code, lc.name AS category_name, da.id AS archive_id, da.archive_code,
             da.cabinet_location, da.shelf_location, da.folder_box
      FROM outgoing_letters ol
      LEFT JOIN letter_categories lc ON lc.id = ol.category_id
      LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
      WHERE ol.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  return row ?? null;
}

export async function isOutgoingNumberOrAgendaTaken(
  letterNumber: string,
  agendaNumber: string,
  excludeId?: number
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [r1, r2] = await Promise.all([
      excludeId !== undefined
        ? sb.from('outgoing_letters').select('id').eq('letter_number', letterNumber).neq('id', excludeId).limit(1)
        : sb.from('outgoing_letters').select('id').eq('letter_number', letterNumber).limit(1),
      excludeId !== undefined
        ? sb.from('outgoing_letters').select('id').eq('agenda_number', agendaNumber).neq('id', excludeId).limit(1)
        : sb.from('outgoing_letters').select('id').eq('agenda_number', agendaNumber).limit(1),
    ]);
    return (r1.data || []).length > 0 || (r2.data || []).length > 0;
  }

  const row =
    excludeId !== undefined
      ? db.prepare(`SELECT 1 FROM outgoing_letters WHERE (letter_number = ? OR agenda_number = ?) AND id != ?`).get(letterNumber, agendaNumber, excludeId)
      : db.prepare(`SELECT 1 FROM outgoing_letters WHERE letter_number = ? OR agenda_number = ?`).get(letterNumber, agendaNumber);
  return Boolean(row);
}

export async function createOutgoingLetter(input: {
  letter_number: string;
  agenda_number: string;
  letter_date: string;
  recipient: string;
  subject: string;
  category_id: number | null;
  classification_code: string;
  signer_name: string;
  priority: string;
  status: string;
  notes: string;
  cabinet_location: string;
  shelf_location: string;
  folder_box: string;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_size: number | null;
  created_by: number;
}): Promise<Record<string, unknown>> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: inserted, error: insErr } = await sb
      .from('outgoing_letters')
      .insert({
        letter_number: input.letter_number,
        agenda_number: input.agenda_number,
        letter_date: input.letter_date,
        recipient: input.recipient,
        subject: input.subject,
        category_id: input.category_id,
        signer_name: input.signer_name,
        priority: input.priority,
        status: input.status,
        notes: input.notes,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        created_by: input.created_by,
      })
      .select('id')
      .single();
    throwIfSbError(insErr, 'Gagal menyimpan surat keluar.');
    const letterId = Number(inserted!.id);

    try {
      const { error: agErr } = await sb.from('letter_agendas').insert({
        letter_type: 'outgoing',
        letter_id: letterId,
        agenda_number: input.agenda_number,
        letter_number: input.letter_number,
        recorded_date: input.letter_date,
        letter_date: input.letter_date,
        party: input.recipient,
        subject: input.subject,
        category_id: input.category_id,
        created_by: input.created_by,
      });
      throwIfSbError(agErr, 'Gagal menyinkronkan agenda keluar.');

      const archiveCode = await nextArchiveCode('outgoing', letterId, input.letter_date);
      const { error: arErr } = await sb.from('document_archives').insert({
        archive_code: archiveCode,
        letter_type: 'outgoing',
        letter_id: letterId,
        category_id: input.category_id,
        classification_code: input.classification_code,
        cabinet_location: input.cabinet_location,
        shelf_location: input.shelf_location,
        folder_box: input.folder_box,
        retention_years: 5,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        notes: input.notes,
        archived_by: input.created_by,
      });
      throwIfSbError(arErr, 'Gagal menyinkronkan arsip keluar.');
    } catch (syncErr) {
      await sb.from('letter_agendas').delete().eq('letter_type', 'outgoing').eq('letter_id', letterId);
      await sb.from('outgoing_letters').delete().eq('id', letterId);
      throw syncErr;
    }

    return (await getOutgoingLetterById(letterId))!;
  }

  const createdId = db.transaction(() => {
    const result = db
      .prepare(`
        INSERT INTO outgoing_letters (
          letter_number, agenda_number, letter_date, recipient, subject,
          category_id, signer_name, priority, status, notes,
          file_path, file_name, file_mime, file_size, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.letter_number, input.agenda_number, input.letter_date, input.recipient, input.subject,
        input.category_id, input.signer_name, input.priority, input.status, input.notes,
        input.file_path, input.file_name, input.file_mime, input.file_size, input.created_by
      );
    const letterId = Number(result.lastInsertRowid);

    db.prepare(`
      INSERT INTO letter_agendas (
        letter_type, letter_id, agenda_number, letter_number, recorded_date, letter_date,
        party, subject, category_id, created_by
      ) VALUES ('outgoing', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(letterId, input.agenda_number, input.letter_number, input.letter_date, input.letter_date, input.recipient, input.subject, input.category_id, input.created_by);

    const archiveCode = sqliteGenerateArchiveCode('outgoing', letterId, input.letter_date);
    db.prepare(`
      INSERT INTO document_archives (
        archive_code, letter_type, letter_id, category_id, classification_code,
        cabinet_location, shelf_location, folder_box, retention_years,
        file_path, file_name, file_mime, file_size, notes, archived_by
      ) VALUES (?, 'outgoing', ?, ?, ?, ?, ?, ?, 5, ?, ?, ?, ?, ?, ?)
    `).run(
      archiveCode, letterId, input.category_id, input.classification_code,
      input.cabinet_location, input.shelf_location, input.folder_box,
      input.file_path, input.file_name, input.file_mime, input.file_size, input.notes, input.created_by
    );
    return letterId;
  })();

  return (await getOutgoingLetterById(createdId))!;
}

export async function updateOutgoingLetter(
  id: number,
  input: {
    letter_number: string;
    agenda_number: string;
    letter_date: string;
    recipient: string;
    subject: string;
    category_id: number | null;
    classification_code: string;
    signer_name: string;
    priority: string;
    status: string;
    notes: string;
    cabinet_location: string;
    shelf_location: string;
    folder_box: string;
    file_path: string | null;
    file_name: string | null;
    file_mime: string | null;
    file_size: number | null;
  }
): Promise<Record<string, unknown>> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('outgoing_letters')
      .update({
        letter_number: input.letter_number,
        agenda_number: input.agenda_number,
        letter_date: input.letter_date,
        recipient: input.recipient,
        subject: input.subject,
        category_id: input.category_id,
        signer_name: input.signer_name,
        priority: input.priority,
        status: input.status,
        notes: input.notes,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        updated_at: nowIso(),
      })
      .eq('id', id);
    throwIfSbError(error, 'Gagal memperbarui surat keluar.');

    await sb
      .from('letter_agendas')
      .update({
        agenda_number: input.agenda_number,
        letter_number: input.letter_number,
        recorded_date: input.letter_date,
        letter_date: input.letter_date,
        party: input.recipient,
        subject: input.subject,
        category_id: input.category_id,
      })
      .eq('letter_type', 'outgoing')
      .eq('letter_id', id);

    const arPatch: Record<string, unknown> = {
      category_id: input.category_id,
      file_path: input.file_path,
      file_name: input.file_name,
      file_mime: input.file_mime,
      file_size: input.file_size,
      notes: input.notes,
      updated_at: nowIso(),
    };
    if (input.classification_code) arPatch.classification_code = input.classification_code;
    if (input.cabinet_location) arPatch.cabinet_location = input.cabinet_location;
    if (input.shelf_location) arPatch.shelf_location = input.shelf_location;
    if (input.folder_box) arPatch.folder_box = input.folder_box;

    await sb
      .from('document_archives')
      .update(arPatch)
      .eq('letter_type', 'outgoing')
      .eq('letter_id', id);

    return (await getOutgoingLetterById(id))!;
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE outgoing_letters SET
        letter_number = ?, agenda_number = ?, letter_date = ?, recipient = ?, subject = ?,
        category_id = ?, signer_name = ?, priority = ?, status = ?, notes = ?,
        file_path = ?, file_name = ?, file_mime = ?, file_size = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.letter_number, input.agenda_number, input.letter_date, input.recipient, input.subject,
      input.category_id, input.signer_name, input.priority, input.status, input.notes,
      input.file_path, input.file_name, input.file_mime, input.file_size, id
    );

    db.prepare(`
      UPDATE letter_agendas SET
        agenda_number = ?, letter_number = ?, recorded_date = ?, letter_date = ?,
        party = ?, subject = ?, category_id = ?
      WHERE letter_type = 'outgoing' AND letter_id = ?
    `).run(input.agenda_number, input.letter_number, input.letter_date, input.letter_date, input.recipient, input.subject, input.category_id, id);

    db.prepare(`
      UPDATE document_archives SET
        category_id = ?,
        classification_code = COALESCE(NULLIF(?, ''), classification_code),
        cabinet_location = COALESCE(NULLIF(?, ''), cabinet_location),
        shelf_location = COALESCE(NULLIF(?, ''), shelf_location),
        folder_box = COALESCE(NULLIF(?, ''), folder_box),
        file_path = ?, file_name = ?, file_mime = ?, file_size = ?,
        notes = ?, updated_at = datetime('now')
      WHERE letter_type = 'outgoing' AND letter_id = ?
    `).run(
      input.category_id, input.classification_code, input.cabinet_location, input.shelf_location, input.folder_box,
      input.file_path, input.file_name, input.file_mime, input.file_size, input.notes, id
    );
  })();

  return (await getOutgoingLetterById(id))!;
}

export async function deleteOutgoingLetter(id: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('letter_agendas').delete().eq('letter_type', 'outgoing').eq('letter_id', id);
    await sb.from('document_archives').delete().eq('letter_type', 'outgoing').eq('letter_id', id);
    const { error } = await sb.from('outgoing_letters').delete().eq('id', id);
    throwIfSbError(error, 'Gagal menghapus surat keluar.');
    return;
  }
  db.transaction(() => {
    db.prepare(`DELETE FROM letter_agendas WHERE letter_type = 'outgoing' AND letter_id = ?`).run(id);
    db.prepare(`DELETE FROM document_archives WHERE letter_type = 'outgoing' AND letter_id = ?`).run(id);
    db.prepare(`DELETE FROM outgoing_letters WHERE id = ?`).run(id);
  })();
}

// ======================== AGENDAS, ARCHIVES, SEARCH, REPORTS, FILES ========================

export async function listAgendas(filters: {
  type: string;
  q: string;
  categoryId: number | null;
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize: number;
}) {
  const sb = getSupabaseAdmin();
  if (sb) {
    let qb = sb.from('letter_agendas').select('*').order('recorded_date', { ascending: false }).order('id', { ascending: false });
    if (filters.type === 'incoming' || filters.type === 'outgoing') qb = qb.eq('letter_type', filters.type);
    if (filters.categoryId) qb = qb.eq('category_id', filters.categoryId);
    if (filters.dateFrom) qb = qb.gte('recorded_date', filters.dateFrom);
    if (filters.dateTo) qb = qb.lte('recorded_date', filters.dateTo);

    const [{ data, error }, { catMap, archiveMap }] = await Promise.all([qb, getSupabaseLookupMaps()]);
    throwIfSbError(error, 'Gagal memuat agenda persuratan.');

    let rows = (data || []).map((la) => {
      const cat = catMap.get(Number(la.category_id));
      const ar = archiveMap.get(`${la.letter_type}:${la.letter_id}`);
      return {
        ...la,
        category_code: cat?.code || null,
        category_name: cat?.name || null,
        archive_code: ar?.archive_code || null,
        file_name: ar?.file_name || null,
      };
    });

    if (filters.q) {
      const needle = filters.q.toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.agenda_number || '').toLowerCase().includes(needle) ||
          String(r.letter_number || '').toLowerCase().includes(needle) ||
          String(r.party || '').toLowerCase().includes(needle) ||
          String(r.subject || '').toLowerCase().includes(needle)
      );
    }
    const total = rows.length;
    const offset = (filters.page - 1) * filters.pageSize;
    return { items: rows.slice(offset, offset + filters.pageSize), total, page: filters.page, page_size: filters.pageSize };
  }

  const offset = (filters.page - 1) * filters.pageSize;
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.type === 'incoming' || filters.type === 'outgoing') { conditions.push(`la.letter_type = ?`); params.push(filters.type); }
  if (filters.q) {
    conditions.push(`(la.agenda_number LIKE ? OR la.letter_number LIKE ? OR la.party LIKE ? OR la.subject LIKE ?)`);
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  if (filters.categoryId) { conditions.push(`la.category_id = ?`); params.push(filters.categoryId); }
  if (filters.dateFrom) { conditions.push(`la.recorded_date >= ?`); params.push(filters.dateFrom); }
  if (filters.dateTo) { conditions.push(`la.recorded_date <= ?`); params.push(filters.dateTo); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS cnt FROM letter_agendas la ${whereClause}`).get(...params) as { cnt: number }).cnt;
  const items = db
    .prepare(`
      SELECT la.*, lc.code AS category_code, lc.name AS category_name, da.archive_code, da.file_name
      FROM letter_agendas la
      LEFT JOIN letter_categories lc ON lc.id = la.category_id
      LEFT JOIN document_archives da ON da.letter_type = la.letter_type AND da.letter_id = la.letter_id
      ${whereClause}
      ORDER BY la.recorded_date DESC, la.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, filters.pageSize, offset);

  return { items, total, page: filters.page, page_size: filters.pageSize };
}

export async function listArchives(filters: {
  type: string;
  q: string;
  categoryId: number | null;
  classification: string;
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize: number;
}) {
  const sb = getSupabaseAdmin();
  if (sb) {
    let qb = sb.from('document_archives').select('*').order('archived_at', { ascending: false }).order('id', { ascending: false });
    if (filters.type === 'incoming' || filters.type === 'outgoing') qb = qb.eq('letter_type', filters.type);
    if (filters.categoryId) qb = qb.eq('category_id', filters.categoryId);

    const [{ data: arRows, error }, { data: inRows }, { data: outRows }, { catMap, profileMap }] = await Promise.all([
      qb,
      sb.from('incoming_letters').select('id, letter_number, agenda_number, letter_date, sender, subject'),
      sb.from('outgoing_letters').select('id, letter_number, agenda_number, letter_date, recipient, subject'),
      getSupabaseLookupMaps(),
    ]);
    throwIfSbError(error, 'Gagal memuat arsip dokumen.');

    const inMap = new Map((inRows || []).map((r) => [Number(r.id), r]));
    const outMap = new Map((outRows || []).map((r) => [Number(r.id), r]));

    let rows = (arRows || []).map((da) => {
      const parent = da.letter_type === 'incoming' ? inMap.get(Number(da.letter_id)) : outMap.get(Number(da.letter_id));
      const cat = catMap.get(Number(da.category_id));
      return {
        ...da,
        letter_number: parent?.letter_number || '',
        agenda_number: parent?.agenda_number || '',
        letter_date: parent?.letter_date || '',
        party: da.letter_type === 'incoming' ? (parent as { sender?: string } | undefined)?.sender || '' : (parent as { recipient?: string } | undefined)?.recipient || '',
        subject: parent?.subject || '',
        category_code: cat?.code || null,
        category_name: cat?.name || null,
        archived_by_name: profileMap.get(Number(da.archived_by)) || null,
      };
    });

    if (filters.classification) {
      const cNeedle = filters.classification.toLowerCase();
      rows = rows.filter((r) => String(r.classification_code || '').toLowerCase().includes(cNeedle));
    }
    if (filters.dateFrom) rows = rows.filter((r) => String(r.letter_date || '') >= filters.dateFrom);
    if (filters.dateTo) rows = rows.filter((r) => String(r.letter_date || '') <= filters.dateTo);
    if (filters.q) {
      const needle = filters.q.toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.archive_code || '').toLowerCase().includes(needle) ||
          String(r.classification_code || '').toLowerCase().includes(needle) ||
          String(r.cabinet_location || '').toLowerCase().includes(needle) ||
          String(r.folder_box || '').toLowerCase().includes(needle) ||
          String(r.letter_number || '').toLowerCase().includes(needle) ||
          String(r.subject || '').toLowerCase().includes(needle) ||
          String(r.party || '').toLowerCase().includes(needle)
      );
    }

    const total = rows.length;
    const offset = (filters.page - 1) * filters.pageSize;
    return { items: rows.slice(offset, offset + filters.pageSize), total, page: filters.page, page_size: filters.pageSize };
  }

  const offset = (filters.page - 1) * filters.pageSize;
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.type === 'incoming' || filters.type === 'outgoing') { conditions.push(`da.letter_type = ?`); params.push(filters.type); }
  if (filters.q) {
    conditions.push(`(da.archive_code LIKE ? OR da.classification_code LIKE ? OR da.cabinet_location LIKE ? OR da.folder_box LIKE ? OR COALESCE(il.letter_number, ol.letter_number, '') LIKE ? OR COALESCE(il.subject, ol.subject, '') LIKE ? OR COALESCE(il.sender, ol.recipient, '') LIKE ?)`);
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like, like, like);
  }
  if (filters.categoryId) { conditions.push(`da.category_id = ?`); params.push(filters.categoryId); }
  if (filters.classification) { conditions.push(`da.classification_code LIKE ?`); params.push(`%${filters.classification}%`); }
  if (filters.dateFrom) { conditions.push(`COALESCE(il.letter_date, ol.letter_date) >= ?`); params.push(filters.dateFrom); }
  if (filters.dateTo) { conditions.push(`COALESCE(il.letter_date, ol.letter_date) <= ?`); params.push(filters.dateTo); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const baseFrom = `
    FROM document_archives da
    LEFT JOIN incoming_letters il ON da.letter_type = 'incoming' AND da.letter_id = il.id
    LEFT JOIN outgoing_letters ol ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
    LEFT JOIN letter_categories lc ON lc.id = da.category_id
    LEFT JOIN profiles p ON p.id = da.archived_by
  `;
  const total = (db.prepare(`SELECT COUNT(*) AS cnt ${baseFrom} ${whereClause}`).get(...params) as { cnt: number }).cnt;
  const items = db
    .prepare(`
      SELECT
        da.*,
        COALESCE(il.letter_number, ol.letter_number) AS letter_number,
        COALESCE(il.agenda_number, ol.agenda_number) AS agenda_number,
        COALESCE(il.letter_date, ol.letter_date) AS letter_date,
        COALESCE(il.sender, ol.recipient) AS party,
        COALESCE(il.subject, ol.subject) AS subject,
        lc.code AS category_code, lc.name AS category_name,
        p.full_name AS archived_by_name
      ${baseFrom}
      ${whereClause}
      ORDER BY da.archived_at DESC, da.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, filters.pageSize, offset);

  return { items, total, page: filters.page, page_size: filters.pageSize };
}

export async function getArchiveById(id: number): Promise<{
  id: number;
  archive_code: string;
  letter_type: 'incoming' | 'outgoing';
  letter_id: number;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  file_size: number | null;
} | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.from('document_archives').select('*').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal mengambil data arsip.');
    return (data as {
      id: number;
      archive_code: string;
      letter_type: 'incoming' | 'outgoing';
      letter_id: number;
      file_path: string | null;
      file_name: string | null;
      file_mime: string | null;
      file_size: number | null;
    } | null) ?? null;
  }
  const row = db.prepare(`SELECT * FROM document_archives WHERE id = ?`).get(id) as
    | {
        id: number;
        archive_code: string;
        letter_type: 'incoming' | 'outgoing';
        letter_id: number;
        file_path: string | null;
        file_name: string | null;
        file_mime: string | null;
        file_size: number | null;
      }
    | undefined;
  return row ?? null;
}

export async function updateArchive(
  id: number,
  letterType: 'incoming' | 'outgoing',
  letterId: number,
  input: {
    classification_code: string;
    cabinet_location: string;
    shelf_location: string;
    folder_box: string;
    retention_years: number;
    notes: string;
    file_path: string | null;
    file_name: string | null;
    file_mime: string | null;
    file_size: number | null;
    hasNewFile: boolean;
  }
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb
      .from('document_archives')
      .update({
        classification_code: input.classification_code,
        cabinet_location: input.cabinet_location,
        shelf_location: input.shelf_location,
        folder_box: input.folder_box,
        retention_years: input.retention_years,
        notes: input.notes,
        file_path: input.file_path,
        file_name: input.file_name,
        file_mime: input.file_mime,
        file_size: input.file_size,
        updated_at: nowIso(),
      })
      .eq('id', id);
    throwIfSbError(error, 'Gagal memperbarui data arsip.');

    if (input.hasNewFile) {
      const table = letterType === 'incoming' ? 'incoming_letters' : 'outgoing_letters';
      await sb
        .from(table)
        .update({
          file_path: input.file_path,
          file_name: input.file_name,
          file_mime: input.file_mime,
          file_size: input.file_size,
          updated_at: nowIso(),
        })
        .eq('id', letterId);
    }
    return;
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE document_archives SET
        classification_code = ?, cabinet_location = ?, shelf_location = ?,
        folder_box = ?, retention_years = ?, notes = ?,
        file_path = ?, file_name = ?, file_mime = ?, file_size = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.classification_code, input.cabinet_location, input.shelf_location,
      input.folder_box, input.retention_years, input.notes,
      input.file_path, input.file_name, input.file_mime, input.file_size, id
    );
    if (input.hasNewFile) {
      if (letterType === 'incoming') {
        db.prepare(`UPDATE incoming_letters SET file_path = ?, file_name = ?, file_mime = ?, file_size = ?, updated_at = datetime('now') WHERE id = ?`)
          .run(input.file_path, input.file_name, input.file_mime, input.file_size, letterId);
      } else {
        db.prepare(`UPDATE outgoing_letters SET file_path = ?, file_name = ?, file_mime = ?, file_size = ?, updated_at = datetime('now') WHERE id = ?`)
          .run(input.file_path, input.file_name, input.file_mime, input.file_size, letterId);
      }
    }
  })();
}

export async function globalSearch(filters: {
  q: string;
  letterNumber: string;
  subject: string;
  party: string;
  type: string;
  categoryId: number | null;
  dateFrom: string;
  dateTo: string;
}) {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [{ data: inRows }, { data: outRows }, { catMap, archiveMap }] = await Promise.all([
      filters.type === 'outgoing' ? Promise.resolve({ data: [] }) : sb.from('incoming_letters').select('*'),
      filters.type === 'incoming' ? Promise.resolve({ data: [] }) : sb.from('outgoing_letters').select('*'),
      getSupabaseLookupMaps(),
    ]);

    let rows: Array<Record<string, unknown>> = [
      ...(inRows || []).map((il) => {
        const cat = catMap.get(Number(il.category_id));
        const ar = archiveMap.get(`incoming:${il.id}`);
        return {
          letter_id: il.id,
          letter_type: 'incoming',
          letter_number: il.letter_number,
          agenda_number: il.agenda_number,
          letter_date: il.letter_date,
          recorded_date: il.received_date,
          party: il.sender,
          subject: il.subject,
          category_id: il.category_id,
          category_code: cat?.code || '-',
          category_name: cat?.name || 'Umum',
          priority: il.priority,
          status: il.status,
          notes: il.notes,
          file_path: il.file_path,
          file_name: il.file_name,
          file_mime: il.file_mime,
          file_size: il.file_size,
          archive_id: ar?.id || null,
          archive_code: ar?.archive_code || null,
          classification_code: ar?.classification_code || '',
          cabinet_location: ar?.cabinet_location || null,
          shelf_location: ar?.shelf_location || null,
          folder_box: ar?.folder_box || null,
          retention_years: ar?.retention_years || 5,
        };
      }),
      ...(outRows || []).map((ol) => {
        const cat = catMap.get(Number(ol.category_id));
        const ar = archiveMap.get(`outgoing:${ol.id}`);
        return {
          letter_id: ol.id,
          letter_type: 'outgoing',
          letter_number: ol.letter_number,
          agenda_number: ol.agenda_number,
          letter_date: ol.letter_date,
          recorded_date: ol.letter_date,
          party: ol.recipient,
          subject: ol.subject,
          category_id: ol.category_id,
          category_code: cat?.code || '-',
          category_name: cat?.name || 'Umum',
          priority: ol.priority,
          status: ol.status,
          notes: ol.notes,
          file_path: ol.file_path,
          file_name: ol.file_name,
          file_mime: ol.file_mime,
          file_size: ol.file_size,
          archive_id: ar?.id || null,
          archive_code: ar?.archive_code || null,
          classification_code: ar?.classification_code || '',
          cabinet_location: ar?.cabinet_location || null,
          shelf_location: ar?.shelf_location || null,
          folder_box: ar?.folder_box || null,
          retention_years: ar?.retention_years || 5,
        };
      }),
    ];

    if (filters.categoryId) rows = rows.filter((r) => Number(r.category_id) === filters.categoryId);
    if (filters.dateFrom) rows = rows.filter((r) => String(r.letter_date || '') >= filters.dateFrom);
    if (filters.dateTo) rows = rows.filter((r) => String(r.letter_date || '') <= filters.dateTo);
    if (filters.letterNumber) {
      const n = filters.letterNumber.toLowerCase();
      rows = rows.filter((r) => String(r.letter_number || '').toLowerCase().includes(n) || String(r.agenda_number || '').toLowerCase().includes(n));
    }
    if (filters.subject) {
      const n = filters.subject.toLowerCase();
      rows = rows.filter((r) => String(r.subject || '').toLowerCase().includes(n));
    }
    if (filters.party) {
      const n = filters.party.toLowerCase();
      rows = rows.filter((r) => String(r.party || '').toLowerCase().includes(n));
    }
    if (filters.q) {
      const n = filters.q.toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.letter_number || '').toLowerCase().includes(n) ||
          String(r.agenda_number || '').toLowerCase().includes(n) ||
          String(r.subject || '').toLowerCase().includes(n) ||
          String(r.party || '').toLowerCase().includes(n) ||
          String(r.archive_code || '').toLowerCase().includes(n) ||
          String(r.notes || '').toLowerCase().includes(n)
      );
    }

    rows.sort((a, b) => String(b.recorded_date).localeCompare(String(a.recorded_date)) || Number(b.letter_id) - Number(a.letter_id));
    const limited = rows.slice(0, 200);
    return { items: limited, total: limited.length };
  }

  const baseSubquery = `
    SELECT
      il.id AS letter_id, 'incoming' AS letter_type, il.letter_number, il.agenda_number, il.letter_date,
      il.received_date AS recorded_date, il.sender AS party, il.subject, il.category_id,
      COALESCE(lc.code, '-') AS category_code, COALESCE(lc.name, 'Umum') AS category_name,
      il.priority, il.status, il.notes, il.file_path, il.file_name, il.file_mime, il.file_size,
      da.id AS archive_id, da.archive_code, da.classification_code, da.cabinet_location,
      da.shelf_location, da.folder_box, da.retention_years
    FROM incoming_letters il
    LEFT JOIN letter_categories lc ON lc.id = il.category_id
    LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
    UNION ALL
    SELECT
      ol.id AS letter_id, 'outgoing' AS letter_type, ol.letter_number, ol.agenda_number, ol.letter_date,
      ol.letter_date AS recorded_date, ol.recipient AS party, ol.subject, ol.category_id,
      COALESCE(lc.code, '-') AS category_code, COALESCE(lc.name, 'Umum') AS category_name,
      ol.priority, ol.status, ol.notes, ol.file_path, ol.file_name, ol.file_mime, ol.file_size,
      da.id AS archive_id, da.archive_code, da.classification_code, da.cabinet_location,
      da.shelf_location, da.folder_box, da.retention_years
    FROM outgoing_letters ol
    LEFT JOIN letter_categories lc ON lc.id = ol.category_id
    LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
  `;
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.type === 'incoming' || filters.type === 'outgoing') { conditions.push(`t.letter_type = ?`); params.push(filters.type); }
  if (filters.q) {
    conditions.push(`(t.letter_number LIKE ? OR t.agenda_number LIKE ? OR t.subject LIKE ? OR t.party LIKE ? OR t.archive_code LIKE ? OR t.notes LIKE ?)`);
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like, like);
  }
  if (filters.letterNumber) { conditions.push(`(t.letter_number LIKE ? OR t.agenda_number LIKE ?)`); params.push(`%${filters.letterNumber}%`, `%${filters.letterNumber}%`); }
  if (filters.subject) { conditions.push(`t.subject LIKE ?`); params.push(`%${filters.subject}%`); }
  if (filters.party) { conditions.push(`t.party LIKE ?`); params.push(`%${filters.party}%`); }
  if (filters.categoryId) { conditions.push(`t.category_id = ?`); params.push(filters.categoryId); }
  if (filters.dateFrom) { conditions.push(`t.letter_date >= ?`); params.push(filters.dateFrom); }
  if (filters.dateTo) { conditions.push(`t.letter_date <= ?`); params.push(filters.dateTo); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const items = db
    .prepare(`SELECT * FROM (${baseSubquery}) AS t ${whereClause} ORDER BY t.recorded_date DESC, t.letter_id DESC LIMIT 200`)
    .all(...params);
  return { items, total: items.length };
}

export async function getReportData(filters: {
  reportType: string;
  periodMode: string;
  dateFrom: string;
  dateTo: string;
  month: string;
  year: string;
  categoryId: number | null;
}) {
  const sb = getSupabaseAdmin();
  if (sb) {
    const [{ data: inRows }, { data: outRows }, { catMap, archiveMap }] = await Promise.all([
      filters.reportType === 'outgoing' ? Promise.resolve({ data: [] }) : sb.from('incoming_letters').select('*'),
      filters.reportType === 'incoming' ? Promise.resolve({ data: [] }) : sb.from('outgoing_letters').select('*'),
      getSupabaseLookupMaps(),
    ]);

    const matchPeriod = (dateVal: string, catId: number | null): boolean => {
      if (filters.categoryId && Number(catId) !== filters.categoryId) return false;
      if (filters.periodMode === 'range') {
        if (filters.dateFrom && dateVal < filters.dateFrom) return false;
        if (filters.dateTo && dateVal > filters.dateTo) return false;
      } else if (filters.periodMode === 'monthly' && filters.month) {
        if (!dateVal.startsWith(filters.month)) return false;
      } else if (filters.periodMode === 'yearly' && filters.year) {
        if (!dateVal.startsWith(filters.year)) return false;
      }
      return true;
    };

    const items: Array<Record<string, unknown>> = [];
    for (const il of inRows || []) {
      if (!matchPeriod(String(il.received_date || ''), il.category_id)) continue;
      const cat = catMap.get(Number(il.category_id));
      const ar = archiveMap.get(`incoming:${il.id}`);
      items.push({
        id: il.id,
        letter_type: 'incoming',
        letter_type_label: 'Surat Masuk',
        agenda_number: il.agenda_number,
        letter_number: il.letter_number,
        letter_date: il.letter_date,
        recorded_date: il.received_date,
        party: il.sender,
        subject: il.subject,
        category_code: cat?.code || '-',
        category_name: cat?.name || 'Umum',
        status: il.status,
        notes: il.notes,
        archive_code: ar?.archive_code || null,
        cabinet_location: ar?.cabinet_location || null,
        shelf_location: ar?.shelf_location || null,
        folder_box: ar?.folder_box || null,
      });
    }
    for (const ol of outRows || []) {
      if (!matchPeriod(String(ol.letter_date || ''), ol.category_id)) continue;
      const cat = catMap.get(Number(ol.category_id));
      const ar = archiveMap.get(`outgoing:${ol.id}`);
      items.push({
        id: ol.id,
        letter_type: 'outgoing',
        letter_type_label: 'Surat Keluar',
        agenda_number: ol.agenda_number,
        letter_number: ol.letter_number,
        letter_date: ol.letter_date,
        recorded_date: ol.letter_date,
        party: ol.recipient,
        subject: ol.subject,
        category_code: cat?.code || '-',
        category_name: cat?.name || 'Umum',
        status: ol.status,
        notes: ol.notes,
        archive_code: ar?.archive_code || null,
        cabinet_location: ar?.cabinet_location || null,
        shelf_location: ar?.shelf_location || null,
        folder_box: ar?.folder_box || null,
      });
    }
    items.sort((a, b) => String(a.recorded_date).localeCompare(String(b.recorded_date)));
    return {
      items,
      summary: {
        total: items.length,
        incoming_count: items.filter((r) => r.letter_type === 'incoming').length,
        outgoing_count: items.filter((r) => r.letter_type === 'outgoing').length,
      },
    };
  }

  const buildWhere = (dateCol: string, alias: string) => {
    const conds: string[] = [];
    const p: unknown[] = [];
    if (filters.periodMode === 'range') {
      if (filters.dateFrom) { conds.push(`${alias}.${dateCol} >= ?`); p.push(filters.dateFrom); }
      if (filters.dateTo) { conds.push(`${alias}.${dateCol} <= ?`); p.push(filters.dateTo); }
    } else if (filters.periodMode === 'monthly' && filters.month) {
      conds.push(`substr(${alias}.${dateCol}, 1, 7) = ?`); p.push(filters.month);
    } else if (filters.periodMode === 'yearly' && filters.year) {
      conds.push(`substr(${alias}.${dateCol}, 1, 4) = ?`); p.push(filters.year);
    }
    if (filters.categoryId) { conds.push(`${alias}.category_id = ?`); p.push(filters.categoryId); }
    return { clause: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params: p };
  };

  const items: Array<Record<string, unknown>> = [];
  if (filters.reportType === 'incoming' || filters.reportType === 'combined') {
    const w = buildWhere('received_date', 'il');
    const rows = db
      .prepare(`
        SELECT il.id, 'incoming' AS letter_type, 'Surat Masuk' AS letter_type_label,
               il.agenda_number, il.letter_number, il.letter_date, il.received_date AS recorded_date,
               il.sender AS party, il.subject, COALESCE(lc.code, '-') AS category_code,
               COALESCE(lc.name, 'Umum') AS category_name, il.status, il.notes,
               da.archive_code, da.cabinet_location, da.shelf_location, da.folder_box
        FROM incoming_letters il
        LEFT JOIN letter_categories lc ON lc.id = il.category_id
        LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
        ${w.clause}
        ORDER BY il.received_date ASC, il.id ASC
      `)
      .all(...w.params) as Array<Record<string, unknown>>;
    items.push(...rows);
  }
  if (filters.reportType === 'outgoing' || filters.reportType === 'combined') {
    const w = buildWhere('letter_date', 'ol');
    const rows = db
      .prepare(`
        SELECT ol.id, 'outgoing' AS letter_type, 'Surat Keluar' AS letter_type_label,
               ol.agenda_number, ol.letter_number, ol.letter_date, ol.letter_date AS recorded_date,
               ol.recipient AS party, ol.subject, COALESCE(lc.code, '-') AS category_code,
               COALESCE(lc.name, 'Umum') AS category_name, ol.status, ol.notes,
               da.archive_code, da.cabinet_location, da.shelf_location, da.folder_box
        FROM outgoing_letters ol
        LEFT JOIN letter_categories lc ON lc.id = ol.category_id
        LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
        ${w.clause}
        ORDER BY ol.letter_date ASC, ol.id ASC
      `)
      .all(...w.params) as Array<Record<string, unknown>>;
    items.push(...rows);
  }
  items.sort((a, b) => String(a.recorded_date).localeCompare(String(b.recorded_date)));
  return {
    items,
    summary: {
      total: items.length,
      incoming_count: items.filter((r) => r.letter_type === 'incoming').length,
      outgoing_count: items.filter((r) => r.letter_type === 'outgoing').length,
    },
  };
}

export async function getLetterFileRecord(
  letterType: 'incoming' | 'outgoing',
  id: number
): Promise<{ file_path: string | null; file_name: string | null; file_mime: string | null } | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const table = letterType === 'incoming' ? 'incoming_letters' : 'outgoing_letters';
    const { data, error } = await sb.from(table).select('file_path, file_name, file_mime').eq('id', id).maybeSingle();
    throwIfSbError(error, 'Gagal memuat informasi dokumen.');
    return (data as { file_path: string | null; file_name: string | null; file_mime: string | null } | null) ?? null;
  }
  const row = (
    letterType === 'incoming'
      ? db.prepare(`SELECT file_path, file_name, file_mime FROM incoming_letters WHERE id = ?`).get(id)
      : db.prepare(`SELECT file_path, file_name, file_mime FROM outgoing_letters WHERE id = ?`).get(id)
  ) as { file_path: string | null; file_name: string | null; file_mime: string | null } | undefined;
  return row ?? null;
}
