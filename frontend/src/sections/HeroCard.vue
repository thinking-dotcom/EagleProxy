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

// 五色风车：启停键的记号。停止时静止，运行时旋转（见 13-redesign 的
// .hero-card.live .hero-pinwheel）。五片同一种形状，隔 72° 摆一片；
// 每片一条直边从圆心向上、一条弧线兜回，叠起来才是风车的风帆。
const pinwheelColors = ['#ff5a5f', '#ffb020', '#2ec27e', '#3d9bff', '#a56bff'];
const PINWHEEL_BLADE = 'M24 24 L24 4 C34 6 40 14 39 25 C34 21 28 21 24 24 Z';

// 节点名一行到底：放不下时用跑马灯来回滚（见 13-redesign 的 heroNameMarquee）。
// 滚动距离取「文字宽 − 容器宽」，名字短、放得下时不动，长句才滚；速度固定在
// 每秒十二三像素，长名字也不至于唰地一下过去。
const nameWrap = ref<HTMLElement | null>(null);
const nameMarquee = ref(false);
const nameShift = ref(0);
const nameDur = ref(8);
let nameRO: ResizeObserver | null = null;
let nameTimer = 0;

const measureName = () => {
    const wrap = nameWrap.value;
    const text = wrap?.firstElementChild as HTMLElement | null;
    if (!wrap || !text) return;
    const over = Math.max(0, text.scrollWidth - wrap.clientWidth);
    nameShift.value = over;
    nameMarquee.value = over > 1;
    nameDur.value = Math.max(6, Math.min(20, over / 12));
};
// 名字、字体、栏宽都不是同一帧里定下来的：等一拍再量，避免量到旧宽度。
const queueMeasure = () => {
    window.clearTimeout(nameTimer);
    nameTimer = window.setTimeout(measureName, 60);
};
const nameStyle = computed(() => nameMarquee.value ? {
    '--hero-name-shift': `${nameShift.value}px`,
    '--hero-name-dur': `${nameDur.value}s`,
} : undefined);
watch(() => props.profile?.name, queueMeasure, {flush: 'post'});

const now = ref(Date.now());
let tick = 0;
onMounted(() => {
    tick = window.setInterval(() => {
        if (props.running && !document.hidden) now.value = Date.now();
    }, 1000);
    nameRO = new ResizeObserver(queueMeasure);
    if (nameWrap.value) nameRO.observe(nameWrap.value);
    document.fonts?.ready.then(queueMeasure).catch(() => {});
    queueMeasure();
});
onBeforeUnmount(() => {
    window.clearInterval(tick);
    window.clearTimeout(nameTimer);
    nameRO?.disconnect();
});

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
const upHist = ref<{t: number; v: number}[]>([]);
const downValues = computed(() => downHist.value.map(p => p.v));
const upValues = computed(() => upHist.value.map(p => p.v));
watch(() => props.traffic, tv => {
    if (!props.running) return;
    const at = Date.now();
    downHist.value = [...downHist.value.filter(p => at - p.t < HIST_MS), {t: at, v: tv.downRate}];
    upHist.value = [...upHist.value.filter(p => at - p.t < HIST_MS), {t: at, v: tv.upRate}];
});
watch([() => props.running, () => props.runningId], ([run]) => {
    downHist.value = [];
    upHist.value = [];
    if (run) now.value = Date.now();
});

