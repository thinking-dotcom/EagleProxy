// 程序背景图：图片压小后存进 exe 同级的 bg_img 目录（见 app_appbg.go），重启
// 后恢复同一个背景。localStorage 只留一份副本让窗口第一帧就有图，磁盘为准。
import * as API from '../../wailsjs/go/main/App';

const KEY = 'app-bg-image';
let current = (() => {
    try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
})();

// 设置页那一格要跟着磁盘上的结果刷新，所以改动统一广播。
const listeners = new Set<(url: string) => void>();
const emit = () => listeners.forEach(cb => cb(current));

const cache = (url: string) => {
    try {
        if (url) localStorage.setItem(KEY, url);
        else localStorage.removeItem(KEY);
    } catch { /* 配额不足时只保留磁盘副本 */ }
};

// 浏览器里预览前端时没有 Wails 的 go 桥，调用会同步抛错，包一层当作没有后端。
const call = <T,>(fn: () => Promise<T>) => {
    try { return fn(); } catch { return Promise.resolve(undefined as T); }
};

const paint = (url: string) => {
    const root = document.documentElement;
    if (!url) {
        root.style.removeProperty('--app-bg-image');
        root.removeAttribute('data-app-bg');
        return;
    }
    root.style.setProperty('--app-bg-image', `url("${url}")`);
    root.setAttribute('data-app-bg', '1');
};

export const appBg = () => current;

export const onAppBg = (cb: (url: string) => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
};

const adopt = (url: string) => {
    if (url === current) return;
    current = url;
    paint(url);
    cache(url);
    emit();
};

export const setAppBg = (url: string) => {
    adopt(url);
    // 落盘到 bg_img；目录不可写时只留 localStorage。
    call(() => (url ? API.SaveAppBg(url) : API.ClearAppBg())).catch(() => { });
};

export const initAppBg = () => {
    paint(current);
    // 磁盘上的 bg_img 才是准的，localStorage 只是首帧缓存。
    call(() => API.LoadAppBg())
        .then(url => { if (typeof url === 'string') adopt(url); })
        .catch(() => { });
};

// 最长边缩到 1920 再编码，一张照片几百 KB，localStorage 放得下。
export const fileToBgUrl = (file: File) => new Promise<string>(resolve => {
    const raw = () => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.readAsDataURL(file);
    };
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        URL.revokeObjectURL(src);
        const k = Math.min(1, 1920 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        const g = c.getContext('2d');
        if (!g) return raw();
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(src); raw(); };
    img.src = src;
});
