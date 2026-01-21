import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export type FormFieldKey =
  | 'patientFullName'
  | 'patientId'
  | 'dateOfBirth'
  | 'contactName'
  | 'contactPhone';

export type PushState = 'not_requested' | 'queued' | 'in_progress' | 'succeeded' | 'failed';
export type UploadStatus = 'missing' | 'uploaded';

export interface FormShape {
  patientFullName: string;
  patientId: string;
  dateOfBirth: string;
  contactName: string;
  contactPhone: string;
}

export interface FileVm {
  fileId: string;
  originalName: string;

  // נוח ל-UI
  uploadStatus: UploadStatus;
  pushStatus: PushState;
  selectedForPush: boolean;

  // אם תרצי בעתיד OCC לקבצים
  fileVersion?: number;
}

export interface FormDoc {
  id: string;
  clientId: string;
  formVersion: number;
  form: FormShape;
  files: FileVm[];
}

export type PatchFormReq = {
  expectedFormVersion: number;
  patch: Partial<FormShape>;
};

export type PushReq = {
  expectedFormVersion: number;
  formPatch: Partial<FormShape>;
};

@Injectable({ providedIn: 'root' })
export class FormsApiService {
  // שימי לב: התאימי לבסיס ה-URL שלך
  private readonly base = 'http://localhost:3000/forms';

  constructor(private http: HttpClient) {}

  private async request<T>(obs: any): Promise<T> {
    try {
      return await firstValueFrom(obs);
    } catch (e) {
      // נזרוק את HttpErrorResponse הלאה כדי שתוכלי לבדוק status בקומפוננטה
      throw e;
    }
  }

  /** GET existing by clientId (404 => not found) */
  getByClientId(clientId: string): Promise<FormDoc> {
    return this.request<FormDoc>(this.http.get<FormDoc>(`${this.base}/${clientId}`));
  }

  /**
   * PATCH only form fields with OCC
   * Body: { expectedFormVersion, patch }
   */
  patchFormByClientId(clientId: string, body: PatchFormReq): Promise<FormDoc> {
    return this.request<FormDoc>(this.http.patch<FormDoc>(`${this.base}/${clientId}`, body));
  }

  /**
   * Upload files (FormData)
   * Server should return updated doc
   */
  uploadFilesByClientId(clientId: string, fd: FormData): Promise<FormDoc> {
    return this.request<FormDoc>(this.http.post<FormDoc>(`${this.base}/${clientId}/files`, fd));
  }

  /**
   * Select/unselect file for push
   * Server should return updated doc
   */
  setFileSelection(
    clientId: string,
    fileId: string,
    selected: boolean,
    expectedFileVersion: number,
  ): Promise<FormDoc> {
    return this.request<FormDoc>(
      this.http.patch<FormDoc>(`${this.base}/${clientId}/files/${fileId}/selection`, {
        selected,
        expectedFileVersion,
      }),
    );
  }

  /**
   * Push button: save + request push
   * Body: { expectedFormVersion, formPatch }
   */
  pushByClientId(clientId: string, body: PushReq): Promise<FormDoc> {
    return this.request<FormDoc>(this.http.post<FormDoc>(`${this.base}/${clientId}/push`, body));
  }
}
