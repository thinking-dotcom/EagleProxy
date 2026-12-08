<script lang="ts">
import {THEME_REMAP} from '../lib/theme';

// --- settings ---

// The last read of the settings file, at this module's scope so it outlives the
// dock: the next open paints from it before the wire has answered (see the
// dock's own obj state, and the note there about what a second open used to
// do). Written only from a fresh read, so a file edited by hand is what the
// fields settle to; and it holds the stamped copy — theme numbers already
// rearranged — because that is what the last open's fields really showed.
// （类型即 Dict = Record<string, unknown>；导出留在模块作用域，供 App 预热。）
export let settingsCache: Record<string, unknown> | null = null;

// The stamp the last open used to apply in line: the file is lifted to the
// current layout (old theme number through the remap, the stamp written in
// with the rest) the moment it is read. Lifting is now shared — the startup
// warm-up and the dock's own open both read the same file, and both would
// otherwise carry the same private half of the remap.
export const stampLayout = (s: Record<string, unknown>): Record<string, unknown> => {
    if (s.theme_schema !== '2') {
        const raw = Number(s.theme ?? 0);
        s.theme = String(THEME_REMAP[raw] ?? raw);
        s.theme_schema = '2';
    }
    return s;
};

// App 的启动预热：读到的设置经同一个 stamp 加工后放入缓存，让下一次打开
// 设置面板在应答回来之前就能画出来（原来是对模块级 settingsCache 的直接
// 赋值；拆分后缓存归本模块，经这个入口写入，语义不变）。
export function warmSettingsCache(s: Record<string, unknown>) {
    settingsCache = stampLayout(JSON.parse(JSON.stringify(s)));
}
</script>

<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref, watch, type Component, type CSSProperties, type Ref} from 'vue';
import * as API from "../../wailsjs/go/main/App";
import {setting} from "../../wailsjs/go/models";
import {getLang, t} from "../i18n";
import {tip} from "../tips";
import JsonForm from "../JsonForm.vue";
import Modal from "./Modal.vue";
import {applyRoute, errText} from "../lib/shared";
import {rsCategoryOf, type Dict} from "../lib/metrics";
import {buildCustomPalette, computedHex, cssHex, CUSTOM_GROUND, CUSTOM_HUE, CUSTOM_VARS, hexOf, HOVER_DEFAULT, HOVER_VAR, hueHex, hueOf, pickedColor, readAccent, readCustomPalette, readVeil, scaleFromIndex, scaleIndex, THEMES, toneOf, UI_SCALE_CELLS, UI_SCALE_MAX, UI_SCALE_MIN, VEIL_DEFAULT, VEIL_MAX, VEIL_MIN, wearAccent, wearHover, wearVeil} from "../lib/theme";
import Knob from './Knob.vue';
import {FRAME_KEYS, GROUP_FULL_ROW, GROUP_IN_STARTUP, LANGUAGES, rememberLanguage, ROUTING_SLIDE, SETTING_GROUPS, SETTING_HIDDEN, SETTING_SECTIONS, startLanguage} from "../lib/settings-meta";
import {canonicalHotkey} from "../lib/jsonform";
import {appBg, fileToBgUrl, onAppBg, setAppBg} from "../lib/appbg";
import TunCard from "./settings/TunCard.vue";
import RoutingCard from "./settings/RoutingCard.vue";
import DnsCard from "./settings/DnsCard.vue";
import RuleSetsCard from "./settings/RuleSetsCard.vue";
import {BookmarksFilled, CodeFilled, EarthFilled, FolderOpenFilled, GaugeFilled, KeyboardFilled, LayersFilled, NetworkFilled, PluginFilled, RouteFilled, Settings3Filled, TerminalBoxFilled} from '../lib/icons';

// React -> Vue 迁移说明：
// - onClose/notify/onLanguage 改为事件（close/notify/language）；
//   uiScale/theme/egress 是受控值，映射为 defineModel（v-model:ui-scale 等，
//   事件名 update:uiScale / update:theme / update:egress）。
// - onChangeSettings 会被 await、onDnsLatency 是函数式更新（往 App 已有的
//   map 里合并），二者保留为函数 prop，名字不变。
// - 其余 useState -> ref，useMemo -> computed，useEffect/useLayoutEffect ->
//   watch/onMounted/onBeforeUnmount，useRef -> 模板 ref 或普通变量，
//   createPortal -> Teleport，children/extraRows -> 插槽。
const props = defineProps<{
    onChangeSettings: () => Promise<void>;
    // A count of the times the routing profile on disk has been rewritten behind this card
    // — the smart pick's timer does it (see App). Handed down rather than watched, because a
    // file has no way to tell anyone it changed.
    routeTick: number;
    // What the last round measured, and the way to publish a round made from in here: the
    // card's own button measures too, and the ranking belongs to the app rather than to
    // whichever copy of the profile is on screen.
    dnsLatency: Record<string, number>;
    // A setter rather than a plain callback: a round publishes into the map that is already
    // there, and the two tables' buttons can be pressed one after the other without the
    // second round's reading of it overwriting the first's numbers.
    onDnsLatency: (set: (prev: Record<string, number>) => Record<string, number>) => void;
    // Whether a node is up right now. The DNS card reads it to say why the foreign half of
    // its table is empty: that half is measured through the tunnel (see App.TestDNS), so
    // until something is running there is nothing for it to be measured through. Handed
    // down for the same reason tunOn is — the app owns that state.
    nodeOn: boolean;
    // Whether TUN is the mode in place right now. Only the TUN card reads it, and only to
    // say which of its rows are in force: the builder writes them for a tun front-end or
    // not at all (see BuildVPNConfig in the Go side). Handed down rather than read here
    // because the two rail switches own that state and a second copy could disagree.
    tunOn: boolean;
    // Which card the caller opened this dialog for. The rail's routing button asks for
    // the routing card by name rather than for the dialog in general, and the card is
    // scrolled to rather than left below the fold.
    focus?: 'routing';
    // The size a fresh install opens at — the system's own text scale, clamped
    // into the slider's range. The double click hands it back, so "default"
    // keeps meaning what it meant on first run: the machine's own size.
    systemScale: number;
    // Whether this is a page inside the workspace (see Workspace.vue) rather
    // than a panel of its own. Embedded, the window around it carries the head
    // and the ways out, so this one brings only its two columns and does not
    // close itself on a press outside or on Escape.
    embedded?: boolean;
}>();

// The interface size, which lives in the app rather than in this form (it is written
// straight to the root font and localStorage — see uiScale). Handed down like the
// routing request is, because the control belongs to this dialog and the state does
// not.
const uiScale = defineModel<number>('uiScale', {required: true});
// The theme is the other half of the same arrangement as the type scale: it lives
// in the app (it is an attribute on the document, see App.vue) but the control
// belongs to this dialog, and the choice is written into the object being edited
// so that 保存 is what persists it.
const theme = defineModel<string>('theme', {required: true});
// The outbound mode and the way to change it. The routing card draws the same three
// choices the status bar does, and clicking a card there has to be the same act as
// picking the mode here — so the mode and its setter are handed down rather than
// kept in a second copy that could disagree with the bar.
const egress = defineModel<string>('egress', {required: true});

// onClose -> 'close'；notify -> 'notify'；onLanguage -> 'language'。
const emit = defineEmits<{
    close: [];
    notify: [t: string, k?: 'ok' | 'err'];
    language: [code: number];
}>();

// The language is the third of these arrangements: it lives in the app (a table behind
// i18n's t, see i18n.ts) rather than in the settings object this form edits, and it is
// the one setting that has to take effect while it is being set — a reader who cannot
// read the words on screen is exactly the reader choosing a language. So the choice is
// written into the object being edited for 保存 to persist, and handed up for the
// window to wear now (see applyLanguage in App).

