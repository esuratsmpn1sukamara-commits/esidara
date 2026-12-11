import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import multer from 'multer';
import {
  db,
  DOCS_UPLOAD_DIR,
  generateArchiveCode,
  generateNextIncomingAgenda,
  generateNextOutgoingNumbers,
} from '../db.ts';
import {
  logActivity,
  requireAuth,
  requirePermission,
  type AuthedRequest,
} from '../auth.ts';
import type { AppSettings } from '../../src/types/esidara.ts';

export const correspondenceRouter = express.Router();

// Store in memory first so we can enforce dynamic app_settings.max_upload_mb & allowed_mime_types!
const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function validateAndPersistUpload(file: Express.Multer.File | undefined): {
  file_path: string;
  file_name: string;
  file_mime: string;
  file_size: number;
} | null {
  if (!file) return null;
  const settings = db.prepare(`SELECT max_upload_mb, allowed_mime_types FROM app_settings WHERE id = 1`).get() as Pick<
    AppSettings,
    'max_upload_mb' | 'allowed_mime_types'
  >;

  const maxBytes = (settings.max_upload_mb || 10) * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`Ukuran file melebihi batas maksimal ${settings.max_upload_mb} MB.`);
  }

  const allowed = settings.allowed_mime_types
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (allowed.length > 0 && !allowed.includes(file.mimetype)) {
    throw new Error(`Jenis file (${file.mimetype}) tidak diizinkan dalam pengaturan sistem.`);
  }

  const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
  const storedName = `doc-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const targetPath = path.resolve(DOCS_UPLOAD_DIR, storedName);
  if (!targetPath.startsWith(DOCS_UPLOAD_DIR + path.sep)) {
    throw new Error('Lokasi penyimpanan dokumen tidak valid.');
  }

  fs.writeFileSync(targetPath, file.buffer);
  return {
    file_path: storedName,
    file_name: path.basename(file.originalname || storedName),
    file_mime: file.mimetype,
    file_size: file.size,
  };
}

function safeUnlinkDoc(storedName: string | null | undefined) {
  if (!storedName) return;
  const base = path.basename(storedName);
  const full = path.resolve(DOCS_UPLOAD_DIR, base);
  if (full.startsWith(DOCS_UPLOAD_DIR + path.sep) && fs.existsSync(full)) {
    try {
      fs.unlinkSync(full);
    } catch {
      // ignore cleanup error
    }
  }
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// ======================== DASHBOARD ========================
correspondenceRouter.get('/dashboard', requireAuth, requirePermission('dashboard', 'view'), (req, res) => {
  try {
    const year = String(req.query.year || new Date().getFullYear());
    const nowMonth = new Date().toISOString().slice(0, 7);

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
      .prepare(`
        SELECT substr(received_date, 6, 2) AS m, COUNT(*) AS cnt
        FROM incoming_letters
        WHERE substr(received_date, 1, 4) = ?
        GROUP BY m
      `)
      .all(year) as Array<{ m: string; cnt: number }>;

    const monthlyOutRows = db
      .prepare(`
        SELECT substr(letter_date, 6, 2) AS m, COUNT(*) AS cnt
        FROM outgoing_letters
        WHERE substr(letter_date, 1, 4) = ?
        GROUP BY m
      `)
      .all(year) as Array<{ m: string; cnt: number }>;

    const inMap = new Map(monthlyInRows.map((r) => [r.m, r.cnt]));
    const outMap = new Map(monthlyOutRows.map((r) => [r.m, r.cnt]));

    const monthlyStats = MONTH_LABELS.map((label, idx) => {
      const m = String(idx + 1).padStart(2, '0');
      return {
        month: `${year}-${m}`,
        label,
        incoming: inMap.get(m) ?? 0,
        outgoing: outMap.get(m) ?? 0,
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

    const yearlyInRows = db
      .prepare(`SELECT substr(received_date, 1, 4) AS y, COUNT(*) AS cnt FROM incoming_letters GROUP BY y`)
      .all() as Array<{ y: string; cnt: number }>;
    const yearlyOutRows = db
      .prepare(`SELECT substr(letter_date, 1, 4) AS y, COUNT(*) AS cnt FROM outgoing_letters GROUP BY y`)
      .all() as Array<{ y: string; cnt: number }>;

    const yInMap = new Map(yearlyInRows.map((r) => [r.y, r.cnt]));
    const yOutMap = new Map(yearlyOutRows.map((r) => [r.y, r.cnt]));

    const yearlyStats = yearsRange.map((y) => ({
      year: y,
      incoming: yInMap.get(y) ?? 0,
      outgoing: yOutMap.get(y) ?? 0,
    }));

    const recentActivities = db
      .prepare(`SELECT * FROM activity_logs ORDER BY created_at DESC, id DESC LIMIT 10`)
      .all();

    const recentDocuments = db
      .prepare(`
        SELECT * FROM (
          SELECT
            il.id,
            'incoming' AS letter_type,
            il.letter_number,
            il.agenda_number,
            il.letter_date,
            il.sender AS party,
            il.subject,
            COALESCE(lc.name, 'Umum') AS category_name,
            il.file_name,
            da.archive_code,
            il.created_at
          FROM incoming_letters il
          LEFT JOIN letter_categories lc ON lc.id = il.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
          UNION ALL
          SELECT
            ol.id,
            'outgoing' AS letter_type,
            ol.letter_number,
            ol.agenda_number,
            ol.letter_date,
            ol.recipient AS party,
            ol.subject,
            COALESCE(lc.name, 'Umum') AS category_name,
            ol.file_name,
            da.archive_code,
            ol.created_at
          FROM outgoing_letters ol
          LEFT JOIN letter_categories lc ON lc.id = ol.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
        )
        ORDER BY created_at DESC
        LIMIT 8
      `)
      .all();

    res.json({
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
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Gagal memuat ringkasan dashboard.' });
  }
});

// ======================== INCOMING LETTERS ========================
correspondenceRouter.get(
  '/incoming-letters/next-agenda',
  requireAuth,
  requirePermission('incoming_letters', 'create'),
  (req, res) => {
    const dateStr = String(req.query.date || new Date().toISOString().slice(0, 10));
    res.json({ agenda_number: generateNextIncomingAgenda(dateStr) });
  }
);

correspondenceRouter.get(
  '/incoming-letters',
  requireAuth,
  requirePermission('incoming_letters', 'view'),
  (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
      const status = String(req.query.status || '').trim();
      const priority = String(req.query.priority || '').trim();
      const dateFrom = String(req.query.date_from || '').trim();
      const dateTo = String(req.query.date_to || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(req.query.page_size) || 15));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (q) {
        conditions.push(`(il.letter_number LIKE ? OR il.agenda_number LIKE ? OR il.sender LIKE ? OR il.subject LIKE ? OR il.notes LIKE ?)`);
        const like = `%${q}%`;
        params.push(like, like, like, like, like);
      }
      if (categoryId) {
        conditions.push(`il.category_id = ?`);
        params.push(categoryId);
      }
      if (status && status !== 'all') {
        conditions.push(`il.status = ?`);
        params.push(status);
      }
      if (priority && priority !== 'all') {
        conditions.push(`il.priority = ?`);
        params.push(priority);
      }
      if (dateFrom) {
        conditions.push(`il.received_date >= ?`);
        params.push(dateFrom);
      }
      if (dateTo) {
        conditions.push(`il.received_date <= ?`);
        params.push(dateTo);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const total = (
        db.prepare(`SELECT COUNT(*) AS cnt FROM incoming_letters il ${whereClause}`).get(...params) as { cnt: number }
      ).cnt;

      const items = db
        .prepare(`
          SELECT
            il.*,
            lc.code AS category_code,
            lc.name AS category_name,
            lc.classification_code,
            da.id AS archive_id,
            da.archive_code,
            da.cabinet_location,
            da.shelf_location,
            da.folder_box,
            p.full_name AS created_by_name
          FROM incoming_letters il
          LEFT JOIN letter_categories lc ON lc.id = il.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
          LEFT JOIN profiles p ON p.id = il.created_by
          ${whereClause}
          ORDER BY il.received_date DESC, il.id DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, pageSize, offset);

      res.json({ items, total, page, page_size: pageSize });
    } catch (err) {
      console.error('List incoming letters error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar surat masuk.' });
    }
  }
);

