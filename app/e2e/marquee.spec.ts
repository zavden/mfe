import { expect, test, type Page } from './test';
import { addFormulaViaUi, startApp } from './creatorHelpers';
import { glyph, openRelationScene, plain, selectClip } from './relationsHelpers';
import { getProject, moveUnpressed, onSystem } from './helpers';

/* Rectangle (marquee) selection in the formula editor's glyph view and the relation editor:
 * press, drag over glyphs, release. Shift adds to the selection; Ctrl/⌘ inverts what it touches,
 * as a Ctrl/⌘+click does to one glyph. */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Drag from (x0, y0) to (x1, y1), optionally holding a key. */
async function drag(page: Page, x0: number, y0: number, x1: number, y1: number, key?: string) {
  if (key) await page.keyboard.down(key);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 6 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}

test('formula editor: a rectangle keeps its glyphs when the click is let go while the pointer moves', async ({
  page,
}) => {
  await startApp(page);
  const editor = await addFormulaViaUi(page, 'a+b=c');
  const box = async (i: number): Promise<Box> =>
    (await editor.getByTestId(`glyph-${i}`).locator('.gv-box').boundingBox())!;
  const label = editor.getByTestId('glyph-selection');
  const a = await box(0);
  const b = await box(2);
  const to = { x: b.x + b.width / 2, y: b.y + b.height + 6 };
  await page.mouse.move(a.x - 6, a.y - 6);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await expect(label).toHaveText('3 selected: 0, 1, 2');
  // A trackpad's release with the finger still moving: a move without buttons, the view's
  // capture lost before it, and the release last (`ui/pointer.ts`, `releasedByLoss`).
  await moveUnpressed(page, to.x + 1, to.y);
  await expect(label).toHaveText('3 selected: 0, 1, 2');
  await page.mouse.up();
  await expect(editor.getByTestId('glyph-marquee')).toHaveCount(0);
  // Nor does the click that ends the drag clear the selection.
  await expect(label).toHaveText('3 selected: 0, 1, 2');
});

test('formula editor: a rectangle with Ctrl/⌘ inverts the glyphs it touches; Shift only adds', async ({
  page,
}) => {
  await startApp(page);
  const editor = await addFormulaViaUi(page, 'a+b=c');
  const box = async (i: number): Promise<Box> =>
    (await editor.getByTestId(`glyph-${i}`).locator('.gv-box').boundingBox())!;
  const label = editor.getByTestId('glyph-selection');
  const a = await box(0);
  const b = await box(2);
  const eq = await box(3);
  // a, + and b.
  await drag(page, a.x - 6, a.y - 6, b.x + b.width / 2, b.y + b.height + 6);
  await expect(label).toHaveText('3 selected: 0, 1, 2');
  // Ctrl/⌘ over b and =: b was selected and leaves, = was not and joins.
  const overTwo = (key: string) =>
    drag(page, b.x - 3, b.y - 6, eq.x + eq.width / 2, eq.y + eq.height + 6, key);
  await overTwo('ControlOrMeta');
  await expect(label).toHaveText('3 selected: 0, 1, 3');
  // The same rectangle again puts both back as they were.
  await overTwo('ControlOrMeta');
  await expect(label).toHaveText('3 selected: 0, 1, 2');
  // While it is held, a rectangle that shrinks off a glyph gives it back as it was.
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.move(b.x - 3, b.y - 6);
  await page.mouse.down();
  await page.mouse.move(eq.x + eq.width / 2, eq.y + eq.height + 6, { steps: 6 });
  await expect(label).toHaveText('3 selected: 0, 1, 3');
  await page.mouse.move(b.x - 2, b.y - 5, { steps: 6 });
  await expect(label).toHaveText('3 selected: 0, 1, 2');
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');
  await expect(label).toHaveText('3 selected: 0, 1, 2');
  // Shift adds what it touches and takes nothing out.
  await overTwo('Shift');
  await expect(label).toHaveText('4 selected: 0, 1, 2, 3');
  // A click on the empty space of the drawing with one of those keys held touches nothing, and
  // changes nothing; without a key it clears the selection.
  const c = await box(4);
  const empty = { x: c.x + c.width + 12, y: c.y - 8 };
  for (const key of ['ControlOrMeta', 'Shift']) {
    await page.keyboard.down(key);
    await page.mouse.click(empty.x, empty.y);
    await page.keyboard.up(key);
    await expect(label).toHaveText('4 selected: 0, 1, 2, 3');
  }
  await page.mouse.click(empty.x, empty.y);
  await expect(label).toHaveText(/^Click glyphs or drag a box over them/);
});

test('formula editor: a rectangle selects the glyphs it touches; with Ctrl, one not selected joins', async ({
  page,
}) => {
  await startApp(page);
  const editor = await addFormulaViaUi(page, 'a+b=c');
  const box = async (i: number): Promise<Box> =>
    (await editor.getByTestId(`glyph-${i}`).locator('.gv-box').boundingBox())!;
  const label = editor.getByTestId('glyph-selection');
  const a = await box(0);
  const b = await box(2);
  // From above-left of "a" to below the middle of "b": a, +, b. The marquee shows while dragging.
  await page.mouse.move(a.x - 6, a.y - 6);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height + 6, { steps: 6 });
  await expect(editor.getByTestId('glyph-marquee')).toBeVisible();
  await expect(label).toHaveText('3 selected: 0, 1, 2'); // live
  await page.mouse.up();
  await expect(editor.getByTestId('glyph-marquee')).toHaveCount(0);
  // The click that ends the drag does not clear the selection.
  await expect(label).toHaveText('3 selected: 0, 1, 2');

  const c = await box(4);
  await drag(
    page,
    c.x + c.width + 6,
    c.y - 6,
    c.x + c.width / 2,
    c.y + c.height + 6,
    'ControlOrMeta',
  );
  await expect(label).toHaveText('4 selected: 0, 1, 2, 4');
  // The selection is the one the palette colours.
  await editor.getByTestId('palette-YELLOW').click();
  expect(Object.keys((await getProject(page)).formulas[0]!.glyphColors).sort()).toEqual([
    '0',
    '1',
    '2',
    '4',
  ]);

  // A plain rectangle over nothing clears; a click still selects one glyph.
  const view = (await editor.locator('.glyph-svg').boundingBox())!;
  await drag(page, view.x + 4, view.y + 4, view.x + 20, view.y + 14);
  await expect(label).toContainText('Click glyphs or drag a box');
  await editor.getByTestId('glyph-3').click();
  await expect(label).toHaveText('1 selected: 3');
});

