<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";
import * as API from "../../wailsjs/go/main/App";
import {db, main} from "../../wailsjs/go/models";
import {t} from "../i18n";
import {tip} from "../tips";
import {errText} from "../lib/shared";
import {CheckFilled, CloseFilled, LoadingFilled} from "../lib/icons";

const props = defineProps<{
    gid: number;
    reload: () => Promise<void>;
}>();

const emit = defineEmits<{
    done: [];
    notify: [t: string, k?: "ok" | "err"];
}>();

const g = ref<any>(null);
const profiles = ref<main.ProfileInfo[]>([]);
const err = ref("");
const busy = ref(false);
const root = ref<HTMLElement | null>(null);
let mounted = true;
onBeforeUnmount(() => { mounted = false; });

// The editor is absolutely positioned under its card; on the last row it opens
// below the grid's scrollport and the press looks like it did nothing. Bring it
// into view as soon as it has data.
watch(g, async v => {
    if (!v) return;
    await nextTick();
    root.value?.scrollIntoView({block: "nearest", inline: "nearest"});
});

watch(() => props.gid, (gid, _, onCleanup) => {
    let alive = true;
    onCleanup(() => { alive = false; });
    g.value = null;
    profiles.value = [];
    err.value = "";
    (async () => {
        try {
            const grp: any = await API.GetGroup(gid);
            if (!alive) return;
            g.value = grp;
        } catch (e) {
            if (!alive) return;
            emit("notify", errText(e), "err");
            emit("done");
            return;
        }
        try {
            const list = await API.ListProfiles(gid);
            if (!alive) return;
            profiles.value = list;
        } catch (e) {
            if (!alive) return;
            emit("notify", errText(e), "err");
        }
    })();
}, {immediate: true});

const set = (k: string, v: unknown) => { g.value = {...g.value, [k]: v}; };

// The proxy list arrives after the group (ListProfiles). Under :value, the placeholder
// option that was standing in for the id disappeared when the list named it, the
// browser dropped the selection, and the unchanged prop was never written again. A
// v-model's own update hook re-applies the value after every patch, so the field
// shows the id it holds the moment the options can name it.
const frontProxy = computed({
    get: () => g.value?.front_proxy_id ?? -1,
    set: v => set("front_proxy_id", Number(v)),
});

const save = async () => {
    if (busy.value || !g.value) return;
    err.value = "";
    busy.value = true;
    try {
        await API.UpdateGroup(new db.Group(g.value));
    } catch (e) {
        if (mounted) err.value = errText(e);
        busy.value = false;
        return;
    }
    // The save has landed. Refreshing the cards is a separate step: folded into the
    // same try, a failed reload was reported as "save failed" and invited a second
    // save for an edit that had already been written.
    try {
        await props.reload();
    } catch { /* the list catches up on the next reload */ }
    busy.value = false;
    if (!mounted) return;
    emit("notify", tip("group.saved"));
    emit("done");
};
</script>

<template>
    <!-- The editor answers Escape itself: the stop below keeps the key from the
        workspace behind it, and without a handler here that left the press doing
        nothing at all while the cursor was in one of these fields. -->
    <!-- contextmenu is stopped as well as clicks: the card around this form cancels the
        native menu, and cancelling it here took right-click paste out of these fields. -->
    <div class="sub-edit-body" ref="root" v-if="g" @click.stop @contextmenu.stop @keydown.stop @keydown.esc="emit('done')">
        <div class="gform">
            <label class="gf-row">
                <span>{{ t("groups.name") }}</span>
                <input :value="g.name ?? ''" :placeholder="t('groups.unnamed')"
                       @input="set('name', ($event.target as HTMLInputElement).value)"/>
            </label>
            <label class="gf-row">
                <span>{{ t("col.subUrl") }}</span>
                <input :value="g.url ?? ''" placeholder="https://example.com/sub"
                       @input="set('url', ($event.target as HTMLInputElement).value)"/>
            </label>
            <label class="gf-row">
                <span>{{ t("groups.frontProxy") }}</span>
                <select v-model="frontProxy">
                    <option :value="-1">{{ t("groups.noFrontProxy") }}</option>
                    <option v-if="(g.front_proxy_id ?? -1) > 0 && !profiles.some(p => p.id === g.front_proxy_id)"
                            :value="g.front_proxy_id">#{{ g.front_proxy_id }}</option>
                    <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name || p.address }}</option>
                </select>
            </label>
            <label class="gf-row">
                <span>{{ t("groups.interval") }}</span>
                <input type="number" min="0" step="5" :value="g.sub_interval ?? 0"
                       @change="set('sub_interval', Math.max(0, Math.round(Number(($event.target as HTMLInputElement).value) || 0)))"/>
            </label>
        </div>
        <div class="errline" v-if="err">{{ err }}</div>
        <div class="sub-edit-foot">
            <button class="btn ghost" :disabled="busy" @click="emit('done')">
                <CloseFilled class="ic"/>{{ t("btn.cancel") }}
            </button>
            <button class="btn primary" :disabled="busy" @click="save">
                <LoadingFilled v-if="busy" class="ic spin"/><CheckFilled v-else class="ic"/>{{ t("btn.save") }}
            </button>
        </div>
    </div>
</template>
