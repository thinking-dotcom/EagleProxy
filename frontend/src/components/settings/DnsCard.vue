<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue';
import {t} from '../../i18n';
import {DIRECT_DNS_PRESETS, DNS_OBJECT_TEMPLATE, DNS_SERVER_TYPES, type DnsServerRow, dnsAddrPortBad, dnsRowToServer, dnsServerToRow, dnsTypeResolvesItself, dnsTypeUsesPath, pickFastestDNS, pruneDnsLatency, REMOTE_DNS_PRESETS, roundChoice, SMART_PICK_MINUTES, type PickWin, type Side} from '../../lib/dns';
import EitherSwitch from '../EitherSwitch.vue';
import ResolverTable from '../ResolverTable.vue';
import {AddFilled, Delete2Filled} from '../../lib/icons';

// The DNS card's body: the two resolvers with their catalogues, the custom-DNS
// panel over them, and the switches frame. The slide div and the card's own
// title stay with SettingsDialog, which owns the profile.
//
// React -> Vue mapping：editRoute/editRouteFlag 改为 'edit'/'editFlag' 事件；
// notify 改为 'notify' 事件；onDnsLatency 因是函数式更新（往 App 已有的 map
// 里合并）而保留为函数 prop，此处改名 publishDnsLatency 以避开 Vue 对 onXxx
// 属性的监听器语义。smartPick 与 dnsTesting 只被本卡使用，随卡搬入。
const props = defineProps<{
    form: any;
    // What the last round measured (the app owns the map; see SettingsDialog).
    latency: Record<string, number>;
    // Whether a node is up right now. The DNS card reads it to say why the foreign half of
    // its table is empty: that half is measured through the tunnel (see App.TestDNS), so
    // until something is running there is nothing for it to be measured through.
    nodeOn: boolean;
    // The interface size, passed through to the two tables so a measurement
    // re-taken at a new type scale re-pages them.
    scale: number;
    // The way to publish a round made from in here (was onDnsLatency): a setter
    // rather than a plain callback — a round publishes into the map that is already
    // there, and the two tables' buttons can be pressed one after the other without the
    // second round's reading of it overwriting the first's numbers.
    publishDnsLatency: (set: (prev: Record<string, number>) => Record<string, number>) => void;
    // Bumped on a language change (see langTick in SettingsDialog): receiving a
    // new value re-renders the card, so its t() words are re-spoken.
    langTick?: number;
}>();

const emit = defineEmits<{
    edit: [k: string, v: string | number];
    editFlag: [k: string, v: boolean];
    notify: [t: string, k?: 'ok' | 'err'];
}>();

// The smart pick, while it runs. A test asks every candidate on both sides — three
// times each — so it takes a second or two rather than being instant, and the card has
// to say so while it does. The ref is the guard rather than the state: two switches
// pressed in the same tick would both read a state that has not been set yet, and two
// tests at once would each write the fields the other was about to.
// Which list is being measured right now, and the ref that guards it. Per side rather
// than one flag, because each table carries a button of its own and the two rounds are
// not the same one: the foreign one can only be made through a running node. The ref is
// the guard rather than the state — two presses in the same tick would both read a state
// that has not been set yet.
const dnsTesting = ref<Record<Side, boolean>>({remote: false, direct: false});
const dnsTestingRef: Record<Side, boolean> = {remote: false, direct: false};

// The DNS object is the one field whose failure is silent: the builder drops
// a value it cannot parse and runs on the assembled defaults, so a stray
// comma reads as "my DNS settings stopped working". Parse it as it is typed
// and say so here, and keep a formatter beside it, because an object this
// size pasted in one line is unreadable.
//
// The textarea keeps a draft (jsonDraft) and commits it on blur. Writing the
// state on every keystroke meant the 600ms route save landed on half-written
// JSON, and the builder's answer to that was to rebuild the core on its default
// resolvers — a network that broke while it was being typed at.
const jsonDraft = ref<string | null>(null);
const dnsText = () => jsonDraft.value ?? String(props.form?.dns_object ?? '');

