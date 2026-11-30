import { createApp, h } from 'vue'
// Real country flags (ISO 3166-1, SVG) for node names — see components/NodeName.vue.
import 'flag-icons/css/flag-icons.min.css'
import './style.css'
import App from './App.vue'
import CrashBoundary from './CrashBoundary.vue'
import { loadTips } from './tips';
import { initAppBg } from './lib/appbg';

// The transient words live in public/fa/tips and arrive over fetch. Chinese is
// awaited here — a few milliseconds of a blank window — so the very first word
// the app speaks is a word rather than a key. Any other language is loaded with
// the settings that name it, which is later and does not hold the paint.
await loadTips('zh')

// 上次选中的背景图先铺上，窗口第一帧就是它。
initAppBg()

// CrashBoundary keeps a render error from blanking the whole window: the app
// reports what went wrong instead of silently disappearing.
createApp({
  render: () => h(CrashBoundary, null, { default: () => h(App) }),
}).mount(document.getElementById('app')!)
