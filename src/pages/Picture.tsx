import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavHeldAway } from '../components/BottomNav';
import { loadStructure } from '../components/Molecule';
import PageHeader, { WIDE_COLUMN } from '../components/PageHeader';
import {
    PICTURE_PARTS,
    pictureFile,
    save,
    setPictureLook,
    sharePicture,
    sharesPictures,
    usePictureLook,
    usePictures,
    withLook,
    type PicturePart,
} from '../components/PictureExport';
import Segmented from '../components/Segmented';
import { settingsSection } from '../components/SettingsListItem';
import Switch from '../components/Switch';
import { WaitMark } from '../components/Waiting';
import { inkOf } from '../lib/curveColours';
import { doseText, fmtDose, loadCombos, nameOf, unitText, type ComboMatrix, type Detail, type IndexEntry } from '../lib/data';
import { useFeature } from '../lib/features';
import { dateLocale, roaName, tr } from '../lib/i18n';
import { colorOf, useJournal, type Session, type SessionMeta } from '../lib/journal';
import { RANK, VERDICT } from '../lib/mix';
import type { NightPicture, Status } from '../lib/picture';
import { PAPER } from '../lib/pictureLayout';
import { go } from '../lib/router';
import { useTheme } from '../lib/store';
import { wordingOf } from '../lib/wording';
import { SHULGIN, chartDoses, pairsOf, sessionOver, substancesOf, totalsOf, useNow, useSession, useTimes } from './Journal';

/* A session as a picture to save, on a page of its own under the session's:
   the picture itself, drawn as it will be saved (lib/picture.ts) and again as
   things are switched; what's on it, which of the substances are, and its
   colours; and at the foot the button that saves it, with another that opens
   the share sheet where the device can share a picture, which is how one gets
   into Photos on an iPhone.

   What's on it and its colours are kept with the other settings, so they hold
   the next time. A substance left out is left out this once: opened again, the
   page has them all.

   The picture stays in sight while the choices scroll, over them on a phone
   and beside them where there's room (.picture-page in app.css). It's drawn on
   this device, and leaves it only if it's shared. */

const TONE: Record<string, Status> = { danger: 'danger', warning: 'warning', info: 'info', positive: 'positive', neutral: 'muted' };

/** Timed only by its half-life: its times are the level's, estimated. */
const halfLifeOnly = (d?: Detail) => !!d?.durationRows.length && d.durationRows.every(r => r.halfLife);

/** Its own words for its times, where a peak and an end aren't what they are. */
function timeWords(d?: Detail) {
    const how = wordingOf(d);
    if (how === 'absorb') return { peak: tr('Most absorbed'), over: tr('Mostly passed by') };
    if (how === 'sugar') return { peak: tr('Blood sugar highest'), over: tr('Mostly back down by') };
    if (halfLifeOnly(d)) return { peak: tr('Highest level (from half-life)'), over: tr('Mostly cleared by (from half-life)') };
    return undefined;
}

/** A session as its picture (lib/picture.ts): each substance's name, structure,
 *  doses and times over its own curve; the date; what didn't mix, and the
 *  rating. Not the notes, which are written for oneself, nor what somebody else
 *  took. The picture names the site, but not the session's page: its address is
 *  of no use to anyone else. */
