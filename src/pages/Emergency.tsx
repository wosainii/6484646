import { useEffect, useMemo, useState, type ReactNode } from 'react';
import PageHeader, { PAGE_COLUMN } from '../components/PageHeader';
import { rowBleed, settingsSection } from '../components/SettingsListItem';
import { Call, ChevronRight, External } from '../components/icons';
import { Link } from '../components/Link';
import { CareLines } from '../components/CareNote';
import { CrewCard, Metronome, Position, ReadAloud, useReader, type Reader } from '../components/EmergencyTools';
import { RollFigure } from '../components/FirstAidFigures';
import { ShowMore } from '../components/ShowMore';
import { loadKindOf } from '../lib/curve';
import { nameOf, type IndexEntry } from '../lib/data';
import { currentLang, isZh, phraseList, tr, type Lang } from '../lib/i18n';
import { useJournal } from '../lib/journal';

/* What to do when it goes wrong, until help comes. The number to call is the
   largest thing on it, for where the device's clock says it is, and goes
   along in the page's bar once it's out of sight. Under it are the signs to
   call for, and a tap on one goes to what to do about it: this is read by
   someone frightened, who has one question and no time to look for it. Then
   what they'll ask on the call, first aid, the recovery position with each
   step drawn (components/FirstAidFigures.tsx), what to do by kind of drug,
   and when someone may harm themselves. Reached from a session that's
   running, a mix's answer, Search and Settings, and it opens without a
   connection like the rest of the page (public/sw.js).

   Nothing here is the site's own advice. Each line puts into plain words
   what one of the sources at the foot of the page says, and a line no
   source there carries doesn't belong: check it against them before
   adding or changing one. They were last read on 2026-11-27.

   Its tools (components/EmergencyTools.tsx) are not advice and say none:
   what the journal holds of the last day, set out for the crew; a beat at
   the pace St John Ambulance gives for chest compressions; the steps read
   aloud; and the device's position, to say on the call. */

/* The number that reaches an ambulance, by place (Wikipedia's list of
   emergency telephone numbers). */
type Place = 'cn' | 'hk' | 'tw' | 'jp' | 'sg' | 'my' | 'eu' | 'uk' | 'us' | 'au' | 'nz';

/** The order they're listed in: the reader's language says which they're
 *  likeliest to need. */
const ORDER: Record<Lang, Place[]> = {
    en: ['eu', 'uk', 'us', 'au', 'nz', 'cn', 'hk', 'tw', 'jp', 'sg', 'my'],
    'zh-Hans': ['cn', 'hk', 'tw', 'sg', 'my', 'jp', 'eu', 'uk', 'us', 'au', 'nz'],
    'zh-Hant': ['tw', 'hk', 'cn', 'sg', 'my', 'jp', 'eu', 'uk', 'us', 'au', 'nz'],
};

/* And the device's clock says where it is, more surely than the language
   does: that place's number goes first. Read on the device and sent
   nowhere. Only zones that are one of the places listed, whole. */
const ZONE: Record<string, Place> = {
    'Asia/Shanghai': 'cn',
    'Asia/Chongqing': 'cn',
    'Asia/Harbin': 'cn',
    'Asia/Urumqi': 'cn',
    'Asia/Hong_Kong': 'hk',
    'Asia/Macau': 'hk',
    'Asia/Taipei': 'tw',
    'Asia/Tokyo': 'jp',
    'Asia/Seoul': 'jp',
    'Asia/Singapore': 'sg',
    'Asia/Kuala_Lumpur': 'my',
    'Asia/Kuching': 'my',
    'Europe/London': 'uk',
    'Pacific/Auckland': 'nz',
    'Pacific/Honolulu': 'us',
    'Asia/Nicosia': 'eu',
};
const EU_CITIES = new Set(
    'Amsterdam Athens Berlin Bratislava Brussels Bucharest Budapest Copenhagen Dublin Helsinki Lisbon Ljubljana Luxembourg Madrid Malta Paris Prague Riga Rome Sofia Stockholm Tallinn Vienna Vilnius Warsaw Zagreb'.split(
        ' ',
    ),
);
const US_CA_CITIES = new Set(
    'New_York Chicago Denver Los_Angeles Phoenix Anchorage Detroit Boise Juneau Toronto Vancouver Edmonton Winnipeg Halifax St_Johns Regina Moncton'.split(' '),
);

