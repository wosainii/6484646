import type { Verdict } from './mix';

/** The pairs the intro's mix screen goes through, one after another
 *  (pages/Onboarding.tsx). Each verdict is the one the mix checker gives for
 *  that pair, which tests/intro-pairs.test.ts holds them to. All of them are
 *  legal to buy or be prescribed, and no two neighbours have the same verdict,
 *  so every turn of the screen changes its answer. */
export const INTRO_PAIRS: [id: string, name: string, id: string, name: string, verdict: Verdict][] = [
    ['alcohol', 'Alcohol', 'diphenhydramine', 'Diphenhydramine', 'Dangerous'],
    ['estradiol-valerate', 'Estradiol valerate', 'nicotine', 'Nicotine', 'Caution'],
    ['oxycodone', 'Oxycodone', 'diazepam', 'Diazepam', 'Dangerous'],
    ['estradiol-valerate', 'Estradiol valerate', 'cyproterone-acetate', 'Cyproterone acetate', 'Low risk'],
    ['alcohol', 'Alcohol', 'zolpidem', 'Zolpidem', 'Dangerous'],
    ['caffeine', 'Caffeine', 'methylphenidate', 'Methylphenidate', 'Unsafe'],
    ['methylphenidate', 'Methylphenidate', 'moclobemide', 'Moclobemide', 'Dangerous'],
    ['sertraline', 'Sertraline', 'caffeine', 'Caffeine', 'Low risk'],
    ['zolpidem', 'Zolpidem', 'alprazolam', 'Alprazolam', 'Dangerous'],
    ['caffeine', 'Caffeine', 'alcohol', 'Alcohol', 'Caution'],
];
