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
export const IP_IN_LINE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;
export const DOMAIN_IN_LINE = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/i;
export const NOT_A_DOMAIN = /\.(exe|dll|log|json|txt|conf|dat|db|srs|yaml|yml|js|ts|tsx|css|html|go|md|png|jpg)$/i;

const isValidIPv4 = (ip: string) => ip.split('.').every(p => {
    const n = Number(p);
    return n >= 0 && n <= 255;
});
const isLoopback = (ip: string) => ip.startsWith('127.') || ip === '0.0.0.0';

function extractFromSegment(seg: string): string {
    const ips = (seg.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []).filter(isValidIPv4);
    const publicIp = ips.find(ip => !isLoopback(ip));
    if (publicIp) return publicIp;
    const domains = seg.match(/\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/gi) ?? [];
    for (const d of domains) {
        if (!NOT_A_DOMAIN.test(d)) return d.toLowerCase();
    }
    return ips[0] ?? '';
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
