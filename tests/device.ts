/* A device of its own, for a test about more than one: the site's code in a
   worker, with storage, a clock and a way to the server that are its own.
   Imported first, in place of ./setup.

   A worker runs the test's own file. There the storage it was given is put
   in before any of the site's code is loaded, and in place of the tests it
   answers what it's asked (`serve`). Nothing in it happens by itself: a
   timer the code sets waits until the test says it has run out. */

import './setup';
import React from 'react';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

type Store = Record<string, string>;
interface Given {
    device: true;
    store: Store;
    /** How far its clock is ahead, ms. */
    ahead: number;
    /** Its storage takes nothing more. */
    full: boolean;
}
type Asked = { id: number; name: string; args: unknown[] };
/** `status` 0: nothing comes back, as when the connection is gone. */
type Answer = { status: number; body?: unknown };
/** What a request says besides: who it's from, and whether it outlives its page. */
interface Said {
    bearer?: string;
    keepalive?: boolean;
}
/** What the server says to a request. */
export type Server = (path: string, method: string, body: unknown, said: Said) => Answer | Promise<Answer>;

const given = workerData as Given | null;
/** Whether this is a device's worker, and not the test. */
export const isDevice = !isMainThread && !!given?.device;

const timers = new Map<number, () => void>();
/** What repeats, which goes round only when the test says so. */
const rounds = new Set<() => void>();
const heard = new Map<string, Set<(e: unknown) => void>>();
/** How often the page has started again. It doesn't here: the test sees that it would. */
let reloads = 0;
/** The files kept for offline, a store a name. */
const offline = new Map<string, string[]>();
if (isDevice) {
    for (const [k, v] of Object.entries(given!.store)) localStorage.setItem(k, v);
    if (given!.full)
        localStorage.setItem = () => {
            throw new Error('QuotaExceededError');
        };
    const now = Date.now;
    Date.now = () => now() + given!.ahead;
    let n = 0;
    const g = globalThis as Record<string, unknown>;
    g.setTimeout = (f: () => void) => (timers.set(++n, f), n);
    g.clearTimeout = (id: number) => timers.delete(id);
    g.setInterval = (f: () => void) => (rounds.add(f), 0);
    g.clearInterval = () => {};
    const listen = (type: string, f: (e: unknown) => void) => {
        if (!heard.has(type)) heard.set(type, new Set());
        heard.get(type)!.add(f);
    };
    g.addEventListener = listen;
    (g.document as { addEventListener: typeof listen }).addEventListener = listen;
    (g.location as { reload: () => void }).reload = () => reloads++;
    g.caches = { keys: async () => [...offline.keys()], delete: async (name: string) => offline.delete(name) };
    // No lock between tabs: these aren't tabs, and sync when they like.
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
    const waiting = new Map<number, (a: Answer) => void>();
    let asked = 0;
    g.fetch = (path: string, init: { method?: string; body?: string; headers?: Record<string, string>; keepalive?: boolean } = {}) =>
        new Promise((done, failed) => {
            const id = ++asked;
            waiting.set(id, a =>
                a.status ? done(new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } })) : failed(new TypeError('Failed to fetch')),
            );
            const said: Said = { bearer: init.headers?.authorization?.replace('Bearer ', ''), keepalive: !!init.keepalive };
            parentPort!.postMessage({ fetch: id, path, method: init.method ?? 'GET', body: init.body === undefined ? undefined : JSON.parse(init.body), said });
        });
    parentPort!.on('message', (m: { fetched?: number; answer: Answer }) => {
        if (m.fetched) waiting.get(m.fetched)?.(m.answer);
    });
}

