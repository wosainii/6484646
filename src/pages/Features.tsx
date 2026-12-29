import React, { useEffect } from 'react';
import { Link } from '../components/Link';
import PageHeader, { PAGE_COLUMN } from '../components/PageHeader';
import { settingsSection } from '../components/SettingsListItem';
import Switch from '../components/Switch';
import { PICTURE_PARTS, setPictureLook, usePictureLook, withLook, type PictureLook, type PicturePart } from '../components/PictureExport';
import Segmented from '../components/Segmented';
import { PALETTE } from '../lib/journal';
import { doseText } from '../lib/data';
import type { NightPicture } from '../lib/picture';
import { PAPER } from '../lib/pictureLayout';
import { FEATURES, useFeature, useFeatures, type Feature } from '../lib/features';
import { currentLang, roaName, tr } from '../lib/i18n';
import { stopShare } from '../lib/watch';

/* Settings, Features: a switch for each thing the journal does beyond
   keeping doses (lib/features.ts). Off, a feature is hidden and does
   nothing; what it kept stays where it was. */

const muted = 'text-[var(--text-muted)]';

function Row({ id, label, says, checked, onChange }: { id: Feature; label: string; says: string; checked: boolean; onChange: (v: boolean) => void }) {
    const key = React.useId();
    return (
        <div className="w-full min-h-14 flex items-center justify-between gap-4 py-3.5">
            <label htmlFor={key} className="cursor-pointer">
                <span className="block text-sm text-[var(--text)]">{label}</span>
                <span id={`${key}-says`} className={`block text-xs ${muted} mt-0.5`}>
                    {says}
                </span>
            </label>
            <Switch id={key} checked={checked} onChange={onChange} label={label} describedBy={`${key}-says`} key={id} />
        </div>
    );
}

const PART_LABEL: Record<PicturePart, string> = {
    title: 'Session name',
    chart: 'Chart',
    structures: 'Structures',
    doses: 'Doses',
    times: 'Peak times',
    mixes: 'Mixing',
    rating: 'Rating',
};

/** What a night's picture has on it, a chip each, on until tapped off, and
 *  its colours; beside an example, whole and drawn here as the real one is,
 *  of a made-up evening. On a phone the example comes first. */
function PictureLookRow() {
    const look = usePictureLook();
    const dark = look.theme === 'app' ? document.documentElement.classList.contains('dark') : look.theme === 'dark';
    const example = useExample(look, dark);
    const off = new Set(look.off);
    const flip = (k: PicturePart) => setPictureLook({ off: off.has(k) ? look.off.filter(x => x !== k) : [...look.off, k] });
    return (
        <div className="@container w-full py-3.5">
            <div className="flex flex-col gap-6 @lg:flex-row">
                <div
                    // As tall as the example with everything on it, so what's under it stays put while parts are turned off.
                    className="aspect-[6/11] w-3/5 shrink-0 self-center overflow-hidden rounded-[var(--radius-md)] outline outline-[var(--border)] @lg:w-[calc(50%-0.75rem)] @lg:self-start"
                    style={{ background: dark ? PAPER.dark : PAPER.light }}
                >
                    {example && <img src={example} alt={tr('Example')} className="block w-full" />}
                </div>
                <div className="min-w-0 flex-1">
                    <span className="block text-sm text-[var(--text)]">{tr('On the image')}</span>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {PICTURE_PARTS.map(k => (
                            <button
                                type="button"
                                key={k}
                                aria-pressed={!off.has(k)}
                                onClick={() => flip(k)}
                                className={`chip tap-target whitespace-nowrap ${off.has(k) ? 'chip-static' : 'chip-on'}`}
                            >
                                {tr(PART_LABEL[k])}
                            </button>
                        ))}
                    </div>
                    <span className="mt-6 block text-sm text-[var(--text)]">{tr('Image colours')}</span>
                    <Segmented
                        className="mt-3"
                        aria-label={tr('Image colours')}
                        value={look.theme}
                        onChange={theme => setPictureLook({ theme })}
                        options={[
                            { id: 'app', label: tr('As the app') },
                            { id: 'light', label: tr('Light', undefined, 'theme') },
                            { id: 'dark', label: tr('Dark') },
                        ]}
                    />
                </div>
            </div>
        </div>
    );
}

/** The picture of the example evening, as an object URL, once it's drawn;
 *  and again when anything it shows is turned on or off here. */
function useExample(look: PictureLook, dark: boolean): string | undefined {
    const [url, setUrl] = React.useState<string>();
    const shade = useFeature('shade');
    const together = useFeature('together');
    useEffect(() => {
        let gone = false;
        let made: string | undefined;
        void import('../lib/picture')
            .then(({ draw }) => draw(withLook(example(), look)))
            .then(blob => {
                if (!gone) setUrl((made = URL.createObjectURL(blob)));
            })
            .catch(() => {
                /* no canvas: no example */
            });
        return () => {
            gone = true;
            if (made) URL.revokeObjectURL(made);
        };
    }, [look, dark, shade, together]);
    return url;
}