// The address fields a row carries while its type has no use for them. dnsRowToServer
// drops them from the document — the core refuses a `local` server with a `server` key —
// so once the JSON is rewritten they are gone; switching the type back left an empty
// address and no way to recover what was typed. They are kept here and put back when a
// type that takes an address is chosen again. Memory only: this is an editing
// convenience, not part of the file.
//
// Keyed by the row's tag, or by a key of the card's own for a row that has none. The
// document cannot carry one (the core refuses a server with a key it does not know) and
// a row's place in the list is not an identity: removing a row above an untagged one
// used to shift it up and hand it the fields of the row that went away.
type KeptFields = Pick<DnsServerRow, 'addr' | 'path' | 'detour' | 'resolver'>;
const keptFields = new Map<string, KeptFields>();
const rowKeys: string[] = [];
let rowKeySeq = 0;
const keptKeyOf = (row: DnsServerRow, index: number) => row.tag.trim() || rowKeys[index] || `#${index}`;
const resetRowKeys = () => {
    rowKeys.length = 0;
    keptFields.clear();
};

// What this card last wrote into the form, so the watch below can tell its own answer
// coming back from an object replaced from above.
let writtenText: string | null = null;
const writeDnsObject = (v: string) => {
    writtenText = v;
    emit('edit', 'dns_object', v);
};

// An object replaced from above is another profile, or another round of answers
// written into this one: the draft belonged to the object that was on screen, and
// carrying it over would write one profile's text into another's. Only a text that
// actually changed and did not come from here is such a replacement — the form is a new
// object on every keystroke in another field of this same card (and on every round of
// answers written into it while the box is being typed in), and dropping the draft for
// those threw away JSON the reader was still writing.
watch(() => props.form?.dns_object, (now, was) => {
    if (now === was || now === writtenText) return;
    jsonDraft.value = null;
    resetRowKeys();
});

const commitDnsObject = () => {
    if (jsonDraft.value === null) return;
    const v = jsonDraft.value;
    jsonDraft.value = null;
    if (!props.form?.use_dns_object) return;
    if (v.trim() === '') {
        writeDnsObject('');
        return;
    }
    try {
        JSON.parse(v);
    } catch (e: any) {
        // Not written: a section the parser cannot read is one the builder would
        // silently replace with the defaults, and saying so beats saving it.
        emit('notify', `${t('routing.dnsObjBad')} (${String(e?.message ?? e)})`, 'err');
        return;
    }
    writeDnsObject(v);
};

const dnsObjectProblem = computed<{kind: 'shape' | 'missing' | ''; text: string}>(() => {
    const v = dnsText().trim();
    if (!props.form?.use_dns_object || v === '') return {kind: '', text: ''};
    try {
        const obj = JSON.parse(v);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
            return {kind: 'shape', text: t('routing.dnsObjNotObject')};
        }
        // The one thing about this section that can be checked without reading sing-box's
        // schema: when the object is used, the builder takes its first tagged server as
        // the route's fallback resolver (see firstDNSTag in the Go side). An object whose
        // servers all lack a tag therefore has no resolver to point the fallback at, and
        // the core refuses the config. Any tag will do — dns-direct is only the name this
        // used to be hard-wired to.
        const tags = Array.isArray(obj.servers)
            ? obj.servers.map((s: any) => typeof s?.tag === 'string' ? s.tag.trim() : '').filter(Boolean)
            : [];
        if (tags.length === 0) return {kind: 'missing', text: t('dns.objNoDirect')};
        return {kind: '', text: ''};
    } catch (e: any) {
        return {kind: 'shape', text: `${t('routing.dnsObjBad')} (${String(e?.message ?? e)})`};
    }
});

// The text the warn line shows. Split from the problem above because the add
// button's seat is decided by the KIND: a section the JSON parser cannot read
// has nothing a new row can fix, while the missing dns-direct tag is exactly
// the thing a new row fixes — see addDnsServer.
const dnsObjectError = computed(() => dnsObjectProblem.value.text);
const dnsObjectShapeError = computed(() => dnsObjectProblem.value.kind === 'shape');

