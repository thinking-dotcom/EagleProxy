<script setup lang="ts">
// The card for the node this window is running. It stands in the right rail
// (see NavRail's .rd-hero), where the controls are, and it says three things:
// which node this is, how long it has been up, and what the tunnel is carrying
// right now.
//
// The rest of the tunnel is read elsewhere — the exit address on the status
// bar, the node's own row in the list — so the card stays short: in a 196px
// rail a card that carries everything is a card nobody reads.
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {main} from '../../wailsjs/go/models';
import {t} from '../i18n';
import {fmtRate} from '../lib/format';
import {PlayFilled, StopFilled} from '../lib/icons';

const props = defineProps<{
    profile: main.ProfileInfo | null;
    // The id the backend says is up, whether or not this window has the node's row yet:
    // the row arrives with the profile list, and the button used to sit on its square
    // until that list landed.
    runningId: number;
    running: boolean;
    busy: boolean;
    since: number;
    traffic: { up: number; down: number; upRate: number; downRate: number; count: number };
    // Bumped by the window on a language change: t() reads a module table, and
    // the card's props stop changing while the node is stopped, so without this
    // it kept speaking the language it was last drawn in.
    langTick: number;
}>();
const emit = defineEmits<{toggle: []}>();

const now = ref(Date.now());
let tick = 0;
onMounted(() => {
    tick = window.setInterval(() => {
        if (props.running && !document.hidden) now.value = Date.now();
    }, 1000);
});
onBeforeUnmount(() => window.clearInterval(tick));

const uptime = computed(() => {
    if (!props.running || !props.since) return '';
    const s = Math.max(0, Math.floor((now.value - props.since) / 1000));
    const p = (n: number) => String(n).padStart(2, '0');
    return s >= 3600 ? `${p(Math.floor(s / 3600))}:${p(Math.floor(s % 3600 / 60))}:${p(s % 60)}`
        : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
});

// The curve is the last minute, measured in time rather than in samples: the
// traffic loop's interval is a setting, so sixty samples are a minute only while
// it stays at the default second — at any other pace the drawn window silently
// stretched or shrank.
const HIST_MS = 60_000;
const downHist = ref<{t: number; v: number}[]>([]);
const downValues = computed(() => downHist.value.map(p => p.v));
watch(() => props.traffic, tv => {
    if (!props.running) return;
    const at = Date.now();
    downHist.value = [...downHist.value.filter(p => at - p.t < HIST_MS), {t: at, v: tv.downRate}];
});
watch([() => props.running, () => props.runningId], ([run]) => {
    downHist.value = [];
    if (run) now.value = Date.now();
});