/** A made-up evening of everyday things, its names, times and what doesn't
 *  mix as the catalogue has them: coffee with theanine in the afternoon,
 *  coffee again, two drinks over dinner, melatonin before bed. */
function example(): NightPicture {
    const zh = currentLang() !== 'en';
    const at = (hour: number, minute: number) => new Date().setHours(hour, minute, 0, 0);
    // Minutes after a dose, and the amount a common one is.
    const course = (firstEffects: number, peakStart: number, peakEnd: number, over: number, peakLatest: number, latest: number) => ({ firstEffects, peakStart, peakEnd, over, peakLatest, latest, afterEnd: null, total: null, spans: {} });
    const caffeine = { id: 'caffeine', name: zh ? '咖啡因' : 'Caffeine', color: PALETTE[0], unit: 'mg', common: 100, course: course(7.5, 42.5, 132.5, 612.5, 132.5, 612.5), load: 'stimulant' as const };
    const theanine = { id: 'l-theanine', name: zh ? '茶氨酸' : 'L-Theanine', color: PALETTE[2], unit: 'mg', common: 237.5, course: course(30, 90, 210, 270, 270, 360), load: undefined };
    const alcohol = { id: 'alcohol', name: zh ? '酒精' : 'Alcohol', color: PALETTE[9], unit: 'g', common: 25, course: course(3.5, 33.5, 93.5, 176, 140, 300), load: 'depressant' as const };
    const melatonin = { id: 'melatonin', name: zh ? '褪黑素' : 'Melatonin', color: PALETTE[8], unit: 'mg', common: 2, course: course(12.5, 57.5, 147.5, 297.5, 210, 360), load: undefined };
    const things = [caffeine, theanine, alcohol, melatonin];
    const took: [(typeof things)[number], number, number, number][] = [
        [caffeine, 15, 10, 100],
        [theanine, 15, 10, 200],
        [caffeine, 17, 40, 50],
        [alcohol, 19, 30, 14],
        [alcohol, 20, 45, 14],
        [melatonin, 23, 20, 1],
    ];
    return {
        title: tr('Friends for dinner'),
        substances: things.map(s => ({
            id: s.id,
            name: s.name,
            color: s.color,
            total: doseText({ dose: took.reduce((sum, [of, , , dose]) => sum + (of === s ? dose : 0), 0), unit: s.unit }),
            route: roaName('Oral'),
        })),
        doses: took.map(([s, hour, minute, dose]) => ({ time: at(hour, minute), course: s.course, strength: dose / s.common, group: s.id, color: s.color, load: s.load, amount: doseText({ dose, unit: s.unit }) })),
        pairs: [
            { a: caffeine.name, b: alcohol.name, word: tr('Need care together'), status: 'warning' },
            { a: alcohol.name, b: melatonin.name, word: tr('Need care together'), status: 'warning' },
        ],
        rating: tr('{0}: {1}', { 0: tr('Shulgin rating'), 1: `++ ${tr('Clearly there, and its character is plain.')}` }),
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        words: { peak: tr('Peak'), over: tr('Mostly over by') },
        file: 'example',
    };
}

export function FeaturesPage() {
    const features = useFeatures();
    useEffect(() => {
        document.title = tr('Features');
    }, []);
    const change = (id: Feature, on: boolean) => {
        features.set(id, on);
        // A night being shared ends with the feature: nothing goes on being sent unseen.
        if (id === 'watch' && !on) void stopShare();
    };
    return (
        <div className="relative md:pb-32">
            <PageHeader backTo title={tr('Features')} />
            <div className={`${PAGE_COLUMN} mt-3 pb-10 space-y-8`}>
                <p className={`text-sm ${muted}`}>
                    {tr('Turning a feature off hides it, but anything it saved (limits, medicines, products) is kept and comes back when you turn it on again.')}
                </p>
                {FEATURES.map(g => (
                    <section key={g.group}>
                        <h2 className="group-heading mb-1">{tr(g.group)}</h2>
                        <div className={settingsSection}>
                            {g.items.map(f => (
                                <React.Fragment key={f.id}>
                                    <Row id={f.id} label={tr(f.label)} says={tr(f.says)} checked={features.on(f.id)} onChange={v => change(f.id, v)} />
                                    {f.id === 'picture' && features.on('picture') && <PictureLookRow />}
                                </React.Fragment>
                            ))}
                        </div>
                    </section>
                ))}
                <p className={`text-xs ${muted}`}>
                    {tr('The lock, the second code and the discreet name have their own switches under ')}
                    <Link to={{ page: 'settings', sub: 'privacy' }} className="underline underline-offset-[3px]">
                        {tr('Lock and privacy')}
                    </Link>
                    {tr('. Warnings about redosing too soon and risky combinations are always on.')}
                </p>
            </div>
        </div>
    );
}
