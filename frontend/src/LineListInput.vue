<script setup lang="ts">
import {ref, watch} from 'vue';
import {t} from "./i18n";
import {fieldLabel} from "./lib/jsonform";
import {AddFilled, CloseFilled} from './lib/icons';

// A value that is a list of lines, edited as a table of rows.
//
// Two things the textarea this replaces could not say. Where one identifier ended and the
// next began was a newline in a block of text, and the row number — which is what the
// order means, because the fetcher tries these in order until one is accepted (see
// netx.UserAgents) — was something to be counted. So the number is a column, and a line
// separates the rows.
//
// The rows are held as local state rather than read back off the string every time: a
// trailing blank line is dropped when a value is first read (a file that ended in a
// newline should not open with an empty row), but that same rule would eat the blank the
// reader just added with 新增 and the button would look dead. So the array is the truth
// while editing, and the string is only re-parsed when something outside changed it.
//
// value/onChange 是受控状态，映射为 v-model（defineModel）。
const props = withDefaults(defineProps<{fieldKey?: string}>(), {fieldKey: 'user_agent2'});
const value = defineModel<string>({required: true});

let rowSeq = 0;
type RowItem = {id: number; text: string};
const toRows = (s: string): RowItem[] => {
    const lines = (s ?? '').split('\n');
    while (lines.length > 1 && lines[lines.length - 1].trim() === '') lines.pop();
    const list = lines.length ? lines : [''];
    return list.map(text => ({id: ++rowSeq, text}));
};

const rows = ref<RowItem[]>(toRows(value.value));

const serialized = () => {
    const lines = rows.value.map(r => r.text);
    while (lines.length > 1 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines.join('\n');
};

watch(value, (v) => {
    if (v !== serialized()) rows.value = toRows(v);
});

const write = () => { value.value = serialized(); };

const editRow = (i: number, e: Event) => {
    rows.value[i].text = (e.target as HTMLInputElement).value;
    write();
};

const addRow = () => {
    rows.value.push({id: ++rowSeq, text: ''});
};

const delRow = (i: number) => {
    if (rows.value.length === 1) rows.value[0].text = '';
    else rows.value.splice(i, 1);
    write();
};
</script>

<template>
    <div class="ltable">
        <div class="ltable-row" v-for="(row, i) in rows" :key="row.id">
            <span class="ltable-n">{{ i + 1 }}</span>
            <input :value="row.text"
                   :aria-label="`${fieldLabel(props.fieldKey)} ${i + 1}`"
                   @input="editRow(i, $event)"/>
            <button type="button" class="ltable-del"
                    :title="t('btn.delete')" :aria-label="t('btn.delete')"
                    @click="delRow(i)">
                <CloseFilled class="ic"/>
            </button>
        </div>
        <!-- The row that is not there yet. A button rather than a blank last row, so the
             count of identifiers on screen is the count in the file. -->
        <button type="button" class="ltable-add" @click="addRow">
            <AddFilled class="ic"/>{{ t('btn.add') }}
        </button>
    </div>
</template>