function placeHere(): Place | undefined {
    let zone = '';
    try {
        zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    } catch {
        return undefined;
    }
    if (ZONE[zone]) return ZONE[zone];
    const [area, city] = zone.split('/');
    if (area === 'Australia') return 'au';
    if (area === 'Europe' && EU_CITIES.has(city)) return 'eu';
    if (area === 'America' && US_CA_CITIES.has(city)) return 'us';
    return undefined;
}

const SOURCES: { name: string; title: string; href: string }[] = [
    { name: 'FRANK', title: 'What to do in an emergency', href: 'https://www.talktofrank.com/get-help/what-to-do-in-an-emergency' },
    { name: 'World Health Organization', title: 'Opioid overdose', href: 'https://www.who.int/news-room/fact-sheets/detail/opioid-overdose' },
    { name: 'St John Ambulance', title: 'The recovery position', href: 'https://www.sja.org.uk/first-aid-advice/recovery-position/' },
    { name: 'St John Ambulance', title: 'CPR', href: 'https://www.sja.org.uk/first-aid-advice/cpr/' },
    { name: 'NHS', title: 'What to do if someone has a seizure (fit)', href: 'https://www.nhs.uk/conditions/what-to-do-if-someone-has-a-seizure-fit/' },
    { name: 'NHS', title: 'Heat exhaustion and heatstroke', href: 'https://www.nhs.uk/conditions/heat-exhaustion-heatstroke/' },
    { name: 'PsychonautWiki', title: 'Serotonin syndrome', href: 'https://psychonautwiki.org/wiki/Serotonin_syndrome' },
    { name: '988 Lifeline', title: 'Help someone else', href: 'https://988lifeline.org/help-someone-else/' },
    {
        name: 'Samaritans',
        title: 'Supporting someone with suicidal thoughts',
        href: 'https://www.samaritans.org/how-we-can-help/if-youre-worried-about-someone-else/supporting-someone-suicidal-thoughts/',
    },
    { name: 'NHS', title: 'Help for suicidal thoughts', href: 'https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/behaviours/help-for-suicidal-thoughts/' },
    {
        name: 'NHS',
        title: 'Self-harm: how to help someone else',
        href: 'https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/behaviours/self-harm/how-to-help-someone-else/',
    },
    { name: 'World Health Organization', title: 'Suicide', href: 'https://www.who.int/news-room/fact-sheets/detail/suicide' },
    { name: 'Wikipedia', title: 'List of emergency telephone numbers', href: 'https://en.wikipedia.org/wiki/List_of_emergency_telephone_numbers' },
];

const muted = 'text-[var(--text-muted)]';
const h2 = 'text-xl font-semibold tracking-[-0.01em] text-[var(--text)]';
/** What a sign leads to: it lands clear of the page's bar, and shows for a moment that it's the one. */
const landing = 'emergency-landing outline-none';

type KindId = 'depressants' | 'stimulants' | 'serotonin' | 'seizure' | 'trip';

/** A section's title, with the voice that reads it at the end of its line. */
function Title({ id, children, reader, under }: { id?: string; children: ReactNode; reader?: Reader | null; under?: string }) {
    return (
        <>
            <div className="flex min-h-8 items-center justify-between gap-3">
                <h2 id={id} className={h2}>
                    {children}
                </h2>
                {reader !== undefined && <ReadAloud reader={reader} />}
            </div>
            {under && <p className={`phrases mt-0.5 text-sm leading-6 ${muted}`}>{under}</p>}
        </>
    );
}

/** Lines one under another. While they're read aloud, the one being read
 *  stands out. `land`: the one a sign leads to, and by what name. */
function Lines({ lines, reader, land, children }: { lines: string[]; reader?: Reader | null; land?: { line: string; id: string }; children?: (line: string, k: number) => ReactNode }) {
    return (
        <ul className="points mt-1.5">
            {lines.map((line, k) => (
                <li
                    key={line}
                    data-waits={(reader?.at != null && reader.at !== k) || undefined}
                    {...(land?.line === line ? { id: land.id, tabIndex: -1, className: landing } : {})}
                >
                    {line}
                    {children?.(line, k)}
                </li>
            ))}
        </ul>
    );
}

