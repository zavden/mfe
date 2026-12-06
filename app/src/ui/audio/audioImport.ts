/* The import of recordings, one queue for the whole app. The files of the Audio tab's picker, the
 * files dropped on that tab and the files dropped on an audio lane of the timeline wait their turn
 * in it, in the order they were given, and are read one after another: each is checked and stored
 * (`importAudioOriginal`), joins the project as a recording (one undo step) and is handed to the
 * owner of the history's originals before its import lease goes.
 *
 * A file comes with a destination: none (the Audio tab's), or a lane and a time (a drop on an
 * audio lane). Once its recording is in, a clip of the whole of it goes there, a second undo step
 * (`placeDroppedAudio`), and the next file of the same drop starts where that clip ends; a file
 * that adds no clip leaves its place to the next one. A file whose content the project has adds
 * no second recording: the one there is placed.
 *
 * Cancel drops the file being read and the ones that wait. So does another document (New, Open,
 * a restore: `startAudioImport`): what was given for one document is never written into another.
 * `useAudioImport` says what is being read, for the Audio tab's status line and its Cancel. */
import { create } from 'zustand';
import { inspectAudio } from '../../audio';
import { discardImportedMedia, importAudioOriginal } from '../../media';
import { onProjectLoaded, useProjectStore } from '../../store';
import { audioNamePrompt, audioNameTaken } from '../creator/audioNames';
import { promptDialog } from '../project/dialogStore';
import { currentDocumentCheck, useDocumentStore } from '../project/documentStore';
import { syncCurrentMediaOwnership } from '../project/mediaOwnership';
import { notify } from '../project/noticeStore';
import { placeDroppedAudio } from '../timeline/audioCommands';
import { refreshAudioMedia } from './audioRuntime';
import { useMissingMedia } from './missingMedia';

/** Where the recordings of files dropped on an audio lane go: on the track `trackId`, the first
 * from `start` on. */
export interface LaneDestination {
  trackId: string;
  start: number;
}

interface Job {
  file: File;
  /** The place of the drop the file came with, one object for all the files of that drop: its
   * `start` moves to the end of each clip placed. */
  lane: LaneDestination | null;
  /** Whether the document is still the one the file was given for. */
  current(): boolean;
}

/** What the import is doing, for the Audio tab: null when nothing is being read. */
export const useAudioImport = create<{ status: string | null }>(() => ({ status: null }));

const setStatus = (status: string | null) => useAudioImport.setState({ status });

/** The import under way: what Cancel stops. */
let active: AbortController | null = null;
/** The files still to import, in the order they were given. */
let waiting: Job[] = [];

/** Import `files` after the ones given before them; with `lane`, place each recording there, one
 * after the other. */
export function importAudioFiles(files: readonly File[], lane?: LaneDestination): void {
  if (!files.length) return;
  const current = currentDocumentCheck();
  const place = lane ? { ...lane } : null;
  waiting.push(...files.map((file) => ({ file, lane: place, current })));
  if (!active) void run();
}

/** Files dropped on the Audio tab or on an audio lane (`useFileDrop`): the folders among them are
 * said to be no recordings and left out, the files after them go on; a drop that brought no file
 * at all says so. Returns how many files were given to the queue. */
export function importDroppedAudio(
  files: readonly File[],
  folders: ReadonlySet<File>,
  lane?: LaneDestination,
): number {
  if (!files.length)
    notify({
      kind: 'warning',
      title: 'No file to import',
      message:
        'The browser was given no file to read. Drag the file from a folder instead, not from another app or a compressed folder.',
    });
  for (const folder of folders)
    notify({
      kind: 'error',
      title: `Could not import ${folder.name}`,
      message: `${folder.name} is a folder: drop the audio files themselves.`,
    });
  const readable = files.filter((file) => !folders.has(file));
  importAudioFiles(readable, lane);
  return readable.length;
}

/** Stop the import under way and forget the files that wait for it. */
export function cancelAudioImport(): void {
  waiting = [];
  active?.abort();
}

/** The service of the queue: another project drops what is being imported and what waits. Its
 * stop does too. */
export function startAudioImport(): () => void {
  const off = onProjectLoaded(cancelAudioImport);
  return () => {
    off();
    cancelAudioImport();
  };
}

async function run(): Promise<void> {
  const controller = new AbortController();
  active = controller;
  while (!controller.signal.aborted) {
    const job = waiting.shift();
    if (!job) break;
    // Given for a document that is gone: another project empties the queue, but the document's
    // session can change without one.
    if (!job.current()) continue;
    await importOne(job, controller.signal);
  }
  active = null;
  setStatus(null);
  // Files given after a cancel, while the cancelled import was still winding down.
  if (waiting.length) void run();
}

async function importOne({ file, lane, current }: Job, signal: AbortSignal): Promise<void> {
  setStatus(`Preparing ${file.name}…`);
  let published = false;
  try {
    const imported = await importAudioOriginal(
      file,
      (blob, signal) => inspectAudio(blob, { signal }),
      {
        signal,
        onProgress: (done, total) =>
          setStatus(`Importing ${file.name} · ${Math.round((done / Math.max(1, total)) * 100)}%`),
      },
    );
    if (signal.aborted || !current()) {
      // Cancelled, or another document: what waited for the one that is gone goes too.
      await discardImportedMedia(imported.lease, [imported.asset.contentHash]);
      return;
    }
    const assets = useProjectStore.getState().project.audioAssets;
    const known = assets.find((item) => item.contentHash === imported.asset.contentHash);
    // The same file imported again: it repairs a recording the project had lost.
    const repaired = !!known && useMissingMedia.getState().missing.has(imported.asset.contentHash);
    let asset = imported.asset;
    if (!known && audioNameTaken(assets, asset.name)) {
      // Another recording under a name in use: it gets a name of its own, or stays out.
      const name = await promptDialog(audioNamePrompt(assets, asset.name, file.name));
      if (name === null || !current() || signal.aborted) {
        await discardImportedMedia(imported.lease, [asset.contentHash]);
        return;
      }
      asset = { ...asset, name };
    }
    useProjectStore.getState().update((draft) => {
      if (!draft.audioAssets.some((item) => item.contentHash === asset.contentHash))
        draft.audioAssets.push(asset);
    });
    published = true;
    if (repaired) useDocumentStore.getState().noteMediaReturned(asset.contentHash);
    // On a lane the clip that appears says it.
    else if (known && !lane)
      notify({
        kind: 'info',
        title: `${file.name} is already in this project`,
        message: `It is the recording “${known.name}”.`,
      });
    if (lane) {
      const recording = useProjectStore
        .getState()
        .project.audioAssets.find((item) => item.contentHash === asset.contentHash);
      const clip = recording && placeDroppedAudio(recording.id, lane.trackId, lane.start);
      if (clip) lane.start = clip.end;
    }
    // Availability is independent of other missing originals blocking recovery ownership.
    refreshAudioMedia();
    await syncCurrentMediaOwnership();
    await imported.lease.release();
  } catch (error) {
    if (!signal.aborted)
      notify({
        kind: published ? 'warning' : 'error',
        title: published
          ? 'Audio imported; recovery needs attention'
          : `Could not import ${file.name}`,
        message: error instanceof Error ? error.message : String(error),
      });
  }
}
