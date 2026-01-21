import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { FormsApiService, FormDoc } from '../../services/forms-api';

type FormFieldKey =
  | 'patientFullName'
  | 'patientId'
  | 'dateOfBirth'
  | 'contactName'
  | 'contactPhone';

function getClientFormId(): string {
  const key = 'clientFormId';
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

@Component({
  selector: 'app-patient-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './patient-form.html',
  styleUrls: ['./patient-form.scss'],
})
export class PatientFormComponent implements OnInit {
  readonly clientFormId = getClientFormId();

  doc: FormDoc | null = null;

  loading = false;
  saving = false;
  error: string | null = null;

  readonly form;

  // כדי לא לשלוח autosave אם הערך לא השתנה
  private lastSaved: Partial<Record<FormFieldKey, any>> = {};

  constructor(
    private fb: FormBuilder,
    private api: FormsApiService,
  ) {
    this.form = this.fb.nonNullable.group({
      patientFullName: ['', Validators.required],
      patientId: ['', Validators.required],
      dateOfBirth: ['', Validators.required],
      contactName: ['', Validators.required],
      contactPhone: ['', Validators.required],
    });
  }

  async ngOnInit() {
    this.loading = true;
    this.error = null;

    try {
      const existing = await this.api.getByClientId(this.clientFormId);
      this.setDoc(existing);
      this.form.patchValue(existing.form, { emitEvent: false });

      // initialize lastSaved baseline
      for (const k of Object.keys(existing.form) as FormFieldKey[]) {
        this.lastSaved[k] = (existing.form as any)[k];
      }
    } catch (e: any) {
      if (e?.status !== 404) this.error = 'שגיאה בטעינת הטופס';
      this.doc = null; // 404 => מתחילים טופס ריק
    } finally {
      this.loading = false;
    }
  }

  private setDoc(doc: FormDoc) {
    this.doc = doc;
  }

  private isConflict(e: any) {
    return e?.status === 409;
  }

  private async refreshDocAndSyncForm() {
    const latest = await this.api.getByClientId(this.clientFormId);
    this.setDoc(latest);
    this.form.patchValue(latest.form, { emitEvent: false });

    // refresh lastSaved baseline
    for (const k of Object.keys(latest.form) as FormFieldKey[]) {
      this.lastSaved[k] = (latest.form as any)[k];
    }
  }

  private expectedFormVersion(): number {
    // אם אין doc עדיין, השרת יצור/יכניס בהתאם — כאן שולחים 0
    return this.doc?.formVersion ?? 0;
  }

  async autosaveField(field: FormFieldKey) {
    if (this.form.get(field)?.invalid) return;

    const value = this.form.get(field)?.value ?? '';

    // לא שולחים אם אין שינוי
    if (this.lastSaved[field] === value) return;

    this.error = null;
    this.saving = true;

    try {
      const updated = await this.api.patchFormByClientId(this.clientFormId, {
        expectedFormVersion: this.expectedFormVersion(),
        patch: { [field]: value } as any,
      });

      this.setDoc(updated);
      this.lastSaved[field] = value;
    } catch (e: any) {
      if (this.isConflict(e)) {
        await this.refreshDocAndSyncForm();
        this.error = 'הטופס עודכן ממקום אחר. נטען מצב עדכני.';
        return;
      }
      this.error = 'שגיאת שמירה';
    } finally {
      this.saving = false;
    }
  }

  async onPickFiles(ev: Event) {
    const input = ev.target as HTMLInputElement;
    if (!input.files?.length) return;

    this.error = null;
    this.saving = true;

    try {
      const fd = new FormData();
      for (const f of Array.from(input.files)) fd.append('files', f);

      // מומלץ: השרת יוצר/מעדכן doc ומחזיר אותו
      const updated = await this.api.uploadFilesByClientId(this.clientFormId, fd);
      this.setDoc(updated);

      input.value = '';
    } catch (e: any) {
      if (this.isConflict(e)) {
        await this.refreshDocAndSyncForm();
        this.error = 'הטופס עודכן ממקום אחר. נטען מצב עדכני.';
        return;
      }
      this.error = 'שגיאה בהעלאת קבצים';
    } finally {
      this.saving = false;
    }
  }

  async toggleSelectForPush(f: any, ev: Event) {
    const checked = (ev.target as HTMLInputElement).checked;

    this.error = null;
    this.saving = true;

    try {
      const expectedFileVersion = f.fileVersion ?? 0;
      this.doc = await this.api.setFileSelection(
        this.clientFormId,
        f.fileId,
        checked,
        expectedFileVersion,
      );
    } catch (e: any) {
      this.error =
        e?.status === 409 ? 'הקובץ עודכן במקביל. טוען מצב עדכני...' : 'שגיאה בעדכון בחירת קובץ';
      if (e?.status === 409) {
        this.doc = await this.api.getByClientId(this.clientFormId);
      }
    } finally {
      this.saving = false;
    }
  }

  trackByFileId(_i: number, f: any) {
    return f.fileId;
  }
}
