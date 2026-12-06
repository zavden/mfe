import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDrag, isMainClick, releasedByLoss, screenPoint, trackPointer } from '../pointer';

const pointer = (type: string, pointerId: number) =>
  Object.assign(new Event(type), { pointerId }) as PointerEvent;

describe('isDrag', () => {
  const pressed = { clientX: 10, clientY: 10 };

  it('is a drag from the threshold on, in any direction', () => {
    expect(isDrag({ clientX: 12, clientY: 10 }, pressed)).toBe(false);
    expect(isDrag({ clientX: 10, clientY: 13 }, pressed)).toBe(true);
    expect(isDrag({ clientX: 8, clientY: 8 }, pressed)).toBe(false);
    expect(isDrag({ clientX: 7, clientY: 8 }, pressed)).toBe(true);
  });

  it('measures from the press as the screen gave it: a copy of the event', () => {
    const event = { clientX: 400, clientY: 90, pointerId: 1, shiftKey: true };
    const kept = screenPoint(event);
    expect(kept).toEqual({ clientX: 400, clientY: 90 });
    expect(isDrag({ clientX: 400, clientY: 91 }, kept)).toBe(false);
    expect(isDrag({ clientX: 397, clientY: 90 }, kept)).toBe(true);
  });
});

describe('releasedByLoss', () => {
  it('is a capture lost with no button held: the click let go while the pointer moves', () => {
    expect(releasedByLoss({ buttons: 0 })).toBe(true);
  });

  it('is not a capture lost with a button held: the pointer was taken away', () => {
    expect(releasedByLoss({ buttons: 1 })).toBe(false);
    expect(releasedByLoss({ buttons: 2 })).toBe(false);
    expect(releasedByLoss({ buttons: 5 })).toBe(false);
  });
});

describe('isMainClick', () => {
  afterEach(() => vi.restoreAllMocks());
  const press = (button: number, ctrlKey = false) => isMainClick({ button, ctrlKey });

  it('is the main button, with Ctrl held too, where Ctrl+click is no other click', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64');
    expect(press(0)).toBe(true);
    expect(press(0, true)).toBe(true);
    expect(press(1)).toBe(false);
    expect(press(2)).toBe(false);
  });

  it('is not a Ctrl+click on a Mac: the secondary click', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    expect(press(0)).toBe(true);
    expect(press(0, true)).toBe(false);
    expect(press(2)).toBe(false);
  });
});

describe('trackPointer', () => {
  it('follows one pointer until it is released', () => {
    const move = vi.fn();
    const end = vi.fn();
    trackPointer(1, { move, end });
    window.dispatchEvent(pointer('pointermove', 2)); // another pointer
    window.dispatchEvent(pointer('pointermove', 1));
    window.dispatchEvent(pointer('pointerup', 1));
    window.dispatchEvent(pointer('pointermove', 1)); // after the end
    expect(move).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.any(Event), false);
  });

  it('cancels on Escape, unless the key is left to others', () => {
    const end = vi.fn();
    trackPointer(1, { move: () => {}, end });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(end).toHaveBeenCalledWith(null, true);

    const kept = vi.fn();
    trackPointer(2, { move: () => {}, end: kept }, { escape: false });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(kept).not.toHaveBeenCalled();
    window.dispatchEvent(pointer('pointerup', 2));
    expect(kept).toHaveBeenCalledWith(expect.any(Event), false);
  });

  describe('with a target that holds the pointer', () => {
    const lost = (pointerId: number, buttons: number) =>
      Object.assign(new Event('lostpointercapture'), { pointerId, buttons }) as PointerEvent;
    const tracked = () => {
      const target = document.createElement('div');
      document.body.append(target);
      const move = vi.fn();
      const end = vi.fn();
      trackPointer(1, { move, end }, { target });
      return { target, move, end };
    };
    afterEach(() => document.body.replaceChildren());

    it('gives the drag up when the pointer is taken away: the capture lost, a button held', () => {
      const { target, move, end } = tracked();
      target.dispatchEvent(lost(2, 1)); // another pointer's
      expect(end).not.toHaveBeenCalled();
      target.dispatchEvent(lost(1, 1));
      expect(end).toHaveBeenCalledTimes(1);
      expect(end).toHaveBeenCalledWith(null, true);
      window.dispatchEvent(pointer('pointermove', 1));
      window.dispatchEvent(pointer('pointerup', 1));
      expect(move).not.toHaveBeenCalled();
      expect(end).toHaveBeenCalledTimes(1);
    });

    it('goes on when the capture is lost with no button held: the release follows and ends it', () => {
      const { target, move, end } = tracked();
      // A click let go while the pointer moves: the capture goes first, a move, then the release.
      target.dispatchEvent(lost(1, 0));
      expect(end).not.toHaveBeenCalled();
      window.dispatchEvent(pointer('pointermove', 1));
      expect(move).toHaveBeenCalledTimes(1);
      const up = pointer('pointerup', 1);
      window.dispatchEvent(up);
      expect(end).toHaveBeenCalledTimes(1);
      expect(end).toHaveBeenCalledWith(up, false);
    });
  });
});
