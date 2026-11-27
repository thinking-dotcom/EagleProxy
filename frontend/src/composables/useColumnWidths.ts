// The node table's column widths, frozen once per data set — extracted from
// App.tsx (the writeColumnWidths / measureColumns block and its three effects).
import {onBeforeUnmount, onMounted, watch, type Ref} from 'vue';
import type {main} from '../../wailsjs/go/models';
import {RESIZE_SETTLE_MS, speedCell, TEXT_COLS, trafficCell} from '../lib/metrics';

// A text column is drawn at the width of its longest value, and that is the whole
// rule: the reader came to this table to read what the subscription handed over, and a
// hostname cut at 260px told them less than a table they had to scroll. The number
// below is only a floor under absurdity — a value long enough to make one column wider
// than a monitor — not a width the normal list ever meets: the hostnames a subscription
// carries run to about three hundred pixels.
const MAX_TEXT_W = 640;

export function useColumnWidths(deps: {
    tableRef: Ref<HTMLTableElement | null>;
    profiles: Ref<main.ProfileInfo[]>;
    listKey: Ref<number>;
    gid: Ref<number>;
}) {
    // The table gives up width when a panel takes the seat, and that is a change to
    // its container, so it has to be a layout change on every frame of the move.
    // Under the auto table layout that means re-measuring every cell of every row to
    // recompute ten columns, which is enough CPU per frame to drop frames — the
    // table visibly stuttered as it came back. So the widths are measured here, once,
    // under the natural algorithm with the table unconstrained, and then frozen: from
    // then on the same move is arithmetic on ten numbers.
    //
    // Written straight to the DOM rather than through state: it is ten numbers on ten
    // cells, it changes when the data does (a group switch, via listKey) and not on
    // every poll of the traffic counters, and routing it through state would repaint
    // the whole list to change nothing an eye can see.
    //
    // The measurement is taken between two style writes inside a layout effect, so
    // it never reaches the screen: the browser lays out once for the measurement and
    // then once for the frozen table, both before the first paint.
    // The widths the last measurement produced, and the root font size they were taken
    // at. They are what a font-size change scales from: every type size in the sheet is
    // a fraction of that one number, so a column's natural width is proportional to it
    // and to nothing else — not to the window's width, which is the whole point. Scaling
    // the frozen widths by the ratio of the two sizes is the answer the measurement
    // would give, for none of its cost. (The base font size is fixed — see style.css —
    // so a plain window resize runs this with a ratio of 1: the write is a pure
    // redistribution over the new width, which is why the table tracks the window edge
    // frame for frame.)
    const natural: {current: {widths: number[]; caps: number[]; fs: number} | null} = {current: null};
    // The widest metric text seen since the last calibration, as the signature
    // the widening watcher below compares against: bytes in one unit are the
    // same length wide, so a counter counting up inside "MB" is noiseless,
    // while data arriving, a unit step and a reset are all strokes.
    const metricSig: {current: number} = {current: 0};

    // The width the table has to live in: the scroller's own width. The table is
    // never drawn wider than it (see writeColumnWidths — a narrow window shrinks
    // the columns rather than cutting one off), so the two are the same number and
    // the scroller's is the one that answers.
    const containerWidth = (t: HTMLTableElement) => {
        const scroller = t.closest('.table-wrap') as HTMLElement | null;
        return Math.max(1, (scroller ? scroller.clientWidth : t.clientWidth));
    };

    // The half of the column logic that writes rather than measures: ten numbers divided
    // into ten shares and written onto ten cells. Nothing here reads the layout, so a
    // caller that already has the widths can run it every frame of a window resize.
    const writeColumnWidths = (widths: number[], drawn: number) => {
        const t = deps.tableRef.value;
        if (!t) return;
        const ths = Array.from(t.querySelectorAll('thead th')) as HTMLElement[];
        // A list that changed shape under a stale measurement: the columns the widths
        // belong to are not the columns on screen, and writing them would put one
        // group's shares onto another's headings.
        if (ths.length !== widths.length) return;
        const total = widths.reduce((x, y) => x + y, 0) || 1;
        const surplus = drawn - total;
        if (surplus <= 0) {
            // The window is narrower than the table's own content. It used to halve the
            // text columns first and then, still short, draw everything at those floors
            // — which is how a subscription of long hostnames came out as a table of
            // four characters per name: every column narrower than its own value, with
            // the reader told nothing about it. A column is drawn at the width of its
            // longest value (the two that have no natural length stop at MAX_TEXT_W),
            // and when that does not fit the window the table is drawn at that width and
            // scrolls sideways, where the whole value is one turn of the wheel away —
            // not a field cut to a hint in a table that pretends to fit.
            const out = widths.map((w, i) => (TEXT_COLS.has(i) ? Math.min(w, MAX_TEXT_W) : w));
            // A hair for the protocol column: its badge is one unbreakable word measured
            // to the pixel, and the percentage written back is rounded to two decimals —
            // a tenth of a pixel short is enough to cut "AnyTLS" down to "AnyT…".
            out[0] += 1;
            ths.forEach((th, i) => {
                th.style.width = out[i].toFixed(0) + 'px';
            });
            t.style.width = out.reduce((x, y) => x + y, 0).toFixed(0) + 'px';
            return;
        }
        // There is room to give out, and it all goes to the text columns: a field is
        // drawn at the width of the longest value it has, and no wider. That is what a
        // column of figures asks for — 443, tcp, TLS and 28 ms say everything they have
        // to say at their own width — while the name, the address and the subscription
        // are the three whose values have no length at all (a hostname can be anything),
        // and the three that ellipsise when the window is narrow.
        //
        // The live columns used to take up to half again their content first (see
        // LIVE_SLACK): headroom for a rate that grows while it counts, so a cell that
        // went from "0 B/s" to "18.42 MB/s" would not be cropped under a frozen share.
        // The measurement folds the widest cell of the column in, so the crop it was
        // guarding against is already answered at measure time — and in exchange every
        // numeric column was drawn wider than any number it ever held, which is the
        // empty quarter of each cell the reader sees between the figures.
        // The table is back to filling the window: the sideways scroll it may have been
        // given a moment ago is dropped with it.
        t.style.width = '';
        const textNeed = ths.reduce((a, _, i) => a + (TEXT_COLS.has(i) ? widths[i] : 0), 0);
        ths.forEach((th, i) => {
            // The protocol column takes one pixel more than its own content for the same
            // reason the squeeze gives it one: its badge is one unbreakable word, and the
            // percentage below is rounded to a tenth of a pixel.
            const base = widths[i] + (i === 0 ? 1 : 0);
            const px = TEXT_COLS.has(i) && textNeed > 0
                ? base + surplus * (widths[i] / textNeed)
                : base;
            th.style.width = (px / drawn * 100).toFixed(2) + '%';
        });
        // No min-width is written, and none is wanted: a floor here would put the
        // overflow back, and the table would stop shrinking with the window.
    };

    // The measurement itself, taken at the two moments that need it: the list arriving
    // under the table, and the window holding still after being resized (see the resize
    // effect). The base font size no longer follows the window (see style.css), so the
    // columns' natural widths are the same at every window size, and a resize's own
    // re-measure measures what the scaled write already wrote — it is kept for the case
    // that does change the content's width: a --ui-scale change between one resize and
    // the next, which the ratio below then answers in one step.
    //
    // What neither moment does is re-render. This used to be a counter in state that the
    // window's resize event incremented, and an effect keyed on it, which meant every
    // frame of a dragged window edge re-rendered the whole application to go and set ten
    // widths that only ever reach the DOM.
    // One retry on the next frame, at most one queued: a measurement that found the
    // layout not ready (see the two guards inside measureColumns) asks for this instead
    // of writing what it read.
    let remeasureFrame = 0;
    let remeasureRetries = 0;
    const MAX_MEASURE_RETRIES = 10;
    const scheduleMeasure = () => {
        if (remeasureFrame || remeasureRetries >= MAX_MEASURE_RETRIES) return;
        remeasureRetries++;
        remeasureFrame = requestAnimationFrame(() => {
            remeasureFrame = 0;
            measureColumns();
        });
    };

    const measureColumns = () => {
        const t = deps.tableRef.value;
        if (!t) return;
        const ths = Array.from(t.querySelectorAll('thead th')) as HTMLElement[];
        if (!ths.length) return;
        // The headings are where a column width starts, not where it ends: a
        // metric cell may be wider than its own caption (a traffic counter that
        // started counting is "↑ 999.9 MB / ↓ 999.9 MB" against "流量"), and a
        // width measured from the heading alone would crop that cell under the
        // frozen shares. The same column's cells are folded into the max below.
        // Nothing to measure until the list has rows. The first run of this happens on
        // mount, before loadProfiles has answered, and a table measured empty hands back
        // the headings: every column came out the width of its own caption, and the type
        // column — 37px, which is "类型" and its padding — left the badge about twenty
        // pixels for a word that needs forty. The widths written from that measurement are
        // absolute shares, so they did not quietly scale down: they stayed, and the badge
        // showed "V…" until the list was measured again.
        //
        // A row of the list, not any row: the "no nodes" / "no match" placeholder is also
        // a tr, and measuring under it measures one colSpan=10 cell — the placeholder's own
        // words distributed over ten headings, which put 29% of the table under 订阅名称.
        // The placeholder carries no column content, so there is nothing there to measure.
        if (!t.querySelector('tbody tr[data-pid]')) return;
        // How wide the table is drawn, taken before the measurement below flips it: the
        // share a column wants is its own width over the row it will actually get.
        const drawn = containerWidth(t);
        // A container that has not been laid out yet — the first frame of a window, a
        // drawer still opening, a panel mid-move — answers a width of zero, and every
        // cell measured under it answers zero too. Those zeroes used to be written
        // straight out, and the columns then sat crushed (a 20px 协议 column showing
        // "V") until something else happened to re-measure. A width under 200px cannot
        // be this table's real seat: wait for the next frame instead of freezing it.
        if (drawn < 200) {
            scheduleMeasure();
            return;
        }
        const prevLayout = t.style.tableLayout;
        const prevWidth = t.style.width;
        // max-content is what asks for the natural width: without it the auto layout
        // would hand back the widths the current container allows, and a container
        // that is mid-gutter would be measured instead of the content.
        t.style.tableLayout = 'auto';
        t.style.width = 'max-content';
        // In max-content, a column is as wide as the widest of its own cells;
        // the placeholder row carries one colSpan across all ten columns and is
        // skipped for that — its words are not the trunk any column should grow
        // out of.
        const bodyRows = Array.from(t.tBodies[0]?.rows ?? []);
        const tdOf = (row: HTMLTableRowElement, i: number): HTMLElement | null => {
            if (row.cells.length !== ths.length) return null;
            return row.cells[i] as HTMLElement;
        };
        // The caption's own width, kept beside the content's: a column may not be
        // squeezed below the width of the word that names it, or the heading is the
        // first thing the squeeze eats. Measured off the word itself — a header cell's
        // box is the whole column, so its own rect says nothing about its caption.
        const capCtx = document.createElement('canvas').getContext('2d');
        const caps = ths.map(th => {
            const cs = getComputedStyle(th);
            if (!capCtx) return Math.ceil(th.getBoundingClientRect().width);
            capCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const text = (th.textContent ?? '').trim();
            const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
            return Math.ceil(capCtx.measureText(text).width + pad);
        });
        // The cells are measured twice: once as boxes, once as words. The boxes are what
        // this table says about itself, and a table that was once written too narrow says
        // it back — a cell that ellipsises "AnyTLS" reports the width of the ellipsis, so
        // a measurement that trusts only the layout re-derives its own mistake and the
        // column never recovers. The canvas does not read the table: it answers how wide
        // the words are in the font they are drawn in, whatever the current shares say.
        // The box is still folded in (a badge with padding round a word is wider than the
        // word), and the wider of the two wins.
        const widths = ths.map((th, i) => {
            let w = caps[i];
            for (const row of bodyRows) {
                const td = tdOf(row, i);
                if (!td) continue;
                w = Math.max(w, Math.ceil(td.getBoundingClientRect().width));
                const text = (td.textContent ?? '').trim();
                if (!capCtx || !text) continue;
                const cs = getComputedStyle(td);
                capCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
                const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
                w = Math.max(w, Math.ceil(capCtx.measureText(text).width + pad));
            }
            return w;
        });
        t.style.tableLayout = prevLayout;
        t.style.width = prevWidth;
        // The same story one step later: a layout that was not there yet answers a set of
        // widths that add up to a few dozen pixels for eleven columns. Writing those is
        // worse than writing nothing — the frozen shares would then belong to a table that
        // never existed. Measure again on the next frame.
        if (widths.reduce((a, b) => a + b, 0) < 300) {
            scheduleMeasure();
            return;
        }
        // Kept for the resize to scale from. The font size is sampled here rather than at
        // the resize because this is the one moment the two are known to belong together.
        remeasureRetries = 0;
        natural.current = {
            widths,
            caps,
            fs: parseFloat(getComputedStyle(document.documentElement).fontSize) || 0,
        };
        writeColumnWidths(widths, drawn);
    };

    // The moments this has to be called from: the list arriving under it, a change of
    // the root font size (the resize effect below only settles for that one), and the
    // first mount. A plain resize is not among them — its answer is arithmetic on the
    // widths already frozen here. The row count is in the first because the list comes
    // asynchronously — the measurement finds the table empty and returns, and nothing
    // else would bring it back, since neither listKey nor a font change has happened
    // in between.
    // Length rather than the list itself: the traffic poll replaces the array every 1.5s,
    // and re-measuring ten headers on every poll is the cost this freeze exists to avoid.
    // gid is in there for the one other change of list that keeps the count: a hover
    // switch to a subscription with the same number of nodes is a different table, and
    // its columns — an address column above all — can be wider or narrower than the ones
    // measured. The poll never changes it, so it costs nothing on that path.
    onMounted(() => measureColumns());
    // The gid watch runs on the switch itself, when the group's own list is still in
    // flight — what it measures is the previous group's rows, correct for what is on
    // screen. The arrival of the new list re-runs the measurement even when count and
    // metric signature are identical: that is the same-node-count switch this used to
    // freeze on (measuredForGid is what says the list on screen is the new group's).
    let measuredForGid: number | null = null;
    watch([deps.listKey, () => deps.profiles.value.length, deps.gid], () => {
        measureColumns();
    }, {flush: 'post'});

    // The metric columns live on their cells, not on the headings: a traffic
    // counter starting to count ("-" becomes "↑ 12 B / ↓ 3 B") widens the cell
    // past anything a heading-driven calibration has seen, and now that the
    // calibration folds the cells in (see measureColumns), a change in the
    // widest cell's text is the moment to re-run it. The signature is the
    // longest metric text of any row, each part in its own fixed format — so
    // a counter counting up inside one unit changes nothing, while the
    // arrival of data, a unit step or a cleared column each does. One
    // layout per step, none at rest.
    watch(deps.profiles, profiles => {
        const t = deps.tableRef.value;
        if (!t || !t.querySelector('tbody tr[data-pid]')) return;
        let sig = 0;
        for (const p of profiles) {
            // The two text columns count here as well: a subscription just imported has
            // hostnames longer than anything the last measurement saw, and the 地址 column
            // is the one that has to grow for them. Without this the shares stayed at the
            // width of whatever the list held when it was measured — which on a first run
            // is the placeholder, and every value then came out ellipsised.
            const len = trafficCell(p.up, p.down).length
                + speedCell(p.downSpeed).length + speedCell(p.upSpeed).length
                + (p.name?.length ?? 0) + (p.address?.length ?? 0);
            if (len > sig) sig = len;
        }
        if (measuredForGid !== deps.gid.value) {
            measuredForGid = deps.gid.value;
            metricSig.current = sig;
            measureColumns();
            return;
        }
        if (sig === metricSig.current) return;
        metricSig.current = sig;
        measureColumns();
    }, {flush: 'post', immediate: true});

    // The addresses are set in the system font (see --font-ui), so there is no face to
    // arrive after the first paint: the metrics measured here are the ones the list is
    // really drawn in, and the wait for a swap that this block used to do — one extra
    // measure when the bundled font landed — has nothing left to wait for.

    // The resize redraws; it does not measure. Measuring here means flipping the table to
    // `max-content` and reading nine header cells back, which lays the whole list out
    // twice — about thirteen milliseconds inside the handler, once for every frame of a
    // maximise, which is what made the window stutter as it opened. Nothing about the
    // columns depends on the window's width, only on the root font size, so the widths of
    // the last measurement are scaled by the ratio of the two sizes and written back; the
    // exact measurement is taken once the move has stopped, where it costs nothing an eye
    // or a frame can see.
    let frame = 0;
    let settle = 0;
    // The width the last write was made against. The observer reports every change of
    // its target's box, height included — and a column write can change a row's height
    // (a cell that starts wrapping), which came back as another "resize", rewrote the
    // widths, changed the height again... Each round also restarted the settle timer,
    // so the measurement kept being postponed: that is the pause the panel's opening
    // showed, with the columns sitting at their old shares while the loop ran.
    let lastWidth = -1;
    const onResize = (entries?: ResizeObserverEntry[]) => {
        if (entries && entries.length) {
            const w = Math.round(entries[entries.length - 1].contentRect.width);
            if (w === lastWidth) return;
            lastWidth = w;
        }
        if (!frame) {
            frame = requestAnimationFrame(() => {
                frame = 0;
                const nat = natural.current;
                const t = deps.tableRef.value;
                if (!nat || !t) return;
                const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || nat.fs;
                const k = nat.fs > 0 ? fs / nat.fs : 1;
                writeColumnWidths(nat.widths.map(w => w * k), containerWidth(t));
            });
        }
        // A width change alone needs no measurement: the frozen widths are divided
        // over the new width, and the arithmetic above is the whole answer. Only a
        // change of the root font size can move the natural widths, and that is the
        // one case the settle below waits for — it used to run after every resize,
        // which is what put a stop of a fifth of a second between the panel appearing
        // and the columns taking its width.
        const nat = natural.current;
        if (!nat) return;
        const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || nat.fs;
        if (Math.abs(fs - nat.fs) < 0.01) return;
        clearTimeout(settle);
        settle = window.setTimeout(measureColumns, RESIZE_SETTLE_MS);
    };
    let tableRo: ResizeObserver | null = null;
    // The box to watch is the scroller's, not the table's: once the columns have been
    // given fixed pixel widths (the too-narrow case), the table no longer follows its
    // container, so its own width stops changing while the space around it does — and
    // an observer on it would never hear about the panel that took a third of the
    // window. The scroller changes in every one of those cases.
    const watchBox = () => (deps.tableRef.value?.closest('.table-wrap') as HTMLElement | null) ?? deps.tableRef.value ?? null;
    // The window's own resize carries an event rather than observer entries; the
    // handler above reads entries, so the window is handed a version that has none.
    const onWindowResize = () => onResize();
    onMounted(() => {
        window.addEventListener('resize', onWindowResize);
        // The table's seat is watched as well as the window: the drawer seat
        // (settings/subscriptions), the connections panel and the log panel promise no
        // resize event of the window, yet they change the width the table has to live
        // in — an observer answers every such move with the same two-half response.
        tableRo = new ResizeObserver(onResize);
        const box = watchBox();
        if (box) tableRo.observe(box);
    });
    // The table is v-if'd by the table/grid switch, so switching views replaces
    // the element. The one-shot mount measurement never sees the new one and a
    // ResizeObserver does not report its old target's removal (checked in the
    // browser: removing an observed node fires no callback), so the new table
    // would sit in fixed layout with eleven equal columns. Re-bind and measure
    // whenever the ref becomes a different element.
    watch(() => deps.tableRef.value, el => {
        if (!el) return;
        tableRo?.disconnect();
        lastWidth = -1;
        tableRo?.observe((el.closest('.table-wrap') as HTMLElement | null) ?? el);
        measureColumns();
    }, {flush: 'post'});
    onBeforeUnmount(() => {
        window.removeEventListener('resize', onWindowResize);
        tableRo?.disconnect();
        if (frame) cancelAnimationFrame(frame);
        if (remeasureFrame) cancelAnimationFrame(remeasureFrame);
        clearTimeout(settle);
    });

    return {writeColumnWidths, measureColumns};
}
