import { t } from "../i18n";
import { fmtBytes } from "./format";

// The last two are translation keys rather than names — every other protocol's
// name is the same in every language, and these two are words. Callers pass the
// label through t(), which answers a key that names nothing with itself, so the
// literal names above are unaffected.
export const PROTOCOLS = [
    { id: 'socks', label: 'SOCKS' },
    { id: 'http', label: 'HTTP(S)' },
    { id: 'shadowsocks', label: 'Shadowsocks' },
    { id: 'vmess', label: 'VMess' },
    { id: 'trojan', label: 'Trojan' },
    { id: 'vless', label: 'VLESS' },
    { id: 'hysteria2', label: 'Hysteria2' },
    { id: 'anytls', label: 'AnyTLS' },
    { id: 'tuic', label: 'TUIC' },
    { id: 'naive', label: 'NaïveProxy' },
    { id: 'custom', label: 'proto.custom' },
    { id: 'chain', label: 'proto.chain' },
];

export type Dict = Record<string, unknown>;

export function latencyText(v: number): string {
    if (v > 0) return `${v} ms`;
    if (v < 0) return t('metrics.unavailable');
    return '-';
}

// latencyClass buckets a measured latency into a colour grade. The cut-offs
// follow how proxy nodes actually behave: sub-50ms is a local/nearby server,
// anything past ~500ms is effectively unusable for interactive traffic.
// Untested (0) and failed (<0) return '' so the cell keeps the dim default.
export function latencyClass(v: number): string {
    if (v <= 0) return '';
    if (v < 50) return 'lat-1';
    if (v < 120) return 'lat-2';
    if (v < 250) return 'lat-3';
    if (v < 500) return 'lat-4';
    return 'lat-5';
}

// A node counts as low-latency below 300ms — the first three grades of the
// colour scale. The earlier 120ms cut was so tight that a whole airport's worth
// of nodes (127ms and up) never qualified, so the marker never showed at all.
export function isLowLatency(v: number): boolean {
    return v > 0 && v < 300;
}

// The speed scale: the same idea as the latency's — a column that can be ranked
// by colour alone — with its own cut-offs, because a megabyte per second means
// something different downstream than upstream. The units are MB/s (see
// speedText); the download steps are the ones a good line reaches, the upload
// ones are a third of them, because a line's upload is rarely its download.
const DOWN_SPEED_STEPS = [10, 5, 2, 0.5];
const UP_SPEED_STEPS = [3, 1, 0.3, 0.1];

// speedClass buckets a measured speed into a colour grade. Untested (0) and
// failed (<0) return '' so the cell keeps the dim default.
export function speedClass(v: number, up = false): string {
    if (v <= 0) return '';
    const steps = up ? UP_SPEED_STEPS : DOWN_SPEED_STEPS;
    for (let i = 0; i < steps.length; i++) {
        if (v >= steps[i]) return `sp-${i + 1}`;
    }
    return 'sp-5';
}

// A speed among the best of its own column earns the mark: the top two grades
// of its scale.
export function isGoodSpeed(v: number, up = false): boolean {
    const c = speedClass(v, up);
    return c === 'sp-1' || c === 'sp-2';
}

// The two things the row's mark is earned by: a download among the best of its column,
// or an address the risk services have nothing against. 90 is where the six purity
// bands leave "clean" for "cleanest" — the same cut the exit panel's own band uses.
export function isGoodPurity(v: number): boolean {
    return v >= 90;
}

// speedText renders a download-speed result: MB/s, or KB/s below 1 MB/s.
export function speedText(v: number): string {
    if (v <= 0) return '0 KB/s';
    if (v < 1) {
        const kb = v * 1024;
        // 0.0001 MB/s 也是“测到了”：直接 Math.round 会写成 0 KB/s，和“未测”
        // 混在一起。小于 1 KB/s 的实测值写成 “<1 KB/s”。
        if (kb < 1) return '<1 KB/s';
        // Rounded up to the unit above (1023.996 KB/s is 1.00 MB/s, not "1024 KB/s").
        if (Math.round(kb) >= 1024) return `${(kb / 1024).toFixed(2)} MB/s`;
        return `${Math.round(kb)} KB/s`;
    }
    return `${v.toFixed(2)} MB/s`;
}

// speedCell renders the speed column: the rate, the "unavailable" word for a
// failed measurement, or "-" when the profile was never speed tested.
export function speedCell(v: number): string {
    if (v > 0) return speedText(v);
    if (v < 0) return t('metrics.unavailable');
    return '-';
}

// metricGroup buckets a latency/speed value: real measurements (0) always sort
// ahead of untested (1) and failed (2), regardless of sort direction, so the
// useful nodes never sink below placeholder rows.
export const metricGroup = (v: number) => (v > 0 ? 0 : v === 0 ? 1 : 2);

