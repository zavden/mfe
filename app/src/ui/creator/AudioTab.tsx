import { useRef, useState } from 'react';
import type { AudioAsset } from '../../model';
import { useProjectStore } from '../../store';
import { AUDIO_MIME } from '../dnd';
import { useFileDrop } from '../fileDrop';
import { FileDropOverlay } from '../FileDropOverlay';
import { CommitInput } from './CommitInput';
import { useDocumentStore } from '../project/documentStore';
import { confirmDelete } from '../project/dialogStore';
import { addAudioToTimeline } from '../timeline/audioCommands';
import { Icon } from '../timeline/icons';
import './audioCreator.css';
import {
  cancelAudioImport,
  importAudioFiles,
  importDroppedAudio,
  useAudioImport,
} from '../audio/audioImport';
import { useOriginalAvailable } from '../audio/missingMedia';

function AssetRow({ asset }: { asset: AudioAsset }) {
  const project = useProjectStore((state) => state.project);
  const [sourceStart, setSourceStart] = useState(0);
  const [sourceEnd, setSourceEnd] = useState(Math.min(asset.duration, 3600));
  const available = useOriginalAvailable(asset);
  const clips = project.audioClips.filter((clip) => clip.assetId === asset.id);
  const locked = clips.some(
    (clip) => project.tracks.find((track) => track.id === clip.trackId)?.locked,
  );
  const valid =
    [sourceStart, sourceEnd].every(Number.isFinite) &&
    sourceStart >= 0 &&
    sourceEnd > sourceStart &&
    sourceEnd <= asset.duration &&
    sourceEnd - sourceStart <= 3600;
  const remove = async () => {
    const session = useDocumentStore.getState().session;
    if (
      clips.length &&
      !(await confirmDelete({
        what: 'audio',
        title: 'Delete audio?',
        message: `Delete “${asset.name}” and its ${clips.length} timeline clip(s)?`,
        details: ['Undo restores the original recording and all clip edits.'],
      }))
    )
      return;
    if (useDocumentStore.getState().session !== session) return;
    useProjectStore.getState().update((draft) => {
      if (
        draft.audioClips.some(
          (clip) =>
            clip.assetId === asset.id &&
            draft.tracks.find((track) => track.id === clip.trackId)?.locked,
        )
      )
        return;
      draft.audioClips = draft.audioClips.filter((clip) => clip.assetId !== asset.id);
      draft.audioAssets = draft.audioAssets.filter((item) => item.id !== asset.id);
    });
  };
  return (
    <li className="audio-asset" data-testid={`audio-asset-${asset.id}`} data-audio-id={asset.id}>
      <div className="audio-asset-title">
        <span className="audio-asset-icon" aria-hidden="true">
          <Icon name="waveform" />
        </span>
        {/* The name is typed freely, emptied included, and kept on Enter or on leaving the field:
            one undo step, and never an empty name. */}
        <CommitInput
          label="Audio name"
          testId={`audio-name-${asset.id}`}
          value={asset.name}
          normalize={(name) => name.trim()}
          validate={(name) => (name.trim() ? null : 'A recording needs a name.')}
          onCommit={(name) =>
            useProjectStore.getState().update((draft) => {
              const target = draft.audioAssets.find((item) => item.id === asset.id);
              if (target) target.name = name;
            })
          }
        />
        <button
          type="button"
          className="btn audio-delete"
          data-testid={`audio-delete-${asset.id}`}
          disabled={locked}
          title={locked ? 'A locked track uses this audio' : 'Delete audio'}
          aria-label={`Delete ${asset.name}`}
          onClick={() => void remove()}
        >
          ×
        </button>
      </div>
      <p className="audio-asset-meta">
        {asset.duration < 60
          ? `${+asset.duration.toFixed(2)} s`
          : `${Math.floor(asset.duration / 60)}:${String(Math.floor(asset.duration % 60)).padStart(2, '0')}`}{' '}
        · {(asset.sampleRate / 1000).toFixed(1)} kHz · {clips.length} use
        {clips.length === 1 ? '' : 's'}
      </p>
      {available === false && (
        <p className="audio-missing" role="status">
          Original unavailable. Reimport the original file or open its portable project.
        </p>
      )}
      <div className="audio-source-range">
        <label>
          From (s)
          <input
            type="number"
            data-testid={`audio-add-from-${asset.id}`}
            min={0}
            max={asset.duration}
            step={0.01}
            value={sourceStart}
            onChange={(event) => setSourceStart(event.currentTarget.valueAsNumber)}
          />
        </label>
        <label>
          To (s)
          <input
            type="number"
            data-testid={`audio-add-to-${asset.id}`}
            min={sourceStart}
            max={asset.duration}
            step={0.01}
            value={sourceEnd}
            onChange={(event) => setSourceEnd(event.currentTarget.valueAsNumber)}
          />
        </label>
      </div>
      {asset.duration > 3600 && (
        <p className="audio-help">Choose up to 60 minutes of this recording for each placement.</p>
      )}
      <button
        type="button"
        className="btn audio-add"
        data-testid={`audio-add-${asset.id}`}
        disabled={!valid || available === false}
        draggable={valid && available !== false}
        onDragStart={(event) => {
          event.dataTransfer.setData(
            AUDIO_MIME,
            JSON.stringify({ assetId: asset.id, sourceStart, sourceEnd }),
          );
          event.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => addAudioToTimeline(asset.id, sourceStart, sourceEnd)}
      >
        Add to timeline
      </button>
    </li>
  );
}

/** The project's recordings. Its picker and a drop of files on it import them, through the
 * app's one queue (`ui/audio/audioImport.ts`), whose status and Cancel it shows: the files dropped
 * on an audio lane of the timeline wait their turn there too. */
export function AudioTab() {
  const assets = useProjectStore((state) => state.project.audioAssets);
  const input = useRef<HTMLInputElement>(null);
  const status = useAudioImport((state) => state.status);
  const [query, setQuery] = useState('');
  const drop = useFileDrop({
    onFiles: (files, { folders }) => void importDroppedAudio(files, folders),
  });
  const visible = assets.filter((asset) => asset.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="audio-library" data-testid="creator-audio" {...drop.area}>
      <div className="audio-library-toolbar">
        <span className="creator-search-field">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search audio…"
            aria-label="Search audio"
            data-testid="audio-search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </span>
        <button
          type="button"
          className="btn"
          data-testid="audio-import"
          disabled={status !== null}
          onClick={() => input.current?.click()}
        >
          Import audio…
        </button>
        <input
          type="file"
          hidden
          ref={input}
          multiple
          accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.webm"
          data-testid="audio-file-input"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            importAudioFiles(files);
          }}
        />
      </div>
      {status && (
        <div className="audio-import-status" role="status">
          {status}
          <button
            type="button"
            className="btn"
            data-testid="audio-import-cancel"
            onClick={cancelAudioImport}
          >
            Cancel
          </button>
        </div>
      )}
      {assets.length === 0 && (
        <p className="placeholder">
          Import MP3, WAV or other supported audio, or drop the files here or on an audio track. Add
          a source interval to an audio track, then edit its volume curve in the timeline.
        </p>
      )}
      <ul className="audio-asset-list">
        {visible.map((asset) => (
          <AssetRow key={asset.id} asset={asset} />
        ))}
      </ul>
      {drop.over && <FileDropOverlay testId="audio-drop">Drop audio to import it</FileDropOverlay>}
    </div>
  );
}
