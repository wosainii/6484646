import test from 'node:test';
import assert from 'node:assert/strict';
import './setup';
import { makerBrowser } from '../src/lib/browser';

/* Real user agents, from the sources src/lib/browser.ts names. */

const android = (phone: string, rest: string) => `Mozilla/5.0 (Linux; ${phone}) AppleWebKit/537.36 (KHTML, like Gecko) ${rest}`;

test("a phone maker's own browser is found, and named", () => {
    const found: [name: string, ...uas: string[]][] = [
        [
            'Huawei Browser',
            android('Android 12; CTR-L91; HMSCore 6.15.0.302', 'Chrome/99.0.4844.88 HuaweiBrowser/14.0.2.313 Mobile Safari/537.36'),
            android('Android 12; HarmonyOS; PLU-AL10; HMSCore 6.14.2.319', 'Chrome/114.0.5735.196 HuaweiBrowser/15.0.10.302 Mobile Safari/537.36'),
            // A tablet, which doesn't say Mobile.
            android('Android 12; HarmonyOS; TXZ-W09; HMSCore 6.16.4.372; GMSCore 0.3.18.252432', 'Chrome/114.0.5735.196 HuaweiBrowser/17.0.7.302 Safari/537.36'),
        ],
        [
            'Honor Browser',
            android('Android 16; AAK-AN00; GMSCore 26.23.34 (260400-933906539)', 'Version/4.0 Chrome/116.0.5845.114 HonorBrowser/3.5.3.300  Mobile Safari/537.36'),
            android(
                'Android 14; FNE-AN00 Build/HONORFNE-AN00;',
                'Version/4.0 Chrome/97.0.4692.98 Mobile Safari/537.36 T7/13.38 SP-engine/2.76.0 languageType/0 bdh_dvt/0 bdh_de/1 bdh_ds/1 bdapp/1.0 (bdhonorbrowser; bdhonorbrowser) bdhonorbrowser/9.6.0.4 (P1 14) NABar/1.0',
            ),
        ],
        [
            'vivo Browser',
            android('Android 16; V2556', 'Version/4.0 Chrome/123.0.6312.118 Mobile Safari/537.36 VivoBrowser/14.7.4.1'),
            android('Android 14; V2364A; wv', 'Version/4.0 Chrome/87.0.4280.141 Mobile Safari/537.36 VivoBrowser/20.5.0.0'),
            // An iQOO.
            android('Android 15; I2505', 'Version/4.0 Chrome/123.0.6312.118 Mobile Safari/537.36 VivoBrowser/14.7.2.0'),
        ],
        [
            'OPPO Browser',
            android('U; Android 15; en-gb; CPH2617 Build/AP3A.240617.008', 'Chrome/125.0.6422.72 Mobile Safari/537.36 HeyTapBrowser/45.13.6.1'),
            android('U; Android 14; zh-cn; PKD130 Build/UP1A.231005.007', 'Version/4.0 Chrome/90.0.4430.61 Mobile Safari/537.36 HeyTapBrowser/40.8.30.9'),
            // A realme, on the browser the three share.
            android('U; Android 14; zh-cn; RMX3995 Build/UKQ1.231108.001', 'Version/4.0 Chrome/90.0.4430.61 Mobile Safari/537.36 HeyTapBrowser/40.8.34.3'),
            android('U; Android 9; CPH1931 Build/PKQ1.190714.001', 'Version/4.0 Chrome/53.0.2785.134 Mobile Safari/537.36 OppoBrowser/25.5.1.9'),
        ],
        ['realme Browser', android('U; Android 9; RMX1941 Build/PPR1.180610.011', 'Version/4.0 Chrome/53.0.2785.134 Mobile Safari/537.36 RealmeBrowser/35.5.0.8')],
        [
            'Mi Browser',
            android('U; Android 14; ru-ru; Xiaomi 14 Build/UKQ1.230804.001', 'Version/4.0 Chrome/112.0.5615.136 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.10.1-gn'),
            android('Android 16; Redmi 14C Build/BP2A.250605.031.A3', 'Chrome/135.0.7049.79 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.62.1-gn'),
            android('Android 15; POCO F7 Build/AQ3A.250107.001', 'Chrome/123.0.6312.118 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.38.0-gn'),
            // Asked for the desktop site, a phone says it's Linux.
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/534.24 (KHTML, like Gecko) Chrome/122.0.6261.119 Safari/534.24 XiaoMi/MiuiBrowser/18.4.720715',
        ],
        ['Meizu Browser', android('U; Android 15; zh-CN; MZ-MEIZU 20 Build/MRA58K', 'Version/4.0 Chrome/105.0.5195.136 MZBrowser/12.7.0 Mobile Safari/537.36')],
        [
            'Samsung Browser',
            android('Android 10; K', 'SamsungBrowser/30.0 Chrome/143.0.0.0 Mobile Safari/537.36'),
            android('Android 13; SAMSUNG SM-A146U', 'SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36'),
        ],
        [
            'Lenovo Browser',
            android('Android 9; Lenovo L78032 Build/PKQ1.190110.001; wv', 'Version/4.0 Chrome/74.0.3729.157 Mobile Safari/537.36 MobileLenovoBrowser/8.5.5'),
            android('U; Android 4.4.4; ru-ru; Lenovo K80M Build/S100', 'Version/4.0 Chrome/33.0.0.0 Mobile Safari/537.36 LeBrowser/5.3.9'),
        ],
        [
            'Hi Browser',
            android('Android 14; en; Infinix X6720B Build/SP1A.210812.016', 'Chrome/103.0.5060.129 HiBrowser/v2.24.1.3 UWS/ Mobile Safari/537.36'),
            android('U; Android 11; zh-CN; TECNO LE7 Build/MRA58K', 'Version/4.0 Chrome/57.0.2987.108 HiBrowser/2.3.013 UWS/ Mobile Safari/537.36'),
        ],
        ['Phoenix Browser', android('U; Android 14; en-us; TECNO BG6m Build/UP1A.231005.007', 'Chrome/131.0.6778.260 Mobile Safari/537.36 PHX/22.2')],
    ];
    // All on Android, so Android's Chrome can be had: HarmonyOS 4 and before too.
    for (const [name, ...uas] of found) for (const ua of uas) assert.deepEqual(makerBrowser(ua), { name, harmony: false }, ua);
});

