import { setPref, usePref } from './prefs';

/* Whether a session's mark in the journal is drawn as solid dots or as
   hollow rings: a look, kept with the other settings (lib/prefs.ts). Solid
   unless rings are chosen. */

export type MarkStyle = 'solid' | 'ring';

export const setMarkStyle = (style: MarkStyle) => setPref('journal.mark', style);

export const useMarkStyle = (): MarkStyle => usePref('journal.mark');
