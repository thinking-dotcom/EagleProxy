// EagleProxy relay — a Cloudflare Worker that forwards the traffic the app needs
// from mainland networks that GitHub and subscription panels often refuse:
//
//   GET /tag?repo=owner/name          -> the latest release tag, as text
//   GET /releases?repo=owner/name     -> GitHub's release list (JSON, as-is)
//   GET /fetch?url=<encoded>          -> any public http(s) GET/HEAD, streamed
//
// /fetch is what carries release assets and subscription links. It forwards only
// the headers those need (Range, User-Agent, Accept, conditional GETs) and streams
// the body back untouched, so the app's segmented download and its subscription
// parser keep working.
//
// Optional secrets (wrangler secret put):
//   GITHUB_TOKEN — raises /releases from GitHub's anonymous 60/hour to 5000/hour.
//   TOKEN        — when set, every request must carry x-eagle-token or ?token=.

const UA = 'EagleRelay/1.0 (+https://github.com/thinking-dotcom/EagleProxy)';
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, HEAD, OPTIONS',
    'access-control-allow-headers': 'range,user-agent,accept,if-none-match,if-modified-since,x-eagle-token',
    'access-control-expose-headers': 'content-length,content-range,accept-ranges,content-disposition,subscription-userinfo,profile-title,profile-web-page-url',
};

const PASS_HEADERS = [
    'content-type', 'content-length', 'content-range', 'accept-ranges',
    'content-disposition', 'etag', 'last-modified', 'cache-control', 'expires',
    'subscription-userinfo', 'profile-title', 'profile-web-page-url',
];

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/health') {
            return json({ ok: true, service: 'eagle-relay' });
        }
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: CORS });
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return text('method not allowed', 405);
        }
        if (!authorized(request, env, url)) {
            return text('forbidden', 403);
        }

        switch (url.pathname) {
            case '/tag':
                return tag(url);
            case '/releases':
                return releases(url, env);
            case '/fetch':
                return relay(request, url);
            default:
                return text([
                    'EagleProxy relay',
                    '',
                    'GET /tag?repo=owner/name',
                    'GET /releases?repo=owner/name',
                    'GET /fetch?url=<encoded>',
                ].join('\n'), 404);
        }
    },
};

function authorized(request, env, url) {
    if (!env.TOKEN) return true;
    return request.headers.get('x-eagle-token') === env.TOKEN
        || url.searchParams.get('token') === env.TOKEN;
}

async function tag(url) {
    const repo = url.searchParams.get('repo') || '';
    if (!REPO_RE.test(repo)) return text('bad repo', 400);
    const tag = await latestTag(repo);
    return tag ? text(tag) : text('no release tag', 502);
}

async function latestTag(repo) {
    // Fetching the release page and letting the platform follow the redirects
    // answers both a repository rename and the tag in one request: resp.url is
    // the page the browser would have landed on.
    const resp = await fetch(`https://github.com/${repo}/releases/latest`, {
        headers: { 'user-agent': UA, accept: 'text/html' },
    });
    const m = resp.url && resp.url.match(/\/releases\/tag\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : '';
}

async function releases(url, env) {
    const repo = url.searchParams.get('repo') || '';
    if (!REPO_RE.test(repo)) return text('bad repo', 400);

    const headers = {
        'user-agent': UA,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
    };
    if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;

    let resp;
    try {
        resp = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, { headers });
    } catch (e) {
        resp = null;
    }

    if (resp && resp.status === 200) {
        const out = new Headers(CORS);
        out.set('content-type', 'application/json; charset=utf-8');
        const remaining = resp.headers.get('x-ratelimit-remaining');
        if (remaining) out.set('x-ratelimit-remaining', remaining);
        return new Response(resp.body, { status: 200, headers: out });
    }

    // The anonymous API quota is per source address, and Cloudflare's egress
    // addresses are shared by every Worker — 403 here says nothing about the
    // reader's own network. The release page carries the same assets (names,
    // links, sizes, sha256) without an API call, so that is what this answers
    // with when the API refuses. A GITHUB_TOKEN secret restores the API path
    // and its prerelease list.
    const body = resp ? await resp.text() : '';
    const page = await releasesFromPage(repo);
    if (page) return json(page);

    if (resp) {
        const out = new Headers(CORS);
        out.set('content-type', 'application/json; charset=utf-8');
        return new Response(body, { status: resp.status, headers: out });
    }
    return text('upstream unavailable', 502);
}

