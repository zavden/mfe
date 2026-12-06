/* The app's one queue of audio imports (audioImport.ts): the files of the Audio tab and the files
 * dropped on an audio lane, read in turn through the real media store (an IndexedDB of the test's
 * own). Only the decoder is stood in for: a file's text is its duration, `slow:` makes it wait for
 * the test, and a file that is not a number is no audio. */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => ({ open: Promise.resolve(), release: () => {} }));
vi.mock('../../../audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../audio')>()),
  inspectAudio: async (blob: Blob) => {
    const text = await blob.text();
    if (text.startsWith('slow:')) await gate.open;
    const duration = Number(text.replace(/^slow:/, '').split(':')[0]);
    if (!Number.isFinite(duration)) throw new Error('The file is not audio.');
    return { duration, sampleRate: 48000, channels: 1 };
  },
}));

let model: typeof import('../../../model');
let media: typeof import('../../../media');
let store: typeof import('../../../store');
let actions: typeof import('../../project/actions');
let dialogs: typeof import('../../project/dialogStore');
let notices: typeof import('../../project/noticeStore');
let queue: typeof import('../audioImport');
const stops: (() => void)[] = [];

/** A recording on disk: `seconds` long, told apart from another of the same length by `tag`. */
const sound = (name: string, seconds: number | string, tag = name) =>
  new File([`${seconds}:${tag}`], name, { type: 'audio/wav' });

/** Hold the files whose text starts with `slow:` until `release` is called. */
function holdSlowFiles() {
  gate.open = new Promise<void>((resolve) => {
    gate.release = resolve;
  });
}

/** A new document with a visual track and an audio lane, which is returned. */
function open(name = 'Talk') {
  const project = model.createEmptyProject(name);
  const lane = model.createAudioTrack('Audio 1');
  project.tracks.push(lane);
  actions.replaceProject(project, { fileName: null, handle: null });
  return lane;
}

const project = () => store.useProjectStore.getState().project;
const names = () => project().audioAssets.map((asset) => asset.name);
const placed = () =>
  project().audioClips.map((clip) => ({
    name: project().audioAssets.find((asset) => asset.id === clip.assetId)?.name,
    trackId: clip.trackId,
    start: clip.start,
    end: clip.end,
    sourceStart: clip.sourceStart,
  }));
const told = () =>
  notices.useNoticeStore.getState().notices.map((notice) => [notice.title, notice.message]);
const status = () => queue.useAudioImport.getState().status;
/** The queue has nothing left to do. */
const settled = () => vi.waitFor(() => expect(status()).toBeNull());
/** The dialog that asks for a name, once it is up. */
async function nameDialog() {
  await vi.waitFor(() => expect(dialogs.useDialogStore.getState().queue).toHaveLength(1));
  return dialogs.useDialogStore.getState().queue[0]!;
}
const stored = async (file: File) =>
  media.mediaRepository.getOriginal(await media.hashBlob(file)).then((blob) => blob !== null);

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('indexedDB', new IDBFactory());
  localStorage.clear();
  sessionStorage.clear();
  gate.open = Promise.resolve();
  model = await import('../../../model');
  media = await import('../../../media');
  store = await import('../../../store');
  actions = await import('../../project/actions');
  dialogs = await import('../../project/dialogStore');
  notices = await import('../../project/noticeStore');
  queue = await import('../audioImport');
  stops.push(queue.startAudioImport());
});

afterEach(async () => {
  gate.release();
  while (stops.length) stops.pop()!();
  await settled();
  vi.unstubAllGlobals();
});

