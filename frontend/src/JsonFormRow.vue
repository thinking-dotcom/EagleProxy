<script setup lang="ts">
import {ref, watch} from 'vue';
import {arrayToText, fieldHint, fieldLabel, fieldOptions, fieldPlaceholder, FIELD_OPTIONS, HOTKEY_KEY, isPlainObject, LINE_LIST_KEYS, LONG_KEYS, NUMERIC_LIST_KEYS, textToArray, type Json} from './lib/jsonform';
import HotkeyInput from './HotkeyInput.vue';
import LineListInput from './LineListInput.vue';
import JsonForm from './JsonForm.vue';

const props = defineProps<{
    k: string;
    v: Json;
    depth: number;
    fullRow?: string[];
    acceptHotkey?: (key: string, combo: string) => Promise<boolean>;
}>();

const emit = defineEmits<{
    set: [k: string, v: Json];
    hotkeyCapture: [active: boolean];
}>();

const numDraft = ref<string | null>(null);
const arrDraft = ref<string | null>(null);
let arrNumeric = NUMERIC_LIST_KEYS.has(props.k)
    || (Array.isArray(props.v) && props.v.length > 0 && props.v.every(x => typeof x === 'number'));

watch(() => props.v, v => {
    if (Array.isArray(v) && v.length > 0) {
        // What the list is now decides how the field is read back: a list that holds
        // anything but numbers is not a numeric one, and reading it as one dropped
        // every such entry without a word. An emptied list keeps what it was — the
        // next thing typed into a cleared numeric field is a number.
        arrNumeric = v.every(x => typeof x === 'number');
    }
    if (numDraft.value !== null && typeof v === 'number' && Number(numDraft.value) !== v) numDraft.value = null;
    if (arrDraft.value !== null && Array.isArray(v) && arrayToText(v) === arrDraft.value) arrDraft.value = null;
});

const onNumInput = (e: Event) => {
    const txt = (e.target as HTMLInputElement).value;
    numDraft.value = txt;
    if (txt === '' || txt === '-' || txt === '.' || txt === '-.') return;
    const n = Number(txt);
    if (Number.isFinite(n)) emit('set', props.k, n);
};

const onNumBlur = () => {
    if (numDraft.value === '' || numDraft.value === '-') {
        emit('set', props.k, 0);
    }
    numDraft.value = null;
};

const onArrInput = (e: Event) => {
    const txt = (e.target as HTMLInputElement).value;
    arrDraft.value = txt;
    const trimmed = txt.trim();
    if (trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) emit('set', props.k, parsed as Json[]);
        } catch {
            // 等待用户输入完整 JSON 数组，绝不按逗号拆毁对象数组
        }
        return;
    }
    // null: the text is not a list this field can hold (a number where the list wants
    // one) — the draft stays on screen and the value stays what it was.
    const next = textToArray(txt, arrNumeric ? [0] : (props.v as Json[]));
    if (next && next !== props.v) emit('set', props.k, next);
};

const onArrBlur = () => {
    if (arrDraft.value === null) return;
    const txt = arrDraft.value;
    arrDraft.value = null;
    const trimmed = txt.trim();
    if (trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) emit('set', props.k, parsed as Json[]);
        } catch {
            // 非法 JSON 失焦时还原为原数组文本，避免损坏结构
        }
        return;
    }
    const next = textToArray(txt, arrNumeric ? [0] : (props.v as Json[]));
    if (next && next !== props.v) emit('set', props.k, next);
};
</script>

