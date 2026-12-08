// The log panel, extracted from App.tsx: the stream state, the merge and the two
// filters, the follow-the-end scrolling, the batching of the live stream, and the
// panel's own actions (clear / copy / save-as-route / export / open).
import { computed, onScopeDispose, ref, watch } from 'vue';
import * as API from '../../wailsjs/go/main/App';
import { setting } from '../../wailsjs/go/models';
import { t } from '../i18n';
import { tip } from '../tips';
import { applyRoute, errText } from '../lib/shared';
import { addressInLine, isIPAddress } from '../lib/text';
import { FILE_CATS, lineLevelOf, logMatchesFilter, renderLogLine, renderLogMsg, splitStamp, tsOf, type LogLine, type ShownLine } from '../lib/logfilter';
import { LOG_FOLLOW_SLACK_PX } from '../lib/logpanel';

type Notify = (text: string, kind?: 'ok' | 'err') => void;

export function useLogs(notify: Notify, onRouteChanged?: () => void) {
    const logs = ref<LogLine[]>([]);
    // 程序自身日志的类型标签（对应 backend logformat.go 的 logType*）：核心日志
    // 只带 [核心]，其余都是程序自己说的话，进通知中心而不是控制台。
    const APP_LOG_TYPES = new Set([
        '应用', 'TUN', '系统代理', 'DNS', '订阅', '规则', '测速',
        '更新', '热键', '设置', '网络', '启动', '退出', '节点',
    ]);
    const isAppLogLine = (line: string) => {
        const [, msg] = splitStamp(line);
        const m = /^\[([^\]]+)\]/.exec(msg.replace(/^>>>\s*/, '').trim());
        return !!m && APP_LOG_TYPES.has(m[1]);
    };
    const showLogs = ref<boolean>(false);
    // The log panel's filter. "all" is the panel as it was: every category, every
    // line. The choices are a column beside the log rather than a menu over it, so
    // there is no open/closed to keep track of and nothing to dismiss.
    const logFilter = ref('all');
    // The other narrowing of the same list: how loud a line is. "all" is the whole
    // stream; the three below it are the levels a reader files lines by, and one of
    // them shows that level and nothing else. The two filters are separate axes of
    // the one list — a reader chasing a failure wants it by route as much as by how
    // loud it was — so they multiply rather than replace each other.
    const logLevel = ref('all');
    // The panel shows every category in one stream, so there is no "which one"
    // any more — only the two halves it is built from: the live core buffer and
    // the day's file behind each test category.
    const catLogs = ref<Record<string, LogLine[]>>({});

    // Whether the reader has stopped the panel from following the tail. A stream that
    // scrolls under the eye is unreadable the moment one line of interest arrives, and
    // holding it still is the only way to read that line: nothing is dropped while this is
    // on, the view simply stops moving.
    //
    // Declared here rather than beside the panel's other state further down, because the
    // list below is what it acts on: visibleLogs freezes the stream, and a hook cannot read
    // a variable declared after it.
    const logPaused = ref(false);

    // The stream the panel shows: every category together, ordered by the time each
    // line carries. A line with no time keeps its place at the end instead of jumping
    // to the top, and the sort is stable, so the order the backend wrote two lines in
    // survives even when their stamps match to the millisecond.
    const mergedLogs = computed<ShownLine[]>(() => {
        const all: LogLine[] = [...logs.value,
        ...FILE_CATS.flatMap(c => catLogs.value[c] ?? [])];
        // A line carries a time of day only, and a stamp later than now cannot be from
        // today — it belongs to yesterday. That is the day the mixed stream needs, and
        // unlike the old 20:00/04:00 heuristic it keeps 04:00-20:00 lines on the right
        // side of midnight too.
        const now = new Date();
        const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
        const sortKey = (line: string) => {
            const ts = tsOf(line);
            if (!ts) return '';
            const sec = Number(ts.slice(0, 2)) * 3600 + Number(ts.slice(3, 5)) * 60 + Number(ts.slice(6, 8));
            // A couple of minutes of clock skew is still today.
            return (sec > nowSec + 120 ? '0' : '1') + ts;
        };
        all.sort((a, b) => {
            const ta = sortKey(a.line);
            const tb = sortKey(b.line);
            if (!ta) return tb ? 1 : 0;
            if (!tb) return -1;
            return ta.localeCompare(tb);
        });
        // The identity each line keeps, assigned here because this is where the order is
        // decided: the line's own text, plus which occurrence of that text it is. A place
        // in the list would not do — the stream is re-sorted by time on every arrival, so
        // a line that lands in the middle moves every line under it onto a different row,
        // and the rows the panel then saw as new were the ones least recently arrived.
        // That is what a line popping out ahead of its turn was: not the entrance running
        // early, but the wrong line being given one.
        const seen = new Map<string, number>();
        return all.map((l): ShownLine => {
            const base = `${l.cat}\u0000${l.line}`;
            const n = seen.get(base) ?? 0;
            seen.set(base, n + 1);
            return { ...l, key: n === 0 ? base : `${base}\u0000${n}` };
        });
    });

    // Pausing holds the stream itself still, not just the scrollbar. Holding scrollTop
    // alone was not enough, and the reason is the merge below it: the stream is re-sorted
    // by timestamp as lines arrive, so a line carrying an earlier stamp is inserted *above*
    // what the reader is looking at and pushes it down. The box does not move and no scroll
    // event fires — but the text in it does change, which is what "it keeps scrolling"
    // reads as. A snapshot of the list, taken when the pause went down, is what actually
    // stops it.
    //
    // Taken before the filter, so the filter keeps working while paused: what is frozen is
    // the stream, and which part of it is on show is still the reader's to choose. Lines
    // that arrive while paused are not lost — logs and catLogs keep filling up behind this —
    // so resuming shows all of them at once.
    //
    // The snapshot is a `ref` and is taken on the pause itself rather than inside the
    // computed: a computed that starts returning the frozen list drops `mergedLogs`
    // from its dependencies, so a plain variable set from clearLogs could never make
    // it recompute — the panel kept drawing the lines that had just been cleared.
    const frozenLogs = ref<ShownLine[] | null>(null);
    watch(logPaused, paused => {
        frozenLogs.value = paused ? mergedLogs.value.slice() : null;
    });
    const visibleLogs = computed<ShownLine[]>(() => {
        if (!logPaused.value) return mergedLogs.value;
        return frozenLogs.value ?? mergedLogs.value;
    });

    // What the panel shows: the whole stream, narrowed by the class of line it is and by
    // how loud it is. The two are asked of the one list rather than being alternatives,
    // so a reader can have the errors of the proxy while the direct ones are out of the
    // way.
    //
    // The level comes from lineLevelOf and from nowhere else — the same call the body
    // colours by (see the line list below) — and that is what makes the dropdown mean what
    // it looks like it means. The two used to be separate rules: the filter read only the
    // main core's own "INFO[0048]" shape and filed every line the TUN front-end writes —
    // its "ERROR [123456 4ms]" — under 正常, while the body, which coloured by words,
    // painted those same lines in the alarm colour. A reader who chose 错误 to go and find
    // them watched them leave the screen.
    //
    // A line that names no level falls back to its own words, and a run's heading is 正常
    // whatever it says, which keeps the three levels total: every line is in exactly one
    // of them, so picking a level never leaves something on screen that is not that level.
    // This is also the list the body renders and the clipboard copies, so there is no
    // second notion of "the log" anywhere.
    const shownLogs = computed<ShownLine[]>(() => {
        const byClass = logFilter.value === 'all'
            ? visibleLogs.value
            : visibleLogs.value.filter(l => logMatchesFilter(l.line, logFilter.value));
        if (logLevel.value === 'all') return byClass;
        return byClass.filter(l => lineLevelOf(l.line) === logLevel.value);
    });

    // Which categories have fresh lines: the legend dot breathes while a
    // category's stream is arriving and goes still shortly after it stops.
    // freshness is decided by the unfiltered stream (mergedLogs), so switching
    // the outbound filter never starts or stops a breath by itself.
    const catLive = ref<Record<string, boolean>>({});
    const catLiveTimers: Record<string, number> = {};
    function clearCatLive() {
        for (const k of Object.keys(catLiveTimers)) {
            clearTimeout(catLiveTimers[k]);
            delete catLiveTimers[k];
        }
        if (Object.keys(catLive.value).length) catLive.value = {};
    }
    function lightCats(lines: LogLine[]) {
        const cats = new Set<string>();
        for (const l of lines) cats.add(l.cat);
        if (cats.size === 0) return;
        let changed = false;
        const next = { ...catLive.value };
        for (const c of cats) {
            if (!next[c]) {
                next[c] = true;
                changed = true;
            }
        }
        if (changed) catLive.value = next;
        for (const c of cats) {
            clearTimeout(catLiveTimers[c]);
            catLiveTimers[c] = window.setTimeout(() => {
                delete catLiveTimers[c];
                if (catLive.value[c]) catLive.value = { ...catLive.value, [c]: false };
            }, 1500);
        }
    }
    onScopeDispose(() => {
        clearCatLive();
        if (logTimer) {
            clearTimeout(logTimer);
            logTimer = undefined;
        }
    });

    const logCtx = ref<{ x: number; y: number; line?: string } | null>(null);

    const clearLogs = () => {
        logCtx.value = null;
        coreLoadSeq++;
        catLoadSeq++;
        pendingLogs.length = 0;
        if (logTimer) {
            clearTimeout(logTimer);
            logTimer = undefined;
        }
        clearCatLive();
        // The snapshot a pause holds is of the stream as it was: cleared means
        // cleared, so the frozen list goes with the lines it was taken from.
        // Without this the panel keeps drawing the old rows until the reader
        // resumes, while the buffer behind them is already empty.
        // Held still at empty rather than released to the live stream: the reader is
        // still paused, and a live list would start moving again under them.
        frozenLogs.value = [];
        // A reload marked before the clear has nothing left to jump to.
        logReload = false;
        void Promise.all([
            API.ClearLogs(),
            ...FILE_CATS.map(c => API.ClearCategoryLogs(c)),
        ]).catch(e => notify(errText(e), 'err'));
        logs.value = [];
        catLogs.value = {};
    };

    // Copies exactly what the panel shows, so a bug report carries the lines
    // that were on screen — including which category they came from. The async
    // clipboard API is unavailable on the app's custom scheme, so the backend's
    // clipboard binding is the fallback rather than an error.
    const copyLogs = async () => {
        logCtx.value = null;
        // What the panel shows, spoken: the lines go out rendered (translated),
        // the same text the reader was reading.
        const lines = shownLogs.value.map(l => renderLogLine(l.line));
        if (lines.length === 0) {
            notify(tip('log.nothingToCopy'));
            return;
        }
        const text = lines.join('\n');
        try {
            await navigator.clipboard.writeText(text);
            notify(tip('log.copied'));
        } catch {
            try {
                await API.WriteClipboard(text);
                notify(tip('log.copied'));
            } catch {
                notify(tip('log.copyFailed'), 'err');
            }
        }
    };

    // The one action a log line offers: the address in it becomes a rule of the active
    // routing profile. It is how "the connection to example.com went direct" turns
    // into the proxy-list entry that should have been there, without copying the name
    // into the routing card by hand — the gesture nekoray's log menu calls "save as
    // route", kept here on the line the reader is actually looking at. Which list it
    // goes into is the reader's word, and the address decides whether it is written as
    // a domain or as an IP: the two fields are separate in the profile, and a domain
    // put in the IP list would simply never match.
    const addLogLineToRoute = async (line: string, list: 'direct' | 'proxy' | 'block') => {
        logCtx.value = null;
        const value = addressInLine(line);
        if (value === '') {
            notify(tip('route.nothingFound'), 'err');
            return;
        }
        try {
            const name = await API.GetActiveRouting();
            if (!name) {
                notify(tip('route.none'), 'err');
                return;
            }
            const r: any = await API.GetRouting(name);
            const key = `${list}_${isIPAddress(value) ? 'ip' : 'domain'}`;
            const rawLines = String(r[key] ?? '').split('\n');
            if (rawLines.some((s: string) => s.trim().toLowerCase() === value.toLowerCase())) {
                notify(tip('route.exists', value));
                return;
            }
            while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') rawLines.pop();
            rawLines.push(value);
            await applyRoute(name, new setting.Routing({ ...r, [key]: rawLines.join('\n') }));
            onRouteChanged?.();
            notify(tip('route.added', t(`log.route.${list}`), value));
        } catch (e) {
            notify(errText(e), 'err');
        }
    };

    // Saving what is on screen. The text comes from the same list the panel draws, so
    // what lands in the file is exactly what was being read — category, search and order
    // included. The dialog belongs to the backend, and a dismissed one comes back as an
    // empty path rather than as a failure.
    const exportLogs = async () => {
        logCtx.value = null;
        try {
            // Rendered like the panel: the exported file is what was being read,
            // in the language the window is in.
            const text = shownLogs.value.map(l => renderLogLine(l.line)).join('\n') + '\n';
            const path = await API.ExportLogs(text);
            if (path) notify(tip('log.exported', path));
        } catch (e) {
            notify(errText(e), 'err');
        }
    };

    const logRef = ref<HTMLDivElement | null>(null);
    let logReload = false;
    // A stream that is being replaced is not a run of arrivals: the view goes to its
    // end at once rather than being glided through the whole of it. Not while the
    // stream is held still, though — a reader's place in a paused panel is theirs,
    // and resuming must not throw it away for a reload that happened behind the freeze.
    const markReload = () => { if (!logPaused.value) logReload = true; };
    // Whether the panel is still following the end of the log — which it stops doing the
    // moment the reader takes the box somewhere else, and takes up again when they come back
    // — and the position the panel's own rolling last wrote, which is how a scroll is known
    // to be the reader's rather than the panel's.
    let logFollow = true;
    let logWrote = Number.NaN;

    // --- the column ---
    //
    // Plain text on a plain scroll box: rows are laid out where the stream puts
    // them, the box's scrollTop is all the ride a line gets, and the panel follows
    // the end of the log directly.


    // Where the end of the log is, in the box's own coordinates — which is not what
    // scrollHeight says. A row tilted on the drum is a taller rectangle than the one it was
    // laid out in, and the browser counts that as scrollable overflow: the box's scrollHeight
    // moved by hundreds of pixels as the tilt changed with the scroll, and a roll aiming at a
    // wandering end rocks back and forth instead of turning. The rows' layout is the end —
    // offsetTop is a layout figure, unaffected by the transforms above it, and it is measured
    // against this box because the box is positioned (see .console-body in App.css).
    const logEnd = (box: HTMLElement) => {
        const last = box.lastElementChild as HTMLElement | null;
        if (!last) return 0;
        const padding = parseFloat(getComputedStyle(box).paddingBottom) || 0;
        return Math.max(0, last.offsetTop + last.offsetHeight + padding - box.clientHeight);
    };

    // The panel is resized while nothing scrolls, and a follow that is still on
    // must keep the view at the end of the log across the change rather than
    // leave it at the height the box used to have.
    watch([showLogs, logPaused], (_, __, onCleanup) => {
        if (!showLogs.value) return;
        const box = logRef.value;
        if (!box) return;
        const ro = new ResizeObserver(() => {
            if (logFollow && !logPaused.value && !logCtx.value) {
                box.scrollTop = logEnd(box);
                logWrote = box.scrollTop;
            }
        });
        ro.observe(box);
        onCleanup(() => ro.disconnect());
    }, { flush: 'post', immediate: true });

    // The newest line is the bottom of the box, and the box is taken there whenever one
    // arrives: this stream reads downwards, and a panel that keeps its own place while
    // lines land below the fold is one the reader has to chase.
    const rollToEnd = () => {
        const el = logRef.value;
        if (!el) return;
        el.scrollTop = logEnd(el);
        logWrote = el.scrollTop;
    };

    // The line menu holds the view still while it is open — the follow's own scroll used
    // to close the menu a moment after it opened, since App's scroll listener reads any
    // movement of the box as a dismissal. Closing the menu puts the view back at the end
    // when the reader was still following.
    watch(logCtx, open => {
        if (!open && logFollow && !logPaused.value) rollToEnd();
    });

    // What a scroll of the box means: whose it is, and whether the panel is still following
    // the end of the log or has been taken somewhere else by the reader.
    const onLogScroll = () => {
        const el = logRef.value;
        if (!el) return;
        // The panel's own writes land on the value it last wrote; anything else is the
        // reader's — a wheel, the bar, a selection dragging the view along with it.
        if (Math.abs(el.scrollTop - logWrote) <= 2) return;
        if (logEnd(el) - el.scrollTop < LOG_FOLLOW_SLACK_PX) {
            // Back at the end of it: following again, which is the one place it resumes.
            if (!logFollow) {
                logFollow = true;
                if (!logPaused.value) rollToEnd();
            }
            return;
        }
        // And the reader has taken the view away: everything they do with the box
        // between here and the end of the log is theirs alone.
        logFollow = false;
    };

    // Laid out rather than painted (useLayoutEffect): the follow is applied in the
    // same frame the new line takes its place.
    watch([shownLogs, logPaused], () => {
        const el = logRef.value;
        if (!el) return;
        if (logPaused.value) {
            // A reload marked before the pause is spent here rather than kept:
            // it would otherwise fire on resume and drag the reader to the end.
            logReload = false;
            return;
        }
        const fresh = logReload;
        logReload = false;
        if (fresh) {
            logFollow = true;
        }
        if (logCtx.value) {
            // A line menu is open: the view stays where the reader right-clicked, and
            // the closing watch above rolls to the end once it is gone.
            return;
        }
        if (!logFollow) {
            // The reader is at some other point of the log: the arrivals land below
            // the fold and wait for them to come back to the end of it.
            return;
        }
        rollToEnd();
    }, { flush: 'post' });

    // Core logs arrive one line at a time, and a busy node writes dozens a second. Each
    // one used to replace the whole list — a new array into a sort over up to a thousand
    // lines, and a re-render of this window — with the panel closed. Batching keeps the
    // text live and the work bounded; 120ms is below what reads as lag in a log.
    const pendingLogs: LogLine[] = [];
    let logTimer: number | undefined;

    // The window-resize gate. A drag on the window's edge lays the whole app
    // out every frame, and a drain landing inside that — a filter and a level
    // pass over up to a thousand lines, then a re-render — is the frame the
    // resize drops: mid-drag the content froze outright until the drag ended
    // (measured, ~300ms of nothing while the stream kept running). While the
    // edge is moving the drain holds its breath — the queue keeps every line,
    // nothing is lost — and the beat resumes once the edge has stood still.
    let resizeUntil = 0;
    const onWindowResize = () => {
        resizeUntil = Date.now() + 200;
    };
    window.addEventListener('resize', onWindowResize, { passive: true });
    onScopeDispose(() => window.removeEventListener('resize', onWindowResize));

    // One update for the lines that arrived since the last beat (see pendingLogs).
    const drainLogs = (force = false) => {
        logTimer = undefined;
        if (!force && Date.now() < resizeUntil) {
            logTimer = window.setTimeout(() => drainLogs(false), 60);
            return;
        }
        const batch = pendingLogs.splice(0);
        if (!batch.length) return;
        const main: LogLine[] = [];
        const byCat: Record<string, LogLine[]> = {};
        for (const l of batch) {
            if (FILE_CATS.includes(l.cat)) {
                if (!byCat[l.cat]) byCat[l.cat] = [];
                byCat[l.cat].push(l);
                continue;
            }
            // 程序日志不进控制台：控制台留给核心输出，程序自己说的话去通知中心。
            if (isAppLogLine(l.line)) {
                const [, msg] = splitStamp(l.line);
                notify(renderLogMsg(msg), lineLevelOf(l.line) === 'error' ? 'err' : 'ok');
                continue;
            }
            main.push(l);
        }
        if (main.length) logs.value = [...logs.value.slice(-999), ...main];
        const cats = Object.keys(byCat);
        if (cats.length) {
            const next = { ...catLogs.value };
            for (const c of cats) next[c] = [...(next[c] ?? []).slice(-999), ...byCat[c]];
            catLogs.value = next;
        }
        // 只有进了控制台的行才点亮图例。
        lightCats([...main, ...Object.values(byCat).flat()]);
    };

    const queueLogLine = (line: string, cat: string) => {
        pendingLogs.push({ line, cat: cat || 'core' });
        if (logTimer) return;
        logTimer = window.setTimeout(() => drainLogs(false), 120);
    };

    const flushPendingLogs = () => {
        if (logTimer) {
            clearTimeout(logTimer);
            logTimer = undefined;
        }
        if (pendingLogs.length) drainLogs(true);
    };

    // Separate sequence counters for core logs and category logs so loadFileCats()
    // called inside loadAllLogs() never invalidates an in-flight core log fetch.
    let coreLoadSeq = 0;
    let catLoadSeq = 0;

    // Re-read the test categories' files. Every speed test truncates and rewrites
    // them, so this is not a cache to be trusted between runs: a run that finished
    // a moment ago has to be able to replace the output of the one before it.
    const loadFileCats = async () => {
        // A stream that is being replaced is not a run of arrivals: the view goes to its
        // end at once rather than being glided through the whole of it. See markReload.
        markReload();
        const seq = ++catLoadSeq;
        try {
            const all = await Promise.all(FILE_CATS.map(async c =>
                ((await API.GetCategoryLogs(c)) ?? []).map(l => ({ line: l, cat: c }))
            ));
            if (seq !== catLoadSeq) return; // a newer load owns the output now
            const next: Record<string, LogLine[]> = {};
            FILE_CATS.forEach((c, i) => {
                next[c] = all[i];
            });
            // A flush goes through the backend before the read, so the file holds the
            // whole run the moment it ends; the streamed copies this replaces are the
            // same stamped text, and the line they belonged to is the live half of the
            // panel until this read lands.
            catLogs.value = next;
        } catch (e) {
            if (seq !== catLoadSeq) return;
            catLogs.value = {};
            notify(errText(e), 'err');
        }
    };

    // Opening the panel re-reads the core buffer as well, so coming back to it
    // never presents a stale snapshot of the part that does not stream.
    const loadAllLogs = async () => {
        markReload();
        const seq = ++coreLoadSeq;
        const beforeLen = logs.value.length;
        const tail = logs.value[beforeLen - 1];
        try {
            // The buffer carries the app's own lines as well as the core's, and the
            // console is for the core's: the live path files them under the notice
            // centre (see drainLogs), so a re-read must not walk them back in.
            const fresh = ((await API.GetLogs()) ?? [])
                .filter(l => !isAppLogLine(l))
                .map(l => ({ line: l, cat: 'core' }));
            if (seq !== coreLoadSeq) return; // a newer load owns the output now
            if (logs.value[logs.value.length - 1] === tail) {
                logs.value = fresh;
            } else {
                // Append any live lines that arrived after `tail` that aren't already in `fresh`.
                const tailIdx = tail ? logs.value.lastIndexOf(tail) : -1;
                // Nothing to anchor on — the buffer was empty when the read began, or the
                // anchor line is gone: everything past where it stood arrived during the read.
                const arrived = tailIdx >= 0 ? logs.value.slice(tailIdx + 1) : logs.value.slice(beforeLen);
                const freshSet = new Set(fresh.map(x => x.line));
                const extras = arrived.filter(x => !freshSet.has(x.line));
                logs.value = [...fresh, ...extras].slice(-1000);
            }
        } catch {
            // the live stream is still arriving, so there is nothing to report
        }
        await loadFileCats();
    };

    // The startup read of the core buffer: the same filtering a re-read does, and the
    // same sequencing, so it cannot land on top of a load that came after it.
    const bootLogs = (lines: string[]) => {
        if (logs.value.length) return;
        coreLoadSeq++;
        // The same ceiling the live stream and a re-read keep: a buffer the reader has
        // grown past a thousand lines is still one panel's worth on screen.
        logs.value = lines.filter(l => !isAppLogLine(l)).map(l => ({ line: l, cat: 'core' })).slice(-1000);
    };

    // Opening the log panel re-reads it, so coming back never presents a stale
    // snapshot. The refresh is part of what "open" means rather than a detail of the
    // button that asks for it, which is why the one entry left — the status bar's —
    // goes through here too.
    const toggleLogs = () => {
        const next = !showLogs.value;
        if (!next) {
            // The panel goes in the frame it is asked for: no exit to wait out, no
            // closing class to hold it mounted.
            showLogs.value = false;
            return;
        }
        logsOpenedByHandOrStart = true;
        showLogs.value = true;
        loadAllLogs();
    };

    // A press anywhere else puts the panel away — the same gesture the settings
    // dock, the exit card and the LAN guide answer to. The three doors that are
    // exempt are the ones that would undo the press: the rail's button and the
    // status bar both toggle the panel (closing on the mousedown and letting
    // their own click open it again would read as the button doing nothing),
    // and the log's own right-click menu is a layer of this panel that happens
    // to be painted outside it.
    watch(showLogs, (open, _, onCleanup) => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const el = e.target as HTMLElement | null;
            if (el?.closest('.console, .appnav-logs, .statusbar, .ctxmenu')) return;
            showLogs.value = false;
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            // A layer standing over the table answers Escape first; this panel is
            // under all of them, and one press must put away one layer.
            if (document.querySelector('.modal-mask, .settings-page, .conn-panel, .subs-cards, .exit-panel, .lan-panel, .ctxmenu, .config-bar-menu, .titlebar-menu, .log-level-menu')) return;
            showLogs.value = false;
        };
        document.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey);
        onCleanup(() => {
            document.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('keydown', onKey);
        });
    });

    // The one automatic opening the panel ever gets: the first node this window
    // starts in a session (see useActions.start). The core's first seconds are
    // where a start shows whether it worked, and a reader who has never opened
    // the panel does not know the answer is sitting in it. Once is the whole
    // budget: a reader who closes it after that has answered the question, and
    // re-opening on every start would be a panel that will not stay dismissed.
    let logsOpenedByHandOrStart = false;
    const openLogsOnce = () => {
        if (showLogs.value) { logsOpenedByHandOrStart = true; return; }
        if (logsOpenedByHandOrStart) return;
        logsOpenedByHandOrStart = true;
        showLogs.value = true;
        loadAllLogs();
    };

    return {
        logs, catLogs, showLogs, logFilter, logLevel, logPaused,
        mergedLogs, shownLogs, catLive,
        logRef, onLogScroll, rollToEnd,
        clearLogs, copyLogs, addLogLineToRoute, exportLogs,
        queueLogLine, drainLogs, flushPendingLogs,
        loadFileCats, loadAllLogs, bootLogs, toggleLogs, openLogsOnce,
        // logCtx is shared with App.vue's context-menu plumbing (see below).
        logCtx,
    };
}