// What the last open read out of the settings file, kept between opens at the
// module's own scope. The dock is a window of fields below the hand-written
// cards, and none of those fields exist until the object arrives: a reader who
// opens the dock twice in a run otherwise learns that the second window paints
// its cards one by one as the wire answers, which is a queue, not a window.
// The cache is only the first coat — the fresh read replaces it in the open's
// own effect — so an edited file is what this window ends up showing.
// Type is safe as a copy the last open made after its own rearranging.
const dataDir = ref('');
const corePath = ref('');
const obj = ref<Dict | null>(settingsCache ? JSON.parse(JSON.stringify(settingsCache)) : null);
const extraCores = ref<Record<string, string>>({});
const autoStart = ref(false);
// A version number bumped whenever the language changes: the three hand-written
// cards downstream (routing, DNS, rule sets) receive it as a prop so a language
// switch re-renders them and their t() words are re-spoken. Vue skips a child
// whose watched props it believes unchanged — the React version re-rendered
// everything on any state change, so it never had this hole.
const langTick = ref(0);
watch(() => obj.value?.language, () => { langTick.value++; });
// What the window is actually wearing. A file holding the zero a fresh install starts
// from does not mean Chinese: start-up asks the machine (see startLanguage in App),
// and the pill has to say the language the reader sees rather than the sentinel the
// file happens to hold. A picked language is remembered outside the file, so the same
// call keeps answering with the reader's choice for the rest of the session.
const shownLanguage = computed(() => Number(obj.value?.language ?? 0) || startLanguage(0));
// The reader's own palette: one colour and one ground, both edited in the card and
// applied the moment either changes. There is nothing to save and no panel to
// dismiss — a palette is one pick, and a pick that needed a dialog, a save and a
// close to take effect read as a form rather than as a colour.
const storedHue = (): number => {
    const p = readCustomPalette();
    if (!p) return 210;
    const h = Number(p[CUSTOM_HUE] ?? (p['--accent'] || '').match(/\((\d+),/)?.[1]);
    return Number.isFinite(h) ? h : 210;
};
// The field opens on the colour the window is actually wearing: the picked hex while
// the custom palette is in force, the worn theme's own accent otherwise. A leftover
// pick from a palette nobody wears was a field showing a colour the window did not
// have on — the very thing that read as "why light blue on a black theme".
const storedColor = (): string => {
    if (theme.value === 'custom') {
        const p = readCustomPalette();
        const picked = p ? pickedColor(p) : '';
        if (picked) return picked;
    }
    return computedHex('--accent', hueHex(storedHue()));
};
const toneColor = ref(storedColor());
let wearingTone = false;
watch(theme, t2 => {
    const idx = THEMES.findIndex(x => x.id === t2);
    if (idx >= 0 && obj.value && String(obj.value.theme ?? '') !== String(idx)) {
        obj.value = {...obj.value, theme: String(idx)};
    }
    if (wearingTone) return;
    toneColor.value = storedColor();
    hoverColor.value = readHoverColor();
    syncHueDials();
}, {flush: 'post'});

const CUSTOM_INDEX = String(THEMES.findIndex(x => x.id === 'custom'));
let toneFrame = 0;
let toneSettle: number | undefined;

const paintTone = () => {
    toneFrame = 0;
    const pal = buildCustomPalette(toneColor.value);
    for (const k of CUSTOM_VARS) {
        const v = pal[k];
        if (typeof v === 'string') document.documentElement.style.setProperty(k, v);
    }
    document.documentElement.setAttribute('data-variant', pal[CUSTOM_GROUND] === 'pale' ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', 'custom');
    clearTimeout(toneSettle);
    toneSettle = window.setTimeout(() => {
        const bg = cssHex(pal['--bg'] ?? '');
        if (bg) API.SetWindowBackground(bg).catch(() => { /* an old backend without the binding */ });
    }, 180);
};

const wearTone = () => {
    const pal = buildCustomPalette(toneColor.value);
    try { window.localStorage.setItem('custom-palette', JSON.stringify(pal)); } catch { /* private mode keeps its silence: this palette lives for the run */ }
    wearingTone = true;
    try {
        if (theme.value !== 'custom') theme.value = 'custom';
        if (obj.value && String(obj.value.theme ?? '') !== CUSTOM_INDEX) {
            obj.value = {...obj.value, theme: CUSTOM_INDEX};
        }
    } finally {
        Promise.resolve().then(() => { wearingTone = false; });
    }
    if (!toneFrame) toneFrame = requestAnimationFrame(paintTone);
};
// The hover surface, as its own field: the colour a row, a menu item or a button
// paints under the pointer (see --hover-bg in 01-theme.css). It follows the same
// shape the theme colour keeps — a field, and it applies while it is being picked.
//
// The band a hover colour is kept inside. A hover is a surface a row wears under
// the pointer, so it must stay a surface — but a colour with no saturation or no
// light left in it is not a colour the eye can name: the old floors (42% / 14%)
// turned the dial's answer into near-black (#331529), which on a dark ground reads
// as nothing happening. So both the preset and whatever the dial writes live in a
// band that is vivid enough to see and dark enough to carry text.
const HOVER_SAT_FLOOR = 60;
const HOVER_LIGHT_FLOOR = 24;
const HOVER_LIGHT_CEIL = 72;
// What the field reads: the layer the document is really wearing — a stored choice,
// or the preset. Lifting an old near-black into the vivid band is the dial's job
// (see setHoverHue); doing it here changed the colour every time the panel opened.
const readHoverColor = () => {
    // 只读：原来这里会把"提亮后"的颜色写回去，于是**打开一次设置面板就改了悬停色**，
    // 哪怕一根手指都没碰那个旋钮。提亮只在真正转动旋钮时发生（见 setHoverHue），
    // 读数与文档实际穿着的颜色因此始终一致。
    return computedHex(HOVER_VAR, HOVER_DEFAULT);
};
const hoverColor = ref(readHoverColor());

// ---- the three dials ----
// Each of these settings is one number between two ends, which is what a needle is
// a picture of: the type scale over its range, and a colour over the wheel. The
// values themselves are unchanged — the scale still walks the same cells, a colour
// keeps the saturation and lightness it had — only the way they are set has moved
// from a row of cells and two system pickers to three dials.
const scaleNorm = computed({
    get: () => scaleIndex(uiScale.value) / (UI_SCALE_CELLS - 1),
    set: (v: number) => { uiScale.value = scaleFromIndex(Math.round(v * (UI_SCALE_CELLS - 1))); },
});
const sysScaleNorm = computed(() => scaleIndex(props.systemScale) / (UI_SCALE_CELLS - 1));

// The two colour dials. Their position is kept here rather than derived from the
// colour on every read, and that is not a shortcut: a grey has no hue — an 8-bit hex
// at 2% saturation rounds every turn of the dial back to the same colour, so the
// needle snapped home and the dial could not be turned at all.
//
// A dial for a colour needs a colour that carries a hue, and a colour only carries
// one away from the ends of the lightness axis: at 0% every hue is black and at 100%
// every hue is white, so a palette picked at #000000 turned its dial and kept its
// value — the readout stayed #000000 while the needle moved. Saturation and
// lightness are therefore held inside the band where a hue survives the round trip,
// and the dial's own position is what the reader is turning.
const HUE_FLOOR = 12;
const LIGHT_FLOOR = 8;
const LIGHT_CEIL = 92;
const withHue = (hex: string, v: number) => {
    const {s, l} = toneOf(hex);
    return hexOf(
        Math.round(v * 360) % 360,
        Math.max(s, HUE_FLOOR),
        Math.min(LIGHT_CEIL, Math.max(LIGHT_FLOOR, l)),
    );
};
const toneHue = ref(hueOf(toneColor.value) / 360);
const hoverHue = ref(hueOf(hoverColor.value) / 360);
const syncHueDials = () => {
    toneHue.value = hueOf(toneColor.value) / 360;
    hoverHue.value = hueOf(hoverColor.value) / 360;
};
// 悬停面本来近乎无色（深色主题 #151518 的饱和度只有 6%），只转色相时
// 结果全是一团团几乎一样的近黑，看上去像没反应。转它的时候把饱和度与
// 亮度提到色相能看出来的区间：深色地面上一片带色相的暗面，浅色地面上
// 一片带色相的淡面。
const setHoverHue = (v: number) => {
    hoverHue.value = v;
    const {s, l} = toneOf(hoverColor.value);
    hoverColor.value = hexOf(
        Math.round(v * 360) % 360,
        Math.max(s, HOVER_SAT_FLOOR),
        Math.min(HOVER_LIGHT_CEIL, Math.max(HOVER_LIGHT_FLOOR, l)),
    );
    wearHover(hoverColor.value);
};

// 选中颜色：被选中的行、按钮与边框的颜色（--accent）。和悬停色一样自己
// 存一份，换主题后由 App 重新穿上。
const accentColor = ref(readAccent() || computedHex('--accent', '#4f9cf9'));
// 双击复位：两个颜色旋钮回到"主题自带"——摘掉自己穿的那一层，让主题的值回来。
// 颜色没有"默认色"这个数，所以复位由这里做（Knob 收 reset-value=null 时发 reset）。
const resetHover = () => {
    wearHover('');
    hoverColor.value = computedHex(HOVER_VAR, HOVER_DEFAULT);
    syncHueDials();
};
const accentHue = ref(hueOf(accentColor.value) / 360);
const setAccentHue = (v: number) => {
    accentHue.value = v;
    accentColor.value = withHue(accentColor.value, v);
    wearAccent(accentColor.value);
};

const resetAccent = () => {
    wearAccent('');
    accentColor.value = computedHex('--accent', '#4f9cf9');
    accentHue.value = hueOf(accentColor.value) / 360;
};

// 面板磨砂：背景图上那层半透明面板底的浓度。像悬停色一样随选随生效，
// 住在 localStorage，不进设置文件；只有铺了背景图时看得见。
const veilPct = ref(readVeil());
const veilNorm = computed({
    get: () => (veilPct.value - VEIL_MIN) / (VEIL_MAX - VEIL_MIN),
    set: (v: number) => {
        veilPct.value = Math.round(VEIL_MIN + v * (VEIL_MAX - VEIL_MIN));
        wearVeil(veilPct.value);
    },
});
const veilReset = (VEIL_DEFAULT - VEIL_MIN) / (VEIL_MAX - VEIL_MIN);

// 程序背景图：图片存进 exe 同级的 bg_img，重启后恢复；设置页那一格因此一直
// 显示当前选中的图。选择/清除的落盘与铺底都在 lib/appbg 里。
const bgUrl = ref(appBg());
onBeforeUnmount(onAppBg(url => { bgUrl.value = url; }));
const bgInput = ref<HTMLInputElement | null>(null);
const pickBg = () => bgInput.value?.click();
const applyBg = (url: string) => { bgUrl.value = url; setAppBg(url); };
const onBgFile = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    // 读取失败时保留原来的背景，不要把已经选好的图清掉。
    fileToBgUrl(file).then(url => { if (url) applyBg(url); });
    // 同一个文件再选一次也要触发 change。
    input.value = '';
};
const clearBg = () => applyBg('');

// The rule sets the active profile refers to, together with what is on disk. Loaded
// here rather than read out of the settings object, because half of that answer is
// the file system rather than the settings file.
const ruleSets = ref<{tag: string; url: string; needed: boolean; local: boolean; size: number; modified: string; country: string}[]>([]);
// Which of them have a newer copy at their source than the one on disk, as the last
// check said. Checked beside every read of the list: the card is the only place a
// stale rule set is visible, so the check rides the same refresh.
const rsUpdates = ref<Record<string, boolean>>({});
const rsBusy = ref(false);
// The card is cut into bars by category — 中国 (CN), one bar each — because the add
// button belongs to a category: rules picked from a bar's own button are filed under
// that bar's country without the reader spelling it out every time. Derived from the
// list rather than stored, so a country is a bar exactly as long as something in the
// card belongs to it; with nothing on the card at all there is the one bar, nameless,
// whose button asks in the dialog as it always did.
const rsCats = computed(() => {
    void getLang();
    if (ruleSets.value.length === 0) return [{key: '', label: '', code: ''}];
    const seen: {key: string; label: string; code: string}[] = [];
    for (const rs of ruleSets.value) {
        const cat = rsCategoryOf(rs);
        if (!seen.some(s => s.key === cat.key)) seen.push(cat);
    }
    seen.sort((a, b) => a.key === '' ? 1 : b.key === '' ? -1 : a.label.localeCompare(b.label));
    return seen;
});
// The import the reader is part-way through: the files the native picker handed back,
// and the country they have been — or are about to be — asked for. null is no import
// in progress, which is also what closes the small window.
const rsAdd = ref<string[] | null>(null);
const rsCountry = ref('');
// The inbound port's probe and what it last said. Held rather than read on every
// render, because opening a listener to answer a question is an action rather than a
// display.
const portNote = ref('');
const portOk = ref(true);
const portBusy = ref(false);

// Rule sets are the one part of routing that fails without saying so: a .srs that
// never downloads is a rule that quietly never matches, and the core reports nothing.
// Reading the list back after every action is what keeps the card honest — the
// download lands in the same directory the reader can open beside it.
let rsLoadSeq = 0;
const refreshRuleSets = async () => {
    const seq = ++rsLoadSeq;
    try {
        const list = await API.RuleSets();
        if (seq !== rsLoadSeq) return;
        ruleSets.value = list;
    } catch {
        if (seq !== rsLoadSeq) return;
        // A read that failed is not "there are no rule sets": the previous answer stays
        // on screen rather than inviting a re-download of everything.
    }
    try {
        const updates = await API.RuleSetUpdates() ?? {};
        if (seq !== rsLoadSeq) return;
        rsUpdates.value = updates;
    } catch {
        if (seq !== rsLoadSeq) return;
        rsUpdates.value = {};
    }
};

// One tag at a time: the card-level "download everything missing" row is gone, and
// every entry that used to feed it (a category bar, a row) names its own tag.
const downloadRuleSet = async (tag: string) => {
    if (rsBusy.value) return;
    rsBusy.value = true;
    try {
        await API.DownloadRuleSet(tag);
        emit('notify', tip('ruleset.downloaded', tag));
        await refreshRuleSets();
    } catch (e) {
        emit('notify', errText(e), 'err');
    } finally {
        rsBusy.value = false;
    }
};

// 一个分类的一键动作：missing 只拉没下载的，update 只拉上游有新版本的。
// 两件事分开，按钮上写的字才和按下之后发生的事一致——原来一个"下载"按钮
// 同时干这两件事，手上只有旧版本时它也在说"下载"，读起来像文件不存在。
const downloadRuleSetCat = async (key: string, mode: 'missing' | 'update' = 'missing') => {
    if (rsBusy.value) return;
    const tags = ruleSets.value
        .filter(rs => rsCategoryOf(rs).key === key)
        .filter(rs => mode === 'update' ? (rs.local && rsUpdates.value[rs.tag]) : !rs.local)
        .map(rs => rs.tag);
    if (tags.length === 0) {
        emit('notify', tip(mode === 'update' ? 'ruleset.noUpdates' : 'ruleset.nothingMissing'));
        return;
    }
    rsBusy.value = true;
    let n = 0;
    try {
        for (const tag of tags) {
            try {
                await API.DownloadRuleSet(tag);
                n++;
            } catch (e) {
                emit('notify', errText(e), 'err');
            }
        }
        if (n > 0) emit('notify', tip('ruleset.downloadedAll', n));
        await refreshRuleSets();
    } finally {
        rsBusy.value = false;
    }
};

const removeRuleSet = async (tag: string) => {
    if (rsBusy.value) return;
    rsBusy.value = true;
    try {
        await API.RemoveRuleSet(tag);
        emit('notify', tip('ruleset.removed', tag));
        await refreshRuleSets();
    } catch (e) {
        emit('notify', errText(e), 'err');
    } finally {
        rsBusy.value = false;
    }
};

const pickRuleSetFiles = async (defaultCountry = '') => {
    try {
        const paths = await API.PickRuleSetFiles();
        if (!paths || paths.length === 0) return;
        rsCountry.value = defaultCountry;
        rsAdd.value = paths;
    } catch (e) {
        emit('notify', errText(e), 'err');
    }
};

const importRuleSets = async () => {
    if (!rsAdd.value || rsBusy.value) return;
    rsBusy.value = true;
    try {
        const n = await API.ImportRuleSets(rsAdd.value, rsCountry.value.trim());
        emit('notify', tip('ruleset.imported', n));
        rsAdd.value = null;
        await refreshRuleSets();
    } catch (e) {
        emit('notify', errText(e), 'err');
    } finally {
        rsBusy.value = false;
    }
};

const checkInboundPort = async () => {
    if (portBusy.value || !obj.value) return;
    const raw = portDraft.value;
    const portToCheck = raw !== null ? Number(raw) : Number(obj.value.inbound_socks_port ?? 0);
    const valid = Number.isInteger(portToCheck) && portToCheck >= 1 && portToCheck <= 65535
        && (raw === null || raw.trim() !== '');
    // An empty or half-typed draft is not port 0: asking the backend about 0 answered
    // "invalid port" under the "held by something else" sentence, which described
    // neither the field nor a real conflict.
    if (!valid) {
        portOk.value = false;
        portNote.value = t('port.invalid');
        return;
    }
    if (raw !== null) commitPort();
    portBusy.value = true;
    try {
        const st = await API.CheckInboundPort(String(obj.value.inbound_address ?? ''), portToCheck);
        const about = t('port.about', st.address, st.port);
        portOk.value = st.free || st.ours;
        portNote.value = st.free ? t('port.available') + about
            : st.ours ? t('port.ours') + about
                : t('port.used') + (st.error || '');
    } catch (e) {
        portOk.value = false;
        portNote.value = errText(e);
    } finally {
        portBusy.value = false;
    }
};

const pickFreePort = async () => {
    if (portBusy.value) return;
    const draftBefore = portDraft.value;
    portBusy.value = true;
    try {
        const p = await API.FreeInboundPort();
        if (portDraft.value === draftBefore) portDraft.value = null;
        if (obj.value) obj.value = {...obj.value, inbound_socks_port: p};
        portOk.value = true;
        portNote.value = `${t('port.picked')} ${p}`;
    } catch (e) {
        portOk.value = false;
        portNote.value = errText(e);
    } finally {
        portBusy.value = false;
    }
};

const hotkeyClash = ref<{combo: string; owner: string | null} | null>(null);

// The raw object cut into the subjects SETTING_GROUPS names, in that order, with
// everything the table does not know about collected into one last group. Built
// from the object rather than from the table alone, so a key the file does not
// have simply makes no row — instead of an empty card or a row of nothing.
const jsonGroups = computed(() => {
    if (!obj.value) return [];
    const named = new Set(SETTING_GROUPS.flatMap(g => g.keys));
    const out: {title: string; value: Dict; fullRow?: string[]; note?: string}[] = [];
    for (const g of SETTING_GROUPS) {
        const sub: Dict = {};
        for (const k of g.keys) if (k in obj.value) sub[k] = obj.value[k];
        if (Object.keys(sub).length > 0) {
            out.push({title: g.title, value: sub,
                      fullRow: GROUP_FULL_ROW[g.title], note: g.note});
        }
    }
    const rest: Dict = {};
    for (const k of Object.keys(obj.value)) {
        if (!named.has(k) && !SETTING_HIDDEN.has(k)) rest[k] = obj.value[k];
    }
    if (Object.keys(rest).length > 0) out.push({title: 'settings.group.misc', value: rest});
    return out;
});

// Those groups cut in two: the ones that stand as cards of their own, and the rows the
// startup card carries (see GROUP_IN_STARTUP). Kept apart because the nav is one entry
// per slide and a card's place in the carousel is its index in that list — a group
// drawn inside another card must not take a place in it, or every slide after it
// would stand one step away from where the carousel thinks it is.
const jsonSlides = computed(
    () => jsonGroups.value.filter(g => g.title !== GROUP_IN_STARTUP));
const startupRows = computed(
    () => jsonGroups.value.filter(g => g.title === GROUP_IN_STARTUP));

// The two frames of one card, named by what the card holds (see FRAME_KEYS). Read
// here rather than at the call sites so the words track the language like
// everything else on the sheet does.
const framesOf = (title: string) => {
    const keys = FRAME_KEYS[title];
    if (!keys) return undefined;
    return {
        text: keys.text ? t(keys.text) : undefined,
        switch: keys.switch ? t(keys.switch) : undefined,
    };
};

// 字号、主题色与悬停色现在都是旋钮（见 Knob.vue）：拖动、方向键与双击复位由
// 那个组件自己处理，这里只剩把它们接到各自的设置上（见 scaleNorm / toneHue /
// hoverHue 三个 computed）。

let alive = true;
const tunCardRef = ref<InstanceType<typeof TunCard> | null>(null);
const dataDirTick = ref(0);
const initObjSnap = obj.value ? JSON.stringify(obj.value) : null;
let loadSeq = 0;

const loadSettings = async (forceReplace = false) => {
    const seq = ++loadSeq;
    let prefetched = {dir: '', core: '', start: false, ok: false};
    const others = Promise.all([
        API.GetDataDir(),
        API.GetCorePath(),
        API.GetAutostart(),
    ]).then(([dir, core, start]) => {
        if (!alive || seq !== loadSeq) return;
        prefetched = {dir, core, start, ok: true};
        dataDir.value = dir;
        appliedDataDir.value = dir;
        corePath.value = core;
        autoStart.value = start;
    }).catch(e => { console.error('settings dock prefetch failed:', e); });
    let s: Dict;
    try {
        s = (await API.GetSettings()) as Dict;
    } catch (e) {
        if (alive && seq === loadSeq) emit('notify', errText(e), 'err');
        return;
    }
    if (!alive || seq !== loadSeq) return;
    const o: Record<string, any> = stampLayout(JSON.parse(JSON.stringify(s)));
    settingsCache = JSON.parse(JSON.stringify(o));
    const editedEarly = !forceReplace && initObjSnap !== null && obj.value !== null && JSON.stringify(obj.value) !== initObjSnap;
    const initialExtra = (() => {
        try { return o.extraCore?.core_map ? JSON.parse(o.extraCore.core_map) : {}; } catch { return {}; }
    })();
    if (!editedEarly) {
        obj.value = JSON.parse(JSON.stringify(o));
        extraCores.value = JSON.parse(JSON.stringify(initialExtra));
    } else {
        // The reader typed before the read answered: the object on screen is the cached
        // copy they have edited, and that cached copy — not the read — is what the save
        // below must diff against. With the read as its baseline the whole cache was
        // written back over it, including whatever another path had changed meanwhile.
        // The extra cores are not part of what they edited in that window; they take
        // the read's answer so their unrelated rows are not rewritten either.
        extraCores.value = JSON.parse(JSON.stringify(initialExtra));
    }
    void refreshRuleSets();
    await others;
    if (!alive || seq !== loadSeq) return;
    baselineRef = (editedEarly && initObjSnap ? JSON.parse(initObjSnap) : JSON.parse(JSON.stringify(o))) as Dict;
    writtenSettings = JSON.stringify([o, prefetched.ok ? prefetched.start : autoStart.value, prefetched.ok ? prefetched.core : corePath.value, initialExtra]);
    loadedRef = true;
    loaded.value = true;
    if (settingsSignature() !== writtenSettings) {
        dirtySettings = true;
        saveSettings();
    }
};

onMounted(() => { void loadSettings(false); });

const persist = async () => {
    const problems: unknown[] = [];
    {
        try {
            await API.SetCorePath(corePath.value.trim());
            probeCore();
        } catch (e) {
            problems.push(e);
        }
    }
    try {
        await API.SetAutostart(autoStart.value);
    } catch (e) {
        problems.push(e);
    }
    if (obj.value) {
        const snapshot = JSON.parse(JSON.stringify(obj.value)) as Dict;
        const before: Dict = baselineRef ?? {};
        const changed: Dict = {};
        for (const k of Object.keys(snapshot)) {
            if (JSON.stringify(snapshot[k]) !== JSON.stringify(before[k])) changed[k] = snapshot[k];
        }
        changed.theme_schema = snapshot.theme_schema;
        changed.theme = snapshot.theme;
        let fresh: Dict;
        try {
            fresh = (await API.GetSettings()) as Dict;
        } catch {
            fresh = before;
        }
        const merged: Dict = {
            ...fresh,
            ...changed,
            extraCore: {...((snapshot.extraCore as Dict) ?? {}), core_map: JSON.stringify(extraCores.value)},
        };
        await API.UpdateSettings(new setting.Setting(merged));
        settingsCache = stampLayout(JSON.parse(JSON.stringify(merged)));
        baselineRef = snapshot;
    }
    await props.onChangeSettings();
    if (problems.length) throw problems[0];
};

let dataDirBusy = false;
const commitDataDir = async () => {
    const want = dataDir.value.trim();
    if (dataDirBusy || !want || want === appliedDataDir.value) return;
    dataDirBusy = true;
    try {
        await API.SetDataDir(want);
        appliedDataDir.value = want;
        await props.onChangeSettings();
        if (!alive) return;
        loaded.value = false;
        loadedRef = false;
        dirtySettings = false;
        routePending = false;
        writtenSettings = null;
        writtenRoute = null;
        baselineRef = null;
        dataDirTick.value++;
        await loadSettings(true);
        await refreshRoutes(true);
        probeCore(true);
    } catch (e) {
        if (alive) {
            emit('notify', errText(e), 'err');
            dataDir.value = appliedDataDir.value;
        }
    } finally {
        dataDirBusy = false;
    }
};

let loadedRef = false;
let busyRef = false;
const loaded = ref(false);
const appliedDataDir = ref('');
let baselineRef: Dict | null = null;
let dirtySettings = false;
let routePending = false;

const settingsSignature = () => JSON.stringify([obj.value, autoStart.value, corePath.value, extraCores.value]);
let writtenSettings: string | null = null;
const saveSettings = () => {
    if (busyRef || !loaded.value) return;
    const writing = settingsSignature();
    if (writing === writtenSettings) {
        dirtySettings = false;
        return;
    }
    busyRef = true;
    dirtySettings = false;
    (async () => {
        let landed = false;
        try {
            await persist();
            writtenSettings = writing;
            landed = true;
        } catch (e) {
            emit('notify', errText(e), 'err');
        } finally {
            busyRef = false;
            if (landed && (dirtySettings || (loaded.value && settingsSignature() !== writtenSettings))) saveSettings();
        }
    })();
};

watch([obj, autoStart, corePath, extraCores, loaded], (_, __, onCleanup) => {
    if (!loaded.value || !loadedRef) return;
    if (settingsSignature() === writtenSettings) return;
    dirtySettings = true;
    const timer = window.setTimeout(saveSettings, 650);
    onCleanup(() => window.clearTimeout(timer));
});

const flushPendingEdits = () => {
    const active = document.activeElement as HTMLElement | null;
    if (active && dockRef.value?.contains(active)) active.blur();
    commitAddr();
    commitPort();
    tunCardRef.value?.flushDraft();
    if (loaded.value && (dirtySettings || settingsSignature() !== writtenSettings)) {
        saveSettings();
    }
    if (routePending || (routeForm.value && activeRoute.value && writtenRoute?.profile === activeRoute.value && JSON.stringify(routeForm.value) !== writtenRoute.text)) {
        routePending = false;
        void writeRoute();
    }
};

onBeforeUnmount(() => {
    alive = false;
    if (toneFrame) cancelAnimationFrame(toneFrame);
    clearTimeout(toneSettle);
    flushPendingEdits();
    void commitDataDir();
});

const pickCore = async () => {
    try {
        const p = await API.PickCoreFile();
        if (p) corePath.value = p;
    } catch (e) {
        emit('notify', errText(e), 'err');
    }
};

// The cores sitting in the program's own folder and in the sing-box/ one beside it —
// plus whatever folder the path points into — so switching between the builds there is
// a pick rather than a retyped path. Polled while the dock is open: a core copied in
// beside the others shows up without reopening the panel.
const cores = ref<string[]>([]);
// The file's name without the extension every core here carries anyway: the field is
// narrow, and the whole path rides the tooltip.
const coreName = (p: string) => p ? p.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '') : 'sing-box';
// The folder a core sits in, as the one word a label can carry: the listing writes its
// paths relatively ("sing-box\sing-box.exe"), and the last segment says which folder
// that is without repeating the path the tooltip already holds.
const coreFolder = (p: string) => {
    const cut = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
    return cut < 0 ? '' : p.slice(0, cut).replace(/^.*[\\/]/, '');
};
// The field's current value first, so it stays the selected entry even when the folder
// it names cannot be read — and one entry per path, because the same core can be written
// absolutely in the file and relatively by the listing. Two *different* cores can share
// a file name (one beside the program, one in the sing-box/ folder), and de-duping on
// the name alone made one of them unreachable: the folder joins the label when the name
// by itself would not say which is which.
const normPath = (p: string) => p.replace(/\\/g, '/').toLowerCase();
const coreChoices = computed(() => {
    const seen: string[] = [];
    const sameCore = (a: string, b: string) => {
        const na = normPath(a), nb = normPath(b);
        if (na === nb) return true;
        if (!na || !nb) return false;
        return na.endsWith('/' + nb) || nb.endsWith('/' + na);
    };
    const rows = [corePath.value, ...cores.value].filter(p => {
        if (seen.some(s => sameCore(s, p))) return false;
        seen.push(p);
        return true;
    }).map(value => ({value, label: coreName(value), dir: coreFolder(value)}));
    const count: Record<string, number> = {};
    for (const r of rows) if (r.value) count[r.label] = (count[r.label] ?? 0) + 1;
    return rows.map(r => (count[r.label] > 1 && r.dir ? {...r, label: `${r.label} — ${r.dir}`} : r));
});
const coreDirOf = (p: string) => /[\\/]/.test(p) ? p.replace(/[\\/][^\\/]*$/, '') : '';
let coresLoadSeq = 0;
const refreshCores = async () => {
    const seq = ++coresLoadSeq;
    try {
        const list = await API.ListCoreFiles(coreDirOf(corePath.value));
        if (alive && seq === coresLoadSeq) cores.value = list;
    } catch {
        if (alive && seq === coresLoadSeq) cores.value = [];
    }
};
const coreOpen = ref(false);
const coreWrap = ref<HTMLElement | null>(null);
const pickCoreChoice = (v: string) => {
    coreOpen.value = false;
    corePath.value = v;
};
const coreVer = ref('');
let probedPath = '';
let probeSeq = 0;
const probeCore = (force = false) => {
    const p = corePath.value.trim();
    if (!force && p === probedPath) return;
    probedPath = p;
    const seq = ++probeSeq;
    API.CoreVersion()
        .then(v => { if (alive && seq === probeSeq) coreVer.value = v || ''; })
        .catch(() => { if (alive && seq === probeSeq) coreVer.value = ''; });
};
let corePoll = 0;
onMounted(() => {
    void refreshCores();
    corePoll = window.setInterval(refreshCores, 2000);
    probeCore(true);
});
onBeforeUnmount(() => { window.clearInterval(corePoll); });
watch(corePath, () => { void refreshCores(); });

