// The subscription cards over the node list.
//
// They used to be a panel of their own down the window's right side, with a
// grip to size it and a swing to open and close. Both are gone: the cards are
// laid out across the node table's own ground now, and they come and go
// without a motion — the reader asked for the list of subscriptions, not for
// a door to swing.
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { main } from '../../wailsjs/go/models';

export function useSubsCards(deps: {
    groups: Ref<main.GroupInfo[]>;
}) {
    // Whether the cards are over the node list.
    const subsDrop = ref(false);

    const openSubs = () => {
        subsDrop.value = true;
    };
    const closeSubs = () => {
        subsDrop.value = false;
    };
    // The group editor is a form inside a card, not a window of its own, so
    // there is no second kind of close: the cards simply go.
    const hardCloseSubs = () => {
        subsDrop.value = false;
    };

    // The rail's subscriptions entry: resident while there is a subscription to
    // open, null in a rail with nothing behind the icon (see the conditional).
    const subsBtnRef = ref<HTMLButtonElement | null>(null);

    // The first Tab press of a session lands on "all subscriptions" and puts the
    // cards there in the same keystroke. With nothing focused yet — activeElement
    // is the body — that press had nothing to spend: it was only ever going to put
    // the focus on the first focusable thing in the window, which is this button.
    // From then on the button's own handler does the toggling, so the two presses
    // together read as one switch.
    //
    // The gesture waits with the button: with no icon in the rail the ref is null
    // and the press falls through to the traversal it would always take.
    let tabHandler: ((e: KeyboardEvent) => void) | null = null;
    onMounted(() => {
        tabHandler = (e: KeyboardEvent) => {
            if (e.key !== 'Tab' || e.shiftKey) return;
            if (document.activeElement !== null && document.activeElement !== document.body) return;
            if (!subsBtnRef.value) return;
            if (subsDrop.value) return;
            // The cards own the keyboard while they are up: the empty-focus
            // convenience is for a window with nothing else on it, not a way to
            // pull the cards away from a dialog the reader is working in. The
            // settings are a page of the same workspace now (.settings-page),
            // so the old .settings-dock selector saw nothing there and let the
            // first Tab flip the workspace's page out from under the reader.
            if (document.querySelector('.modal-mask, .subs-cards, .settings-page, .console, .conn-panel, .exit-panel, .lan-panel')) return;
            e.preventDefault();
            subsBtnRef.value?.focus();
            openSubs();
        };
        window.addEventListener('keydown', tabHandler);
    });
    onBeforeUnmount(() => {
        if (tabHandler) window.removeEventListener('keydown', tabHandler);
    });

    // The cards answer to Escape. The rail's own button toggles them, and a
    // dialog raised from a card belongs to the same conversation as the list
    // behind it, so a press inside that dialog must not take the cards away.
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        if (document.querySelector('.modal-mask, .ctxmenu, .config-bar-menu, .titlebar-menu, .log-level-menu')) return;
        closeSubs();
    };
    window.addEventListener('keydown', onKey);
    onBeforeUnmount(() => {
        window.removeEventListener('keydown', onKey);
    });

    return { subsDrop, openSubs, closeSubs, hardCloseSubs, subsBtnRef };
}
