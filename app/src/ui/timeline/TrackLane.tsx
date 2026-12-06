/* A track's lane on the timeline: the element its clips are drawn in. An unlocked audio lane also
 * takes the files dragged from the desktop (`useFileDrop`, on `'Files'` alone: before the drop a
 * system may name an audio file's type its own way, or not at all). While they are over it, it
 * marks the time the first of them would start at; dropped, they are imported and their
 * recordings placed there, one after the other (`importDroppedAudio`), and the Creator, when it is
 * open, shows its Audio tab, where the import is followed. A folded Creator stays folded. Every
 * other lane leaves a drag of files to the app's guard, which refuses it (`guardFileDrops`).
 *
 * The lane's own drags — a formula of the Creator, a recording of the Audio tab — are the
 * timeline's, through the handlers it is given; `dropTime` is the rule for all of them. */
import type { DragEvent as ReactDragEvent, HTMLAttributes } from 'react';
import { useState } from 'react';
import type { Track } from '../../model';
import { importDroppedAudio } from '../audio/audioImport';
import { showCreatorTab } from '../creator/creatorTab';
import { useFileDrop } from '../fileDrop';
import { usePanels } from '../panelsStore';
import type { ScreenPoint } from '../pointer';

interface TrackLaneProps extends HTMLAttributes<HTMLDivElement> {
  track: Track;
  /** The time a drop at a point of the screen is at. */
  dropTime(point: ScreenPoint): number;
  pxPerSecond: number;
  'data-testid'?: string;
}

export function TrackLane({
  track,
  dropTime,
  pxPerSecond,
  children,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ...lane
}: TrackLaneProps) {
  /** Where the first recording would start, while files are over the lane. */
  const [at, setAt] = useState(0);
  const files = useFileDrop({
    accepts: () => track.kind === 'audio' && !track.locked,
    onOver: (point) => setAt(dropTime(point)),
    onFiles: (dropped, drop) => {
      const start = dropTime(drop);
      const queued = importDroppedAudio(dropped, drop.folders, { trackId: track.id, start });
      if (queued && !usePanels.getState().collapsed.creator) showCreatorTab('audio');
    },
  });
  const both =
    (
      own: ((event: ReactDragEvent<HTMLDivElement>) => void) | undefined,
      taken: (event: ReactDragEvent) => void,
    ) =>
    (event: ReactDragEvent<HTMLDivElement>) => {
      own?.(event);
      taken(event);
    };
  return (
    <div
      {...lane}
      onDragEnter={both(onDragEnter, files.area.onDragEnter)}
      onDragOver={both(onDragOver, files.area.onDragOver)}
      onDragLeave={both(onDragLeave, files.area.onDragLeave)}
      onDrop={both(onDrop, files.area.onDrop)}
    >
      {children}
      {files.over && (
        <>
          <div className="tl-file-drop" data-testid={`track-file-drop-${track.id}`} />
          <div
            className="tl-file-drop-start"
            data-testid={`track-file-drop-start-${track.id}`}
            style={{ left: at * pxPerSecond }}
          >
            <span>Drop audio to place it here</span>
          </div>
        </>
      )}
    </div>
  );
}