const coreKeys = computed(() =>
    Array.from(new Set(['naive', 'hysteria2', 'tuic', ...Object.keys(extraCores.value)])));

const activeRoute = ref('');
const routeForm = ref<any>(null);
const routeFocus = ref((() => {
    try { return localStorage.getItem('settings-route-card') || 'rule'; } catch { return 'rule'; }
})());
watch(routeFocus, () => {
    try { localStorage.setItem('settings-route-card', routeFocus.value); } catch { /* private mode keeps its silence */ }
});
const slide = ref(0);

const closing = ref(false);
let closeTimer: number | null = null;
const requestClose = () => {
    if (closing.value) return;
    closing.value = true;
    flushPendingEdits();
    window.clearTimeout(closeTimer ?? undefined);
    closeTimer = window.setTimeout(() => {
        closeTimer = null;
        emit('close');
    }, 240);
};
onBeforeUnmount(() => {
    window.clearTimeout(closeTimer ?? undefined);
});

// --- the dock's own size ---
// The panel keeps a 1:1 shape and takes it from the window: both sides are the same
// expression in the stylesheet (see .settings-dock), so resizing the window resizes
// the panel with it and the answer is always the same for the same window — there is
// no remembered height to restore, and no drag to argue with the arithmetic.

// Escape is the dock's dismissal, as it was the sheet's: the key is the one the
// window's other panels answer to, and a reader who pushed the panel up wants the
// same key to put it back.
const onEscapeKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Embedded, the window around this page is what closes (see Workspace.vue):
    // a press here is the window's, not this page's.
    if (props.embedded) return;
    // A press that came from inside a dialog opened over this panel belongs to
    // that dialog: the Modal handles its own Escape and stops the event, and
    // this is the belt to that pair of braces — without it, a dialog that
    // somehow let the press through would take the dock down with it.
    if ((e.target as HTMLElement | null)?.closest?.('.modal-mask')) return;
    requestClose();
};

