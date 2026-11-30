import { Directive, TemplateRef, ViewContainerRef, effect, inject, input } from '@angular/core';
import { access, activeMenu, allows, menuNamed, type Action } from '@/lib/permissions';
import { watch } from '@/lib/store';

/**
 * Renders its element only when the signed-in user holds the permission —
 * `*uiCan="'create'"` checks the current screen's menu,
 * `*uiCan="'delete'; menu: 'Loan Party'"` a named one. For `ui-button`, use its
 * own `can` / `canMenu` inputs instead.
 */
@Directive({ selector: '[uiCan]' })
export class UiCan {
  readonly uiCan = input.required<Action>();
  readonly uiCanMenu = input<string | null>(null);

  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);
  private readonly grants = watch(access);
  private readonly screenMenu = watch(activeMenu);
  private shown = false;

  constructor() {
    effect(() => {
      const menu = this.uiCanMenu() ? menuNamed(this.uiCanMenu()) : this.screenMenu();
      const show = allows(this.grants(), menu, this.uiCan());
      if (show === this.shown) return;
      this.shown = show;
      if (show) this.container.createEmbeddedView(this.template);
      else this.container.clear();
    });
  }
}
