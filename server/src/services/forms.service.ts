import mongoose from "mongoose";
import { FormModel, FormDoc, FormData, PushState } from "../models/form.model.js";

/** HTTP 409 error used for optimistic concurrency conflicts (OCC). */
export class ConflictError extends Error {
  status = 409 as const;
  constructor(message = "Version conflict") {
    super(message);
    this.name = "ConflictError";
  }
}

/** HTTP 404 error used when form/file cannot be found. */
export class NotFoundError extends Error {
  status = 404 as const;
  constructor(message = "Not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** Lean return type helper (enough for our use; keeps _id). */
type LeanForm = Omit<FormDoc, keyof Document> & { _id: any };

const FORM_FIELDS: (keyof FormData)[] = [
  "patientFullName",
  "patientId",
  "dateOfBirth",
  "contactName",
  "contactPhone",
];

function assertObjectId(id: string, what: string) {
  if (!mongoose.isValidObjectId(id)) throw new NotFoundError(`Invalid ${what}`);
}

function pickFormDataPatch(patch: Partial<FormData>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FORM_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, k)) {
      out[`formData.${k}`] = (patch as any)[k] ?? "";
    }
  }
  return out;
}

/**
 * Update form fields using optimistic concurrency control (OCC).
 * - Requires expectedFormVersion.
 * - Increments formVersion on successful update.
 */
export async function updateFormData(params: {
  formId: string;
  expectedFormVersion: number;
  patch: Partial<FormData>;
}): Promise<LeanForm> {
  const { formId, expectedFormVersion, patch } = params;

  assertObjectId(formId, "formId");

  const setObj = pickFormDataPatch(patch);

  // If patch is empty, just return current document (no version change).
  if (Object.keys(setObj).length === 0) {
    const doc = await FormModel.findById(formId).lean<LeanForm>().exec();
    if (!doc) throw new NotFoundError();
    return doc;
  }

  const updated = await FormModel.findOneAndUpdate(
    { _id: formId, formVersion: expectedFormVersion },
    { $set: setObj, $inc: { formVersion: 1 } },
    { new: true }
  )
    .lean<LeanForm>()
    .exec();

  if (!updated) {
    const exists = await FormModel.exists({ _id: formId }).exec();
    if (!exists) throw new NotFoundError();
    throw new ConflictError("Form was modified by another process");
  }

  return updated;
}

/**
 * Mark a file as uploaded (simulates internal storage completion).
 * - Requires expectedFileVersion to prevent overwriting concurrent updates.
 * - Increments fileVersion on success.
 */
export async function markFileUploaded(params: {
  formId: string;
  fileId: string;
  expectedFileVersion: number;
  storageKey: string;
  originalName: string;
}): Promise<LeanForm> {
  const { formId, fileId, expectedFileVersion, storageKey, originalName } = params;

  assertObjectId(formId, "formId");
  assertObjectId(fileId, "fileId");

  const updated = await FormModel.findOneAndUpdate(
    { _id: formId, "files._id": fileId, "files.fileVersion": expectedFileVersion },
    {
      $set: {
        "files.$.originalName": originalName,
        "files.$.storage.status": "uploaded",
        "files.$.storage.storageKey": storageKey,
        "files.$.storage.uploadedAt": new Date(),
      },
      $inc: { "files.$.fileVersion": 1 },
    },
    { new: true }
  )
    .lean<LeanForm>()
    .exec();

  if (!updated) {
    const exists = await FormModel.exists({ _id: formId, "files._id": fileId }).exec();
    if (!exists) throw new NotFoundError("Form/file not found");
    throw new ConflictError("File was modified by another process");
  }

  return updated;
}

/**
 * Client selects a file to be pushed (requested=true) and queues it (state=queued).
 * - Requires expectedFileVersion.
 * - Only allowed if file is already uploaded.
 */
