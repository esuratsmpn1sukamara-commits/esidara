import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getRolePermissionMap, getUserProfileById, insertActivityLog } from './store.ts';
import type { MenuKey, PermissionAction, RoleCode, UserProfile } from '../src/types/esidara.ts';

export { getRolePermissionMap, getUserProfileById };

// Server-side session signing key: uses SESSION_SECRET if configured, or derives a consistent
// domain-separated key from SUPABASE_SERVICE_ROLE_KEY (so stateless Vercel deployments work
// without requiring an extra SESSION_SECRET env var), falling back to ephemeral memory locally.
function resolveSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim().replace(/^["']+|["']+$/g, '');
  if (sbKey) {
    return crypto.createHmac('sha256', 'esidara-session-signing-key-v1').update(sbKey).digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();
const TOKEN_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

interface TokenPayload {
  sub: number;
  email: string;
  role: RoleCode;
  exp: number;
}

export function signSessionToken(user: UserProfile): string {
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role_code,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  user?: UserProfile;
  permissions?: Record<
    MenuKey,
    { view: boolean; create: boolean; edit: boolean; delete: boolean; print: boolean; download: boolean }
  >;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return null;
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk kembali.' });
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid. Silakan masuk kembali.' });
      return;
    }
    const profile = await getUserProfileById(payload.sub);
    if (!profile) {
      res.status(401).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    if (!profile.is_active) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh administrator.' });
      return;
    }
    req.user = profile;
    req.permissions = await getRolePermissionMap(profile.role_id);
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Gagal memverifikasi sesi pengguna.' });
  }
}

export function requirePermission(menuKey: MenuKey, action: PermissionAction) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !req.permissions) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    // Primary Super Admin always retains full governance access
    if (req.user.role_code === 'super_admin' && req.user.is_primary_super_admin === 1) {
      next();
      return;
    }
    const perm = req.permissions[menuKey];
    if (!perm || !perm[action]) {
      res.status(403).json({
        error: `Anda tidak memiliki hak akses (${action}) pada modul ini.`,
      });
      return;
    }
    next();
  };
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.user.role_code !== 'super_admin') {
    res.status(403).json({ error: 'Hanya Super Admin yang berwenang melakukan tindakan ini.' });
    return;
  }
  next();
}

export function logActivity(
  req: AuthedRequest | Request,
  user: { id?: number | null; full_name: string; role_name: string },
  action: string,
  module: string,
  description: string,
  entityId?: string | number | null
): void {
  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '';
  void insertActivityLog({
    user_id: user.id ?? null,
    user_name: user.full_name,
    user_role: user.role_name,
    action,
    module,
    entity_id: entityId !== undefined && entityId !== null ? String(entityId) : null,
    description,
    ip_address: ip,
  }).catch((err) => {
    console.error('Gagal mencatat riwayat aktivitas:', err);
  });
}
