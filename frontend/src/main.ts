import { createApp, h } from 'vue'
// Real country flags (ISO 3166-1, SVG) for node names — see components/NodeName.vue.
import 'flag-icons/css/flag-icons.min.css'
import './style.css'
import App from './App.vue'
import CrashBoundary from './CrashBoundary.vue'
import { loadTips } from './tips';
import { initAppBg } from './lib/appbg';
import { lsGet } from './lib/shared';
import { THEME_STORE_KEY, THEME_VARIANT_STORE_KEY } from './lib/theme';

// The first frame should already be in the palette the window was left in: the
// settings file only answers over the bridge after the tips fetch below, and the
// default theme would otherwise paint first. The last chosen theme is cached with
// its ground (see persistTheme in App.vue); 'custom' is only worn when a palette
// is actually stored, since without one it means the bare root colours.
const cachedTheme = lsGet(THEME_STORE_KEY);
if (cachedTheme && (cachedTheme !== 'custom' || lsGet('custom-palette'))) {
  document.documentElement.setAttribute('data-theme', cachedTheme);
  document.documentElement.setAttribute('data-variant',
    lsGet(THEME_VARIANT_STORE_KEY) === 'light' ? 'light' : 'dark');
}

// The transient words live in public/fa/tips and arrive over fetch. Chinese is
// awaited here — a few milliseconds of a blank window — so the very first word
// the app speaks is a word rather than a key. Any other language is loaded with
// the settings that name it, which is later and does not hold the paint.
await loadTips('zh')

// 背景图先铺 localStorage 里的 1920 缓存，磁盘原图返回后再替换。
initAppBg()

// CrashBoundary keeps a render error from blanking the whole window: the app
// reports what went wrong instead of silently disappearing.
createApp({
  render: () => h(CrashBoundary, null, { default: () => h(App) }),
}).mount(document.getElementById('app')!)