export function nightOf(
    s: Session,
    {
        meta,
        byId,
        details,
        matrix,
        color,
        now,
        dark,
    }: {
        meta: SessionMeta;
        byId: Map<string, IndexEntry>;
        details: Record<string, Detail>;
        matrix?: ComboMatrix;
        color: (id: string) => string;
        now: number;
        dark: boolean;
    },
): NightPicture {
    const totals = totalsOf(s.ingestions, byId);
    const routesOf = (id: string) => [...new Set(s.ingestions.filter(i => i.substance === id).map(i => i.route).filter(Boolean))];
    const bad = pairsOf(s, byId, details, matrix).filter(p => RANK[p.verdict] >= RANK.Caution);
    const day = new Date(s.start);
    const stamp = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return {
        title: meta.title || undefined,
        substances: [...totals].map(([id, t]) => {
            const routes = routesOf(id);
            return {
                id,
                name: t.name,
                color: color(id),
                total: t.sum && !t.mixed ? `${fmtDose(t.sum)} ${unitText(t.unit)}` : undefined,
                route: routes.length === 1 ? roaName(routes[0]) : undefined,
                words: timeWords(details[id]),
            };
        }),
        // Each says how it was taken where not all of that substance's were taken one way.
        doses: chartDoses(s, details, color).map((d, k) => {
            const i = s.ingestions[k];
            return { ...d, amount: routesOf(i.substance).length > 1 && i.route ? `${doseText(i)} ${roaName(i.route)}` : doseText(i) };
        }),
        now: sessionOver(s, details, now) ? undefined : { at: now, label: tr('now') },
        pairs: bad.length
            ? bad.map(p => ({ a: nameOf(p.a), b: nameOf(p.b), word: tr(VERDICT[p.verdict].together ?? VERDICT[p.verdict].label), status: TONE[VERDICT[p.verdict].tone] }))
            : undefined,
        rating: meta.rating ? tr('{0}: {1}', { 0: tr('Shulgin rating'), 1: `${meta.rating} ${tr(SHULGIN[meta.rating])}` }) : undefined,
        theme: dark ? 'dark' : 'light',
        words: { peak: tr('Peak'), over: tr('Mostly over by') },
        file: `night-${stamp}`,
    };
}

/** A session as if these substances had never been in it: their doses, their
 *  curves, and every pair they're in go with them. One left with nothing is
 *  left as it is. */
export function without(s: Session, out: ReadonlySet<string>): Session {
    const ingestions = s.ingestions.filter(i => !out.has(i.substance));
    if (!ingestions.length) return s;
    return { ...s, start: ingestions[0].time, end: ingestions[ingestions.length - 1].time, ingestions };
}

interface Drawn {
    /** What it was drawn from: where that's something else by now, it's an old one. */
    key: string;
    file: File;
    url: string;
    /** Its height, as so many times its width. */
    tall: number;
    theme: 'light' | 'dark';
}

/** The picture, drawn again whenever `key` says that what it's drawn from has
 *  changed; null while some of that is still missing. The one before is kept
 *  until the next can take its place. */
function useDrawing(picture: NightPicture, key: string | null) {
    const [drawn, setDrawn] = useState<Drawn | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const [tries, setTries] = useState(0);
    const latest = useRef(picture);
    latest.current = picture;
    useEffect(() => {
        if (key === null) return;
        let live = true;
        let url = '';
        const draw = async (p: NightPicture) => {
            try {
                const file = await pictureFile(p);
                if (!live) return;
                url = URL.createObjectURL(file);
                // Decoded before it's shown, so there's no moment with neither of them.
                const img = new Image();
                await new Promise((res, rej) => {
                    img.onload = res;
                    img.onerror = rej;
                    img.src = url;
                });
                await img.decode().catch(() => {});
                if (live) setDrawn({ key, file, url, tall: img.naturalHeight / img.naturalWidth, theme: p.theme ?? 'light' });
                else URL.revokeObjectURL(url);
            } catch {
                URL.revokeObjectURL(url);
                if (live) setFailed(key);
            }
        };
        void draw(latest.current);
        return () => {
            live = false;
        };
    }, [key, tries]);
    // Its address is let go when another is shown in its place, or the page is left.
    useEffect(
        () => () => {
            if (drawn) URL.revokeObjectURL(drawn.url);
        },
        [drawn],
    );
    const again = () => {
        setFailed(null);
        setTries(t => t + 1);
    };
    return { drawn, failed: key !== null && failed === key, again };
}

/** Whether a wait has gone on long enough to be said. The first says so from
 *  the start; a picture drawn again is there before the words could be read,
 *  and the buttons would only flicker. */
function useSaid(waiting: boolean) {
    const [said, setSaid] = useState(waiting);
    useEffect(() => {
        if (!waiting) return setSaid(false);
        const t = window.setTimeout(() => setSaid(true), 300);
        return () => window.clearTimeout(t);
    }, [waiting]);
    return waiting && said;
}

