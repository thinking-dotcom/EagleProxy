<script setup lang="ts">
import {type Ref, onBeforeUnmount, ref} from 'vue';
import {t} from '../i18n';
import TrafficStats from './TrafficStats.vue';
import {EarthFilled, ShieldFilled, Layout4Filled, TerminalBoxFilled, PluginFilled,
    Settings3Filled, InformationFilled} from '../lib/icons';

const props = defineProps<{
    spMode: { vpn: boolean; systemProxy: boolean };
    spBusy: 'vpn' | 'systemProxy' | null;
    hasGroups: boolean;
    subsDrop: boolean;
    showLogs: boolean;
    connOpen: boolean;
    proxyEngaged: boolean;
    subsBtnRef: Ref<HTMLButtonElement | null>;
    langTick: number;
    collapsed: boolean;
    // 宽度动画进行中：内容仍是图标条（见 App.vue 的 railCompact / railFolding）。
    folding: boolean;
    egress: string;
    egressBusy: boolean;
    connCount: number;
}>();

const emit = defineEmits<{
    toggleSP: [kind: 'vpn' | 'systemProxy', on: boolean];
    setEgress: [mode: string];
    toggleSubs: [];
    toggleLogs: [];
    openConns: [];
    openSettings: [];
    openAbout: [];
}>();
const MODES = ['rule', 'global', 'direct'];

// 按下时的一下"呼吸"：卡片先缩一点再回到原大（见 13-redesign 的 .rd-sw-card.pulse）。
// 动画挂上播完就摘，所以它是"这一次按下"的回应，而不是 `.on` 那类常驻的状态样式——
// 常驻的话，栏折起再展开、换语言重绘，都会莫名其妙地再呼吸一次。
//
// 由点击处直接触发，而不是监听 spMode 的 false→true：状态要绕一趟后端（先乐观置位，
// 再读回真实值），"类名挂上的那一帧"和"读者按下按钮的那一帧"中间隔了几次重渲染，
// 上一版就是这样——动画其实播了，但只落在按钮变灰的那一小段里，看不出是一次呼吸。
const pulse = ref({systemProxy: false, vpn: false});
const pulseTimers: Partial<Record<'systemProxy' | 'vpn', number>> = {};
const pulseFrames: Partial<Record<'systemProxy' | 'vpn', number>> = {};
// 停掉某一格还没走完的一拍：定时器与还没执行的那一帧都要撤，否则组件卸载之后，
// 那一帧仍会跑起来、再补一个 520ms 的定时器去写已卸载组件的 ref。
const stopPulse = (k: 'systemProxy' | 'vpn') => {
    window.clearTimeout(pulseTimers[k]);
    const frame = pulseFrames[k];
    if (frame !== undefined) {
        window.cancelAnimationFrame(frame);
        delete pulseFrames[k];
    }
};
const firePulse = (k: 'systemProxy' | 'vpn') => {
    // 先摘一帧再挂：同一张卡在动画还没播完时又被开启，类名没有变化，动画不会重播。
    stopPulse(k);
    pulse.value = {...pulse.value, [k]: false};
    pulseFrames[k] = window.requestAnimationFrame(() => {
        delete pulseFrames[k];
        pulse.value = {...pulse.value, [k]: true};
        pulseTimers[k] = window.setTimeout(() => {
            pulse.value = {...pulse.value, [k]: false};
        }, 620);
    });
};
// 按下时先播，再交给上层：这一下是"按到了"的回应，与开关方向、后端成败都无关
// （失败时会有一条通知说明原因，卡片自己退回原来的状态）。两个方向都播——只播
// 开启方向时，同一张卡按下去有时有动静、有时没有，"关掉"读起来就像没生效。
const toggleSwitch = (k: 'systemProxy' | 'vpn') => {
    firePulse(k);
    emit('toggleSP', k, !props.spMode[k]);
};
onBeforeUnmount(() => {
    stopPulse('systemProxy');
    stopPulse('vpn');
});
</script>

