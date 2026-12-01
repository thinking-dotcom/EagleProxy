<script setup lang="ts">
// The bottom dock and the status bar, extracted from App.tsx (the
// bottom-dock JSX block): the logo/settings button, the live rates and the run
// pill, and the exit-details panel. The batch and outbound-mode lists it also
// held have moved up to the titlebar, which is where the whole-list controls
// live now (see App.vue's titlebar-egress).
//
// The bar's text slot is gone: what still spoke there — the run state on hover
// over the lamp, the words for a mode switch in progress — is a line of the
// console's stream now (see notify in App.vue). What remains here reads what
// is moving (rates, the test pill), which is not a sentence and has nowhere
// else to be said.
import {computed, ref, watch, onMounted, onBeforeUnmount, type Ref} from 'vue';
import * as API from '../../wailsjs/go/main/App';
import {t, tList} from '../i18n';
import {SPEED_RUNNING_KEYS} from '../lib/metrics';
import {STOPPED} from '../composables/shared-consts';
import {CheckCircleFilled, CopyFilled, LoadingFilled, StopFilled} from '../lib/icons';

const props = defineProps<{
    testing: boolean;
    testingMode: number;
    testProgress: { done: number; total: number };
    running: number;
    // The address the world sees this machine as, and the country it is registered
    // in. It stays on the bar as a reading; the full report behind it lives in the
    // connections window now, which is where a press here goes.
    exitIp: Record<string, string> | null;
    // The start-up TUN prewarm reached a live resident server: the bar's green tick.
    tunPrewarmOK: boolean;
    // Ref owned by App.vue's composables and effects.
    statusbarRef: Ref<HTMLDivElement | null>;
    // Bumped on a language change so the words here are re-read (see App.vue).
    langTick: number;
}>();

const emit = defineEmits<{
    // A press on the exit address: the full report is a view of the connections
    // window now (see ExitInfo), so this opens that window rather than a card of
    // its own over the bar.
    openExit: [];
    // A press on the LAN endpoint: the steps for using it are a page of the same
    // connections window now (see LanShare), so this opens that window on its page
    // rather than a card of its own over the bar.
    openLan: [];
    // The endpoint itself, published so that page can print it: it is this machine's
    // address, read and re-read here, and the page has no reader of its own.
    lanEndpoint: [ip: string];
    stopTest: [];
    // Double-click on the bar's floor: the console is what unrolls from the
    // window's bottom edge, so the gesture belongs to this bar (see barDbl).
    logs: [];
}>();

// Double-clicking the floor of the status bar unrolls the console. The controls on
// the bar keep their own double-clicks — a press on the exit address or the test pill
// is about that control, not about the panel behind it — and the search cluster is
// part of the bar's content too, so only the floor answers.
const barDbl = (e: MouseEvent) => {
    const el = e.target as HTMLElement | null;
    // The test readout is a reading, not the floor: a double-click on its words is a
    // word being selected, and it used to unroll the console over the run it describes.
    if (el?.closest('button, select, input, a, .status-search, .status-center')) return;
    emit('logs');
};

// The flag beside the exit address: hidden when its file did not load (a code
// the set does not carry, or a copy that did not finish) and reset when the
// country changes, so one missing file does not blank every country after it.
const flagBroken = ref(false);
// Same rule as the exit card's: the failure belongs to the address that failed, so a
// new address in the same country gets a fresh attempt at its flag.
watch([() => props.exitIp?.cc, () => props.exitIp?.ip], () => { flagBroken.value = false; });

// The machine's address on the LAN, shown only while LAN sharing is on: then it is
// "ip:port", the two fields a phone's proxy settings ask for, and the one thing this
// bar's right corner says while nothing is moving. A prop, because the switch that
// turns it on lives on the titlebar and its state is App.vue's; the endpoint itself
// is re-read when the flag arrives.
const lanIp = ref('');
// The poll and the switch's re-read can overlap; the later ask is the one
// whose answer is written, so a slow poll cannot put back an endpoint the
// switch has just taken away (or the other way round).
let lanSeq = 0;
let alive = true;
async function loadLan() {
    const seq = ++lanSeq;
    const on = await API.LANShare().catch(() => false);
    if (!alive || seq !== lanSeq) return;
    if (!on) { lanIp.value = ''; return; }
    const ep = await API.LANEndpoint().catch(() => '');
    if (!alive || seq !== lanSeq) return;
    lanIp.value = ep || '';
}
let lanTimer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
    void loadLan();
    lanTimer = setInterval(() => {
        if (!document.hidden) void loadLan();
    }, 60000);
});
onBeforeUnmount(() => {
    alive = false;
    clearInterval(lanTimer);
});
defineExpose({loadLan});

