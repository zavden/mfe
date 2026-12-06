// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { InputAudioTrack } from 'mediabunny';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectAudio } from '../inspect';

/* Half a second of the pulses of `e2e/fixtures/audio-pulses.mp3` as FLAC: mono, 8 kHz, 4000
 * samples in four frames of 1152 whose sizes in bytes differ (frames of one size hide the fault
 * this file is for). Made with
 *   ffmpeg -i e2e/fixtures/audio-pulses.mp3 -t 0.5 -ac 1 -ar 8000 -sample_fmt s16 \
 *     -frame_size 1152 -map_metadata -1 -fflags +bitexact -flags:a +bitexact pulses.flac */
const FLAC = fileURLToPath(new URL('./fixtures/pulses.flac', import.meta.url));

describe('inspectAudio on a FLAC file', () => {
  afterEach(() => vi.restoreAllMocks());

  it('measures the whole recording, not its first two frames', async () => {
    // Node has no WebCodecs: whether the browser can decode the track is answered for it.
    vi.spyOn(InputAudioTrack.prototype, 'canDecode').mockResolvedValue(true);
    const info = await inspectAudio(new Blob([readFileSync(FLAC)]));
    expect(info).toMatchObject({ codec: 'flac', sampleRate: 8000, channels: 1 });
    expect(info.duration).toBeCloseTo(4000 / 8000, 8);
  });
});
