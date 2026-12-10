<script setup lang="ts">
// The side panel: one window that three things share.
//
// The connections are what it was built for — the list of what is moving right
// now, read while the node list beside it is being worked on. The theme picker
// and the notifications moved into it as well: they were two dropdowns hanging
// off the title bar, each a window of its own that covered a corner of the
// screen and took a press away from everything under it. One panel with three
// views gives them the same ground and the same rules, and the reader gets one
// thing to open rather than three.
//
// The theme is worn live as the pointer crosses the cards — the point of a
// palette is to be seen, and a list of names says nothing about what a theme
// looks like. Leaving the cards puts the theme that was on back.
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import * as API from "../../wailsjs/go/main/App";
import {t} from "../i18n";
import {tip} from "../tips";
import {errText} from "../lib/shared";
import {fmtBytes} from "../lib/format";
import {LIGHT_THEMES, readCustomPalette, THEME_CARDS} from "../lib/theme";
import {CellphoneFilled, CloseFilled} from '../lib/icons';
import ExitInfo from './ExitInfo.vue';
import LanShare from './LanShare.vue';

const props = defineProps<{
    // Which of the views is on screen.
    view: 'conn' | 'exit' | 'lan' | 'theme' | 'notif';
    // The theme in force, so the card that owns it can say so.
    theme: string;
    // What the window has said, newest first.
    notices: {id: number; text: string; kind: string; at: string; full: string}[];
    // The address at the tunnel's other end. It used to have a card of its own over
    // the status bar; the connections view is where the two halves of a route belong.
    exitIp: Record<string, string> | null;
    // "ip:port" while LAN sharing is on — the same reading the status bar shows.
    // Empty while sharing is off; the page then has nothing to hand out.
    lanEndpoint: string;
    // What an empty page should say: "not yet" while the thing it reads is on,
    // "not at all" once it is off. Without these the exit page called a node
    // that was merely slow to answer "no node selected".
    nodeOn: boolean;
    lanOn: boolean;
    langTick: number;
}>();

const emit = defineEmits<{
    // Escape and a press outside still put the window away: its head is the tabs
    // now, with no close button, but the two gestures every other list answers to
    // are what closes it.
    close: [];
    notify: [t: string, k?: 'ok' | 'err'];
    // Another view of this same window.
    view: [v: 'conn' | 'exit' | 'lan' | 'theme' | 'notif'];
    // The theme to wear for now — the pointer is over its card.
    preview: [id: string];
    // The theme to keep.
    pickTheme: [id: string];
    // The reader wants the log behind the notices.
    openLog: [];
    // The collapsed exit card wants a full reading; App.vue owns the counter.
    needDetail: [];
}>();

// The views, in the order the tabs show them. The exit address and the LAN guide
// are pages of their own now: both used to be cards floating over the status bar,
// each opened by the corner of the bar it was about — one window answers for the
// route and for what hangs off it.
const VIEWS: {id: 'conn' | 'exit' | 'lan' | 'theme' | 'notif'; label: string}[] = [
    {id: 'conn', label: 'rd.conns'},
    {id: 'exit', label: 'ip.info'},
    {id: 'lan', label: 'lan.title'},
    {id: 'theme', label: 'rd.theme'},
    {id: 'notif', label: 'rd.notif'},
];
const titleOf = computed(() => VIEWS.find(v => v.id === props.view)?.label ?? 'rd.conns');

const data = ref<any>(null);
const err = ref('');
// The startup card's "连接统计" (conn_stat) is what decides whether this panel
// is figures as well as a list: off, the per-connection ↑/↓ and the footer's
// upload/download totals stand down and only the destinations remain. True
// whenever the settings cannot be read, so the panel never turns blank by
// accident.
const showStat = ref(true);

// One poll in flight at a time. The interval does not wait for the previous load, and
// a Clash API with a long connection table answers slower than 1.5s: the polls queued
// up, their answers arrived out of order, and the list went backwards — rows for
// connections closed a second earlier reappearing under the newest snapshot.
let busy = false;
let alive = true;
let pendingRefresh = false;

