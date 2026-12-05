<script setup lang="ts">
import {ref, watch} from 'vue';
import {t} from "./i18n";
import {captureName, heldModifiers} from "./lib/jsonform";

// A key combination, recorded by pressing it. The stored spelling ("Ctrl+Alt+X") is the
// backend's, and typing it by hand is the kind of thing that looks right and is not —
// so the field cannot be typed into at all: it is either showing a combination or
// waiting for one.
const props = defineProps<{
    hotkeyKey: string;
    // acceptHotkey is asked before a combination is recorded and its answer is
    // awaited, so it stays a callable prop rather than an emit: an emit cannot
    // hand the boolean back.
    acceptHotkey?: (key: string, combo: string) => Promise<boolean>;
}>();

// value/onChange 是受控状态，映射为 v-model（defineModel）；onCapture -> 'capture'。
const emit = defineEmits<{capture: [active: boolean]}>();
const value = defineModel<string>({required: true});

const listening = ref(false);
const status = ref('');
let accepting = false;
let blurredDuringAccept = false;
let suppressNextFocus = false;

watch(listening, (on, _, onCleanup) => {
    if (!on) return;
    emit('capture', true);
    onCleanup(() => emit('capture', false));
});

const press = async (e: KeyboardEvent) => {
    if (!listening.value) return;
    // A combination is not a chord to trap the reader in: Tab (either way) leaves the
    // field instead of being recorded as a modifier with nothing after it.
    if (e.key === 'Tab') {
        listening.value = false;
        status.value = '';
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (accepting) return;
    if (e.key === 'Backspace' || e.key === 'Delete') {
        value.value = '';
        listening.value = false;
        status.value = '';
        return;
    }
    const name = captureName(e.key);
    const mods = heldModifiers(e);
    if (!name) {
        status.value = mods ? mods + '+…' : '…';
        return;
    }
    if (name === 'Esc' && !mods) {
        listening.value = false;
        status.value = '';
        return;
    }
    if (!mods && !/^F([1-9]|1[0-9]|2[0-4])$/.test(name)) {
        status.value = t('hk.needMod');
        return;
    }
    const combo = mods ? mods + '+' + name : name;
    accepting = true;
    blurredDuringAccept = false;
    let taken = true;
    try {
        if (props.acceptHotkey) taken = await props.acceptHotkey(props.hotkeyKey, combo);
    } catch {
        taken = false;
    } finally {
        accepting = false;
    }
    if (!listening.value || blurredDuringAccept) {
        // A dialog opened over the field took the focus while the answer was coming
        // and hands it back when it closes: without this the field would start
        // recording again the moment it did, and swallow the next key press.
        suppressNextFocus = blurredDuringAccept;
        listening.value = false;
        status.value = '';
        return;
    }
    if (!taken) {
        suppressNextFocus = true;
        listening.value = false;
        status.value = '';
        return;
    }
    value.value = combo;
    listening.value = false;
    status.value = '';
};

const onKeyUp = (e: KeyboardEvent) => {
    if (!listening.value || accepting) return;
    if (status.value.endsWith('…')) {
        const mods = heldModifiers(e);
        status.value = mods ? mods + '+…' : '';
    }
};

const onFocus = () => {
    if (suppressNextFocus) {
        suppressNextFocus = false;
        return;
    }
    listening.value = true;
};

const onClick = () => {
    suppressNextFocus = false;
    listening.value = true;
};

const onBlur = () => {
    if (accepting) {
        blurredDuringAccept = true;
        return;
    }
    listening.value = false;
    status.value = '';
};
</script>

<template>
    <input :class="`hk-input${listening ? ' listening' : ''}`"
           readonly
           :value="listening ? (status || t('hk.press')) : value"
           :placeholder="t('hk.unset')"
           @focus="onFocus"
           @click="onClick"
           @blur="onBlur"
           @keydown="press"
           @keyup="onKeyUp"/>
</template>