/** What a device's worker does when it's asked, by name. */
export function serve(can: Record<string, (...args: never[]) => unknown>) {
    const all: Record<string, (...args: never[]) => unknown> = {
        ...can,
        stored: () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i)!, localStorage.getItem(localStorage.key(i)!)!])),
        // Another tab of the same browser wrote this line, or (null) took it away.
        otherTab: (key: string, newValue: string | null) => {
            if (newValue === null) localStorage.removeItem(key);
            else localStorage.setItem(key, newValue);
            heard.get('storage')?.forEach(f => f({ key, newValue }));
        },
        // The storage as another tab has left it, which this one hasn't heard of yet.
        unheard: (now: Store) => {
            localStorage.clear();
            for (const [k, v] of Object.entries(now)) localStorage.setItem(k, v);
        },
        // Something happens to the page: it goes out of view or comes back, say.
        happens: (type: string, e: object = {}) => heard.get(type)?.forEach(f => f(e)),
        hide: (away: boolean) => {
            (document as { visibilityState: string }).visibilityState = away ? 'hidden' : 'visible';
            heard.get('visibilitychange')?.forEach(f => f({}));
        },
        reloads: () => reloads,
        // Every timer set so far runs out.
        wait: () => {
            const due = [...timers.values()];
            timers.clear();
            due.forEach(f => f());
        },
        // What repeats goes round once.
        round: () => rounds.forEach(f => f()),
        keepOffline: (name: string, files: string[]) => void offline.set(name, files),
        offline: () => Object.fromEntries(offline),
    };
    parentPort!.on('message', async (m: Asked) => {
        if (!m.name) return;
        try {
            parentPort!.postMessage({ id: m.id, value: await all[m.name](...(m.args as never[])) });
        } catch (e) {
            parentPort!.postMessage({ id: m.id, error: (e as Error).stack ?? String(e) });
        }
    });
}

/** What a component's hook would give it, without a page to draw one on. */
export function hook<T>(f: () => T): T {
    const inner = (React as unknown as Record<string, { ReactCurrentDispatcher: { current: unknown } }>).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
    const was = inner.current;
    inner.current = { useSyncExternalStore: (_: unknown, get: () => unknown) => get(), useCallback: (g: unknown) => g };
    try {
        return f();
    } finally {
        inner.current = was;
    }
}

/** A device, as the test has it. */
export class Device {
    private worker: Worker;
    private waiting = new Map<number, { done: (v: unknown) => void; failed: (e: Error) => void }>();
    private n = 0;

    /** `file` is the test's own (import.meta.url). */
    constructor(file: string, opts: { store?: Store; ahead?: number; full?: boolean; server?: Server } = {}) {
        this.worker = new Worker(new URL(file), { workerData: { device: true, store: opts.store ?? {}, ahead: opts.ahead ?? 0, full: !!opts.full } satisfies Given });
        this.worker.on('message', async (m: { id?: number; value?: unknown; error?: string; fetch?: number; path: string; method: string; body: unknown; said: Said }) => {
            if (m.fetch) {
                try {
                    const answer = opts.server ? await opts.server(m.path, m.method, m.body, m.said) : { status: 503 };
                    this.worker.postMessage({ fetched: m.fetch, answer });
                } catch (e) {
                    this.failed(e as Error);
                }
                return;
            }
            const w = this.waiting.get(m.id!);
            this.waiting.delete(m.id!);
            if (!this.waiting.size) this.worker.unref();
            if (m.error) w?.failed(new Error(m.error));
            else w?.done(m.value);
        });
        this.worker.on('error', e => this.failed(e as Error));
        // Only while it's asked something is it waited for: a test that fails
        // before it closes its devices still ends.
        this.worker.unref();
    }

    /** What went wrong in it, or in the server it asked, is the test's to
     *  hear of: nothing it's waiting for comes any more. */
    private failed(e: Error) {
        for (const w of this.waiting.values()) w.failed(e);
        this.waiting.clear();
        this.worker.unref();
    }

    ask<T = unknown>(name: string, ...args: unknown[]): Promise<T> {
        const id = ++this.n;
        this.worker.ref();
        return new Promise<T>((done, failed) => {
            this.waiting.set(id, { done: done as (v: unknown) => void, failed });
            this.worker.postMessage({ id, name, args } satisfies Asked);
        });
    }

    /** Everything in its storage, a key a line. */
    stored = () => this.ask<Store>('stored');

    /** Gone, with all it had. */
    close = () => this.worker.terminate();
}
