// The app's actions, extracted from App.tsx (the "--- actions ---" block and the
// reload/loadProfiles plumbing). They run against the shared state through the deps
// object App.vue hands in — the refs are read and written at call time, which is the
// same "always current" guarantee the React version got from its ref mirrors.
import type { Ref } from 'vue';
import { watch } from 'vue';
import * as API from '../../wailsjs/go/main/App';
import { db, main } from '../../wailsjs/go/models';
import { t } from '../i18n';
import { tip } from '../tips';
import { errText } from '../lib/shared';
import { hostFirstSegment } from '../lib/text';
import { MODE_HAS_LATENCY, MODE_HAS_PURITY, MODE_HAS_SPEED, type Dict } from '../lib/metrics';
import { HOVER_SWITCH_DELAY } from '../lib/settings-meta';
import { STOPPED } from './shared-consts';
import jsQR from 'jsqr';
import QRCode from 'qrcode';

export interface AppActionsDeps {
    groups: Ref<main.GroupInfo[]>;
    gid: Ref<number>;
    profiles: Ref<main.ProfileInfo[]>;
    selected: Ref<number>;
    running: Ref<number>;
    // The same value for the event handlers, which are installed once: the id a
    // core:exit carries has to be judged against the node running NOW, not against
    // the one that was running when the listener was built.
    runningIdRef: Ref<number>;
    applyRunning: (id: number) => void;
    busyRef: Ref<boolean>;
    setBusy: (v: boolean) => void;
    testingRef: Ref<boolean>;
    setTesting: (v: boolean) => void;
    testingMode: Ref<number>;
    testProgress: Ref<{ done: number; total: number }>;
    sort: Ref<{ key: 'latency' | 'downSpeed' | 'upSpeed'; dir: 1 | -1 } | null>;
    spMode: Ref<{ vpn: boolean; systemProxy: boolean }>;
    spBusyRef: Ref<boolean>;
    setSpBusyBoth: (v: 'vpn' | 'systemProxy' | null) => void;
    egress: Ref<string>;
    setEgressOpen: (v: boolean) => void;
    // The file's own answer for the egress mode, re-read from the settings:
    // what a failed write is rolled back to (see setEgressMode's catch).
    refreshEgress: () => Promise<void>;
    exitTick: Ref<number>;
    gConfirm: Ref<number | null>;
    importOpen: Ref<boolean>;
    importText: Ref<string>;
    scanErr: Ref<string>;
    previewOpen: Ref<boolean>;
    previewText: Ref<string>;
    qrOpen: Ref<boolean>;
    qrDataUrl: Ref<string>;
    moveOpen: Ref<boolean>;
    listKey: Ref<number>;
    query: Ref<string>;
    subBusy: Ref<boolean>;
    subsDrop: Ref<boolean>;
    connOpen: Ref<boolean>;
    showLogs: Ref<boolean>;
    openLogsOnce: () => void;
    editor: Ref<{ title: string; initial: Dict; onSave: (v: Dict) => Promise<void>; onDiscard?: () => Promise<void> } | null>;
    // Bumped when the backend says groups or their members moved: the search pool
    // in App is rebuilt off it (see profilesEpoch there).
    profilesEpoch: Ref<number>;
    notify: (text: string, kind?: 'ok' | 'err') => void;
    loadFileCats: () => Promise<void>;
    openSubs: () => void;
    // The raw flag setter is not enough: the subscriptions and the settings are
    // two pages of one workspace, so asking to see the subscriptions has to turn
    // the settings page off as well (see App.vue's setWorkspaceMode).
    showSubsView: () => void;
    closeSubs: () => void;
    hardCloseSubs: () => void;
}

