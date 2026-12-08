// 程序背景图：原图存进 exe 同级的 bg_img 目录（见 app_appbg.go），那片磁盘
// 是唯一来源。localStorage 只留一张 1920 的缩略图给窗口首帧占位——读盘和
// base64 编码都要时间，同步读出的这张让窗口一打开就有图，原图返回后再换。
import * as API from '../../wailsjs/go/main/App';

const CACHE_KEY = 'app-bg-cache';
const STAMP_KEY = 'app-bg-cache-stamp';

let current = '';

// 设置页那一格要跟着磁盘上的结果刷新，所以改动统一广播。
const listeners = new Set<(url: string) => void>();
const emit = () => listeners.forEach(cb => cb(current));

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
    emit();
};

// ---- 首帧缓存 ----
// 一张最长边 1920 的 JPEG，够清楚又不撞 localStorage 的配额；原图换过
// （外部替换了 bg_img 里的文件）就按指纹重建一次。
const stamp = (url: string) => (url ? `${url.length}:${url.slice(0, 96)}` : '');
const readStamp = () => {
    try { return localStorage.getItem(STAMP_KEY) || ''; } catch { return ''; }
};
const writeCache = (url: string): boolean => {
    try {
        if (url) localStorage.setItem(CACHE_KEY, url);
        else localStorage.removeItem(CACHE_KEY);
        return true;
    } catch {
        // 配额不足就放弃首帧缓存；调用方不写指纹，下次启动会再试一次。
        return false;
    }
};

// 把原图缩成 1920 的 JPEG。GIF 会取首帧；磁盘上的原图到达后仍是动图。
const shrink = (url: string) => new Promise<string>(resolve => {
    if (!url) return resolve('');
    const img = new Image();
    img.onload = () => {
        const k = Math.min(1, 1920 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        const g = c.getContext('2d');
        if (!g) return resolve('');
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve('');
    img.src = url;
});

const cacheImage = (url: string) => {
    shrink(url).then(small => {
        // 指纹只在缓存真的落盘后写：写失败却留下指纹，下次启动会跳过重建，
        // 首帧缓存就永久停在旧图或没有图上。
        if (!writeCache(small)) return;
        try {
            if (small) localStorage.setItem(STAMP_KEY, stamp(url));
            else localStorage.removeItem(STAMP_KEY);
        } catch { /* 配额不足就放弃首帧缓存 */ }
    });
};

// 磁盘上的 bg_img 是唯一来源：启动时读它，改完再读回来对齐。
const readDisk = () => call(() => API.LoadAppBg())
    .then(url => {
        if (typeof url !== 'string') return;
        adopt(url);
        if (!url || stamp(url) !== readStamp()) cacheImage(url);
    })
    .catch(() => { });

export const setAppBg = (url: string) => {
    adopt(url);
    // 先落盘到 bg_img，再按磁盘结果校正；写不进去时界面退回原来的图。
    call(() => (url ? API.SaveAppBg(url) : API.ClearAppBg())).then(readDisk, readDisk);
};

export const initAppBg = () => {
    // 旧版本在 localStorage 里留过整张 data URL，清掉免得白占配额。
    try { localStorage.removeItem('app-bg-image'); } catch { }
    // 先同步铺上缓存：窗口第一帧就有图，磁盘原图返回后再替换。
    try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) adopt(cached);
    } catch { /* private mode: no first-frame picture */ }
    readDisk();
};

// 原图原样读成 data URL，不缩放也不重编码：清晰度和格式（含 GIF 动图）
// 都留给 bg_img 里的那一份拷贝。
export const fileToBgUrl = (file: File) => new Promise<string>(resolve => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => resolve('');
    r.readAsDataURL(file);
});
