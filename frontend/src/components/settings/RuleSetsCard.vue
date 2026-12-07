<script setup lang="ts">
import {t} from '../../i18n';
import {tip} from '../../tips';
import {rsCategoryOf} from '../../lib/metrics';
import {fmtBytes} from '../../lib/format';
import {AddFilled, FolderOpenFilled} from '../../lib/icons';

// The rule sets card's body: one bar per category, each with its own list and
// its own add button, and the card-level actions under them. The slide div
// stays with SettingsDialog; the card carries no title band of its own (the
// per-page nameplate was dropped — the dock header and the left nav already
// name the page).
//
// React -> Vue mapping：所有动作（toggle/add/download/remove/downloadAll/
// openDir/addCat）都是事件，后端调用留在 SettingsDialog；rsCatsOpen 由父级
// 持有（它还兼管 localStorage）。
const props = defineProps<{
    // Rule sets are the one part of routing that fails without saying so (see
    // refreshRuleSets in SettingsDialog, which reads this list back).
    ruleSets: {tag: string; url: string; needed: boolean; local: boolean; size: number; modified: string; country: string}[];
    // The card cut into bars by category — 中国 (CN), one bar each (see rsCats
    // in SettingsDialog, which derives this from the list).
    rsCats: {key: string; label: string; code: string}[];
    // The rule-set folds' open hands, remembered too (see rsCatsOpen in
    // SettingsDialog).
    rsCatsOpen: Record<string, boolean>;
    rsBusy: boolean;
    // Which of them have a newer copy at their source than the one on disk, as the last
    // check said.
    rsUpdates: Record<string, boolean>;
    // Bumped on a language change (see langTick in SettingsDialog): receiving a
    // new value re-renders the card, so its t() words are re-spoken.
    langTick?: number;
    // The files the native picker handed back, and the country they are being
    // asked about — the add form is drawn in the card's own foot, not in a modal.
    rsAdd?: string[] | null;
    rsCountry?: string;
}>();

// One category's files, and how many of them: the bar's count and the list under it
// read the same answer, so the two can never disagree about what the bar holds.
const ruleSetsIn = (key: string) => props.ruleSets.filter(rs => rsCategoryOf(rs).key === key);
const rsCount = (key: string) => ruleSetsIn(key).length;
// The two reasons a category has something to do, kept apart so the bar can say
// which one it is: files that are not on disk yet (下载) and files whose copy is
// older than the one upstream (更新). They were one button, so a card with only a
// stale copy offered "download" — a word that says the file is missing.
const rsMissing = (key: string) => ruleSetsIn(key).some(rs => !rs.local);
const rsUpdateCount = (key: string) =>
    ruleSetsIn(key).filter(rs => rs.local && props.rsUpdates[rs.tag]).length;

const emit = defineEmits<{
    toggle: [key: string];
    add: [code: string];
    download: [tag: string];
    downloadCat: [key: string, mode: 'missing' | 'update'];
    remove: [tag: string];
    // The folder one category's files are filed in, by its country code (empty for
    // the rules that bite everywhere — the backend files those under misc).
    openCat: [code: string];
    addCat: [];
    'update:rsCountry': [value: string];
    cancelAdd: [];
    confirmAdd: [];
}>();
</script>

