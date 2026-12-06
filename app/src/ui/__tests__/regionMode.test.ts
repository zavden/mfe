import { describe, expect, it } from 'vitest';
import { keepsSelection, regionMerge, regionMode } from '../regionMode';

const keys = (shiftKey: boolean, ctrlKey: boolean, metaKey = false) => ({
  shiftKey,
  ctrlKey,
  metaKey,
});

describe('what a rectangle does by the keys held at its press', () => {
  it('replaces with no key, adds with Shift, inverts with Ctrl or ⌘', () => {
    expect(regionMode(keys(false, false))).toBe('replace');
    expect(regionMode(keys(true, false))).toBe('add');
    expect(regionMode(keys(false, true))).toBe('toggle');
    expect(regionMode(keys(false, false, true))).toBe('toggle');
  });

  it('adds with both held, as Ctrl/⌘+Shift+click adds a range', () => {
    expect(regionMode(keys(true, true))).toBe('add');
    expect(regionMode(keys(true, false, true))).toBe('add');
  });
});

describe('a press or a click on empty space', () => {
  it('clears the selection with no key, and keeps it with Shift, Ctrl or ⌘ held', () => {
    expect(keepsSelection(keys(false, false))).toBe(false);
    expect(keepsSelection(keys(true, false))).toBe(true);
    expect(keepsSelection(keys(false, true))).toBe(true);
    expect(keepsSelection(keys(false, false, true))).toBe(true);
    expect(keepsSelection(keys(true, true))).toBe(true);
  });
});

describe('the selection while a rectangle runs', () => {
  it('is what it touches alone, with no key', () => {
    expect(regionMerge(['a', 'b'], ['c', 'b'], 'replace')).toEqual(['c', 'b']);
    expect(regionMerge(['a', 'b'], [], 'replace')).toEqual([]);
    expect(regionMerge(['a'], ['c', 'c', 'b'], 'replace')).toEqual(['c', 'b']);
  });

  it('adds what it touches after what was selected, each once', () => {
    expect(regionMerge(['a', 'b'], ['c', 'd'], 'add')).toEqual(['a', 'b', 'c', 'd']);
    expect(regionMerge(['a', 'b'], ['c', 'b', 'a'], 'add')).toEqual(['a', 'b', 'c']);
    expect(regionMerge(['b', 'a'], [], 'add')).toEqual(['b', 'a']);
    expect(regionMerge([], [], 'add')).toEqual([]);
  });

  it('inverts what it touches: what was selected leaves, what was not joins', () => {
    expect(regionMerge(['a', 'b'], ['c', 'd'], 'toggle')).toEqual(['a', 'b', 'c', 'd']);
    expect(regionMerge(['a', 'b', 'c'], ['b'], 'toggle')).toEqual(['a', 'c']);
    expect(regionMerge(['a', 'b'], ['b', 'c', 'a', 'd'], 'toggle')).toEqual(['c', 'd']);
    expect(regionMerge(['a', 'b'], ['a', 'b'], 'toggle')).toEqual([]);
    // What it does not touch is left as it was.
    expect(regionMerge(['b', 'a'], [], 'toggle')).toEqual(['b', 'a']);
  });

  it('starts from the selection at the press at every move: a rectangle that shrinks gives back', () => {
    const initial = ['a', 'b'];
    // It grows over b and c, then lets b go.
    expect(regionMerge(initial, ['b', 'c'], 'toggle')).toEqual(['a', 'c']);
    expect(regionMerge(initial, ['c'], 'toggle')).toEqual(['a', 'b', 'c']);
    expect(regionMerge(initial, [], 'toggle')).toEqual(['a', 'b']);
  });

  it('does not change what it is given, and gives a list of its own', () => {
    const initial = ['a', 'b'];
    const touched = ['b', 'c'];
    regionMerge(initial, touched, 'toggle');
    regionMerge(initial, touched, 'add').push('z');
    expect(initial).toEqual(['a', 'b']);
    expect(touched).toEqual(['b', 'c']);
    expect(regionMerge(initial, touched, 'replace')).not.toBe(touched);
    expect(regionMerge(initial, [], 'add')).not.toBe(initial);
  });
});
