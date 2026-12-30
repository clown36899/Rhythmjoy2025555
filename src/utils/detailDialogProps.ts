import type { KeyboardEvent } from 'react';

// Each mounted layer returns focus to its own trigger when it closes.
function focusDetailLayer(layer: HTMLDivElement | null) {
  if (!layer) return;
  const trigger = document.activeElement;
  layer.focus({ preventScroll: true });
  return () => {
    if (trigger instanceof HTMLElement && trigger.isConnected &&
        (layer.contains(document.activeElement) || document.activeElement === document.body)) {
      trigger.focus({ preventScroll: true });
    }
  };
}

function keepDetailFocus(e: KeyboardEvent<HTMLDivElement>) {
  const layer = e.currentTarget;
  if (e.key !== 'Tab' || e.defaultPrevented) return;
  const controls = Array.from(layer.querySelectorAll<HTMLElement>(
    'button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, [tabindex="0"]'
  )).filter(node => node.tabIndex >= 0 && node.getClientRects().length && getComputedStyle(node).visibility === 'visible');
  const edge = e.shiftKey ? controls[0] : controls.at(-1);
  if (e.target === layer || e.target === edge || !controls.length) {
    e.preventDefault();
    (e.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
}

export function detailDialogProps(label: string, onClose: () => void) {
  return {
    role: 'dialog',
    'aria-modal': true,
    'aria-label': label,
    tabIndex: -1,
    ref: focusDetailLayer,
    onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
      // Portals bubble through the React tree even when their DOM is outside this panel.
      if (!e.currentTarget.contains(e.target as Node) || e.defaultPrevented) return;
      if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else {
        keepDetailFocus(e);
      }
    },
  };
}
