import { setPref, usePref } from './prefs';

/* Whether a phone shows the site's address over every page, as
   hrt.mahiro.uk does: a look, kept with the other settings (lib/prefs.ts).
   Off until it's turned on in Settings, General. */

export const setSiteAddressShown = (on: boolean) => setPref('address', on);

export const useSiteAddressShown = (): boolean => usePref('address');
