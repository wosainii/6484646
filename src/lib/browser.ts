/* Whether the page is open in a phone maker's own browser, the one a phone
   comes with, and which (components/BrowserNotice.tsx says why it matters).

   Known by the browser's own word in the user agent ("VivoBrowser/14.7"),
   never by the phone's model: Chrome on the same phone gives the model too
   ("vivo 1720", "HUAWEIANA-N29"), and so does a page inside an app.

   Each word below was seen in user agents from that maker's phones, in the
   test lists of the open detection libraries (Matomo's device-detector,
   uap-core, ua-parser-js, bowser, WhichBrowser) or DeviceAtlas's, last read
   on 2026-12-25. ZTE's, nubia's and Motorola's aren't here: none could be
   confirmed. Nor are WeChat, QQ, UC, Quark and Baidu, which no phone maker
   makes. */

const MAKERS: [word: string, name: string][] = [
    ['HuaweiBrowser', 'Huawei Browser'],
    ['HonorBrowser', 'Honor Browser'],
    ['bdhonorbrowser', 'Honor Browser'], // the one Baidu builds for Honor
    ['VivoBrowser', 'vivo Browser'], // and on iQOO
    ['HeyTapBrowser', 'OPPO Browser'], // and on OnePlus and realme
    ['OppoBrowser', 'OPPO Browser'], // what it was before
    ['RealmeBrowser', 'realme Browser'],
    ['MiuiBrowser', 'Mi Browser'], // and on Redmi and POCO
    ['MZBrowser', 'Meizu Browser'],
    ['SamsungBrowser', 'Samsung Browser'],
    ['MobileLenovoBrowser', 'Lenovo Browser'],
    ['LeBrowser', 'Lenovo Browser'], // what it was before
    ['HiBrowser', 'Hi Browser'], // Tecno, Infinix and itel
    ['PHX', 'Phoenix Browser'], // theirs too
];
const NAMES = new Map(MAKERS.map(([word, name]) => [word.toLowerCase(), name]));

/** Samsung's and Huawei's are on computers, televisions and fridges too. A
 *  phone asked for the desktop site says "X11; Linux", so that isn't here, and
 *  Windows counts only where it's said first: Huawei's newest tablets are
 *  "(Tablet; OpenHarmony 7.0; Windows NT 10.0". */
const NOT_A_PHONE = /\(Windows|Macintosh|iPhone|iPad|iPod|CrOS|Tizen|\bTV\b|\(PC;/;

export interface MakerBrowser {
    /** Its name in English, to be put through tr. */
    name: string;
    /** On HarmonyOS 5 or later, which runs no Android apps, so Android's
     *  Chrome can't simply be installed. Its pages are drawn by ArkWeb; it says
     *  "Android 10" as well. (HarmonyOS 4 and before are Android underneath.) */
    harmony: boolean;
}

export function makerBrowser(ua: string): MakerBrowser | null {
    if (NOT_A_PHONE.test(ua)) return null;
    // Whole words, each before its version: SushiBrowser/ is not HiBrowser/.
    for (const [, word] of ua.matchAll(/\b([a-z]+)\//gi)) {
        const name = NAMES.get(word.toLowerCase());
        if (name) return { name, harmony: /\bArkWeb\//.test(ua) };
    }
    return null;
}