const load = async (force = false) => {
    if (busy) {
        if (force) pendingRefresh = true;
        return;
    }
    busy = true;
    try {
        try {
            const res = await API.GetConnections();
            if (!alive) return;
            data.value = res;
            err.value = '';
        } catch (e) {
            if (!alive) return;
            err.value = errText(e);
            data.value = null;
        }
        try {
            const s: any = await API.GetSettings();
            if (!alive) return;
            showStat.value = !!s?.conn_stat;
        } catch { /* keep the last answer */ }
    } finally {
        busy = false;
        if (alive && pendingRefresh) {
            pendingRefresh = false;
            void load();
        }
    }
};

let interval = 0;
const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.modal-mask')) return;
    e.stopImmediatePropagation();
    emit('close');
};

const onDocDown = (e: PointerEvent) => {
    const el = e.target as HTMLElement | null;
    if (!el) return;
    if (el.closest('.conn-panel, .appnav-conns, .panel-toggle, .lan-toggle, .node-ip, .lan-ip, .modal-mask')) return;
    emit('close');
};

onMounted(() => {
    if (props.view === 'conn') void load();
    interval = window.setInterval(() => {
        if (!document.hidden && props.view === 'conn') void load();
    }, 1500);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDocDown, true);
});
onBeforeUnmount(() => {
    alive = false;
    window.clearInterval(interval);
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDocDown, true);
    if (previewFrom.value !== null) emit('preview', previewFrom.value);
});
watch(() => props.view, v => { if (v === 'conn') void load(); });

const closeConn = async (id: string) => {
    try {
        await API.CloseConnection(id);
        await load(true);
    } catch (e) {
        emit('notify', errText(e), 'err');
    }
};

const conns = computed<any[]>(() => data.value?.connections ?? []);

// The render cap. A busy node can hold thousands of live connections, and the
// list re-lays all of them out every poll — that, not the fetch, is what makes
// the panel expensive to keep open. The footer's count still names the real
// total; the tail becomes one summary line instead of thousands of rows.
const CONN_RENDER_CAP = 500;
const shownConns = computed<any[]>(() => conns.value.slice(0, CONN_RENDER_CAP));
const hiddenConns = computed(() => Math.max(0, conns.value.length - shownConns.value.length));

const targetOf = (c: any) => {
    const rawHost = String(c.metadata?.host || c.metadata?.destinationIP || '');
    const host = rawHost.includes(':') && !rawHost.startsWith('[') ? `[${rawHost}]` : rawHost;
    const port = c.metadata?.destinationPort;
    return port ? `${host}:${port}` : host;
};
const chainOf = (c: any) => Array.isArray(c.chains) ? c.chains.join(' ← ') : '';

// A connection born on another machine: the source address is what the inbound
// saw, and every local path — the system proxy's dials, the TUN front-end's
// forwards — carries 127.0.0.1. Anything else dialed in from outside, which is
// the phone the Wi-Fi icon's badge is counting; the tooltip names the device.
const isLan = (c: any) => {
    const ip: string = c.metadata?.sourceIP ?? '';
    return ip !== '' && ip !== '127.0.0.1' && ip !== '::1' && ip !== '::ffff:127.0.0.1';
};

// The live preview of the themes: the pointer crossing the cards wears each one
// as it passes. The theme that was on is remembered once, so leaving the cards
// puts it back — a preview is not a choice, and the reader who only looked
// around must find the window as they left it.
const previewFrom = ref<string | null>(null);
// The reader's own slot is only a card once a palette exists behind it: without
// one the card painted the worn theme, and picking it fell through to the bare
// root colours, with nothing left in the window to create a palette.
const themeCards = computed(() => THEME_CARDS.filter(th => th.id !== 'custom' || !!readCustomPalette()));
// 自定义卡的色板：这张卡身上写的是 data-theme="custom"，而 CSS 里没有这一条规则，
// 色块只能从 var(--bg-2) 等取值——正穿着自定义主题时它们来自 :root 的内联变量，其余
// 时候拿到的是根兜底的旧黑盘，于是这张卡静息时看起来像深色而不是读者自己的配色。
// 把存着的那套直接贴到这张卡上，它就和别的卡一样说实话。
const customPalette = readCustomPalette();
const customCardStyle = customPalette
    ? {
        '--bg-2': customPalette['--bg-2'],
        '--bg-3': customPalette['--bg-3'],
        '--accent': customPalette['--accent'],
        '--green': customPalette['--green'],
        '--text-dim': customPalette['--text-dim'],
    }
    : undefined;
