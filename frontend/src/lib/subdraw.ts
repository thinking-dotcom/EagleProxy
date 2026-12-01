// fmtRate renders a bytes-per-second value, which is what the status bar shows:
// a lifetime total like "2.1 MB" tells you nothing about what the node is doing
// right now, while "2.1 MB/s" does.
export function fmtRate(bytesPerSec: number): string {
    if (!bytesPerSec || bytesPerSec <= 0) return '0 B/s';
    const units = ['B/s', 'KB/s', 'MB/s', 'GB/s', 'TB/s'];
    let i = 0;
    let v = bytesPerSec;
    while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
    }
    return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function fmtTime(ts: number): string {
    if (!ts || ts <= 0) return '—';
    const d = new Date(ts > 1e11 ? ts : ts * 1000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Quota is not a speed and not a running total: it is a number the reader is
// going to compare against a limit, so it gets binary units and two decimals.
// fmtBytes' single decimal would leave "50.3 GiB of 100 GiB" looking like a
// different figure from the one in the panel's own account page.
export function fmtQuota(n: number): string {
    if (!n || n <= 0) return '0 B';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
    }
    const shown = Number(v.toFixed(i === 0 ? 0 : 2));
    // Rounded into the next unit (1023.999 KiB reads as "1024.00 KiB"): step up, the
    // same check fmtBytes makes, because the number and the unit have to agree.
    if (shown >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
    }
    return `${v.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

// How a panel in the left seat is leaving: 'flip' turns it back out of the hinge, which
// is the only way it leaves. Being displaced by the panel that shares its seat used to
// be a second kind — a drop out of the window — and is not any more: a displacement is
// not a dismissal, so the displaced panel leaves in the frame its replacement arrives
// (see openSubs) rather than performing an exit nobody asked for.
export type PanelExit = 'flip';

// How long before a subscription's expiry the card starts saying so, in days. A week
// is what most panels' own renewal reminders work on, and it is long enough to do
// something about — renew, or move to another subscription — rather than merely long
// enough to notice.
export const EXPIRY_WARN_DAYS = 7;