// A dock stands on the bar rather than covering the window, so it carries no mask:
// the pointer decides instead. Any press that does not land in the panel puts it
// back — the whole window outside the dock is the area a mask would have drawn.
// Captured, so the panels under it cannot swallow the press in a handler of their
// own; sub-layers the panel itself opens (its context menus sit inside it) read as
// inside; a Modal raised beside the dock — the hotkey-clash box — counts as part of
// the same conversation, so a reader closing that box does not lose the settings
// they were in the middle of editing. The rail's head is the other exception: that
// button toggles this panel, and a press that closed it on the mousedown would be
// answered by that same button's click opening it again — the one control that
// could not put the panel away.
const onDocDown = (e: PointerEvent) => {
    // Embedded, the window around this page owns the press: it closes the whole
    // workspace, which is the one thing a press outside it should do.
    if (props.embedded) return;
    const el = e.target as HTMLElement | null;
    if (el && el.closest('.settings-dock, .modal-mask, .rail-expand')) return;
    requestClose();
};

// The dock keeps the keyboard while it is up, the way the dialogs do. It is a
// card opened to be typed into, and a Tab that walked out of it landed on the
// table behind a panel the reader could not see — Enter there operated a row.
// The keys are read on the window and the dock's own subtree is the only place
// a Tab may go; the opener has the focus back when the panel leaves.
const dockRef = ref<HTMLElement | null>(null);
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
let opener: HTMLElement | null = null;
const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    // A dialog standing over this panel runs its own loop (see Modal).
    if (document.querySelector('.modal-mask')) return;
    const el = dockRef.value;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter(n => !(n as HTMLButtonElement).disabled && n.offsetParent !== null
            // An off-screen slide is moved by transform and hidden with
            // visibility, which offsetParent does not see: counting those made
            // first/last unfocusable, so the wrap never matched and Tab walked
            // out of the dock.
            && getComputedStyle(n).visibility !== 'hidden');
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const inside = active instanceof Node && el.contains(active);
    if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
    } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
    }
};

let routeLoadSeq = 0;
const refreshRoutes = async (force = false) => {
    const seq = ++routeLoadSeq;
    try {
        const name = (await API.GetActiveRouting()) ?? '';
        const form = name ? await API.GetRouting(name) : null;
        if (!alive || seq !== routeLoadSeq) return;
        if (!force && routeForm.value && writtenRoute?.profile === activeRoute.value
            && JSON.stringify(routeForm.value) !== writtenRoute.text) return;
        activeRoute.value = name;
        routeForm.value = form;
        writtenRoute = form ? {profile: name, text: JSON.stringify(form)} : null;
    } catch {
        if (alive && seq === routeLoadSeq) routeForm.value = null;
    }
};

onMounted(() => {
    if (!props.embedded) {
        opener = document.activeElement as HTMLElement | null;
        dockRef.value?.querySelector<HTMLElement>(FOCUSABLE)?.focus({preventScroll: true});
        window.addEventListener('keydown', onTabKey);
        window.addEventListener('keydown', onEscapeKey);
        document.addEventListener('pointerdown', onDocDown, true);
    }
    window.addEventListener('keydown', onArrowKey);
    void refreshRoutes(true);
});
onBeforeUnmount(() => {
    window.removeEventListener('keydown', onEscapeKey);
    window.removeEventListener('keydown', onTabKey);
    document.removeEventListener('pointerdown', onDocDown, true);
    window.removeEventListener('keydown', onArrowKey);
    if (!props.embedded && opener?.isConnected) opener.focus({preventScroll: true});
});

