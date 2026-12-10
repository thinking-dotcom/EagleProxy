<script setup lang="ts">
// The subscription cards, laid out in a wrapping grid over the node list.
//
// This used to be a panel of its own down the window's right side: a column of
// two-row table entries with a grip to size it. It is now a set of cards laid
// out across the node table's own ground — the list of subscriptions and the
// list of nodes are two views of the same thing, and the cards sit in the
// table's place while they are being read.
//
// One card per subscription, each carrying what the two rows used to carry:
// the name and the actions on top, the account figures under them, and the
// editor unfolding under the card it belongs to when it is asked for.
import {computed, onBeforeUnmount, onMounted, ref, type CSSProperties} from 'vue';
import {main} from '../../wailsjs/go/models';
import {t} from '../i18n';
import {hueFor} from '../lib/metrics';
import {parseSubUsage} from '../lib/format';
import {EXPIRY_WARN_DAYS, fmtQuota, fmtTime} from '../lib/subdraw';
import {flagISOOf, nameWithoutFlag} from '../components/NodeName.vue';
import Flag from '../components/Flag.vue';
import GroupEditorDialog from '../components/GroupEditorDialog.vue';
import {Edit2Filled, Refresh1Filled, CloseCircleFilled, Delete2Filled, QrcodeFilled, Link3Filled,
    FileExportFilled, CheckCircleFilled} from '../lib/icons';

const props = defineProps<{
    groups: main.GroupInfo[];
    gid: number;
    busy: boolean;
    subBusy: boolean;
    gConfirm: number | null;
    groupEditGid: number | null;
    // The last pull's answer, worn in the card's corner in place of its count:
    // {gid, ok} while the flash lasts, null otherwise (see App.vue's onUpdateSub).
    subFlash: {gid: number; ok: boolean} | null;
    // Handed straight through to the inline group editor, which awaits it.
    editReload: () => Promise<void>;
    // Bumped on a language change so the words here are re-read (see App.vue).
    langTick: number;
}>();

const emit = defineEmits<{
    openGroup: [id: number];
    hoverSwitch: [id: number];
    updateSub: [id: number];
    deleteGroup: [id: number];
    showUrlQR: [url: string];
    copyUrl: [url: string];
    exportConfig: [id: number];
    toggleEdit: [id: number];
    editDone: [];
    editNotify: [text: string, kind?: 'ok' | 'err'];
    close: [];
}>();

// The clock the expiry marks are read against. Date.now() inside the computed is not a
// dependency — nothing would recompute it when a subscription's date passes, and the
// mark would wait for an unrelated refresh to appear. A slow tick is enough: the marks
// are a week and a deadline, not a countdown.
const clock = ref(Date.now());
let clockTimer = 0;
onMounted(() => {
    clockTimer = window.setInterval(() => { clock.value = Date.now(); }, 30_000);
});
onBeforeUnmount(() => window.clearInterval(clockTimer));