const enterTheme = (id: string) => {
    if (previewFrom.value === null) previewFrom.value = props.theme;
    emit('preview', id);
};
const leaveThemes = () => {
    if (previewFrom.value === null) return;
    emit('preview', previewFrom.value);
    previewFrom.value = null;
};
// The pointer is not the only way in: a card can be focused, and Tab can leave it
// without ever crossing the grid with the mouse. Focus moving to another card is
// still a preview, so it is not a leave.
const onThemeFocusOut = (e: FocusEvent) => {
    const next = e.relatedTarget as HTMLElement | null;
    if (next?.closest?.('.theme-card')) return;
    leaveThemes();
};
// Switching views takes the grid away with v-if — no mouseleave, no focusout on
// a grid that is gone — so the preview has to be given back here as well.
watch(() => props.view, v => {
    if (v !== 'theme') leaveThemes();
});
// A click is a choice: the theme stays whatever the pointer does next, and the
// window has done its job — a picked theme is worn behind it, so the list it was
// covering is what the reader wants to look at next. Closing here rather than in
// App.vue keeps the two in one place: the same press that decides, dismisses.
const pickTheme = (id: string) => {
    previewFrom.value = null;
    emit('pickTheme', id);
    emit('close');
};
</script>

<template>
    <!-- The panel, docked down the window's left side: the list of what is moving
         right now, the themes, and what the window has said — one window, three
         views. Nothing behind it is dimmed and nothing behind it is blocked,
         and it comes and goes without a motion. -->
    <aside class="conn-panel" role="dialog" :aria-label="t(titleOf)">
        <!-- The title bar is the three views themselves: they are this window's
             three pages, so the names of the pages are the name of the window.
             The pages are told apart by the table's own column separator — the
             same hairline, the same lightness — so the bar and the table under
             it read as one drawing. -->
        <!-- 顶上一行就是这扇窗的页签，没有单独的关闭键：它和功能栏、标题栏上
             那几扇门一样，是同一条开关的两端——再按一次进来的那扇门就收起。 -->
        <div class="conn-panel-head conn-tabs" role="tablist">
            <button v-for="v in VIEWS" :key="v.id" class="conn-tab" role="tab"
                    :class="{on: view === v.id}" :aria-selected="view === v.id"
                    @click="emit('view', v.id)">
                {{ t(v.label) }}
                <span v-if="v.id === 'notif' && notices.length" class="conn-tab-badge">{{ notices.length }}</span>
            </button>
        </div>

        <!-- 实时连接 -->
        <template v-if="view === 'conn'">
            <div v-if="err" class="errline">{{ err }}</div>
            <!-- One entry per connection, on two lines: the destination above, the
                 account figures below. This used to be a six-column table with fixed
                 widths — 300px for the target plus 500px of fixed columns — which is
                 why the dialog had to be 860px wide, and it is now a column of its
                 own down the window's left side. A table cannot be narrow and keep
                 its columns; stacking the figures under the address can, and it is
                 the arrangement the subscription cards already use.

                 It also removes the reason the header was a second table: the columns
                 were the thing that had to stay aligned between the header and the
                 body, and there are no columns left to misalign. -->
            <div class="conn-list">
                <div class="conn-row" v-for="c in shownConns" :key="c.id">
                    <div class="conn-row-head">
                        <!-- The phone marks whose traffic this row is: a connection
                            whose source is another machine on the network, not this
                            one. The device's own address is in the tooltip, where
                            the reader can check it against the phone's settings. -->
                        <span v-if="isLan(c)" class="conn-lan-tag"
                              :title="t('conn.lanSrc', c.metadata?.sourceIP)">
                            <CellphoneFilled class="ic"/>
                        </span>
                        <span class="addr" :title="targetOf(c)">{{ targetOf(c) }}</span>
                        <button class="btn tiny danger" :title="t('btn.close')"
                                @click="closeConn(c.id)">
                            <CloseFilled class="ic"/>{{ t('btn.close') }}
                        </button>
                    </div>
                    <div class="conn-row-figures">
                        <span>{{ [c.metadata?.network, c.metadata?.type].filter(Boolean).join('/') || '-' }}</span>
                        <template v-if="showStat">
                          <span class="dim fig-bytes">↑ {{ fmtBytes(c.upload) }}</span>
                          <span class="dim fig-bytes">↓ {{ fmtBytes(c.download) }}</span>
                        </template>
                        <!-- The chain keeps its full value in the tooltip: a
                             multi-hop chain is the one field here with no
                             bound on its length, so it is the one that gives
                             up its width rather than its text. -->
                        <span v-if="chainOf(c)" class="dim" :title="chainOf(c)">{{ chainOf(c) }}</span>
                    </div>
                </div>
                <div v-if="!err && data === null" class="conn-empty">{{ t('common.loading') }}</div>
                <div v-else-if="!err && conns.length === 0" class="conn-empty">{{ t('conn.empty') }}</div>
                <div v-else-if="!err && hiddenConns > 0" class="conn-empty dim">{{ t('conn.more', hiddenConns) }}</div>
            </div>
            <!-- The totals and the refresh, at the panel's foot: what is left is
                 read at a glance, and the run of it is the one thing worth
                 repeating on demand. -->
            <div v-if="!err && data !== null" class="conn-foot">
                <div class="conn-total dim">
                    <template v-if="showStat">{{ t('traffic.upDown', fmtBytes(data?.uploadTotal ?? 0), fmtBytes(data?.downloadTotal ?? 0)) }} · </template>{{ t('conn.total', conns.length) }}
                </div>
                <button class="btn" @click="load(true)">{{ t('btn.refresh') }}</button>
            </div>
        </template>

        <template v-else-if="view === 'exit'">
            <ExitInfo v-if="exitIp" expanded :exit-ip="exitIp" :lang-tick="langTick"
                      @copied="ok => emit('notify', tip(ok ? 'copied' : 'log.copyFailed'), ok ? 'ok' : 'err')"
                      @need-detail="emit('needDetail')"/>
            <div v-else class="conn-empty">{{ nodeOn ? t('rd.noIp') : t('rd.noNode') }}</div>
        </template>

        <template v-else-if="view === 'lan'">
            <LanShare v-if="lanEndpoint" :endpoint="lanEndpoint" :lang-tick="langTick"
                      @copied="ok => emit('notify', tip(ok ? 'copied' : 'log.copyFailed'), ok ? 'ok' : 'err')"/>
            <div v-else class="conn-empty">{{ lanOn ? t('lan.msg.noAddr') : t('lan.msg.off') }}</div>
        </template>

        <!-- 主题：每张卡一套配色，指针划过即换上。 -->
        <template v-else-if="view === 'theme'">
            <div class="theme-grid" @mouseleave="leaveThemes" @focusout="onThemeFocusOut">
                <button v-for="th in themeCards" :key="th.id" class="theme-card"
                        :data-theme="th.id"
                        :data-variant="LIGHT_THEMES.has(th.id) ? 'light' : undefined"
                        :style="th.id === 'custom' ? customCardStyle : undefined"
                        :class="{on: theme === th.id}"
                        :aria-pressed="theme === th.id"
                        @mouseenter="enterTheme(th.id)" @focus="enterTheme(th.id)"
                        @click="pickTheme(th.id)">
                    <span class="theme-swatch">
                        <i class="sw-bg"/><i class="sw-accent"/><i class="sw-green"/>
                    </span>
                    <span class="theme-name">{{ t(th.label) }}</span>
                </button>
            </div>
        </template>

        <!-- 通知：窗口说过的话，一条一张卡。 -->
        <template v-else>
            <div class="notif-list">
                <!-- 卡片只写一句话（见 App.vue 的 brief），原文在悬停提示里：压成
                     一行的目的是扫读，不是把后半句丢掉。 -->
                <button v-for="n in notices" :key="n.id" class="notif-card"
                        :class="n.kind" :title="n.full" @click="emit('openLog')">
                    <span class="notif-at mono">{{ n.at }}</span>
                    <span class="notif-text">{{ n.text }}</span>
                </button>
                <div v-if="!notices.length" class="conn-empty">{{ t('notif.empty') }}</div>
            </div>
        </template>
    </aside>
</template>
