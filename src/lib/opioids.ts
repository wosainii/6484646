import type { IndexEntry } from './data';
import { tr } from './i18n';
import { traitsOf } from './traits';

/* The warning at the top of every opioid's page (components/OpioidWarning.tsx).

   Each line puts into plain words what a source below says; they were last
   read on 2026-12-27. It says what kills, what not to take with it, and what
   an overdose looks like and what to do. It gives no dose. */

/** Filed as opioids, but they only block the receptors, or sit on them so
 *  weakly that they are used as the antidote. Warning people off one of
 *  these the way it warns them off heroin would be wrong of a medicine that
 *  reverses an overdose. Beside the ones lib/traits.ts names. */
const ONLY_BLOCKS = new Set(
    'aticaprant binaltorphimine clocinnamox cyprenorphine diprenorphine j-113397 jdtic naldemedine naltriben navacaprant oxilorphan pf-4455242 sb-612111 zyklophin'.split(' '),
);

/** Filed as opioids by the sync, though their own pages describe something
 *  else: a cough medicine, a blood pressure medicine, a gut medicine and two
 *  plant alkaloids. */
const NOT_OPIOIDS = new Set('droxypropine lofexidine protopine sinomenine trimebutine'.split(' '));

/** Whether a substance's page opens with the opioid warning: every opioid
 *  in the catalogue but the blockers and the few that aren't opioids. */
export function warnsAsOpioid(e: Pick<IndexEntry, 'id' | 'category'> & Partial<IndexEntry>): boolean {
    return e.category === 'Opioid' && !ONLY_BLOCKS.has(e.id) && !NOT_OPIOIDS.has(e.id) && !traitsOf(e as IndexEntry).has('opioidblocker');
}

export interface OpioidSource {
    name: string;
    url: string;
}

export const OPIOID_SOURCES: OpioidSource[] = [
    { name: 'WHO', url: 'https://www.who.int/news-room/fact-sheets/detail/opioid-overdose' },
    { name: 'CDC', url: 'https://cdc.gov/overdose-prevention/media/pdfs/2024/04/FactSheet-How-and-When-to-Use-Naloxone.pdf' },
    { name: 'NIDA', url: 'https://nida.nih.gov/publications/drugfacts/Naloxone' },
    // Methadone's: breathing is slowed most later than the pain relief peaks, and for longer; and what not to take with an opioid.
    { name: 'FDA label', url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=eddf7077-02fb-4771-9823-31984f4ff2bb' },
    // Phenobarbital's, for the barbiturates.
    { name: 'FDA label (phenobarbital)', url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=1750cd18-13e5-4ee5-8b45-4e56ea4d5ba6' },
];

/** What is known of one opioid in particular, said before what is true of
 *  them all. */
export function opioidNote(id: string): { text: string; sources: OpioidSource[] } | null {
    if (id !== 'ic-26') return null;
    return {
        // Smolders 2026: four in intensive care, all with slowed breathing;
        // a half-life of about 13 hours, from one of them. Pakanen 2026: a
        // death in Finland, and the two German police reported in 2025.
        text: tr(
            'Methiodone’s code name is WIN 1161-3, so some people call it “1161”. It is a strong opioid. It has killed people in Germany and Finland, and in the Netherlands four people needed intensive care, all with slowed breathing. It stays in the body for a long time: in one of them, half of it took about 13 hours to go.',
        ),
        sources: [
            { name: 'Smolders 2026', url: 'https://doi.org/10.1007/s00204-026-04624-4' },
            { name: 'Pakanen 2026', url: 'https://doi.org/10.1002/dta.70148' },
        ],
    };
}

/** What people have posted about one opioid in particular: each a line cut
 *  out of a screenshot (public/posts) and drawn again on an empty picture, so
 *  no name, face, date or count is anywhere in the file. Only posts about the
 *  harm it did. Nobody has checked them, and the page says so. */
export function opioidPosts(id: string): { src: string; says: string }[] {
    if (id !== 'ic-26') return [];
    return [
        { src: '/posts/methiodone-1.webp', says: tr('“Died of a 1161 overdose”') },
        { src: '/posts/methiodone-2.webp', says: tr('“Took 1161 and died”') },
        { src: '/posts/methiodone-3.webp', says: tr('“When I hear 1161 now, it’s like hearing a death sentence”') },
        { src: '/posts/methiodone-4.webp', says: tr('“I don’t dare buy 1161 any more”') },
        { src: '/posts/methiodone-5.webp', says: tr('“1161 harms people”') },
    ];
}
