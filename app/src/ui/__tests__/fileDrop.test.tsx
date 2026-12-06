import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  carriesFiles,
  carriesType,
  droppedFiles,
  fileDropEffect,
  guardFileDrops,
  useFileDrop,
} from '../fileDrop';
import { FileDropOverlay } from '../FileDropOverlay';

/** What a browser shows of a drag before the drop: the kinds, and each file's type. */
const drag = (...types: string[]) => ({
  types: ['Files'],
  items: types.map((type) => ({ kind: 'file', type })),
  dropEffect: 'none',
});
const textDrag = { types: ['text/plain'], items: [{ kind: 'string', type: 'text/plain' }] };
const json = () => drag('application/json');

function Area({
  accepts,
  onOver,
  onFiles,
}: {
  accepts?: (data: DataTransfer) => boolean;
  onOver?: Parameters<typeof useFileDrop>[0]['onOver'];
  onFiles: Parameters<typeof useFileDrop>[0]['onFiles'];
}) {
  const drop = useFileDrop({ accepts, onOver, onFiles });
  return (
    <div data-testid="area" {...drop.area}>
      <button type="button">Inside</button>
      <iframe title="child" data-testid="frame" onLoad={(e) => drop.watchFrame(e.currentTarget)} />
      {drop.over && <FileDropOverlay testId="overlay">Drop it here</FileDropOverlay>}
    </div>
  );
}

/** A drag event as the browser sends it, on `target`; the event comes back to be asked. */
function send(type: string, target: Element, data: unknown = json()): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer: data });
  fireEvent(target, event);
  return event as unknown as DragEvent;
}
const inside = () => screen.getByText('Inside');
const overlay = () => screen.queryByTestId('overlay');

describe('what a drag tells before the drop', () => {
  it('knows a drag of files from a drag of text', () => {
    expect(carriesFiles(drag('application/json'))).toBe(true);
    expect(carriesFiles(textDrag)).toBe(false);
    expect(carriesFiles(null)).toBe(false);
  });

  it('finds a file of a type only when the browser names it', () => {
    expect(carriesType(drag('image/png', 'application/json'), 'application/json')).toBe(true);
    expect(carriesType(drag('image/png'), 'application/json')).toBe(false);
    // A type the system does not know is empty, and a browser may hide the list altogether.
    expect(carriesType(drag(''), 'application/json')).toBe(false);
    expect(carriesType({ types: ['Files'] }, 'application/json')).toBe(false);
    expect(
      carriesType(
        { types: ['text/plain'], items: [{ kind: 'string', type: 'application/json' }] },
        'application/json',
      ),
    ).toBe(false);
  });
});

describe('what a drop brings', () => {
  const file = (name: string) => new File(['x'], name);
  const item = (directory: boolean | null) => ({
    kind: 'file',
    webkitGetAsEntry: () => (directory === null ? null : { isDirectory: directory }),
  });

  it('tells the folders among the files by their items, read at the drop', () => {
    const [song, folder, other] = [file('song.mp3'), file('Recordings'), file('other.wav')];
    const text = { kind: 'string' };
    const { files, folders } = droppedFiles({
      files: [song, folder, other],
      // A file manager adds the paths as a text: it is no file of the drop.
      items: [item(false), text, item(true), item(null)],
    });
    expect(files).toEqual([song, folder, other]);
    expect([...folders]).toEqual([folder]);
  });

  it('knows no folder when the items do not say', () => {
    const [song, folder] = [file('song.mp3'), file('Recordings')];
    expect(droppedFiles({ files: [song, folder] }).folders.size).toBe(0);
    // Gone already, or not as many as the files.
    expect(droppedFiles({ files: [song, folder], items: [item(true)] }).folders.size).toBe(0);
    expect(droppedFiles({ files: [], items: [] })).toEqual({ files: [], folders: new Set() });
  });
});

describe('the answer to a drag of files', () => {
  it('is a copy, or a link when the source allows no copy, and never a move', () => {
    for (const allowed of ['copy', 'copyLink', 'copyMove', 'all', 'uninitialized', undefined])
      expect(fileDropEffect(allowed)).toBe('copy');
    // A drag made by a script allows nothing, and is taken as a copy.
    expect(fileDropEffect('none')).toBe('copy');
    expect(fileDropEffect('link')).toBe('link');
    expect(fileDropEffect('linkMove')).toBe('link');
    expect(fileDropEffect('move')).toBeNull();
  });
});

