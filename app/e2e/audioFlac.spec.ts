/* A FLAC recording: the browser measures all of it at the import (`audio/inspect.ts`). */
import { fileURLToPath } from 'node:url';
import { expect, test } from './test';
import { startAudioApp } from './audioHelpers';
import { getProject } from './helpers';

const FLAC = fileURLToPath(new URL('../src/audio/__tests__/fixtures/pulses.flac', import.meta.url));

test('a FLAC recording is imported with its whole duration', async ({ page }) => {
  await startAudioApp(page);
  await page.getByTestId('audio-file-input').setInputFiles(FLAC);
  await expect.poll(async () => (await getProject(page)).audioAssets.length).toBe(1);
  const asset = (await getProject(page)).audioAssets[0]!;
  expect(asset).toMatchObject({ originalName: 'pulses.flac', sampleRate: 8000, channels: 1 });
  // Four frames of 1152 samples at 8 kHz; the first two alone would be 0.288 s.
  expect(asset.duration).toBeCloseTo(0.5, 6);
});
