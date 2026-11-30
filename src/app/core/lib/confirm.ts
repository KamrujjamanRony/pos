import { createStore } from "./store";

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "brand";
}

export interface PendingConfirm extends Required<ConfirmRequest> {
  resolve: (answer: boolean) => void;
}

/** What `<ConfirmHost>` is currently asking, if anything. */
export const pendingConfirm = createStore<PendingConfirm | null>(null);

/** Promise-based confirmation: `if (await confirm.ask({...})) …`. */
export const confirm = {
  ask(request: ConfirmRequest): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      pendingConfirm.get()?.resolve(false);
      pendingConfirm.set({
        confirmLabel: "Confirm",
        cancelLabel: "Cancel",
        tone: "brand",
        ...request,
        resolve,
      });
    });
  },

  /** Shorthand for the common "delete this record?" case. */
  askDelete(what: string): Promise<boolean> {
    return confirm.ask({
      title: `Delete ${what}?`,
      message: "This removes the record permanently. Documents that reference it may be affected.",
      confirmLabel: "Delete",
      tone: "danger",
    });
  },

  answer(value: boolean): void {
    const request = pendingConfirm.get();
    if (!request) return;
    pendingConfirm.set(null);
    request.resolve(value);
  },
};