describe('useFileDrop', () => {
  it('raises the overlay when files enter the area, and takes them when they are dropped', () => {
    const onFiles = vi.fn();
    render(<Area onFiles={onFiles} />);
    expect(overlay()).toBeNull();
    expect(send('dragenter', inside(), textDrag).defaultPrevented).toBe(false);
    expect(overlay()).toBeNull();
    // Accepting the drag as it enters is what lets a drop follow with no move in between.
    const enter = send('dragenter', inside());
    expect(enter.defaultPrevented).toBe(true);
    expect(enter.dataTransfer!.dropEffect).toBe('copy');
    expect(overlay()).toHaveTextContent('Drop it here');
    send('dragenter', overlay()!);
    send('dragleave', inside());
    expect(overlay()).toBeVisible();
    const over = send('dragover', overlay()!);
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer!.dropEffect).toBe('copy');
    const file = new File(['{}'], 'theme.json', { type: 'application/json' });
    const dropped = send('drop', overlay()!, { ...json(), files: [file] });
    expect(dropped.defaultPrevented).toBe(true);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([file], expect.anything());
    expect(overlay()).toBeNull();
  });

  it('lowers the overlay when the drag leaves the overlay', () => {
    render(<Area onFiles={vi.fn()} />);
    send('dragenter', inside());
    send('dragenter', overlay()!);
    send('dragleave', inside());
    send('dragleave', overlay()!);
    expect(overlay()).toBeNull();
  });

  it('lowers the overlay when the drag leaves before the browser ever looked at the overlay', () => {
    // The drag clips an edge of the area, or is cancelled without another move: what the
    // browser leaves is the element it had entered, and the overlay hears nothing of its own.
    const onFiles = vi.fn();
    render(<Area onFiles={onFiles} />);
    send('dragenter', inside());
    expect(overlay()).toBeVisible();
    send('dragleave', inside());
    expect(overlay()).toBeNull();
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('takes a drop on the element the drag had entered, the overlay never having been hit', () => {
    const onFiles = vi.fn();
    render(<Area onFiles={onFiles} />);
    send('dragenter', inside());
    const file = new File(['{}'], 'theme.json', { type: 'application/json' });
    const dropped = send('drop', inside(), { ...json(), files: [file] });
    expect(dropped.defaultPrevented).toBe(true);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([file], expect.anything());
    expect(overlay()).toBeNull();
  });

  it('lowers a raised overlay at the first press or key: no drag is under way by then', () => {
    render(<Area onFiles={vi.fn()} />);
    send('dragenter', inside());
    fireEvent.pointerDown(overlay()!);
    expect(overlay()).toBeNull();
    send('dragenter', inside());
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(overlay()).toBeNull();
    // A drop somewhere else in the page ends the drag too.
    send('dragenter', inside());
    send('drop', document.body);
    expect(overlay()).toBeNull();
  });

  it('tells where the drag is while it is over the area, and where it was let go', () => {
    const onOver = vi.fn();
    const onFiles = vi.fn();
    render(<Area onOver={onOver} onFiles={onFiles} />);
    /** `send`, at a point of the screen. */
    const at = (type: string, target: Element, x: number, data: unknown = json()) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { dataTransfer: data, clientX: x, clientY: 2 * x });
      fireEvent(target, event);
    };
    at('dragenter', inside(), 10);
    at('dragover', overlay()!, 30);
    expect(onOver.mock.calls.map(([point]) => point)).toEqual([
      { clientX: 10, clientY: 20 },
      { clientX: 30, clientY: 60 },
    ]);
    const song = new File(['x'], 'song.mp3');
    const folder = new File([''], 'Recordings');
    at('drop', overlay()!, 50, {
      ...json(),
      files: [song, folder],
      items: [
        { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: false }) },
        { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) },
      ],
    });
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([song, folder], {
      clientX: 50,
      clientY: 100,
      folders: new Set([folder]),
    });
    expect(onOver).toHaveBeenCalledTimes(2);
  });

  it('hands over a drop of files that brings none: the area says so', () => {
    const onFiles = vi.fn();
    render(<Area onFiles={onFiles} />);
    send('dragenter', inside());
    expect(send('drop', overlay()!, { ...json(), files: [] }).defaultPrevented).toBe(true);
    expect(onFiles).toHaveBeenCalledOnce();
    expect(onFiles.mock.calls[0]![0]).toEqual([]);
  });

  it('answers with a link a source that allows no copy, and refuses one that allows only a move', () => {
    const onFiles = vi.fn();
    render(<Area onFiles={onFiles} />);
    const link = send('dragenter', inside(), { ...json(), effectAllowed: 'link' });
    expect(link.defaultPrevented).toBe(true);
    expect(link.dataTransfer!.dropEffect).toBe('link');
    expect(overlay()).toBeVisible();
    send('dragleave', inside());
    // A move asked for (a key held): the area takes nothing, and the guard refuses it.
    const move = send('dragenter', inside(), { ...json(), effectAllowed: 'move' });
    expect(move.defaultPrevented).toBe(false);
    expect(overlay()).toBeNull();
    expect(send('dragover', inside(), { ...json(), effectAllowed: 'move' }).defaultPrevented).toBe(
      false,
    );
    const file = new File(['{}'], 'theme.json');
    const dropped = send('drop', inside(), { ...json(), effectAllowed: 'move', files: [file] });
    expect(dropped.defaultPrevented).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('leaves alone the drags its area does not take', () => {
    const onFiles = vi.fn();
    render(<Area accepts={(data) => carriesType(data, 'application/json')} onFiles={onFiles} />);
    const picture = send('dragenter', screen.getByTestId('area'), drag('image/png'));
    expect(picture.defaultPrevented).toBe(false);
    expect(send('dragover', inside(), drag('image/png')).defaultPrevented).toBe(false);
    expect(send('drop', inside(), drag('image/png')).defaultPrevented).toBe(false);
    expect(overlay()).toBeNull();
    expect(onFiles).not.toHaveBeenCalled();
    send('dragenter', screen.getByTestId('area'));
    expect(overlay()).toBeVisible();
  });

  describe('with a frame inside the area', () => {
    function frameBody() {
      const frame = screen.getByTestId<HTMLIFrameElement>('frame');
      fireEvent.load(frame);
      return frame.contentDocument!.body;
    }

    it('raises the overlay for a drag that enters the frame first, and keeps it on the way out to it', () => {
      render(<Area accepts={(data) => carriesType(data, 'application/json')} onFiles={vi.fn()} />);
      const body = frameBody();
      expect(send('dragenter', body, drag('image/png')).defaultPrevented).toBe(false);
      expect(overlay()).toBeNull();
      const enter = send('dragenter', body);
      expect(enter.defaultPrevented).toBe(true);
      expect(overlay()).toBeVisible();
      // The overlay now covers the frame: the browser enters it and leaves the frame's element.
      send('dragenter', overlay()!);
      send('dragleave', body);
      expect(overlay()).toBeVisible();
    });

    it('lowers the overlay when the drag leaves the frame without reaching the overlay', () => {
      render(<Area onFiles={vi.fn()} />);
      const body = frameBody();
      send('dragenter', body);
      expect(overlay()).toBeVisible();
      send('dragleave', body);
      expect(overlay()).toBeNull();
    });

    it('takes a drop inside the frame, and guards the frame against the files nobody takes', () => {
      const onFiles = vi.fn();
      render(<Area accepts={(data) => carriesType(data, 'application/json')} onFiles={onFiles} />);
      const body = frameBody();
      send('dragenter', body);
      const over = send('dragover', body);
      expect(over.defaultPrevented).toBe(true);
      expect(over.dataTransfer!.dropEffect).toBe('copy');
      const file = new File(['{}'], 'theme.json', { type: 'application/json' });
      expect(send('drop', body, { ...json(), files: [file] }).defaultPrevented).toBe(true);
      expect(onFiles).toHaveBeenCalledExactlyOnceWith([file], expect.anything());
      expect(overlay()).toBeNull();
      // A picture dropped beside the frame's own drop zones opens nothing.
      const stray = send('dragover', body, { ...drag('image/png'), dropEffect: 'copy' });
      expect(stray.defaultPrevented).toBe(true);
      expect(stray.dataTransfer!.dropEffect).toBe('none');
      expect(onFiles).toHaveBeenCalledOnce();
    });
  });
});

