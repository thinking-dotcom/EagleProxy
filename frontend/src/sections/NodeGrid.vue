<script setup lang="ts">
import {main} from '../../wailsjs/go/models';
import {t} from '../i18n';
import {fmtBytes} from '../lib/format';
import {hueForProtocol, isGoodPurity, isGoodSpeed, latencyClass, latencyText, purityClass, purityText, speedCell, speedClass, trafficCell} from '../lib/metrics';
import {ThumbUpFilled, BadgeCheckFilled} from '../lib/icons';
import NodeName from '../components/NodeName.vue';

defineProps<{
    profiles: main.ProfileInfo[];
    selected: number;
    running: number;
    // Whether the upload direction is measured (settings: 上传测速). Off, the card
    // does not print a ↑ reading that would always be a dash.
    uploadTest: boolean;
    // What to say when the list is empty: a group with no nodes and a search that
    // matched nothing are different news (see App.vue).
    emptyText?: string;
}>();
const emit = defineEmits<{
    select: [id: number];
    start: [id: number];
    ctx: [e: MouseEvent, id: number];
}>();

// The card has room for both marks: a fast download wears the thumb, a clean
// address wears the shield. The table's gutter has one seat and takes the thumb
// first (see ProfileRow).
const fast = (p: main.ProfileInfo) => isGoodSpeed(p.downSpeed);
const clean = (p: main.ProfileInfo) => isGoodPurity(p.purity);
</script>

<template>
    <div class="node-grid">
        <!-- 空态：表格视图有占位行，卡片视图也得说一句，否则整片空白。 -->
        <div v-if="!profiles.length && emptyText" class="node-grid-empty">{{ emptyText }}</div>
        <!-- The card wears the table's own colours (see the .node-card rules): the
             name in the ink the name column uses, the protocol in its own hue —
             the same hueForProtocol the badge in the table's first column takes. -->
        <div v-for="p in profiles" :key="p.id"
             :class="`node-card${p.id === selected ? ' on' : ''}${p.id === running ? ' live' : ''}`"
             :style="{'--proto-hue': hueForProtocol(p.type)}"
             @click="emit('select', p.id)" @dblclick="emit('start', p.id)"
             @contextmenu="emit('ctx', $event, p.id)">
            <div class="node-card-head">
                <ThumbUpFilled v-if="fast(p)" class="card-ok"/>
                <BadgeCheckFilled v-if="clean(p)" class="card-ok"/>
                <b><NodeName :name="p.name"/></b>
                <em>{{ p.type }}</em>
            </div>
            <!-- 卡上不写地址与订阅名：卡片是拿来扫一眼"哪台好"的，一行读数比
                一行地址更有用；地址与订阅名在表格视图里各占一列，两种视图
                各答各的问题。 -->
            <!-- The test's own figures, in the same grades and the same order as
                 the table's columns: a node read as a card says exactly what it
                 says as a row, or the two views are two different node lists. -->
            <div class="node-card-foot">
                <span :class="latencyClass(p.latency)">{{ t('col.latency') }} {{ latencyText(p.latency) }}</span>
                <span :class="speedClass(p.downSpeed)">↓ {{ speedCell(p.downSpeed) }}</span>
                <span v-if="uploadTest" :class="speedClass(p.upSpeed, true)">↑ {{ speedCell(p.upSpeed) }}</span>
                <!-- 净度, in the same bands as the table's column. -->
                <span :class="purityClass(p.purity)">{{ t('col.purity') }} {{ purityText(p.purity) }}</span>
            </div>
            <div class="node-card-foot dim">
                <span :title="p.tlsNote || ''">{{ p.network || 'tcp' }}/{{ p.security || '-' }}</span>
                <span :title="p.up || p.down ? t('traffic.upDown', fmtBytes(p.up), fmtBytes(p.down)) : ''">{{ t('col.traffic') }} {{ trafficCell(p.up, p.down) }}</span>
            </div>
        </div>
        <!-- The fallback for a caller that passes no words of its own: with emptyText
             there is already a line, and two empty states side by side say the same
             thing twice (or contradict each other when it is a search that matched
             nothing). -->
        <div v-if="profiles.length === 0 && !emptyText" class="view-empty">{{ t('table.empty') }}</div>
    </div>
</template>