/** One thing on the picture, and its switch. `held`: it can't be turned off. */
function Row({ name, color, on, onChange, held }: { name: string; color?: string; on: boolean; onChange: (on: boolean) => void; held?: boolean }) {
    const id = useId();
    return (
        <div className="flex min-h-12 items-center justify-between gap-4">
            <label
                htmlFor={id}
                className={`min-w-0 flex-1 py-3 text-sm [overflow-wrap:anywhere] ${color ? 'font-medium' : ''} ${held ? '' : 'cursor-pointer'}`}
                style={color ? { color: inkOf(color) } : undefined}
            >
                {name}
            </label>
            <fieldset disabled={held} className="contents [&:disabled_.switch-track]:cursor-not-allowed [&:disabled_.switch-track]:opacity-45">
                <Switch id={id} checked={on} onChange={onChange} />
            </fieldset>
        </div>
    );
}

export function PicturePage({ id, index, byId }: { id: string; index: IndexEntry[] | null; byId: Map<string, IndexEntry> }) {
    const on = usePictures();
    const { s } = useSession(id, true);
    useEffect(() => {
        document.title = tr('Save as image');
    }, []);
    // Turned off (Settings, Features), there's no such page: the address is the session's.
    useLayoutEffect(() => {
        if (!on) go({ page: 'journal', session: id }, { replace: true });
    }, [on, id]);
    if (!on) return null;
    return (
        <div className="picture-page">
            <PageHeader backTo title={tr('Save as image')} columnClassName={WIDE_COLUMN} />
            {s ? (
                <PictureOf s={s} index={index} byId={byId} />
            ) : (
                <div className={`${WIDE_COLUMN} py-8 text-sm text-[var(--text-muted)]`}>{tr('This session no longer exists.')}</div>
            )}
        </div>
    );
}

