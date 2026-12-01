import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, signal } from '@angular/core';
import { api } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { currency, downloadCsv, hueOf, initials, prettyDate, sum, today } from '@/lib/format';
import { lookupStore, lookups } from '@/lib/lookups';
import type { Employee, Id, NamedEntity } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { currentUserName } from '@/lib/session';
import { watch } from '@/lib/store';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiCombobox } from '@/ui/combobox';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon, type IconName } from '@/ui/icon';
import { UiModal } from '@/ui/modal';
import { UiNumberInput } from '@/ui/number-input';
import { UiBadge, UiEmpty, UiField, UiPageHeader, UiSkeleton } from '@/ui/primitives';
import { UiStat } from '@/ui/stat';
import { config } from '@/lib/config';

type Key = number | string | null;

interface EmployeeDraft {
  employeeCode: string;
  employeeName: string;
  fatherName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string;
  mobileNumber: string;
  email: string;
  nidNumber: string;
  presentAddress: string;
  branchId: Key;
  departmentId: Key;
  joiningDate: string;
  salary: number;
  isActive: boolean;
}

type TextKey = 'fatherName' | 'dateOfBirth' | 'bloodGroup' | 'mobileNumber' | 'email' | 'nidNumber' | 'joiningDate' | 'presentAddress';

const FILE_INPUT =
  'ctl h-auto min-w-0 flex-1 py-1.5 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-[12px] file:font-medium file:text-brand-text';

function swatch(name: string): string {
  return `linear-gradient(135deg, oklch(0.5 0.14 ${hueOf(name)}), oklch(0.44 0.17 ${(hueOf(name) + 45) % 360}))`;
}