async function releasesFromPage(repo) {
    let tag;
    try {
        tag = await latestTag(repo);
    } catch {
        return null;
    }
    if (!tag) return null;

    let html;
    try {
        const resp = await fetch(`https://github.com/${repo}/releases/expanded_assets/${encodeURIComponent(tag)}`, {
            headers: { 'user-agent': UA, accept: 'text/html' },
        });
        if (!resp.ok) return null;
        html = await resp.text();
    } catch {
        return null;
    }

    const assets = [];
    for (const li of html.match(/<li[\s\S]*?<\/li>/g) || []) {
        const href = li.match(/href="(\/[^"]+\/releases\/download\/[^"]+)"/);
        if (!href) continue;
        const bold = li.match(/<span class="text-bold">([^<]+)<\/span>/);
        const digest = li.match(/sha256:[a-f0-9]{64}/);
        assets.push({
            name: bold ? bold[1].trim() : decodeURIComponent(href[1].split('/').pop()),
            browser_download_url: `https://github.com${href[1]}`,
            // The page prints "23.3 MB", which is rounded: the app checks the
            // downloaded length against this field, and a rounded number would
            // reject the very file it describes. 0 means unknown — the download
            // takes the exact length from Content-Range and verifies the sha256
            // above, so the size is not needed here.
            size: 0,
            digest: digest ? digest[0] : '',
        });
    }
    if (!assets.length) return null;

    return [{
        tag_name: tag,
        name: tag,
        html_url: `https://github.com/${repo}/releases/tag/${tag}`,
        body: '',
        prerelease: false,
        published_at: (html.match(/datetime="([^"]+)"/) || [])[1] || '',
        assets,
    }];
}

async function relay(request, url) {
    const raw = url.searchParams.get('url');
    if (!raw) return text('missing url', 400);

    let target;
    try {
        target = new URL(raw);
    } catch {
        return text('bad url', 400);
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        return text('only http(s)', 400);
    }
    if (!allowedPort(target.port)) return text('port not allowed', 400);
    if (privateHost(target.hostname)) return text('host not allowed', 400);

    const headers = {};
    for (const name of ['range', 'user-agent', 'accept', 'if-none-match', 'if-modified-since']) {
        const value = request.headers.get(name);
        if (value) headers[name] = value;
    }
    if (!headers['user-agent']) headers['user-agent'] = UA;

    let resp;
    try {
        resp = await fetch(target.toString(), {
            method: request.method,
            headers,
            redirect: 'follow',
        });
    } catch (e) {
        return text(`upstream: ${e.message}`, 502);
    }

    const out = new Headers(CORS);
    for (const name of PASS_HEADERS) {
        const value = resp.headers.get(name);
        if (value) out.set(name, value);
    }
    if (!out.has('content-type')) out.set('content-type', 'application/octet-stream');

    return new Response(request.method === 'HEAD' ? null : resp.body, {
        status: resp.status,
        headers: out,
    });
}

function allowedPort(port) {
    return port === '' || port === '80' || port === '443';
}

// The relay is reachable from the open internet, so it refuses the addresses a
// request could use to make Cloudflare's edge talk to something it should not:
// loopback, link-local, private ranges, and the metadata hostnames. DNS names
// that resolve into those ranges are not resolved here; the platform's egress
// cannot reach the reader's LAN anyway.
function privateHost(hostname) {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost')
        || host.endsWith('.local') || host.endsWith('.internal')
        || host === 'metadata.google.internal') {
        return true;
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
        const p = host.split('.').map(Number);
        return p[0] === 0 || p[0] === 10 || p[0] === 127
            || (p[0] === 169 && p[1] === 254)
            || (p[0] === 192 && p[1] === 168)
            || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)
            || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
            || (p[0] === 198 && (p[1] === 18 || p[1] === 19));
    }
    if (host.includes(':')) {
        return host === '::1' || host === '::'
            || host.startsWith('fc') || host.startsWith('fd')
            || host.startsWith('fe8') || host.startsWith('fe9')
            || host.startsWith('fea') || host.startsWith('feb');
    }
    return false;
}

function text(body, status = 200) {
    return new Response(body, {
        status,
        headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
}

function json(value, status = 200) {
    return new Response(JSON.stringify(value), {
        status,
        headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' },
    });
}