let handledRouteTick = props.routeTick;
const routeSavedTick = ref(0);
watch([() => props.routeTick, routeForm, routeSavedTick], () => {
    if (props.routeTick === handledRouteTick) return;
    const onDisk = writtenRoute?.text ?? '';
    if (routeForm.value && JSON.stringify(routeForm.value) !== onDisk) return;
    handledRouteTick = props.routeTick;
    void refreshRoutes();
});

watch(() => props.focus, focus => {
    if (focus === 'routing') slide.value = ROUTING_SLIDE;
}, {immediate: true});

const editRoute = (key: string, value: string | number) => {
    routeForm.value = routeForm.value ? new setting.Routing({...routeForm.value, [key]: value}) : routeForm.value;
};

const editRouteFlag = (key: string, value: boolean) => {
    routeForm.value = routeForm.value ? new setting.Routing({...routeForm.value, [key]: value}) : routeForm.value;
};

const appendRoute = (key: string, value: string) => {
    const cur = routeForm.value;
    if (!cur) return;
    const rawLines = String(cur[key] ?? '').split('\n');
    const trimmed = rawLines.map(s => s.trim());
    if (trimmed.some(s => s.toLowerCase() === value.toLowerCase())) return;
    while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') rawLines.pop();
    rawLines.push(value);
    routeForm.value = new setting.Routing({...cur, [key]: rawLines.join('\n')});
};

let writtenRoute: {profile: string; text: string} | null = null;

let routeWriting = false;
let routeQueued = false;
const writeRoute = async () => {
    if (activeRoute.value == null || !routeForm.value) return;
    if (routeWriting) {
        routeQueued = true;
        return;
    }
    routeWriting = true;
    const prof = activeRoute.value;
    const snap = routeForm.value;
    const writing = JSON.stringify(snap);
    let landed = false;
    try {
        await applyRoute(prof, snap);
        writtenRoute = {profile: prof, text: writing};
        landed = true;
        routeSavedTick.value++;
        if (alive) void refreshRuleSets();
    } catch (e) {
        emit('notify', errText(e), 'err');
    } finally {
        routeWriting = false;
        if (landed && (routeQueued || (routeForm.value && activeRoute.value === prof && JSON.stringify(routeForm.value) !== writtenRoute?.text))) {
            routeQueued = false;
            void writeRoute();
        } else if (!landed) {
            routeQueued = false;
        }
    }
};

watch([routeForm, activeRoute], (_, __, onCleanup) => {
    if (!routeForm.value || activeRoute.value == null) return;
    const now = JSON.stringify(routeForm.value);
    if (writtenRoute?.profile !== activeRoute.value) {
        writtenRoute = {profile: activeRoute.value, text: now};
        return;
    }
    if (now === writtenRoute.text) return;
    routePending = true;
    const timer = window.setTimeout(() => {
        routePending = false;
        void writeRoute();
    }, 600);
    onCleanup(() => window.clearTimeout(timer));
});

const navTitles = computed(
    () => [...SETTING_SECTIONS, ...jsonSlides.value.map(g => g.title)]);
// 导航卡上的图标，按卡的名字取：每张说的是一种设置，序号已换成图标。
const NAV_ICONS: Record<string, Component> = {
    'settings.group.startup': Settings3Filled,
    'settings.group.tun': NetworkFilled,
    'settings.group.routing': RouteFilled,
    'settings.group.dns': EarthFilled,
    'settings.group.customdns': CodeFilled,
    'settings.group.rulesets': LayersFilled,
    'settings.group.inbound': PluginFilled,
    'settings.group.subs': BookmarksFilled,
    'settings.group.core': TerminalBoxFilled,
    'settings.group.test': GaugeFilled,
    'settings.group.hotkeys': KeyboardFilled,
};

// Placeholder cells under the last real entry: enough to reach the bottom of the
// tallest dock this panel opens at (20 rows of ~62px), clipped by the list when the
// window is shorter.
const NAV_FILLERS = 100;

let slideRestored = false;
watch([obj, navTitles, () => props.focus], () => {
    if (slideRestored || !obj.value) return;
    slideRestored = true;
    if (props.focus) return;
    try {
        const want = navTitles.value.indexOf(localStorage.getItem('settings-slide') ?? '');
        if (want > 0) slide.value = want;
    } catch { /* private mode keeps its silence: the panel opens on the first card */ }
}, {immediate: true});
watch(navTitles, titles => {
    if (slide.value >= titles.length) slide.value = Math.max(0, titles.length - 1);
});
watch([slide, navTitles], () => {
    if (!slideRestored) return;
    try { localStorage.setItem('settings-slide', navTitles.value[slide.value] ?? ''); } catch { /* as above */ }
});

const rsCatsOpen = ref<Record<string, boolean>>((() => {
    try { return JSON.parse(localStorage.getItem('settings-rscats') ?? '{}') ?? {}; } catch { return {}; }
})());
const toggleRsCat = (key: string) => {
    const next = {...rsCatsOpen.value, [key]: !rsCatsOpen.value[key]};
    try { localStorage.setItem('settings-rscats', JSON.stringify(next)); } catch { /* as above */ }
    rsCatsOpen.value = next;
};

const stepSlide = (d: number) => {
    slide.value = Math.max(0, Math.min(navTitles.value.length - 1, slide.value + d));
};

const onArrowKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (coreOpen.value || testURLOpen.value || document.querySelector('.modal-mask')) return;
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName;
    const role = el?.getAttribute?.('role');
    if (el?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
        || role === 'slider' || role === 'radio' || role === 'listbox' || role === 'option') return;
    // A button elsewhere in a card is not part of the carousel: paging it from a resolver
    // row (or any other control) moves the page out from under the press. The nav's own
    // items stay, because there the arrows are the list being walked.
    if (!el?.closest('.set-nav') && el?.closest('button, a, [role="menuitem"], [role="tab"]')) return;
    stepSlide(e.key === 'ArrowRight' ? 1 : -1);
};

// A place in the carousel, by the i18n key the card's own title carries. The card is
// the slide — the sheet's children are already the cards, and a track element around
// them would push every one of them a level deeper for nothing — so each one carries
// its own position: its distance from the slide on screen, in track widths plus the
// gutter between slides. Off screen it is hidden as well as moved, because a card the
// reader cannot see is not a place to tab into; visibility flips with the move, so
// the arriving card is there to be seen while the leaving one is on its way out.
// （className/style 改为 Vue 的 class/style 键，经 v-bind 摊开。）
const slideOf = (title: string, extra = ''): {class: string; style: CSSProperties} => {
    const i = navTitles.value.indexOf(title);
    return {
        class: `set-group set-slide${extra}${i === slide.value ? ' on' : ''}`,
        style: {transform: `translateX(calc(${i - slide.value} * (100% + 24px)))`},
    };
};

// The raw-settings cards' extra class, by what they hold (see the slideOf calls).
const jsonSlideExtra = (title: string) =>
    title === 'settings.group.inbound' ? ' set-json set-inbound'
    : title === 'settings.group.core' ? ' set-json set-core'
    : title === 'settings.group.subs' ? ' set-json set-subs'
    : title === 'settings.group.test' ? ' set-json set-test'
    : title === 'settings.group.hotkeys' ? ' set-json set-hotkeys'
    : ' set-json';

// Setting a hotkey means the app stops holding one for the moment. Windows gives a
// registered combination to this process and passes nothing on, so without the pause
// the capture field would never see the press for the very combination it is showing
// — re-entering what is already there, which is the first thing anyone tries. Held in
// a useCallback because the field suspends and resumes on every focus change, and a
// new function each render would make it do so every render instead.
const onHotkeyCapture = (active: boolean) => {
    const call = active ? API.SuspendHotkeys() : API.ResumeHotkeys();
    void call.catch(() => {
        // One retry, and if the resume still will not land, said out loud: a
        // suspend that never comes back leaves every global hotkey dead for the
        // rest of the session with nothing on screen about it.
        void (active ? API.SuspendHotkeys() : API.ResumeHotkeys())
            .catch(() => {
                if (!active) emit('notify', t('hotkey.resumeFailed'), 'err');
            });
    });
};

// Whether a captured combination may be recorded, and the last word on it. Two ways
// it may not: another row already holds it — which this side can see and the field it
// was pressed in cannot — and Windows will not take it, which only trying can tell.
// The comparison is on the canonical forms (see canonicalHotkey): the backend folds
// Control into Ctrl and the modifier order into a bitmask, so two spellings of one
// combination are one registration, and the raw-string check used to let the second
// spelling through to a registration that took the first row's key away.
const acceptHotkey = async (key: string, combo: string) => {
    const rows: Dict = obj.value ?? {};
    const canon = canonicalHotkey(combo);
    const clash = Object.keys(rows)
        .filter(k => k !== key && k.startsWith('hk_'))
        .find(k => canonicalHotkey(String(rows[k] ?? '')) === canon);
    if (clash) {
        hotkeyClash.value = {combo, owner: clash};
        return false;
    }
    // Asked while the app's own hotkeys are suspended (see onHotkeyCapture), so none
    // of ours is in the way of the answer.
    let taken = false;
    try {
        taken = await API.TestHotkey(combo);
    } catch {
        // A registration the backend could not even attempt (a refusal from
        // Windows surfaces as an error, not as false) answers the way the false
        // does: the field's own dialog, which is what a rejected combination was
        // always meant to meet. Uncaught, the rejection would land on the root
        // crash boundary instead.
        taken = false;
    }
    if (!taken) {
        hotkeyClash.value = {combo, owner: null};
        return false;
    }
    return true;
};

// The 核心与日志 card's own rows — the ones its card carries that are not keys of the
// settings file: where the core and the data live is read from the app (see
// API.GetDataDir) and the paths to alternative builds are held in a map of their own.
// They are rows of that card all the same, so the card hands them to the form that
// draws it and they stand in the fields' frame with the rest (see `extraRows`), ahead
// of the JSON rows: a reader is likelier to touch a path than a log level, and a JSON
// row above these controls would bury it.
//
// The paths their own card used to hold, in the order a reader looks for them: the
// data directory (with a way into it, since the routing profiles, the rule sets and
// the logs are all in there and typing the path into an explorer is the long way
// round), the core's own path, and the alternative builds. The last ones
// keep their raw key as the label: the key is what the builder looks the path up by,
// and it is the name the reader knows from the core they are replacing.
//
// The two paths are written as the reader meant them and read as the app needs them:
// a relative one — "config", "sing-box.exe" — is taken against the folder the
// executable sits in (see resolveAppPath in the backend), so the field hands back the
// short text that was typed and the whole folder can be copied somewhere else and
// still find its own data and core.
const onDataDirKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
};
const openDataDir = () => {
    void API.OpenDataDir().catch(e => emit('notify', errText(e), 'err'));
};
// 一张卡自己的目录：国家卡是它自己的文件夹（CN/US…），"其它规则"是 misc。
// 后端会先建目录再打开——没下载过任何规则的国家还没有这个文件夹。
const openRuleSetFolder = (code: string) => {
    void API.OpenRuleSetFolder(code ?? '').catch((e: unknown) => emit('notify', errText(e), 'err'));
};
const setExtraCore = (k: string, e: Event) => {
    extraCores.value = {...extraCores.value, [k]: (e.target as HTMLInputElement).value};
};