<template>
    <nav class="appnav" :aria-label="t('nav.title')">
        <div class="rd-side" :class="{compact: collapsed, folding: folding}">
            <div>
                <div class="rd-sec-label"><span>{{ t('rd.proxy') }}</span></div>
                <div class="rd-sw-grid">
                    <button class="rd-sw-card" :class="{on: spMode.systemProxy, pulse: pulse.systemProxy}" :disabled="spBusy !== null"
                            :aria-pressed="spMode.systemProxy" :title="t('sp.systemProxy')"
                            @click="toggleSwitch('systemProxy')">
                        <EarthFilled class="ic"/><span class="rd-sw-name">{{ t('sp.systemProxy') }}</span>
                    </button>
                    <button class="rd-sw-card" :class="{on: spMode.vpn, pulse: pulse.vpn}" :disabled="spBusy !== null"
                            :aria-pressed="spMode.vpn" :title="t('sp.tun')"
                            @click="toggleSwitch('vpn')">
                        <ShieldFilled class="ic tun-ic"/><span class="rd-sw-name">{{ t('sp.tun') }}</span>
                    </button>
                </div>
            </div>
            <div>
                <div class="rd-sec-label"><span>{{ t('egress.title') }}</span></div>
                <div class="rd-egress">
                    <button v-for="m in MODES" :key="m" :class="{on: egress === m}" :disabled="egressBusy"
                            :aria-pressed="egress === m" @click="emit('setEgress', m)">{{ t(`egress.${m}`) }}</button>
                </div>
            </div>
            <!-- 运行状态：当前节点与它的流量，一节两段。标题与上面「代理接管」
                 「出站模式」同一个样式——一个小字、右接一条横线——因为这一节与
                 它们是同一种东西；两段之间再画一条横线，那是内容里的分界。 -->
            <div class="rd-run">
                <div class="rd-sec-label"><span>{{ t('rd.runtime') }}</span></div>
                <div class="rd-runtime">
                    <!-- The card for the node this window is running. The card itself
                        comes from the caller (see App.vue) — the rail only holds its
                        seat. -->
                    <div class="rd-hero"><slot/></div>
                    <!-- 流量统计：这一天里每小时走了多少，分别走了哪条路。 -->
                    <div class="rd-stats"><TrafficStats :lang-tick="langTick"/></div>
                </div>
            </div>
            <div class="rd-nav">
                <button v-if="hasGroups" class="rd-nav-link" :class="{on: subsDrop}" :ref="subsBtnRef"
                        :aria-pressed="subsDrop" :title="t('rd.subs')" :aria-label="t('rd.subs')" @click="emit('toggleSubs')">
                    <Layout4Filled class="ic"/><span>{{ t('rd.subs') }}</span>
                </button>
                <button class="rd-nav-link appnav-logs" :class="{on: showLogs}" :aria-pressed="showLogs"
                        :title="t('rd.logs')" :aria-label="t('rd.logs')" @click="emit('toggleLogs')">
                    <TerminalBoxFilled class="ic"/><span>{{ t('rd.logs') }}</span>
                </button>
                <button class="rd-nav-link appnav-conns" :class="{on: connOpen, live: proxyEngaged}"
                        :title="t('rd.conns')" :aria-label="t('rd.conns')" @click="emit('openConns')">
                    <PluginFilled class="ic"/><span>{{ t('rd.conns') }}</span>
                    <span v-if="connCount > 0" class="rd-badge">{{ connCount > 99 ? '99+' : connCount }}</span>
                </button>
                <button class="rd-nav-link rail-expand" :title="t('rd.settings')" :aria-label="t('rd.settings')"
                        @click="emit('openSettings')">
                    <Settings3Filled class="ic"/><span>{{ t('rd.settings') }}</span>
                </button>
                <button class="rd-nav-link" :title="t('rd.about')" :aria-label="t('rd.about')" @click="emit('openAbout')">
                    <InformationFilled class="ic"/><span>{{ t('rd.about') }}</span>
                </button>
            </div>
        </div>
    </nav>
</template>