// trafficCell renders the per-node counters of both directions.
export function trafficCell(up: number, down: number): string {
    if (!up && !down) return '-';
    return `↑ ${fmtBytes(up)} / ↓ ${fmtBytes(down)}`;
}

// Which column each test mode produces (mirrors runSpeedTest in app_speedtest.go):
// 0 延迟测试 -> latency, 2 完整测试 -> both, 3 速度测试 -> speed.
export const MODE_HAS_LATENCY = (m: number) => m !== 3 && m !== 4;
export const MODE_HAS_SPEED = (m: number) => m === 2 || m === 3;
// The purity sweep writes one number, and only the 净度 column reads it.
export const MODE_HAS_PURITY = (m: number) => m === 4;

// The 净度 column: how clean the address a node exits through is — 100 is a clean
// address. The bands are finer than the exit panel's four (see purityLevel), because
// this column is read down a list: most nodes land above 80, and four bands put
// almost every row in the same green. Six steps along the same scale — green, lime,
// amber, orange, red — let a 96 and an 81 tell each other apart without reading the
// figures.
export function purityText(v: number): string {
    if (v < 0) return t('metrics.unavailable');
    if (v === 0) return '-';
    return `${v}%`;
}

export function purityClass(v: number): string {
    if (v <= 0) return '';
    if (v >= 95) return 'pu-1';
    if (v >= 80) return 'pu-2';
    if (v >= 65) return 'pu-3';
    if (v >= 50) return 'pu-4';
    if (v >= 35) return 'pu-5';
    return 'pu-6';
}

// How the node table shares a row out, given what its columns measured for themselves.
//
// The measurement is each column's natural width — the widest thing it has to show — and
// the rule is: every column is drawn at exactly that width, and the rest of the row goes
// to the columns that are text. Nothing here is a number per column, and that is the
// point: a hand-written list cannot know what a column holds. The security column was
// capped at 5% by hand once, on the assumption that it held "tls" the way the transport
// holds "tcp" — it holds a description ("TLS · insecure"), and the cap cut it to an
// ellipsis until the number was raised again.
//
// Nothing is given slack: a column is drawn at the width of the widest value it holds,
// and no wider. A numeric column once took up to half again its content — headroom for a
// rate that grows while it counts — but the measurement folds in the widest cell of the
// column, so the crop that headroom was guarding against is answered at measure time,
// and in exchange every figure sat in a cell a quarter emptier than it needed.
//
// The text columns are the exception in the other direction: their values have no length
// (a hostname can be anything), they ellipsise when the window is narrow, and they are
// what takes the row's leftover width. LIVE_COLS names the columns that may not grow,
// for the squeeze path, where the room has to come from somewhere.
// Column indices, with the protocol back in front of the name: type, name, address,
// port, transport, TLS, latency, down, up, traffic, purity, group.
export const LIVE_COLS = new Set([0, 6, 7, 8, 9, 10]);
export const TEXT_COLS = new Set([1, 2, 11]);
// How long the window has to hold still before the things measured off it are measured
// again, in milliseconds. A maximise is a few hundred milliseconds of resize events
// stacked on each other, and a measurement taken in the middle of them buys a re-render
// (or a forced layout) for a number the next frame will replace. The column widths, the
// settings sheet's seat and the DNS list's page size all wait behind this.
export const RESIZE_SETTLE_MS = 140;

// The name of a country, in the language the window is wearing. Intl.DisplayNames
// carries the whole ISO table inside the engine, so a flag's tooltip needs no data of
// its own — and it comes out translated, which a table shipped with the app would not:
// fa/flag carries the flags themselves and no words.
//
// The locale follows the window's own language (setLang, see App.vue) rather than the
// host's: built once with no locale named, the engine used the OS's language — a
// Chinese-locale Windows running this app in English answered 中国 for CN on an
// English interface.
let regionNames: Intl.DisplayNames | null = null;

export function setRegionLocale(lang: string): void {
    try {
        regionNames = new Intl.DisplayNames([lang], { type: 'region' });
    } catch {
        regionNames = null;
    }
}

export const countryName = (cc: string): string => {
    const code = (cc || '').toUpperCase();
    if (code.length !== 2) return '';
    try {
        return regionNames?.of(code) ?? code;
    } catch {
        return code;
    }
};

// The name of the rule-set fold: the countries its rules bite in, and the fold itself.
// Two ways a rule set says where it applies: a reader who imported it said so when they
// did (country, kept beside the file — see App.ImportRuleSets), and a tag the catalogue
// names carries it in its own tail, geoip-cn and geosite-cn for China. A country typed as
// a bare code is read the same way the suffix is, so the two agree on the line; anything
// else a reader typed stands as they wrote it. geosite-apple and geosite-category-ads-all
// say nothing about a country either way, and ride along in the fold rather than getting
// one of their own — the fold is about where rules bite, and a category that bites
// everywhere has no place of its own there. With no country named at all, the line is
// just the fold's own name.
// The category a rule set belongs in — what the card's bars are cut by, and the country
// a file imported under a bar is filed with. The reader's own note comes first (the
// country in countries.json), a two-letter note read as the country it names and
// anything else taken as written; without a note it is read off the tag's tail
// (geoip-cn → CN). Neither — geosite-apple, which bites in no one country — has no
// category at all: a rule in force everywhere belongs to no country, and the empty key
// is that non-country's own.
const NON_COUNTRY_SUFFIXES = new Set(['AI', 'TV', 'AD']);