// Whether the foreign half of the table has been measured at all. It is the half that is
// measured through the tunnel, so an empty column there is a state to explain rather than
// a failure to leave looking like one — and the explanation is different depending on
// whether there is anything to measure through. "Not measured" is a missing entry: a -1
// is a round that ran and every resolver refused, which is an answer and must not be
// explained away as "not measured yet".
const remoteUnmeasured = computed(
    () => REMOTE_DNS_PRESETS.every(p => props.latency[p.value] === undefined));

// Whether the app is set to choose the resolvers at all, or only to keep an eye on the
// ones in the fields being good enough. Either way the two tables get their buttons —
// measuring is what both switches are built on.
const smartOn = computed(() => !!(props.form?.dns_smart_select || props.form?.dns_smart_switch));

// What a row's menu writes: either field, whichever list the row was clicked in. The
// mapping is the card's own — 国外 DNS is what a proxied name is resolved through and
// 国内 DNS what the lists send out unproxied — and both tables get the same one, because
// the two fields are two places a resolver can go rather than two catalogues.
const assignDns = (side: Side, v: string) =>
    emit('edit', side === 'remote' ? 'remote_dns' : 'direct_dns', v);

// The box's servers as the visual editor holds them — empty when the box is empty or is
// not JSON, which the line above is already saying.
const dnsServers = computed<DnsServerRow[]>(() => {
    const v = dnsText().trim();
    if (v === '') return [];
    try {
        const obj = JSON.parse(v);
        return Array.isArray(obj?.servers) ? obj.servers.map(dnsServerToRow) : [];
    } catch {
        return [];
    }
});

// Writing them back. The rest of the document is taken exactly as it is and only `servers`
// is replaced, so a hand-written rule, a key this side has never heard of, or a field a row
// does not offer is not something editing another row can destroy.
const setDnsServers = (rows: DnsServerRow[]) => {
    // A row whose address carries something that is not a port is not written: the
    // address would go in whole and the core would refuse to start on it, with the
    // reader none the wiser. The line beside the rows says which one it is.
    if (rows.some(r => !dnsTypeResolvesItself(r.type) && dnsAddrPortBad(r.addr))) {
        emit('notify', t('dns.objBadPort'), 'err');
        return;
    }
    const v = dnsText().trim();
    let doc: any;
    try {
        doc = v === '' ? {} : JSON.parse(v);
    } catch {
        return;   // not JSON: nothing here is editable, and the line above says why
    }
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return;
    doc.servers = rows.map(dnsRowToServer);
    jsonDraft.value = null;
    writeDnsObject(JSON.stringify(doc, null, 2));
};

// The rows and their keys stay the same length: a draft typed straight into the box can
// add or drop rows without going through the buttons, and a key list that fell behind
// would start handing one row's remembered fields to another.
watch(dnsServers, rows => {
    if (rowKeys.length > rows.length) rowKeys.length = rows.length;
    while (rowKeys.length < rows.length) rowKeys.push(`row-${++rowKeySeq}`);
});

const dnsPortBad = computed(() => dnsServers.value.some(
    r => !dnsTypeResolvesItself(r.type) && dnsAddrPortBad(r.addr)));

const patchDnsServer = (index: number, patch: Partial<DnsServerRow>) => {
    const rows = dnsServers.value.map((row, i) => (i === index ? {...row, ...patch} : row));
    const was = dnsServers.value[index];
    if (was && patch.type !== undefined && patch.type !== was.type) {
        const key = keptKeyOf(was, index);
        if (!dnsTypeResolvesItself(was.type) && dnsTypeResolvesItself(patch.type)) {
            keptFields.set(key, {addr: was.addr, path: was.path, detour: was.detour, resolver: was.resolver});
        } else if (dnsTypeResolvesItself(was.type) && !dnsTypeResolvesItself(patch.type)) {
            const kept = keptFields.get(key);
            if (kept) {
                rows[index] = {...rows[index], ...kept};
                keptFields.delete(key);
            }
        }
    }
    setDnsServers(rows);
};

