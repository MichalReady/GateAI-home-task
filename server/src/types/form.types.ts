export type UploadStatus = "pending" | "uploaded" | "failed";
export type PushStatus = "idle" | "queued" | "pushing" | "pushed" | "failed";

export type FileItem = {
  fileId: string;
  originalName: string;
  storage: { path: string };

  uploadStatus: UploadStatus;
  pushStatus: PushStatus;

  selectedForPush: boolean;
  pushError: string | null;

  audit: {
    createdAt: Date;
    updatedAt: Date;
    updatedBy: "server" | "client" | "worker";
  };

  pushingMeta: {
    lockedAt: Date | null;
    lockedBy: string | null;
    lastAttemptAt: Date | null;
    attempts: number;
  };
};

export type FormFields = {
  patientFullName: string;
  patientId: string;
  dateOfBirth: string;   // בשביל מהירות: string ISO
  contactName: string;
  contactPhone: string;
};

export type FormDoc = {
  rev: number;
  form: FormFields;
  files: FileItem[];
  meta: { createdAt: Date; updatedAt: Date };
};
