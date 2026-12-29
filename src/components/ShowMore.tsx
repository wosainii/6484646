import { useState, type ReactNode } from 'react';
import { ChevronDown } from './icons';
import { rowBleed } from './SettingsListItem';

/** A row that says in a line what's below it, and opens to the rest on a
 *  tap: for what's worth having on the page but too long to read every time. */
export function ShowMore({ summary, children, defaultOpen = false, open: held, onToggle }: { summary: ReactNode; children: ReactNode; defaultOpen?: boolean; /** Held open or shut by the page, which `onToggle` then tells. */ open?: boolean; onToggle?: (open: boolean) => void }) {
    const [own, setOwn] = useState(defaultOpen);
    const open = held ?? own;
    return (
        <div>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                    setOwn(!open);
                    onToggle?.(!open);
                }}
                className={`${rowBleed} min-h-12 py-2.5 flex items-center gap-3 text-start ${open ? 'bg-[var(--surface-hover)]' : ''}`}
            >
                <span className="flex-1 min-w-0 flex items-center gap-3">{summary}</span>
                <ChevronDown size={16} className={`chev text-[var(--text-muted)] shrink-0 ${open ? 'rotate-180' : ''}`} />
            </button>
            <div className="disclosure" data-open={open} {...(open ? {} : { inert: '' })}>
                <div className="disclosure-inner">{children}</div>
            </div>
        </div>
    );
}
