<script setup lang="ts">
// The exit address, read inside the connections window rather than from its own
// floating card over the status bar. A connection list says where the traffic goes;
// this says where it comes out — the two halves of one question, so they share a
// window now. Collapsed by default: the list stays the view's subject, and a press
// on the name opens the whole reading.
import {computed, ref, watch} from 'vue';
import * as API from '../../wailsjs/go/main/App';
import {t} from '../i18n';
import {countryName, purityLevel} from '../lib/metrics';
import {CopyFilled} from '../lib/icons';

const props = defineProps<{
    exitIp: Record<string, string> | null;
    langTick: number;
    // On a page of its own the reading is the page, not a summary over a list: the
    // body is always open and there is nothing to fold.
    expanded?: boolean;
}>();
const emit = defineEmits<{
    copied: [ok: boolean];
    // The collapsed card shows only the address. The full reading behind it can
    // still be missing when the window opens, so ask App.vue for one full round.
    needDetail: [];
}>();

const open = ref(false);
// A language change has to re-read the labels in this component too; the prop is
// the render dependency App.vue bumps for exactly that (see langTick there).
void props.langTick;
const flagBroken = ref(false);
// A new reading is a new chance for the flag: a failed load is remembered for the
// address it failed on, not for the country — the same country reached through a
// different address is a different picture, and one bad fetch must not blank the
// flag until the country itself changes.
watch([() => props.exitIp?.cc, () => props.exitIp?.ip], () => { flagBroken.value = false; });
// A new address is a new report: neither the fold nor the detail of the old one
// belongs to it.
watch(() => props.exitIp?.ip, () => {
    riskOpen.value = false;
    open.value = false;
});

type RiskDetail = {
    final?: number;
    contributors?: {source: string; risk: number; weight: number}[];
    votes?: {key: string; count: number; of: number}[];
    disagreement?: boolean;
    confidence?: string;
    bucket?: string;
    current?: number;
    stale?: number;
    assessedAt?: string;
    registry?: string;
    reasons?: string[];
};
const riskOpen = ref(false);
const riskDetail = computed<RiskDetail | null>(() => {
    const raw = props.exitIp?.riskDetail;
    if (!raw) return null;
    try {
        return JSON.parse(raw) as RiskDetail;
    } catch {
        return null;
    }
});
const voteText = computed(() =>
    (riskDetail.value?.votes ?? []).map(v => `${v.key} ${v.count}/${v.of}`).join(' · '));
const evidenceText = computed(() =>
    [riskDetail.value?.confidence, riskDetail.value?.bucket].filter(Boolean).join(' · '));
const sourceText = computed(() => {
    const d = riskDetail.value;
    if (!d || d.current === undefined) return '';
    const total = (d.current ?? 0) + (d.stale ?? 0);
    let text = `${d.current} / ${total}`;
    if (d.assessedAt) {
        const at = new Date(d.assessedAt);
        if (!Number.isNaN(at.getTime())) text += ` · ${at.toLocaleString()}`;
    }
    return text;
});
const riskLevelOf = (v: number) => (!Number.isFinite(v) || v < 30) ? 'low' : v < 60 ? 'mid' : 'high';
const safeRisk = (v: number) => Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
const purityPos = computed(() => {
    const n = Number(props.exitIp?.purity);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
});

watch(() => props.exitIp?.ip, (ip) => {
    if (ip && !props.exitIp?.riskDetail) emit('needDetail');
}, {immediate: true});

async function writeClipboard(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        emit('copied', true);
        return;
    } catch { /* the custom scheme refuses the async API — use the backend */ }
    try {
        await API.WriteClipboard(text);
        emit('copied', true);
    } catch {
        emit('copied', false);
    }
}

async function copyIp() {
    const text = props.exitIp?.ip ?? '';
    if (!text) return;
    await writeClipboard(text);
}

