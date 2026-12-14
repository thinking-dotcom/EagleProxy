<script setup lang="ts">
// The traffic statistics: the bytes of the last day, hour by hour, split by
// the route they took — straight out ("direct") or through a node ("proxy").
//
// The hours come from the backend as a JSON string (see GetTrafficStats in
// app_traffic_stats.go). What is drawn here is the last 24 of them, with the
// empty hours filled in: an hour with no traffic is a bar of zero, not a
// missing one.
import {computed, onBeforeUnmount, onMounted, ref} from 'vue';
import * as API from '../../wailsjs/go/main/App';
import {t} from '../i18n';
import {fmtBytes} from '../lib/format';

type Hour = {hour: string; direct: number; proxy: number};

// The attribute in the template keeps the label repaint tied to a language change
// rather than to the next 20-second poll.
defineProps<{langTick: number}>();

const hours = ref<Hour[]>([]);
// True when the last load failed: with no hours yet the chart otherwise draws
// 24 zero bars and the footer prints 0 B, which is indistinguishable from an
// honest "no traffic". The footer shows a dash in that state instead.
const failed = ref(false);
let timer = 0;
let alive = true;

// 柱图常驻，不再折叠：标题行（“流量统计 / 今日”）省下来给柱子，这一段
// 只占三行——柱、直连、代理。数据挂载时取一次，之后每 20 秒刷新。

async function load() {
    try {
        const list = JSON.parse((await API.GetTrafficStats()) || '[]') as Hour[];
        if (alive) {
            hours.value = Array.isArray(list) ? list : [];
            failed.value = false;
        }
    } catch {
        // The backend is not answering: the chart keeps the hours it had, and
        // the footer says the reading is unavailable rather than 0 B.
        if (alive) failed.value = true;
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
        // Stepped on the wall clock rather than by 3 600 000 ms: on the hour a DST
        // change repeats, a fixed step lands on the same hour twice, and the two bars
        // then share a key while today's total counts that hour twice.
        const d = new Date(now);
        d.setHours(d.getHours() - i);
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

onMounted(() => {
    void load();
    timer = window.setInterval(() => {
        if (!document.hidden) void load();
    }, 20000);
});
onBeforeUnmount(() => {
    alive = false;
    window.clearInterval(timer);
});
</script>

<template>
    <section class="ts-panel" :data-lang-tick="langTick">
        <div class="ts-chart">
            <!-- 最后一根柱是当前小时：淡色竖槽标出"现在"，读数才知道哪根是活的。 -->
            <div v-for="(s, i) in series" :key="s.key" class="ts-bar" :class="{'is-now': i === series.length - 1}"
                 :title="`${pad(s.hour)}:00 · ${t('ts.direct')} ${fmtBytes(s.direct)} · ${t('ts.proxy')} ${fmtBytes(s.proxy)}`">
                <div class="ts-seg ts-proxy" :style="{height: barPcts(s.direct, s.proxy).proxy + '%'}"/>
                <div class="ts-seg ts-direct" :style="{height: barPcts(s.direct, s.proxy).direct + '%'}"/>
            </div>
        </div>
        <!-- 刻度去掉了：06 / 12 / 18 / 00 在这一栏里既读不清，也不影响读这张图
             —— 柱子说的是"这一天怎么走的"，具体哪一小时由柱子的 title 回答。 -->
        <!-- 两个方向并排一行：记号、名字在左，读数在右对齐。 -->
        <footer class="ts-foot">
            <span class="ts-foot-item">
                <i class="ts-dot ts-direct"/><em>{{ t('ts.direct') }}</em>
                <b :title="failed ? t('metrics.unavailable') : undefined">{{ failed ? '—' : fmtBytes(today.direct) }}</b>
            </span>
            <span class="ts-foot-item">
                <i class="ts-dot ts-proxy"/><em>{{ t('ts.proxy') }}</em>
                <b :title="failed ? t('metrics.unavailable') : undefined">{{ failed ? '—' : fmtBytes(today.proxy) }}</b>
            </span>
        </footer>
    </section>
</template>
