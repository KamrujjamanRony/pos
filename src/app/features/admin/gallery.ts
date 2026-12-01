import { Component, computed, effect, signal } from '@angular/core';
import { api } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { hueOf, initials, prettyDate } from '@/lib/format';
import type { GalleryImage } from '@/lib/models';
import { posApi } from '@/lib/pos-api';
import { print } from '@/lib/print-service';
import { toast } from '@/lib/toast';
import { ListStore } from '@/lib/use-list';
import { UiButton } from '@/ui/button';
import { UiFilterBar } from '@/ui/filter-bar';
import { UiIcon } from '@/ui/icon';
import { config } from '@/lib/config';
import { UiModal } from '@/ui/modal';
import { UiBadge, UiEmpty, UiField, UiPageHeader, UiSkeleton } from '@/ui/primitives';

function swatch(seed: string): string {
  const hue = hueOf(seed);
  return `linear-gradient(135deg, oklch(0.5 0.14 ${hue}), oklch(0.42 0.17 ${(hue + 55) % 360}))`;
}

const FILE_INPUT =
  'ctl h-auto py-1.5 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-[12px] file:font-medium file:text-brand-text';

@Component({
  selector: 'app-gallery',
  imports: [UiButton, UiFilterBar, UiIcon, UiModal, UiBadge, UiEmpty, UiField, UiPageHeader, UiSkeleton],
  template: `
    <div class="space-y-4">
      <ui-page-header icon="image" title="Image gallery" subtitle="Banners, brochures and product artwork the storefront pulls from.">
        @if (uploads) {
          <ui-button can="create" variant="primary" icon="plus" (pressed)="openEditor(null)">Upload image</ui-button>
        }
      </ui-page-header>

      @if (!uploads) {
        <p class="flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-muted" role="note">
          <ui-icon name="info" [size]="15" class="mt-0.5 shrink-0 text-info" />
          <span>File uploads are turned off in this release until the server stores and serves uploaded files safely. Existing images can still be renamed or deleted.</span>
        </p>
      }

      <ui-filter-bar
        [(search)]="search"
        [exportable]="false"
        searchLabel="Find an image"
        placeholder="Type or description…"
        (refresh)="load()"
        (printed)="printReport()"
      >
        <div class="w-44">
          <label class="mb-1.5 block text-[12px] font-medium text-muted" for="g-type">Type</label>
          <select id="g-type" class="ctl" [value]="typeFilter()" (change)="typeFilter.set($any($event.target).value)">
            <option value="">All types</option>
            @for (value of types(); track value) {
              <option [value]="value">{{ value }}</option>
            }
          </select>
        </div>
      </ui-filter-bar>

      @if (store.loading()) {
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          @for (n of skeletons; track n) {
            <ui-skeleton [count]="1" [height]="180" />
          }
        </div>
      } @else if (filtered().length) {
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          @for (image of filtered(); track image.id; let i = $index) {
            <figure
              class="surface-card stagger group overflow-hidden transition-[box-shadow,border-color] duration-300 hover:border-line-strong hover:shadow-card"
              [style.--i]="i"
            >
              <div class="relative grid aspect-[4/3] place-items-center overflow-hidden" [style.background]="swatch(image.type + image.description)">
                @if (image.imageUrl) {
                  <img
                    [src]="image.imageUrl"
                    [alt]="image.description || image.type"
                    class="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                } @else {
                  <span class="text-[28px] font-semibold text-white/85">{{ initials(image.type) }}</span>
                }
                <span class="absolute top-2.5 left-2.5">
                  <ui-badge tone="brand">{{ image.type }}</ui-badge>
                </span>
              </div>
              <figcaption class="flex items-start gap-2 p-3.5">
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13.5px] font-medium text-ink">{{ image.description || 'Untitled' }}</p>
                  <p class="truncate text-[11.5px] text-faint">{{ prettyDate(image.postDate) }}</p>
                </div>
                <div class="flex shrink-0 gap-1">
                  <ui-button can="edit" variant="ghost" size="icon" icon="edit" ariaLabel="Edit image" (pressed)="openEditor(image)" />
                  <ui-button can="delete" variant="ghost" size="icon" icon="trash" ariaLabel="Delete image" (pressed)="remove(image)" />
                </div>
              </figcaption>
            </figure>
          }
        </div>
      } @else {
        <div class="surface-card">
          <ui-empty title="No images yet" [message]="uploads ? 'Upload a banner or brochure artwork to get started.' : 'Image uploads are off in this release.'" icon="image" />
        </div>
      }

      <ui-modal
        [(open)]="editorOpen"
        size="md"
        [heading]="editing() ? 'Edit image' : 'Upload image'"
        subheading="Sent as multipart/form-data, exactly as the API expects."
      >
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <ui-field label="Type" for="gi-type" [required]="true" hint="Banner, Brochure, Product…">
              <input id="gi-type" data-autofocus type="text" class="ctl" [value]="type()" (input)="type.set($any($event.target).value)" />
            </ui-field>
            <ui-field label="Description" for="gi-desc">
              <input id="gi-desc" type="text" class="ctl" [value]="description()" (input)="description.set($any($event.target).value)" />
            </ui-field>
          </div>
          @if (uploads) {
            <ui-field label="Image file" for="gi-file" [hint]="editing() ? 'Leave empty to keep the current image.' : 'PNG or JPG.'">
              <input id="gi-file" type="file" accept="image/*" [class]="fileInput" (change)="pick($event)" />
            </ui-field>
          }
          @if (preview()) {
            <div class="overflow-hidden rounded-xl border border-line">
              <img [src]="preview()" alt="Selected image preview" class="max-h-56 w-full object-cover" />
            </div>
          }
        </div>
        <div modal-footer class="contents">
          <ui-button variant="ghost" (pressed)="editorOpen.set(false)">Cancel</ui-button>
          <ui-button variant="primary" icon="save" [loading]="saving()" [disabled]="!type().trim()" (pressed)="save()">
            {{ editing() ? 'Save image' : 'Upload' }}
          </ui-button>
        </div>
      </ui-modal>
    </div>
  `,
})
export class GalleryPage {
  protected readonly fileInput = FILE_INPUT;
  protected readonly uploads = config.uploads;
  protected readonly skeletons = [0, 1, 2, 3, 4, 5, 6, 7];
  protected readonly swatch = swatch;
  protected readonly initials = initials;
  protected readonly prettyDate = prettyDate;

