// Some blocks in the app respond to a click but are plain boxes, so a person
// using only a keyboard (or a screen reader) cannot reach or use them. This
// gives such a block what a real button has: it is announced as a button, it
// can be tabbed to, and Enter or Space does the same as a click.
//
// Usage:  <div {...clickableBlock(() => doThing())}>...</div>
//
// Enter and Space only count when the key was pressed on the block itself, so
// a real button or link inside the block keeps working on its own.

export interface ActivationKeyEvent {
  key: string;
  target: unknown;
  currentTarget: unknown;
  preventDefault: () => void;
}

export const isActivationKey = (key: string): boolean => key === 'Enter' || key === ' ' || key === 'Spacebar';

export function clickableBlock(handler: () => void) {
  return {
    onClick: handler,
    role: 'button' as const,
    tabIndex: 0,
    onKeyDown: (e: ActivationKeyEvent) => {
      if (!isActivationKey(e.key)) return;
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      handler();
    },
  };
}