correspondenceRouter.post(
  '/incoming-letters',
  requireAuth,
  requirePermission('incoming_letters', 'create'),
  docUpload.single('file'),
  (req: AuthedRequest, res) => {
    let uploaded: ReturnType<typeof validateAndPersistUpload> = null;
    try {
      const letterNumber = String(req.body?.letter_number || '').trim();
      const letterDate = String(req.body?.letter_date || '').trim();
      const receivedDate = String(req.body?.received_date || '').trim() || new Date().toISOString().slice(0, 10);
      const sender = String(req.body?.sender || '').trim();
      const subject = String(req.body?.subject || '').trim();
      const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
      const disposition = String(req.body?.disposition || '').trim();
      const priority = ['biasa', 'penting', 'segera', 'rahasia'].includes(req.body?.priority)
        ? req.body.priority
        : 'biasa';
      const status = ['diterima', 'diproses', 'diarsipkan'].includes(req.body?.status)
        ? req.body.status
        : 'diterima';
      const notes = String(req.body?.notes || '').trim();
      const cabinetLocation = String(req.body?.cabinet_location || 'Lemari A').trim() || 'Lemari A';
      const shelfLocation = String(req.body?.shelf_location || 'Rak 1').trim() || 'Rak 1';
      const folderBox = String(req.body?.folder_box || 'Ordner Surat Masuk').trim() || 'Ordner Surat Masuk';

      if (!letterNumber || !letterDate || !sender || !subject) {
        res.status(400).json({ error: 'Nomor surat, tanggal surat, asal surat, dan perihal wajib diisi.' });
        return;
      }

      uploaded = validateAndPersistUpload(req.file);
      const requestedAgenda = String(req.body?.agenda_number || '').trim();
      const agendaNumber = requestedAgenda || generateNextIncomingAgenda(receivedDate);

      const dupAgenda = db.prepare(`SELECT 1 FROM incoming_letters WHERE agenda_number = ?`).get(agendaNumber);
      if (dupAgenda) {
        if (uploaded) safeUnlinkDoc(uploaded.file_path);
        res.status(409).json({ error: `Nomor agenda ${agendaNumber} sudah digunakan.` });
        return;
      }

      const cat = categoryId
        ? (db.prepare(`SELECT classification_code FROM letter_categories WHERE id = ?`).get(categoryId) as
            | { classification_code: string }
            | undefined)
        : undefined;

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
            letterNumber,
            agendaNumber,
            letterDate,
            receivedDate,
            sender,
            subject,
            categoryId,
            disposition,
            priority,
            status,
            notes,
            uploaded?.file_path ?? null,
            uploaded?.file_name ?? null,
            uploaded?.file_mime ?? null,
            uploaded?.file_size ?? null,
            req.user!.id
          );

        const letterId = Number(result.lastInsertRowid);

        // Sync Agenda Persuratan
        db.prepare(`
          INSERT INTO letter_agendas (
            letter_type, letter_id, agenda_number, letter_number, recorded_date, letter_date,
            party, subject, category_id, created_by
          ) VALUES ('incoming', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(letterId, agendaNumber, letterNumber, receivedDate, letterDate, sender, subject, categoryId, req.user!.id);

        // Sync Arsip Dokumen Surat Masuk
        const archiveCode = generateArchiveCode('incoming', letterId, receivedDate);
        db.prepare(`
          INSERT INTO document_archives (
            archive_code, letter_type, letter_id, category_id, classification_code,
            cabinet_location, shelf_location, folder_box, retention_years,
            file_path, file_name, file_mime, file_size, notes, archived_by
          ) VALUES (?, 'incoming', ?, ?, ?, ?, ?, ?, 5, ?, ?, ?, ?, ?, ?)
        `).run(
          archiveCode,
          letterId,
          categoryId,
          cat?.classification_code || '',
          cabinetLocation,
          shelfLocation,
          folderBox,
          uploaded?.file_path ?? null,
          uploaded?.file_name ?? null,
          uploaded?.file_mime ?? null,
          uploaded?.file_size ?? null,
          notes,
          req.user!.id
        );

        return letterId;
      })();

      logActivity(
        req,
        req.user!,
        'CREATE_INCOMING',
        'incoming_letters',
        `Menambahkan surat masuk ${letterNumber} (${agendaNumber}) dari ${sender}.`,
        createdId
      );

      const created = db
        .prepare(`
          SELECT il.*, lc.code AS category_code, lc.name AS category_name, da.id AS archive_id, da.archive_code,
                 da.cabinet_location, da.shelf_location, da.folder_box
          FROM incoming_letters il
          LEFT JOIN letter_categories lc ON lc.id = il.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
          WHERE il.id = ?
        `)
        .get(createdId);

      res.status(201).json({ item: created });
    } catch (err: unknown) {
      if (uploaded) safeUnlinkDoc(uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const msg = rawMsg.includes('UNIQUE constraint')
        ? 'Nomor agenda atau kode arsip surat masuk sudah digunakan.'
        : rawMsg || 'Gagal menyimpan surat masuk.';
      res.status(rawMsg.includes('UNIQUE constraint') ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.put(
  '/incoming-letters/:id',
  requireAuth,
  requirePermission('incoming_letters', 'edit'),
  docUpload.single('file'),
  (req: AuthedRequest, res) => {
    let uploaded: ReturnType<typeof validateAndPersistUpload> = null;
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM incoming_letters WHERE id = ?`).get(id) as
        | {
            id: number;
            file_path: string | null;
            file_name: string | null;
            file_mime: string | null;
            file_size: number | null;
            agenda_number: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Surat masuk tidak ditemukan.' });
        return;
      }

      const letterNumber = String(req.body?.letter_number || '').trim();
      const agendaNumber = String(req.body?.agenda_number || existing.agenda_number).trim();
      const letterDate = String(req.body?.letter_date || '').trim();
      const receivedDate = String(req.body?.received_date || '').trim();
      const sender = String(req.body?.sender || '').trim();
      const subject = String(req.body?.subject || '').trim();
      const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
      const disposition = String(req.body?.disposition || '').trim();
      const priority = ['biasa', 'penting', 'segera', 'rahasia'].includes(req.body?.priority)
        ? req.body.priority
        : 'biasa';
      const status = ['diterima', 'diproses', 'diarsipkan'].includes(req.body?.status)
        ? req.body.status
        : 'diterima';
      const notes = String(req.body?.notes || '').trim();
      const cabinetLocation = String(req.body?.cabinet_location || '').trim();
      const shelfLocation = String(req.body?.shelf_location || '').trim();
      const folderBox = String(req.body?.folder_box || '').trim();

      if (!letterNumber || !letterDate || !receivedDate || !sender || !subject) {
        res.status(400).json({ error: 'Field wajib surat masuk belum lengkap.' });
        return;
      }

      const dupAgenda = db
        .prepare(`SELECT 1 FROM incoming_letters WHERE agenda_number = ? AND id != ?`)
        .get(agendaNumber, id);
      if (dupAgenda) {
        res.status(409).json({ error: `Nomor agenda ${agendaNumber} sudah digunakan.` });
        return;
      }

      uploaded = validateAndPersistUpload(req.file);
      const nextFilePath = uploaded ? uploaded.file_path : existing.file_path;
      const nextFileName = uploaded ? uploaded.file_name : existing.file_name;
      const nextFileMime = uploaded ? uploaded.file_mime : existing.file_mime;
      const nextFileSize = uploaded ? uploaded.file_size : existing.file_size;

      const cat = categoryId
        ? (db.prepare(`SELECT classification_code FROM letter_categories WHERE id = ?`).get(categoryId) as
            | { classification_code: string }
            | undefined)
        : undefined;

      db.transaction(() => {
        db.prepare(`
          UPDATE incoming_letters SET
            letter_number = ?, agenda_number = ?, letter_date = ?, received_date = ?,
            sender = ?, subject = ?, category_id = ?, disposition = ?, priority = ?,
            status = ?, notes = ?, file_path = ?, file_name = ?, file_mime = ?, file_size = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(
          letterNumber,
          agendaNumber,
          letterDate,
          receivedDate,
          sender,
          subject,
          categoryId,
          disposition,
          priority,
          status,
          notes,
          nextFilePath,
          nextFileName,
          nextFileMime,
          nextFileSize,
          id
        );

        db.prepare(`
          UPDATE letter_agendas SET
            agenda_number = ?, letter_number = ?, recorded_date = ?, letter_date = ?,
            party = ?, subject = ?, category_id = ?
          WHERE letter_type = 'incoming' AND letter_id = ?
        `).run(agendaNumber, letterNumber, receivedDate, letterDate, sender, subject, categoryId, id);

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
          categoryId,
          cat?.classification_code || '',
          cabinetLocation,
          shelfLocation,
          folderBox,
          nextFilePath,
          nextFileName,
          nextFileMime,
          nextFileSize,
          notes,
          id
        );
      })();

      if (uploaded && existing.file_path) {
        safeUnlinkDoc(existing.file_path);
      }

      logActivity(
        req,
        req.user!,
        'UPDATE_INCOMING',
        'incoming_letters',
        `Memperbarui surat masuk ${letterNumber} (${agendaNumber}).`,
        id
      );

      const updated = db
        .prepare(`
          SELECT il.*, lc.code AS category_code, lc.name AS category_name, da.id AS archive_id, da.archive_code,
                 da.cabinet_location, da.shelf_location, da.folder_box
          FROM incoming_letters il
          LEFT JOIN letter_categories lc ON lc.id = il.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
          WHERE il.id = ?
        `)
        .get(id);

      res.json({ item: updated });
    } catch (err: unknown) {
      if (uploaded) safeUnlinkDoc(uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const msg = rawMsg.includes('UNIQUE constraint')
        ? 'Nomor agenda surat masuk sudah digunakan oleh surat lain.'
        : rawMsg || 'Gagal memperbarui surat masuk.';
      res.status(rawMsg.includes('UNIQUE constraint') ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.delete(
  '/incoming-letters/:id',
  requireAuth,
  requirePermission('incoming_letters', 'delete'),
  (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM incoming_letters WHERE id = ?`).get(id) as
        | { id: number; letter_number: string; agenda_number: string; file_path: string | null }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Surat masuk tidak ditemukan.' });
        return;
      }

      db.transaction(() => {
        db.prepare(`DELETE FROM letter_agendas WHERE letter_type = 'incoming' AND letter_id = ?`).run(id);
        db.prepare(`DELETE FROM document_archives WHERE letter_type = 'incoming' AND letter_id = ?`).run(id);
        db.prepare(`DELETE FROM incoming_letters WHERE id = ?`).run(id);
      })();

      safeUnlinkDoc(existing.file_path);
      logActivity(
        req,
        req.user!,
        'DELETE_INCOMING',
        'incoming_letters',
        `Menghapus surat masuk ${existing.letter_number} (${existing.agenda_number}).`,
        id
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete incoming letter error:', err);
      res.status(500).json({ error: 'Gagal menghapus surat masuk.' });
    }
  }
);

// ======================== OUTGOING LETTERS ========================
correspondenceRouter.get(
  '/outgoing-letters/next-numbers',
  requireAuth,
  requirePermission('outgoing_letters', 'create'),
  (req, res) => {
    const dateStr = String(req.query.date || new Date().toISOString().slice(0, 10));
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    let catCode = 'SMPN1';
    if (categoryId) {
      const cat = db.prepare(`SELECT code FROM letter_categories WHERE id = ?`).get(categoryId) as
        | { code: string }
        | undefined;
      if (cat?.code) catCode = cat.code;
    }
    const next = generateNextOutgoingNumbers(dateStr, catCode);
    res.json({ agenda_number: next.agendaNumber, letter_number: next.letterNumber });
  }
);

correspondenceRouter.get(
  '/outgoing-letters',
  requireAuth,
  requirePermission('outgoing_letters', 'view'),
  (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
      const status = String(req.query.status || '').trim();
      const priority = String(req.query.priority || '').trim();
      const dateFrom = String(req.query.date_from || '').trim();
      const dateTo = String(req.query.date_to || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(req.query.page_size) || 15));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (q) {
        conditions.push(`(ol.letter_number LIKE ? OR ol.agenda_number LIKE ? OR ol.recipient LIKE ? OR ol.subject LIKE ? OR ol.notes LIKE ?)`);
        const like = `%${q}%`;
        params.push(like, like, like, like, like);
      }
      if (categoryId) {
        conditions.push(`ol.category_id = ?`);
        params.push(categoryId);
      }
      if (status && status !== 'all') {
        conditions.push(`ol.status = ?`);
        params.push(status);
      }
      if (priority && priority !== 'all') {
        conditions.push(`ol.priority = ?`);
        params.push(priority);
      }
      if (dateFrom) {
        conditions.push(`ol.letter_date >= ?`);
        params.push(dateFrom);
      }
      if (dateTo) {
        conditions.push(`ol.letter_date <= ?`);
        params.push(dateTo);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const total = (
        db.prepare(`SELECT COUNT(*) AS cnt FROM outgoing_letters ol ${whereClause}`).get(...params) as { cnt: number }
      ).cnt;

      const items = db
        .prepare(`
          SELECT
            ol.*,
            lc.code AS category_code,
            lc.name AS category_name,
            lc.classification_code,
            da.id AS archive_id,
            da.archive_code,
            da.cabinet_location,
            da.shelf_location,
            da.folder_box,
            p.full_name AS created_by_name
          FROM outgoing_letters ol
          LEFT JOIN letter_categories lc ON lc.id = ol.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
          LEFT JOIN profiles p ON p.id = ol.created_by
          ${whereClause}
          ORDER BY ol.letter_date DESC, ol.id DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, pageSize, offset);

      res.json({ items, total, page, page_size: pageSize });
    } catch (err) {
      console.error('List outgoing letters error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar surat keluar.' });
    }
  }
);

correspondenceRouter.post(
  '/outgoing-letters',
  requireAuth,
  requirePermission('outgoing_letters', 'create'),
  docUpload.single('file'),
  (req: AuthedRequest, res) => {
    let uploaded: ReturnType<typeof validateAndPersistUpload> = null;
    try {
      const letterDate = String(req.body?.letter_date || '').trim() || new Date().toISOString().slice(0, 10);
      const recipient = String(req.body?.recipient || '').trim();
      const subject = String(req.body?.subject || '').trim();
      const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
      const signerName = String(req.body?.signer_name || '').trim();
      const priority = ['biasa', 'penting', 'segera', 'rahasia'].includes(req.body?.priority)
        ? req.body.priority
        : 'biasa';
      const status = ['konsep', 'terkirim', 'diarsipkan'].includes(req.body?.status)
        ? req.body.status
        : 'terkirim';
      const notes = String(req.body?.notes || '').trim();
      const cabinetLocation = String(req.body?.cabinet_location || 'Lemari B').trim() || 'Lemari B';
      const shelfLocation = String(req.body?.shelf_location || 'Rak 1').trim() || 'Rak 1';
      const folderBox = String(req.body?.folder_box || 'Ordner Surat Keluar').trim() || 'Ordner Surat Keluar';

      if (!recipient || !subject) {
        res.status(400).json({ error: 'Tujuan surat dan perihal wajib diisi.' });
        return;
      }

      const cat = categoryId
        ? (db.prepare(`SELECT code, classification_code FROM letter_categories WHERE id = ?`).get(categoryId) as
            | { code: string; classification_code: string }
            | undefined)
        : undefined;

      const autoNums = generateNextOutgoingNumbers(letterDate, cat?.code || 'SMPN1');
      const letterNumber = String(req.body?.letter_number || '').trim() || autoNums.letterNumber;
      const agendaNumber = String(req.body?.agenda_number || '').trim() || autoNums.agendaNumber;

      uploaded = validateAndPersistUpload(req.file);

      const dup = db
        .prepare(`SELECT 1 FROM outgoing_letters WHERE letter_number = ? OR agenda_number = ?`)
        .get(letterNumber, agendaNumber);
      if (dup) {
        if (uploaded) safeUnlinkDoc(uploaded.file_path);
        res.status(409).json({ error: 'Nomor surat atau nomor agenda keluar sudah terdaftar.' });
        return;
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
            letterNumber,
            agendaNumber,
            letterDate,
            recipient,
            subject,
            categoryId,
            signerName,
            priority,
            status,
            notes,
            uploaded?.file_path ?? null,
            uploaded?.file_name ?? null,
            uploaded?.file_mime ?? null,
            uploaded?.file_size ?? null,
            req.user!.id
          );

        const letterId = Number(result.lastInsertRowid);

        db.prepare(`
          INSERT INTO letter_agendas (
            letter_type, letter_id, agenda_number, letter_number, recorded_date, letter_date,
            party, subject, category_id, created_by
          ) VALUES ('outgoing', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(letterId, agendaNumber, letterNumber, letterDate, letterDate, recipient, subject, categoryId, req.user!.id);

        const archiveCode = generateArchiveCode('outgoing', letterId, letterDate);
        db.prepare(`
          INSERT INTO document_archives (
            archive_code, letter_type, letter_id, category_id, classification_code,
            cabinet_location, shelf_location, folder_box, retention_years,
            file_path, file_name, file_mime, file_size, notes, archived_by
          ) VALUES (?, 'outgoing', ?, ?, ?, ?, ?, ?, 5, ?, ?, ?, ?, ?, ?)
        `).run(
          archiveCode,
          letterId,
          categoryId,
          cat?.classification_code || '',
          cabinetLocation,
          shelfLocation,
          folderBox,
          uploaded?.file_path ?? null,
          uploaded?.file_name ?? null,
          uploaded?.file_mime ?? null,
          uploaded?.file_size ?? null,
          notes,
          req.user!.id
        );

        return letterId;
      })();

      logActivity(
        req,
        req.user!,
        'CREATE_OUTGOING',
        'outgoing_letters',
        `Menambahkan surat keluar ${letterNumber} untuk ${recipient}.`,
        createdId
      );

      const created = db
        .prepare(`
          SELECT ol.*, lc.code AS category_code, lc.name AS category_name, da.id AS archive_id, da.archive_code,
                 da.cabinet_location, da.shelf_location, da.folder_box
          FROM outgoing_letters ol
          LEFT JOIN letter_categories lc ON lc.id = ol.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
          WHERE ol.id = ?
        `)
        .get(createdId);

      res.status(201).json({ item: created });
    } catch (err: unknown) {
      if (uploaded) safeUnlinkDoc(uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const msg = rawMsg.includes('UNIQUE constraint')
        ? 'Nomor surat atau nomor agenda keluar sudah terdaftar.'
        : rawMsg || 'Gagal menyimpan surat keluar.';
      res.status(rawMsg.includes('UNIQUE constraint') ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.put(
  '/outgoing-letters/:id',
  requireAuth,
  requirePermission('outgoing_letters', 'edit'),
  docUpload.single('file'),
  (req: AuthedRequest, res) => {
    let uploaded: ReturnType<typeof validateAndPersistUpload> = null;
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM outgoing_letters WHERE id = ?`).get(id) as
        | {
            id: number;
            letter_number: string;
            agenda_number: string;
            file_path: string | null;
            file_name: string | null;
            file_mime: string | null;
            file_size: number | null;
          }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Surat keluar tidak ditemukan.' });
        return;
      }

      const letterNumber = String(req.body?.letter_number || existing.letter_number).trim();
      const agendaNumber = String(req.body?.agenda_number || existing.agenda_number).trim();
      const letterDate = String(req.body?.letter_date || '').trim();
      const recipient = String(req.body?.recipient || '').trim();
      const subject = String(req.body?.subject || '').trim();
      const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
      const signerName = String(req.body?.signer_name || '').trim();
      const priority = ['biasa', 'penting', 'segera', 'rahasia'].includes(req.body?.priority)
        ? req.body.priority
        : 'biasa';
      const status = ['konsep', 'terkirim', 'diarsipkan'].includes(req.body?.status)
        ? req.body.status
        : 'terkirim';
      const notes = String(req.body?.notes || '').trim();
      const cabinetLocation = String(req.body?.cabinet_location || '').trim();
      const shelfLocation = String(req.body?.shelf_location || '').trim();
      const folderBox = String(req.body?.folder_box || '').trim();

      if (!letterNumber || !letterDate || !recipient || !subject) {
        res.status(400).json({ error: 'Field wajib surat keluar belum lengkap.' });
        return;
      }

      const dup = db
        .prepare(`SELECT 1 FROM outgoing_letters WHERE (letter_number = ? OR agenda_number = ?) AND id != ?`)
        .get(letterNumber, agendaNumber, id);
      if (dup) {
        res.status(409).json({ error: 'Nomor surat atau nomor agenda sudah digunakan surat lain.' });
        return;
      }

      uploaded = validateAndPersistUpload(req.file);
      const nextFilePath = uploaded ? uploaded.file_path : existing.file_path;
      const nextFileName = uploaded ? uploaded.file_name : existing.file_name;
      const nextFileMime = uploaded ? uploaded.file_mime : existing.file_mime;
      const nextFileSize = uploaded ? uploaded.file_size : existing.file_size;

      const cat = categoryId
        ? (db.prepare(`SELECT classification_code FROM letter_categories WHERE id = ?`).get(categoryId) as
            | { classification_code: string }
            | undefined)
        : undefined;

      db.transaction(() => {
        db.prepare(`
          UPDATE outgoing_letters SET
            letter_number = ?, agenda_number = ?, letter_date = ?, recipient = ?, subject = ?,
            category_id = ?, signer_name = ?, priority = ?, status = ?, notes = ?,
            file_path = ?, file_name = ?, file_mime = ?, file_size = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(
          letterNumber,
          agendaNumber,
          letterDate,
          recipient,
          subject,
          categoryId,
          signerName,
          priority,
          status,
          notes,
          nextFilePath,
          nextFileName,
          nextFileMime,
          nextFileSize,
          id
        );

        db.prepare(`
          UPDATE letter_agendas SET
            agenda_number = ?, letter_number = ?, recorded_date = ?, letter_date = ?,
            party = ?, subject = ?, category_id = ?
          WHERE letter_type = 'outgoing' AND letter_id = ?
        `).run(agendaNumber, letterNumber, letterDate, letterDate, recipient, subject, categoryId, id);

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
          categoryId,
          cat?.classification_code || '',
          cabinetLocation,
          shelfLocation,
          folderBox,
          nextFilePath,
          nextFileName,
          nextFileMime,
          nextFileSize,
          notes,
          id
        );
      })();

      if (uploaded && existing.file_path) {
        safeUnlinkDoc(existing.file_path);
      }

      logActivity(
        req,
        req.user!,
        'UPDATE_OUTGOING',
        'outgoing_letters',
        `Memperbarui surat keluar ${letterNumber}.`,
        id
      );

      const updated = db
        .prepare(`
          SELECT ol.*, lc.code AS category_code, lc.name AS category_name, da.id AS archive_id, da.archive_code,
                 da.cabinet_location, da.shelf_location, da.folder_box
          FROM outgoing_letters ol
          LEFT JOIN letter_categories lc ON lc.id = ol.category_id
          LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
          WHERE ol.id = ?
        `)
        .get(id);

      res.json({ item: updated });
    } catch (err: unknown) {
      if (uploaded) safeUnlinkDoc(uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const msg = rawMsg.includes('UNIQUE constraint')
        ? 'Nomor surat atau nomor agenda keluar sudah digunakan surat lain.'
        : rawMsg || 'Gagal memperbarui surat keluar.';
      res.status(rawMsg.includes('UNIQUE constraint') ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.delete(
  '/outgoing-letters/:id',
  requireAuth,
  requirePermission('outgoing_letters', 'delete'),
  (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM outgoing_letters WHERE id = ?`).get(id) as
        | { id: number; letter_number: string; agenda_number: string; file_path: string | null }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Surat keluar tidak ditemukan.' });
        return;
      }

      db.transaction(() => {
        db.prepare(`DELETE FROM letter_agendas WHERE letter_type = 'outgoing' AND letter_id = ?`).run(id);
        db.prepare(`DELETE FROM document_archives WHERE letter_type = 'outgoing' AND letter_id = ?`).run(id);
        db.prepare(`DELETE FROM outgoing_letters WHERE id = ?`).run(id);
      })();

      safeUnlinkDoc(existing.file_path);
      logActivity(
        req,
        req.user!,
        'DELETE_OUTGOING',
        'outgoing_letters',
        `Menghapus surat keluar ${existing.letter_number}.`,
        id
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete outgoing letter error:', err);
      res.status(500).json({ error: 'Gagal menghapus surat keluar.' });
    }
  }
);

// ======================== AGENDAS ========================
correspondenceRouter.get(
  '/agendas',
  requireAuth,
  requirePermission('letter_agendas', 'view'),
  (req, res) => {
    try {
      const type = String(req.query.type || 'all');
      const q = String(req.query.q || '').trim();
      const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
      const dateFrom = String(req.query.date_from || '').trim();
      const dateTo = String(req.query.date_to || '').trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(500, Math.max(5, Number(req.query.page_size) || 20));
      const offset = (page - 1) * pageSize;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (type === 'incoming' || type === 'outgoing') {
        conditions.push(`la.letter_type = ?`);
        params.push(type);
      }
      if (q) {
        conditions.push(`(la.agenda_number LIKE ? OR la.letter_number LIKE ? OR la.party LIKE ? OR la.subject LIKE ?)`);
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      if (categoryId) {
        conditions.push(`la.category_id = ?`);
        params.push(categoryId);
      }
      if (dateFrom) {
        conditions.push(`la.recorded_date >= ?`);
        params.push(dateFrom);
      }
      if (dateTo) {
        conditions.push(`la.recorded_date <= ?`);
        params.push(dateTo);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const total = (
        db.prepare(`SELECT COUNT(*) AS cnt FROM letter_agendas la ${whereClause}`).get(...params) as { cnt: number }
      ).cnt;

      const items = db
        .prepare(`
          SELECT
            la.*,
            lc.code AS category_code,
            lc.name AS category_name,
            da.archive_code,
            da.file_name
          FROM letter_agendas la
          LEFT JOIN letter_categories lc ON lc.id = la.category_id
          LEFT JOIN document_archives da ON da.letter_type = la.letter_type AND da.letter_id = la.letter_id
          ${whereClause}
          ORDER BY la.recorded_date DESC, la.id DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, pageSize, offset);

      res.json({ items, total, page, page_size: pageSize });
    } catch (err) {
      console.error('List agendas error:', err);
      res.status(500).json({ error: 'Gagal memuat agenda persuratan.' });
    }
  }
);

// ======================== ARCHIVES ========================
correspondenceRouter.get('/archives', requireAuth, (req: AuthedRequest, res) => {
  const type = String(req.query.type || 'incoming');
  const permKey = type === 'outgoing' ? 'archive_outgoing' : 'archive_incoming';
  const perm = req.permissions?.[permKey];
  const isPrimarySuper = req.user?.role_code === 'super_admin' && req.user?.is_primary_super_admin === 1;
  if (!isPrimarySuper && (!perm || !perm.view)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk melihat modul arsip ini.' });
    return;
  }

  try {
    const q = String(req.query.q || '').trim();
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const classification = String(req.query.classification || '').trim();
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(5, Number(req.query.page_size) || 15));
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (type === 'incoming' || type === 'outgoing') {
      conditions.push(`da.letter_type = ?`);
      params.push(type);
    }
    if (q) {
      conditions.push(`(
        da.archive_code LIKE ? OR
        da.classification_code LIKE ? OR
        da.cabinet_location LIKE ? OR
        da.folder_box LIKE ? OR
        COALESCE(il.letter_number, ol.letter_number, '') LIKE ? OR
        COALESCE(il.subject, ol.subject, '') LIKE ? OR
        COALESCE(il.sender, ol.recipient, '') LIKE ?
      )`);
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, like);
    }
    if (categoryId) {
      conditions.push(`da.category_id = ?`);
      params.push(categoryId);
    }
    if (classification) {
      conditions.push(`da.classification_code LIKE ?`);
      params.push(`%${classification}%`);
    }
    if (dateFrom) {
      conditions.push(`COALESCE(il.letter_date, ol.letter_date) >= ?`);
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push(`COALESCE(il.letter_date, ol.letter_date) <= ?`);
      params.push(dateTo);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const baseFrom = `
      FROM document_archives da
      LEFT JOIN incoming_letters il ON da.letter_type = 'incoming' AND da.letter_id = il.id
      LEFT JOIN outgoing_letters ol ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
      LEFT JOIN letter_categories lc ON lc.id = da.category_id
      LEFT JOIN profiles p ON p.id = da.archived_by
    `;

    const total = (
      db.prepare(`SELECT COUNT(*) AS cnt ${baseFrom} ${whereClause}`).get(...params) as { cnt: number }
    ).cnt;

    const items = db
      .prepare(`
        SELECT
          da.*,
          COALESCE(il.letter_number, ol.letter_number) AS letter_number,
          COALESCE(il.agenda_number, ol.agenda_number) AS agenda_number,
          COALESCE(il.letter_date, ol.letter_date) AS letter_date,
          COALESCE(il.sender, ol.recipient) AS party,
          COALESCE(il.subject, ol.subject) AS subject,
          lc.code AS category_code,
          lc.name AS category_name,
          p.full_name AS archived_by_name
        ${baseFrom}
        ${whereClause}
        ORDER BY da.archived_at DESC, da.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pageSize, offset);

    res.json({ items, total, page, page_size: pageSize });
  } catch (err) {
    console.error('List archives error:', err);
    res.status(500).json({ error: 'Gagal memuat arsip dokumen.' });
  }
});

correspondenceRouter.put('/archives/:id', requireAuth, docUpload.single('file'), (req: AuthedRequest, res) => {
  let uploaded: ReturnType<typeof validateAndPersistUpload> = null;
  try {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM document_archives WHERE id = ?`).get(id) as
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

    if (!existing) {
      res.status(404).json({ error: 'Data arsip tidak ditemukan.' });
      return;
    }

    const permKey = existing.letter_type === 'outgoing' ? 'archive_outgoing' : 'archive_incoming';
    const isPrimarySuper = req.user?.role_code === 'super_admin' && req.user?.is_primary_super_admin === 1;
    if (!isPrimarySuper && !req.permissions?.[permKey]?.edit) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengubah arsip ini.' });
      return;
    }

    const classificationCode = String(req.body?.classification_code ?? '').trim();
    const cabinetLocation = String(req.body?.cabinet_location || 'Lemari A').trim();
    const shelfLocation = String(req.body?.shelf_location || 'Rak 1').trim();
    const folderBox = String(req.body?.folder_box || 'Ordner 01').trim();
    const retentionYears = Math.min(50, Math.max(1, Number(req.body?.retention_years) || 5));
    const notes = String(req.body?.notes ?? '').trim();

    uploaded = validateAndPersistUpload(req.file);
    const nextFilePath = uploaded ? uploaded.file_path : existing.file_path;
    const nextFileName = uploaded ? uploaded.file_name : existing.file_name;
    const nextFileMime = uploaded ? uploaded.file_mime : existing.file_mime;
    const nextFileSize = uploaded ? uploaded.file_size : existing.file_size;

    db.transaction(() => {
      db.prepare(`
        UPDATE document_archives SET
          classification_code = ?, cabinet_location = ?, shelf_location = ?,
          folder_box = ?, retention_years = ?, notes = ?,
          file_path = ?, file_name = ?, file_mime = ?, file_size = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(
        classificationCode,
        cabinetLocation,
        shelfLocation,
        folderBox,
        retentionYears,
        notes,
        nextFilePath,
        nextFileName,
        nextFileMime,
        nextFileSize,
        id
      );

      if (uploaded) {
        if (existing.letter_type === 'incoming') {
          db.prepare(`
            UPDATE incoming_letters SET file_path = ?, file_name = ?, file_mime = ?, file_size = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(nextFilePath, nextFileName, nextFileMime, nextFileSize, existing.letter_id);
        } else {
          db.prepare(`
            UPDATE outgoing_letters SET file_path = ?, file_name = ?, file_mime = ?, file_size = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(nextFilePath, nextFileName, nextFileMime, nextFileSize, existing.letter_id);
        }
      }
    })();

    if (uploaded && existing.file_path) {
      safeUnlinkDoc(existing.file_path);
    }

    logActivity(
      req,
      req.user!,
      'UPDATE_ARCHIVE',
      permKey,
      `Memperbarui klasifikasi & lokasi arsip ${existing.archive_code} (${cabinetLocation} / ${shelfLocation} / ${folderBox}).`,
      id
    );

    res.json({ ok: true });
  } catch (err: unknown) {
    if (uploaded) safeUnlinkDoc(uploaded.file_path);
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui data arsip.';
    res.status(400).json({ error: msg });
  }
});

// ======================== GLOBAL SEARCH & TRACKING ========================
correspondenceRouter.get(
  '/search',
  requireAuth,
  requirePermission('search_tracking', 'view'),
  (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const letterNumber = String(req.query.letter_number || '').trim();
      const subject = String(req.query.subject || '').trim();
      const party = String(req.query.party || '').trim();
      const type = String(req.query.type || 'all');
      const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
      const dateFrom = String(req.query.date_from || '').trim();
      const dateTo = String(req.query.date_to || '').trim();

      const baseSubquery = `
        SELECT
          il.id AS letter_id,
          'incoming' AS letter_type,
          il.letter_number,
          il.agenda_number,
          il.letter_date,
          il.received_date AS recorded_date,
          il.sender AS party,
          il.subject,
          il.category_id,
          COALESCE(lc.code, '-') AS category_code,
          COALESCE(lc.name, 'Umum') AS category_name,
          il.priority,
          il.status,
          il.notes,
          il.file_path,
          il.file_name,
          il.file_mime,
          il.file_size,
          da.id AS archive_id,
          da.archive_code,
          da.classification_code,
          da.cabinet_location,
          da.shelf_location,
          da.folder_box,
          da.retention_years
        FROM incoming_letters il
        LEFT JOIN letter_categories lc ON lc.id = il.category_id
        LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
        UNION ALL
        SELECT
          ol.id AS letter_id,
          'outgoing' AS letter_type,
          ol.letter_number,
          ol.agenda_number,
          ol.letter_date,
          ol.letter_date AS recorded_date,
          ol.recipient AS party,
          ol.subject,
          ol.category_id,
          COALESCE(lc.code, '-') AS category_code,
          COALESCE(lc.name, 'Umum') AS category_name,
          ol.priority,
          ol.status,
          ol.notes,
          ol.file_path,
          ol.file_name,
          ol.file_mime,
          ol.file_size,
          da.id AS archive_id,
          da.archive_code,
          da.classification_code,
          da.cabinet_location,
          da.shelf_location,
          da.folder_box,
          da.retention_years
        FROM outgoing_letters ol
        LEFT JOIN letter_categories lc ON lc.id = ol.category_id
        LEFT JOIN document_archives da ON da.letter_type = 'outgoing' AND da.letter_id = ol.id
      `;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (type === 'incoming' || type === 'outgoing') {
        conditions.push(`t.letter_type = ?`);
        params.push(type);
      }
      if (q) {
        conditions.push(`(t.letter_number LIKE ? OR t.agenda_number LIKE ? OR t.subject LIKE ? OR t.party LIKE ? OR t.archive_code LIKE ? OR t.notes LIKE ?)`);
        const like = `%${q}%`;
        params.push(like, like, like, like, like, like);
      }
      if (letterNumber) {
        conditions.push(`(t.letter_number LIKE ? OR t.agenda_number LIKE ?)`);
        params.push(`%${letterNumber}%`, `%${letterNumber}%`);
      }
      if (subject) {
        conditions.push(`t.subject LIKE ?`);
        params.push(`%${subject}%`);
      }
      if (party) {
        conditions.push(`t.party LIKE ?`);
        params.push(`%${party}%`);
      }
      if (categoryId) {
        conditions.push(`t.category_id = ?`);
        params.push(categoryId);
      }
      if (dateFrom) {
        conditions.push(`t.letter_date >= ?`);
        params.push(dateFrom);
      }
      if (dateTo) {
        conditions.push(`t.letter_date <= ?`);
        params.push(dateTo);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const items = db
        .prepare(`SELECT * FROM (${baseSubquery}) AS t ${whereClause} ORDER BY t.recorded_date DESC, t.letter_id DESC LIMIT 200`)
        .all(...params);

      res.json({ items, total: items.length });
    } catch (err) {
      console.error('Global search error:', err);
      res.status(500).json({ error: 'Gagal melakukan pencarian dokumen.' });
    }
  }
);

// ======================== REPORTS ========================
correspondenceRouter.get(
  '/reports',
  requireAuth,
  requirePermission('reports', 'view'),
  (req, res) => {
    try {
      const reportType = String(req.query.type || 'combined'); // incoming | outgoing | combined
      const periodMode = String(req.query.period_mode || 'all'); // all | range | monthly | yearly
      const dateFrom = String(req.query.date_from || '').trim();
      const dateTo = String(req.query.date_to || '').trim();
      const month = String(req.query.month || '').trim(); // YYYY-MM
      const year = String(req.query.year || '').trim(); // YYYY
      const categoryId = req.query.category_id ? Number(req.query.category_id) : null;

      const buildWhere = (dateCol: string, alias: string) => {
        const conds: string[] = [];
        const p: unknown[] = [];
        if (periodMode === 'range') {
          if (dateFrom) {
            conds.push(`${alias}.${dateCol} >= ?`);
            p.push(dateFrom);
          }
          if (dateTo) {
            conds.push(`${alias}.${dateCol} <= ?`);
            p.push(dateTo);
          }
        } else if (periodMode === 'monthly' && month) {
          conds.push(`substr(${alias}.${dateCol}, 1, 7) = ?`);
          p.push(month);
        } else if (periodMode === 'yearly' && year) {
          conds.push(`substr(${alias}.${dateCol}, 1, 4) = ?`);
          p.push(year);
        }
        if (categoryId) {
          conds.push(`${alias}.category_id = ?`);
          p.push(categoryId);
        }
        return { clause: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params: p };
      };

      const items: Array<Record<string, unknown>> = [];

      if (reportType === 'incoming' || reportType === 'combined') {
        const w = buildWhere('received_date', 'il');
        const rows = db
          .prepare(`
            SELECT
              il.id,
              'incoming' AS letter_type,
              'Surat Masuk' AS letter_type_label,
              il.agenda_number,
              il.letter_number,
              il.letter_date,
              il.received_date AS recorded_date,
              il.sender AS party,
              il.subject,
              COALESCE(lc.code, '-') AS category_code,
              COALESCE(lc.name, 'Umum') AS category_name,
              il.status,
              il.notes,
              da.archive_code,
              da.cabinet_location,
              da.shelf_location,
              da.folder_box
            FROM incoming_letters il
            LEFT JOIN letter_categories lc ON lc.id = il.category_id
            LEFT JOIN document_archives da ON da.letter_type = 'incoming' AND da.letter_id = il.id
            ${w.clause}
            ORDER BY il.received_date ASC, il.id ASC
          `)
          .all(...w.params) as Array<Record<string, unknown>>;
        items.push(...rows);
      }

      if (reportType === 'outgoing' || reportType === 'combined') {
        const w = buildWhere('letter_date', 'ol');
        const rows = db
          .prepare(`
            SELECT
              ol.id,
              'outgoing' AS letter_type,
              'Surat Keluar' AS letter_type_label,
              ol.agenda_number,
              ol.letter_number,
              ol.letter_date,
              ol.letter_date AS recorded_date,
              ol.recipient AS party,
              ol.subject,
              COALESCE(lc.code, '-') AS category_code,
              COALESCE(lc.name, 'Umum') AS category_name,
              ol.status,
              ol.notes,
              da.archive_code,
              da.cabinet_location,
              da.shelf_location,
              da.folder_box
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

      const summary = {
        total: items.length,
        incoming_count: items.filter((r) => r.letter_type === 'incoming').length,
        outgoing_count: items.filter((r) => r.letter_type === 'outgoing').length,
      };

      res.json({ items, summary });
    } catch (err) {
      console.error('Reports error:', err);
      res.status(500).json({ error: 'Gagal menyusun data laporan.' });
    }
  }
);

// ======================== AUTHENTICATED DOCUMENT FILE SERVING ========================
correspondenceRouter.get('/files/documents/:letterType/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const letterType = req.params.letterType;
    const id = Number(req.params.id);
    const isDownload = req.query.download === '1';

    if (letterType !== 'incoming' && letterType !== 'outgoing') {
      res.status(400).json({ error: 'Jenis dokumen tidak valid.' });
      return;
    }

    const isPrimarySuper = req.user?.role_code === 'super_admin' && req.user?.is_primary_super_admin === 1;
    const action = isDownload ? 'download' : 'view';
    const hasAccess =
      isPrimarySuper ||
      Boolean(req.permissions?.[letterType === 'incoming' ? 'incoming_letters' : 'outgoing_letters']?.[action]) ||
      Boolean(req.permissions?.[letterType === 'incoming' ? 'archive_incoming' : 'archive_outgoing']?.[action]) ||
      Boolean(req.permissions?.search_tracking?.[action]);

    if (!hasAccess) {
      res.status(403).json({ error: 'Anda tidak memiliki izin untuk mengakses dokumen ini.' });
      return;
    }

    const row = (
      letterType === 'incoming'
        ? db.prepare(`SELECT file_path, file_name, file_mime FROM incoming_letters WHERE id = ?`).get(id)
        : db.prepare(`SELECT file_path, file_name, file_mime FROM outgoing_letters WHERE id = ?`).get(id)
    ) as { file_path: string | null; file_name: string | null; file_mime: string | null } | undefined;

    if (!row || !row.file_path) {
      res.status(404).json({ error: 'Dokumen lampiran belum diunggah untuk surat ini.' });
      return;
    }

    const safeFile = path.basename(row.file_path);
    const resolved = path.resolve(DOCS_UPLOAD_DIR, safeFile);
    if (!resolved.startsWith(DOCS_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File dokumen tidak ditemukan di penyimpanan server.' });
      return;
    }

    const safeDownloadName = (row.file_name || safeFile).replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', row.file_mime || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`
    );
    res.sendFile(resolved);
  } catch (err) {
    console.error('Serve document error:', err);
    res.status(500).json({ error: 'Gagal membuka dokumen.' });
  }
});
