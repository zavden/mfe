import { expect, test, type Page } from './test';
import { canUndo, moveUnpressed, selectionOf, undo, type MfeWindow } from './helpers';
import { clickScene, openTwoApart, pressAndMove, scenePoint, type Point } from './previewHelpers';
import { clipOf } from './timelineHelpers';

/* How a gesture of the Preview ends when its pointer capture is lost. A trackpad's click let go
 * while the finger still moves comes as a move without buttons, the capture lost before it, and
 * the `pointerup` last: the gesture ends there as on a release (`ui/pointer.ts`,
 * `releasedByLoss`). A capture taken away while the button is held gives the gesture up. */

const positionOf = async (page: Page, clipId: string): Promise<Point> =>
  (await clipOf(page, clipId)).initial.position as Point;

/** The formula of `clipId` is where the pointer took it, to a pixel or so; its position. */
async function draggedTo(page: Page, clipId: string, [x, y]: Point): Promise<Point> {
  const position = await positionOf(page, clipId);
  expect(position[0]).toBeCloseTo(x, 1);
  expect(position[1]).toBeCloseTo(y, 1);
  return position;
}

const gesturing = (page: Page) =>
  page.evaluate(() => (window as MfeWindow).__mfe!.history.isGesturing());

/** Free of the magnet: where the formula is let go is where the pointer took it. */
async function open(page: Page): Promise<void> {
  await openTwoApart(page);
  await page.evaluate(() =>
    (window as MfeWindow).__mfe!.usePreferences.getState().set({ snapObjects: false }),
  );
}

test('a formula stays where it was dragged when the click is let go while the pointer moves', async ({
  page,
}) => {
  await open(page);
  await pressAndMove(page, [-3, 0], [-1, 2]);
  const dragged = await draggedTo(page, 'ca', [-1, 2]);
  // The finger goes on as the click is let go: the capture is lost, then comes the release.
  const on = await scenePoint(page, [-0.9, 2]);
  await moveUnpressed(page, on.x, on.y);
  expect(await gesturing(page)).toBe(false);
  expect(await positionOf(page, 'ca')).toEqual(dragged);
  await page.mouse.up();
  expect(await positionOf(page, 'ca')).toEqual(dragged);
  expect(await positionOf(page, 'cb')).toEqual([3, 0]);
  // The pointer holds nothing more: it goes on over the scene, and the formula stays.
  const away = await scenePoint(page, [2, -2]);
  await page.mouse.move(away.x, away.y, { steps: 3 });
  expect(await positionOf(page, 'ca')).toEqual(dragged);
  // One step, as any drag.
  expect(await canUndo(page)).toBe(true);
  await undo(page);
  expect(await positionOf(page, 'ca')).toEqual([-3, 0]);
  expect(await canUndo(page)).toBe(false);
});

test('a click on empty space still clears the selection when its release comes that way', async ({
  page,
}) => {
  await open(page);
  await clickScene(page, [-3, 0]);
  expect(await selectionOf(page)).toEqual({ kind: 'clips', ids: ['ca'] });
  const empty = await scenePoint(page, [0, 2.5]);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  // Less than a drag: a click. The canvas holds the pointer from its first move on, and the
  // release is told by that capture being lost.
  await page.mouse.move(empty.x + 1, empty.y);
  await moveUnpressed(page, empty.x + 2, empty.y);
  await page.mouse.up();
  expect(await selectionOf(page)).toEqual({ kind: 'none' });
});

test('a capture taken away while the button is held gives the drag up', async ({ page }) => {
  await open(page);
  // Which pointer the canvas holds, to take it away as another element's capture would.
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="preview-canvas"]')!;
    canvas.addEventListener('pointerdown', (event) => {
      (window as unknown as { heldPointer: number }).heldPointer = event.pointerId;
    });
  });
  await pressAndMove(page, [-3, 0], [-1, 2]);
  await draggedTo(page, 'ca', [-1, 2]);
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="preview-canvas"]')!;
    canvas.releasePointerCapture((window as unknown as { heldPointer: number }).heldPointer);
  });
  // The next event of the pointer, its button still held, tells the canvas of the loss.
  const on = await scenePoint(page, [-0.9, 2]);
  await page.mouse.move(on.x, on.y);
  expect(await gesturing(page)).toBe(false);
  expect(await positionOf(page, 'ca')).toEqual([-3, 0]);
  await page.mouse.up();
  expect(await positionOf(page, 'ca')).toEqual([-3, 0]);
  expect(await canUndo(page)).toBe(false);
});
