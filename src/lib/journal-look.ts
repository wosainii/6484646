import { setPref, usePref } from './prefs';

/* How the journal's log is shown: as the list of its sessions, newest
   first, as a calendar of the months they fall in
   (components/JournalCalendar.tsx), or on a map (components/SessionViews.tsx),
   chosen above the log (pages/Journal.tsx). A setting like the others
   (lib/prefs.ts): the list until another is chosen. */

export type JournalLook = 'list' | 'calendar' | 'map';

export const setJournalLook = (look: JournalLook) => setPref('journal.look', look);

export const useJournalLook = (): JournalLook => usePref('journal.look');
