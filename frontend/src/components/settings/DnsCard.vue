<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from 'vue';
import * as API from '../../../wailsjs/go/main/App';
import {t, getLang} from '../../i18n';
import {DIRECT_DNS_PRESETS, DNS_FAKEIP_RANGE, DNS_RULE_KINDS, parseQueryTypes, DNS_SERVER_TYPES, dnsRuleToRow, dnsRowToRule, type DnsRuleRow, type DnsServerRow, dnsAddrPortBad, dnsRowToServer, dnsServerToRow, dnsTypeResolvesItself, dnsTypeUsesPath, pickFastestDNS, pruneDnsLatency, REMOTE_DNS_PRESETS, roundChoice, SMART_PICK_MINUTES, type PickWin, type Side} from '../../lib/dns';
import EitherSwitch from '../EitherSwitch.vue';
import ResolverTable from '../ResolverTable.vue';
import {AddFilled, CheckCircleFilled, Delete2Filled} from '../../lib/icons';

// The DNS card's body: the two resolvers with their catalogues, the custom-DNS
// panel over them, and the switches frame. The slide div and the card's own
// title stay with SettingsDialog, which owns the profile.
//
// React -> Vue mapping：editRoute/editRouteFlag 改为 'edit'/'editFlag' 事件；
// notify 改为 'notify' 事件；onDnsLatency 因是函数式更新（往 App 已有的 map
// 里合并）而保留为函数 prop，此处改名 publishDnsLatency 以避开 Vue 对 onXxx
// 属性的监听器语义。smartPick 与 dnsTesting 只被本卡使用，随卡搬入。
const props = defineProps<{
    // full: 解析器 + 开关 + 自定义面板（DNS 解析页）。
    // custom: 只画自定义 DNS 那一块（左栏的独立一页），面板常开、不再收在开关后面。
    mode?: 'full' | 'custom';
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

// 模板里用 isCustom 而不是直接比较 mode：v-if 的分支收窄会让后面的比较被 TS 判成
// "两个类型没有交集"。
const isCustom = computed(() => props.mode === 'custom');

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
// The row's own key, and only that. A tag is editable text: a key that followed it threw
// the row's DOM away on every keystroke (the input lost focus and the cursor mid-word),
// and two rows carrying the same tag collided on one key.
const keptKeyOf = (_row: DnsServerRow, index: number) => rowKeys[index] || `#${index}`;
const resetRowKeys = () => {
    rowKeys.length = 0;
    keptFields.clear();
};

// What this card last wrote into the form, so the watch below can tell its own answer
// coming back from an object replaced from above. Consumed by that watch when it arrives:
// left standing, a later replacement carrying the same text (two profiles with the same
// empty object, a template applied twice) read as "ours", and the draft survived into an
// object it did not belong to.
let writtenText: string | null = null;
// 测试按钮：把当前对象里的服务器逐个问一次，结果按卡片自己的行键存着（不是下标——
// 删/增一行后下标会把上一行的结论交给下一行）。规则不在这里测——一条规则能不能用
// 取决于它指向的服务器在不在、匹配值填没填，那是本地就能判断的（见 ruleOK），
// 问核心反而要重启一次才知道。
type DnsProbe = {tag: string; ok: boolean; ms: number; message?: string};
const probeBusy = ref(false);
const probes = ref<Record<string, DnsProbe>>({});
// A round that is still running when the document changes has no one to report to:
// its answers describe servers the reader has already replaced. The count is bumped
// by the text watch below, and the round compares it when the answers land.
let probeSeq = 0;
const probeOf = (row: DnsServerRow, index: number) => probes.value[keptKeyOf(row, index)];

const testDnsServers = async () => {
    if (probeBusy.value) return;
    const v = dnsText().trim();
    if (v === '') return;
    // The rows the object was built from, keyed by the card's own stable row key:
    // the answer for index i belongs to that row, not to whichever row is at i when
    // the round lands.
    const keys = dnsServers.value.map((row, i) => keptKeyOf(row, i));
    const seq = ++probeSeq;
    probeBusy.value = true;
    // 上一轮的结论不能留到这一轮失败之后：失败时旧绿点会替一台没有答过的新地址说话。
    probes.value = {};
    try {
        const list = await API.TestDNSServers(v) as DnsProbe[];
        if (seq !== probeSeq) return;
        const next: Record<string, DnsProbe> = {};
        list.forEach((p, i) => {
            const key = keys[i];
            if (key) next[key] = p;
        });
        probes.value = next;
    } catch (e: any) {
        if (seq === probeSeq) emit('notify', `${t('dns.testFailed')} (${String(e?.message ?? e)})`, 'err');
    } finally {
        probeBusy.value = false;
    }
};

// 一条规则的形状是否成立：带 tag 的服务器里能找到它的去向，且匹配值不是空的。
const ruleOK = (rule: DnsRuleRow): boolean => {
    if (rule.kind === '') return true;              // 复杂规则原样保留，不评价
    if (rule.values.trim() === '') return false;
    if (rule.target === '') return false;
    if (rule.target === 'reject') return true;
    return parsedRows.value.some(r => r.tag.trim() === rule.target);
};

// 在这一页上改东西，就是要用它：关着的时候第一次编辑自动把开关打开，省掉
// "改完了、保存了、没生效"这一步。只发一次（props 里已经是 true 就不再发）。
const ensureCustomOn = () => {
    if (props.form && !props.form.use_dns_object) emit('editFlag', 'use_dns_object', true);
};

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
    if (now === writtenText) {
        writtenText = null;      // ours, and said once
        return;
    }
    if (now === was) return;
    jsonDraft.value = null;
    resetRowKeys();
    // Another profile's object (or another round of answers): the verdicts belonged
    // to the servers that were on screen, and the rows now carry someone else's.
    probes.value = {};
});

