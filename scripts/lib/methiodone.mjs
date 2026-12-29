// What has been measured in people for methiodone (IC-26), from the three
// 2026 case reports. Neither TripSit nor PsychonautWiki has any of it, and
// both scripts/sync-substances.mjs (which rewrites every file from TripSit)
// and scripts/pharmacology.mjs (which rewrites `pharmacology` from
// PsychonautWiki) would drop it, so each of them puts it back from here.
//
// Every number says how many people it came from and what it can't be
// compared with: a half-life from a single patient, and concentrations from
// blood taken after death beside plasma taken in life. Its words in Chinese
// are in src/lib/zh-Hant-data.ts and zh-Hans-data.ts, under `phrases` and
// `infobox`.

/** The papers behind every line here. */
export const METHIODONE_CITATIONS = [
    {
        title:
            'Smolders EJ, Klein T, Vries-Koenjer MLM, et al. Methiodone (IC-26) a case series: an old, but novel, opioid substance causing severe toxicity. Archives of Toxicology, 2026.',
        url: 'https://doi.org/10.1007/s00204-026-04624-4',
    },
    {
        title:
            'Kutzler J, Postupka A, Auwärter V. Phase I metabolism of the methadone analog methiodone (IC-26) in pooled human liver microsomes and its detection in seven authentic human cases. Archives of Toxicology, 2026.',
        url: 'https://doi.org/10.1007/s00204-026-04546-1',
    },
    {
        title:
            'Pakanen L, Ketola RA, Kriikku P. First occurrence of fatal intoxication involving methiodone (IC-26) in Finland; a medicolegal autopsy case report. Drug Testing and Analysis, 2026.',
        url: 'https://doi.org/10.1002/dta.70148',
    },
];

/** Smolders 2026: four people in intensive care, and a half-life worked out
 *  from one of them. It is the only one on record, so the page says so where
 *  it shows it, and lib/advice.ts reads it for how long a dose is reckoned
 *  with in the journal. */
export const METHIODONE_HALF_LIFE = 'About 13 h, estimated in one patient (Smolders 2026)';

/** What was found in the blood of people who lived and of people who died.
 *  The ranges overlap, so the page draws no safe level from them. */
export const METHIODONE_TOXICITY = [
    'In people who survived, blood or plasma held 0.019 to 0.64 mg/L: two cases in France and four in the Netherlands (Smolders 2026, Pakanen 2026)',
    'In deaths, blood held 0.025 to 0.93 mg/L in six cases, and 1.5 mg/L in one in Finland, where methadone and clonazepam were in the blood too (Kutzler 2026, Pakanen 2026)',
    'Those ranges overlap, and blood measured after death cannot be compared with plasma in life, so no concentration is known to be safe',
];

/** What the body does with it (pages/Substance.tsx, "In the body"): the
 *  half-life above, then Kutzler 2026's metabolites, from human liver
 *  microsomes and seven people's samples. Nobody has measured how much of a
 *  dose gets in, so there is no `absorbed` row. */
export const METHIODONE_BODY = [
    { what: 'halfLife', says: METHIODONE_HALF_LIFE },
    { what: 'brokenDown', says: 'Liver, mostly by N-demethylation (human liver microsomes, Kutzler 2026)' },
    { what: 'turnsInto', says: 'N-desmethyl methiodone; N,N-didesmethyl methiodone; hydroxylated metabolites' },
    { what: 'leaves', says: 'Found in urine, as the drug itself and its metabolites (Kutzler 2026)' },
];

/** Puts all of it on methiodone's entry, wherever a script has just rebuilt
 *  one from its own sources. */
export function withMethiodone(d) {
    if (!d || d.id !== 'ic-26') return d;
    d.halfLife = METHIODONE_HALF_LIFE;
    d.toxicity = METHIODONE_TOXICITY;
    d.pharmacology = { ...(d.pharmacology ?? {}), body: METHIODONE_BODY };
    const had = new Set(METHIODONE_CITATIONS.map((c) => c.url));
    d.citations = [...METHIODONE_CITATIONS, ...(d.citations ?? []).filter((c) => !had.has(c.url))];
    return d;
}
