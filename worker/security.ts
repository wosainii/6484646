/* What the site tells a browser about its own pages: what they may load,
   where they may send, what of the device they may use, and that nobody on
   the way may change them. public/_headers says the same, word for word, for
   what's served straight from the build; tests/headers.test.ts holds the two
   together, and both to index.html and to what the app really does.

   A journal is encrypted before it leaves the page (src/lib/keys.ts), so
   what's left to guard is the page itself: a script that got into it could
   read what's typed before it's sealed. So nothing runs but the site's own
   scripts, nothing a script reads can be sent anywhere but back to the site,
   no other site's page can hold this one in a frame or by its window, and no
   proxy on the way is allowed to rewrite it. */

/** The two scripts written into index.html, each by a hash of what's in it:
 *  the one that settles the theme, the language and the name before anything
 *  is drawn, and the one that draws the opening. By hash, not by a number new
 *  to each answer: the page is kept on the device to open offline
 *  (public/sw.js), with the headers it came with, and has to go on opening.
 *  Were a hash ever wrong, only that script would be stopped: the app itself
 *  is a file of the site's own. The test says the new hash when one changes. */
const INLINE = ["'sha256-itzkb2i9YEMH1rGjuqTe2eX9l/CnphF4MkvFkHrN0nA='", "'sha256-HaubR+kpEr37jWof7X+eHkZyjwGhiYu9rwZA154AHII='"];

/** What a page may load, and where it may send. */
export const POLICY: Record<string, string[]> = {
    // Whatever isn't named below: nothing.
    'default-src': ["'none'"],
    'script-src': ["'self'", ...INLINE],
    'style-src': ["'self'"],
    // Pictures drawn on the spot (data:) and made to be saved (blob:), and
    // the one thing that comes from somewhere else: the tiles of the map of
    // sessions, asked for only when the reader opens it.
    'img-src': ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org'],
    'connect-src': ["'self'"],
    'manifest-src': ["'self'"],
    'worker-src': ["'self'"],
    // The same for Safari before 15.5, which looks here for the worker.
    'child-src': ["'self'"],
    'frame-src': ["'none'"],
    'base-uri': ["'none'"],
    // The app answers every form itself. One the browser sent instead would
    // put what was typed, a password with it, into an address.
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
};

const written = (policy: Record<string, string[]>) =>
    Object.entries(policy)
        .map(([name, sources]) => `${name} ${sources.join(' ')}`)
        .join('; ');

/** What of the device a page may use: what the site does use, for itself
 *  alone, and nothing else, whatever a script may ask for. */
export const FEATURES: Record<string, boolean> = {
    accelerometer: false,
    // The alarm on a watcher's page, and the metronome for chest compressions.
    autoplay: true,
    bluetooth: false,
    camera: false,
    'clipboard-read': false,
    'clipboard-write': true,
    'display-capture': false,
    fullscreen: true,
    // Where someone is, to say so to an ambulance or pin a session to it.
    geolocation: true,
    gyroscope: false,
    hid: false,
    'identity-credentials-get': false,
    'idle-detection': false,
    'local-fonts': false,
    magnetometer: false,
    microphone: false,
    midi: false,
    'otp-credentials': false,
    payment: false,
    // Passkeys.
    'publickey-credentials-create': true,
    'publickey-credentials-get': true,
    // The session going on keeps its page lit.
    'screen-wake-lock': true,
    serial: false,
    usb: false,
    'web-share': true,
    'window-management': false,
    'xr-spatial-tracking': false,
};

/** Two years, and any name under the site's own as well: never over plain
 *  HTTP. (The list built into browsers is for mahiro.uk to ask for.) */
const HTTPS_ONLY = 'max-age=63072000; includeSubDomains';

/** With every page, and every file of the build. */
export const PAGE_HEADERS: Record<string, string> = {
    'content-security-policy': written(POLICY),
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'permissions-policy': Object.entries(FEATURES)
        .map(([name, on]) => `${name}=${on ? '(self)' : '()'}`)
        .join(', '),
    // The site's name at most, never which page: the address of a shared
    // night goes to nobody. The map's tiles are only given to a site that
    // says who it is; every link out says nothing at all (rel="noreferrer").
    'referrer-policy': 'strict-origin',
    'strict-transport-security': HTTPS_ONLY,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
};

/** A page is checked for a newer one at each visit, and nothing on the way
 *  may rewrite it: not a proxy that "optimises" pages, and not Cloudflare,
 *  which would otherwise put a script of its own in each (its bot check). */
export const PAGE_CACHE = 'public, max-age=0, must-revalidate, no-transform';

/** With every answer that isn't a page (accounts, a shared night, the
 *  manifest): there's nothing in it to run, load or show. */
export const ANSWER_HEADERS: Record<string, string> = {
    'content-security-policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'strict-transport-security': HTTPS_ONLY,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
};
