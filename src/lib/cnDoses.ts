import { pref, setPref, usePref } from './prefs';

/* Whether the doses of substances controlled in mainland China are shown in
   Chinese after all: off unless the reader ticks the disclaimer on a
   substance page, and turned off again in Settings. Kept with the other
   settings (lib/prefs.ts), so with an account it's ticked once for all of
   the reader's devices. */

export const cnDosesShown = (): boolean => pref('doses.cn');

export const setCnDosesShown = (on: boolean) => setPref('doses.cn', on);

export const useCnDosesShown = (): boolean => usePref('doses.cn');
