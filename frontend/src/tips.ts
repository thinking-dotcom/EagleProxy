// The words the status bar shows for a moment. They live in public/fa/tips, one
// file per language, instead of in the components that happen to fire them: the
// whole vocabulary in one place, editable without touching code, and a new
// language is a new file rather than a new branch in here.
//
// The files are fetched rather than imported because that is what the public
// folder is for, and because a word that has not arrived yet must not keep the
// window from painting. tip() therefore falls back to Chinese and then to the
// key itself, which is loud enough to name the missing word without asserting
// anything false about what happened.

import {ref} from 'vue'
import {getLang, type Lang} from './i18n'

const FILE = 'fa/tips/tips.'

const tables: Partial<Record<Lang, Record<string, string>>> = {};
const inflight: Partial<Record<Lang, Promise<unknown>>> = {};
let fallback: Record<string, string> = {};
const tipsRev = ref(0);

export function loadTips(lang: Lang): Promise<unknown> {
    if (tables[lang]) return Promise.resolve();
    const pending = inflight[lang];
    if (pending) return pending;
    const p = fetch(FILE + lang + '.json')
        .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((json: unknown) => {
            if (!json || typeof json !== 'object' || Array.isArray(json)) return;
            const table: Record<string, string> = {};
            for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
                if (typeof v === 'string') table[k] = v;
            }
            tables[lang] = table;
            if (lang === 'zh') fallback = table;
            tipsRev.value++;
        })
        .catch(() => {})
        .finally(() => {
            if (inflight[lang] === p) delete inflight[lang];
        });
    inflight[lang] = p;
    return p;
}

export function tip(key: string, ...args: (string | number)[]): string {
    void tipsRev.value;
    const s = tables[getLang()]?.[key] ?? fallback[key] ?? key;
    if (!args.length) return s;
    return s.replace(/\{(\d+)\}/g, (m, i) => {
        const v = args[Number(i)];
        return v === undefined ? m : String(v);
    });
}