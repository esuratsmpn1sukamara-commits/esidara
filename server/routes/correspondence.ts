import crypto from 'crypto';
import path from 'path';
import express from 'express';
import multer from 'multer';
import {
  logActivity,
  requireAuth,
  requirePermission,
  type AuthedRequest,
} from '../auth.ts';
import {
  createIncomingLetter,
  createOutgoingLetter,
  deleteIncomingLetter,
  deleteOutgoingLetter,
  getAppSettings,
  getArchiveById,
  getCategoryById,
  getDashboardSummary,
  getIncomingLetterById,
  getLetterFileRecord,
  getOutgoingLetterById,
  getReportData,
  globalSearch,
  isIncomingAgendaTaken,
  isOutgoingNumberOrAgendaTaken,
  listAgendas,
  listArchives,
  listIncomingLetters,
  listOutgoingLetters,
  nextIncomingAgendaNumber,
  nextOutgoingNumbers,
  updateArchive,
  updateIncomingLetter,
  updateOutgoingLetter,
} from '../store.ts';
import { deleteBinaryFile, readBinaryFile, saveBinaryFile } from '../supabase.ts';

export const correspondenceRouter = express.Router();

// Store in memory first so we can enforce dynamic app_settings.max_upload_mb & allowed_mime_types!
const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

interface UploadedDocInfo {
  file_path: string;
  file_name: string;
  file_mime: string;
  file_size: number;
}

async function validateAndPersistUpload(file: Express.Multer.File | undefined): Promise<UploadedDocInfo | null> {
  if (!file) return null;
  const settings = await getAppSettings();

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
  await saveBinaryFile('documents', storedName, file.buffer, file.mimetype || 'application/octet-stream');

  return {
    file_path: storedName,
    file_name: path.basename(file.originalname || storedName),
    file_mime: file.mimetype,
    file_size: file.size,
  };
}