const A = plain('a', 'fa', 't1', 0, 6); // a+b=c
const B = plain('b', 'fb', 't2', 2, 8); // a=3+1

test('relation editor: a rectangle selects on the side it touches; then Link', async ({ page }) => {
  await openRelationScene(page, [A, B]);
  await selectClip(page, 'a');
  await page.getByTestId('create-relation-other').selectOption('b');
  await page.getByTestId('create-relation-button').click();
  await expect(page.getByTestId('rel-from-glyph-0')).toBeVisible();
  // The hint names what each key makes a rectangle do (regionMode.ts: Shift adds, Ctrl or ⌘
  // toggles).
  await expect(page.getByTestId('relation-editor').locator('.rel-hint').first()).toContainText(
    onSystem(
      'Shift-click, or drag a box over glyphs (Shift: add, Ctrl/⌘: toggle), to select several',
      '⇧-click, or drag a box over glyphs (⇧: add, ⌘: toggle), to select several',
    ),
  );
  const box = async (side: 'from' | 'to', label: string): Promise<Box> =>
    (await glyph(page, side, label).boundingBox())!;
  const selected = async (side: 'from' | 'to') =>
    page
      .locator(`[data-testid^="rel-${side}-glyph-"][data-selected="true"]`)
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-label')));

  // Source a + b.
  const a = await box('from', 'a');
  const b = await box('from', 'b');
  await drag(page, a.x - 4, a.y - 4, b.x + b.width / 2, b.y + b.height + 4);
  expect(await selected('from')).toEqual(['a', '+', 'b']);
  expect(await selected('to')).toEqual([]);
  // Target 3 + 1: the source selection stays.
  const three = await box('to', '3');
  const one = await box('to', '1');
  await drag(
    page,
    one.x + one.width + 4,
    one.y - 4,
    three.x + three.width / 2,
    three.y + three.height / 2,
  );
  expect(await selected('from')).toEqual(['a', '+', 'b']);
  expect(await selected('to')).toEqual(['3', '+', '1']);
  // Ctrl inverts what it touches: "=" on the source was not selected, and joins…
  const eq = await box('from', '=');
  const overEquals = () =>
    drag(page, eq.x - 4, eq.y - 4, eq.x + eq.width / 2, eq.y + eq.height / 2, 'ControlOrMeta');
  await overEquals();
  expect(await selected('from')).toEqual(['a', '+', 'b', '=']);
  // …the same rectangle again takes it out, on its side alone, and once more brings it back.
  await overEquals();
  expect(await selected('from')).toEqual(['a', '+', 'b']);
  expect(await selected('to')).toEqual(['3', '+', '1']);
  await overEquals();
  expect(await selected('from')).toEqual(['a', '+', 'b', '=']);
  // Shift adds "c" as well.
  const c = await box('from', 'c');
  await drag(page, c.x - 4, c.y - 4, c.x + c.width / 2, c.y + c.height / 2, 'Shift');
  expect(await selected('from')).toEqual(['a', '+', 'b', '=', 'c']);
  await expect(page.getByTestId('relation-editor')).toBeVisible();
  // A click on the empty space of the drawing with Shift or Ctrl held touches nothing, and
  // changes nothing (without a key it would clear both sides).
  const empty = { x: a.x - 14, y: a.y - 10 };
  for (const key of ['ControlOrMeta', 'Shift']) {
    await page.keyboard.down(key);
    await page.mouse.click(empty.x, empty.y);
    await page.keyboard.up(key);
    expect(await selected('from')).toEqual(['a', '+', 'b', '=', 'c']);
    expect(await selected('to')).toEqual(['3', '+', '1']);
  }

  await page.getByTestId('rel-link').click();
  await expect(page.locator('[data-testid^="rel-junction-"]')).toHaveCount(1);
  await page.getByTestId('rel-save').click();
  await expect(page.getByTestId('relation-editor')).toBeHidden();
  const relations = (await getProject(page)).relations as unknown as {
    pairs: { from: number[]; to: number[] }[];
  }[];
  expect(relations[0]!.pairs).toEqual([{ from: [0, 1, 2, 3, 4], to: [2, 3, 4], style: null }]);
});

test('a press becomes a rectangle after 3 px, the same travel that starts any drag', async ({
  page,
}) => {
  await startApp(page);
  const editor = await addFormulaViaUi(page, 'a+b=c');
  const view = (await editor.locator('.glyph-svg').boundingBox())!;
  await page.mouse.move(view.x + 4, view.y + 4);
  await page.mouse.down();
  await page.mouse.move(view.x + 6, view.y + 5); // 2.2 px: still a press
  await expect(editor.getByTestId('glyph-marquee')).toHaveCount(0);
  await page.mouse.move(view.x + 7, view.y + 5); // 3.2 px: a rectangle
  await expect(editor.getByTestId('glyph-marquee')).toHaveCount(1);
  await page.mouse.up();
});
