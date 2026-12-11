import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { DOCS_UPLOAD_DIR, LOGOS_UPLOAD_DIR, SLIDES_UPLOAD_DIR } from './db.ts';

export const SUPABASE_DOCS_BUCKET = 'esidara-documents';
export const SUPABASE_ASSETS_BUCKET = 'esidara-assets';

let cachedClient: SupabaseClient | null = null;
let supabaseActive = false;
let initPromise: Promise<void> | null = null;

function stripQuotes(v: string): string {
  return v.trim().replace(/^["']+|["']+$/g, '').trim();
}

export async function initSupabaseConnection(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const url = stripQuotes(process.env.SUPABASE_URL || '');
    const serviceKey = stripQuotes(process.env.SUPABASE_SERVICE_ROLE_KEY || '');

    if (!url || !serviceKey) {
      supabaseActive = false;
      cachedClient = null;
      return;
    }

    if (!url.startsWith('https://')) {
      console.warn('[Supabase] SUPABASE_URL harus menggunakan protokol https://. Menggunakan database lokal sementara.');
      supabaseActive = false;
      cachedClient = null;
      return;
    }

    if (serviceKey.startsWith('sb_publishable_')) {
      console.warn(
        '[Supabase] Kunci yang terpasang adalah Publishable key (sb_publishable_...), bukan Secret/service_role key. Menggunakan database lokal sementara.'
      );
      supabaseActive = false;
      cachedClient = null;
      return;
    }

    const candidate = createClient(url, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    try {
      const { data, error } = await candidate.from('app_settings').select('id').eq('id', 1).limit(1);
      if (error) {
        console.warn(
          `[Supabase] Koneksi ke Supabase gagal (${error.message || error.code || 'unknown error'}). Menggunakan database lokal sementara hingga Secrets & hak akses Supabase selesai dikonfigurasi.`
        );
        supabaseActive = false;
        cachedClient = null;
        return;
      }
      if (!data || data.length === 0) {
        console.warn(
          '[Supabase] Tabel app_settings kosong. Jalankan supabase/schema.sql di Supabase SQL Editor. Menggunakan database lokal sementara.'
        );
        supabaseActive = false;
        cachedClient = null;
        return;
      }

      cachedClient = candidate;
      supabaseActive = true;
      console.log('[Supabase] Terhubung ke Supabase PostgreSQL & Storage (server-side).');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      console.warn(`[Supabase] Gagal menjangkau server Supabase (${msg}). Menggunakan database lokal sementara.`);
      supabaseActive = false;
      cachedClient = null;
    }
  })();

  return initPromise;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  return supabaseActive ? cachedClient : null;
}

export function isSupabaseEnabled(): boolean {
  return supabaseActive && cachedClient !== null;
}

export type StorageArea = 'documents' | 'logos' | 'slides';

function getLocalDir(area: StorageArea): string {
  if (area === 'documents') return DOCS_UPLOAD_DIR;
  if (area === 'logos') return LOGOS_UPLOAD_DIR;
  return SLIDES_UPLOAD_DIR;
}

function getBucketAndObjectKey(area: StorageArea, safeName: string): { bucket: string; objectKey: string } {
  if (area === 'documents') {
    return { bucket: SUPABASE_DOCS_BUCKET, objectKey: safeName };
  }
  return { bucket: SUPABASE_ASSETS_BUCKET, objectKey: `${area}/${safeName}` };
}

export async function saveBinaryFile(
  area: StorageArea,
  fileName: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const safeName = path.basename(fileName);
  const client = getSupabaseAdmin();
  if (client) {
    const { bucket, objectKey } = getBucketAndObjectKey(area, safeName);
    const { error } = await client.storage.from(bucket).upload(objectKey, buffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      throw new Error(`Gagal menyimpan file ke Supabase Storage: ${error.message}`);
    }
    return;
  }

  const baseDir = getLocalDir(area);
  const targetPath = path.resolve(baseDir, safeName);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('Lokasi penyimpanan file tidak valid.');
  }
  fs.writeFileSync(targetPath, buffer);
}

export async function readBinaryFile(
  area: StorageArea,
  fileName: string
): Promise<{ buffer: Buffer; contentType?: string } | null> {
  const safeName = path.basename(fileName);
  if (!safeName || safeName !== fileName) return null;

  const client = getSupabaseAdmin();
  if (client) {
    const { bucket, objectKey } = getBucketAndObjectKey(area, safeName);
    const { data, error } = await client.storage.from(bucket).download(objectKey);
    if (error || !data) return null;
    const arrayBuffer = await data.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), contentType: data.type || undefined };
  }

  const baseDir = getLocalDir(area);
  const targetPath = path.resolve(baseDir, safeName);
  if (!targetPath.startsWith(baseDir + path.sep) || !fs.existsSync(targetPath)) {
    return null;
  }
  return { buffer: fs.readFileSync(targetPath) };
}

export async function deleteBinaryFile(
  area: StorageArea,
  fileName: string | null | undefined
): Promise<void> {
  if (!fileName) return;
  const safeName = path.basename(fileName);
  const client = getSupabaseAdmin();
  if (client) {
    const { bucket, objectKey } = getBucketAndObjectKey(area, safeName);
    try {
      await client.storage.from(bucket).remove([objectKey]);
    } catch {
      // ignore storage cleanup errors
    }
    return;
  }

  const baseDir = getLocalDir(area);
  const targetPath = path.resolve(baseDir, safeName);
  if (targetPath.startsWith(baseDir + path.sep) && fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore local cleanup errors
    }
  }
}