// A new row starts as the simplest server there is — plain UDP with nothing filled in —
// because a row is also a statement about the type, and the type decides which of its
// fields exist at all.
//
// When the box's own warning is the missing dns-direct tag, the row starts as the
// row that warning is about: the tag the route's fallback resolver points at. The
// one press that is the obvious answer to the warning is then the one that answers
// it; the address is still the reader's to fill in.
const addDnsServer = () => {
    rowKeys.push(`row-${++rowKeySeq}`);
    setDnsServers([...dnsServers.value, {
        raw: {},
        tag: dnsObjectProblem.value.kind === 'missing' ? 'dns-direct' : '',
        type: 'udp', addr: '', path: '', detour: '', resolver: '',
    }]);
};

const removeDnsServer = (index: number) => {
    rowKeys.splice(index, 1);
    setDnsServers(dnsServers.value.filter((_, i) => i !== index));
};

const formatDnsObject = () => {
    const v = dnsText().trim();
    if (v === '') return;
    try {
        const out = JSON.stringify(JSON.parse(v), null, 2);
        jsonDraft.value = null;
        writeDnsObject(out);
    } catch { /* the error line beside the button already says why */ }
};

// The two buttons beside that box are a pair over its two states: 模板 applies to an empty
// one, 格式化 to one with something in it, and neither can be pressed while the other
// could. Which is also what keeps the template from overwriting a section somebody has
// already written — there is no undo here, and a mistake in this box is a core that does
// not start.
const fillDnsTemplate = () => {
    jsonDraft.value = null;
    writeDnsObject(DNS_OBJECT_TEMPLATE);
};

// A round made now rather than on the timer (see App). `sides` is what the caller is
// asking about: each table's button asks for its own list, and a switch asks for both —
// which is the whole card, and what the timer does on its own schedule.
//
// Only the winners are written, so a side that answered nothing leaves its field as it
// was — the reader's own choice, not an empty string.
let alive = true;
onBeforeUnmount(() => { alive = false; });
const smartGen = {select: 0, switch: 0};

const smartPick = async (sides: Side[], justOn?: 'select' | 'switch') => {
    // One round per side at a time: a second press while that list is being measured
    // would start a second round over the same resolvers.
    if (sides.some(s => dnsTestingRef[s])) return;
    const mark = (busy: boolean) => {
        sides.forEach(s => { dnsTestingRef[s] = busy; });
        const next = {...dnsTesting.value};
        sides.forEach(s => { next[s] = busy; });
        dnsTesting.value = next;
    };
    const gen = justOn ? smartGen[justOn] : 0;
    // The form this round was started on, by identity: the settings sheet replaces the
    // whole object when the active routing profile moves, and the answer must not be
    // written into the profile that took its place — the two fields it compares happen
    // to hold the same string more often than not, so comparing values alone let the
    // round land on the wrong profile.
    const formAtStart = props.form;
    const startAddr = {remote: props.form.remote_dns, direct: props.form.direct_dns};
    mark(true);
    try {
        const round = await pickFastestDNS(startAddr, sides);
        props.publishDnsLatency(prev => pruneDnsLatency({...prev, ...round.latency}, props.form));
        if (!alive) return;
        if (props.form !== formAtStart) {
            // The sheet moved to another profile while this round was measuring, and
            // writing its winners into the one that took its place is exactly what the
            // identity check above is for. Saying so is the other half: silence read as
            // "the pick found nothing".
            emit('notify', t('dns.smartStale'), 'err');
            return;
        }
        const stillJustOn = justOn && smartGen[justOn] === gen ? justOn : undefined;
        const flags = stillJustOn === 'select' ? {...props.form, dns_smart_select: true}
            : stillJustOn === 'switch' ? {...props.form, dns_smart_switch: true}
                : props.form;
        const won: PickWin[] = [];
        for (const side of sides) {
            const field = side === 'remote' ? 'remote_dns' : 'direct_dns';
            if (props.form[field] !== startAddr[side]) continue;
            const choice = roundChoice(side, flags, round);
            if (!choice) continue;
            emit('edit', field, choice.value);
            won.push(choice);
        }
        const measured = sides
            .map(s => (s === 'remote' ? round.remote : round.direct))
            .find(w => w !== null);
        emit('notify', won.length > 0
                       ? t('dns.smartPicked') + ' ' + won.map(p => `${p.name} ${p.ms}ms`).join(' · ')
                       : measured ? t('dns.smartKept') : t('dns.smartNone'),
                   won.length > 0 || measured ? 'ok' : 'err');
        if (round.note) emit('notify', round.note, 'err');
    } finally {
        mark(false);
    }
};