describe('guardFileDrops', () => {
  const send = (type: 'dragover' | 'drop', target: Element, data: unknown) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: data });
    target.dispatchEvent(event);
    return event as unknown as DragEvent;
  };

  it('refuses a file dropped where nothing takes it, so the browser does not open it', () => {
    const stop = guardFileDrops();
    const over = send('dragover', document.body, {
      ...drag('application/json'),
      dropEffect: 'copy',
    });
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer!.dropEffect).toBe('none');
    expect(send('drop', document.body, drag('application/json')).defaultPrevented).toBe(true);
    stop();
    expect(send('drop', document.body, drag('application/json')).defaultPrevented).toBe(false);
  });

  it('leaves alone other drags, the places that take files and a file field', () => {
    const stop = guardFileDrops();
    expect(send('dragover', document.body, textDrag).defaultPrevented).toBe(false);
    const zone = document.createElement('div');
    zone.addEventListener('dragover', (event) => {
      event.preventDefault();
      (event as DragEvent).dataTransfer!.dropEffect = 'copy';
    });
    const field = document.createElement('input');
    field.type = 'file';
    document.body.append(zone, field);
    const taken = send('dragover', zone, { ...drag('image/png'), dropEffect: 'none' });
    expect(taken.dataTransfer!.dropEffect).toBe('copy');
    expect(send('dragover', field, drag('image/png')).defaultPrevented).toBe(false);
    expect(send('drop', field, drag('image/png')).defaultPrevented).toBe(false);
    zone.remove();
    field.remove();
    stop();
  });
});