<template>
    <!-- One bar per category rather than one fold for the card: the bars are
        where the countries these rules bite in are said, and each bar's add
        button is the category's own — rules picked from it are filed under
        that country. A bar's list opens only over the bar itself, so a reader
        after one country's rules does not read another's. The card-level
        actions (the downloads for the active profile and the directory) ride
        under the list, where they always were. -->
    <!-- 每个分类是一张矩形卡片：名字是卡头，数量与“添加规则”在
       它下面一行；卡片自己的文件在卡内展开。开着的卡占满一行，
       列表才有原来那条统排的宽度。 -->
    <div class="rs-grid">
    <div v-for="cat in rsCats" :key="cat.key" class="rs-group">
        <div class="rs-nav">
            <!-- The fold itself, drawn as the bar's left item rather
                than as a summary on its own line: the name is still
                the one click that opens and closes this category's
                list, and the caret beside it still turns with the
                fold. The nameless bar's label is the card's own. -->
            <button type="button" class="rs-nav-toggle"
                    :aria-expanded="!!rsCatsOpen[cat.key]"
                    @click="emit('toggle', cat.key)">
                <!-- The nameless bar is the card itself while the card
                    is empty, and "other" once something on it carries
                    a country — the card's own name twice would read
                    as two cards. -->
                <template v-if="cat.key === ''">{{ ruleSets.length === 0 ? t('settings.group.rulesets') : t('ruleset.general') }}</template>
                <template v-else>{{ cat.label }}</template>
                <span :class="`rs-caret${rsCatsOpen[cat.key] ? ' open' : ''}`" aria-hidden="true"/>
            </button>
            <div class="rs-nav-meta">
                <!-- How many files this card holds, so a folded card still says
                    something about what is behind it. -->
                <span class="rs-count">{{ rsCount(cat.key) }}</span>
                <!-- 一键更新：这张卡里有上游新版本的规则集，按下就把它们各拉一次，
                   按钮上带着要更新的份数。它排在下载前面，是因为"手上的旧了"比
                   "这里还缺"更值得先看一眼。 -->
                <button v-if="rsUpdateCount(cat.key) > 0" type="button" class="btn tiny primary"
                        :title="t('ruleset.updateHint')" :disabled="rsBusy"
                        @click="emit('downloadCat', cat.key, 'update')">
                    {{ t('ruleset.update') }} {{ rsUpdateCount(cat.key) }}
                </button>
                <!-- 一键下载：这张卡里未下载的规则集，各拉一次。国家/地区就是分类
                   本身，不用再选。 -->
                <button v-if="rsMissing(cat.key)" type="button" class="btn tiny" :disabled="rsBusy"
                        @click="emit('downloadCat', cat.key, 'missing')">
                    {{ t('ruleset.download') }}
                </button>
                <!-- The category's own add. The country the files are filed under
                    is the name this read off the card, prefilled rather than asked. -->
                <button type="button" class="btn tiny"
                        @click="emit('add', cat.code || (cat.key ? cat.label : ''))">
                    {{ t('ruleset.add') }}
                </button>
                <!-- 这一格的目录：点开就是系统文件管理器里这张卡的规则集所在的文件夹
                     （国家卡是 CN/US…，其它规则是 misc）。放在一行末尾，是这张卡自己
                     的一枚小图标，不再占卡片页脚的一行。 -->
                <button type="button" class="rs-dir" :disabled="rsBusy"
                        :title="t('ruleset.openFolder')" :aria-label="t('ruleset.openFolder')"
                        @click="emit('openCat', cat.code)">
                    <FolderOpenFilled class="ic"/>
                </button>
            </div>
        </div>
        <div v-if="rsCatsOpen[cat.key]" class="rs-list">
            <div v-for="rs in ruleSetsIn(cat.key)" :key="rs.tag" class="rs-row">
                <span class="rs-tag" :title="rs.tag">{{ rs.tag }}</span>
                <span :class="`rs-state ${rs.local ? (rs.needed ? 'local' : 'orphan') : 'missing'}`">
                    {{ rs.local
                        ? `${rs.needed ? t('ruleset.local') : t('ruleset.orphan')} · ${fmtBytes(rs.size || 0)}`
                        : t('ruleset.remote') }}
                </span>
                <!-- The actions as one cell: a row can carry one button or two, and
                    three columns for them put the second one on a line of its own
                    under the first. The cell holds however many there are, right
                    aligned, so every row's text lines up down the list. -->
                <span class="rs-actions">
                    <template v-if="rs.local">
                        <button v-if="rsUpdates[rs.tag]" class="btn tiny"
                                :title="t('ruleset.updateHint')"
                                :disabled="rsBusy"
                                @click="emit('download', rs.tag)">
                            {{ t('ruleset.update') }}
                        </button>
                        <button class="btn tiny ghost"
                                :disabled="rsBusy"
                                @click="emit('remove', rs.tag)">
                            {{ t('ruleset.remove') }}
                        </button>
                    </template>
                    <button v-else class="btn tiny" :disabled="rsBusy || !rs.needed"
                            @click="emit('download', rs.tag)">
                        {{ t('ruleset.download') }}
                    </button>
                </span>
            </div>
        </div>
    </div>
    <!-- 新类目：和上面的国家卡排在同一张网格里，落在最后一张之后。加一个类目
         是这面墙上的一个格子，不是卡片底下的一行动作——虚线边框说的是"这里还
         没有东西"，实线卡都是有内容的。 -->
    <button type="button" class="rs-group rs-group-new" :disabled="rsBusy"
            :title="t('ruleset.addCat')" @click="emit('addCat')">
        <AddFilled class="ic"/>
        <span>{{ t('ruleset.addCat') }}</span>
    </button>
    </div>
    <div v-if="ruleSets.length === 0 && rsCatsOpen['']" class="rs-empty">{{ t('ruleset.empty') }}</div>
    <!-- 添加文件的内嵌面板：选完文件后在卡片底部问一次“适用于哪个国家”，
         确定后收起，新类目直接出现在上面的卡片网格里。 -->
    <div v-if="rsAdd" class="rs-addbox">
        <div class="gform">
            <p class="hint">{{ tip('dlg.rsAdd.files', rsAdd.length) }}</p>
            <ul class="rs-picked">
                <li v-for="p in rsAdd" :key="p" :title="p">{{ p.split(/[\\/]/).pop() ?? p }}</li>
            </ul>
            <label class="gf-row">
                <span>{{ t('dlg.rsAdd.country') }}</span>
                <input :value="rsCountry ?? ''" autofocus
                       :placeholder="t('dlg.rsAdd.countryPh')"
                       @input="emit('update:rsCountry', ($event.target as HTMLInputElement).value)"
                       @keydown="e => { if (e.key === 'Enter') emit('confirmAdd'); }"/>
            </label>
        </div>
        <div class="rs-addbox-foot">
            <button class="btn ghost" @click="emit('cancelAdd')">{{ t('btn.cancel') }}</button>
            <button class="btn primary" :disabled="rsBusy"
                    @click="emit('confirmAdd')">{{ t('ruleset.add') }}</button>
        </div>
    </div>
</template>