// The curve: the shape of the last minute, drawn to its own scale so a quiet
// tunnel still shows its shape. The unit is the rates beside it.
const path = (values: number[], w: number, h: number, area = false) => {
    if (!values.length) return area ? `M0 ${h} L${w} ${h} L${w} ${h} Z` : `M0 ${h} L${w} ${h}`;
    const max = Math.max(1, ...values);
    const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, values.length - 1) * w).toFixed(1)} ${(h - v / max * (h - 6)).toFixed(1)}`).join(' ');
    return area ? `${d} L${w} ${h} L0 ${h} Z` : d;
};
const spark = computed(() => path(downValues.value, 116, 36));
const sparkArea = computed(() => path(downValues.value, 116, 36, true));

// The rate is a figure and its unit ("12.4 MB/s"). The unit recedes, so the
// two are separate spans.
const rateParts = (n: number) => {
    const s = fmtRate(n);
    const m = /^([\d.,]+)\s*(.*)$/.exec(s);
    return m ? {v: m[1], u: m[2]} : {v: s, u: ''};
};

// While the node runs, its button wears the node's 净度 instead of the square: the
// one figure about this line that the card has no row for, in the one place on the
// card that is always in the same spot. A node nobody has measured keeps the square
// — a "-" over a button is a mark that says nothing, and the button still has to
// look like the stop it is.
//
// The reading is kept on disk per node, because the figure lives in the profile list
// and that list is a round trip away: on a cold start — or in the second after a node
// is switched to — the row is not there yet, and the button sat on its square until
// the list arrived. The last number seen for a node is the number that node still has
// (净度 changes only when the sweep runs), so it is shown at once and corrected the
// moment the real row lands.
const PURITY_KEY = 'eagle-purity';
const readPurityCache = (): Record<string, number> => {
    try {
        const raw = window.localStorage.getItem(PURITY_KEY);
        const v = raw ? JSON.parse(raw) : {};
        return v && typeof v === 'object' ? v : {};
    } catch {
        return {};
    }
};
const rememberPurity = (id: number, value: number) => {
    try {
        const all = readPurityCache();
        if (value > 0) all[String(id)] = value;
        else delete all[String(id)];
        window.localStorage.setItem(PURITY_KEY, JSON.stringify(all));
    } catch { /* private mode: the cache simply does not exist this run */ }
};

const purityCache = ref(readPurityCache());
watch(() => props.profile, p => {
    if (!p) return;
    const key = String(p.id);
    if (p.purity > 0) {
        if (purityCache.value[key] === p.purity) return;
        purityCache.value = {...purityCache.value, [key]: p.purity};
        rememberPurity(p.id, p.purity);
    } else if (key in purityCache.value) {
        const next = {...purityCache.value};
        delete next[key];
        purityCache.value = next;
        rememberPurity(p.id, 0);
    }
}, {immediate: true});

const purity = computed(() => {
    if (!props.running) return 0;
    if (props.profile && props.profile.id === props.runningId) {
        return props.profile.purity > 0 ? props.profile.purity : 0;
    }
    return props.runningId > 0 ? (purityCache.value[String(props.runningId)] ?? 0) : 0;
});
const purityTone = computed(() => {
    const v = purity.value;
    if (v >= 95) return 'pu-1';
    if (v >= 80) return 'pu-2';
    if (v >= 65) return 'pu-3';
    if (v >= 50) return 'pu-4';
    if (v >= 35) return 'pu-5';
    return 'pu-6';
});
</script>

<template>
    <section class="hero-card" :class="{live: running}">
        <!-- Running: the button carries the node's 净度 (its colour is the same band
             the table's column wears); a node nobody has measured keeps the stop
             square, and a stopped node keeps the play arrow. -->
        <button class="hero-toggle" :disabled="busy" :title="t(running ? 'btn.stop' : 'btn.start')"
                :aria-label="t(running ? 'btn.stop' : 'btn.start')" @click="emit('toggle')">
            <span v-if="purity" class="hero-purity" :class="purityTone">{{ purity }}</span>
            <StopFilled v-else-if="running" class="ic"/>
            <PlayFilled v-else class="ic"/>
        </button>
        <div class="hero-body">
            <div class="hero-line">
                <span class="hero-name">{{ profile?.name || (running ? '—' : t('rd.noNode')) }}</span>
            </div>
            <div class="hero-sub">
                <span class="hero-state"><i/>{{ running ? `${t('rd.running')} · ${uptime}` : t('rd.idle') }}</span>
            </div>
        </div>
        <!-- What the tunnel is carrying: the two rates and the curve of the
            last minute. The curve is drawn to its own scale, so a quiet
            tunnel still shows its shape. The two rates are a two-row table —
            the direction on the left, the figure flush right — so the two
            numbers line up down one edge instead of floating under two arrows. -->
        <div class="hero-metrics" :title="t('status.rateHint')">
            <div class="hero-rates">
                <div class="down"><span class="hero-rate-k">{{ t('rd.down') }}</span><b>{{ rateParts(traffic.downRate).v }}</b><small v-if="rateParts(traffic.downRate).u">{{ rateParts(traffic.downRate).u }}</small></div>
                <div class="up"><span class="hero-rate-k">{{ t('rd.up') }}</span><b>{{ rateParts(traffic.upRate).v }}</b><small v-if="rateParts(traffic.upRate).u">{{ rateParts(traffic.upRate).u }}</small></div>
            </div>
            <svg class="hero-spark" viewBox="0 0 116 36" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                    <linearGradient id="heroSparkFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="var(--green)" stop-opacity=".34"/>
                        <stop offset="100%" stop-color="var(--green)" stop-opacity="0"/>
                    </linearGradient>
                </defs>
                <path :d="sparkArea" fill="url(#heroSparkFill)"/>
                <path :d="spark" fill="none" stroke="var(--green)" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
        </div>
    </section>
</template>
