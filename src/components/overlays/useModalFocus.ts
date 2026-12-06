import { useLayoutEffect, type RefObject } from 'react';

export function useModalFocus(dialog: RefObject<HTMLDialogElement | null>, initial?: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    initial?.current?.focus({ preventScroll: true });
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const candidates = [...element.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, a[href], summary, [tabindex], [contenteditable=true]'
      )].filter((node) => node.tabIndex >= 0 && !node.matches(':disabled, [inert]') &&
        node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden');
      const next = event.shiftKey ? candidates.at(-1) : candidates[0];
      const boundary = event.shiftKey ? candidates[0] : candidates.at(-1);
      if (!next || (document.activeElement !== boundary && candidates.includes(document.activeElement as HTMLElement))) return;
      event.preventDefault();
      next.focus({ preventScroll: true });
    };
    element.addEventListener('keydown', onTab);
    return () => {
      element.removeEventListener('keydown', onTab);
      element.close();
      queueMicrotask(() => {
        if (document.querySelector('dialog[open]')) return;
        const active = document.activeElement;
        if (active && active !== document.body && active.isConnected) return;
        if (previous?.isConnected && previous !== document.body) previous.focus({ preventScroll: true });
        else document.querySelector<HTMLElement>('[data-workspace-focus]')?.focus({ preventScroll: true });
      });
    };
  }, [dialog, initial]);
}