@Component({
  selector: 'app-employees',
  imports: [
    NgTemplateOutlet,
    UiButton,
    UiCombobox,
    UiFilterBar,
    UiIcon,
    UiModal,
    UiNumberInput,
    UiBadge,
    UiEmpty,
    UiField,
    UiPageHeader,
    UiSkeleton,
    UiStat,
  ],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="briefcase" title="Employees" subtitle="The team behind the counter, with branch, department and payroll basics.">
        <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">New employee</ui-button>
      </ui-page-header>

      <div class="grid gap-4 sm:grid-cols-3">
        <ui-stat label="Headcount" [value]="rows().length" format="integer" icon="users" [series]="1" />
        <ui-stat label="Active" [value]="activeCount()" format="integer" icon="checkCircle" [series]="3" />
        <ui-stat label="Monthly payroll" [value]="payroll()" prefix="৳" icon="money" [series]="6" />
      </div>

      <ui-filter-bar
        [(search)]="search"
        searchLabel="Find an employee"
        placeholder="Name, code, mobile, email…"
        (refresh)="reload()"
        (exported)="exportCsv()"
        (printed)="printReport()"
      >
        <div class="w-44">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="emp-branch">Branch</label>
          <select id="emp-branch" class="ctl" [value]="branchFilter()" (change)="branchFilter.set($any($event.target).value)">
            <option value="">All branches</option>
            @for (branch of state().branches; track branch.id) {
              <option [value]="branch.id">{{ branch.name }}</option>
            }
          </select>
        </div>
      </ui-filter-bar>

      @if (store.loading()) {
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          @for (n of skeletons; track n) {
            <ui-skeleton [count]="1" [height]="132" />
          }
        </div>
      } @else if (filtered().length) {
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          @for (person of filtered(); track person.id; let i = $index) {
            @let source = photoOf(person);
            <article
              class="surface-card stagger group relative overflow-hidden p-4 transition-[box-shadow,border-color] duration-300 hover:border-line-strong hover:shadow-card"
              [style.--i]="i"
            >
              <div class="flex items-start gap-3.5">
                <span
                  class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl text-[15px] font-semibold text-white transition-transform duration-300 group-hover:scale-105"
                  [style.background]="swatch(person.employeeName)"
                >
                  @if (source) {
                    <img [src]="source" alt="" class="size-full object-cover" (error)="markBroken(person.id)" />
                  } @else {
                    {{ initials(person.employeeName) }}
                  }
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <h2 class="truncate text-[14.5px] font-semibold text-ink">{{ person.employeeName }}</h2>
                      <p class="truncate font-mono text-[11.5px] text-brand-text">{{ person.employeeCode }}</p>
                    </div>
                    <ui-badge [tone]="person.isActive ? 'pos' : 'neutral'">{{ person.isActive ? 'Active' : 'Inactive' }}</ui-badge>
                  </div>
                  <p class="mt-1.5 truncate text-[12.5px] text-muted">
                    {{ person.departmentName || '—' }} · {{ person.branchName || '—' }}
                  </p>
                </div>
              </div>

              <dl class="mt-3.5 grid grid-cols-2 gap-2 text-[12px]">
                @for (fact of facts(person); track fact.label) {
                  <!-- dl > div may hold only dt/dd, so the icon lives inside the dd. -->
                  <div class="text-muted">
                    <dt class="sr-only">{{ fact.label }}</dt>
                    <dd class="flex min-w-0 items-center gap-1.5">
                      <ui-icon [name]="fact.icon" [size]="13" />
                      <span class="truncate">{{ fact.value }}</span>
                    </dd>
                  </div>
                }
              </dl>

              <div
                class="mt-3.5 flex items-center gap-1 border-t border-line pt-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 max-lg:opacity-100"
              >
                <ui-button can="edit" variant="ghost" size="sm" icon="edit" (pressed)="openEditor(person)">Edit</ui-button>
                <ui-button variant="ghost" size="sm" icon="file" (pressed)="openDocuments(person)">
                  Documents ({{ person.documents.length }})
                </ui-button>
                <span class="flex-1"></span>
                <ui-button can="delete" variant="ghost" size="icon" icon="trash" [ariaLabel]="'Delete ' + person.employeeName" (pressed)="remove(person)" />
              </div>
            </article>
          }
        </div>
      } @else {
        <div class="surface-card">
          <ui-empty title="No employees match" message="Adjust the search, or add the first team member." icon="briefcase" />
        </div>
      }

      <ui-modal
        [(open)]="editorOpen"
        size="lg"
        [heading]="editing() ? 'Edit employee' : 'New employee'"
        subheading="Create and update are multipart on the API — files ride along with the fields."
      >
        @if (draft(); as form) {
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ui-field label="Employee code" for="e-code" [required]="true">
              <input id="e-code" data-autofocus type="text" class="ctl" [value]="form.employeeCode" (input)="set('employeeCode', $any($event.target).value)" />
            </ui-field>
            <ui-field label="Full name" for="e-name" [required]="true" class="sm:col-span-2">
              <input id="e-name" type="text" class="ctl" [value]="form.employeeName" (input)="set('employeeName', $any($event.target).value)" />
            </ui-field>
            <ng-container *ngTemplateOutlet="text; context: { label: 'Father\\'s name', key: 'fatherName', id: 'e-father' }" />
            <ng-template #text let-label="label" let-key="key" let-id="id" let-type="type" let-wide="wide">
              <ui-field [label]="label" [for]="id" [class]="wide ? 'sm:col-span-2' : ''">
                <input [id]="id" [type]="type ?? 'text'" class="ctl" [value]="form[asText(key)]" (input)="set(asText(key), $any($event.target).value)" />
              </ui-field>
            </ng-template>
            <ng-container *ngTemplateOutlet="text; context: { label: 'Date of birth', key: 'dateOfBirth', id: 'e-dob', type: 'date' }" />
            <ui-field label="Gender" for="e-gender">
              <select id="e-gender" class="ctl" [value]="form.gender" (change)="set('gender', $any($event.target).value)">
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </ui-field>
            <ng-container *ngTemplateOutlet="text; context: { label: 'Blood group', key: 'bloodGroup', id: 'e-blood' }" />
            <ng-container *ngTemplateOutlet="text; context: { label: 'Mobile number', key: 'mobileNumber', id: 'e-mobile', type: 'tel' }" />
            <ng-container *ngTemplateOutlet="text; context: { label: 'Email', key: 'email', id: 'e-email', type: 'email' }" />
            <ng-container *ngTemplateOutlet="text; context: { label: 'NID number', key: 'nidNumber', id: 'e-nid' }" />
            <ui-field label="Branch" for="e-branch">
              <ui-combobox
                inputId="e-branch"
                [options]="state().branches"
                [labelOf]="nameOf"
                [keyOf]="idOf"
                [value]="form.branchId"
                (valueChange)="set('branchId', $event)"
                placeholder="Assign a branch"
              />
            </ui-field>
            <ui-field label="Department" for="e-department">
              <ui-combobox
                inputId="e-department"
                [options]="state().departments"
                [labelOf]="nameOf"
                [keyOf]="idOf"
                [value]="form.departmentId"
                (valueChange)="set('departmentId', $event)"
                placeholder="Assign a department"
              />
            </ui-field>
            <ng-container *ngTemplateOutlet="text; context: { label: 'Joining date', key: 'joiningDate', id: 'e-joining', type: 'date' }" />
            <ui-field label="Salary" for="e-salary">
              <ui-number-input inputId="e-salary" [value]="form.salary" (valueChange)="set('salary', $event)" />
            </ui-field>
            <ng-container
              *ngTemplateOutlet="text; context: { label: 'Present address', key: 'presentAddress', id: 'e-address', wide: true }"
            />
            @if (uploads) {
            <ui-field
              label="Photo"
              for="e-photo"
              [hint]="editing() ? 'Leave empty to keep the current photo.' : 'Sent as PhotoFile in the multipart body.'"
            >
              <div class="flex items-center gap-3">
                @if (photoPreview()) {
                  <img [src]="photoPreview()" alt="Current employee photo" class="size-11 shrink-0 rounded-xl border border-line object-cover" />
                }
                <input id="e-photo" type="file" accept="image/*" [class]="fileInput" (change)="pickPhoto($event)" />
              </div>
            </ui-field>
            }
            <ui-field label="Status" for="e-active">
              <select id="e-active" class="ctl" [value]="form.isActive ? 'true' : 'false'" (change)="set('isActive', $any($event.target).value === 'true')">
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </ui-field>
          </div>
        }
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button
            variant="primary"
            icon="save"
            [loading]="saving()"
            [disabled]="!draft()?.employeeName?.trim() || !draft()?.employeeCode?.trim()"
            (pressed)="save()"
          >
            {{ editing() ? 'Save employee' : 'Add employee' }}
          </ui-button>
        </div>
      </ui-modal>

      <ui-modal
        [open]="!!viewing()"
        (dismissed)="viewing.set(null)"
        variant="drawer"
        size="sm"
        [heading]="(viewing()?.employeeName ?? '') + ' — documents'"
        subheading="Uploaded through the multipart documents endpoint."
      >
        @if (viewing(); as person) {
          <div class="space-y-4">
            <ul class="space-y-2">
              @for (document of person.documents; track document.id) {
                <li class="flex items-center gap-3 rounded-xl border border-line bg-surface-2/50 p-3">
                  <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text">
                    <ui-icon name="file" [size]="16" />
                  </span>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-[13px] font-medium text-ink">{{ document.documentTitle }}</p>
                    <p class="truncate text-[11.5px] text-faint">{{ document.documentType }} · {{ document.fileName }}</p>
                  </div>
                </li>
              } @empty {
                <li>
                  <ui-empty title="No documents yet" message="Upload a CV, certificate or NID scan." icon="file" />
                </li>
              }
            </ul>

            @if (!uploads) {
              <p class="flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-muted" role="note">
          <ui-icon name="info" [size]="15" class="mt-0.5 shrink-0 text-info" />
          <span>File uploads are turned off in this release until the server stores and serves uploaded files safely.</span>
        </p>
            } @else {
            <div class="space-y-3 rounded-xl border border-line p-3.5">
              <p class="text-[13px] font-semibold text-ink">Upload a document</p>
              <div class="grid gap-3 sm:grid-cols-2">
                <ui-field label="Type" for="d-type">
                  <input id="d-type" type="text" class="ctl" [value]="documentType()" (input)="documentType.set($any($event.target).value)" />
                </ui-field>
                <ui-field label="Title" for="d-title">
                  <input id="d-title" type="text" class="ctl" [value]="documentTitle()" (input)="documentTitle.set($any($event.target).value)" />
                </ui-field>
              </div>
              <ui-field label="File" for="d-file">
                @for (key of [fileInputKey()]; track key) {
                  <input id="d-file" type="file" [class]="fileInput" (change)="pickDocument($event)" />
                }
              </ui-field>
              <ui-button variant="soft" icon="save" [loading]="uploading()" [disabled]="!documentFile()" (pressed)="uploadDocument()">
                Upload
              </ui-button>
            </div>
            }
          </div>
        }
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="viewing.set(null)">Close</ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class EmployeesPage {
  protected readonly fileInput = FILE_INPUT;
  protected readonly skeletons = [0, 1, 2, 3, 4, 5];
  protected readonly swatch = swatch;
  protected readonly initials = initials;
  protected readonly idOf = (row: { id: number }) => row.id;
  protected readonly nameOf = (row: NamedEntity) => row.name;
  protected readonly asText = (key: string) => key as TextKey;

  protected readonly state = watch(lookupStore);
  protected readonly store = new ListStore<Employee>(() => posApi.employees.search({}));
  protected readonly search = signal('');
  protected readonly branchFilter = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<Employee | null>(null);
  protected readonly draft = signal<EmployeeDraft | null>(null);
  private readonly photo = signal<File | null>(null);
  protected readonly photoPreview = signal<string | null>(null);
  private readonly brokenPhotos = signal<ReadonlySet<Id>>(new Set());

  protected readonly viewing = signal<Employee | null>(null);
  protected readonly uploading = signal(false);
  protected readonly uploads = config.uploads;
  protected readonly documentType = signal('Certificate');
  protected readonly documentTitle = signal('');
  protected readonly documentFile = signal<File | null>(null);
  protected readonly fileInputKey = signal(0);

  protected readonly rows = this.store.rows;
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const branchFilter = this.branchFilter();
    return this.rows().filter((row) => {
      const inBranch = !branchFilter || String(row.branchId) === branchFilter;
      const hit = !needle || `${row.employeeName} ${row.employeeCode} ${row.mobileNumber} ${row.email}`.toLowerCase().includes(needle);
      return inBranch && hit;
    });
  });
  protected readonly activeCount = computed(() => this.rows().filter((row) => row.isActive).length);
  protected readonly payroll = computed(() =>
    sum(
      this.rows().filter((row) => row.isActive),
      (row) => row.salary,
    ),
  );

  constructor() {
    void lookups.ensure();
    void this.store.load();

    // Object URLs for a picked photo are released when replaced or on close.
    effect((onCleanup) => {
      const preview = this.photoPreview();
      onCleanup(() => {
        if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
      });
    });
  }

  protected reload(): void {
    this.brokenPhotos.set(new Set());
    void this.store.load();
  }

  protected facts(person: Employee): { icon: IconName; label: string; value: string }[] {
    return [
      { icon: 'phone', label: 'Mobile', value: person.mobileNumber || '—' },
      { icon: 'calendar', label: 'Joined', value: prettyDate(person.joiningDate) },
      { icon: 'mail', label: 'Email', value: person.email || '—' },
      { icon: 'money', label: 'Salary', value: currency(person.salary) },
    ];
  }

  protected set<K extends keyof EmployeeDraft>(key: K, value: EmployeeDraft[K]): void {
    this.draft.update((current) => (current ? { ...current, [key]: value } : current));
  }

  protected photoOf(person: Employee): string | null {
    const url = person.photoUrl?.trim();
    return url && !this.brokenPhotos().has(person.id) ? url : null;
  }

  protected markBroken(id: Id): void {
    this.brokenPhotos.update((ids) => new Set(ids).add(id));
  }

  protected pickPhoto(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.photo.set(file);
    if (file) this.photoPreview.set(URL.createObjectURL(file));
  }

  protected pickDocument(event: Event): void {
    this.documentFile.set((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  protected openEditor(person: Employee | null): void {
    const state = this.state();
    this.editing.set(person);
    this.photo.set(null);
    this.photoPreview.set(person?.photoUrl?.trim() || null);
    this.draft.set(
      person
        ? {
            employeeCode: person.employeeCode,
            employeeName: person.employeeName,
            fatherName: person.fatherName ?? '',
            dateOfBirth: person.dateOfBirth?.slice(0, 10) ?? '',
            gender: person.gender ?? 'Male',
            bloodGroup: person.bloodGroup ?? '',
            mobileNumber: person.mobileNumber ?? '',
            email: person.email ?? '',
            nidNumber: person.nidNumber ?? '',
            presentAddress: person.presentAddress ?? '',
            branchId: person.branchId,
            departmentId: person.departmentId,
            joiningDate: person.joiningDate?.slice(0, 10) ?? today(),
            salary: person.salary ?? 0,
            isActive: person.isActive,
          }
        : {
            employeeCode: `EMP-${String(this.rows().length + 1).padStart(3, '0')}`,
            employeeName: '',
            fatherName: '',
            dateOfBirth: '',
            gender: 'Male',
            bloodGroup: '',
            mobileNumber: '',
            email: '',
            nidNumber: '',
            presentAddress: '',
            branchId: state.branches[0]?.id ?? null,
            departmentId: state.departments[0]?.id ?? null,
            joiningDate: today(),
            salary: 0,
            isActive: true,
          },
    );
    this.editorOpen.set(true);
  }

  /** The employee endpoints are multipart, so the payload is built as FormData. */
  private buildFormData(values: EmployeeDraft): FormData {
    const body = new FormData();
    const fields: Record<string, string | number | boolean | null> = {
      EmployeeCode: values.employeeCode,
      EmployeeName: values.employeeName,
      FatherName: values.fatherName,
      DateOfBirth: values.dateOfBirth,
      Gender: values.gender,
      BloodGroup: values.bloodGroup,
      MobileNumber: values.mobileNumber,
      Email: values.email,
      NidNumber: values.nidNumber,
      PresentAddress: values.presentAddress,
      BranchId: values.branchId,
      DepartmentId: values.departmentId,
      JoiningDate: values.joiningDate,
      Salary: values.salary,
      IsActive: values.isActive,
      PostBy: currentUserName(),
    };
    for (const [key, value] of Object.entries(fields)) {
      if (value === null || value === undefined || value === '') continue;
      body.append(key, String(value));
    }
    const photo = this.photo();
    if (photo) body.append('PhotoFile', photo, photo.name);
    return body;
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    if (!draft) return;
    this.saving.set(true);
    const editing = this.editing();
    try {
      const body = this.buildFormData(draft);
      if (editing) {
        await api.put(`Employee/${editing.id}`, body);
        toast.success('Employee saved', `${draft.employeeName} was updated.`);
      } else {
        await api.post('Employee', body);
        toast.success('Employee added', `${draft.employeeName} joined the team.`);
      }
      this.editorOpen.set(false);
      this.reload();
      void lookups.refresh('employees');
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected openDocuments(person: Employee): void {
    this.viewing.set(person);
    this.documentTitle.set('');
    this.documentFile.set(null);
    this.fileInputKey.update((key) => key + 1);
  }

  protected async uploadDocument(): Promise<void> {
    const viewing = this.viewing();
    const file = this.documentFile();
    if (!viewing || !file) return;
    this.uploading.set(true);
    const title = this.documentTitle();
    try {
      const body = new FormData();
      body.append('Files', file, file.name);
      body.append('DocumentTypes', this.documentType());
      body.append('DocumentTitles', title || file.name);
      const updated = await api.post<Employee>(`Employee/${viewing.id}/Documents`, body);
      if (updated && Array.isArray(updated.documents)) this.viewing.set(updated);
      toast.success('Document uploaded', `${title || file.name} was attached.`);
      this.documentFile.set(null);
      this.documentTitle.set('');
      this.fileInputKey.update((key) => key + 1);
      this.reload();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.uploading.set(false);
    }
  }

  protected async remove(person: Employee): Promise<void> {
    if (!(await confirm.askDelete(`employee “${person.employeeName}”`))) return;
    try {
      await posApi.employees.remove(person.id);
      this.store.removeWhere((candidate) => candidate.id === person.id);
      toast.success('Employee deleted', `${person.employeeName} was removed.`);
      void lookups.refresh('employees');
    } catch {
      /* surfaced by the transport */
    }
  }

  private reportRows() {
    return this.filtered().map((row) => ({
      Code: row.employeeCode,
      Name: row.employeeName,
      Branch: row.branchName,
      Department: row.departmentName,
      Mobile: row.mobileNumber,
      Email: row.email,
      Joined: row.joiningDate,
      Salary: row.salary,
      Active: row.isActive ? 'Yes' : 'No',
    }));
  }

  protected exportCsv(): void {
    downloadCsv('employees', this.reportRows());
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Employees',
      subtitle: `${filtered.length} of ${this.rows().length} on the register`,
      filename: 'employees',
      landscape: true,
      filters: [
        { label: 'Branch', value: this.state().branches.find((row) => String(row.id) === this.branchFilter())?.name ?? 'All branches' },
        { label: 'Search', value: this.search() || 'All records' },
      ],
      summary: [
        { label: 'Headcount', value: String(filtered.length) },
        { label: 'Active', value: String(this.activeCount()) },
        { label: 'Monthly payroll', value: currency(this.payroll()) },
      ],
      sections: [{ rows: this.reportRows(), totals: { Salary: sum(filtered, (row) => row.salary) }, emptyMessage: 'No employees match this search.' }],
    });
  }
}