const onSmartToggle = (key: 'select' | 'switch', on: boolean) => {
    smartGen[key]++;
    emit('editFlag', key === 'select' ? 'dns_smart_select' : 'dns_smart_switch', on);
    if (on) void smartPick(['remote', 'direct'], key);
};

const onSmartMinutesChange = (e: Event) => {
    const el = e.target as HTMLInputElement;
    const raw = el.value.trim();
    const parsed = raw === '' ? NaN : Number(raw);
    const val = Number.isFinite(parsed)
        ? Math.max(1, Math.min(1440, Math.round(parsed)))
        : SMART_PICK_MINUTES;
    if (el.value !== String(val)) el.value = String(val);
    emit('edit', 'dns_smart_minutes', val);
};
</script>

<template>
    <div class="rt-body">
        <!-- The card's rows stand in the two kind frames every card of the
            panel gathers its rows into — what the reader fills in in one,
            the switches in the other — and the rows of this card are the
            two answers a name gets, the catalogues they are chosen from,
            and the switches that decide how it is resolved.
            The answers and their catalogues go in the fields' frame whole:
            a resolver with the list it is chosen from is one column rather
            than a row of fields over a row of lists — which list a row
            writes to is then the column it is in, and needs no heading to
            say so — and the custom DNS panel stands over those two columns
            and stays with them, since what it replaces is the pair of
            answers (see .dns-panel). 兜底解析 and 间隔 stand at the frame's
            foot, under them: the two were cells of the card's three-column
            board, and what they are is the policy over the pair of answers
            above — worth having in view while the object that replaces both
            answers is written, which is what the panel's own comment is
            about. -->
        <div class="kind-box kind-text">
            <span class="look-box-title">{{ t('kind.dns.text') }}</span>
            <div class="rt-dns">
                <!-- The two resolvers: the one a proxied name is resolved
                    through, and the one for everything the lists send out
                    unproxied. A cell each because they are read as a pair —
                    a resolver set in one cell and not the other is half a
                    setting. Side by side on a card with the width for it,
                    one above the other on a dock that has not (see .rt-dns
                    and .settings-dock .rt-dns). -->
                <div class="dns-col">
                    <div class="rt-cell">
                        <!-- One box: the name at its left, the value in the middle,
                            the measure button at its right — all inside the box, so
                            the list under it keeps its own width and the button never
                            sits over the column it names (see .dns-table-head). -->
                        <label :title="t('cfg.remote_dns')">{{ t('routing.remoteDNS') }}</label>
                        <input class="rt-input" :value="form.remote_dns ?? ''"
                               :spellcheck="false"
                               placeholder="https://dns.google/dns-query"
                               @input="emit('edit', 'remote_dns', ($event.target as HTMLInputElement).value)"/>
                        <!-- Offered only while there is something to measure through:
                            this list is reached over the running node, so without one
                            the button could only report that it has no path. -->
                        <button v-if="smartOn && nodeOn" class="btn tiny ghost" :disabled="dnsTesting.remote"
                                @click="smartPick(['remote'])">
                            {{ t(dnsTesting.remote ? 'dns.smartTesting' : 'dns.smartTest') }}
                        </button>
                    </div>
                    <ResolverTable :value="form.remote_dns ?? ''"
                                   :presets="REMOTE_DNS_PRESETS"
                                   :latency="latency"
                                   :offers="['remote', 'direct']"
                                   :scale="scale"
                                   @assign="assignDns"
                                   @pick="v => emit('edit', 'remote_dns', v)"/>
                    <!-- Why this half of the card has no numbers in it. The
                        domestic list is measured straight out and fills in with
                        or without a node; this one is measured through the
                        tunnel (see App.TestDNS), so until something is running
                        there is nothing for it to be measured through — and
                        what a node does give it is a property of that node as
                        much as of the resolver, which is why no fallback to a
                        direct measurement is offered here. -->
                    <div v-if="remoteUnmeasured" class="rt-note">
                        {{ t(nodeOn ? 'dns.remoteNotYet' : 'dns.remoteNeedsNode') }}
                    </div>
                </div>
                <div class="dns-col">
                    <div class="rt-cell">
                        <label :title="t('cfg.direct_dns')">{{ t('routing.directDNS') }}</label>
                        <input class="rt-input" :value="form.direct_dns ?? ''"
                               :spellcheck="false"
                               placeholder="https://doh.pub/dns-query"
                               @input="emit('edit', 'direct_dns', ($event.target as HTMLInputElement).value)"/>
                        <!-- This list's own measure button, over its own path: straight
                            out, which is why it works with or without a node running. -->
                        <button v-if="smartOn" class="btn tiny ghost" :disabled="dnsTesting.direct"
                                @click="smartPick(['direct'])">
                            {{ t(dnsTesting.direct ? 'dns.smartTesting' : 'dns.smartTest') }}
                        </button>
                    </div>
                    <ResolverTable :value="form.direct_dns ?? ''"
                                   :presets="DIRECT_DNS_PRESETS"
                                   :latency="latency"
                                   :offers="['direct']"
                                   :scale="scale"
                                   @assign="assignDns"
                                   @pick="v => emit('edit', 'direct_dns', v)"/>
                    <!-- Only one field: a resolver inside the country
                        has nothing to do as the foreign answer,
                        which is reached through the tunnel. -->
                </div>
                <!-- The custom DNS section, as a panel over the two tables rather
                    than a block under them.

                    It covers their two columns and nothing else: the grid area of
                    an absolutely-positioned grid child is its containing block,
                    so the panel begins at the first table's own left edge, and
                    the column on the left stays where it can be read — 兜底解析
                    is what says which field each of the two answers is for, and
                    that is the one thing worth having in view while writing the
                    object that replaces both of them.

                    Off, it is slid out past the card's right edge and the grid
                    does not let it be seen on the way; the transition is what
                    makes it arrive rather than appear. -->
                <div :class="`dns-panel${form.use_dns_object ? ' open' : ''}`">
                    <div class="rt-row">
                        <button class="btn tiny" @click="fillDnsTemplate"
                                :disabled="!!dnsText().trim()"
                                :title="t('dns.templateHint')">
                            {{ t('dns.template') }}
                        </button>
                        <button class="btn tiny" @click="formatDnsObject"
                                :disabled="!dnsText().trim()">
                            {{ t('btn.format') }}
                        </button>
                        <span v-if="dnsObjectError" class="rt-warn">{{ dnsObjectError }}</span>
                    </div>
                    <!-- The servers as rows, above the text rather than beside
                        it: this is the part of the section that can be read
                        without knowing sing-box's vocabulary, and the box
                        below is what remains for the rest of it. -->
                    <div class="dns-obj">
                        <div class="dns-obj-head">
                            <span>{{ t('dns.objServers') }}</span>
                            <button class="btn tiny" @click="addDnsServer"
                                    :disabled="dnsObjectShapeError">
                                <AddFilled class="ic"/>{{ t('dns.objAdd') }}
                            </button>
                        </div>
                        <div v-for="(row, i) in dnsServers" :key="keptKeyOf(row, i)" class="dns-obj-row">
                            <input class="dns-obj-in obj-tag" :value="row.tag"
                                   placeholder="tag" :title="t('dns.objTag')"
                                   :spellcheck="false"
                                   @input="patchDnsServer(i, {tag: ($event.target as HTMLInputElement).value})"/>
                            <select class="dns-obj-in obj-type" :value="row.type"
                                    :title="t('dns.objType')"
                                    @change="patchDnsServer(i, {type: ($event.target as HTMLSelectElement).value})">
                                <option v-for="v in DNS_SERVER_TYPES" :key="v" :value="v">{{ v }}</option>
                            </select>
                            <!-- The three that take an address at all: a
                                local or fakeip server answers by itself,
                                and offering it an empty address field
                                would be asking for something to fill in. -->
                            <template v-if="!dnsTypeResolvesItself(row.type)">
                                <input class="dns-obj-in obj-addr" :value="row.addr"
                                       placeholder="8.8.8.8:53" :title="t('dns.objAddr')"
                                       :spellcheck="false"
                                       @input="patchDnsServer(i, {addr: ($event.target as HTMLInputElement).value})"/>
                                <input v-if="dnsTypeUsesPath(row.type)" class="dns-obj-in obj-path" :value="row.path"
                                       placeholder="/dns-query" :title="t('dns.objPath')"
                                       :spellcheck="false"
                                       @input="patchDnsServer(i, {path: ($event.target as HTMLInputElement).value})"/>
                                <input class="dns-obj-in obj-detour" :value="row.detour"
                                       placeholder="proxy" :title="t('dns.objDetour')"
                                       :spellcheck="false"
                                       @input="patchDnsServer(i, {detour: ($event.target as HTMLInputElement).value})"/>
                                <input class="dns-obj-in obj-resolver" :value="row.resolver"
                                       placeholder="dns-local" :title="t('dns.objResolver')"
                                       :spellcheck="false"
                                       @input="patchDnsServer(i, {resolver: ($event.target as HTMLInputElement).value})"/>
                            </template>
                            <button class="dns-obj-del" :title="t('btn.delete')"
                                    :aria-label="t('btn.delete')"
                                    @click="removeDnsServer(i)">
                                <Delete2Filled class="ic"/>
                            </button>
                        </div>
                        <!-- An address whose port is not one is not written: the row is
                            held as typed until it is fixed, and this says so. -->
                        <div v-if="dnsPortBad" class="rt-warn">{{ t('dns.objBadPort') }}</div>
                    </div>
                    <textarea class="rawjson"
                              rows="6"
                              :spellcheck="false"
                              placeholder='{"servers": [], "rules": []}'
                              :value="dnsText()"
                              @input="jsonDraft = ($event.target as HTMLTextAreaElement).value"
                              @blur="commitDnsObject"/>
                </div>
            </div>
            <!-- 兜底解析 and 间隔, at the foot of the frame: the two answers and
                the two catalogues they are chosen from are what the card is
                about, and these two are the policy over the pair of them —
                which answer a name falls back to, and how often the lists
                are re-measured. As the frame's last rows they read as that
                (and the frame's own slack, on a card with room to spare,
                goes to the catalogues above them: see
                .rt-body > .kind-box.kind-text > .rt-dns).

                Side by side rather than one above the other: both are a
                name and a single value, neither of which needs the row to
                itself the way the catalogues do, so a second line each is
                two lines spent on nothing. The frame's own slack is not
                spent on them, so the grid above keeps its height. -->
            <div class="rt-tail">
                <div class="jf-field">
                    <label>{{ t('routing.dnsFinalOut') }}</label>
                    <EitherSwitch :label="t('routing.dnsFinalOut')"
                                  :left="t('egress.direct')" :right="t('egress.global')"
                                  left-value="bypass" right-value="proxy"
                                  :model-value="form.dns_final_out || 'proxy'"
                                  @update:model-value="v => emit('edit', 'dns_final_out', v)"/>
                </div>
                <!-- The interval 智能优选 runs on: a number the reader sets, and
                    this is where the card's numbers stand. How often, in
                    minutes, and it governs both policies: what is worth watching
                    for — a link that got slower, a resolver that moved — keeps
                    no schedule this side could guess at for the reader.
                    测选 is not here: each list has one at the right end of its own
                    field box (see .rt-cell), measuring that list over its own path. -->
                <div v-if="smartOn" class="jf-field">
                    <label :title="t('dns.smartHint')">{{ t('dns.smartEvery') }}</label>
                    <div class="rt-every">
                        <input type="number" min="1" max="1440" step="1"
                               :value="form.dns_smart_minutes || SMART_PICK_MINUTES"
                               @change="onSmartMinutesChange"/>
                        <span>{{ t('dns.smartUnit') }}</span>
                    </div>
                </div>
            </div>
        </div>
        <!-- The switches of this card, in the switches' frame — the other half
            of the pair the fields' frame above is (see .kind-box). They used
            to be a stack in the board's first column, one control to a line
            and all of them starting at the same edge: three rows of unequal
            length — a pair of capsules with a switch riding at their end, two
            switches, then an interval with a switch after it — put every pill
            at a different x and read as three unrelated settings rather than
            as the list of ways a name gets resolved. As rows of a frame they
            are even by construction: one name in the label column, one switch
            beside it. The interval 智能优选 runs on is in the fields' frame
            instead, with the card's other numbers, since a number is a value
            the reader sets. -->
        <div class="kind-box kind-switch">
            <span class="look-box-title">{{ t('kind.dns.switch') }}</span>
            <!-- 解析域名: off, everything is resolved locally and the domain
                lists can only match against what the local resolver was
                willing to answer. The note stands under the row it is about,
                where the switch's own off state is what is being read. -->
            <div class="jf-field">
                <label :title="t('routing.dnsRoutingHint')">{{ t('routing.dnsRouting') }}</label>
                <label class="jf-check">
                    <input type="checkbox" :checked="!!form.dns_routing"
                           @change="emit('editFlag', 'dns_routing', ($event.target as HTMLInputElement).checked)"/>
                </label>
            </div>
            <div class="jf-field">
                <label :title="t('dns.smartHint')">{{ t('dns.smart') }}</label>
                <label class="jf-check">
                    <input type="checkbox" :checked="!!form.dns_smart_select"
                           @change="onSmartToggle('select', ($event.target as HTMLInputElement).checked)"/>
                </label>
            </div>
            <!-- 智能切换, right under 智能优选: the other policy for the same
                rounds, and the two are read as a pair. -->
            <div class="jf-field">
                <label :title="t('dns.switchHint')">{{ t('dns.switch') }}</label>
                <label class="jf-check">
                    <input type="checkbox" :checked="!!form.dns_smart_switch"
                           @change="onSmartToggle('switch', ($event.target as HTMLInputElement).checked)"/>
                </label>
            </div>
            <!-- And the last resort, at the foot of the list: what it turns
                on is the panel over the two catalogues, which is where the two
                answers above stop being the answers. -->
            <div class="jf-field">
                <label :title="t('routing.dnsObjectHint')">{{ t('routing.useDNSObject') }}</label>
                <label class="jf-check">
                    <input type="checkbox" :checked="!!form.use_dns_object"
                           @change="emit('editFlag', 'use_dns_object', ($event.target as HTMLInputElement).checked)"/>
                </label>
            </div>
            <!-- DNS 缓存, at the foot: repeat names are answered by the
                forwarder itself for as long as their TTL allows, and the
                entries live under config/dns-cache beside the executable. The
                switch is the forwarder's — the core never reads it, and the
                card's own save applies it without a restart. -->
            <div class="jf-field">
                <label :title="t('dns.cacheHint')">{{ t('dns.cache') }}</label>
                <label class="jf-check">
                    <input type="checkbox" :checked="!!form.dns_cache"
                           @change="emit('editFlag', 'dns_cache', ($event.target as HTMLInputElement).checked)"/>
                </label>
            </div>
        </div>
        <!-- No button: this card writes itself (see the debounced effect in
            this component). Nothing stands here to say so any more — the
            note that used to name it took as much of the card's foot as
            the setting above it needed, and the reader who changes a
            resolver and sees nothing happen is served better by the window
            changing than by a line of text about it. -->
    </div>
</template>
