/** The time put to a change. Two copies merge to whichever changed last, so
 *  it is now, or just past `before`, the time on what the change takes the
 *  place of: that may be from a device whose clock runs ahead, and a change
 *  marked earlier than what it changes would be undone by the next sync. */
export const laterThan = (before: number | null | undefined, now = Date.now()) => Math.max(now, typeof before === 'number' && Number.isFinite(before) ? before + 1 : 0);