export async function requestFilePush(params: {
  formId: string;
  fileId: string;
  expectedFileVersion: number;
}): Promise<LeanForm> {
  const { formId, fileId, expectedFileVersion } = params;

  assertObjectId(formId, "formId");
  assertObjectId(fileId, "fileId");

  const updated = await FormModel.findOneAndUpdate(
    {
      _id: formId,
      files: {
        $elemMatch: {
          _id: fileId,
          fileVersion: expectedFileVersion,
          "storage.status": "uploaded",
        },
      },
    },
    {
      $set: {
        "files.$.push.requested": true,
        "files.$.push.state": "queued",
        "files.$.push.lastError": null,
      },
      $inc: { "files.$.fileVersion": 1 },
    },
    { new: true }
  )
    .lean<LeanForm>()
    .exec();

  if (!updated) {
    const exists = await FormModel.exists({ _id: formId, "files._id": fileId }).exec();
    if (!exists) throw new NotFoundError("Form/file not found");
    throw new ConflictError("Cannot request push (version conflict or file not uploaded)");
  }

  return updated;
}

/**
 * Automation updates the push state for a file (simulates puppeteer worker).
 * - Requires expectedFileVersion (OCC per file).
 * - Increments fileVersion on success.
 * - Sets pushedAt / lastError / requested flags based on nextState.
 */
export async function updateFilePushState(params: {
  formId: string;
  fileId: string;
  expectedFileVersion: number;
  nextState: Exclude<PushState, "not_requested">; // queued|in_progress|succeeded|failed
  errorMessage?: string | null;
}): Promise<LeanForm> {
  const { formId, fileId, expectedFileVersion, nextState, errorMessage = null } = params;

  assertObjectId(formId, "formId");
  assertObjectId(fileId, "fileId");

  const allowedNext: PushState[] = ["queued", "in_progress", "succeeded", "failed", "not_requested"];
  if (!allowedNext.includes(nextState)) throw new Error("Invalid nextState");

  const update: any = {
    $set: {
      "files.$.push.state": nextState,
    },
    $inc: {
      "files.$.fileVersion": 1,
    },
  };

  // Track attempts only when work starts
  if (nextState === "in_progress") {
    update.$inc["files.$.push.attempts"] = 1;
  }

  if (nextState === "succeeded") {
    update.$set["files.$.push.pushedAt"] = new Date();
    update.$set["files.$.push.lastError"] = null;
    update.$set["files.$.push.requested"] = false; // remove from queue after success
  }

  if (nextState === "failed") {
    update.$set["files.$.push.lastError"] = errorMessage || "Unknown error";
    update.$set["files.$.push.requested"] = false; // choose false to avoid infinite retries
  }

  const updated = await FormModel.findOneAndUpdate(
    {
      _id: formId,
      "files._id": fileId,
      "files.fileVersion": expectedFileVersion,
      "files.storage.status": "uploaded",
    },
    update,
    { new: true }
  )
    .lean<LeanForm>()
    .exec();

  if (!updated) {
    const exists = await FormModel.exists({ _id: formId, "files._id": fileId }).exec();
    if (!exists) throw new NotFoundError("Form/file not found");
    throw new ConflictError("Push status update conflict (fileVersion mismatch)");
  }

  return updated;
}

/**
 * Push button behavior: Save form (OCC) + queue all selected files (requested=true) atomically.
 * - Requires expectedFormVersion.
 * - Increments formVersion on success.
 * - Uses arrayFilters so we update only eligible files (uploaded + requested=true).
 */
export async function pushForm(params: {
  formId: string;
  expectedFormVersion: number;
  formPatch: Partial<FormData>;
}): Promise<LeanForm> {
  const { formId, expectedFormVersion, formPatch } = params;

  assertObjectId(formId, "formId");

  const setObj = pickFormDataPatch(formPatch);

  const updated = await FormModel.findOneAndUpdate(
    { _id: formId, formVersion: expectedFormVersion },
    {
      $set: {
        ...setObj,
        "files.$[f].push.state": "queued",
        "files.$[f].push.lastError": null,
      },
      $inc: { formVersion: 1 },
    },
    {
      new: true,
      arrayFilters: [
        {
          "f.storage.status": "uploaded",
          "f.push.requested": true,
          // optional: only queue if not already running/succeeded
          "f.push.state": { $in: ["not_requested", "failed", "queued"] },
        },
      ],
    }
  )
    .lean<LeanForm>()
    .exec();

  if (!updated) {
    const exists = await FormModel.exists({ _id: formId }).exec();
    if (!exists) throw new NotFoundError();
    throw new ConflictError("Form was modified by another process");
  }

  return updated;
}