function PictureOf({ s, index, byId }: { s: Session; index: IndexEntry[] | null; byId: Map<string, IndexEntry> }) {
    // Its buttons are where a phone's tabs would be.
    useNavHeldAway();
    const { data } = useJournal();
    const now = useNow();
    const { theme } = useTheme();
    const look = usePictureLook();
    const { details, waiting, again: askTimes } = useTimes(s.ingestions, byId, index);

    // What mixes with what: null when it wouldn't load.
    const [matrix, setMatrix] = useState<ComboMatrix | null>();
    const [tries, setTries] = useState(0);
    useEffect(() => {
        let live = true;
        loadCombos()
            .then(m => live && setMatrix(m))
            .catch(() => live && setMatrix(null));
        return () => {
            live = false;
        };
    }, [tries]);

    // Left out this once: it isn't kept anywhere.
    const [out, setOut] = useState<ReadonlySet<string>>(new Set());
    const left = without(s, out);
    const all = substancesOf(s);
    const shown = substancesOf(left);
    const off = all.filter(x => !shown.includes(x));
    const color = (x: string) => colorOf(data, x);
    const from = { meta: data.meta?.[s.id] ?? {}, byId, details, matrix: matrix ?? undefined, color, now, dark: theme === 'dark' };
    const picture = withLook(nightOf(left, from), look);

    /* Without the times of one of them its curve would be missing, and without
       the table a pair that mustn't be mixed: a picture like that would pass for
       a whole one, so none is drawn. */
    const known = shown.filter(x => byId.has(x));
    const loading = waiting || (known.length > 1 && matrix === undefined);
    const lacking = !loading && (known.some(x => !details[x]) || (known.length > 1 && matrix === null));
    const shade = useFeature('shade');
    const together = useFeature('together');
    // Now moves on: it's drawn again for that every five minutes.
    const key = loading || lacking ? null : JSON.stringify([{ ...picture, now: picture.now && Math.floor(now / 300_000) }, shade, together]);
    const { drawn, failed, again } = useDrawing(picture, key);
    const file = drawn && drawn.key === key ? drawn.file : null;
    const broken = lacking || failed;
    const busy = useSaid(!file && !broken);
    const [shares] = useState(sharesPictures);

    // It keeps its width while it gets shorter, so that only what's under a
    // thing moves when it's turned off; much shorter, it fills its room again.
    const most = useRef(0);
    if (drawn) most.current = Math.max(drawn.tall, Math.min(most.current, drawn.tall * 1.6));

    // What this session has for it: no switch for a rating it wasn't given.
    // Once there, the switches stay while something is asked for again.
    const settled = useRef(false);
    if (!loading) settled.current = true;
    const [structures, setStructures] = useState(true);
    useEffect(() => {
        let live = true;
        void Promise.all(substancesOf(s).map(loadStructure)).then(them => live && setStructures(them.some(Boolean)));
        return () => {
            live = false;
        };
    }, [s]);
    const whole = nightOf(s, from);
    const timed = whole.doses.some(d => d.course);
    const has: Record<PicturePart, boolean> = {
        title: !!whole.title,
        chart: timed,
        structures,
        doses: true,
        times: timed,
        mixes: !!whole.pairs,
        rating: !!whole.rating,
    };
    const partName: Record<PicturePart, string> = {
        title: tr('Title'),
        chart: tr('Chart', undefined, 'image'),
        structures: tr('Structures'),
        doses: tr('Each dose'),
        times: tr('Peak times'),
        mixes: tr('Mixing'),
        rating: tr('Rating'),
    };

    return (
        <div className={`picture-both ${WIDE_COLUMN}`}>
            <div className="picture-stage">
                {broken ? (
                    <div role="status" className="text-center text-sm">
                        <p>{tr('Couldn’t create the image.').replace(/[.。]$/, '')}</p>
                        <button
                            type="button"
                            className="btn-outline tap-target mt-4"
                            onClick={() => {
                                askTimes();
                                if (matrix === null) {
                                    setMatrix(undefined);
                                    setTries(t => t + 1);
                                }
                                again();
                            }}
                        >
                            {tr('Try again')}
                        </button>
                    </div>
                ) : drawn ? (
                    <div className="picture-sheet m-appear" style={{ '--tall': drawn.tall, '--most': most.current, background: PAPER[drawn.theme] } as CSSProperties}>
                        <img
                            src={drawn.url}
                            alt={tr('Image preview: {0}', { 0: picture.title || new Date(left.start).toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric' }) })}
                            decoding="sync"
                            className="block w-full"
                        />
                    </div>
                ) : (
                    <WaitMark size={28} className="text-[var(--text-muted)]" />
                )}
            </div>

            <div className="picture-choices">
                {settled.current && (
                    <div className="space-y-8 pt-5 pb-8">
                        <section>
                            <h2 className="group-heading mb-1">{tr('On the image')}</h2>
                            <div className={settingsSection}>
                                {PICTURE_PARTS.filter(k => has[k]).map(k => (
                                    <Row
                                        key={k}
                                        name={partName[k]}
                                        on={!look.off.includes(k)}
                                        onChange={on => setPictureLook({ off: on ? look.off.filter(x => x !== k) : [...look.off, k] })}
                                    />
                                ))}
                            </div>
                        </section>
                        {all.length > 1 && (
                            <section>
                                <h2 className="group-heading mb-1">{tr('Substances')}</h2>
                                <div className={settingsSection}>
                                    {whole.substances.map(x => (
                                        <Row
                                            key={x.id}
                                            name={x.name}
                                            color={x.color}
                                            on={shown.includes(x.id)}
                                            held={shown.length === 1 && shown[0] === x.id}
                                            onChange={on => setOut(new Set(on ? off.filter(y => y !== x.id) : [...off, x.id]))}
                                        />
                                    ))}
                                </div>
                            </section>
                        )}
                        <section>
                            <h2 className="group-heading mb-3">{tr('Image colours')}</h2>
                            <Segmented
                                aria-label={tr('Image colours')}
                                value={look.theme}
                                onChange={theme => setPictureLook({ theme })}
                                options={[
                                    { id: 'app', label: tr('As the app') },
                                    { id: 'light', label: tr('Light', undefined, 'theme') },
                                    { id: 'dark', label: tr('Dark') },
                                ]}
                            />
                        </section>
                    </div>
                )}
                <div className="picture-bar">
                    <button type="button" className="btn-primary tap-target flex-1" disabled={broken || busy} onClick={() => file && save(file)}>
                        {busy ? (
                            <span className="inline-flex items-center gap-2">
                                <WaitMark />
                                {tr('Creating the image…')}
                            </span>
                        ) : (
                            tr('Download image')
                        )}
                    </button>
                    {shares && (
                        <button type="button" className="btn-secondary tap-target" disabled={broken || busy} onClick={() => file && void sharePicture(file)}>
                            {tr('Share')}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
