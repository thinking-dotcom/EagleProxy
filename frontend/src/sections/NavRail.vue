<script setup lang="ts">
import {type Ref} from 'vue';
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

// 按下即交给上层：开关是"状态"，不是"表演"——卡片不做缩放，也不发光圈。
const toggleSwitch = (k: 'systemProxy' | 'vpn') => {
    emit('toggleSP', k, !props.spMode[k]);
};
</script>

<template>
    <nav class="appnav" :aria-label="t('nav.title')">
        <div class="rd-side" :class="{compact: collapsed, folding: folding}">
            <div>
                <div class="rd-sec-label"><span>{{ t('rd.proxy') }}</span></div>
                <div class="rd-sw-grid">
                    <button class="rd-sw-card" :class="{on: spMode.systemProxy}" :disabled="spBusy !== null"
                            :aria-pressed="spMode.systemProxy" :title="t('sp.systemProxy')"
                            @click="toggleSwitch('systemProxy')">
                        <EarthFilled class="ic"/><span class="rd-sw-name">{{ t('sp.systemProxy') }}</span>
                    </button>
                    <button class="rd-sw-card" :class="{on: spMode.vpn}" :disabled="spBusy !== null"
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
