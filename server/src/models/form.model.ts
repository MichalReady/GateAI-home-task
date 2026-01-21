import mongoose, { Schema, Types, Document, Model } from "mongoose";

/** Status enums */
export type StorageStatus = "missing" | "uploaded";
export type PushState = "not_requested" | "queued" | "in_progress" | "succeeded" | "failed";

/** DTO-like shapes stored in mongo */
export interface FormData {
  patientFullName: string;
  patientId: string;
  dateOfBirth: string; // or Date
  contactName: string;
  contactPhone: string;
}

export interface FileSubdoc {
  _id: Types.ObjectId;
  originalName: string;
  fileVersion: number;
  storage: {
    status: StorageStatus;
    storageKey: string | null;
    uploadedAt: Date | null;
  };
  push: {
    requested: boolean;
    state: PushState;
    pushedAt: Date | null;
    lastError: string | null;
    attempts: number;
  };
}

export interface FormDoc extends Document {
  formVersion: number;
  formData: FormData;
  files: Types.DocumentArray<FileSubdoc & Document>;
  createdAt: Date;
    updatedAt: Date;
    
}

const FileSchema = new Schema<FileSubdoc>(
  {
    originalName: { type: String, required: true },
    fileVersion: { type: Number, required: true, default: 0 },

    storage: {
      status: { type: String, enum: ["missing", "uploaded"], default: "missing" },
      storageKey: { type: String, default: null },
      uploadedAt: { type: Date, default: null }
    },

    push: {
      requested: { type: Boolean, default: false },
      state: {
        type: String,
        enum: ["not_requested", "queued", "in_progress", "succeeded", "failed"],
        default: "not_requested"
      },
      pushedAt: { type: Date, default: null },
      lastError: { type: String, default: null },
      attempts: { type: Number, default: 0 }
    }
  },
  { _id: true }
);

const FormSchema = new Schema<FormDoc>(
  {
    clientId: { type: String, required: true, unique: true, index: true },
    formVersion: { type: Number, required: true, default: 0 },
    formData: {
      patientFullName: { type: String, default: "" },
      patientId: { type: String, default: "" },
      dateOfBirth: { type: String, default: "" },
      contactName: { type: String, default: "" },
      contactPhone: { type: String, default: "" }
    },
    files: { type: [FileSchema], default: [] }
  },
  { timestamps: true }
);

export const FormModel: Model<FormDoc> = mongoose.model<FormDoc>("Form", FormSchema);