// The figures each card carries, worked out once per subscription.
const cards = computed(() => {
    const list = props.groups.map((g) => {
    // The card's own words ("未命名", the allowance figures' caption) are spoken
    // by this computed, so the language change's tick is read here — the same
    // idiom RoutingCard's warnings use for theirs (see langTick in
    // SettingsDialog).
    void props.langTick;
    void clock.value;
    const usage = parseSubUsage(g.info);
    // Whether the panel said anything about the account's allowance. Gates the
    // single divider: an unlimited plan with no expiry has no figure to print.
    const hasQuota = !!usage && (usage.total > 0 || usage.expire > 0);
    // The allowance left, as a fraction. The bar is this number and nothing
    // else: it shortens as the subscription is used, which is the one thing a
    // reader scanning the cards is looking for.
    const quotaPct = usage && usage.total > 0
        ? Math.max(0, Math.min(100, usage.left / usage.total * 100))
        : 0;
    // The bar's colour walks from green to red as the traffic is spent, and no
    // single palette entry does that: the hue is the remaining fraction of the
    // arc between them.
    const quotaHue = Math.round(130 * quotaPct / 100);
    // The flag rides ahead of the name; it is stripped from the string so the
    // name's own width is the name's.
    const flagISO = flagISOOf(g.name || '');
    const rawName = g.name || t('groups.unnamed');
    const name = flagISO ? (nameWithoutFlag(g.name || '') || t('groups.unnamed')) : rawName;
    // The same seconds-or-milliseconds guess fmtTime makes, and it has to be
    // the same guess: a panel reporting milliseconds would otherwise print the
    // right date and never mark it as past.
    const expireMs = usage && usage.expire > 0
        ? (usage.expire > 1e11 ? usage.expire : usage.expire * 1000)
        : 0;
    const expired = !!expireMs && expireMs < Date.now();
    // The warning window opens a week out, and past the date it stays open: the
    // mark is one state, not two.
    const expiryWarn = !!expireMs
        && (expired || expireMs - Date.now() <= EXPIRY_WARN_DAYS * 86400000);
    // A subscription that carries an address but has never completed a single
    // update: the husk a failed first pull leaves behind. It used to be drawn
    // exactly like a healthy empty subscription — 0 in the count, no date beside
    // it — which is how a pull that never arrived came to read as "the
    // subscription succeeded but shows no nodes". SubLastUpdate is written by
    // every path that gets as far as parsing, including the one that parses
    // nothing, so a zero here means no answer ever landed at all.
    const neverPulled = !!g.url && !g.subLastUpdate && g.profileCount === 0;
    return {g, usage, hasQuota, quotaPct, quotaHue, flagISO, name, expireMs, expiryWarn, neverPulled};
    });
    // Two subscriptions can answer with the same name — the automatic one is the
    // first label of the URL's host, so two links under the same provider collide
    // exactly when the reader has two of its subscriptions. The cards then say
    // which is which by numbering the repeat: the first keeps the name, the ones
    // after it wear "#2", "#3". No URL is shown: the reader asked for the card's
    // own name to carry the difference, and a second line under it was noise.
    // A name already taken by another card (a stored "done #2" is a legal name) is
    // stepped over rather than reused, so the numbering can never collide with one.
    const used = new Set<string>();
    for (const c of list) {
        let name = c.name;
        if (used.has(name)) {
            let n = 2;
            while (used.has(`${c.name} #${n}`)) n++;
            name = `${c.name} #${n}`;
        }
        used.add(name);
        c.name = name;
    }
    return list;
});

const hueStyle = (id: number) => ({'--tab-hue': hueFor(id)} as CSSProperties);

// The card's own hover is the subscription switch: the reader moves across the
// cards to find the one they want, and the list under them follows.
const cardEnter = (id: number) => {
    emit('hoverSwitch', id);
};

// The card's own action buttons sit inside it, and Enter or Space on one of
// them is the button's keystroke, not the card's — without this the same
// keypress both ran the action and switched subscription.
const onCardKey = (e: KeyboardEvent, id: number) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // While a card is being edited its form owns the press: activating the card
    // would close the workspace and take the unsaved fields with it.
    if (props.groupEditGid !== null) return;
    if (e.target instanceof HTMLElement && e.target.closest('.sc-acts, .sub-edit-body, input, textarea, select, button')) return;
    e.preventDefault();
    emit('openGroup', id);
};

// A click anywhere on the card opens its subscription and closes the cards —
// except while one is being edited, where that same click would unmount the form
// (and its unsaved name/url/interval) without asking.
const onCardClick = (id: number) => {
    if (props.groupEditGid !== null) return;
    emit('openGroup', id);
};
</script>

