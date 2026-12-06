/* Which tab the Creator shows. A store rather than the panel's own state so that something done
 * elsewhere can bring a tab forward: files dropped on an audio lane of the timeline show the Audio
 * tab, where their import is followed and their recordings appear. */
import { create } from 'zustand';

export type CreatorTab = 'formulas' | 'templates' | 'audio';

export const useCreatorTab = create<{ tab: CreatorTab }>(() => ({ tab: 'formulas' }));

export function showCreatorTab(tab: CreatorTab): void {
  useCreatorTab.setState({ tab });
}