describe('the queue of audio imports', () => {
  it('reads the files in the order they were given, each placed where it was dropped', async () => {
    const lane = open();
    queue.importAudioFiles([sound('intro.wav', 1)]);
    // Two files dropped on the lane at 1 s, while the first is being read: one after the other.
    queue.importDroppedAudio([sound('voice.wav', 2), sound('music.wav', 3)], new Set(), {
      trackId: lane.id,
      start: 1,
    });
    queue.importAudioFiles([sound('outro.wav', 4)]);
    await settled();
    expect(names()).toEqual(['intro', 'voice', 'music', 'outro']);
    expect(placed()).toEqual([
      { name: 'voice', trackId: lane.id, start: 1, end: 3, sourceStart: 0 },
      { name: 'music', trackId: lane.id, start: 3, end: 6, sourceStart: 0 },
    ]);
    expect(project().tracks.filter((track) => track.kind === 'audio')).toHaveLength(1);
    // The last clip placed is selected.
    expect(store.useUiStore.getState().selection).toEqual({
      kind: 'clips',
      ids: [project().audioClips[1]!.id],
    });

    // A recording, then its clip, each one undo step.
    store.history.undo();
    expect(names()).toEqual(['intro', 'voice', 'music']);
    store.history.undo();
    expect(placed().map((clip) => clip.name)).toEqual(['voice']);
    expect(names()).toEqual(['intro', 'voice', 'music']);
    store.history.undo();
    expect(names()).toEqual(['intro', 'voice']);
    expect(told()).toEqual([]);
  });

  it('places the whole of a recording, at most the hour a placement holds', async () => {
    const lane = open();
    queue.importDroppedAudio([sound('long.wav', 4000)], new Set(), { trackId: lane.id, start: 0 });
    await settled();
    expect(placed()).toEqual([
      { name: 'long', trackId: lane.id, start: 0, end: 3600, sourceStart: 0 },
    ]);
  });

  it('places the recording the project has for a file it already holds, without a notice', async () => {
    const lane = open();
    queue.importAudioFiles([sound('pulses.wav', 2)]);
    await settled();
    store.history.clear();
    queue.importDroppedAudio([sound('copy of pulses.wav', 2, 'pulses.wav')], new Set(), {
      trackId: lane.id,
      start: 5,
    });
    await settled();
    expect(names()).toEqual(['pulses']);
    expect(placed()).toEqual([
      { name: 'pulses', trackId: lane.id, start: 5, end: 7, sourceStart: 0 },
    ]);
    expect(told()).toEqual([]);
    // One step, the clip's.
    store.history.undo();
    expect(placed()).toEqual([]);
    expect(store.history.canUndo()).toBe(false);

    // From the Audio tab, a notice names the recording it already is.
    queue.importAudioFiles([sound('again.wav', 2, 'pulses.wav')]);
    await settled();
    expect(told()).toEqual([
      ['again.wav is already in this project', 'It is the recording “pulses”.'],
    ]);
  });

  it('leaves the place of a file whose name is declined to the next file of the drop', async () => {
    const lane = open();
    queue.importAudioFiles([sound('voice.wav', 1)]);
    await settled();
    const declined = sound('voice.wav', 2);
    queue.importDroppedAudio([declined, sound('other.wav', 3)], new Set(), {
      trackId: lane.id,
      start: 2,
    });
    const dialog = await nameDialog();
    expect(dialog.field?.value).toBe('voice 2');
    dialogs.useDialogStore.getState().settle(dialog.key, 'cancel');
    await settled();
    expect(names()).toEqual(['voice', 'other']);
    expect(placed()).toEqual([
      { name: 'other', trackId: lane.id, start: 2, end: 5, sourceStart: 0 },
    ]);
    expect(await stored(declined)).toBe(false);

    // Given a name of its own, it is placed under it.
    queue.importDroppedAudio([sound('voice.wav', 1.5)], new Set(), { trackId: lane.id, start: 5 });
    const second = await nameDialog();
    dialogs.useDialogStore.getState().settle(second.key, 'confirm', 'narration');
    await settled();
    expect(placed().at(-1)).toEqual({
      name: 'narration',
      trackId: lane.id,
      start: 5,
      end: 6.5,
      sourceStart: 0,
    });
  });

  it('keeps a recording that has no room on its lane, says why, and puts it on no other lane', async () => {
    const lane = open();
    queue.importDroppedAudio([sound('first.wav', 10)], new Set(), { trackId: lane.id, start: 0 });
    await settled();
    // The lane is taken at 5 s: neither file of this drop has a clip; the second tried the same
    // place.
    queue.importDroppedAudio([sound('second.wav', 2), sound('third.wav', 3)], new Set(), {
      trackId: lane.id,
      start: 5,
    });
    await settled();
    expect(names()).toEqual(['first', 'second', 'third']);
    expect(placed().map((clip) => clip.name)).toEqual(['first']);
    expect(project().tracks.filter((track) => track.kind === 'audio')).toHaveLength(1);
    expect(told()).toEqual([
      [
        'Audio does not fit here',
        '“second” is in the Audio tab, but no clip was placed: track “Audio 1” has no room for its 2.00 s at 5.00 s.',
      ],
      [
        'Audio does not fit here',
        '“third” is in the Audio tab, but no clip was placed: track “Audio 1” has no room for its 3.00 s at 5.00 s.',
      ],
    ]);

    // Past the hour of project time.
    notices.useNoticeStore.getState().clear();
    queue.importDroppedAudio([sound('late.wav', 10)], new Set(), { trackId: lane.id, start: 3595 });
    await settled();
    expect(told()).toEqual([
      [
        'Audio does not fit here',
        '“late” is in the Audio tab, but no clip was placed: from 3595.00 s its 10.00 s would end after 60 minutes of project time.',
      ],
    ]);
  });

  it('places nothing on a lane locked or deleted while the file was read', async () => {
    const lane = open();
    holdSlowFiles();
    queue.importDroppedAudio([sound('locked.wav', 'slow:2')], new Set(), {
      trackId: lane.id,
      start: 0,
    });
    store.useProjectStore.getState().update((draft) => {
      draft.tracks.find((track) => track.id === lane.id)!.locked = true;
    });
    gate.release();
    await settled();
    holdSlowFiles();
    queue.importDroppedAudio([sound('gone.wav', 'slow:3')], new Set(), {
      trackId: lane.id,
      start: 0,
    });
    store.useProjectStore.getState().update((draft) => {
      draft.tracks = draft.tracks.filter((track) => track.id !== lane.id);
    });
    gate.release();
    await settled();
    expect(names()).toEqual(['locked', 'gone']);
    expect(placed()).toEqual([]);
    expect(project().tracks.some((track) => track.kind === 'audio')).toBe(false);
    expect(told().map(([, message]) => message)).toEqual([
      '“locked” is in the Audio tab, but no clip was placed: track “Audio 1” is locked.',
      '“gone” is in the Audio tab, but no clip was placed: the track it was dropped on is gone.',
    ]);
  });

  /** Another document, a copy of this one without its recordings: it has the same lane. */
  function openCopy() {
    const copy = JSON.parse(JSON.stringify(project())) as ReturnType<typeof project>;
    copy.meta.name = 'Another talk';
    copy.audioAssets = [];
    copy.audioClips = [];
    actions.replaceProject(copy, { fileName: null, handle: null });
  }

  it('writes nothing into another document opened while a file is read, though it has the lane', async () => {
    const lane = open();
    holdSlowFiles();
    queue.importDroppedAudio([sound('first.wav', 'slow:2'), sound('second.wav', 3)], new Set(), {
      trackId: lane.id,
      start: 0,
    });
    expect(status()).toBe('Preparing first.wav…');
    openCopy();
    gate.release();
    await settled();
    expect(project().meta.name).toBe('Another talk');
    expect(project().tracks.some((track) => track.id === lane.id)).toBe(true);
    expect(names()).toEqual([]);
    expect(placed()).toEqual([]);
    expect(told()).toEqual([]);

    // What is given for the new document comes in.
    queue.importDroppedAudio([sound('third.wav', 1)], new Set(), { trackId: lane.id, start: 0 });
    await settled();
    expect(names()).toEqual(['third']);
  });

  it('writes nothing into another document opened while a name is asked, and lets the file go', async () => {
    const lane = open();
    queue.importAudioFiles([sound('voice.wav', 1)]);
    await settled();
    const asked = sound('voice.wav', 2);
    queue.importDroppedAudio([asked, sound('second.wav', 3)], new Set(), {
      trackId: lane.id,
      start: 0,
    });
    const dialog = await nameDialog();
    // Read and stored, it waits for its name.
    expect(await stored(asked)).toBe(true);
    openCopy();
    dialogs.useDialogStore.getState().settle(dialog.key, 'confirm', 'narration');
    await settled();
    expect(names()).toEqual([]);
    expect(placed()).toEqual([]);
    expect(await stored(asked)).toBe(false);
    expect(told()).toEqual([]);
  });

  it('stops at Cancel and forgets the files that wait', async () => {
    open();
    holdSlowFiles();
    queue.importAudioFiles([sound('first.wav', 'slow:1'), sound('second.wav', 2)]);
    queue.cancelAudioImport();
    gate.release();
    await settled();
    expect(names()).toEqual([]);
    expect(told()).toEqual([]);
  });

  it('says that a folder is no recording and goes on with the other files of the drop', async () => {
    const lane = open();
    const folder = new File([''], 'Recordings');
    const given = queue.importDroppedAudio([folder, sound('voice.wav', 2)], new Set([folder]), {
      trackId: lane.id,
      start: 1,
    });
    expect(given).toBe(1);
    await settled();
    expect(names()).toEqual(['voice']);
    expect(placed()).toEqual([
      { name: 'voice', trackId: lane.id, start: 1, end: 3, sourceStart: 0 },
    ]);
    expect(told()).toEqual([
      ['Could not import Recordings', 'Recordings is a folder: drop the audio files themselves.'],
    ]);
  });

  it('says so when a drop of files brings none to read', () => {
    const lane = open();
    expect(queue.importDroppedAudio([], new Set(), { trackId: lane.id, start: 0 })).toBe(0);
    expect(queue.importDroppedAudio([], new Set())).toBe(0);
    expect(status()).toBeNull();
    expect(told()).toEqual([
      [
        'No file to import',
        'The browser was given no file to read. Drag the file from a folder instead, not from another app or a compressed folder.',
      ],
      [
        'No file to import',
        'The browser was given no file to read. Drag the file from a folder instead, not from another app or a compressed folder.',
      ],
    ]);
  });

  it('reports a file that is not audio and goes on with the next one', async () => {
    const lane = open();
    queue.importDroppedAudio([sound('notes.txt', 'words'), sound('voice.wav', 2)], new Set(), {
      trackId: lane.id,
      start: 0,
    });
    await settled();
    expect(names()).toEqual(['voice']);
    expect(placed().map((clip) => clip.start)).toEqual([0]);
    expect(told()).toEqual([['Could not import notes.txt', 'The file is not audio.']]);
  });
});