<template>
    <!-- The cards, over the node list. Not a dialog and not a panel: nothing
        behind them is dimmed, and the table they cover comes back the moment
        they are closed. The window around them is the workspace (see
        Workspace.vue), which the settings share. -->
    <!-- The grid: the cards run across the table's width and wrap to the
         next row when they run out of it. -->
    <div class="subs-cards-grid">
        <article v-for="c in cards" :key="c.g.id"
                 class="sub-card2"
                 :class="{active: c.g.id === gid}"
                 :style="hueStyle(c.g.id)"
                 :data-gid="c.g.id"
                 tabindex="0"
                 :title="c.name"
                 @mouseenter="cardEnter(c.g.id)"
                 @click="onCardClick(c.g.id)"
                 @keydown="onCardKey($event, c.g.id)"
                 @contextmenu.prevent>
            <div class="sc-head">
                <!-- The name, with the flag ahead of it when the
                     subscription carries one. -->
                <span class="sc-name" dir="auto">
                    <Flag v-if="c.flagISO" :iso="c.flagISO"/>
                    <span class="sc-name-text">{{ c.name }}</span>
                </span>
                <!-- The node count, at the card's right end: the figure the
                     list under the cards is scanned for. A pull that just
                     finished replaces it for a moment with its answer — the
                     corner the press was made next to says whether it worked. -->
                <span v-if="subFlash && subFlash.gid === c.g.id"
                      :class="`sc-flash ${subFlash.ok ? 'ok' : 'err'}`"
                      :title="subFlash.ok ? t('sub.updated') : t('sub.updateFailed')"
                      :aria-label="subFlash.ok ? t('sub.updated') : t('sub.updateFailed')"
                      role="status">
                    <CheckCircleFilled v-if="subFlash.ok" class="ic"/>
                    <CloseCircleFilled v-else class="ic"/>
                </span>
                <span v-else-if="c.neverPulled" class="sc-flash err"
                      :title="t('sub.neverPulled')" :aria-label="t('sub.neverPulled')"
                      role="status">
                    <CloseCircleFilled class="ic"/>
                </span>
                <span v-else class="sc-count" :title="`${c.g.profileCount} ${t('sub.nodes')}`">{{ c.g.profileCount }}</span>
                </div>
                <div class="sc-meta">
                    <!-- The date the update last landed, or the fact that none ever
                         did — the husk's own line, in the warning colour the expiry
                         mark uses. -->
                    <span class="sc-meta-item" :class="{warn: c.neverPulled}">
                        <template v-if="c.neverPulled">{{ t('sub.neverPulled') }}</template>
                        <template v-else>{{ t('sub.lastUpdate') }} {{ fmtTime(c.g.subLastUpdate) }}</template>
                    </span>
                    <!-- The one figure on the card with a deadline, and the only
                         one that gets the warning mark: past it the node list
                         it feeds stops refreshing. -->
                    <span v-if="c.usage && c.usage.expire > 0"
                          :class="`sc-meta-item expiry${c.expiryWarn ? ' warn' : ''}`">
                        {{ t('sub.expire') }} {{ fmtTime(c.usage.expire) }}
                    </span>
                </div>
                <!-- The allowance: the bar is the remaining fraction of the
                     plan, and the figures beside it say what is left of it. -->
                <div v-if="c.hasQuota && c.usage && c.usage.total > 0" class="sc-quota">
                    <span class="sc-quota-track">
                        <i :style="{width: c.quotaPct + '%', '--quota-hue': c.quotaHue}"/>
                    </span>
                    <span class="sc-quota-text mono">{{ fmtQuota(c.usage.left) }} / {{ fmtQuota(c.usage.total) }}</span>
                </div>
                <!-- The card's whole vocabulary. Colours carry the meaning here
                     as they did in the menu: blue edits, green refreshes, red
                     destroys; the two readings keep the base colour. -->
                <div class="sc-acts" @click.stop>
                    <button class="sub-act edit"
                            :title="t('btn.edit')" :aria-label="t('btn.edit')"
                            @click="emit('toggleEdit', c.g.id)">
                        <Edit2Filled class="ic"/>
                    </button>
                    <button v-if="c.g.url" class="sub-act refresh"
                            :title="t('btn.updateSub')" :aria-label="t('btn.updateSub')"
                            :disabled="busy || subBusy"
                            @click="emit('updateSub', c.g.id)">
                        <Refresh1Filled class="ic"/>
                    </button>
                    <button :class="`sub-act danger${gConfirm === c.g.id ? ' solid' : ''}`"
                            :title="gConfirm === c.g.id ? t('btn.confirmDelete') : t('btn.delete')"
                            :aria-label="t('btn.delete')"
                            @click="emit('deleteGroup', c.g.id)">
                        <CloseCircleFilled v-if="gConfirm === c.g.id" class="ic"/>
                        <Delete2Filled v-else class="ic"/>
                    </button>
                    <button v-if="c.g.url" class="sub-act"
                            :title="t('btn.qr')" :aria-label="t('btn.qr')"
                            @click="emit('showUrlQR', c.g.url)">
                        <QrcodeFilled class="ic"/>
                    </button>
                    <button v-if="c.g.url" class="sub-act"
                            :title="t('btn.copySubUrl')" :aria-label="t('btn.copySubUrl')"
                            @click="emit('copyUrl', c.g.url)">
                        <Link3Filled class="ic"/>
                    </button>
                    <button class="sub-act sub-export"
                            :title="t('btn.exportSub')" :aria-label="t('btn.exportSub')"
                            @click="emit('exportConfig', c.g.id)">
                        <FileExportFilled class="ic"/>
                    </button>
                </div>
                <!-- The edit page, under the card's own name: the card's height
                     grows to hold it, and the card keeps its hue so the two read
                     as one thing. -->
                <GroupEditorDialog v-if="groupEditGid === c.g.id"
                                   :gid="c.g.id"
                                   :reload="editReload"
                                   @done="emit('editDone')"
                                   @notify="(text: string, kind?: 'ok' | 'err') => emit('editNotify', text, kind)"/>
            </article>
        <div v-if="groups.length === 0" class="subs-cards-empty">{{ t('groups.none') }}</div>
    </div>
</template>
