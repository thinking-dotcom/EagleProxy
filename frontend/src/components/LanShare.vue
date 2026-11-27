<script setup lang="ts">
// The LAN guide — the steps for pointing another device at this machine — as a page
// of the connections window rather than a card floating over the status bar. The
// endpoint is the machine's, so it is a prop: the bar owns the reading, this page
// and the bar say the same address.
import {computed, ref} from 'vue';
import * as API from '../../wailsjs/go/main/App';
import {t, tList} from '../i18n';
import {CopyFilled} from '../lib/icons';

const props = defineProps<{
    // "ip:port" while sharing is on; empty while it is off.
    endpoint: string;
    langTick: number;
}>();
const emit = defineEmits<{copied: [ok: boolean]}>();

// The device the reader is holding. The three are alternatives, not steps: one
// reader, one phone, and the presses below differ only in which phone it is.
const platform = ref<'iphone' | 'android' | 'windows'>('iphone');
const platforms = ['iphone', 'android', 'windows'] as const;
const platformLabel: Record<'iphone' | 'android' | 'windows', string> = {
    iphone: 'iPhone',
    android: 'Android',
    windows: 'Windows',
};
const platformPath = computed(() => {
    void props.langTick;
    return tList(`lan.guide.path.${platform.value}`);
});

const splitEndpoint = (raw: string): {host: string; port: string} => {
    const s = (raw ?? '').trim();
    if (!s) return {host: '', port: ''};
    if (s.startsWith('[')) {
        const end = s.indexOf(']');
        if (end > 0) {
            const host = s.slice(1, end);
            const rest = s.slice(end + 1);
            return {host, port: rest.startsWith(':') ? rest.slice(1) : ''};
        }
    }
    const first = s.indexOf(':');
    const last = s.lastIndexOf(':');
    if (first >= 0 && first === last) {
        return {host: s.slice(0, last), port: s.slice(last + 1)};
    }
    return {host: s, port: ''};
};
const lanParts = computed(() => splitEndpoint(props.endpoint));
const lanServer = computed(() => lanParts.value.host);
const lanPort = computed(() => lanParts.value.port);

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

// One field of the form on its own: a reader who has the address already and wants
// only the port should not have to take the pair apart by hand.
async function copyPart(text: string) {
    if (!text) return;
    await writeClipboard(text);
}
</script>

<template>
    <section class="lan-panel conn-lan" :data-lang-tick="langTick"
             :aria-label="t('lan.guide.title')">
        <div class="lan-stub">
            <span class="lan-chip">LAN</span>
            <span class="lan-stub-sub">{{ t('lan.guide.sub') }}</span>
        </div>

        <div class="lan-sheet">
            <span class="lan-th">{{ t('lan.guide.tag.net') }}</span>
            <span class="lan-td lan-td-text">{{ t('lan.guide.s1') }}</span>

            <span class="lan-th">{{ t('lan.guide.tag.device') }}</span>
            <span class="lan-td">
                <div class="lan-dock" role="group" :aria-label="t('lan.guide.title')">
                    <button v-for="p in platforms" :key="p"
                            type="button" :aria-pressed="platform === p"
                            :class="{on: platform === p}"
                            @click="platform = p">
                        <span class="lan-dock-name">{{ platformLabel[p] }}</span>
                    </button>
                </div>
            </span>

            <span class="lan-th">{{ t('lan.guide.tag.path') }}</span>
            <span class="lan-td">
                <div class="lan-path">
                    <template v-for="(hop, i) in platformPath" :key="hop + i">
                        <span class="lan-step">
                            <span v-if="i" class="lan-arrow" aria-hidden="true">›</span>
                            <span class="lan-hop" :class="{last: i === platformPath.length - 1}">{{ hop }}</span>
                        </span>
                    </template>
                </div>
            </span>

            <div class="lan-cap">{{ t('lan.guide.fill') }}</div>

            <span class="lan-th">{{ t('lan.guide.field.server') }}</span>
            <span class="lan-td lan-td-num">
                <span class="lan-field-v mono">{{ lanServer }}</span>
                <button class="lan-field-copy" type="button"
                        :title="t('btn.copy')" :aria-label="t('btn.copy')"
                        @click="copyPart(lanServer)">
                    <CopyFilled class="ic"/>
                </button>
            </span>

            <span class="lan-th">{{ t('lan.guide.field.port') }}</span>
            <span class="lan-td lan-td-num">
                <span class="lan-field-v mono lan-port">{{ lanPort }}</span>
                <button class="lan-field-copy" type="button"
                        :title="t('btn.copy')" :aria-label="t('btn.copy')"
                        @click="copyPart(lanPort)">
                    <CopyFilled class="ic"/>
                </button>
            </span>

            <span class="lan-th lan-th-end">{{ t('lan.guide.tag.check') }}</span>
            <span class="lan-td lan-td-text lan-td-end">{{ t('lan.guide.s5') }}</span>
        </div>

        <p class="lan-note">{{ t('lan.guide.note') }}</p>
    </section>
</template>