test("a Huawei phone or tablet that can't take Android's Chrome is told apart, though it says Android or Windows", () => {
    for (const ua of [
        'Mozilla/5.0 (Phone; OpenHarmony 6.0; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36  ArkWeb/6.0.0.132 Mobile HuaweiBrowser/5.1.11.304',
        'Mozilla/5.0 (Phone; OpenHarmony 7.0; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36  ArkWeb/7.0.0.111 Mobile HuaweiBrowser/6.11.2.300',
        'Mozilla/5.0 (Tablet; OpenHarmony 7.0; Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36  ArkWeb/7.0.0.111 HuaweiBrowser/6.11.2.300',
    ])
        assert.deepEqual(makerBrowser(ua), { name: 'Huawei Browser', harmony: true }, ua);
});

test('every other browser is left alone', () => {
    const others: Record<string, string[]> = {
        "Chrome, on any maker's phone": [
            android('Android 10; K', 'Chrome/143.0.0.0 Mobile Safari/537.36'),
            android('Android 7.1.1; vivo 1720', 'Chrome/90.0.4430.91 Mobile Safari/537.36'),
            android('Android 15; SM-S911B Build/AP3A.240905.015.A2', 'Chrome/140.0.7339.155 Mobile Safari/537.36'),
            android('Android 10; ANA-N29 Build/HUAWEIANA-N29', 'Chrome/91.0.4472.101 Mobile Safari/537.36'),
            android('Android 15; DNY-NX9 Build/HONORDNY-N39', 'Chrome/136.0.7103.125 Mobile Safari/537.36'),
            android('Android 15; Xiaomi15 Pro', 'Chrome/131.0.0.0 Mobile Safari/537.36'),
            android('Android 14; CPH2667', 'Chrome/128.0.0.0 Mobile Safari/537.36'),
        ],
        "a page inside an app, on a maker's phone": [
            android('Android 16; ABR-NX1 Build/HONORABR-N31; wv', 'Version/4.0 Chrome/155.0.8059.43 Mobile Safari/537.36'),
            android('Android 10; AGS6-W09 Build/HUAWEIAGS6-W09; wv', 'Version/4.0 Chrome/114.0.5735.196 Safari/537.36'),
            android('Android 16; moto g - 2025 Build/W1VKS36H.9-12-9-8-4; wv', 'Version/4.0 Chrome/155.0.8059.43 Mobile Safari/537.36'),
            android('Android 10; Lenovo TB-X606F Build/QP1A.190711.020; wv', 'Version/4.0 Chrome/155.0.8059.43 Safari/537.36'),
        ],
        'Safari, and the others on an iPhone or a Mac': [
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0.1 Mobile/15E148 Safari/604.1',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0.1 Safari/605.1.15',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/135.0.7049.53 Mobile/15E148 Safari/604.1',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/157.0 Mobile/15E148 Safari/604.1',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/153.0.4234.32 Version/26.0 Mobile/15E148 Safari/604.1',
            // Phoenix can be put on an iPhone, but none comes with it.
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) PHX/19.7',
        ],
        'Chrome on a computer': [
            'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_12_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.78 Safari/537.36',
        ],
        'Firefox, Edge, Opera, DuckDuckGo': [
            'Mozilla/5.0 (Android 16; Mobile; rv:155.0) Gecko/155.0 Firefox/155.0',
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0',
            android('Android 10; K', 'Chrome/152.0.0.0 Mobile Safari/537.36 EdgA/152.0.0.0'),
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0',
            android('Android 10; K', 'Chrome/151.0.0.0 Mobile Safari/537.36 OPR/101.0.0.0'),
            android('Android 14', 'Version/4.0 Chrome/126.0.6478.134 Mobile DuckDuckGo/21 Safari/537.36'),
        ],
        'WeChat, QQ, UC, Quark and Baidu, which no phone maker makes': [
            'Mozilla/5.0 (Phone; OpenHarmony 7.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 ArkWeb/6.0.0.46SP3 Mobile MicroMessenger/8.0.23.37(0xf3801725) Weixin NetType/WIFI Language/zh_CN MMWEBID/1149 MMWEBSDK/202610090003 XWEB/1320275',
            android('U; Android 9; zh-cn; vivo X21 Build/PKQ1.180819.001', 'Version/4.0 Chrome/66.0.3359.126 MQQBrowser/9.9 Mobile Safari/537.36'),
            android('U; Android 6.0.1; zh-CN; F5121 Build/34.0.A.1.247', 'Version/4.0 Chrome/40.0.2214.89 UCBrowser/11.5.1.944 Mobile Safari/537.36'),
            android('U; Android 12; zh-Hans-DZ; LIO-AN00m Build/HUAWEILIO-AN00m', 'Version/4.0 Chrome/100.0.4896.58 Quark/6.2.8.250 Mobile Safari/537.36'),
            android('Android 10; Redmi Note 7 Pro Build/QKQ1.190915.002; wv', 'Version/4.0 Chrome/83.0.4103.101 Mobile Safari/537.36 bdbrowser/6.4.0.4'),
        ],
        "a Huawei phone's other browsers, on HarmonyOS 5 and later": [
            'Mozilla/5.0 (Phone; OpenHarmony 7.1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36  ArkWeb/7.1.0.21 Mobile',
            'Mozilla/5.0 (phone; Android 12; OpenHarmony 6.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile UCBrowser/17.1.8.1349',
        ],
        "a maker's browser that isn't on a phone": [
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Safari/537.36',
            'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/3.0 Chrome/94.0.4606.31 TV Safari/537.36',
            'Mozilla/5.0 (Linux; Tizen 7.0; SAMSUNG Family Hub 10.0), AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/1.0 Chrome/108.9.5359.1 Mobile Safari/537.36',
            'Mozilla/5.0 (PC; OpenHarmony 7.0; Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36  ArkWeb/7.0.0.117 HuaweiBrowser/6.11.2.300',
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.107 Safari/537.36 HBPC/11.0.7.301',
        ],
        // The real SushiBrowser is only on computers; this one is made up.
        'a word that only ends like one, and nothing at all': [android('Android 10; K', 'SushiBrowser/0.32.0 Chrome/85.0.4183.121 Mobile Safari/537.36'), ''],
    };
    for (const [what, uas] of Object.entries(others)) for (const ua of uas) assert.equal(makerBrowser(ua), null, `${what}: ${ua}`);
});