const commitDnsObject = () => {
    if (jsonDraft.value === null) return;
    const v = jsonDraft.value;
    if (v.trim() === '') {
        jsonDraft.value = null;
        writeDnsObject('');
        return;
    }
    try {
        JSON.parse(v);
    } catch (e: any) {
        // The draft stays: a section the parser cannot read is not written, and the
        // reader keeps what they were typing instead of being rolled back to the
        // previous object with only a toast to show for it.
        emit('notify', `${t('routing.dnsObjBad')} (${String(e?.message ?? e)})`, 'err');
        return;
    }
    jsonDraft.value = null;
    // 和这一页的行编辑器一样：改东西就是要用它（关着的时候自动打开）。
    ensureCustomOn();
    writeDnsObject(v);
};

const dnsObjectProblem = computed<{kind: 'shape' | 'missing' | 'addr' | ''; text: string}>(() => {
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
        // 有地址才连得起来：sing-box 对一台没有 server 的 udp/https… 服务器直接拒绝整份
        // 配置（"invalid server address: :53"）。这一行只是提醒——构建时这类服务器会被
        // 跳过并记一行日志，所以按下"应用"不会让核心起不来。
        const noAddr = (obj.servers as any[]).some((srv: any) => {
            const typ = String(srv?.type ?? 'udp').toLowerCase();
            if (typ === 'local' || typ === 'fakeip') return false;
            return String(srv?.server ?? '').trim() === '';
        });
        // 线上写着'addr'而不是'shape'：这一行要能提示，但不能像"JSON 读不出"那样把
        // "添加"按钮也一起禁掉——读者正是要加一行或改一处来修它。
        if (noAddr) return {kind: 'addr', text: t('dns.objNoAddr')};
        // fakeip 只会编地址，不会回答真名字，所以它不能是这一段的第一台：sing-box 把
        // 第一台当默认解析器，直接拒绝（"default server cannot be fakeip"）。构建时会
        // 把真解析器排到前面；一台真的都没有，则整段作废并回落到内置解析器。
        const onlyFake = (obj.servers as any[]).every((srv: any) =>
            String(srv?.type ?? '').toLowerCase() === 'fakeip');
        if (onlyFake) return {kind: 'addr', text: t('dns.objFakeipOnly')};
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

// The box's servers as the visual editor holds them. Parsed from the text in the box, but
// only while that text parses: a draft half typed ("{"servers":[") is a document not
// finished, not an empty list, and rebuilding the rows from it cleared the table and every
// row key on each keystroke. The last readable document stays on screen until the text is
// JSON again — the box's own warning line is what says so.
const parsedRows = shallowRef<DnsServerRow[]>([]);
// The rules of the same document, kept the same way: a draft half typed keeps the last
// readable pair on screen instead of blanking the table under the reader's hands.
const parsedRuleList = shallowRef<DnsRuleRow[]>([]);
watch(dnsText, () => {
    // A verdict belongs to the document that was asked: any edit to it — a row, a
    // pasted box, another profile's object — makes the old answers describe servers
    // that are no longer on screen.
    probes.value = {};
    probeSeq++;
    const v = dnsText().trim();
    if (v === '') {
        parsedRows.value = [];
        parsedRuleList.value = [];
        return;
    }
    try {
        const obj = JSON.parse(v);
        parsedRows.value = Array.isArray(obj?.servers) ? obj.servers.map(dnsServerToRow) : [];
        parsedRuleList.value = Array.isArray(obj?.rules) ? obj.rules.map(dnsRuleToRow) : [];
    } catch {
        // Still being typed: the rows stay as they were.
    }
}, { immediate: true });
const dnsServers = computed<DnsServerRow[]>(() => parsedRows.value);

// The rules half of the same document: the rows the editor can show, and the write-back
// that leaves every key it does not model exactly where the reader put it. Read from the
// same text as the servers, so the two halves never disagree about which document they
// are editing.
const parsedDoc = computed<Record<string, unknown> | null>(() => {
    const v = dnsText().trim();
    if (v === '') return {};
    try {
        const d = JSON.parse(v);
        return (d && typeof d === 'object' && !Array.isArray(d)) ? d as Record<string, unknown> : null;
    } catch {
        return null;
    }
});
const dnsRules = computed<DnsRuleRow[]>(() => parsedRuleList.value);

// 规则行的键：和上面的服务器行一样，键跟着行走、不跟下标走。删掉中间一条时，按下标
// 做键会把后面每张卡的内容前移一格，焦点留在“另一条”规则上；键跟着行走，剩下的
// 卡片原地不动。
const ruleKeys: string[] = [];
let ruleKeySeq = 0;
const ruleKeyOf = (_rule: DnsRuleRow, index: number) => ruleKeys[index] || `rule-${index}`;
watch(dnsRules, rows => {
    if (ruleKeys.length !== rows.length) {
        ruleKeys.length = 0;
        while (ruleKeys.length < rows.length) ruleKeys.push(`rule-${++ruleKeySeq}`);
    }
}, {immediate: true});

// Which servers a rule can point at: the tags the reader has written, plus the two
// actions the core takes without one.
const ruleTargets = computed<{value: string; label: string}[]>(() => {
    const tags = parsedRows.value.map(r => r.tag.trim()).filter(t => t !== '');
    return [
        ...tags.map(t => ({value: t, label: t})),
        {value: 'reject', label: t('dns.ruleReject')},
    ];
});

const writeRules = (rows: DnsRuleRow[]): boolean => {
    ensureCustomOn();
    const doc = parsedDoc.value;
    if (!doc) return false;     // not JSON: the box says why, and nothing here is editable
    const next = {...doc, rules: rows.map(dnsRowToRule)};
    writeDnsObject(JSON.stringify(next, null, 2));
    return true;
};

const patchDnsRule = (index: number, patch: Partial<DnsRuleRow>) => {
    const rows = dnsRules.value.map((r, i) => (i === index ? {...r, ...patch} : r));
    writeRules(rows);
};

// 查询类型那一格里认不出的词：A / AAAA / 1 / 28 都认，别的（拼错的、没列进表的）
// 会从规则里略过，这一行就是说哪几个被略过了。
const qtypeUnknown = (rule: DnsRuleRow): string[] =>
    rule.kind === 'query_type' ? parseQueryTypes(rule.values).unknown : [];

const addDnsRule = () => {
    // 一条规则总要指向一台服务器：没有带 tag 的服务器时，写出来的规则只会指向一个
    // 不存在的 tag（核心拒绝整份配置）。按钮在这时是禁用的，这里再守一次。
    const first = parsedRows.value.find(r => r.tag.trim() !== '')?.tag.trim();
    if (!first) {
        emit('notify', t('dns.ruleNeedServer'), 'err');
        return;
    }
    const key = `rule-${++ruleKeySeq}`;
    ruleKeys.push(key);
    if (!writeRules([...dnsRules.value, {raw: {}, kind: 'domain_suffix', values: '', target: first}])) ruleKeys.pop();
};
const canAddRule = computed(() => parsedRows.value.some(r => r.tag.trim() !== ''));

const removeDnsRule = (index: number) => {
    const key = ruleKeys.splice(index, 1)[0];
    if (!writeRules(dnsRules.value.filter((_, i) => i !== index))) {
        if (key) ruleKeys.splice(index, 0, key);     // refused: the rule is still there
    }
};

// A row whose address carries something that is not a port is called out beside the rows
// rather than refused: the field writes as it is typed, and "1.2.3.4:" is on the way to a
// port — refusing there would swallow the colon and leave the port untypable. The line
// says the row as it stands will not work, which is what the silence used to cost.
const portBad = computed(() => dnsServers.value.some(
    r => !dnsTypeResolvesItself(r.type) && dnsAddrPortBad(r.addr)));

// Writing the rows back. The rest of the document is taken exactly as it is and only
// `servers` is replaced, so a hand-written rule, a key this side has never heard of, or a
// field a row does not offer is not something editing another row can destroy. Reports
// whether it wrote, so the callers that keep their own books (a row's key, the fields
// remembered for a type) only move them when the document did.
const setDnsServers = (rows: DnsServerRow[]): boolean => {
    ensureCustomOn();
    const v = dnsText().trim();
    let doc: any;
    try {
        doc = v === '' ? {} : JSON.parse(v);
    } catch {
        return false;   // not JSON: nothing here is editable, and the line above says why
    }
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return false;
    doc.servers = rows.map(dnsRowToServer);
    jsonDraft.value = null;
    writeDnsObject(JSON.stringify(doc, null, 2));
    return true;
};

// The rows and their keys stay the same length, and a count that moved without one of
// the buttons is a document edited in the box: no row can be matched to its old key, so
// the whole book is dropped rather than truncated. Trimming the tail instead handed the
// surviving rows another row's key — and with it another server's remembered address.
watch(dnsServers, rows => {
    if (rowKeys.length !== rows.length) {
        rowKeys.length = 0;
        keptFields.clear();
        while (rowKeys.length < rows.length) rowKeys.push(`row-${++rowKeySeq}`);
    }
}, { immediate: true });

const patchDnsServer = (index: number, patch: Partial<DnsServerRow>) => {
    const was = dnsServers.value[index];
    const rows = dnsServers.value.map((row, i) => (i === index ? {...row, ...patch} : row));
    // The remembered fields follow a successful write only: a row whose address is being
    // retyped is refused in the meantime, and a book kept ahead of the document would
    // come back to a row that never changed its type.
    let keep: KeptFields | null = null;
    let takeKey = '';
    if (was && patch.type !== undefined && patch.type !== was.type) {
        takeKey = keptKeyOf(was, index);
        if (!dnsTypeResolvesItself(was.type) && dnsTypeResolvesItself(patch.type)) {
            keep = {addr: was.addr, path: was.path, detour: was.detour, resolver: was.resolver};
        } else if (dnsTypeResolvesItself(was.type) && !dnsTypeResolvesItself(patch.type)) {
            const got = keptFields.get(takeKey);
            if (got) rows[index] = {...rows[index], ...got};
            else takeKey = '';
        }
    }
    if (!setDnsServers(rows)) return;
    if (keep) keptFields.set(takeKey, keep);
    else if (takeKey) keptFields.delete(takeKey);
};

// A new row starts as the simplest server there is — plain UDP with nothing filled in —
// because a row is also a statement about the type, and the type decides which of its
// fields exist at all.
//
// When the box's own warning is the missing dns-direct tag, the row starts as the
// row that warning is about: the tag the route's fallback resolver points at. The
// one press that is the obvious answer to the warning is then the one that answers
// it; the address is still the reader's to fill in.
// The row's key is added by the watcher above when the row arrives, so a write that is
// refused leaves the list as long as the document, with nothing to take back.
const addDnsServer = () => {
    const key = `row-${++rowKeySeq}`;
    rowKeys.push(key);
    if (!setDnsServers([...dnsServers.value, {
        raw: {},
        tag: dnsObjectProblem.value.kind === 'missing' ? 'dns-direct' : '',
        type: 'udp', addr: '', path: '', detour: '', resolver: '', range4: '', range6: '',
    }])) rowKeys.pop();      // refused: the row never arrived
};

const removeDnsServer = (index: number) => {
    const key = rowKeys.splice(index, 1)[0];
    if (!setDnsServers(dnsServers.value.filter((_, i) => i !== index))) {
        // Refused: the row is still there, so its key goes back where it was.
        if (key) rowKeys.splice(index, 0, key);
    }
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
    // The toggle that starts this round writes the flag into the form, and the sheet
    // answers with a new object: let that arrive before the identity below is read, or
    // this round is compared against the object it replaced and every result is thrown
    // away as "the profile moved".
    if (justOn) await nextTick();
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
                       ? t('dns.smartPicked') + (getLang() === 'zh' ? '' : ' ') + won.map(p => `${p.name} ${p.ms}ms`).join(' · ')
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
            <span class="look-box-title">{{ isCustom ? t('dns.customTitle') : t('kind.dns.text') }}</span>
            <div :class="isCustom ? 'rt-dns solo' : 'rt-dns'">
                <!-- The two resolvers: the one a proxied name is resolved
                    through, and the one for everything the lists send out
                    unproxied. A cell each because they are read as a pair —
                    a resolver set in one cell and not the other is half a
                    setting. Side by side on a card with the width for it,
                    one above the other on a dock that has not (see .rt-dns
                    and .settings-dock .rt-dns). -->
                <div v-if="!isCustom" class="dns-col">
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
                <div v-if="!isCustom" class="dns-col">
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
                <!-- 只在「自定义 DNS」这一页出现：它是一整页的内容，不是 DNS 解析页
                     上叠在解析器上的浮层。开关（使用自定义 DNS）仍在 DNS 页的开关框里，
                     决定这一页写的东西算不算数。 -->
                <div v-if="isCustom" class="dns-panel standalone">
                    <!-- 独立成页时，开关也在这里：这一页本身就是"要不要用自己写的 DNS"，
                         而其内容只有打开后才有意义。DNS 解析页上这个开关在开关框里。 -->
                    <!-- 开关读成一句话：名称、分隔点、然后是它此刻的状态。开着而对象有问题时
                         后半句就是那条问题（红字），关着时是"未启用…"的说明——两者互斥，
                         都跟在名称同一行，放不下时换行，不再各占一行。 -->
                    <div v-if="isCustom" class="jf-field dns-custom-switch">
                        <span class="dns-custom-line" :title="dnsObjectError || t('routing.dnsObjectHint')">
                            <span class="dns-custom-name">{{ t('routing.useDNSObject') }}</span>
                            <span v-if="!form.use_dns_object" class="dns-custom-note"
                                  :title="t('dns.customOff')">
                                · {{ t('dns.customOff') }}
                            </span>
                            <span v-else-if="dnsObjectError" class="dns-custom-warn"
                                  :title="dnsObjectError">· {{ dnsObjectError }}</span>
                        </span>
                        <label class="jf-check" :aria-label="t('routing.useDNSObject')">
                            <input type="checkbox" :checked="!!form.use_dns_object"
                                   @change="emit('editFlag', 'use_dns_object', ($event.target as HTMLInputElement).checked)"/>
                        </label>
                    </div>
                    <!-- The servers as rows, above the text rather than beside
                        it: this is the part of the section that can be read
                        without knowing sing-box's vocabulary, and the box
                        below is what remains for the rest of it. -->
                    <div class="dns-obj">
                        <div class="dns-obj-head">
                            <span>{{ t('dns.objServers') }}</span>
                            <button class="btn tiny" @click="testDnsServers"
                                    :disabled="probeBusy || dnsObjectShapeError || dnsServers.length === 0"
                                    :title="t('dns.testHint')">
                                <CheckCircleFilled class="ic"/>
                                {{ probeBusy ? t('dns.testing') : t('dns.testServers') }}
                            </button>
                            <button class="btn tiny" @click="addDnsServer"
                                    :disabled="dnsObjectShapeError">
                                <AddFilled class="ic"/>{{ t('dns.objAdd') }}
                            </button>
                        </div>
                        <div class="dns-card-grid">
                        <div v-for="(row, i) in dnsServers" :key="keptKeyOf(row, i)" class="dns-card"
                             :class="{'tint-ok': probeOf(row, i)?.ok, 'tint-bad': probeOf(row, i) && !probeOf(row, i)?.ok}"
                             :title="probeOf(row, i)?.message || ''">
                            <div class="dns-card-head">
                                <input class="dns-obj-in" :value="row.tag" placeholder="tag"
                                       :title="t('dns.objTag')" :aria-label="t('dns.objTag')"
                                       :spellcheck="false"
                                       @input="patchDnsServer(i, {tag: ($event.target as HTMLInputElement).value})"/>
                                <select class="dns-obj-in" :value="row.type" :title="t('dns.objType')"
                                        :aria-label="t('dns.objType')"
                                        @change="patchDnsServer(i, {type: ($event.target as HTMLSelectElement).value})">
                                    <option v-for="v in DNS_SERVER_TYPES" :key="v" :value="v">{{ v }}</option>
                                </select>
                                <button class="dns-obj-del" :title="t('btn.delete')"
                                        :aria-label="t('btn.delete')"
                                        @click="removeDnsServer(i)">
                                    <Delete2Filled class="ic"/>
                                </button>
                            </div>
                            <!-- fakeip 自己造地址：不要地址、路径与跳板，只要网段。 -->
                            <template v-if="row.type === 'fakeip'">
                                <label class="dns-card-f">
                                    <span :title="t('dns.objRange')">{{ t('dns.fRange') }}</span>
                                    <input class="dns-obj-in" :value="row.range4"
                                           :placeholder="DNS_FAKEIP_RANGE"
                                           :spellcheck="false"
                                           @input="patchDnsServer(i, {range4: ($event.target as HTMLInputElement).value})"/>
                                </label>
                                <label class="dns-card-f">
                                    <span :title="t('dns.objRange6')">{{ t('dns.fRange6') }}</span>
                                    <input class="dns-obj-in" :value="row.range6"
                                           :placeholder="t('dns.objRange6Ph')"
                                           :spellcheck="false"
                                           @input="patchDnsServer(i, {range6: ($event.target as HTMLInputElement).value})"/>
                                </label>
                            </template>
                            <template v-else-if="!dnsTypeResolvesItself(row.type)">
                                <label class="dns-card-f">
                                    <span :title="t('dns.objAddr')">{{ t('dns.fAddr') }}</span>
                                    <input class="dns-obj-in" :value="row.addr" placeholder="8.8.8.8:53"
                                           :spellcheck="false"
                                           @input="patchDnsServer(i, {addr: ($event.target as HTMLInputElement).value})"/>
                                </label>
                                <label v-if="dnsTypeUsesPath(row.type)" class="dns-card-f">
                                    <span :title="t('dns.objPath')">{{ t('dns.fPath') }}</span>
                                    <input class="dns-obj-in" :value="row.path" placeholder="/dns-query"
                                           :spellcheck="false"
                                           @input="patchDnsServer(i, {path: ($event.target as HTMLInputElement).value})"/>
                                </label>
                                <label class="dns-card-f">
                                    <span :title="t('dns.objDetour')">{{ t('dns.fDetour') }}</span>
                                    <input class="dns-obj-in" :value="row.detour" placeholder="proxy"
                                           :spellcheck="false"
                                           @input="patchDnsServer(i, {detour: ($event.target as HTMLInputElement).value})"/>
                                </label>
                                <label class="dns-card-f">
                                    <span :title="t('dns.objResolver')">{{ t('dns.fResolver') }}</span>
                                    <input class="dns-obj-in" :value="row.resolver" placeholder="dns-local"
                                           :spellcheck="false"
                                           @input="patchDnsServer(i, {resolver: ($event.target as HTMLInputElement).value})"/>
                                </label>
                            </template>
                        </div>
                        </div>
                        <!-- An address whose port is not one is not written: the row is
                            held as typed until it is fixed, and this says so. -->
                        <div v-if="portBad" class="rt-warn">{{ t('dns.objBadPort') }}</div>
                    </div>
                    <!-- 规则与服务器同一张表：一条规则 = 匹配键 + 值 + 去向（某个服务器或
                         reject）。带别的字段的规则（inbound、策略、logical…）不在这里改，
                        照原样写回。 -->
                    <div class="dns-obj">
                        <div class="dns-obj-head">
                            <span>{{ t('dns.rules') }}</span>
                            <button class="btn tiny" @click="addDnsRule"
                                    :disabled="dnsObjectShapeError || !canAddRule"
                                    :title="canAddRule ? '' : t('dns.ruleNeedServer')">
                                <AddFilled class="ic"/>{{ t('dns.ruleAdd') }}
                            </button>
                        </div>
                        <div class="dns-card-grid">
                        <div v-for="(rule, i) in dnsRules" :key="ruleKeyOf(rule, i)" class="dns-card"
                             :class="{'tint-ok': rule.kind !== '' && ruleOK(rule),
                                      'tint-bad': rule.kind !== '' && !ruleOK(rule)}"
                             :title="rule.kind === '' ? '' : (ruleOK(rule) ? t('dns.ruleOk') : t('dns.ruleBad'))">
                            <div class="dns-card-head">
                                <select v-if="rule.kind !== ''" class="dns-obj-in" :value="rule.kind"
                                        :title="t('dns.ruleMatch')" :aria-label="t('dns.ruleMatch')"
                                        @change="patchDnsRule(i, {kind: ($event.target as HTMLSelectElement).value})">
                                    <!-- 选项写「中文名 · key」：看得懂，也和下面 JSON 文本框里的
                                         字段名对得上——只写中文，抄来的配置片段就对不上了。 -->
                                    <option v-for="k in DNS_RULE_KINDS" :key="k" :value="k">
                                        {{ t(`dns.kind.${k}`) }} · {{ k }}
                                    </option>
                                </select>
                                <span v-else class="dns-rule-keep">{{ t('dns.ruleKeep') }}</span>
                                <button class="dns-obj-del" :title="t('btn.delete')" :aria-label="t('btn.delete')"
                                        @click="removeDnsRule(i)">
                                    <Delete2Filled class="ic"/>
                                </button>
                            </div>
                            <template v-if="rule.kind !== ''">
                                <label class="dns-card-f">
                                    <span :title="t('dns.ruleValues')">{{ t('dns.fValues') }}</span>
                                    <input class="dns-obj-in" :value="rule.values"
                                           :placeholder="rule.kind === 'query_type' ? '1 28 A AAAA' : '.example.com'"
                                           :spellcheck="false"
                                           @input="patchDnsRule(i, {values: ($event.target as HTMLInputElement).value})"/>
                                </label>
                                <span v-if="qtypeUnknown(rule).length" class="dns-card-warn">
                                    {{ t('dns.ruleQtypeUnknown') }} {{ qtypeUnknown(rule).join(' ') }}
                                </span>
                                <label class="dns-card-f">
                                    <span :title="t('dns.ruleTarget')">{{ t('dns.fTarget') }}</span>
                                    <select class="dns-obj-in" :value="rule.target"
                                            @change="patchDnsRule(i, {target: ($event.target as HTMLSelectElement).value})">
                                        <option v-for="opt in ruleTargets" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                                    </select>
                                </label>
                            </template>
                        </div>
                        </div>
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
            <div v-if="!isCustom" class="rt-tail">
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
        <div v-if="!isCustom" class="kind-box kind-switch">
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
            <!-- FakeIP：开关与网段是同一件事的两半，所以网段紧跟在这一行下面，
                 只在这一项打开时出现。它不替换上面两台解析器——分流照旧，只有没被
                 规则命中的 A/AAAA 从假地址段里答。 -->
            <div class="jf-field">
                <label :title="t('dns.fakeipHint')">{{ t('dns.fakeip') }}</label>
                <label class="jf-check">
                    <input type="checkbox" :checked="!!form.dns_fakeip"
                           @change="emit('editFlag', 'dns_fakeip', ($event.target as HTMLInputElement).checked)"/>
                </label>
            </div>
            <div v-if="form.dns_fakeip" class="jf-field">
                <label :title="t('dns.fakeipRangeHint')">{{ t('dns.fakeipRange') }}</label>
                <input class="rt-input" :value="form.dns_fakeip_range ?? ''"
                       :placeholder="DNS_FAKEIP_RANGE" :spellcheck="false"
                       @change="emit('edit', 'dns_fakeip_range', ($event.target as HTMLInputElement).value)"/>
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
            <!-- 「使用自定义 DNS」不在这里：它连同它打开的东西一起搬到了左栏自己的
                 「自定义 DNS」一页（同一个开关在该页顶部）。留在这一页，读者会在两处
                 看到同一个开关，而其中一处的旁边没有它所控制的内容。 -->
            <!-- DNS 缓存, at the foot: repeat names are answered by the
                forwarder itself for as long as their TTL allows, and the
                entries live under config/dns-cache beside the executable. The
                switch is the forwarder's — the core never reads it, and the
                card's own save applies it without a restart. -->
            <!-- 自定义 DNS 打开时，这一页的智能优选/智能切换与 FakeIP 都不参与解析：
                 它们改的是内置那三台服务器（remote_dns/direct_dns）或内置的 fakeip 服务器，
                 而自定义对象会整段替换掉它们。这行说清楚，免得读者以为开关没生效。 -->
            <p v-if="form.use_dns_object" class="rt-note">{{ t('dns.customOverrides') }}</p>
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