async function copyAll() {
    const e = props.exitIp;
    if (!e) return;
    const lines: string[] = [];
    const add = (label: string, value?: string) => {
        if (value) lines.push(`${label}: ${value}`);
    };
    add(t('ip.address'), e.ip);
    add(t('ip.reverse'), e.reverse);
    add(t('ip.asn'), [e.asn, e.asOrg].filter(Boolean).join(' — '));
    add(t('ip.org'), e.org);
    add(t('ip.isp'), e.isp);
    if (e.cc) add(t('ip.country'), `${countryName(e.cc)} (${e.cc.toUpperCase()})`);
    add(t('ip.region'), e.region);
    add(t('ip.city'), e.city);
    add(t('ip.timezone'), e.timezone);
    if (e.lat && e.lon) add(t('ip.coords'), `${e.lat}, ${e.lon}`);
    add(t('ip.usage'), e.usage);
    add(t('ip.signals'), e.signals);
    add(t('ip.version'), [e.ipv, e.anycast].filter(Boolean).join(' · '));
    add(t('ip.assessment'), e.riskStatus);
    if (e.residential) add(t('ip.type'), e.residential === '1' ? t('ip.residential') : t('ip.datacenter'));
    if (e.purity) add(t('ip.purity'), `${e.purity}%`);
    if (voteText.value) {
        add(t('ip.consensus'), riskDetail.value?.disagreement ? `${voteText.value} · ${t('ip.disagreement')}` : voteText.value);
    }
    add(t('ip.evidence'), evidenceText.value);
    add(t('ip.sourcesState'), sourceText.value);
    add(t('ip.registry'), riskDetail.value?.registry);
    if (lines.length === 0) return;
    await writeClipboard(lines.join('\n'));
}
</script>

