import { Cite } from './Cite';
import { ChevronRight } from './icons';
import { Link } from './Link';
import { isZh, tr } from '../lib/i18n';
import { OPIOID_SOURCES, opioidNote, opioidPosts } from '../lib/opioids';

/* What every opioid's page says before its doses (lib/opioids.ts): the
   warnings' sheet (styles/app.css, .advisories) in the crimson the dose
   ruler's Extreme warning uses, each part under its own small heading, with
   the way to the emergency page at its foot. */

export function OpioidWarning({ id }: { id: string }) {
    const note = opioidNote(id);
    const parts: [string, string][] = [
        [
            tr('This can stop your breathing'),
            tr(
                'Opioids slow breathing, and that is how an overdose kills. With some, breathing is slowed most well after you feel the effect, and for longer. Feeling little or nothing doesn’t mean it’s safe to take more.',
            ),
        ],
        [
            tr('Never mix it with'),
            tr(
                'Alcohol, benzodiazepines, barbiturates, sleeping pills such as zolpidem, gabapentin, pregabalin, or another opioid. Together they can lead to coma and death.',
            ),
        ],
        [
            tr('Signs of an overdose'),
            tr(
                'Can’t be woken, breathing slowly, shallowly or with a gurgle, lips turning blue or purple, pinpoint pupils. Call emergency services at once (120, 112, 911 or 999), lay them on their side and stay with them. If you have naloxone, use it now. It works for only 30 to 90 minutes and the opioid can outlast it, so they still need an ambulance even if they wake.',
            ),
        ],
    ];
    return (
        <div className="advisories mt-4" role="note" style={{ ['--warning' as string]: 'var(--tier-extreme)', ['--sheet' as string]: 'var(--tier-extreme)' }}>
            {note && (
                <div className="advisory">
                    <p className="advisory-label">{tr('Warning')}</p>
                    <p className="advisory-text">{note.text}</p>
                    <div className="advisory-meta">
                        <Cite className="!mt-0" items={note.sources} />
                    </div>
                </div>
            )}
            {parts.map(([label, text]) => (
                <div className="advisory" key={label}>
                    <p className="advisory-label">{label}</p>
                    <p className="advisory-text">{text}</p>
                </div>
            ))}
            <div className="advisory-meta !mt-0">
                <Link to={{ page: 'emergency' }} className="advisory-report">
                    {tr('What to do until help arrives')}
                    <ChevronRight size={14} />
                </Link>
                <Cite className="!mt-0" items={OPIOID_SOURCES.map(s => ({ ...s, name: tr(s.name) }))} />
            </div>
        </div>
    );
}

/** What people have posted about it, under the warning. The posts are in
 *  Chinese, so a reader of English gets each in words as well. */
export function OpioidPosts({ id }: { id: string }) {
    const posts = opioidPosts(id);
    if (!posts.length) return null;
    return (
        <div className="advisories mt-4">
            <div className="advisory">
                <p className="advisory-label">{tr('What people have posted about it')}</p>
                <ul className="advisory-posts">
                    {posts.map(p => (
                        <li key={p.src}>
                            <img src={p.src} alt={p.says} width={300} height={39} loading="lazy" decoding="async" draggable={false} />
                            {!isZh() && <p aria-hidden="true">{p.says}</p>}
                        </li>
                    ))}
                </ul>
                <p className="advisory-posts-note">{tr('Cropped from posts on social media, with names and pictures removed. Nobody has verified what they say.')}</p>
            </div>
        </div>
    );
}
