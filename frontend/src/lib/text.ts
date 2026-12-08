// Best-effort first label of a subscription URL's host, used as the default group
// name: "https://example-sub.example.com/feed/xxx" -> "example-sub". Prefixing a
// scheme when the user pasted a bare host keeps URL() from rejecting it.
// The address a log line is about. Logs state the destination in several shapes —
// "connection to example.com:443", "outbound/direct → 142.250.0.1:80" — so this looks
// for the shape of an address rather than for a position in the line, and takes the
// first one: the line a reader right-clicks is the line whose first address is the one
// they are asking about. File extensions are excluded, because a line about the core
// ("starting sing-box.exe") would otherwise read as a domain — the dot in a filename
// is not a domain's dot.
// Four dotted groups, and nothing on either side that would make them part of a
// longer run of numbers: "1.2.3.4.5" is not the address "1.2.3.4" followed by
// something, and "192.168.1.1000" is not "192.168.1.100". A trailing dot at the end
// of a sentence is still fine — it is not followed by a digit.
const IP_GROUPS = String.raw`\d{1,3}(?:\.\d{1,3}){3}`;
export const IP_IN_LINE = new RegExp(String.raw`(?<![\d.])${IP_GROUPS}(?!\.?\d)`);
const IP_IN_LINE_ALL = new RegExp(String.raw`(?<![\d.])${IP_GROUPS}(?!\.?\d)`, 'g');
export const DOMAIN_IN_LINE = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/i;
export const NOT_A_DOMAIN = /\.(exe|dll|log|json|txt|conf|dat|db|srs|yaml|yml|js|ts|tsx|css|html|go|md|png|jpg)$/i;

const isValidIPv4 = (ip: string) => ip.split('.').every(p => {
    // "010" is not 10: some resolvers read a leading zero as octal, so an address
    // written that way is not one this may hand to a rule.
    if (p.length > 1 && p.startsWith('0')) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
});
const isLoopback = (ip: string) => ip.startsWith('127.') || ip === '0.0.0.0';

// Whether the value is an address rather than a name. The routing lists keep the two
// apart, and the old substring test turned "1.2.3.4.nip.io" into an IP entry.
export const isIPAddress = (v: string): boolean => {
    const s = v.trim();
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(s) && isValidIPv4(s);
};

function extractFromSegment(seg: string): string {
    const ips = (seg.match(IP_IN_LINE_ALL) ?? []).filter(isValidIPv4);
    const publicIp = ips.find(ip => !isLoopback(ip)) ?? ips[0];
    const domains = seg.match(/\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/gi) ?? [];
    const domain = domains.find(d => !NOT_A_DOMAIN.test(d));
    if (!domain) return publicIp ?? '';
    if (!publicIp) return domain.toLowerCase();
    // "1.2.3.4.nip.io" holds a quad-shaped prefix that is part of the name, not the
    // destination's address: the earlier of the two is the one the line is about,
    // and a tie goes to the name that starts there.
    return seg.indexOf(domain) <= seg.indexOf(publicIp) ? domain.toLowerCase() : publicIp;
}

export function addressInLine(line: string): string {
    const dest = /(?:\bto\s+|->\s*|→\s*|\bfor\s+)(.+)$/i.exec(line);
    if (dest) {
        const hit = extractFromSegment(dest[1]);
        if (hit) return hit;
    }
    return extractFromSegment(line);
}

// The host a subscription is dialled at, as written: "done.overwall.dpdns.org".
// A bare host is given a scheme so URL() accepts it; anything unparseable is empty.
export function hostOf(raw: string): string {
    const s = (raw ?? '').trim();
    if (!s) return '';
    try {
        const u = new URL(s.includes('://') ? s : `https://${s}`);
        return u.hostname || '';
    } catch {
        return '';
    }
}

export function hostFirstSegment(raw: string): string {
    return hostOf(raw).split('.')[0] || '';
}