<template>
    <section v-if="exitIp" class="exit-panel conn-exit" :class="expanded ? 'conn-exit-page' : ''"
             :data-lang-tick="langTick" :aria-label="t('ip.info')">
        <div class="exit-hero">
            <img v-if="exitIp.cc && !flagBroken" class="node-flag"
                 :src="`/fa/flag/${exitIp.cc.toLowerCase()}.svg`" alt="" aria-hidden="true"
                 @error="flagBroken = true"/>
            <div class="exit-hero-main">
                <span class="exit-ip">{{ exitIp.ip }}</span>
                <span v-if="exitIp.asn || exitIp.asOrg" class="exit-hero-sub">
                    <span v-if="exitIp.asn">{{ exitIp.asn }}</span>
                    <i v-if="exitIp.asn && exitIp.asOrg" class="exit-hero-dot">·</i>
                    <span v-if="exitIp.asOrg">{{ exitIp.asOrg }}</span>
                </span>
            </div>
            <div class="exit-hero-acts">
                <button class="exit-copy" :title="t('btn.copy')" :aria-label="t('btn.copy')"
                        @click="copyIp">
                    <CopyFilled class="ic"/>
                </button>
                <button v-if="!expanded" class="exit-fold" type="button" :aria-expanded="open"
                        :title="open ? t('ip.less') : t('ip.more')"
                        @click="open = !open">
                    {{ open ? '−' : '+' }}
                </button>
            </div>
        </div>

        <div v-if="open || expanded" class="conn-exit-body">
            <div class="exit-table">
                <div v-if="exitIp.reverse" class="exit-row"><span class="exit-k">{{ t('ip.reverse') }}</span><span class="exit-v mono">{{ exitIp.reverse }}</span></div>
                <div v-if="exitIp.isp" class="exit-row"><span class="exit-k">{{ t('ip.isp') }}</span><span class="exit-v">{{ exitIp.isp }}</span></div>
                <div v-if="exitIp.org" class="exit-row"><span class="exit-k">{{ t('ip.org') }}</span><span class="exit-v">{{ exitIp.org }}</span></div>
                <div v-if="exitIp.cc" class="exit-row">
                    <span class="exit-k">{{ t('ip.country') }}</span>
                    <span class="exit-v">{{ countryName(exitIp.cc) }} <em class="exit-code">{{ exitIp.cc.toUpperCase() }}</em></span>
                </div>
                <div v-if="exitIp.region" class="exit-row"><span class="exit-k">{{ t('ip.region') }}</span><span class="exit-v">{{ exitIp.region }}</span></div>
                <div v-if="exitIp.city" class="exit-row"><span class="exit-k">{{ t('ip.city') }}</span><span class="exit-v">{{ exitIp.city }}</span></div>
                <div v-if="exitIp.timezone" class="exit-row"><span class="exit-k">{{ t('ip.timezone') }}</span><span class="exit-v mono">{{ exitIp.timezone }}</span></div>
                <div v-if="exitIp.lat && exitIp.lon" class="exit-row"><span class="exit-k">{{ t('ip.coords') }}</span><span class="exit-v mono">{{ exitIp.lat }}, {{ exitIp.lon }}</span></div>
                <div v-if="exitIp.usage" class="exit-row"><span class="exit-k">{{ t('ip.usage') }}</span><span class="exit-v">{{ exitIp.usage }}</span></div>
                <div v-if="exitIp.signals" class="exit-row"><span class="exit-k">{{ t('ip.signals') }}</span><span class="exit-v">{{ exitIp.signals }}</span></div>
                <div v-if="exitIp.ipv" class="exit-row"><span class="exit-k">{{ t('ip.version') }}</span><span class="exit-v">{{ exitIp.ipv }}{{ exitIp.anycast ? ` · ${exitIp.anycast}` : '' }}</span></div>
                <div v-if="exitIp.riskStatus" class="exit-row"><span class="exit-k">{{ t('ip.assessment') }}</span><span class="exit-v">{{ exitIp.riskStatus }}</span></div>
                <div v-if="exitIp.residential" class="exit-row">
                    <span class="exit-k">{{ t('ip.type') }}</span>
                    <span class="exit-v">{{ exitIp.residential === '1' ? t('ip.residential') : t('ip.datacenter') }}</span>
                </div>
            </div>
            <div v-if="exitIp.purity" class="exit-purity">
                <span class="exit-k">{{ t('ip.purity') }}</span>
                <span class="exit-purity-val" :data-level="purityLevel(exitIp.purity)">
                    <b>{{ exitIp.purity }}%</b>
                    <span class="exit-purity-tag">{{ t(`ip.purity.${purityLevel(exitIp.purity)}`) }}</span>
                </span>
                <div class="purity-band" :style="{'--pos': `${purityPos}%`}"/>
                </div>
                <div v-if="riskDetail" class="exit-more">
                <button type="button" class="exit-more-toggle"
                        :aria-expanded="riskOpen" @click="riskOpen = !riskOpen">
                    {{ riskOpen ? t('ip.less') : t('ip.more') }}
                </button>
                <div v-if="riskOpen" class="exit-detail">
                    <template v-if="riskDetail.contributors?.length">
                        <div v-for="c in riskDetail.contributors" :key="c.source" class="exit-row">
                            <span class="exit-k">{{ c.source }}</span>
                            <span class="exit-v risk-src">
                                <span class="risk-src-bar">
                                    <i :data-level="riskLevelOf(c.risk)"
                                       :style="{width: `${Math.max(2, safeRisk(c.risk))}%`}"/>
                                </span>
                                <span class="risk-src-val">{{ Math.round(safeRisk(c.risk)) }}</span>
                            </span>
                        </div>
                    </template>
                    <div v-if="voteText" class="exit-row">
                        <span class="exit-k">{{ t('ip.consensus') }}</span>
                        <span class="exit-v">{{ voteText }}{{ riskDetail.disagreement ? ` · ${t('ip.disagreement')}` : '' }}</span>
                    </div>
                    <div v-if="evidenceText" class="exit-row">
                        <span class="exit-k">{{ t('ip.evidence') }}</span>
                        <span class="exit-v">{{ evidenceText }}</span>
                    </div>
                    <div v-if="sourceText" class="exit-row">
                        <span class="exit-k">{{ t('ip.sourcesState') }}</span>
                        <span class="exit-v">{{ sourceText }}</span>
                    </div>
                    <div v-if="riskDetail.registry" class="exit-row">
                        <span class="exit-k">{{ t('ip.registry') }}</span>
                        <span class="exit-v">{{ riskDetail.registry }}</span>
                    </div>
                </div>
            </div>
            <button type="button" class="exit-copy-all"
                    :title="t('ip.copyAll')" :aria-label="t('ip.copyAll')"
                    @click="copyAll">
                <CopyFilled class="ic"/>
            </button>
        </div>
    </section>
</template>
