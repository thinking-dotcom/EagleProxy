<script setup lang="ts">
// The traffic statistics: the bytes of the last day, hour by hour, split by
// the route they took — straight out ("direct") or through a node ("proxy").
//
// The hours come from the backend as a JSON string (see GetTrafficStats in
// app_traffic_stats.go). What is drawn here is the last 24 of them, with the
// empty hours filled in: an hour with no traffic is a bar of zero, not a
// missing one.
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import * as API from '../../wailsjs/go/main/App';
import {t} from '../i18n';
import {fmtBytes} from '../lib/format';

type Hour = {hour: string; direct: number; proxy: number};

const hours = ref<Hour[]>([]);
let timer = 0;
let alive = true;

const open = ref(false);

async function load() {
    try {
        const list = JSON.parse((await API.GetTrafficStats()) || '[]') as Hour[];
        if (alive) hours.value = Array.isArray(list) ? list : [];
    } catch {
        // The backend is not answering: the chart keeps the hours it had.
    }
}

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}`;

const series = computed(() => {
    const map = new Map(hours.value.map(h => [h.hour, h]));
    const now = new Date();
    now.setMinutes(0, 0, 0);
    const out: {key: string; hour: number; direct: number; proxy: number}[] = [];
    for (let i = 23; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 3600_000);
        const key = keyOf(d);
        const h = map.get(key);
        out.push({key, hour: d.getHours(), direct: Math.max(0, h?.direct ?? 0), proxy: Math.max(0, h?.proxy ?? 0)});
    }
    return out;
});

const peak = computed(() => Math.max(1, ...series.value.map(s => s.direct + s.proxy)));

const today = computed(() => {
    const prefix = keyOf(new Date()).slice(0, 10);
    let direct = 0, proxy = 0;
    for (const s of series.value) {
        if (!s.key.startsWith(prefix)) continue;
        direct += s.direct;
        proxy += s.proxy;
    }
    return {direct, proxy};
});

const barPcts = (direct: number, proxy: number): {direct: number; proxy: number} => {
    let d = direct <= 0 ? 0 : Math.max(3, (direct / peak.value) * 100);
    let p = proxy <= 0 ? 0 : Math.max(3, (proxy / peak.value) * 100);
    const sum = d + p;
    if (sum > 100) {
        const excess = sum - 100;
        if (d >= p) d = Math.max(3, d - excess);
        else p = Math.max(3, p - excess);
    }
    return {direct: d, proxy: p};
};

watch(open, isOpen => {
    if (isOpen) void load();
});

onMounted(() => {
    timer = window.setInterval(() => {
        if (open.value && !document.hidden) void load();
    }, 20000);
});
onBeforeUnmount(() => {
    alive = false;
    window.clearInterval(timer);
});
</script>

<template>
    <section class="ts-panel">
        <header class="ts-head">
            <button class="ts-toggle" type="button" :aria-expanded="open"
                    @click="open = !open">
                <span class="ts-title">{{ t('ts.title') }}</span>
                <span class="ts-today">{{ t('ts.today') }}</span>
                <i class="ts-caret"/>
            </button>
        </header>
        <template v-if="open">
            <div class="ts-chart">
                <div v-for="s in series" :key="s.key" class="ts-bar"
                     :title="`${pad(s.hour)}:00 · ${t('ts.direct')} ${fmtBytes(s.direct)} · ${t('ts.proxy')} ${fmtBytes(s.proxy)}`">
                    <div class="ts-seg ts-proxy" :style="{height: barPcts(s.direct, s.proxy).proxy + '%'}"/>
                    <div class="ts-seg ts-direct" :style="{height: barPcts(s.direct, s.proxy).direct + '%'}"/>
                </div>
            </div>
            <!-- 刻度去掉了：06 / 12 / 18 / 00 在这一栏里既读不清，也不影响读这张图
                 —— 柱子说的是"这一天怎么走的"，具体哪一小时由柱子的 title 回答。 -->
            <!-- 两个方向各一行，像一张两行的表：记号、名字在左，读数在右对齐。 -->
            <footer class="ts-foot">
                <span class="ts-foot-item">
                    <i class="ts-dot ts-direct"/><em>{{ t('ts.direct') }}</em><b>{{ fmtBytes(today.direct) }}</b>
                </span>
                <span class="ts-foot-item">
                    <i class="ts-dot ts-proxy"/><em>{{ t('ts.proxy') }}</em><b>{{ fmtBytes(today.proxy) }}</b>
                </span>
            </footer>
        </template>
    </section>
</template>
