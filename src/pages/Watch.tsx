import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DoseFace } from '../components/DoseFace';
import { ChevronRight } from '../components/icons';
import { Link } from '../components/Link';
import { SessionChartLarge, type ChartDose } from '../components/SessionChart';
import { rowBleed } from '../components/SettingsListItem';
import { WaitLine } from '../components/WaitLine';
import { useElementSize } from '../hooks/useElementSize';
import { SOMEONE_KG } from '../lib/advice';
import { alcoholGrams } from '../lib/alcohol';
import { doseText, loadCombos, nameOf, type ComboMatrix, type IndexEntry } from '../lib/data';
import { dateLocale, roaName, spaced, tight, tr } from '../lib/i18n';
import { onPage, PALETTE } from '../lib/curveColours';
import { type Ingestion, type Session } from '../lib/journal';
import { RANK } from '../lib/mix';
import { formatWeight, useWeight } from '../lib/store';
import { clockBy, formatMinutes } from '../lib/time';
import { WatchError, dueAt, fetchWatch, type Watched } from '../lib/watch';
import { Interactions, ago, chartDoses, clock, pairsOf, useTimes } from './Journal';

/* Someone else's night, shared with a link (lib/watch.ts), for whoever they
   asked to keep an eye on them: a friend on a phone, perhaps half asleep,
   who has never been here. So it opens on how things stand, in the middle of
   the page and in large words: whether they answered their check-in, with a
   line under it that burns down until the next is due (WaitLine). Then the
   night as its own page in the journal has it, the same chart and the same
   rows, what's risky together, and what they chose to say about themselves.
   The way to emergency help stays at the foot of the screen. It isn't the
   reader's journal, so the site's own bars aren't here (App.tsx).

   It looks like the rest of the site, in its light or its dark. A missed
   check-in is in red words, with the page's sound, and the red isn't used
   for anything less.

   The key that opens the night is in the address after the #, and is read
   here on the device. This page writes nothing and keeps nothing. */

const muted = 'text-[var(--text-muted)]';
/** How things stand, in a few large words. */
const headline = 'mt-5 font-display text-[clamp(1.75rem,8vw,2.375rem)] font-semibold leading-[1.2] tracking-[-0.02em] text-balance';
/** What's said under them, in the middle of the page as they are. */
const under = 'mx-auto mt-3 max-w-[27rem] text-[1.0625rem] leading-7';
const POLL = 30_000;
/** Their device sends every two minutes while its page is open. Past this,
 *  it has gone quiet. */
const QUIET = 6 * 60_000;

