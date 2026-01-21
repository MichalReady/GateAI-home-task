import { Router } from 'express';
import multer from 'multer';
import { FormModel } from '../models/form.model';

const upload = multer({ storage: multer.memoryStorage() });
export const formRouter = Router();

/** Basic request logging (helps debugging quickly). */
formRouter.use((req, _res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

/**
 * GET /forms/:clientId
 * Purpose: Fetch the current form state by clientId (UUID).
 * Concurrency: Safe read; returns 404 if not created yet.
 */
formRouter.get('/:clientId', async (req, res) => {
  try {
    const doc = await FormModel.findOne({ clientId: req.params.clientId }).lean().exec();
    if (!doc) return res.status(404).json({ error: 'NotFound' });
    return res.json(mapToClientDoc(doc));
  } catch (err) {
    console.error('GET /:clientId ERROR:', err);
    return res.status(500).json({ error: 'InternalServerError' });
  }
});

/**
 * PATCH /forms/:clientId
 * Purpose: Autosave / update form fields using optimistic concurrency control (OCC).
 * Body: { expectedFormVersion: number, patch: Partial<FormData> }
 * Concurrency: Fails with 409 if formVersion changed since the client read it.
 */
formRouter.patch('/:clientId', async (req, res) => {
  try {
    const { expectedFormVersion, patch } = req.body || {};
    const clientId = req.params.clientId;

    // Create-on-first-save (upsert behavior)
    const existing = await FormModel.findOne({ clientId }).lean().exec();

    if (!existing) {
      const created = await FormModel.create({
        clientId,
        formVersion: 0,
        formData: emptyFormData(),
        files: [],
      });

      const createdLean = await FormModel.findById(created._id).lean().exec();
      return res.json(mapToClientDoc(createdLean));
    }

    if (existing.formVersion !== expectedFormVersion) {
      return res.status(409).json({ error: 'Conflict', message: 'Form version conflict' });
    }

    const updated = await FormModel.findOneAndUpdate(
      { _id: existing._id, formVersion: expectedFormVersion },
      { $set: prefixPatchToFormData(patch), $inc: { formVersion: 1 } },
      { new: true },
    )
      .lean()
      .exec();

    return res.json(mapToClientDoc(updated));
  } catch (err) {
    console.error('PATCH /:clientId ERROR:', err);
    return res.status(500).json({ error: 'InternalServerError' });
  }
});

/**
 * POST /forms/:clientId/files
 * Purpose: Upload files (multipart/form-data) and register them as "uploaded" in DB.
 * Concurrency: Safe append; returns updated form doc so UI updates immediately.
 * Notes: This demo stores metadata only; not real file storage.
 */
formRouter.post('/:clientId/files', upload.array('files'), async (req, res) => {
  try {
    const clientId = req.params.clientId;
    const files = (req.files as Express.Multer.File[]) || [];

    if (!files.length) return res.status(400).json({ error: 'NoFiles' });

    let form = await FormModel.findOne({ clientId }).exec();
    if (!form) {
      form = await FormModel.create({
        clientId,
        formVersion: 0,
        formData: emptyFormData(),
        files: [],
      });
    }

    // Simulate internal storage upload: add new file entries as uploaded
    for (const f of files) {
      form.files.push({
        originalName: f.originalname,
        fileVersion: 0,
        storage: {
          status: 'uploaded',
          storageKey: `mock/${form._id}/${Date.now()}-${f.originalname}`,
          uploadedAt: new Date(),
        },
        push: {
          requested: false,
          state: 'not_requested',
          pushedAt: null,
          lastError: null,
          attempts: 0,
        },
      } as any);
    }

    await form.save();

    const lean = await FormModel.findById(form._id).lean().exec();
    return res.json(mapToClientDoc(lean));
  } catch (err) {
    console.error('POST /:clientId/files ERROR:', err);
    return res.status(500).json({ error: 'InternalServerError' });
  }
});

/**
 * PATCH /forms/:clientId/files/:fileId/selection
 * Purpose: Select/unselect a file for push (queue intent) using OCC per file.
 * Body: { selected: boolean, expectedFileVersion: number }
 * Concurrency: Fails with 409 if fileVersion changed since the client read it.
 */
formRouter.patch('/:clientId/files/:fileId/selection', async (req, res) => {
  try {
    const { clientId, fileId } = req.params;
    const { selected, expectedFileVersion } = req.body || {};

    if (typeof selected !== 'boolean' || typeof expectedFileVersion !== 'number') {
      return res.status(400).json({ error: 'BadRequest', message: 'selected + expectedFileVersion required' });
    }

    // Atomic update + OCC on the specific file subdocument
    const updated = await FormModel.findOneAndUpdate(
      {
        clientId,
        files: { $elemMatch: { _id: fileId, fileVersion: expectedFileVersion } },
      },
      {
        $set: {
          'files.$.push.requested': selected,
          'files.$.push.state': selected ? 'queued' : 'not_requested',
          'files.$.push.lastError': null,
        },
        $inc: { 'files.$.fileVersion': 1 },
      },
      { new: true },
    )
      .lean()
      .exec();

    if (!updated) {
      // Could be: form not found, file not found, or version mismatch.
      // Return 409 because the important case here is OCC mismatch.
      return res.status(409).json({ error: 'Conflict', message: 'File version conflict or file not found' });
    }

    return res.json(mapToClientDoc(updated));
  } catch (err) {
    console.error('PATCH selection ERROR:', err);
    return res.status(500).json({ error: 'InternalServerError' });
  }
});

/**
 * POST /forms/:clientId/push
 * Purpose: Save current form fields (OCC) AND request push for selected files.
 * Body: { expectedFormVersion: number, formPatch: Partial<FormData> }
 * Concurrency:
 *  - Fails with 409 if formVersion changed since the client read it.
 *  - Does NOT modify fileVersion here (selection already did); only queues based on requested=true.
 */
formRouter.post('/:clientId/push', async (req, res) => {
  try {
    const clientId = req.params.clientId;
    const { expectedFormVersion, formPatch } = req.body || {};

    if (typeof expectedFormVersion !== 'number') {
      return res.status(400).json({ error: 'BadRequest', message: 'expectedFormVersion required' });
    }

    const existing = await FormModel.findOne({ clientId }).lean().exec();

    if (!existing) {
      // create on first push
      const created = await FormModel.create({
        clientId,
        formVersion: 0,
        formData: emptyFormData(),
        files: [],
      });

      const createdLean = await FormModel.findById(created._id).lean().exec();
      return res.json(mapToClientDoc(createdLean));
    }

    if (existing.formVersion !== expectedFormVersion) {
      return res.status(409).json({ error: 'Conflict', message: 'Form version conflict' });
    }

    // Save form + queue selected files in one atomic update
    const updated = await FormModel.findOneAndUpdate(
      { _id: existing._id, formVersion: expectedFormVersion },
      {
        $set: {
          ...prefixPatchToFormData(formPatch),
          // Queue all files that are already marked requested=true and uploaded
          'files.$[f].push.state': 'queued',
          'files.$[f].push.lastError': null,
        },
        $inc: { formVersion: 1 },
      },
      {
        new: true,
        arrayFilters: [{ 'f.push.requested': true, 'f.storage.status': 'uploaded' }],
      },
    )
      .lean()
      .exec();

    return res.json(mapToClientDoc(updated));
  } catch (err) {
    console.error('POST push ERROR:', err);
    return res.status(500).json({ error: 'InternalServerError' });
  }
});

/* ------------------ helpers ------------------ */

function emptyFormData() {
  return {
    patientFullName: '',
    patientId: '',
    dateOfBirth: '',
    contactName: '',
    contactPhone: '',
  };
}

function prefixPatchToFormData(patch: any) {
  const allowed = ['patientFullName', 'patientId', 'dateOfBirth', 'contactName', 'contactPhone'];
  const setObj: any = {};
  for (const k of allowed) {
    if (patch && k in patch) setObj[`formData.${k}`] = patch[k] ?? '';
  }
  return setObj;
}

function mapToClientDoc(doc: any) {
  return {
    id: String(doc._id),
    clientId: doc.clientId,
    formVersion: doc.formVersion,
    form: {
      patientFullName: doc.formData?.patientFullName ?? '',
      patientId: doc.formData?.patientId ?? '',
      dateOfBirth: doc.formData?.dateOfBirth ?? '',
      contactName: doc.formData?.contactName ?? '',
      contactPhone: doc.formData?.contactPhone ?? '',
    },
    files: (doc.files ?? []).map((f: any) => ({
      fileId: String(f._id),
      originalName: f.originalName,
      uploadStatus: f.storage?.status ?? 'missing',
      pushStatus: f.push?.state ?? 'not_requested',
      selectedForPush: !!f.push?.requested,
      fileVersion: f.fileVersion,
    })),
  };
}