export const rsCategoryOf = (rs: { tag: string; country?: string }): { key: string; label: string; code: string } => {
    const c = (rs.country || '').trim();
    if (c) {
        const code = /^[a-z]{2}$/i.test(c) ? c.toUpperCase() : '';
        return {
            key: 'c:' + c.toLowerCase(),
            label: code ? `${countryName(code)} (${code})` : c,
            code,
        };
    }
    const m = /-([a-z]{2})$/.exec(rs.tag);
    if (!m) return { key: '', label: '', code: '' };
    const code = m[1].toUpperCase();
    if (NON_COUNTRY_SUFFIXES.has(code)) return { key: '', label: '', code: '' };
    return { key: 'c:' + code.toLowerCase(), label: `${countryName(code)} (${code})`, code };
};

// The words the purity score is read by, and the key its label is translated with. The
// bands are the site's own idea with the score turned the right way round: a hundred is
// a clean address, and below forty it is the kind of address platforms distrust (the
// site counts the other direction, see mergeIPOK).
export const purityLevel = (v: string): string => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 'mid';
    if (n >= 90) return 'vclean';
    if (n >= 70) return 'clean';
    if (n >= 40) return 'mid';
    return 'risky';
};

// The test modes the menus offer, each with its i18n label and the mode number the
// backend expects. The numbers cross the IPC boundary (SpeedTestResult.Mode), so they
// are written out rather than taken from an array index — and 1 stays retired: it was
// the TCP ping, whose handshake a UDP-only node can never answer and whose dial a TUN
// run rerouted through the current node.
export const SPEED_MODES: ReadonlyArray<{ key: string; mode: number }> = [
    { key: 'speed.latency', mode: 0 },
    { key: 'speed.full', mode: 2 },
    { key: 'speed.download', mode: 3 },
    // 净测: not a speed at all — it asks, through the node, what the address at the
    // other end looks like to the services that score addresses. It rides the same
    // list because it is the same act: one sweep over the group, one column written.
    { key: 'speed.purity', mode: 4 },
];

// The same modes said as something in progress rather than as a menu item, keyed by
// the mode number. The status bar names the run that is going: a latency sweep and a
// download sweep are different waits — one is over in seconds, the other is minutes
// of bandwidth — and calling both of them "testing" told the reader nothing about
// which one they were in.
export const SPEED_RUNNING_KEYS: Record<number, string> = {
    4: 'status.test.purity',
    0: 'status.test.latency',
    2: 'status.test.full',
    3: 'status.test.speed',
};

// Hue assigned to a subscription tab. Stepping by the golden angle (~137.5°)
// maximises the colour distance between consecutive ids, so tabs sitting next to
// each other rarely get similar colours. Seeding from the id keeps a tab's colour
// stable across restarts instead of shifting when the list is reordered.
export const hueFor = (id: number): number => Math.round((id * 137.508) % 360);

// Hue assigned to a protocol, for the badge in the table's first column. Unlike a
// subscription's hue this one is a property of the protocol itself, so the same
// family is the same colour in every row and every subscription — which is what
// makes the column rankable by colour alone: a glance down it separates the
// Hysteria2 rows from the VLESS ones without reading a word.
//
// The common protocols are given hand-picked hues, spread around the wheel so no
// two neighbours are confusable on a dark row. Anything else (a protocol added by
// a future core, a vendor's own name) takes a stable hue hashed from its own name,
// so a new protocol is coloured without a code change and its colour never moves.
const PROTO_HUE: Record<string, number> = {
    vless: 208,          // blue
    vmess: 262,          // violet
    trojan: 288,         // purple
    shadowsocks: 152,    // green
    ss: 152,
    ssr: 140,
    shadowsocksr: 140,
    hysteria: 24,        // amber
    hysteria2: 32,
    hy2: 32,
    tuic: 176,           // teal
    anytls: 326,         // pink
    wireguard: 194,      // cyan
    wg: 194,
    socks: 104,          // lime
    socks5: 104,
    http: 52,            // yellow
    https: 52,
    ssh: 236,            // indigo
    shadowtls: 306,      // magenta
    naive: 86,
    naiveproxy: 86,
    juicity: 166,
    mieru: 342,
    snell: 280,
    tor: 6,
};

export function hueForProtocol(type: string): number {
    const key = (type ?? '').trim().toLowerCase();
    const known = PROTO_HUE[key];
    if (known !== undefined) return known;
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 360;
    return h;
}