function when(t: number, now: number) {
    const d = new Date(t);
    const today = new Date(now);
    if (d.toDateString() === today.toDateString()) return clock(t);
    const y = new Date(today);
    y.setDate(today.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `${tr('Yesterday')} ${clock(t)}`;
    return `${d.toLocaleDateString(dateLocale(), { weekday: 'short' })} ${clock(t)}`;
}

/** A few sentences in the middle of the page: each starts a line of its own. */
const Sentences = ({ children }: { children: string }) => (
    <>
        {children
            .replace(/(。|\.(?= ))\s*/g, '$1\n')
            .split('\n')
            .filter(Boolean)
            .map(s => (
                <span key={s} className="phrases block">
                    {s}
                </span>
            ))}
    </>
);

/** Where a page's sound comes from. A browser keeps it silent until the page
 *  has been tapped, so one made in a tap is kept for later (`ear`). */
function openSound(): AudioContext | null {
    try {
        return new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    } catch {
        return null;
    }
}

/** A short tone, for a missed check-in. */
function beep(ear: AudioContext | null) {
    try {
        const ctx = ear ?? openSound();
        if (!ctx) return;
        // Refused until the page has been tapped: then there's no sound, and nothing to say about it.
        ctx.resume().catch(() => {});
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 660;
        gain.gain.setValueAtTime(0.4, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.85);
        if (!ear) window.setTimeout(() => void ctx.close(), 1200);
    } catch {
        /* no sound here */
    }
}

/** Being told when a check-in is missed: a sound, and a notification where the
 *  browser has them. Turned on with a tap, which also plays the sound once: so
 *  it's known what to listen for, and the browser lets the page play it later. */
function Alerts({ on, turnOn }: { on: boolean; turnOn: () => void }) {
    if (on) return <p className={`mx-auto mt-6 max-w-[27rem] text-sm ${muted}`}>{tr('This page rings when a check-in is missed. Keep it open, with the sound up.')}</p>;
    return (
        <button type="button" className="btn-outline btn-lg mt-6" onClick={turnOn}>
            {tr('Ring here if they miss one')}
        </button>
    );
}

/** The way to emergency help, at the foot of the screen wherever the page is
 *  scrolled: when to take it, and the button. */
function Help() {
    return (
        <div className="sticky bottom-0 z-30 border-t-(length:--hairline) border-[var(--border)] bg-[var(--bg)] pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3">
            <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-6 md:px-8">
                <p className="phrases min-w-0 text-[0.8125rem] leading-5">{tr('Not waking, not breathing well, a seizure')}</p>
                <Link to={{ page: 'emergency' }} aria-label={tr('Emergency: what to do now')} className="btn-danger btn-lg shrink-0 no-underline">
                    {tr('What to do now')}
                </Link>
            </div>
        </div>
    );
}

/** `failed`: the list of substances couldn't be loaded, so nothing is known of
 *  how long each lasts. `onAlarm` is told whether something may be wrong. */
export function Watch({ id, index, byId, failed = false, onAlarm }: { id: string; index: IndexEntry[] | null; byId: Map<string, IndexEntry>; failed?: boolean; onAlarm?: (on: boolean) => void }) {
    // Read once: the key never changes, and the address keeps it.
    const key = useMemo(() => window.location.hash.replace(/^#/, ''), []);
    const [night, setNight] = useState<Watched | null>(null);
    // The unit this reader has their own weight in.
    const { unit } = useWeight();
    const [state, setState] = useState<'loading' | 'ok' | 'gone' | 'key' | 'offline'>('loading');
    const [now, setNow] = useState(Date.now());
    // When the night was last read here, to say how old it is without a connection.
    const [read, setRead] = useState(0);
    const [alerts, setAlerts] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted');
    const [matrix, setMatrix] = useState<ComboMatrix>();
    // The sound has been heard here, so it can be played when it's needed.
    const [heard, setHeard] = useState(false);
    const told = useRef(0);
    const ear = useRef<AudioContext | null>(null);
    const again = useRef(() => {});
    // The part of the window that scrolls (App.tsx): the page is at least as tall as it.
    const [pane, setPane] = useState<HTMLElement | null>(null);
    const root = useCallback((el: HTMLDivElement | null) => setPane(el?.closest<HTMLElement>('.main-view') ?? null), []);
    const { height } = useElementSize(pane);

    useEffect(() => {
        document.title = tr('Keeping watch');
        loadCombos()
            .then(setMatrix)
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!key) {
            setState('key');
            return;
        }
        let live = true;
        const load = () =>
            fetchWatch(id, key)
                .then(got => {
                    if (!live) return;
                    setNight(got.night);
                    setNow(Date.now());
                    setRead(Date.now());
                    setState('ok');
                })
                .catch(e => {
                    if (!live) return;
                    const code = e instanceof WatchError ? e.code : 'OFFLINE';
                    // What was read stays on screen when the connection drops.
                    setState(code === 'GONE' ? 'gone' : code === 'KEY' ? 'key' : 'offline');
                });
        void load();
        again.current = () => void load();
        const poll = window.setInterval(load, POLL);
        const tick = window.setInterval(() => setNow(Date.now()), 15_000);
        // Looked at again, or connected again: as it is now, not as it was left.
        const back = () => {
            if (document.visibilityState !== 'visible') return;
            setNow(Date.now());
            void load();
        };
        document.addEventListener('visibilitychange', back);
        window.addEventListener('online', back);
        return () => {
            live = false;
            window.clearInterval(poll);
            window.clearInterval(tick);
            document.removeEventListener('visibilitychange', back);
            window.removeEventListener('online', back);
        };
    }, [id, key]);

    // Any tap lets the page be heard later, when it has something to say.
    useEffect(() => {
        const wake = () => {
            ear.current ??= openSound();
            ear.current?.resume().catch(() => {});
        };
        document.addEventListener('click', wake, { once: true });
        return () => {
            document.removeEventListener('click', wake);
            void ear.current?.close();
            ear.current = null;
        };
    }, []);

    const doses = useMemo(() => (night?.doses ?? []).map(d => ({ ...d }) as Ingestion), [night]);
    const { details, waiting } = useTimes(doses, byId, index);
    const session: Session | null = doses.length ? { id: doses[0].id, start: doses[0].time, end: doses[doses.length - 1].time, ingestions: doses } : null;
    const colors = useMemo(() => {
        const m = new Map<string, string>();
        for (const d of doses) if (!m.has(d.substance)) m.set(d.substance, onPage(PALETTE[m.size % PALETTE.length]));
        return m;
    }, [doses]);
    const chart: ChartDose[] = session ? chartDoses(session, details, s => colors.get(s) ?? onPage(PALETTE[0]), night?.weightKg ?? null) : [];
    const risky = session ? pairsOf(session, byId, details, matrix).filter(p => RANK[p.verdict] >= RANK.Caution) : [];

    const due = night ? dueAt(night) : null;
    const missed = due != null && now > due;
    const quiet = night ? now - night.sent > QUIET : false;
    /* A device that has gone quiet is most often a phone put down with its
       screen off: worth a call, and no more than that while a check-in is
       still to come. Where none is, it's all the warning there'll be. */
    const alarm = missed || (quiet && due == null);
    useEffect(() => {
        onAlarm?.(alarm);
        return () => onAlarm?.(false);
    }, [alarm, onAlarm]);
    // Once for each check-in that's missed, while this page is open.
    useEffect(() => {
        if (!missed || due == null || told.current === due) return;
        told.current = due;
        beep(ear.current);
        if (alerts)
            try {
                new Notification(tr('Missed check-in'), { body: tr('Last checked in at {0}.', { 0: clock(night!.checked) }), tag: 'watch-missed' });
            } catch {
                /* the page itself still says so */
            }
    }, [missed, due, alerts, night]);

    /** `whole`: these few words are all there is, so they stand in the middle of the screen. */
    const page = (children: ReactNode, whole = false) => (
        <div ref={root} style={{ '--pane': height ? `${height}px` : '100dvh' } as CSSProperties} className="flex min-h-[var(--pane)] flex-col bg-[var(--bg)]">
            <div className={`mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 md:px-8 ${whole ? 'justify-center py-10' : 'pb-14 pt-9 md:pt-14'}`}>{children}</div>
            <Help />
        </div>
    );

    /* Nothing to show of the night: what happened, and what to do about it. */
    if (state === 'gone' || state === 'key' || (state === 'offline' && !night)) {
        const [title, what] =
            state === 'gone'
                ? [tr('This link has ended.'), tr('They stopped sharing, or the 12 hours are up. A phone call is the way to reach them now.')]
                : state === 'key'
                  ? [tr('This link is incomplete.'), tr('The end of it, after the #, is the key, and it was cut off. Ask them to send the link again, and tap it instead of copying part of it.')]
                  : [tr('Can’t connect right now'), tr('No connection, or the server didn’t respond. This page retries every 30 seconds. If you’re worried, call them now.')];
        return page(
            <div className="text-center" role="status">
                <h1 className={headline}>{title.replace(/[.。]$/, '')}</h1>
                <p className={under}>
                    <Sentences>{what}</Sentences>
                </p>
                {state === 'offline' && (
                    <button type="button" className="btn-outline btn-lg mt-6" onClick={() => again.current()}>
                        {tr('Try again')}
                    </button>
                )}
            </div>,
            true,
        );
    }

    const who = night?.name;
    const local = (substance: string, name: string) => (byId.get(substance) ? nameOf(byId.get(substance)!) : name);
    const cut = state === 'offline';
    const late = due == null ? 0 : Math.max(1, Math.floor((now - due) / 60000));
    const title = !night
        ? tr('Opening…')
        : missed
          ? cut
              ? tr('No check-in has reached you')
              : who
                ? tr('{0} missed a check-in', { 0: who })
                : tr('They missed a check-in')
          : quiet
            ? who
                ? tr('Nothing from {0} for a while', { 0: who })
                : tr('Nothing from them for a while')
            : due == null
              ? tr('No check-ins were set up')
              : who
                ? tr('{0} has checked in', { 0: who })
                : tr('They’ve checked in');

    return page(
        <>
            <header className="text-center">
                <p className={`min-h-5 text-sm ${muted}`}>
                    {night && (who ? spaced(tight(tr('You’re watching over {0} until {1}', { 0: who, 1: clockBy(night.expires, now) }))) : tight(tr('You’re keeping watch until {0}', { 0: clockBy(night.expires, now) })))}
                </p>
                <div aria-live="polite">
                    <h1 className={`${headline} ${missed ? 'text-[var(--danger)]' : ''} ${night ? '' : `wait-quiet ${muted}`}`}>{spaced(title)}</h1>
                    {cut && (
                        <p className={`${under} font-semibold`}>
                            <Sentences>{tr('This device has no connection now, so it may only be you who can’t hear. This is how it was at {0}.', { 0: clock(read) })}</Sentences>
                        </p>
                    )}
                    {((quiet && !cut) || alarm) && (
                        <p className={under}>
                            {quiet && !cut && <Sentences>{tr('The page on their device may be closed, the screen off, or the signal lost.')}</Sentences>}
                            <Sentences>{alarm ? tr('Call them, or go to them. If they can’t be woken or aren’t breathing normally, call an ambulance.') : tr('Call them to make sure they’re all right.')}</Sentences>
                        </p>
                    )}
                    {quiet && cut && !alarm && (
                        <p className={under}>
                            <Sentences>{tr('Call them to make sure they’re all right.')}</Sentences>
                        </p>
                    )}
                    {night && due == null && !quiet && (
                        <p className={under}>
                            <Sentences>{tr('This page can’t tell when something goes wrong. Ask them how they are now and then.')}</Sentences>
                        </p>
                    )}
                </div>
                {night && due != null && (
                    <div className="mt-9">
                        <WaitLine
                            state={missed ? 'missed' : quiet ? 'quiet' : 'on'}
                            left={(due - now) / (night.every * 60000)}
                            from={{ time: clock(night.checked), label: tr('Last check-in'), span: ago(night.checked, now) }}
                            to={
                                missed
                                    ? { time: clock(due), label: tr('The next was due by'), span: tr('{0} late', { 0: formatMinutes(late) }) }
                                    : { time: clock(due), label: tr('Next one due by'), span: tr('in {0}', { 0: formatMinutes(Math.max(1, Math.ceil((due - now) / 60000))) }) }
                            }
                        />
                    </div>
                )}
                {night && (
                    <p className={`mt-7 text-sm ${quiet ? 'font-semibold' : muted}`}>{tr('Last heard from their device at {0}, {1}', { 0: clock(night.sent), 1: ago(night.sent, now) })}</p>
                )}
                {due != null && !missed && !quiet && <p className={`mt-1 text-sm ${muted}`}>{tr('If the time passes and they haven’t checked in, call them.')}</p>}
                {due != null && !missed && (
                    <Alerts
                        on={alerts || heard}
                        turnOn={() => {
                            beep((ear.current ??= openSound()));
                            setHeard(true);
                            if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission().then(p => setAlerts(p === 'granted'));
                        }}
                    />
                )}
            </header>

            {night && !session && <p className={`mt-14 text-center text-sm ${muted}`}>{tr('Nothing written down yet. What they log shows up here by itself.')}</p>}
            {night && session && (
                <>
                    <section className="mt-12">
                        {failed ? (
                            <p className="leading-7">{tr('The substance list couldn’t be loaded, so this can’t show how long each lasts or which are risky together. Reload the page to try again.')}</p>
                        ) : (
                            <SessionChartLarge doses={chart} now={now} title={who || tr('What they took')} waiting={waiting}>
                                <div className={`mt-3 space-y-1 text-xs ${muted}`}>
                                    <p>{tr('The higher a curve, the stronger. Times are estimates from how long each usually lasts, and may differ for them.')}</p>
                                    {night.weightKg == null && doses.some(d => alcoholGrams(d) != null) && (
                                        <p>{tr('Alcohol is worked out for {0}, as their body weight isn’t shared. For someone lighter it can last longer.', { 0: formatWeight(SOMEONE_KG, unit) })}</p>
                                    )}
                                </div>
                            </SessionChartLarge>
                        )}
                    </section>

                    <section className="mt-9">
                        <h2 className="group-heading mb-1">{tr('What they took')}</h2>
                        <div className="settings-section">
                            {[...doses]
                                .sort((a, b) => b.time - a.time)
                                .map(i => {
                                    const face = (
                                        <DoseFace
                                            name={local(i.substance, i.name)}
                                            when={i.end ? `${when(i.time, now)}–${clock(i.end)}` : when(i.time, now)}
                                            route={roaName(i.route)}
                                            amount={doseText(i)}
                                            known={i.dose != null}
                                            dose={chart.find(d => d.id === i.id)}
                                            color={colors.get(i.substance) ?? onPage(PALETTE[0])}
                                            now={now}
                                        />
                                    );
                                    const row = `${rowBleed} min-h-14 flex items-start gap-3 py-3 text-start`;
                                    return byId.has(i.substance) ? (
                                        <Link key={i.id} to={{ page: 'substance', id: i.substance }} className={`${row} no-underline`}>
                                            {face}
                                            <ChevronRight size={16} className={`mt-0.5 shrink-0 opacity-70 ${muted}`} />
                                        </Link>
                                    ) : (
                                        <div key={i.id} className={row}>
                                            {face}
                                        </div>
                                    );
                                })}
                        </div>
                    </section>
                </>
            )}

            {risky.length > 0 && (
                <section className="mt-9">
                    <h2 className="group-heading mb-1">{tr('Risky together')}</h2>
                    <Interactions pairs={risky} />
                </section>
            )}

            {/* What they chose to send about themselves, for paramedics. */}
            {night && (night.medicines.length > 0 || night.weightKg) && (
                <section className="mt-9">
                    <h2 className="group-heading mb-1">{tr('About them')}</h2>
                    <div className="settings-section text-sm">
                        {night.weightKg && (
                            <div className="fact-row">
                                <span>{tr('Body weight')}</span>
                                <span className="tabular-nums">{Number(night.weightKg.toFixed(1))} kg</span>
                            </div>
                        )}
                        {night.medicines.length > 0 && (
                            <div className="fact-row">
                                <span>{tr('Takes every day')}</span>
                                <span>{night.medicines.map(m => local(m.id, m.name)).join(tr(', '))}</span>
                            </div>
                        )}
                    </div>
                </section>
            )}

            {night && (
                <p className={`mt-12 text-xs ${muted}`}>
                    {tr('End-to-end encrypted: opened on this device, with the key in the link. The server that passes it on can’t read it, and this page keeps none of it.')}
                </p>
            )}
        </>,
    );
}
