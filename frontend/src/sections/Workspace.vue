<script setup lang="ts">
// The workspace: the window the subscriptions and the settings share.
//
// It stands on the node list's own ground (see .subs-cards) — the reader came
// here for one of the two, and the other is one press away in the same place,
// instead of being a window of its own somewhere else in the frame.
//
// The head carries the two doors: 订阅分组 and 设置. The settings page inside it
// is a page with its own left column (the options, as cards) and its right
// column (the option that is open); the subscriptions are a grid of cards.
import {t} from '../i18n';

defineProps<{
    // Which of the two the window is showing.
    mode: 'subs' | 'settings';
    // How many subscriptions there are — the figure the reader scans the tab for.
    count: number;
}>();

const emit = defineEmits<{
    mode: [m: 'subs' | 'settings'];
}>();
</script>

<template>
    <div class="subs-cards" role="dialog" :aria-label="t('nav.title')">
        <div class="subs-cards-head">
            <div class="ws-tabs">
                <button class="ws-tab" :class="{on: mode === 'subs'}"
                        :aria-pressed="mode === 'subs'" @click="emit('mode', 'subs')">
                    {{ t('rd.subs') }}<span class="ws-count">{{ count }}</span>
                </button>
                <button class="ws-tab" :class="{on: mode === 'settings'}"
                        :aria-pressed="mode === 'settings'" @click="emit('mode', 'settings')">
                    {{ t('rd.settings') }}
                </button>
            </div>
        </div>
        <div class="ws-body"><slot/></div>
    </div>
</template>
