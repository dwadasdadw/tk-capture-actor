export function parseInput(input) {
    const match = /^(?:https:\/\/(?:www\.)?tiktok\.com\/@|@?)([\w.]{1,32})\/?(?:\?[^#]*)?$/i
        .exec(String(input?.profile ?? '').trim());
    const limit = input?.limit ?? 20;
    if (!match || !/\w/.test(match[1]) || !Number.isInteger(limit) || limit < 1 || limit > 40) {
        throw new Error('Expected a TikTok handle or profile URL and integer limit 1–40.');
    }
    const handle = match[1].toLowerCase();
    return { handle, limit, url: 'https://www.tiktok.com/@' + handle };
}

const validId = value => typeof value === 'string' && /^\d{1,24}$/.test(value);
const number = value => {
    if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return null;
    return Number.isFinite(+value) && +value >= 0 ? +value : null;
};

function verifiedPost(item, user) {
    const author = item?.author;
    return validId(item?.id) && !item.privateItem && !author?.privateAccount && author?.id === user.id &&
        author.uniqueId?.toLowerCase() === user.uniqueId.toLowerCase() && !item.imagePost && item.video &&
        new Date(number(item.createTime) * 1000).getTime() > 0;
}

function datasetRow(item) {
    const handle = item.author.uniqueId.toLowerCase();
    const stats = item.statsV2 ?? item.stats ?? {};
    return {
        id: item.id, authorId: item.author.id, handle,
        url: 'https://www.tiktok.com/@' + handle + '/video/' + item.id,
        description: typeof item.desc === 'string' ? item.desc : '',
        publishedAt: new Date(item.createTime * 1000).toISOString(),
        pinned: typeof item.isPinnedItem === 'boolean' ? item.isPinnedItem : null,
        views: number(stats.playCount), likes: number(stats.diggCount),
        comments: number(stats.commentCount), shares: number(stats.shareCount),
        saves: number(stats.collectCount), durationSeconds: number(item.video.duration),
        coverUrl: typeof item.video.cover === 'string' ? item.video.cover : null,
    };
}

// Only observe the list loaded by the public profile itself. No extra API requests.
export function observePosts(page) {
    const state = { items: [], ended: false, issue: null };
    page.on('response', async response => {
        try {
            const url = new URL(response.url());
            if (url.origin !== 'https://www.tiktok.com' || url.pathname !== '/api/post/item_list/') return;
            if (!response.ok()) {
                state.issue = 'list_http_' + response.status();
                return;
            }
            let data;
            try {
                data = await response.json();
            } catch {
                state.issue = (await response.text()).trim() ? 'unreadable_list' : 'empty_list_response';
                return;
            }
            if (Number(data.statusCode ?? 0) !== 0 || !Array.isArray(data.itemList)) {
                state.issue = 'list_unavailable';
                return;
            }
            state.items.push(...data.itemList);
            if (data.hasMore === false || data.hasMore === 0) state.ended = true;
        } catch {
            state.issue = 'unreadable_list';
        }
    });
    return state;
}

async function publicData(page, key) {
    const json = await page.locator('script#__UNIVERSAL_DATA_FOR_REHYDRATION__')
        .first().textContent({ timeout: 4000 }).catch(() => null);
    try { return JSON.parse(json)?.__DEFAULT_SCOPE__?.[key]; }
    catch { return null; }
}

async function readCards(page, handle, ids) {
    const links = await page.locator('a[href*="/video/"]').evaluateAll(nodes => nodes.map(a => a.href));
    for (const href of links) {
        const match = /^https:\/\/www\.tiktok\.com\/@([\w.]+)\/video\/(\d{1,24})(?:[?#/]|$)/i.exec(href);
        if (match?.[1].toLowerCase() === handle) ids.add(match[2]);
    }
}

async function readPublicHtml(request, path, scriptId) {
    const response = await request.get('https://www.tiktok.com' + path, {
        timeout: 7500, maxRedirects: 0,
    });
    try {
        if (!response.ok()) throw new Error('page_http_' + response.status());
        const html = await response.text();
        const script = new RegExp('<script\\b[^>]*\\bid=["\\x27]' + scriptId +
            '["\\x27][^>]*>([\\s\\S]*?)<\\/script>', 'i').exec(html);
        return script ? JSON.parse(script[1]) : null;
    } finally {
        await response.dispose();
    }
}

export function embeddedIds(data, user) {
    if (!validId(user?.id) || data?.userInfo?.id !== user.id || data.userInfo.privateAccount ||
        data.userInfo.uniqueId?.toLowerCase() !== user.uniqueId.toLowerCase() ||
        !Array.isArray(data.videoList)) return [];
    return data.videoList.filter(v => validId(v?.id) && !v.privateItem &&
        v.authorUniqueId?.toLowerCase() === user.uniqueId.toLowerCase()).map(v => v.id);
}

async function readEmbed(request, handle) {
    const path = '/embed/@' + handle;
    const payload = await readPublicHtml(request, path, '__FRONTITY_CONNECT_STATE__');
    return payload?.source?.data?.[path];
}

async function readVideo(request, handle, id) {
    const payload = await readPublicHtml(request, '/@' + handle + '/video/' + id,
        '__UNIVERSAL_DATA_FOR_REHYDRATION__');
    const data = payload?.__DEFAULT_SCOPE__?.['webapp.video-detail'];
    const item = data?.itemInfo?.itemStruct;
    if (Number(data?.statusCode ?? 0) !== 0 || item?.id !== id) return null;
    return item;
}

async function fillDetails(request, input, user, cards, rows, deadline) {
    for (const id of cards) {
        if (rows.size >= input.limit) break;
        if (rows.has(id)) continue;
        if (Date.now() >= deadline) return 'detail_time_limit';
        const item = await readVideo(request, input.handle, id).catch(() => null);
        if (!item) return 'detail_unavailable';
        if (verifiedPost(item, user)) rows.set(id, item);
    }
}

function newest(rows, limit) {
    return [...rows.values()].sort((a, b) => b.createTime - a.createTime).slice(0, limit);
}

// These two Actor modes only need public HTML, without a running browser.
export async function collectVideo(request, input) {
    const item = await readVideo(request, input.handle, input.videoId);
    const user = item?.author;
    if (!validId(user?.id) || user.uniqueId?.toLowerCase() !== input.handle || !verifiedPost(item, user)) {
        return { rows: [], reason: 'unverified_video' };
    }
    return { rows: [datasetRow(item)], authorId: user.id, reason: 'verified_video' };
}

export async function collectSample(request, input) {
    const data = await readEmbed(request, input.handle);
    const user = data?.userInfo;
    if (!validId(user?.id) || user.uniqueId?.toLowerCase() !== input.handle || user.privateAccount) {
        return { rows: [], reason: 'unavailable_embed', usedEmbed: true };
    }
    const cards = new Set(embeddedIds(data, user).slice(0, 10));
    const rows = new Map();
    const issue = await fillDetails(request, input, user, cards, rows, Date.now() + 35000);
    return { rows: newest(rows, input.limit).map(datasetRow), authorId: user.id,
        usedEmbed: true, reason: issue ?? 'embed_sample' };
}

// Only the standalone Actor needs dataset rows. Never export raw playback URLs.
export async function collectPosts(page, input, state) {
    const { items = [], ...summary } = await collectItems(page, input, state);
    return { ...summary, rows: items.map(datasetRow) };
}

export async function collectItems(page, input, state, { expectedAuthorId, minRows = 1 } = {}) {
    const profile = await publicData(page, 'webapp.user-detail');
    const user = profile?.userInfo?.user;
    if (profile?.statusCode !== 0 || !validId(user?.id) ||
        (expectedAuthorId !== undefined && user.id !== expectedAuthorId) ||
        user.uniqueId?.toLowerCase() !== input.handle) return { reason: 'unverified_profile' };
    if (user.privateAccount) return { reason: 'private_profile', authorId: user.id };

    const rows = new Map();
    const cards = new Set();
    const remember = item => {
        if (verifiedPost(item, user)) rows.set(item.id, item);
    };
    for (const item of profile.itemList ?? []) remember(item);
    let idle = 0;
    for (let round = 0; round < 10; round++) {
        const previous = rows.size + cards.size;
        await page.waitForTimeout(round ? 1250 : 2000);
        for (const item of state.items.splice(0)) remember(item);
        await readCards(page, input.handle, cards);
        // Extra candidates allow older pinned videos to move out of the requested window.
        if (rows.size >= input.limit + 3 || state.ended || state.issue ||
            (minRows > 1 && rows.size >= input.limit)) break;
        idle = previous === rows.size + cards.size ? idle + 1 : 0;
        if (idle >= 4) break;
        await page.mouse.wheel(0, 2100);
    }
    // If the grid exposes only links, verify each public video against the profile.
    // Stop on an access error, and keep the whole fallback bounded.
    let reason = state.issue ?? (state.ended ? 'end_of_list' : 'no_more_verified_items');
    let usedEmbed = false;
    // The dashboard falls back to TikHub below one page. Avoid downloading
    // individual videos when even the embed's ten links cannot fill that page.
    const knownCount = new Set([...rows.keys(), ...cards]).size;
    if (!state.issue?.startsWith('list_http_') && rows.size < input.limit && knownCount + 10 >= minRows) {
        const deadline = Date.now() + 35000;
        // The public creator embed exposes a small sample, never assume it is the entire feed.
        if (knownCount < minRows || (minRows === 1 && cards.size < input.limit)) {
            const data = await readEmbed(page.request, input.handle).catch(() => null);
            for (const id of embeddedIds(data, user)) {
                if (!cards.has(id) && !rows.has(id)) usedEmbed = true;
                cards.add(id);
            }
        }
        if (new Set([...rows.keys(), ...cards]).size >= minRows) {
            reason = await fillDetails(page.request, input, user, cards, rows, deadline) ?? reason;
        }
    }
    const selected = newest(rows, input.limit);
    return { items: selected, authorId: user.id, usedEmbed, listIssue: state.issue,
        reason: selected.length === input.limit ? 'limit_reached' : reason };
}
