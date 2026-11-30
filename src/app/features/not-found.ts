import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { buttonClass } from '@/ui/button';
import { UiIcon } from '@/ui/icon';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink, UiIcon],
  template: `
    <main class="grid min-h-dvh place-items-center bg-bg px-5">
      <div class="animate-rise max-w-sm text-center">
        <span class="mx-auto grid size-14 place-items-center rounded-2xl bg-surface-2 text-faint ring-1 ring-line">
          <ui-icon name="compass" [size]="26" />
        </span>
        <h1 class="mt-4 text-[22px] font-semibold tracking-tight text-ink">Page not found</h1>
        <p class="mt-1.5 text-[14px] text-muted">
          That address is not part of the workspace. It may have moved in the new build.
        </p>
        <a [class]="linkClass" routerLink="/dashboard">Back to the dashboard</a>
      </div>
    </main>
  `,
})
export class NotFoundPage {
  protected readonly linkClass = `${buttonClass('primary', 'md')} mt-6`;
}