// The endpoint goes out as it arrives and as it moves: the connections window prints
// it on its LAN page, and the two readings — the bar's and the page's — have to be
// the same number. The switch that turns sharing on lives on the titlebar and its
// state is App.vue's, so the value is published rather than read there.
watch(lanIp, v => emit('lanEndpoint', v), {immediate: true});

</script>

<template>
    <!-- Bottom dock: the status bar's home. It used to hold a floating action
        bar as well, but every control on that bar had one home that suited
        it better — the node menu, which is where the node is — and a bar
        that has to be summoned to reach controls that belong to a row was
        costing the list its bottom edge twice over. -->
    <div class="bottom-dock">
        <div class="statusbar" :ref="statusbarRef" @dblclick="barDbl">
            <!-- The bar's centre slot: the test in progress. A run over a long
                group is minutes, and the words answer a question about the
                whole list rather than about any entry on the bar — so they
                take the middle, the way the search field takes the title
                bar's. Absolutely placed, so the right-hand group keeps its
                layout whatever the words' width. -->
            <div v-if="testing" class="status-center">
                <span class="pill pill-live">
                    <LoadingFilled class="ic spin"/>
                    {{ t(SPEED_RUNNING_KEYS[testingMode] ?? SPEED_RUNNING_KEYS[0]) }}
                    {{ testProgress.total > 0 ? ` ${testProgress.done}/${testProgress.total}` : '' }}
                    <!-- The one thing in the readout that can be pressed: a run
                        over a long group is minutes, and the numbers already
                        there are usually enough to decide by. -->
                    <button class="pill-stop"
                            :title="t('metrics.stop')"
                            :aria-label="t('metrics.stop')"
                            @click="emit('stopTest')">
                        <StopFilled class="ic"/>
                    </button>
                </span>
            </div>
            <!-- The right group: where the traffic comes out, then this machine's
                own endpoint. The address stays a reading of the bar; the report
                behind it is a view of the connections window now (see ExitInfo),
                so the press opens that window instead of a card over the bar. -->
            <div class="status-right">
                <!-- The address the world sees, with its country's flag. A node
                    named by a hostname is a name the reader cannot check against
                    a firewall log, so the resolved address is what the bar shows.
                    Nothing at all while no node is up — an empty corner says that
                    better than a dash would. -->
                <button v-if="running !== STOPPED && exitIp?.ip" class="node-ip"
                        :title="t('ip.open')"
                        @click="emit('openExit')">
                    {{ exitIp.ip }}
                    <img v-if="exitIp.cc && !flagBroken" class="node-flag"
                         :src="`/fa/flag/${exitIp.cc.toLowerCase()}.svg`"
                         alt="" aria-hidden="true"
                         @error="flagBroken = true"/>
                </button>
                <!-- The LAN endpoint, while sharing is on: what a phone on the same
                    Wi-Fi dials. A press opens the connections window on its LAN page
                    — the steps live there now, and the address alone is half of what
                    a reader needs. -->
                <button v-if="lanIp" class="lan-ip mono" type="button"
                        :title="t('status.lanHint')"
                        @click="emit('openLan')">
                    {{ lanIp }}
                </button>
                <!-- The start-up TUN prewarm's receipt, at the bar's far edge: a green
                    tick says the resident server is up, so the first TUN switch-on of the
                    session opens a device instead of waiting out a cold task start. -->
                <span v-if="tunPrewarmOK" class="tun-prewarm-ok"
                      :title="t('status.tunPrewarm')" role="img" aria-label="TUN">
                    <CheckCircleFilled class="ic"/>
                </span>
            </div>
        </div>
    </div>
</template>
