<script setup lang="ts">
// One row of the profiles table. Under React this row was wrapped in memo()
// (see the note below); Vue's granular updates give the same outcome — a row
// re-renders only when one of its own props changes, so the traffic poll's
// array rewrites touch the running row alone.
import {computed} from 'vue';
import {main} from '../../wailsjs/go/models';
import {t} from '../i18n';
import {hueFor, hueForProtocol, latencyClass, latencyText, isGoodPurity, isGoodSpeed, purityClass, purityText, speedCell, speedClass, trafficCell} from '../lib/metrics';
import {fmtBytes} from '../lib/format';
import NodeName from '../components/NodeName.vue';
import {ThumbUpFilled} from '../lib/icons';

const props = defineProps<{
    p: main.ProfileInfo;
    selected: boolean;
    running: boolean;
}>();

const emit = defineEmits<{
    select: [id: number];
    start: [id: number];
    ctx: [e: MouseEvent, id: number];
}>();

// One row of the profiles table, memoised. The traffic poll rewrites the profiles
// array every tick (and a speedtest run does the same at a burst), and the inline
// row map made every one of those ticks re-render the whole table — a few hundred
// rows of vdom and DOM work per second for the one row whose counters actually
// moved, which is where the WebView2 process's standing CPU went. Behind
// React.memo a tick reconciles the running row alone: every other row receives
// unchanged prop references and is skipped. The handlers take the id rather than
// closing over the row, so they stay reference-stable across renders.
const rowClass = () => [props.selected ? 'selected' : '', props.running ? 'running' : ''].join(' ');

// Whether this node earns the mark: a fast download or a clean address — either one.
// Latency is not part of it any more, and neither is upload: a node can answer in 20ms
// and still move nothing, and a low round trip is the cheapest thing a node can claim.
// What the mark is worth is a line that carries traffic quickly through an address the
// risk services have nothing against. It is drawn once, in the gutter down the table's
// left edge, because it answers "is this node good" — a fact about the row, not about
// a column.
const good = computed(() =>
    isGoodSpeed(props.p.downSpeed) || isGoodPurity(props.p.purity));

// The speed cell is a figure and its unit: "5.34 MB/s". The prototype reads a
// column of numbers as numbers with the unit receding, so the two are separate
// spans and the unit takes the dimmer ink.
const speedParts = (v: number) => {
    const s = speedCell(v);
    const m = /^([\d.,]+)\s*(.*)$/.exec(s);
    return m ? {v: m[1], u: m[2]} : {v: s, u: ''};
};
</script>

<template>
    <tr :data-pid="p.id"
        :class="rowClass()"
        @click="emit('select', p.id)"
        @dblclick="emit('start', p.id)"
        @contextmenu="emit('ctx', $event, p.id)">
        <!-- The protocol, in a column of its own — in the colour of the protocol
            itself (see hueForProtocol): the same family is the same colour in
            every row and every subscription, so the column can be ranked by
            colour. --tab-hue stays beside it as the fallback, the subscription's
            own hue, for anything the protocol table does not name. -->
        <td class="type" :style="{'--tab-hue': hueFor(p.gid), '--proto-hue': hueForProtocol(p.type)}">
            <!-- The mark sits in the gutter the first column keeps on its left,
                 as tall as the row: one bigger sign for the whole node, not a
                 small one in each of the three cells it used to decorate. -->
            <span v-if="good" class="ok-mark"><ThumbUpFilled class="ic"/></span>
            <span class="type-tag" :data-proto="p.type.toLowerCase()">{{ p.type }}</span>
        </td>
        <td class="name" :title="p.name"><NodeName :name="p.name"/></td>
        <td class="addr" :title="p.address">{{ p.address }}</td>
        <td class="port">{{ p.port }}</td>
        <td class="net">{{ p.network || 'tcp' }}</td>
        <td class="tls" :title="p.tlsNote || ''">{{ p.security || '-' }}</td>
        <td :class="`latency ${latencyClass(p.latency)}`" :title="p.report || ''">
            <span class="lat-badge">{{ latencyText(p.latency) }}</span>
        </td>
        <td class="speed" :class="speedClass(p.downSpeed)" :title="p.report || ''">
            <span>{{ speedParts(p.downSpeed).v }}</span><span class="unit" v-if="speedParts(p.downSpeed).u"> {{ speedParts(p.downSpeed).u }}</span>
        </td>
        <td class="speed" :class="speedClass(p.upSpeed, true)" :title="p.report || ''">
            <span>{{ speedParts(p.upSpeed).v }}</span><span class="unit" v-if="speedParts(p.upSpeed).u"> {{ speedParts(p.upSpeed).u }}</span>
        </td>
        <td class="ptraffic"
            :title="p.up || p.down ? t('traffic.upDown', fmtBytes(p.up), fmtBytes(p.down)) : ''">
            {{ trafficCell(p.up, p.down) }}
        </td>
        <!-- 净度: how clean the address this node exits through is, written by the
             purity sweep. The number is the whole cell, so it wears the same bands
             the exit panel uses for its purity. -->
        <td class="purity" :class="purityClass(p.purity)" :title="p.report || ''">
            {{ purityText(p.purity) }}
        </td>
        <td class="pgroup">{{ p.group || '-' }}</td>
    </tr>
</template>
