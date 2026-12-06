/* Pointer conventions shared by the gestures of every panel. */
import { isMac } from './platform';

/** Pointer travel (CSS px) that turns a press into a drag: moving or resizing a clip or a block,
 * dragging a link port or a preview handle, drawing a selection rectangle. */
export const DRAG_THRESHOLD = 3;

/** A point of the screen (client px): a pointer event, a drag event. */
export interface ScreenPoint {
  clientX: number;
  clientY: number;
}

/** Where an event is on the screen, kept apart from the event: what a gesture keeps of its
 * press. */
export const screenPoint = ({ clientX, clientY }: ScreenPoint): ScreenPoint => ({
  clientX,
  clientY,
});

/** Whether a pointer pressed at `start` has travelled far enough to be a drag. The two are points
 * of the screen, whichever way a panel is drawn: a gesture that works in a space of its own (the
 * timeline's, `timeline/axis.ts`) keeps the press as the screen gave it for this question. */
export function isDrag(e: ScreenPoint, start: ScreenPoint): boolean {
  return Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >= DRAG_THRESHOLD;
}

/** Whether a press is of the main button and not the secondary click: on a Mac a Ctrl+click is
 * one — the browser sends the menu's event after it (`contextmenu`) —, so it takes, drags and puts
 * nothing. Asked at the press. */
export function isMainClick(event: { button: number; ctrlKey: boolean }): boolean {
  return event.button === 0 && !(event.ctrlKey && isMac());
}

/** Whether a pointer capture that was lost (`lostpointercapture`) is the button being let go, not
 * the pointer being taken away. The browser takes the capture back as soon as an event of the
 * pointer says that no button is held, and the click of a trackpad let go while the finger still
 * moves reaches the page that way: a move without buttons, the capture lost before it, and only
 * then the `pointerup` — which goes to whatever is under the pointer by then. So a capture lost
 * with no button held ends a gesture as a release does, where the pointer is; with a button held,
 * something took the pointer away, and the gesture is given up. */
export function releasedByLoss(event: { buttons: number }): boolean {
  return event.buttons === 0;
}

/** Follows one pointer on `window` until the drag ends; Escape cancels it unless `escape` is
 * false (then the key is left to whoever else listens, a dialog for instance). With a `target`,
 * the drag is given up when that element leaves the document or has the pointer taken away from
 * it; a capture it loses with no button held is the release on its way (`releasedByLoss`), and the
 * `pointerup` that follows — the window hears it wherever the pointer is — ends the drag. */
export function trackPointer(
  pointerId: number,
  handlers: {
    move(e: PointerEvent): void;
    end(e: PointerEvent | null, cancelled: boolean): void;
  },
  { escape = true, target }: { escape?: boolean; target?: Element } = {},
): () => void {
  let finished = false;
  const onMove = (e: PointerEvent) => {
    if (target && !target.isConnected) {
      finish(null, true);
      return;
    }
    if (e.pointerId === pointerId) handlers.move(e);
  };
  const finish = (e: PointerEvent | null, cancelled: boolean) => {
    if (finished) return;
    finished = true;
    cleanup();
    handlers.end(e, cancelled);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId === pointerId) finish(e, false);
  };
  const onCancel = (e: PointerEvent) => {
    if (e.pointerId === pointerId) finish(e, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(null, true);
    }
  };
  const cleanup = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    target?.removeEventListener('lostpointercapture', onLost);
    observer?.disconnect();
  };
  const onLost = (e: Event) => {
    const lost = e as PointerEvent;
    if (e.target !== target || lost.pointerId !== pointerId || releasedByLoss(lost)) return;
    finish(null, true);
  };
  const observer = target
    ? new MutationObserver(() => {
        if (!target.isConnected) finish(null, true);
      })
    : null;
  observer?.observe(document, { childList: true, subtree: true });
  target?.addEventListener('lostpointercapture', onLost);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  if (escape) window.addEventListener('keydown', onKey, true);
  return () => finish(null, true);
}