export function Emergency({ byId }: { byId?: Map<string, IndexEntry> }) {
    useEffect(() => {
        document.title = tr('In an emergency');
    }, []);

    // The number goes along in the bar once the button is out of sight.
    const [button, setButton] = useState<HTMLAnchorElement | null>(null);
    const [gone, setGone] = useState(false);
    useEffect(() => {
        if (!button || typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver(([e]) => setGone(!e.isIntersecting && e.boundingClientRect.top < 200), { rootMargin: '-64px 0px 0px 0px' });
        io.observe(button);
        return () => io.disconnect();
    }, [button]);

    // What to do by kind of drug, folded: a sign opens the one it's about, and
    // the last day's doses in the journal open theirs.
    const { data } = useJournal();
    const taken = useMemo(() => {
        const now = Date.now();
        const names = new Map<KindId, string[]>();
        for (const i of data.ingestions) {
            if (now - i.time > 24 * 3600_000 || i.time > now) continue;
            const e = byId?.get(i.substance);
            const load = loadKindOf(e?.category);
            if (!e || !load) continue;
            const kind: KindId = load === 'depressant' ? 'depressants' : 'stimulants';
            const said = names.get(kind) ?? [];
            if (!said.includes(nameOf(e))) names.set(kind, [...said, nameOf(e)]);
        }
        return names;
    }, [data.ingestions, byId]);
    const [opened, setOpened] = useState<Partial<Record<KindId, boolean>>>({});

    /** Down to what a sign is about. */
    const [landed, setLanded] = useState<{ id: string; n: number } | null>(null);
    const go = (id: string) => {
        if (id in KIND) setOpened(o => ({ ...o, [id]: true }));
        setLanded(l => ({ id: `emergency-${id}`, n: (l?.n ?? 0) + 1 }));
    };
    useEffect(() => {
        const el = landed && document.getElementById(landed.id);
        if (!el) return;
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
        el.focus({ preventScroll: true });
        el.dataset.here = '';
        const t = window.setTimeout(() => delete el.dataset.here, 2200);
        return () => {
            window.clearTimeout(t);
            delete el.dataset.here;
        };
    }, [landed]);

    const places: Record<Place, { place: string; number: string }> = {
        cn: { place: tr('Mainland China'), number: '120' },
        hk: { place: tr('Hong Kong and Macau'), number: '999' },
        tw: { place: tr('Taiwan'), number: '119' },
        jp: { place: tr('Japan and South Korea'), number: '119' },
        sg: { place: tr('Singapore'), number: '995' },
        my: { place: tr('Malaysia'), number: '999' },
        eu: { place: tr('European Union'), number: '112' },
        uk: { place: tr('United Kingdom'), number: '999' },
        us: { place: tr('United States and Canada'), number: '911' },
        au: { place: tr('Australia'), number: '000' },
        nz: { place: tr('New Zealand'), number: '111' },
    };
    const here = placeHere();
    // Where it isn't known, the number that reaches help in most places.
    const first = here ? places[here].number : '112';
    const others = ORDER[currentLang()].filter(p => p !== here);
    const numbers = (
        <div className={settingsSection}>
            {others.map(p => (
                <a key={p} href={`tel:${places[p].number}`} className={`w-full min-h-12 flex items-center justify-between gap-4 py-2.5 no-underline ${rowBleed}`}>
                    <span className="min-w-0 text-[var(--text)]">{places[p].place}</span>
                    <span className="shrink-0 text-lg font-semibold tabular-nums text-[var(--text)]">{places[p].number}</span>
                </a>
            ))}
        </div>
    );
    const pressing = tr('If they aren’t breathing, say so on the call and start pressing on their chest: the heel of one hand on the middle of the chest, the other hand on top, arms straight, 5 to 6 cm down, about twice a second. Keep going until help takes over. The person on the line will talk you through it.');
    const untilHelp = [
        tr('Stay with them. Don’t leave them alone, even for a moment.'),
        tr('If they’re awake, keep them calm and sitting up, and keep talking to them. Don’t shout at them or shake them.'),
        tr('If they can’t be woken but are breathing, lay them on their side, as below.'),
        pressing,
        tr('Tell paramedics what was taken, how much and when, and give them whatever is left. If it’s in your journal, show them the session.'),
    ];
    const onSide = [
        tr('Kneel beside them and straighten their legs. Take off their glasses.'),
        tr('Lay the arm nearest you out at a right angle to their body, elbow bent, palm up.'),
        tr('Bring their other arm across the chest and hold the back of that hand against the cheek nearest you.'),
        tr('With your other hand, pull the far knee up until the foot is flat on the floor.'),
        tr('Keeping their hand against the cheek, pull on the knee to roll them towards you, onto their side. Leave the top leg bent at a right angle.'),
        tr('Tilt the head back gently and lift the chin, so the airway stays open.'),
        tr('Keep watching their breathing. After 30 minutes, roll them onto their other side.'),
    ];

    const byRule = useReader(untilHelp);
    const byStep = useReader(onSide);

    const signs: [string, string][] = [
        [tr('can’t be woken'), 'side'],
        [tr('is struggling to breathe, breathing very slowly, or not breathing'), 'press'],
        [tr('has blue or grey lips or fingertips'), 'depressants'],
        [tr('is having a seizure'), 'seizure'],
        [tr('is very hot and confused, or hot with dry skin'), 'stimulants'],
        [tr('has hurt themselves badly or taken an overdose on purpose, or is about to'), 'harm'],
    ];
    const KIND: Record<KindId, { title: string; who?: string; lines: string[] }> = {
        depressants: {
            title: tr('Opioids and other depressants'),
            who: tr('Heroin, fentanyl, oxycodone, tramadol, and with them benzodiazepines, GHB, alcohol and pregabalin.'),
            lines: [
                tr('Signs: breathing very slow or stopped, blue or grey lips or fingertips, pinpoint pupils, can’t be woken.'),
                tr('Call, and start pressing on the chest if they aren’t breathing.'),
                tr('If you have naloxone, use it now and tell paramedics. It reverses opioids and does almost nothing to someone who hasn’t taken any.'),
                tr('Naloxone works only for a short time. Stay with them: they may need it again.'),
            ],
        },
        stimulants: {
            title: tr('Stimulants'),
            who: tr('MDMA, amphetamine, methamphetamine, cocaine, cathinones.'),
            lines: [
                tr('Signs: very hot, a fast heartbeat and fast breathing, confused or restless.'),
                tr('Move them somewhere cool, take off extra clothing, fan them, and sponge them with cool water or lay a cool cloth on them.'),
                tr('Small sips of water, slowly.'),
                tr('Call if they don’t cool down, and at once if their skin is hot and dry, they are confused, they have a seizure or they pass out.'),
            ],
        },
        serotonin: {
            title: tr('Serotonin syndrome'),
            who: tr('From drugs that raise serotonin, taken together: MDMA and other stimulants, antidepressants (MAOIs and SSRIs among them), tramadol, DXM.'),
            lines: [
                tr('Signs: agitation, confusion, shivering, twitching or tremors, heavy sweating, a high temperature, a fast heartbeat, diarrhoea. It usually comes on fast, often within minutes.'),
                tr('This is a medical emergency: call for help. If they’re very hot, cool them down as described for stimulants while you wait.'),
            ],
        },
        seizure: {
            title: tr('A seizure'),
            lines: [
                tr('Move things away from them. Move them only if they are in danger where they are.'),
                tr('Cushion their head, and loosen anything tight around the neck.'),
                tr('Put nothing in their mouth, not even your fingers.'),
                tr('Note the time it starts and the time it stops.'),
                tr('When the jerking stops, turn them onto their side, stay, and talk to them calmly.'),
                tr('Call for any seizure after taking a drug. Always call if it lasts more than 5 minutes, another one follows, or they don’t come round.'),
            ],
        },
        trip: {
            title: tr('Bad trip'),
            who: tr('Psychedelics, cannabis, dissociatives: panic or hallucinations, with none of the signs at the top of this page.'),
            lines: [
                tr('Take them somewhere quiet and calm, away from bright lights and loud noise.'),
                tr('Speak softly, breathe slowly and deeply with them, and stay.'),
                tr('If any of the signs at the top of this page appear, call.'),
            ],
        },
    };

    return (
        <div className="relative md:pb-32">
            <PageHeader
                backTo
                plain
                title={tr('In an emergency')}
                actions={
                    gone && (
                        <a href={`tel:${first}`} className="emergency-call-bar btn-danger btn-sm tap-target !px-3.5 !font-semibold tabular-nums no-underline" aria-label={tr('Call {0}', { 0: first })}>
                            <Call size={17} />
                            {first}
                        </a>
                    )
                }
            />
            <article className={`${PAGE_COLUMN} mt-3 pb-12 space-y-12 text-base leading-7 text-[var(--text)]`}>
                <section>
                    <a ref={setButton} href={`tel:${first}`} className="emergency-call btn-danger w-full max-w-md tabular-nums no-underline">
                        <Call size={30} />
                        {tr('Call {0}', { 0: first })}
                    </a>
                    {here ? (
                        <>
                            <p className={`mt-3 text-sm leading-6 ${muted}`}>{tr('Going by this device’s time zone: {0}.', { 0: places[here].place })}</p>
                            <ShowMore summary={<span className="text-sm text-[var(--text)]">{tr('Somewhere else')}</span>}>
                                {numbers}
                                <p className="footnote">{tr('Elsewhere, try 112: many mobile networks connect it to the local emergency number.')}</p>
                            </ShowMore>
                        </>
                    ) : (
                        <>
                            <p className={`mt-3 mb-2 text-sm leading-6 ${muted}`}>{tr('Many mobile networks connect 112 to the local emergency number. If the one where you are is below, call that.')}</p>
                            {numbers}
                        </>
                    )}
                </section>

                <section>
                    <Title under={tr('Don’t wait to see if it passes. Once you’ve called, tap one for what to do.')}>{tr('Call now if someone')}</Title>
                    <div className={`${settingsSection} mt-1.5`}>
                        {signs.map(([says, to]) => (
                            <button key={to} type="button" className={`w-full min-h-13 flex items-center gap-3 py-3 text-start ${rowBleed}`} onClick={() => go(to)}>
                                <span className="min-w-0 flex-1 font-medium">{says}</span>
                                <ChevronRight size={16} className={`shrink-0 opacity-70 ${muted}`} />
                            </button>
                        ))}
                    </div>
                </section>

                <section>
                    <Title under={tr('Tell them what was taken: paramedics are there to help, and what you tell them shapes the treatment.')}>{tr('To say on the call')}</Title>
                    <div className="mt-5 space-y-7">
                        <Position />
                        <CrewCard byId={byId} />
                    </div>
                </section>

                <section>
                    <Title reader={byRule}>{tr('Until help arrives')}</Title>
                    <Lines lines={untilHelp} reader={byRule} land={{ line: pressing, id: 'emergency-press' }}>
                        {(line, k) =>
                            line === pressing ? (
                                <Metronome />
                            ) : (
                                k === untilHelp.length - 1 && (
                                    <>
                                        {' '}
                                        <Link to={{ page: 'journal' }} className="underline underline-offset-[3px]">
                                            {tr('Open the journal')}
                                        </Link>
                                    </>
                                )
                            )
                        }
                    </Lines>
                </section>

                <section id="emergency-side" tabIndex={-1} className={landing}>
                    <Title reader={byStep} under={tr('The recovery position, for someone who can’t be woken but is breathing normally.')}>
                        {tr('On their side')}
                    </Title>
                    <ol className="points mt-1.5">
                        {onSide.map((line, k) => (
                            <li key={line} className="flex items-center gap-4 sm:gap-8" data-waits={(byStep?.at != null && byStep.at !== k) || undefined}>
                                <RollFigure step={k} className="w-[8.25rem] shrink-0 sm:w-44" />
                                <span className="min-w-0 flex-1 text-[0.9375rem] leading-6">
                                    <span className={`block text-sm tabular-nums ${muted}`}>{k + 1}</span>
                                    {line}
                                </span>
                            </li>
                        ))}
                    </ol>
                </section>

                <section>
                    <Title>{tr('Don’ts')}</Title>
                    <Lines
                        lines={[
                            tr('Don’t make them vomit.'),
                            tr('Don’t give them coffee, or more alcohol.'),
                            tr('Don’t put them in a cold bath: it wastes time, and they could drown.'),
                            tr('Don’t give food or drink to someone who has had a seizure until they have fully come round.'),
                            tr('Don’t leave them to sleep it off alone.'),
                        ]}
                    />
                </section>

                <section>
                    <Title>{tr('By substance')}</Title>
                    <div className={`${settingsSection} mt-1.5`}>
                        {(Object.keys(KIND) as KindId[]).map(id => {
                            const kind = KIND[id];
                            const mine = taken.get(id);
                            const open = opened[id] ?? !!mine;
                            return (
                                <div key={id} id={`emergency-${id}`} tabIndex={-1} className={landing}>
                                    <ShowMore
                                        open={open}
                                        onToggle={o => setOpened(all => ({ ...all, [id]: o }))}
                                        summary={
                                            <span className="min-w-0 flex-1 py-1">
                                                <span className="block font-medium">{kind.title}</span>
                                                {(mine || kind.who) && (
                                                    <span className={`mt-0.5 block text-sm leading-5 ${mine ? 'phrases' : ''} ${muted}`}>{mine ? tr('In your journal today: {0}', { 0: phraseList(mine) }) : kind.who}</span>
                                                )}
                                            </span>
                                        }
                                    >
                                        <div className="pb-5">
                                            {mine && kind.who && <p className={`mt-2 text-sm leading-6 ${muted}`}>{kind.who}</p>}
                                            <Lines lines={kind.lines} />
                                        </div>
                                    </ShowMore>
                                </div>
                            );
                        })}
                    </div>
                </section>

                <section id="emergency-harm" tabIndex={-1} className={landing}>
                    <Title>{tr('Self-harm risk')}</Title>
                    <Lines
                        lines={[
                            tr('If they have hurt themselves badly or taken an overdose, or are about to, call an ambulance now.'),
                            tr('Ask them plainly whether they are thinking of suicide. Asking can protect them: it lets them say how they feel.'),
                            tr('Listen more than you speak. Don’t judge, don’t argue, and don’t call it attention-seeking.'),
                            tr('Stay with them.'),
                            tr('Move what they could use out of reach, pills first. Many attempts are made on impulse, in a moment of crisis.'),
                            tr('Keep alcohol and other drugs away from them.'),
                            tr('Don’t promise to keep it secret. Bring in someone they trust, or one of the lines below.'),
                        ]}
                    />
                    <h3 className="group-heading mt-7 mb-1">{tr('Support')}</h3>
                    <CareLines zh={isZh()} hant={currentLang() === 'zh-Hant'} />
                    <p className="mt-3">{tr('If the one in danger is you, these lines are for you too. You don’t need the right words to call.')}</p>
                </section>

                <section aria-labelledby="emergency-sources">
                    <h2 id="emergency-sources" className="group-heading">
                        {tr('Sources')}
                    </h2>
                    <p className={`mt-1 text-sm leading-6 ${muted}`}>
                        {tr('This page summarises the sources below in plain language. It isn’t medical advice: always follow what the emergency operator tells you.')}
                    </p>
                    <ShowMore
                        summary={
                            <span className="min-w-0 truncate text-sm" lang="en">
                                {[...new Set(SOURCES.map(s => s.name))].join(', ')}
                            </span>
                        }
                    >
                        <div className={settingsSection}>
                            {SOURCES.map(s => (
                                <a key={s.href} href={s.href} target="_blank" rel="noopener noreferrer" className={`w-full min-h-14 flex items-center justify-between gap-4 py-3 text-start no-underline ${rowBleed}`}>
                                    <span className="min-w-0" lang="en">
                                        <span className="block text-sm text-[var(--text)]">{s.title}</span>
                                        <span className={`mt-0.5 block text-xs ${muted}`}>{s.name}</span>
                                    </span>
                                    <External size={18} className={`shrink-0 ${muted} opacity-70`} />
                                </a>
                            ))}
                        </div>
                    </ShowMore>
                </section>
            </article>
        </div>
    );
}
