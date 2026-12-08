<script setup lang="ts">
// A dial: a circle with a needle, turned to set a value. The three settings it
// drives — the type scale, the palette's colour, the hover surface — are all "one
// number between two ends", and a needle is a better picture of one number than a
// row of cells is: the reader sees where the value sits in the range, and drags
// it where they want it.
//
// The value is normalised to 0..1 whatever the units behind it; the caller maps it
// back. The sweep is 270° — from 135° to 405° in SVG's own angles, which is
// bottom-left round the top to bottom-right — so the gap at the bottom is where the
// pointer may rest without grabbing the dial, and every value on the arc has one
// place on the circle.
import {computed, onBeforeUnmount, ref, watch} from 'vue';

const props = withDefaults(defineProps<{
    // 0..1.
    modelValue: number;
    label: string;
    hint?: string;
    // Printed under the dial (e.g. "110%", "#7c5cff").
    readout?: string;
    // The needle's colour — the setting's own value, so the dial shows what it sets.
    tone?: string;
    // One keyboard press, and the smallest step a drag snaps to.
    step?: number;
    // Where a double-click puts the value, when there is a "back to default".
    // `null` means "there is a reset, but the caller performs it" — it arrives as a
    // `reset` event instead of a number (the two colour dials: back to the theme's own).
    resetValue?: number | null;
    // 不可用时整枚旋钮退出交互，但仍然占位——一页四枚旋钮，少一枚会让人以为读错了页。
    disabled?: boolean;
    ariaMin?: number;
    ariaMax?: number;
    ariaText?: string;
}>(), {step: 0.05, tone: 'var(--accent)'});

// v-model's own event: the dial is a controlled input, and the caller decides what
// the number means (percent, hue, anything else).
const emit = defineEmits<{'update:modelValue': [v: number]; reset: []}>();

const R = 20;
const C = 2 * Math.PI * R;
const SWEEP = 270;
const ARC = C * SWEEP / 360;

const clamp01 = (v: number) => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
const value = computed(() => clamp01(props.modelValue));
const needleDeg = computed(() => -135 + value.value * SWEEP);
const fill = computed(() => ARC * value.value);
const ariaNow = computed(() => {
    const min = props.ariaMin ?? 0;
    const max = props.ariaMax ?? 100;
    return Math.round(min + value.value * (max - min));
});

const dial = ref<SVGSVGElement | null>(null);
let dragging = false;
let current = clamp01(props.modelValue);
watch(() => props.modelValue, v => { current = clamp01(v); });

const angleOf = (e: PointerEvent): number => {
    const el = dial.value;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (dx === 0 && dy === 0) return -135 + value.value * SWEEP;
    let deg = Math.atan2(dx, -dy) * 180 / Math.PI;
    if (deg > 180) deg -= 360;
    if (deg < -180) deg += 360;
    if (deg > 135 || deg < -135) {
        return deg > 0 ? 135 : -135;
    }
    return deg;
};

const emitVal = (raw: number) => {
    const step = props.step > 0 ? props.step : 0.01;
    const snapped = Math.round(raw / step) * step;
    const next = clamp01(Number(snapped.toFixed(6)));
    if (Math.abs(next - current) < 1e-6) return;
    current = next;
    emit('update:modelValue', next);
};

const setFrom = (deg: number) => emitVal((deg + 135) / SWEEP);

const stopWinDrag = () => {
    dragging = false;
    window.removeEventListener('pointerup', stopWinDrag);
    window.removeEventListener('pointercancel', stopWinDrag);
};
onBeforeUnmount(stopWinDrag);

const onDown = (e: PointerEvent) => {
    if (props.disabled || e.button !== 0) return;
    dragging = true;
    try {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
        window.addEventListener('pointerup', stopWinDrag);
        window.addEventListener('pointercancel', stopWinDrag);
    }
    setFrom(angleOf(e));
    e.preventDefault();
};

const onMove = (e: PointerEvent) => {
    if (!dragging || props.disabled) return;
    setFrom(angleOf(e));
};

const onUp = (e: PointerEvent) => {
    stopWinDrag();
    try {
        (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch { /* never captured */ }
};

const onKey = (e: KeyboardEvent) => {
    if (props.disabled) return;
    const step = props.step > 0 ? props.step : 0.05;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        emitVal(current + step);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        emitVal(current - step);
    } else if (e.key === 'Home') {
        emitVal(0);
    } else if (e.key === 'End') {
        emitVal(1);
    } else {
        return;
    }
    e.preventDefault();
    e.stopPropagation();
};

const onReset = () => {
    if (props.disabled || props.resetValue === undefined) return;
    // null: the caller owns the reset (a colour goes back to the theme's own, which is
    // not a number this dial could be handed).
    if (props.resetValue === null) {
        emit('reset');
        return;
    }
    if (!Number.isFinite(props.resetValue)) return;
    const next = clamp01(props.resetValue);
    current = next;
    emit('update:modelValue', next);
};
</script>

<template>
    <div class="knob" :class="{'is-disabled': disabled}" :title="hint">
        <svg class="knob-dial" ref="dial" viewBox="0 0 48 48" role="slider"
             :tabindex="disabled ? -1 : 0"
             :aria-disabled="disabled ? 'true' : undefined"
             :aria-label="label"
             :aria-valuemin="ariaMin ?? 0" :aria-valuemax="ariaMax ?? 100"
             :aria-valuenow="ariaNow"
             :aria-valuetext="ariaText ?? `${Math.round(value * 100)}%`"
             @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp"
             @lostpointercapture="stopWinDrag"
             @keydown="onKey" @dblclick="onReset">
            <!-- 盘面：一块自己的地。没有它，弧与指针落在同样深浅的卡面上，看不
                 出这是一只旋钮；有了它，指针指的是一枚实体。 -->
            <circle class="knob-face" cx="24" cy="24" r="22.5"/>
            <circle class="knob-track" cx="24" cy="24" :r="R"
                    :stroke-dasharray="`${ARC} ${C}`" transform="rotate(135 24 24)"/>
            <circle class="knob-fill" cx="24" cy="24" :r="R" :stroke="tone"
                    :stroke-dasharray="`${fill} ${C}`" transform="rotate(135 24 24)"/>
            <line class="knob-needle" x1="24" y1="25" x2="24" y2="9.5" :stroke="tone"
                  :transform="`rotate(${needleDeg} 24 24)`"/>
            <circle class="knob-hub" cx="24" cy="24" r="2.8" :fill="tone"/>
        </svg>
        <span class="knob-name">{{ label }}</span>
        <span v-if="readout" class="knob-read mono">{{ readout }}</span>
    </div>
</template>