// ======================== DASHBOARD ========================
correspondenceRouter.get('/dashboard', requireAuth, requirePermission('dashboard', 'view'), async (req, res) => {
  try {
    const year = String(req.query.year || new Date().getFullYear());
    const data = await getDashboardSummary(year);
    res.json(data);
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
  async (req, res) => {
    try {
      const dateStr = String(req.query.date || new Date().toISOString().slice(0, 10));
      const agendaNumber = await nextIncomingAgendaNumber(dateStr);
      res.json({ agenda_number: agendaNumber });
    } catch (err) {
      console.error('Next incoming agenda error:', err);
      res.status(500).json({ error: 'Gagal menghasilkan nomor agenda masuk.' });
    }
  }
);

correspondenceRouter.get(
  '/incoming-letters',
  requireAuth,
  requirePermission('incoming_letters', 'view'),
  async (req, res) => {
    try {
      const data = await listIncomingLetters({
        q: String(req.query.q || '').trim(),
        categoryId: req.query.category_id ? Number(req.query.category_id) : null,
        status: String(req.query.status || '').trim(),
        priority: String(req.query.priority || '').trim(),
        dateFrom: String(req.query.date_from || '').trim(),
        dateTo: String(req.query.date_to || '').trim(),
        page: Math.max(1, Number(req.query.page) || 1),
        pageSize: Math.min(100, Math.max(5, Number(req.query.page_size) || 15)),
      });
      res.json(data);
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
  async (req: AuthedRequest, res) => {
    let uploaded: UploadedDocInfo | null = null;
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

      uploaded = await validateAndPersistUpload(req.file);
      const requestedAgenda = String(req.body?.agenda_number || '').trim();
      const agendaNumber = requestedAgenda || (await nextIncomingAgendaNumber(receivedDate));

      if (await isIncomingAgendaTaken(agendaNumber)) {
        if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
        res.status(409).json({ error: `Nomor agenda ${agendaNumber} sudah digunakan.` });
        return;
      }

      const cat = categoryId ? await getCategoryById(categoryId) : null;

      const created = await createIncomingLetter({
        letter_number: letterNumber,
        agenda_number: agendaNumber,
        letter_date: letterDate,
        received_date: receivedDate,
        sender,
        subject,
        category_id: categoryId,
        classification_code: cat?.classification_code || '',
        disposition,
        priority,
        status,
        notes,
        cabinet_location: cabinetLocation,
        shelf_location: shelfLocation,
        folder_box: folderBox,
        file_path: uploaded?.file_path ?? null,
        file_name: uploaded?.file_name ?? null,
        file_mime: uploaded?.file_mime ?? null,
        file_size: uploaded?.file_size ?? null,
        created_by: req.user!.id,
      });

      logActivity(
        req,
        req.user!,
        'CREATE_INCOMING',
        'incoming_letters',
        `Menambahkan surat masuk ${letterNumber} (${agendaNumber}) dari ${sender}.`,
        Number(created.id)
      );

      res.status(201).json({ item: created });
    } catch (err: unknown) {
      if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const isUnique = rawMsg.includes('UNIQUE constraint');
      const msg = isUnique
        ? 'Nomor agenda atau kode arsip surat masuk sudah digunakan.'
        : rawMsg || 'Gagal menyimpan surat masuk.';
      res.status(isUnique ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.put(
  '/incoming-letters/:id',
  requireAuth,
  requirePermission('incoming_letters', 'edit'),
  docUpload.single('file'),
  async (req: AuthedRequest, res) => {
    let uploaded: UploadedDocInfo | null = null;
    try {
      const id = Number(req.params.id);
      const existing = await getIncomingLetterById(id);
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

      if (await isIncomingAgendaTaken(agendaNumber, id)) {
        res.status(409).json({ error: `Nomor agenda ${agendaNumber} sudah digunakan.` });
        return;
      }

      uploaded = await validateAndPersistUpload(req.file);
      const prevFilePath = (existing.file_path as string | null) ?? null;
      const nextFilePath = uploaded ? uploaded.file_path : prevFilePath;
      const nextFileName = uploaded ? uploaded.file_name : ((existing.file_name as string | null) ?? null);
      const nextFileMime = uploaded ? uploaded.file_mime : ((existing.file_mime as string | null) ?? null);
      const nextFileSize = uploaded ? uploaded.file_size : ((existing.file_size as number | null) ?? null);

      const cat = categoryId ? await getCategoryById(categoryId) : null;

      const updated = await updateIncomingLetter(id, {
        letter_number: letterNumber,
        agenda_number: agendaNumber,
        letter_date: letterDate,
        received_date: receivedDate,
        sender,
        subject,
        category_id: categoryId,
        classification_code: cat?.classification_code || '',
        disposition,
        priority,
        status,
        notes,
        cabinet_location: cabinetLocation,
        shelf_location: shelfLocation,
        folder_box: folderBox,
        file_path: nextFilePath,
        file_name: nextFileName,
        file_mime: nextFileMime,
        file_size: nextFileSize,
      });

      if (uploaded && prevFilePath) {
        await deleteBinaryFile('documents', prevFilePath);
      }

      logActivity(
        req,
        req.user!,
        'UPDATE_INCOMING',
        'incoming_letters',
        `Memperbarui surat masuk ${letterNumber} (${agendaNumber}).`,
        id
      );

      res.json({ item: updated });
    } catch (err: unknown) {
      if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const isUnique = rawMsg.includes('UNIQUE constraint');
      const msg = isUnique
        ? 'Nomor agenda surat masuk sudah digunakan oleh surat lain.'
        : rawMsg || 'Gagal memperbarui surat masuk.';
      res.status(isUnique ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.delete(
  '/incoming-letters/:id',
  requireAuth,
  requirePermission('incoming_letters', 'delete'),
  async (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await getIncomingLetterById(id);
      if (!existing) {
        res.status(404).json({ error: 'Surat masuk tidak ditemukan.' });
        return;
      }

      await deleteIncomingLetter(id);
      await deleteBinaryFile('documents', (existing.file_path as string | null) ?? null);

      logActivity(
        req,
        req.user!,
        'DELETE_INCOMING',
        'incoming_letters',
        `Menghapus surat masuk ${String(existing.letter_number)} (${String(existing.agenda_number)}).`,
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
  async (req, res) => {
    try {
      const dateStr = String(req.query.date || new Date().toISOString().slice(0, 10));
      const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
      let catCode = 'SMPN1';
      if (categoryId) {
        const cat = await getCategoryById(categoryId);
        if (cat?.code) catCode = cat.code;
      }
      const next = await nextOutgoingNumbers(dateStr, catCode);
      res.json({ agenda_number: next.agendaNumber, letter_number: next.letterNumber });
    } catch (err) {
      console.error('Next outgoing numbers error:', err);
      res.status(500).json({ error: 'Gagal menghasilkan nomor surat keluar.' });
    }
  }
);

correspondenceRouter.get(
  '/outgoing-letters',
  requireAuth,
  requirePermission('outgoing_letters', 'view'),
  async (req, res) => {
    try {
      const data = await listOutgoingLetters({
        q: String(req.query.q || '').trim(),
        categoryId: req.query.category_id ? Number(req.query.category_id) : null,
        status: String(req.query.status || '').trim(),
        priority: String(req.query.priority || '').trim(),
        dateFrom: String(req.query.date_from || '').trim(),
        dateTo: String(req.query.date_to || '').trim(),
        page: Math.max(1, Number(req.query.page) || 1),
        pageSize: Math.min(100, Math.max(5, Number(req.query.page_size) || 15)),
      });
      res.json(data);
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
  async (req: AuthedRequest, res) => {
    let uploaded: UploadedDocInfo | null = null;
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

      const cat = categoryId ? await getCategoryById(categoryId) : null;
      const autoNums = await nextOutgoingNumbers(letterDate, cat?.code || 'SMPN1');
      const letterNumber = String(req.body?.letter_number || '').trim() || autoNums.letterNumber;
      const agendaNumber = String(req.body?.agenda_number || '').trim() || autoNums.agendaNumber;

      uploaded = await validateAndPersistUpload(req.file);

      if (await isOutgoingNumberOrAgendaTaken(letterNumber, agendaNumber)) {
        if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
        res.status(409).json({ error: 'Nomor surat atau nomor agenda keluar sudah terdaftar.' });
        return;
      }

      const created = await createOutgoingLetter({
        letter_number: letterNumber,
        agenda_number: agendaNumber,
        letter_date: letterDate,
        recipient,
        subject,
        category_id: categoryId,
        classification_code: cat?.classification_code || '',
        signer_name: signerName,
        priority,
        status,
        notes,
        cabinet_location: cabinetLocation,
        shelf_location: shelfLocation,
        folder_box: folderBox,
        file_path: uploaded?.file_path ?? null,
        file_name: uploaded?.file_name ?? null,
        file_mime: uploaded?.file_mime ?? null,
        file_size: uploaded?.file_size ?? null,
        created_by: req.user!.id,
      });

      logActivity(
        req,
        req.user!,
        'CREATE_OUTGOING',
        'outgoing_letters',
        `Menambahkan surat keluar ${letterNumber} untuk ${recipient}.`,
        Number(created.id)
      );

      res.status(201).json({ item: created });
    } catch (err: unknown) {
      if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const isUnique = rawMsg.includes('UNIQUE constraint');
      const msg = isUnique
        ? 'Nomor surat atau nomor agenda keluar sudah terdaftar.'
        : rawMsg || 'Gagal menyimpan surat keluar.';
      res.status(isUnique ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.put(
  '/outgoing-letters/:id',
  requireAuth,
  requirePermission('outgoing_letters', 'edit'),
  docUpload.single('file'),
  async (req: AuthedRequest, res) => {
    let uploaded: UploadedDocInfo | null = null;
    try {
      const id = Number(req.params.id);
      const existing = await getOutgoingLetterById(id);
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

      if (await isOutgoingNumberOrAgendaTaken(letterNumber, agendaNumber, id)) {
        res.status(409).json({ error: 'Nomor surat atau nomor agenda sudah digunakan surat lain.' });
        return;
      }

      uploaded = await validateAndPersistUpload(req.file);
      const prevFilePath = (existing.file_path as string | null) ?? null;
      const nextFilePath = uploaded ? uploaded.file_path : prevFilePath;
      const nextFileName = uploaded ? uploaded.file_name : ((existing.file_name as string | null) ?? null);
      const nextFileMime = uploaded ? uploaded.file_mime : ((existing.file_mime as string | null) ?? null);
      const nextFileSize = uploaded ? uploaded.file_size : ((existing.file_size as number | null) ?? null);

      const cat = categoryId ? await getCategoryById(categoryId) : null;

      const updated = await updateOutgoingLetter(id, {
        letter_number: letterNumber,
        agenda_number: agendaNumber,
        letter_date: letterDate,
        recipient,
        subject,
        category_id: categoryId,
        classification_code: cat?.classification_code || '',
        signer_name: signerName,
        priority,
        status,
        notes,
        cabinet_location: cabinetLocation,
        shelf_location: shelfLocation,
        folder_box: folderBox,
        file_path: nextFilePath,
        file_name: nextFileName,
        file_mime: nextFileMime,
        file_size: nextFileSize,
      });

      if (uploaded && prevFilePath) {
        await deleteBinaryFile('documents', prevFilePath);
      }

      logActivity(
        req,
        req.user!,
        'UPDATE_OUTGOING',
        'outgoing_letters',
        `Memperbarui surat keluar ${letterNumber}.`,
        id
      );

      res.json({ item: updated });
    } catch (err: unknown) {
      if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
      const rawMsg = err instanceof Error ? err.message : '';
      const isUnique = rawMsg.includes('UNIQUE constraint');
      const msg = isUnique
        ? 'Nomor surat atau nomor agenda keluar sudah digunakan surat lain.'
        : rawMsg || 'Gagal memperbarui surat keluar.';
      res.status(isUnique ? 409 : 400).json({ error: msg });
    }
  }
);

correspondenceRouter.delete(
  '/outgoing-letters/:id',
  requireAuth,
  requirePermission('outgoing_letters', 'delete'),
  async (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await getOutgoingLetterById(id);
      if (!existing) {
        res.status(404).json({ error: 'Surat keluar tidak ditemukan.' });
        return;
      }

      await deleteOutgoingLetter(id);
      await deleteBinaryFile('documents', (existing.file_path as string | null) ?? null);

      logActivity(
        req,
        req.user!,
        'DELETE_OUTGOING',
        'outgoing_letters',
        `Menghapus surat keluar ${String(existing.letter_number)}.`,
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
  async (req, res) => {
    try {
      const data = await listAgendas({
        type: String(req.query.type || 'all'),
        q: String(req.query.q || '').trim(),
        categoryId: req.query.category_id ? Number(req.query.category_id) : null,
        dateFrom: String(req.query.date_from || '').trim(),
        dateTo: String(req.query.date_to || '').trim(),
        page: Math.max(1, Number(req.query.page) || 1),
        pageSize: Math.min(500, Math.max(5, Number(req.query.page_size) || 20)),
      });
      res.json(data);
    } catch (err) {
      console.error('List agendas error:', err);
      res.status(500).json({ error: 'Gagal memuat agenda persuratan.' });
    }
  }
);

// ======================== ARCHIVES ========================
correspondenceRouter.get('/archives', requireAuth, async (req: AuthedRequest, res) => {
  const type = String(req.query.type || 'incoming');
  const permKey = type === 'outgoing' ? 'archive_outgoing' : 'archive_incoming';
  const perm = req.permissions?.[permKey];
  const isPrimarySuper = req.user?.role_code === 'super_admin' && req.user?.is_primary_super_admin === 1;
  if (!isPrimarySuper && (!perm || !perm.view)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk melihat modul arsip ini.' });
    return;
  }

  try {
    const data = await listArchives({
      type,
      q: String(req.query.q || '').trim(),
      categoryId: req.query.category_id ? Number(req.query.category_id) : null,
      classification: String(req.query.classification || '').trim(),
      dateFrom: String(req.query.date_from || '').trim(),
      dateTo: String(req.query.date_to || '').trim(),
      page: Math.max(1, Number(req.query.page) || 1),
      pageSize: Math.min(200, Math.max(5, Number(req.query.page_size) || 15)),
    });
    res.json(data);
  } catch (err) {
    console.error('List archives error:', err);
    res.status(500).json({ error: 'Gagal memuat arsip dokumen.' });
  }
});

correspondenceRouter.put('/archives/:id', requireAuth, docUpload.single('file'), async (req: AuthedRequest, res) => {
  let uploaded: UploadedDocInfo | null = null;
  try {
    const id = Number(req.params.id);
    const existing = await getArchiveById(id);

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

    uploaded = await validateAndPersistUpload(req.file);
    const nextFilePath = uploaded ? uploaded.file_path : existing.file_path;
    const nextFileName = uploaded ? uploaded.file_name : existing.file_name;
    const nextFileMime = uploaded ? uploaded.file_mime : existing.file_mime;
    const nextFileSize = uploaded ? uploaded.file_size : existing.file_size;

    await updateArchive(id, existing.letter_type, existing.letter_id, {
      classification_code: classificationCode,
      cabinet_location: cabinetLocation,
      shelf_location: shelfLocation,
      folder_box: folderBox,
      retention_years: retentionYears,
      notes,
      file_path: nextFilePath,
      file_name: nextFileName,
      file_mime: nextFileMime,
      file_size: nextFileSize,
      hasNewFile: Boolean(uploaded),
    });

    if (uploaded && existing.file_path) {
      await deleteBinaryFile('documents', existing.file_path);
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
    if (uploaded) await deleteBinaryFile('documents', uploaded.file_path);
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui data arsip.';
    res.status(400).json({ error: msg });
  }
});

// ======================== GLOBAL SEARCH & TRACKING ========================
correspondenceRouter.get(
  '/search',
  requireAuth,
  requirePermission('search_tracking', 'view'),
  async (req, res) => {
    try {
      const data = await globalSearch({
        q: String(req.query.q || '').trim(),
        letterNumber: String(req.query.letter_number || '').trim(),
        subject: String(req.query.subject || '').trim(),
        party: String(req.query.party || '').trim(),
        type: String(req.query.type || 'all'),
        categoryId: req.query.category_id ? Number(req.query.category_id) : null,
        dateFrom: String(req.query.date_from || '').trim(),
        dateTo: String(req.query.date_to || '').trim(),
      });
      res.json(data);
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
  async (req, res) => {
    try {
      const data = await getReportData({
        reportType: String(req.query.type || 'combined'),
        periodMode: String(req.query.period_mode || 'all'),
        dateFrom: String(req.query.date_from || '').trim(),
        dateTo: String(req.query.date_to || '').trim(),
        month: String(req.query.month || '').trim(),
        year: String(req.query.year || '').trim(),
        categoryId: req.query.category_id ? Number(req.query.category_id) : null,
      });
      res.json(data);
    } catch (err) {
      console.error('Reports error:', err);
      res.status(500).json({ error: 'Gagal menyusun data laporan.' });
    }
  }
);

// ======================== AUTHENTICATED DOCUMENT FILE SERVING ========================
correspondenceRouter.get('/files/documents/:letterType/:id', requireAuth, async (req: AuthedRequest, res) => {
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

    const row = await getLetterFileRecord(letterType, id);
    if (!row || !row.file_path) {
      res.status(404).json({ error: 'Dokumen lampiran belum diunggah untuk surat ini.' });
      return;
    }

    const safeFile = path.basename(row.file_path);
    const file = await readBinaryFile('documents', safeFile);
    if (!file) {
      res.status(404).json({ error: 'File dokumen tidak ditemukan di penyimpanan server.' });
      return;
    }

    const safeDownloadName = (row.file_name || safeFile).replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', row.file_mime || file.contentType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`
    );
    res.send(file.buffer);
  } catch (err) {
    console.error('Serve document error:', err);
    res.status(500).json({ error: 'Gagal membuka dokumen.' });
  }
});