  protected readonly store = new ListStore<GalleryImage>(() => posApi.gallery.search({}));
  protected readonly search = signal('');
  protected readonly typeFilter = signal('');
  protected readonly editorOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly editing = signal<GalleryImage | null>(null);
  protected readonly type = signal('Banner');
  protected readonly description = signal('');
  protected readonly preview = signal<string | null>(null);
  private readonly file = signal<File | null>(null);

  protected readonly types = computed(() => [...new Set(this.store.rows().map((row) => row.type).filter(Boolean))]);
  protected readonly filtered = computed(() => {
    const needle = this.search().toLowerCase();
    const typeFilter = this.typeFilter();
    return this.store
      .rows()
      .filter((row) => (!typeFilter || row.type === typeFilter) && (!needle || `${row.type} ${row.description}`.toLowerCase().includes(needle)));
  });

  constructor() {
    this.load();
    effect((onCleanup) => {
      const preview = this.preview();
      onCleanup(() => {
        if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
      });
    });
  }

  protected load(): void {
    void this.store.load();
  }

  protected openEditor(image: GalleryImage | null): void {
    this.editing.set(image);
    this.type.set(image?.type ?? 'Banner');
    this.description.set(image?.description ?? '');
    this.file.set(null);
    this.preview.set(image?.imageUrl || null);
    this.editorOpen.set(true);
  }

  protected pick(event: Event): void {
    const picked = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(picked);
    this.preview.set(picked ? URL.createObjectURL(picked) : (this.editing()?.imageUrl ?? null));
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    const type = this.type();
    const editing = this.editing();
    try {
      const body = new FormData();
      body.append('Type', type);
      body.append('Description', this.description());
      const file = this.file();
      if (file) body.append('ImageFile', file, file.name);
      if (editing) {
        await api.put(`ImageGallery/${editing.id}`, body);
        toast.success('Image saved', `${type} artwork was updated.`);
      } else {
        await api.post('ImageGallery', body);
        toast.success('Image uploaded', `${type} artwork was added.`);
      }
      this.editorOpen.set(false);
      this.load();
    } catch {
      /* surfaced by the transport */
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(image: GalleryImage): Promise<void> {
    if (!(await confirm.askDelete(`image “${image.description || image.type}”`))) return;
    try {
      await posApi.gallery.remove(image.id);
      this.store.removeWhere((candidate) => candidate.id === image.id);
      toast.success('Image deleted', 'The artwork was removed from the gallery.');
    } catch {
      /* surfaced by the transport */
    }
  }

  protected printReport(): void {
    const filtered = this.filtered();
    print.report({
      title: 'Image gallery',
      subtitle: 'Banners, brochures and product artwork on file',
      filename: 'image-gallery',
      filters: [
        { label: 'Type', value: this.typeFilter() || 'All types' },
        { label: 'Search', value: this.search() || 'All images' },
      ],
      summary: [
        { label: 'Images', value: String(filtered.length) },
        { label: 'Types in use', value: String(this.types().length) },
      ],
      sections: [
        {
          rows: filtered.map((row) => ({
            Type: row.type,
            Description: row.description,
            File: row.fileName ?? row.imageUrl,
            'Added by': row.postBy ?? '',
            Added: prettyDate(row.postDate),
          })),
          emptyMessage: 'No images match this selection.',
        },
      ],
    });
  }
}