export function useActions(deps: AppActionsDeps) {
    // --- actions ---

    // The latest loadProfiles call only: see the guard inside it.
    const profileLoadSeq = { current: 0 };

    const loadProfiles = async (g: number) => {
        // A sequence guard, because callers race: group switches (clicks and the
        // three-second hover) fire back-to-back, and a slower answer for the
        // earlier group would overwrite the newer one's list otherwise.
        const seq = ++profileLoadSeq.current;
        try {
            const ps = await API.ListProfiles(g);
            if (seq === profileLoadSeq.current) deps.profiles.value = ps;
        } catch (e) {
            if (seq === profileLoadSeq.current) console.error('ListProfiles failed:', e);
        }
    };

    // Ordered, because two reloads race: an event and a finally block both re-read
    // the tree (a subscription import landing while a start finishes), and the loser
    // used to be whichever answered last — the older answer, overwriting the newer
    // tree and the newer running id with it.
    const reloadSeq = { current: 0 };
    const reload = async (forceGid?: number) => {
        const seq = ++reloadSeq.current;
        const gs = await API.ListGroups();
        // A newer reload owns the tree now. This one's answer is handed back as it is
        // rather than read out of deps: the winner may still be in flight, and its tree
        // is then older than this one — which is what the callers that decide from the
        // return value (a reset, a delete) would be acting on.
        if (seq !== reloadSeq.current) return gs;
        deps.groups.value = gs;
        const want = forceGid ?? deps.gid.value;
        if (gs.length > 0 && !gs.some(x => x.id === want)) deps.gid.value = gs[0].id;
        else deps.gid.value = want;
        const rp = await API.RunningProfile();
        if (seq !== reloadSeq.current) return deps.groups.value;
        deps.applyRunning(rp);
        return gs;
    };

    // reload, but refusing to throw: for the finally blocks and the fire-and-forget
    // callers, where a rejected ListGroups would arrive as an unhandled rejection
    // with the UI already reset and nothing to show for it.
    const reloadQuiet = async (forceGid?: number) => {
        try {
            return await reload(forceGid);
        } catch (e) {
            console.error('reload failed:', e);
            return undefined;
        }
    };

    const groupSelectSeq = { current: 0 };
    let groupPersistTail: Promise<void> = Promise.resolve();
    const selectGroup = async (id: number) => {
        const seq = ++groupSelectSeq.current;
        deps.gid.value = id;
        deps.selected.value = -1;
        // The list comes first: remembering the subscription writes the settings
        // file, and making the table wait on that disk round-trip is what made a
        // hover switch feel like it lagged by a second or two.
        await loadProfiles(id);
        // Remember the subscription so a restart reopens it. Writes are queued so
        // an older request cannot finish after a newer selection and overwrite it.
        const persist = groupPersistTail.then(async () => {
            if (seq !== groupSelectSeq.current || deps.gid.value !== id) return;
            try {
                await API.SetCurrentGroup(id);
            } catch {
                // Persisting the view is a convenience; failing at it must not stop
                // the list from having switched.
            }
        });
        groupPersistTail = persist.catch(() => { });
        await persist;
    };

    // Hover-to-switch. The pointer has to hold a card for the whole delay, and still be
    // on it when the delay ends: the wait is a question — has the pointer settled here?
    // — and only a yes at the end of it makes that subscription current. A hover that is
    // abandoned part way through is dropped rather than deferred, so sweeping down the
    // strip loads nothing and the table is left exactly where it was.
    const hoverTimer: { current: number | null } = { current: null };
    // The timer fires after a render or two, so it must not read a gid from its
    // closure: a click elsewhere in the window can change the current group in the
    // meantime, and switching back to where it was would be a visible step backwards.
    //
    // The same ref serves the handlers that come back from a long wait — a
    // subscription update, a whole-group speed test, a batch that resolves every
    // node's domains, the settings settle. Minutes can pass inside those, and the gid
    // their closure was built with may by then be a subscription the reader has left
    // behind: reloading THAT group's list is how one group's nodes ended up under
    // another group's highlight, with nothing later to correct it.
    const gidRef: Ref<number> = deps.gid;

    const hoverSwitch = (id: number) => {
        if (id === deps.gid.value) return;
        if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => {
            hoverTimer.current = null;
            // Asked of the DOM at the end rather than cancelled by a leave handler,
            // because a card is two rows: crossing from its name down to its figures
            // raises leave and then enter for the same subscription within one task, and
            // a cancel would turn the three seconds into a wait the pointer can break by
            // moving twenty pixels. Either half of the card matches this, so the two
            // rows count as the one target they are drawn as.
            if (!document.querySelector(`article[data-gid="${id}"]:hover`)) return;
            if (id !== gidRef.value) selectGroup(id);
        }, HOVER_SWITCH_DELAY);
    };

    // A pending switch must not fire after the dialog is gone.
    // (App.vue tears the timer down with the component; see onBeforeUnmount there.)

    const start = async (id: number) => {
        if (id < 0) return deps.notify(tip('core.needsNode'), 'err');
        if (deps.busyRef.value) return;
        // 节点先行：a double-click on a row starts the node, plainly if no mode is
        // on — the core listens on its local port and the TUN or system-proxy
        // switch on top of it is a separate, deliberate press. The backend no
        // longer refuses a bare start, and the switches refuse to turn on until
        // a node like this one is running.
        try {
            deps.setBusy(true);
            await API.StartProfile(id);
            deps.applyRunning(id);
            deps.notify(tip('core.started'));
            // The panel's one automatic opening (see openLogsOnce): the first
            // start of a session is where the core's own words are worth
            // watching, and the reader who never opened the console does not
            // know that is where they went.
            deps.openLogsOnce();
        } catch (e) {
            deps.notify(tip('core.startFailed', errText(e)), 'err');
            // And the list this row came from is re-read. A start that failed because
            // the node is gone (the backend says so in as many words: a subscription
            // update replaced it) leaves a row on screen that no longer exists, and
            // the next press on it would fail exactly the same way. Re-reading here is
            // what takes the stale row away, at the moment the reader finds out about
            // it rather than on some later event.
            await loadProfiles(gidRef.value);
        } finally {
            await reloadQuiet();
            deps.setBusy(false);
        }
    };

    const stop = async () => {
        if (deps.busyRef.value) return;
        try {
            deps.setBusy(true);
            await API.StopProfile();
            deps.applyRunning(STOPPED);
            deps.notify(tip('core.stopDone'));
        } catch (e) {
            deps.notify(tip('core.stopFailed', errText(e)), 'err');
        } finally {
            await reloadQuiet();
            deps.setBusy(false);
        }
    };

    const switchTo = async (id: number) => {
        if (id < 0) return deps.notify(tip('core.needsNode'), 'err');
        if (deps.busyRef.value) return;
        const name = deps.profiles.value.find(p => p.id === id)?.name ?? `#${id}`;
        try {
            deps.setBusy(true);
            await API.StartProfile(id);
            deps.applyRunning(id);
            deps.exitTick.value++;
            deps.notify(tip('core.switchedTo', name));
        } catch (e) {
            deps.notify(tip('core.switchFailed', errText(e)), 'err');
        } finally {
            await reloadQuiet();
            deps.setBusy(false);
        }
    };

    // Clears every profile's latency, speed and traffic counters. The list is
    // reloaded from the backend afterwards so the cleared columns actually show.
    const resetMetrics = async () => {
        // Same re-entry contract as start/stop: a clear landing mid-start must
        // not flip the busy flag (and free the start's guard) underneath it.
        if (deps.busyRef.value) return;
        try {
            deps.setBusy(true);
            await API.ResetMetrics();
            const gs = await reload();
            await loadProfiles(gs.some(x => x.id === deps.gid.value) ? deps.gid.value : (gs[0]?.id ?? deps.gid.value));
            // The search list holds the other subscriptions' rows, and their counters
            // were cleared too: without this they stayed on the old figures until the
            // box was retyped.
            deps.profilesEpoch.value++;
            deps.notify(tip('metrics.cleared'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        } finally {
            deps.setBusy(false);
        }
    };

    const runBatch = async (kind: 'dedupe' | 'failed' | 'resolve') => {
        try {
            const n = kind === 'dedupe' ? await API.DeduplicateGroup(deps.gid.value)
                : kind === 'failed' ? await API.RemoveFailedProfiles(deps.gid.value)
                    : await API.ResolveGroupDomains(deps.gid.value);
            // The batch acts on the group on screen when it is pressed; the list that
            // is refreshed afterwards belongs to whatever group is on screen then,
            // since resolving a group's domains is a long walk.
            await loadProfiles(gidRef.value);
            if (n === 0) {
                deps.notify(tip('batch.none'));
                return;
            }
            deps.notify(tip(kind === 'dedupe' ? 'batch.deduped'
                : kind === 'failed' ? 'batch.removed' : 'batch.resolved', n));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    let speedtestRun: { cancelled: boolean } | null = null;
    let speedtestSeq = 0;

    const stopSpeedtest = async () => {
        const stopSeq = speedtestSeq;
        if (speedtestRun) speedtestRun.cancelled = true;
        deps.setTesting(false);
        deps.testProgress.value = { done: 0, total: 0 };
        try {
            await API.CancelSpeedtest();
            if (speedtestSeq === stopSeq) await loadProfiles(gidRef.value);
            deps.notify(tip('metrics.stopped'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    const speedTest = async (mode: number, wholeGroup: boolean, id?: number) => {
        const target = id ?? deps.selected.value;
        if (!wholeGroup && target < 0) {
            deps.notify(tip('core.needsNode'), 'err');
            return;
        }
        // A new run takes the one in progress over, instead of being dropped.
        // Refusing the press while a test ran left the OLD group's run going
        // under the new group's table: the reader had switched subscriptions,
        // pressed test, and watched the previous group's nodes keep being
        // measured. The backend already answers a new run by cancelling the
        // previous one and waiting for it to drain (see takeOverSpeedtest); the
        // old run is flagged here so its late answer cannot reload the list or
        // announce "done" over this run's.
        if (speedtestRun) speedtestRun.cancelled = true;
        const run: { cancelled: boolean } = { cancelled: false };
        speedtestRun = run;
        speedtestSeq++;
        let handSorted = false;
        let stopHandWatch: (() => void) | null = null;
        try {
            deps.setTesting(true);
            deps.testingMode.value = mode;
            deps.testProgress.value = { done: 0, total: wholeGroup ? deps.profiles.value.length : 1 };
            const speedMode = MODE_HAS_SPEED(mode);
            const purityMode = MODE_HAS_PURITY(mode);
            if (!purityMode) {
                deps.sort.value = { key: speedMode ? 'downSpeed' : 'latency', dir: speedMode ? -1 : 1 };
                stopHandWatch = watch(deps.sort, () => { handSorted = true; });
            }
            const clearsLatency = MODE_HAS_LATENCY(mode);
            const clearsSpeed = speedMode;
            deps.profiles.value = deps.profiles.value.map(p => {
                if (!wholeGroup && p.id !== target) return p;
                return {
                    ...p,
                    latency: clearsLatency ? 0 : p.latency,
                    downSpeed: clearsSpeed ? 0 : p.downSpeed,
                    upSpeed: clearsSpeed ? 0 : p.upSpeed,
                    purity: purityMode ? 0 : p.purity,
                };
            });
            const res = wholeGroup
                ? await API.SpeedtestGroup(deps.gid.value, mode)
                : await API.SpeedtestProfiles([target], mode);
            if (run.cancelled) return;
            await loadProfiles(gidRef.value);
            if (res.length === 0) {
                deps.notify(tip('metrics.groupEmpty'), 'err');
                return;
            }
            deps.notify(tip('metrics.speedDone'));
            if (!purityMode && !handSorted) {
                deps.sort.value = { key: speedMode ? 'downSpeed' : 'latency', dir: speedMode ? -1 : 1 };
            }
            deps.loadFileCats();
        } catch (e) {
            if (!run.cancelled) {
                deps.notify(errText(e), 'err');
                // The columns were cleared optimistically before the call: a round that
                // never ran has to take that back from the backend, or the table shows
                // every node as 0 until something else reloads it.
                await loadProfiles(gidRef.value);
            }
        } finally {
            stopHandWatch?.();
            if (speedtestRun === run) {
                deps.setTesting(false);
                deps.testProgress.value = { done: 0, total: 0 };
                speedtestRun = null;
            }
        }
    };

    const updateSub = async (targetGid: number): Promise<boolean> => {
        // Said rather than dropped: a pull asked for while a node action is in flight
        // did nothing at all, and the caller (the new-subscription entry above all)
        // had no way to tell a skipped pull from a finished one.
        if (deps.busyRef.value) {
            deps.notify(t('sub.busy'), 'err');
            return false;
        }
        try {
            deps.setBusy(true);
            const res: any = await API.UpdateSubscription(targetGid);
            await reload();
            await loadProfiles(gidRef.value);
            deps.notify(tip('sub.updated'));
            const skipped: string[] = res?.skipped ?? [];
            if (skipped.length > 0) {
                // The sentence already carries the total; the list is only a sample,
                // and its separator must not hard-code Chinese into every language.
                const shown = skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? '…' : '');
                deps.notify(t('sub.skipped', skipped.length, shown), 'err');
            }
            return true;
        } catch (e) {
            deps.notify(errText(e), 'err');
            return false;
        } finally {
            deps.setBusy(false);
        }
    };

    // Two-step confirmation on the row's own delete button: the first click arms
    // it, the second one within four seconds removes the subscription. Same pattern
    // as the node list's rows.
    //
    // One timer at a time, and the handle kept: the timer was never stored, so a
    // second press on another row left the first one running, and the one that
    // fired first cleared a confirmation the reader had just been given. The
    // handle is handed out so the window can cancel it on the way out (see
    // App.vue's onBeforeUnmount).
    const gConfirmTimer: { current: number | null } = { current: null };
    const deleteGroup = async (targetGid: number) => {
        if (deps.gConfirm.value !== targetGid) {
            deps.gConfirm.value = targetGid;
            if (gConfirmTimer.current !== null) window.clearTimeout(gConfirmTimer.current);
            gConfirmTimer.current = window.setTimeout(() => {
                gConfirmTimer.current = null;
                if (deps.gConfirm.value === targetGid) deps.gConfirm.value = null;
            }, 4000);
            return;
        }
        if (gConfirmTimer.current !== null) {
            window.clearTimeout(gConfirmTimer.current);
            gConfirmTimer.current = null;
        }
        deps.gConfirm.value = null;
        try {
            await API.DeleteGroup(targetGid);
            const gs = await reload();
            // deleting the active group switches to another one
            const want = gs.some(x => x.id === deps.gid.value) ? deps.gid.value : (gs.length > 0 ? gs[0].id : -1);
            if (want < 0) {
                // ListProfiles(-1) means "every group" to the backend. With no
                // group left there is nothing to show, and an all-groups list
                // under a "no group" tab is a table of orphans.
                deps.gid.value = -1;
                deps.profiles.value = [];
            } else {
                await loadProfiles(want);
            }
            deps.notify(tip('group.deleted'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    // System proxy and TUN both take over the machine's network path, so running
    // them together is not a meaningful combination — traffic would be captured
    // twice. Switching one on clears the other inside the backend, as part of the
    // same action, so nothing is decided about it here.
    //
    // The switch paints itself before the call is answered. Turning TUN on is not a
    // quick write: the running core is stopped, the mode is applied, and with the
    // internal TUN driver the app hands itself to UAC and comes back as a new
    // process — seconds in which a button that still looked off read as a press that
    // had been ignored, so the reader pressed it again, and again, and every press
    // asked for another stop/start. Three things follow from that: the optimistic
    // state below is what the backend is about to say anyway (the two clear each
    // other, so the one switched on is the only one on), the call corrects it once
    // it answers, and a press arriving while the first is still out is dropped
    // rather than queued — the reader asked for the mode, not for two of them.
    const toggleSP = async (kind: 'vpn' | 'systemProxy', on: boolean) => {
        if (deps.spBusyRef.value) return;
        // 节点先行：a mode with nothing behind it captures nothing, so the
        // switches answer the missing step instead of calling the backend —
        // which refuses with the same words for the paths that bypass this
        // handler (the tray, the hotkeys).
        if (on && deps.running.value === STOPPED) {
            deps.notify(t('sp.needNode'), 'err');
            return;
        }
        deps.setSpBusyBoth(kind);
        // And the wait is said in words, not only in the icon's breathing: switching
        // TUN can take seconds, and someone who pressed the switch deserves to read
        // what the app is doing rather than infer it from an animation. The words
        // are a line of the console now (see notify in App.vue) — the bar's slot
        // they used to hold is gone, and the outcome's own line follows below it.
        deps.notify(tip(on ? 'sp.turningOn' : 'sp.turningOff',
            t(kind === 'vpn' ? 'sp.tun' : 'sp.systemProxy')));
        deps.spMode.value = on
            ? { vpn: kind === 'vpn', systemProxy: kind === 'systemProxy' }
            : (kind === 'vpn' ? { ...deps.spMode.value, vpn: false } : { ...deps.spMode.value, systemProxy: false });
        try {
            if (kind === 'vpn') {
                await API.SetVPNMode(on);
            } else {
                await API.SetSystemProxyMode(on);
            }
            deps.spMode.value = await API.GetSPMode() as { vpn: boolean; systemProxy: boolean };
            // Switching a mode ON is announced by the backend: only it knows
            // whether a node was restarted under the new mode or is still to be
            // picked, and for TUN the app may be restarting this very moment, so
            // the message has to come from the side that survives that. Switching
            // one OFF is local knowledge and is reported here.
            if (!on) deps.notify(kind === 'vpn' ? tip('sp.tunOff') : tip('sp.systemOff'));
        } catch (e) {
            deps.notify(errText(e), 'err');
            // The optimistic state was a guess and the backend has just refused the
            // call, so the guess is taken back rather than left standing. The read
            // is guarded: this catch is already inside an onClick handler with no
            // catch of its own, and a rejection here would escape as an unhandled
            // one — with the optimistic switch still showing the wrong state.
            await API.GetSPMode()
                .then(m => deps.spMode.value = m as { vpn: boolean; systemProxy: boolean })
                .catch(() => { /* the next press re-reads the mode anyway */ });
        } finally {
            deps.setSpBusyBoth(null);
        }
    };

    // The bar's outbound mode is a setting, not a property of the active routing
    // profile: it decides what the configbuilder does with that profile — apply it,
    // or leave its rules out — rather than which profile is in use. So it is read
    // from the settings object, and refetched when the dialog saves one.
    // (refreshEgress itself stays in App.vue, beside the state it feeds, and is
    // handed in as deps.refreshEgress for the rollback below.)
    const setEgressMode = async (mode: string) => {
        deps.setEgressOpen(false);
        if (mode === deps.egress.value) return;
        // The same re-entry guard the start / stop / switch handlers keep, and for the
        // same reason: this stops and restarts the core. Without it a second press —
        // or a start the reader asked for while this one was still in flight — ran a
        // second stop/start pair, and whichever finished first took the flag down,
        // releasing a guard the other was still holding.
        if (deps.busyRef.value) {
            // Said rather than dropped: the card has already lit the new mode
            // (see pickRouteCard), and a press that silently did nothing read
            // as a broken card. What the card lit has to be put back as well,
            // or it stands on a mode the file never took until something else
            // re-reads it.
            deps.notify(t('egress.busy'), 'err');
            void deps.refreshEgress();
            return;
        }
        deps.setBusy(true);
        try {
            // One field, written where the settings live: the old shape read the whole
            // object and wrote it back, and a dialog save landing in between was
            // overwritten with the snapshot taken before it. The read-modify-write is
            // the backend's now, under the same lock every other writer holds.
            await API.SetEgressMode(mode);
            deps.egress.value = mode;
            // The node running now, not the one this render closed over: the settings
            // write above is a disk round trip, and a switch made while it was in
            // flight is the one to restart.
            const cur = deps.runningIdRef.value;
            if (cur === STOPPED) {
                deps.notify(tip('egress.saved', t(`egress.${mode}`)));
                return;
            }
            await API.StopProfile();
            await API.StartProfile(cur);
            deps.notify(tip('egress.savedRunning', t(`egress.${mode}`)));
        } catch (e) {
            deps.notify(errText(e), 'err');
            // The card kept the pressed value locally (the model's own
            // fallback state): a write that failed has to put it back by hand,
            // or the card stays lit over a file that still holds the old mode
            // — and nothing else corrects it until the dialog is reopened.
            // The re-read is the file's truth, not this handler's guess.
            await deps.refreshEgress();
        } finally {
            // Quiet, so a failed re-read cannot leave the guard standing: this is the
            // only path that clears it.
            await reloadQuiet();
            deps.setBusy(false);
        }
    };

    // The protocol arrives with the call: it used to come from a select in the
    // bottom bar, and is now picked from the node menu's own submenu, where the
    // choice and the action it belongs to are finally in the same place.
    // 新增 = 先建一个空节点再打开编辑器（创建要拿到 id，编辑窗口才知道编的是谁）。
    // 读者若不保存，刚建的节点就被收回——"新增"取消后不留下一具空壳。
    const addProfile = async (proto: string) => {
        try {
            const id = await API.CreateProfile(proto, deps.gid.value);
            await reload();
            await loadProfiles(deps.gid.value);
            deps.selected.value = id;
            await editProfile(id, async () => {
                await deleteProfile(id, true);
            });
        } catch (e) {
            deps.notify(tip('profile.createFailed', errText(e)), 'err');
        }
    };

    // The entity JSON carries runtime bookkeeping beside what the reader edits:
    // the identity the store files the node under (id/gid), the measurements
    // (yc/speed/report), and the traffic counters. None of it is configuration —
    // a node that never ran even drew its empty traffic counter as an empty
    // frame — so the form shows the rest, and every one of these is merged back
    // untouched at save, from the read this dialog opened with (an edit must not
    // reset the counters it hid).
    const EDITOR_HIDDEN_KEYS = ['id', 'gid', 'yc', 'report', 'downSpeed', 'upSpeed', 'traffic'];

    const editProfile = async (id: number, onDiscard?: () => Promise<void>) => {
        try {
            const json = await API.GetProfileJSON(id);
            const full = JSON.parse(json);
            const initial: Dict = { ...full };
            for (const k of EDITOR_HIDDEN_KEYS) delete initial[k];
            deps.editor.value = {
                title: `${t('btn.edit')} #${id}`,
                initial,
                onSave: async (v) => {
                    const merged: Dict = { ...v };
                    for (const k of EDITOR_HIDDEN_KEYS) if (k in full) merged[k] = full[k];
                    await API.SaveProfileJSON(id, JSON.stringify(merged));
                    // gidRef, not the closure gid: the dialog can stand open
                    // across a hotkey group switch, and saving into the stale
                    // group's list would leave the new group's rows overwritten.
                    await loadProfiles(gidRef.value);
                    deps.notify(tip('profile.saved'));
                },
                onDiscard,
            };
        } catch (e) {
            // The editor never opened, so the discard the caller handed over —
            // 新增 and 克隆 hand one in to retract their just-created record —
            // runs here rather than being dropped: dropped, it left a created
            // node nobody asked to keep, with no dialog on screen saying why.
            try {
                await onDiscard?.();
            } catch { /* the notify below carries the first failure */ }
            deps.notify(errText(e), 'err');
        }
    };

    const cloneProfile = async (id: number) => {
        try {
            const nid = await API.CloneProfile(id);
            await reload();
            await loadProfiles(deps.gid.value);
            deps.selected.value = nid;
            deps.notify(tip('profile.cloned'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    // `quiet` is for the discard a cancel runs: the record was a draft the reader never
    // saved, and "deleted" is the wrong word for taking that back.
    const deleteProfile = async (id: number, quiet = false) => {
        try {
            await API.DeleteProfile(id);
            deps.selected.value = -1;
            await reload();
            await loadProfiles(deps.gid.value);
            if (!quiet) deps.notify(tip('profile.deleted'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    const copyLink = async (id: number, nekoray: boolean) => {
        try {
            const link = await API.ExportLink(id, nekoray);
            await API.WriteClipboard(link);
            deps.notify(tip('profile.linkCopied'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    let importBusy = false;
    const doImport = async () => {
        if (importBusy) return;
        importBusy = true;
        try {
            const ids = await API.ImportLinks(deps.importText.value, deps.gid.value);
            deps.importOpen.value = false;
            deps.importText.value = '';
            await reload();
            await loadProfiles(deps.gid.value);
            deps.notify(tip('import.done', ids.length));
        } catch (e) {
            deps.notify(errText(e), 'err');
            await reload().catch(() => { /* the error already said its piece */ });
            await loadProfiles(deps.gid.value).catch(() => { /* the error already said its piece */ });
        } finally {
            importBusy = false;
        }
    };

    const importFromClipboard = async () => {
        // Wrapped like every sibling action: a clipboard another process holds
        // (clipboard managers, Office, RDP all do this) rejects the read, and an
        // unhandled rejection out of a click handler lands on the root crash
        // boundary — the whole window for a toast's worth of trouble.
        try {
            deps.importText.value = await API.ReadClipboard();
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    // The file import, from the titlebar's search field: the chooser named the
    // format, the backend aims the picker by it, reads the whole file and
    // dispatches it by shape — a sing-box config's outbounds, a Clash config,
    // a link list — rather than by its suffix. The file lands as its own
    // subscription card, named after itself, and the backend's groups:changed
    // switches the view onto it — so this side only says what happened. A
    // partial import arrives as the result plus an error (see doImport for
    // the same reading): the card is real and already selected by the event,
    // under the failure notice.
    const importConfigFile = async (kind: string) => {
        try {
            const res = await API.ImportConfigFile(kind);
            if (res) deps.notify(tip('import.fileDone', res.ids.length));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    const doPreview = async (id?: number) => {
        const target = id ?? deps.selected.value;
        if (target < 0) return deps.notify(tip('core.needsNode'), 'err');
        try {
            deps.previewText.value = await API.PreviewConfig(target);
            deps.previewOpen.value = true;
        } catch (e) {
            deps.notify(tip('config.previewFailed', errText(e)), 'err');
        }
    };

    // A subscription now starts here: the link pasted into the search box and
    // Enter-ed. The form the drawer's plus button used to raise is gone with the
    // button — the box IS the form: host from the link becomes the name, the rest
    // of the fields take their defaults, and the pull runs the moment the record
    // exists. Any half-made record comes back out on the way down (UpdateGroup is
    // the step that can fail on a bad link), so a retry does not leave a husk
    // behind. The pull itself is `updateSub`'s own work — success opens the drawer
    // with the new entry on it; a failed pull leaves the record (its refresh
    // button can reach it again) and says why.
    const addSubFromSearch = async (raw: string) => {
        const url = raw.trim();
        if (deps.subBusy.value) return;
        // The same reentry gate the pull itself keeps (see updateSub): a node
        // action in flight would make the pull return silently, leaving a
        // brand-new subscription of zero nodes and no word about either. Said
        // here, before the record exists, so the retry after the action settles
        // is one press on the same box.
        if (deps.busyRef.value) {
            deps.notify(t('sub.busy'), 'err');
            return;
        }
        try {
            deps.subBusy.value = true;
            let host = '';
            try { host = new URL(url).hostname; } catch { /* named by fallback */ }
            // A subscription's automatic name is the first label of its host, which is
            // what makes two links under one provider both "done". The repeat is
            // numbered instead of renamed: "done", "done #2", "done #3" — the card
            // shows exactly what was stored, and a name the reader typed is never
            // touched.
            const taken = new Set(deps.groups.value.map(g => g.name));
            const base = hostFirstSegment(url) || host || t('groups.unnamed');
            let name = base;
            for (let n = 2; taken.has(name); n++) name = `${base} #${n}`;
            const newGid = await API.CreateGroup(name);
            try {
                await API.UpdateGroup(new db.Group({
                    id: newGid, name, url,
                    front_proxy_id: -1, archive: false,
                    sub_interval: 0,
                }));
                await reload();
            } catch (e) {
                try { await API.DeleteGroup(newGid); } catch { /* the first failure is the story */ }
                throw e;
            }
            const ok = await updateSub(newGid);
            if (ok) deps.query.value = '';
            deps.showSubsView();
        } catch (e) {
            deps.notify(errText(e), 'err');
        } finally {
            deps.subBusy.value = false;
        }
    };

    let moveBusy = false;
    const moveTo = async (targetGid: number, id?: number) => {
        if (moveBusy) return;
        const target = id ?? deps.selected.value;
        if (target < 0) return deps.notify(tip('core.needsNode'), 'err');
        moveBusy = true;
        try {
            await API.MoveProfile(target, targetGid);
            deps.moveOpen.value = false;
            deps.selected.value = -1;
            await reload();
            await loadProfiles(deps.gid.value);
            deps.notify(tip('core.moved'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        } finally {
            moveBusy = false;
        }
    };

    const showQR = async (id: number) => {
        try {
            const link = await API.ExportLink(id, false);
            deps.qrDataUrl.value = await QRCode.toDataURL(link, { width: 320, margin: 1 });
            deps.qrOpen.value = true;
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    // The same dialog for a subscription's own address. A node's link has to be exported
    // by the backend; a subscription is a URL that is already on the row, so this one is
    // drawn from what the reader is looking at and needs no round trip at all. Takes the
    // value rather than the id because that is all it needs, and an empty one is simply
    // not drawn (the button does not appear without an address to encode).
    const showUrlQR = async (url?: string) => {
        if (!url) return;
        try {
            deps.qrDataUrl.value = await QRCode.toDataURL(url, { width: 320, margin: 1 });
            deps.qrOpen.value = true;
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    // The same export, for a subscription rather than a node: the file it writes carries
    // every node the group holds, in the format the reader picked from the card's
    // export list — sing-box JSON, Clash YAML, a link list, or that list base64 wrapped.
    const exportGroupConfig = async (id: number, kind: string) => {
        try {
            const path = await API.ExportGroupConfig(id, kind);
            if (path) deps.notify(tip('config.exported', path));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    // The subscription's address, as text rather than as the QR picture beside it. Two
    // steps like every other copy in the app: the async clipboard is what a browser
    // page uses, and the backend's own writer is the fallback when the custom scheme
    // refuses it.
    const copySubUrl = async (url: string) => {
        if (!url) return;
        try {
            try {
                await navigator.clipboard.writeText(url);
            } catch {
                await API.WriteClipboard(url);
            }
            deps.notify(t('sub.urlCopied'));
        } catch (e) {
            deps.notify(errText(e), 'err');
        }
    };

    const scanImage = (file: File) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        // Both outcomes release the blob and both say something. A file the engine
        // cannot decode (a HEIC, a truncated PNG) used to take neither path: the
        // button looked as if it had not been pressed, and the object URL stayed alive
        // for the life of the window.
        img.onerror = () => {
            URL.revokeObjectURL(url);
            deps.scanErr.value = t('qr.decodeFailed');
        };
        img.onload = () => {
            try {
                if (img.width <= 0 || img.height <= 0) {
                    deps.scanErr.value = t('qr.decodeFailed');
                    return;
                }
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    deps.scanErr.value = t('qr.decodeFailed');
                    return;
                }
                ctx.drawImage(img, 0, 0);
                const data = ctx.getImageData(0, 0, img.width, img.height);
                const code = jsQR(data.data, data.width, data.height);
                if (code && code.data) {
                    deps.importText.value = deps.importText.value ? deps.importText.value + '\n' + code.data : code.data;
                    deps.scanErr.value = '';
                } else {
                    deps.scanErr.value = t('qr.notFound');
                }
            } catch {
                // An image past the canvas engine's limits, or a canvas that cannot be
                // read: both used to escape the handler and leave the button looking
                // as if it had never been pressed.
                deps.scanErr.value = t('qr.decodeFailed');
            } finally {
                URL.revokeObjectURL(url);
            }
        };
        img.src = url;
    };

    return {
        loadProfiles, reload, reloadQuiet, profileLoadSeq, selectGroup, hoverSwitch, hoverTimer,
        start, stop, switchTo, resetMetrics, runBatch, stopSpeedtest, speedTest,
        updateSub, deleteGroup, gConfirmTimer, toggleSP, setEgressMode,
        addProfile, editProfile, cloneProfile, deleteProfile, copyLink,
        doImport, importConfigFile, importFromClipboard, doPreview, addSubFromSearch, moveTo,
        showQR, showUrlQR, exportGroupConfig, copySubUrl, scanImage
    };
}