// The speed test's engine: ndt7 measures against M-Lab, Cloudflare against
// Cloudflare's edge for nodes that have no route to M-Lab (see internal/speedtest).
const SPEED_ENGINES = [
    {value: 'ndt7', label: 'M-Lab ndt7'},
    {value: 'cloudflare', label: 'Cloudflare'},
];
const speedEngine = () => (obj.value?.test_engine as string) || 'ndt7';
const setSpeedEngine = (e: Event) => {
    const v = (e.target as HTMLSelectElement).value;
    if (v && obj.value) obj.value = {...obj.value, test_engine: v};
};

// The ping source, drawn by hand rather than as a generated row: it is chosen from
// a list rather than typed, and a generated row has no place to hang the list.
const TEST_URL_PRESETS = [
    'http://cp.cloudflare.com/generate_204',
    'https://www.gstatic.com/generate_204',
    'https://connectivitycheck.platform.hicloud.com/generate_204',
    'http://connect.rom.miui.com/generate_204',
    'http://wifi.vivo.com.cn/generate_204',
    'https://www.google.com/generate_204',
    'https://www.apple.com/library/test/success.html',
    'http://detectportal.firefox.com/success.txt',
];
// The option names the source's own host — that is what a reader tells the sources
// apart by; the whole address rides its tooltip.
const hostOf = (v: string): string => { try { return new URL(v).host; } catch { return v; } };
const currentTestURL = () => (obj.value?.test_url as string) ?? '';
// A value that is not on the list — a store edited by hand, a source an older
// build shipped — is offered as its own entry rather than dropped, so the row keeps
// showing what is in use.
const testURLOptions = () => {
    const cur = currentTestURL();
    return cur && !TEST_URL_PRESETS.includes(cur) ? [cur, ...TEST_URL_PRESETS] : TEST_URL_PRESETS;
};
// A dropdown of this app's own: the platform's list is sized to its longest entry, and
// one of these hosts is forty characters — the list ran out of the panel and over what
// was beside it. The list below is the column's width, and a long host is clipped with
// the whole address on its tooltip.
const testURLOpen = ref(false);
const testURLWrap = ref<HTMLElement | null>(null);
const pickTestURL = (v: string) => {
    testURLOpen.value = false;
    if (v && obj.value) obj.value = {...obj.value, test_url: v};
};
// The list floats over the rows, so a press anywhere else has to put it away — the same
// contract the log level's menu keeps.
const onMenuOutside = (e: PointerEvent) => {
    const target = e.target as Node;
    if (testURLOpen.value && !testURLWrap.value?.contains(target)) testURLOpen.value = false;
    if (coreOpen.value && !coreWrap.value?.contains(target)) coreOpen.value = false;
};
onMounted(() => document.addEventListener('pointerdown', onMenuOutside, true));
onBeforeUnmount(() => document.removeEventListener('pointerdown', onMenuOutside, true));
// A list of the platform's own answered the arrows and Escape for free; these have to.
// Escape puts the list away and nothing else — the panel behind it closes on the same
// key, which is the one thing a reader pressing it here is not asking for.
const menuKey = (open: Ref<boolean>, wrap: Ref<HTMLElement | null>) => (e: KeyboardEvent) => {
    if (!open.value) return;
    if (e.key === 'Escape') {
        open.value = false;
        e.stopPropagation();
        return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(wrap.value?.querySelectorAll<HTMLButtonElement>('.rt-select-menu button') ?? []);
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? items[(at + 1) % items.length] : items[at <= 0 ? items.length - 1 : at - 1];
    next.focus();
};
const onTestURLKey = menuKey(testURLOpen, testURLWrap);
const onCoreKey = menuKey(coreOpen, coreWrap);

// The language, drawn rather than generated: the file holds a
// number (see LANGUAGES) and a box of digits is no answer to
// "which language".
const pickLanguage = (l: {value: string; label: string; flag: string}) => {
    // Both at once, the arrangement the
    // palette follows: the window changes
    // now, because a language is worn
    // rather than saved, and the object
    // being edited carries the number so
    // that 保存 is what writes it to the
    // file.
    // Remembered here rather than on
    // 保存 for the same reason it is worn
    // here: the press is the choice, and a
    // next launch that asked the machine
    // again would take it back.
    rememberLanguage(Number(l.value));
    if (obj.value) obj.value = {...obj.value, language: Number(l.value)};
    emit('language', Number(l.value));
};

// JsonForm 的 onChange：把该组写回整个设置对象。
const onJsonChange = (v: Dict) => {
    if (obj.value) obj.value = {...obj.value, ...v};
};

// 路由卡的四张卡：三张模式卡同时是 egress 的选择，block 卡只翻页。
const pickRouteCard = (m: string) => {
    routeFocus.value = m;
    if (m !== 'block') egress.value = m;
};

// 端口盒的两个输入（原 JSX 内联 onChange）。
//
// 地址和端口一样留草稿：逐字符落状态等于把 "192.168.1.5" 的每一步都当天一次改动，
// 650ms 的自动保存只要在中间停一次，落盘的就是半截地址，而运行中的节点每次看到
// listen 变化都会重启一次核心（见 coreServesCurrentMode）。空值不落状态：空地址写进
// 文件就是一个监听不上的核心。
const addrDraft = ref<string | null>(null);

const commitAddr = () => {
    if (addrDraft.value === null) return;
    const v = addrDraft.value.trim();
    addrDraft.value = null;
    if (v !== '' && obj.value) obj.value = {...obj.value, inbound_address: v};
};

const onAddrInput = (e: Event) => {
    addrDraft.value = (e.target as HTMLInputElement).value;
    // the last answer was about the old pair
    portNote.value = '';
};
// 端口框留草稿，落定在失焦（或回车；点"检查端口""换个端口"这类按钮也会先失焦）。
// 逐字符落状态等于把 "2080" 的每一步都当成一次改动：650ms 的自动保存只要在中间
// 停一次，落盘的就是 2 / 20 / 208，而运行中的节点每改一次端口就要重启一次核心。
// 落不下的值不落状态：空框或越界端口写进文件就是一个监听不上的核心，只会在启动
// 时报一句"节点起不来"，没有一处指向这个数字。
const portDraft = ref<string | null>(null);

const commitPort = () => {
    if (portDraft.value === null) return;
    const raw = portDraft.value;
    portDraft.value = null;
    const n = Number(raw);
    const ok = raw.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 65535;
    if (ok && obj.value) obj.value = {...obj.value, inbound_socks_port: n};
};

const onPortInput = (e: Event) => {
    portDraft.value = (e.target as HTMLInputElement).value;
    portNote.value = '';
};
</script>

<template>
    <!-- The docked panel: pushed up from the status bar's left end, split into
        a left column of subjects and a right column of their cards. The nav
        names what is on the right and the cards slide between them — the same
        carousel the sheet used to carry, now standing up.

        Embedded, it is not a panel of its own but a page inside the workspace
        (see Workspace.vue), which the subscriptions share: the window around
        it then carries the chrome — the head, the ways out — and this one
        brings only its two columns. -->
    <section :class="embedded ? 'settings-page' : `settings-dock${closing ? ' closing' : ''}`"
             ref="dockRef"
             role="dialog"
             :aria-modal="embedded ? undefined : 'true'"
             :aria-label="t('dlg.settings.title')">
        <!-- The header is a nameplate, not an action bar: the dock's ways out are the
            pointer (any press outside the panel) and Escape, and its changes save
            themselves — buttons here would promise a manual step that no longer
            exists. The embedded page has no head of its own: the workspace's head
            names it. -->
        <header v-if="!embedded" class="set-dock-head">
            <span class="set-dock-title">{{ t('dlg.settings.title') }}</span>
            <!-- The card on screen, named in the strip: the nav says where the reader
                is, but it says it in a column they have to look away from the card to
                read. The name here is the one the card carries, from the same key. -->
            <span class="set-dock-here">{{ t(navTitles[slide] ?? '') }}</span>
        </header>
        <div class="set-dock-body">
            <nav class="set-nav" :aria-label="t('nav.title')">
                <div class="set-nav-list">
                    <template v-for="(title, i) in navTitles" :key="title">
                        <!-- A hairline where the hand-written cards end and the
                            raw-settings groups begin: the two halves of the list
                            are two kinds of subject, and the nav is the one place
                            the reader sees both at once. -->
                        <div v-if="i === SETTING_SECTIONS.length" class="set-nav-sep" role="presentation"/>
                        <button type="button"
                                :class="`set-nav-item${i === slide ? ' active' : ''}`"
                                :aria-current="i === slide ? 'page' : undefined"
                                @click="slide = i">
                            <component :is="NAV_ICONS[title] ?? Settings3Filled" class="set-nav-ic"/>
                            {{ t(title) }}
                        </button>
                    </template>
                    <!-- 表格的剩余单元：入口只有两排，底下的空白也画成格子，表格就不会在
                         半腰断掉。数量固定，多出来的由列表自己的 overflow 裁掉（见
                         .set-nav-fill）——按高度动态算，就要在每次窗口改变时重排一遍。 -->
                    <div v-for="n in NAV_FILLERS" :key="`fill-${n}`" class="set-nav-fill" aria-hidden="true"/>
                </div>
            </nav>
            <div class="set-cards">
                <!-- set-side-labels: this card keeps the label column rather than putting
                    its labels above their controls — see the rule in App.css. -->
                <div v-bind="slideOf('settings.group.startup', ' set-side-labels')">
                    <!-- The looks box: the type scale and the palette wrapped in one framed
                        fieldset — two rows that answer the same question (how the window
                        looks), named once by the frame's own legend (see .look-box in
                        App.css). The rows still name themselves at their left — the
                        legend is the frame's name, and a control keeps its own — and the
                        hints ride the controls (the rail keeps its title, the theme bars
                        take theirs). The frame carries only
                        these two; the card's other rows stand in the two kind frames below
                        it, the fields' and the switches' (see `grouped`), because a switch
                        about the machine's boot is not a question about looks. -->
                    <div class="look-box">
                        <span class="look-box-title" aria-hidden="true">{{ t('settings.look') }}</span>
                        <!-- The type scale, drawn as a row of cells rather than as three stops:
                            "small / default / large" is a guess at what the reader wants, and
                            this is a setting they judge by eye. The row is the range cut into
                            equal pieces, so the number of lit cells is the size — see
                            scaleIndex / scaleFromIndex. Press and drag along it, use the arrow
                            keys inside it, or double-click to go back to 1. -->
                        <!-- Three dials side by side: the type scale, the palette's colour and
                            the hover surface, plus the frost dial for the panel veil over the
                            background image. A needle shows where the value sits between its
                            ends — which is what these ask in common — and the ring fills
                            behind it as it turns. Double-stops: the scale goes back to the
                            machine's own size, the frost back to its default, the colours do
                            not reset (a colour has no default that is not the theme's). -->
                        <div class="jf-field">
                            <div class="look-knobs">
                            <div class="knob-row">
                                <Knob v-model="scaleNorm"
                                      :label="t('settings.uiFont')"
                                      :hint="t('settings.uiFontHint')"
                                      :readout="`${Math.round(uiScale * 100)}%`"
                                      :step="1 / (UI_SCALE_CELLS - 1)"
                                      :reset-value="sysScaleNorm"
                                      :aria-min="UI_SCALE_MIN * 100" :aria-max="UI_SCALE_MAX * 100"
                                      :aria-text="`${Math.round(uiScale * 100)}%`"
                                      tone="var(--accent)"/>
                                <Knob :model-value="hoverHue"
                                      :label="t('settings.hoverBg')"
                                      :hint="t('settings.hoverHint')"
                                      :readout="hoverColor"
                                      :step="1 / 36"
                                      :tone="hoverColor"
                                      :reset-value="null"
                                      :aria-min="0" :aria-max="360"
                                      :aria-text="`${Math.round(hoverHue * 360)}°`"
                                      @update:model-value="setHoverHue"
                                      @reset="resetHover"/>
                                <Knob :model-value="accentHue"
                                      :label="t('settings.accentColor')"
                                      :hint="t('settings.accentColorHint')"
                                      :readout="accentColor"
                                      :step="1 / 36"
                                      :tone="accentColor"
                                      :reset-value="null"
                                      :aria-min="0" :aria-max="360"
                                      :aria-text="`${Math.round(accentHue * 360)}°`"
                                      @update:model-value="setAccentHue"
                                      @reset="resetAccent"/>
                                <Knob v-model="veilNorm"
                                      :label="t('settings.panelVeil')"
                                      :hint="bgUrl ? t('settings.panelVeilHint') : t('settings.panelVeilNoBg')"
                                      :disabled="!bgUrl"
                                      :readout="`${veilPct}%`"
                                      :step="1 / (VEIL_MAX - VEIL_MIN)"
                                      :reset-value="veilReset"
                                      :aria-min="VEIL_MIN" :aria-max="VEIL_MAX"
                                      :aria-text="`${veilPct}%`"
                                      tone="var(--text-dim)"/>
                            </div>
                                <!-- 右侧的样张：两只方格，从左到右各答一枚旋钮——
                                     字号方格里是当前字号的一个字，悬停方格里是卡面上
                                     铺一层悬停色。转过旋钮之后，两样东西各看各的格。 -->
                                <div class="look-preview" aria-hidden="true">
                                    <div class="lp-cell lp-font">
                                        <b :style="{fontSize: `calc(0.95rem * ${uiScale})`}">Aa</b>
                                        <span>{{ Math.round(uiScale * 100) }}%</span>
                                    </div>
                                    <div class="lp-cell lp-hover">
                                        <i class="lp-swatch"/>
                                        <span>悬停</span>
                                    </div>
                                    <div class="lp-cell lp-accent">
                                        <i class="lp-swatch"/>
                                        <span>{{ t('settings.accentColor') }}</span>
                                    </div>
                                </div>
                                <!-- 背景图片：右侧的第四张方卡，和样张并排；
                                     点开选图，选中的图一直缩在这里作预览。 -->
                                <div class="bg-pick" :class="{set: bgUrl}">
                                    <button type="button" class="bg-pick-face"
                                            :style="bgUrl ? {'background-image': `url(&quot;${bgUrl}&quot;)`} : undefined"
                                            :title="t('settings.appBgHint')"
                                            @click="pickBg">
                                        <span v-if="!bgUrl" class="bg-pick-plus">+</span>
                                    </button>
                                    <span class="bg-pick-label">{{ t('settings.appBg') }}</span>
                                    <button v-if="bgUrl" type="button" class="bg-pick-clear"
                                            :title="t('settings.appBgClear')"
                                            @click="clearBg">×</button>
                                    <input ref="bgInput" type="file" accept="image/*" hidden @change="onBgFile"/>
                                </div>
                            </div>
                        </div>
                    </div>
                    <!-- The 界面 rows, moved in from the card of their own they used to have
                        (see GROUP_IN_STARTUP). The card is named 启动与界面, and what these
                        ask — the language, what the window shows, what it does on the way up
                        — is that name's second half; the two were one subject read under two
                        headings. They are the same JsonForm rows the raw cards below are made
                        of, and drawn the same way: the fields in one frame, the switches in
                        another (see `grouped`), which is what every card of the panel now
                        does with the two kinds.
                        开机自启 stands in the switches' frame with them. It is a switch row of
                        this card, but it is a registration with the system rather than a key
                        of the settings file (see API.GetAutostart), so it is handed to the
                        form as a row of that kind rather than written around it (see
                        `extraRows`); its name rides the label column like the other rows'. -->
                    <JsonForm v-for="g in startupRows" :key="g.title"
                              :model-value="g.value" :full-row="g.fullRow"
                              grouped
                              :frames="{text: t('kind.startup.text'), switch: t('kind.startup.switch')}"
                              :accept-hotkey="acceptHotkey"
                              @update:model-value="onJsonChange"
                              @hotkey-capture="onHotkeyCapture">
                        <template #extra-text>
                            <!-- The language, drawn rather than generated: the file holds a
                                number (see LANGUAGES) and a box of digits is no answer to
                                "which language". It stands first in the fields' frame, where
                                its key sat first in the group's list. -->
                            <div class="jf-field">
                                <label :title="`${t('cfg.language')} · language`">
                                    {{ t('cfg.language') }}
                                </label>
                                <!-- Four languages, each wearing its country's flag
                                    (see LANGUAGES). One capsule of four segments
                                    would be wider than the row, so they stand as a
                                    row of capsules that wraps — the one in force
                                    filled with the accent, which is how every
                                    other choice of a few named answers in this app
                                    says "this is the one" (see .seg-tab). -->
                                <div class="seg-tabs lang-pills" role="radiogroup"
                                     :aria-label="t('cfg.language')">
                                    <button v-for="l in LANGUAGES" :key="l.value" type="button" role="radio"
                                            :aria-checked="shownLanguage === Number(l.value)"
                                            :class="`seg-tab${shownLanguage === Number(l.value) ? ' active' : ''}`"
                                            :title="t(l.label)"
                                            :aria-label="t(l.label)"
                                            @click="pickLanguage(l)">
                                        <img class="lang-flag"
                                             :src="`/fa/flag/${l.flag}.svg`"
                                             alt=""/>
                                    </button>
                                </div>
                            </div>
                        </template>
                        <template #extra-switch>
                            <div class="jf-field">
                                <label>{{ t('settings.autostart') }}</label>
                                <label class="jf-check">
                                    <input type="checkbox"
                                           :aria-label="t('settings.autostart')"
                                           v-model="autoStart"/>
                                </label>
                            </div>
                        </template>
                    </JsonForm>
                    <!-- The inbound port, with a way to find a free one. The failure this
                        prevents is a confusing one: a port held by something else shows up
                        as "the node will not start", with nothing in that message pointing
                        at the number. It shares this card rather than having one of its
                        own: it is two inputs and two buttons, and a card holding nothing
                        else made the form longer than the thing it was holding.
                        The address and the port are edited here, and not in the raw card
                        further down: the same value offered in two places is two rows that
                        can disagree, and only one of them is the one the core will read.
                        Framed the way the looks box above it is, and for the same reason:
                        the pair is one subject — where the core listens — so the frame's
                        legend is its name and the rows inside carry none. The name used to
                        sit in the card's label column, beside a block it did not describe
                        (the note below the row included), which also cost the address the
                        90px that column holds. -->
                    <div class="look-box port-box">
                        <span class="look-box-title" aria-hidden="true">{{ t('settings.group.port') }}</span>
                        <!-- The probes sit inside the same row as the pair they act on:
                            one control, address and port with their two actions at the
                            right end, rather than a second row restating what the row
                            is about. Whatever the last probe said still lands below. -->
                        <div class="port-stack">
                            <div class="input-row">
                                <input class="mono" :value="addrDraft ?? String(obj?.inbound_address ?? '127.0.0.1')"
                                       placeholder="127.0.0.1"
                                       :aria-label="t('cfg.inbound_address')"
                                       :title="t('cfg.inbound_address')"
                                       @input="onAddrInput" @blur="commitAddr"
                                       @keydown.enter="($event.target as HTMLInputElement).blur()"/>
                                <input class="mono port-num" type="number" min="1" max="65535"
                                       :value="portDraft ?? String(obj?.inbound_socks_port ?? 2080)"
                                       :aria-label="t('cfg.inbound_socks_port')"
                                       :title="t('cfg.inbound_socks_port')"
                                       @input="onPortInput" @blur="commitPort"
                                       @keydown.enter="($event.target as HTMLInputElement).blur()"/>
                                <button class="btn" :disabled="portBusy" @click="checkInboundPort()">
                                    {{ t('port.check') }}
                                </button>
                                <button class="btn ghost" :disabled="portBusy" @click="pickFreePort()">
                                    {{ t('port.free') }}
                                </button>
                            </div>
                            <div v-if="portNote" :class="`port-note${portOk ? ' ok' : ' bad'}`">{{ portNote }}</div>
                        </div>
                    </div>
                </div>

                <!-- The TUN card. Its rows stand in the two kind frames every card of the panel
                    gathers its rows into — what the reader fills in in one, the switches in the
                    other — and its rows are hand-written rather than generated, so they wear
                    what a generated row of the same kind wears: the name in the column beside
                    the control, the control in the column that is left (see `grouped` and
                    `extraRows` in JsonForm, which is where the generated ones get theirs).
                    They used to be laid side by side in a grid instead — the number and the
                    five switches on one line, the two lists a column each under them — because
                    everything on this card is a single value, and stacked rows had the whole
                    width of a window-sized sheet to say "9000" and "false". The frames are the
                    card's shape now, and they were the reason this card was left full width
                    (see the note below about its label column). -->
                <div v-bind="slideOf('settings.group.tun', ' set-tun')">
                    <TunCard v-if="obj" ref="tunCardRef" :obj="obj" :tun-on="tunOn" :core-version="coreVer" :data-dir-tick="dataDirTick" @patch="onJsonChange"
                             @notify="(m, k) => emit('notify', m, k)"/>
                    <div v-else class="hint">{{ t('common.loading') }}</div>
                </div>

                <!-- Routing. Four cards rather than a table of profiles: three of them are the
                    egress mode — the same choice the status bar carries, so clicking a card
                    and picking it there are one act — and the fourth is the block list, which
                    is a layer over all three rather than a direction of its own.
                    Each card's settings sit underneath it, edited in place. This used to be a
                    profile list whose editor was a three-tab dialog: every list was two clicks
                    away from the mode it belongs to, and the mode itself was somewhere else
                    again. -->
                <div v-bind="slideOf('settings.group.routing', ' set-routing')">
                    <RoutingCard :form="routeForm" :focus="routeFocus" :egress="egress"
                                 :lang-tick="langTick"
                                 @edit="editRoute" @append="appendRoute" @card="pickRouteCard"/>
                </div>

                <!-- DNS. Lifted out of the routing card, where these were three cells of its
                    row and a tail of its advanced section. They answer a different question
                    from the lists — who resolves a name, rather than where the connection
                    goes — and the profile's DNS is written on every run whatever the mode is
                    (see buildDNS), so this is a card a reader can visit without having to
                    pick a mode first. Same profile, saved the same way. -->
                <div v-bind="slideOf('settings.group.dns')">
                    <DnsCard v-if="routeForm"
                             :form="routeForm" :latency="dnsLatency" :node-on="nodeOn" :scale="uiScale"
                             :lang-tick="langTick"
                             :publish-dns-latency="onDnsLatency"
                             @edit="editRoute" @edit-flag="editRouteFlag"
                             @notify="(msg, kind) => emit('notify', msg, kind)"/>
                    <div v-else class="hint">{{ t('common.loading') }}</div>
                </div>

                <!-- 自定义 DNS：单独一页。同一个卡片组件，custom 模式只画面板本身
                     （常开），解析器目录与开关留在 DNS 解析页。 -->
                <div v-bind="slideOf('settings.group.customdns')">
                    <DnsCard v-if="routeForm" mode="custom"
                             :form="routeForm" :latency="dnsLatency" :node-on="nodeOn" :scale="uiScale"
                             :lang-tick="langTick"
                             :publish-dns-latency="onDnsLatency"
                             @edit="editRoute" @edit-flag="editRouteFlag"
                             @notify="(msg, kind) => emit('notify', msg, kind)"/>
                    <div v-else class="hint">{{ t('common.loading') }}</div>
                </div>

                <!-- Rule sets: what the routing profile refers to, and what is on disk. A card
                    of its own because this is the one part of routing whose failure is
                    silent — a .srs that never downloads is a rule that never matches, and
                    nothing in the core reports it. -->
                <div v-bind="slideOf('settings.group.rulesets')">
                    <RuleSetsCard :rule-sets="ruleSets" :rs-cats="rsCats" :rs-cats-open="rsCatsOpen"
                                  :rs-busy="rsBusy" :rs-updates="rsUpdates" :lang-tick="langTick"
                                  @toggle="toggleRsCat" @add="pickRuleSetFiles"
                                  @download="downloadRuleSet" @download-cat="downloadRuleSetCat"
                                  @remove="removeRuleSet"
                                  :rs-add="rsAdd" :rs-country="rsCountry"
                                  @update:rs-country="rsCountry = $event"
                                  @cancel-add="rsAdd = null" @confirm-add="importRuleSets"
                                  @open-cat="openRuleSetFolder"
                                  @add-cat="pickRuleSetFiles('')"/>
                </div>
                <!-- The raw settings object, split into the subjects it contains rather than
                    shown as the flat list the file happens to be. Each group is deliberately
                    the same card as everything above it — the rows are the same JsonForm
                    rows, only the territory is new — and whatever the table in SETTING_GROUPS
                    does not name lands in the last card, so a key added on the Go side can
                    never fall out of reach. -->
                <template v-for="g in jsonSlides" :key="g.title">
                    <div v-bind="slideOf(g.title, jsonSlideExtra(g.title))">
                        <!-- A rule that holds for every row of the card states itself once,
                            above them. Only the hotkeys card has one. -->
                        <div v-if="g.note" class="hint">{{ t(g.note) }}</div>
                        <!-- The rows of this card that are not keys of the file are handed to
                            the form as rows of the fields' kind (see `extraRows` in JsonForm),
                            so that the card is one frame of fields rather than a few loose
                            rows above a frame of them. They are read from the app rather than
                            from the settings file: see where coreRows is built. -->
                        <JsonForm v-if="g.title === 'settings.group.core'"
                                  :model-value="g.value" :full-row="g.fullRow"
                                  grouped
                                  :frames="framesOf(g.title)"
                                  :accept-hotkey="acceptHotkey"
                                  @update:model-value="onJsonChange"
                                  @hotkey-capture="onHotkeyCapture">
                            <template #extra-text>
                                <div class="jf-field">
                                    <label :title="t('settings.dataDir')">{{ t('settings.dataDirShort') }}</label>
                                    <div class="input-row">
                                        <input class="mono" :value="dataDir"
                                               @input="dataDir = ($event.target as HTMLInputElement).value"
                                               @blur="commitDataDir()"
                                               @keydown="onDataDirKey"/>
                                        <button class="btn" @click="openDataDir()"
                                                :title="t('about.openDataDir')">
                                            <FolderOpenFilled class="ic"/>
                                        </button>
                                    </div>
                                </div>
                                <div class="jf-field">
                                    <label :title="t('settings.corePath')">{{ t('settings.corePathShort') }}</label>
                                    <div class="input-row">
                                        <!-- A pick, not a path: the folder the current core lives in is
                                            watched (see cores), and what is in it is the list. A core
                                            somewhere else is still one press away (the browse button).
                                            Drawn here rather than given to the platform's own list,
                                            which sizes itself to its longest entry and wears the
                                            system's font — the same reason the test address above is
                                            drawn (see .rt-select). -->
                                        <div class="rt-select" ref="coreWrap" @keydown="onCoreKey">
                                            <button type="button" class="rt-select-btn"
                                                    :title="corePath || t('settings.corePath')"
                                                    :aria-label="t('settings.corePath')"
                                                    :aria-expanded="coreOpen"
                                                    aria-haspopup="listbox"
                                                    @click="coreOpen = !coreOpen">
                                                <span>{{ corePath ? coreName(corePath) : t('settings.coreAuto') }}</span>
                                            </button>
                                            <ul v-if="coreOpen" class="rt-select-menu" role="listbox"
                                                :aria-label="t('settings.corePath')">
                                                <li v-for="c in coreChoices" :key="c.value">
                                                    <button type="button" role="option"
                                                            :aria-selected="c.value === corePath"
                                                            :class="c.value === corePath ? 'on' : ''"
                                                            :title="c.value || t('settings.corePath')"
                                                            @click="pickCoreChoice(c.value)">{{ c.value ? c.label : t('settings.coreAuto') }}</button>
                                                </li>
                                            </ul>
                                        </div>
                                        <button class="btn" @click="pickCore()" :title="t('btn.browse')">
                                            <FolderOpenFilled class="ic"/>
                                        </button>
                                    </div>
                                </div>
                                <div v-for="k in coreKeys" :key="k" class="jf-field">
                                    <label :title="t('settings.extraCores')">{{ k }}</label>
                                    <input class="mono" :value="extraCores[k] ?? ''"
                                           :placeholder="t('settings.corePlaceholder')"
                                           @input="setExtraCore(k, $event)"/>
                                </div>
                            </template>
                        </JsonForm>
                        <JsonForm v-else-if="g.title === 'settings.group.test'"
                                  :model-value="g.value" :full-row="g.fullRow"
                                  grouped
                                  :frames="framesOf(g.title)"
                                  :accept-hotkey="acceptHotkey"
                                  @update:model-value="onJsonChange"
                                  @hotkey-capture="onHotkeyCapture">
                            <template #extra-text>
                                <!-- The test card's engine and ping source, drawn by hand rather than
                                    as generated rows: both are chosen from a list, not typed, and a
                                    generated row has no place to hang the list. One dropdown and
                                    nothing else — the ping options name the source's host (the whole
                                    URL rides its tooltip), and picking one writes it into the
                                    setting. -->
                                <div class="jf-field">
                                    <label :title="`${t('cfg.test_engine')} · test_engine`">{{ t('cfg.test_engine') }}</label>
                                    <div>
                                        <div class="input-row">
                                            <select class="rt-urlselect wide"
                                                    :value="speedEngine()"
                                                    :aria-label="t('cfg.test_engine')"
                                                    @change="setSpeedEngine($event)">
                                                <option v-for="e in SPEED_ENGINES" :key="e.value" :value="e.value">
                                                    {{ e.label }}
                                                </option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                                <div class="jf-field jf-select-row">
                                    <label :title="`${t('cfg.test_url')} · test_url`">{{ t('cfg.test_url') }}</label>
                                    <div>
                                        <div class="rt-select" ref="testURLWrap" @keydown="onTestURLKey">
                                            <button type="button" class="rt-select-btn"
                                                    :title="currentTestURL()"
                                                    :aria-label="t('cfg.test_url')"
                                                    :aria-expanded="testURLOpen"
                                                    aria-haspopup="listbox"
                                                    @click="testURLOpen = !testURLOpen">
                                                <span>{{ hostOf(currentTestURL()) }}</span>
                                            </button>
                                            <ul v-if="testURLOpen" class="rt-select-menu" role="listbox"
                                                :aria-label="t('cfg.test_url')">
                                                <li v-for="v in testURLOptions()" :key="v">
                                                    <button type="button" role="option"
                                                            :aria-selected="v === currentTestURL()"
                                                            :class="v === currentTestURL() ? 'on' : ''"
                                                            :title="v"
                                                            @click="pickTestURL(v)">{{ hostOf(v) }}</button>
                                                </li>
                                            </ul>
                                        </div>
                                    </div>
                                </div>
                            </template>
                        </JsonForm>
                        <JsonForm v-else
                                  :model-value="g.value" :full-row="g.fullRow"
                                  grouped
                                  :frames="framesOf(g.title)"
                                  :accept-hotkey="acceptHotkey"
                                  @update:model-value="onJsonChange"
                                  @hotkey-capture="onHotkeyCapture"/>
                    </div>
                </template>
                <!-- The one notice that is not a slide: the file is still being read. It hangs
                    over the carousel instead of joining it, where it would be a slide nobody
                    asked for. -->
                <div class="set-notice">
                    <div v-if="!obj" class="hint">{{ t('common.loading') }}</div>
                </div>
                <!-- A captured combination that could not be recorded, and why. Kept as the
                    pair rather than as a flag so the box can name both the keys and, when it
                    is one of ours, whose they are. -->
                <Modal v-if="hotkeyClash" :title="t('hk.clashTitle')" @close="hotkeyClash = null">
                    <p class="hint">
                        {{ hotkeyClash.owner ? t('hk.clashRow') : t('hk.clashTaken') }}<b class="hk-clash-key">{{ hotkeyClash.combo }}</b><span v-if="hotkeyClash.owner"> — {{ t('cfg.' + hotkeyClash.owner) }}</span>
                    </p>
                    <p class="hint">{{ t('hk.clashHint') }}</p>
                    <div class="modal-foot">
                        <button class="btn primary" @click="hotkeyClash = null">
                            {{ t('btn.ok') }}
                        </button>
                    </div>
                </Modal>
            </div>
        </div>
        </section>
</template>