// The curve: the shape of the last minute, drawn to its own scale so a quiet
// tunnel still shows its shape. The unit is the rates beside it.
//
// 采样之间画成圆滑的曲线而不是折线：一秒一个点，直连起来就是一根根尖刺，
// 读者的眼睛会去数刺，而不是读这一分钟的走势。控制点沿前后两点的方向伸出，
// 再夹回画布内，峰不会被抹平，也不会鼓到框外。
const path = (values: number[], w: number, h: number, area = false) => {
    if (!values.length) return area ? `M0 ${h} L${w} ${h} L${w} ${h} Z` : `M0 ${h} L${w} ${h}`;
    const max = Math.max(1, ...values);
    const pts = values.map((v, i) => ({
        x: i / Math.max(1, values.length - 1) * w,
        y: h - v / max * (h - 6),
    }));
    const clampY = (y: number) => Math.max(0, Math.min(h, y));
    const f = (n: number) => n.toFixed(1);
    let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
        const t = 0.16;
        const c1x = p1.x + (p2.x - p0.x) * t;
        const c1y = clampY(p1.y + (p2.y - p0.y) * t);
        const c2x = p2.x - (p3.x - p1.x) * t;
        const c2y = clampY(p2.y - (p3.y - p1.y) * t);
        d += ` C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2.x)} ${f(p2.y)}`;
    }
    return area ? `${d} L${w} ${h} L0 ${h} Z` : d;
};
const spark = computed(() => path(downValues.value, 116, 36));
const sparkArea = computed(() => path(downValues.value, 116, 36, true));
const sparkUp = computed(() => path(upValues.value, 116, 36));
const sparkUpArea = computed(() => path(upValues.value, 116, 36, true));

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
        <!-- Running: the pinwheel turns; stopped, it stands still. The 净度 figure,
             when there is one, rides the still centre hub while the blades turn
             behind it. -->
        <button class="hero-toggle" :disabled="busy" :title="t(running ? 'btn.stop' : 'btn.start')"
                :aria-label="t(running ? 'btn.stop' : 'btn.start')" @click="emit('toggle')">
            <span class="hero-pinwheel" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                    <path v-for="(color, i) in pinwheelColors" :key="i" :d="PINWHEEL_BLADE" :fill="color"
                          :transform="`rotate(${i * 72} 24 24)`"/>
                    <circle class="hero-pinwheel-hub" cx="24" cy="24" r="3.6"/>
                </svg>
            </span>
            <span v-if="purity" class="hero-purity" :class="purityTone">{{ purity }}</span>
        </button>
        <div class="hero-body">
            <div class="hero-line">
                <span ref="nameWrap" class="hero-name" :title="profile?.name || undefined">
                    <span class="hero-name-text" :class="{marquee: nameMarquee}" :style="nameStyle">{{ profile?.name || (running ? '—' : t('rd.noNode')) }}</span>
                </span>
            </div>
            <div class="hero-sub">
                <span class="hero-state"><i/>{{ running ? `${t('rd.running')} · ${uptime}` : t('rd.idle') }}</span>
            </div>
        </div>
        <!-- What the tunnel is carrying: the two rates and, below them, one
            curve each — 下行绿、上行蓝，方向与读数同一套颜色。两张图上下
            叠着各占一半，合上柱图正好是卡片里的三个图形。 -->
        <div class="hero-metrics" :title="t('status.rateHint')">
            <div class="hero-rates">
                <div class="down"><span class="hero-rate-k">{{ t('rd.down') }}</span><b>{{ rateParts(traffic.downRate).v }}</b><small v-if="rateParts(traffic.downRate).u">{{ rateParts(traffic.downRate).u }}</small></div>
                <div class="up"><span class="hero-rate-k">{{ t('rd.up') }}</span><b>{{ rateParts(traffic.upRate).v }}</b><small v-if="rateParts(traffic.upRate).u">{{ rateParts(traffic.upRate).u }}</small></div>
            </div>
            <div class="hero-graphs">
                <svg class="hero-spark down" viewBox="0 0 116 36" preserveAspectRatio="none" aria-hidden="true">
                    <defs>
                        <linearGradient id="heroSparkFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="var(--green)" stop-opacity=".34"/>
                            <stop offset="100%" stop-color="var(--green)" stop-opacity="0"/>
                        </linearGradient>
                    </defs>
                    <path :d="sparkArea" fill="url(#heroSparkFill)"/>
                    <!-- 非等比缩放会把 1.6 的描边在纵向拉成两三像素的粗线；
                         non-scaling-stroke 让线宽留在屏幕像素上，粗细不随卡片高度变。 -->
                    <path :d="spark" fill="none" stroke="var(--green)" stroke-width="1.2"
                          stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
                </svg>
                <svg class="hero-spark up" viewBox="0 0 116 36" preserveAspectRatio="none" aria-hidden="true">
                    <defs>
                        <linearGradient id="heroSparkUpFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="var(--accent)" stop-opacity=".28"/>
                            <stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>
                        </linearGradient>
                    </defs>
                    <path :d="sparkUpArea" fill="url(#heroSparkUpFill)"/>
                    <path :d="sparkUp" fill="none" stroke="var(--accent)" stroke-width="1.2"
                          stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
                </svg>
            </div>
        </div>
    </section>
</template>
