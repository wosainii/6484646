import { useState, useSyncExternalStore } from 'react';
import { useAccount } from '../lib/account';
import { makerBrowser } from '../lib/browser';
import { toast } from '../lib/eggs';
import { tr } from '../lib/i18n';
import { useJournal } from '../lib/journal';
import { useSpoken } from '../lib/lang';
import { useRoute } from '../lib/router';
import { Link } from './Link';
import { PAGE_COLUMN, WIDE_COLUMN } from './PageHeader';
import Smooth from './Smooth';

/* A line at the top of the page for someone reading in the browser their
   phone came with (lib/browser.ts): it may pass on the addresses it opens,
   and here an address names what was looked up. What it says is said of the
   kind, and no more than has been shown: a study of 2025 watched OPPO's,
   Xiaomi's and vivo's send the full address of each page to their makers,
   and vivo's, Huawei's and Samsung's own privacy notices say as much or
   leave room for it. Nobody can tell from here what this one is doing.

   Someone who keeps a journal here, with no account, is told it won't come
   along: opened in the other browser, the site would look as if it had lost
   everything.

   Closed once, it stays closed on this device. It's in the app's column and
   over the introduction's first screen, which covers that. Not on the
   emergency page: whoever opens that has no time for it. */

const CLOSED = 'journal.browser-notice.v1';

let closed = (() => {
    try {
        return localStorage.getItem(CLOSED) === 'true';
    } catch {
        return false;
    }
})();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
    subs.add(f);
    return () => void subs.delete(f);
};

function close() {
    closed = true;
    try {
        localStorage.setItem(CLOSED, 'true');
    } catch {
        /* nowhere to keep it: closed until the page is opened again */
    }
    subs.forEach(f => f());
}

/** Puts text on the clipboard, the old way where there's no other. */
async function copied(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const box = document.createElement('textarea');
        box.value = text;
        box.readOnly = true; // so no keyboard comes up
        box.style.cssText = 'position:fixed;top:0;opacity:0';
        document.body.append(box);
        box.select();
        try {
            return document.execCommand('copy');
        } catch {
            return false;
        } finally {
            box.remove();
        }
    }
}

/** What a page's title lines up with. On a wide screen the watch page is in
 *  two halves, so it goes over the first. */
const columnOf = (page: string) => (page === 'journal' ? WIDE_COLUMN : page === 'watch' ? `${PAGE_COLUMN} lg:max-w-none lg:px-12` : PAGE_COLUMN);

/** `column`: what to line up with, if not the page's title.
 *  `folded`: put away for now, as the introduction does past its first screen. */
export function BrowserNotice({ column, folded = false }: { column?: string; folded?: boolean }) {
    useSpoken();
    const { page } = useRoute();
    const gone = useSyncExternalStore(subscribe, () => closed);
    // The address, when it couldn't be copied: shown, to be selected by hand.
    const [shown, setShown] = useState<string>();
    const { data } = useJournal();
    const { account } = useAccount();
    const browser = makerBrowser(navigator.userAgent);
    if (!browser || page === 'emergency') return null;

    const [before, after] = (
        browser.harmony
            ? tr('Browsers that come with phones, like {0}, may track any page you open and send its address to their makers. If you can, open this on another device, in the official Google Chrome or Apple’s Safari.')
            : tr('Browsers that come with phones, like {0}, may track any page you open and send its address to their makers. Please use the official Google Chrome, or Safari on an Apple device.')
    ).split('{0}');
    // The whole address: on a link to watch someone's session, the part after the # opens it.
    const copy = async () => {
        const address = window.location.href;
        if (await copied(address)) toast(tr('Link copied.'));
        else setShown(address);
    };

    // Not on someone else's night, nor under the introduction, which covers where the link goes.
    const leftBehind = !column && page !== 'watch' && !account && data.ingestions.length > 0;

    return (
        <Smooth className="shrink-0">
            {!gone && !folded && (
                <aside aria-label={tr(browser.name)} className="border-b-(length:--hairline) border-[var(--border)]">
                    <div className={`${column ?? columnOf(page)} py-3 text-xs leading-relaxed`}>
                        <p>
                            {before}
                            <span className="font-semibold">{tr(browser.name)}</span>
                            {after}
                        </p>
                        {leftBehind && (
                            <p className="mt-1">
                                {tr('Your journal is kept in this browser and won’t come along by itself. Before you switch: ')}
                                <Link to={{ page: 'settings', sub: 'account' }} className="font-semibold underline underline-offset-3">
                                    {tr('Turn on the encrypted backup')}
                                </Link>
                            </p>
                        )}
                        {shown && <p className="mt-1 select-text break-all text-[var(--text-muted)]">{shown}</p>}
                        <div className="mt-1.5 flex gap-5">
                            <button type="button" className="link-button tap-target" onClick={copy}>
                                {tr('Copy the link')}
                            </button>
                            <button type="button" className="link-button tap-target !text-[var(--text-muted)]" onClick={close}>
                                {tr('Close')}
                            </button>
                        </div>
                    </div>
                </aside>
            )}
        </Smooth>
    );
}