<template>
    <!-- A nested object is its own row: a boxed block rather than a control with a name in
         the label column beside it. Its name rides the block's own border (see .jf-nested)
         the way every frame in the settings sheet names itself, because the two fields the
         object holds are territory the reader walks into — a frame saying so on its own edge
         reads as a room with a door name, not as one label pointing at two values. -->
    <div class="jf-field jf-object" v-if="isPlainObject(v)">
        <div class="jf-nested" :data-title="fieldLabel(k)">
            <JsonForm :model-value="v as Record<string, Json>"
                      @update:model-value="nv => emit('set', k, nv)"
                      :depth="depth + 1"
                      @hotkey-capture="emit('hotkeyCapture', $event)"
                      :accept-hotkey="acceptHotkey"/>
        </div>
        <div class="jf-hint" v-if="fieldHint(k)">{{ fieldHint(k) }}</div>
    </div>
    <!-- A line-list row is boxed whole, the same treatment the nested object takes: a
         list is long enough to fill the row, its rows rule from edge to edge of the table
         inside it, and a name at the far end of a 150px label column reads as captioning
         nothing. The legend rides the box's border instead (see .jf-nested). -->
    <div class="jf-field jf-object" v-else-if="LINE_LIST_KEYS.has(k) && (typeof v === 'string' || v == null)">
        <div class="jf-nested" :data-title="fieldLabel(k)">
            <LineListInput :model-value="(v as string) ?? ''"
                           :field-key="k"
                           @update:model-value="nv => emit('set', k, nv)"/>
        </div>
        <div class="jf-hint" v-if="fieldHint(k)">{{ fieldHint(k) }}</div>
    </div>
    <div v-else :class="`jf-field${LONG_KEYS.has(k) ? ' jf-long' : fullRow?.includes(k) ? ' jf-full' : ''}`">
        <label :title="fieldLabel(k) === k ? k : `${fieldLabel(k)} · ${k}`">{{ fieldLabel(k) }}</label>
        <input v-if="Array.isArray(v)"
               :value="arrDraft ?? arrayToText(v)"
               @input="onArrInput"
               @blur="onArrBlur"
               @keydown.enter="($event.target as HTMLInputElement).blur()"/>
        <label class="jf-check" v-else-if="typeof v === 'boolean'">
            <input type="checkbox" :checked="v"
                   @change="emit('set', k, ($event.target as HTMLInputElement).checked)"/>
        </label>
        <!-- The draft keeps what is still being typed: "-" and "1." are on their
             way to a number but Number() rejects both, and writing that NaN in
             would strand the field (and a null in the saved JSON). Failure to
             parse holds the last good value until blur settles on the draft. -->
        <input type="number" v-else-if="typeof v === 'number'"
               :value="numDraft ?? String(v)"
               @input="onNumInput"
               @blur="onNumBlur"/>
        <textarea rows="3" v-else-if="LONG_KEYS.has(k)"
                  :value="(v as string) ?? ''"
                  :placeholder="fieldPlaceholder(k)"
                  @input="emit('set', k, ($event.target as HTMLTextAreaElement).value)"/>
        <HotkeyInput v-else-if="HOTKEY_KEY.test(k)"
                     :model-value="(v as string) ?? ''"
                     @update:model-value="nv => emit('set', k, nv)"
                     @capture="emit('hotkeyCapture', $event)"
                     :hotkey-key="k"
                     :accept-hotkey="acceptHotkey"/>
        <!-- A field with a preset vocabulary is a dropdown, not a text input: the
             values are the config's own words (see FIELD_OPTIONS), and whatever is
             set rides the list even when it is not one of them. -->
        <select v-else-if="typeof v === 'string' && FIELD_OPTIONS[k]"
                :value="(v as string) ?? ''"
                @change="emit('set', k, ($event.target as HTMLSelectElement).value)">
            <option v-for="o in fieldOptions(k, (v as string) ?? '')" :key="o" :value="o">{{ o }}</option>
        </select>
        <input v-else
               :value="(v as string) ?? ''"
               :placeholder="fieldPlaceholder(k)"
               @input="emit('set', k, ($event.target as HTMLInputElement).value)"/>
        <div class="jf-hint" v-if="fieldHint(k)">{{ fieldHint(k) }}</div>
    </div>
</template>
