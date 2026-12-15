import test from 'node:test';
import assert from 'node:assert/strict';
import { collectItems, collectPosts, embeddedIds, parseInput } from '../src/routes.js';

const user = { id: '7461111111111111111', uniqueId: 'Example' };
const item = (id, time) => ({ id, author: user, createTime: time, video: { duration: 7 },
    stats: { playCount: 0, diggCount: '9' } });
const input = parseInput({ profile: '@Example', limit: 2 });
function fakePage(owner = user) {
    const detail = { statusCode: 0, userInfo: { user: owner } };
    const textContent = () => Promise.resolve(JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.user-detail': detail } }));
    return {
        locator: () => ({ first: () => ({ textContent }), evaluateAll: async () => [] }),
        waitForTimeout: async () => {}, mouse: { wheel: async () => {} },
    };
}

test('Accept only profile inputs and bounded integer limits', () => {
    assert.deepEqual(parseInput({ profile: 'https://www.tiktok.com/@Example/?lang=en', limit: 2 }), input);
    assert.equal(parseInput({ profile: 'Example' }).limit, 20);
    for (const profile of ['https://tiktok.com.evil.net/@name', 'https://www.tiktok.com/@x/video/1', '@', '..']) {
        assert.throws(() => parseInput({ profile }));
    }
    for (const limit of [0, -1, 41, 1.5]) assert.throws(() => parseInput({ profile: '@x', limit }));
});

test('Keep verified media locally and omit playback URLs from the Actor dataset', async () => {
    const post = item('7717801318034787615', '2000');
    post.video.playAddr = 'temporary-media';
    const state = () => ({ ended: true, items: [
        post, item('1', null), { ...item('2', 3000), author: { ...user, id: '99' } },
    ] });
    const local = await collectItems(fakePage(), input, state(), { expectedAuthorId: user.id, minRows: 20 });
    assert.deepEqual(local.items, [post]);
    const result = await collectPosts(fakePage(), input, state());
    assert.doesNotMatch(JSON.stringify(result), /temporary-media/);
    assert.equal(result.rows.length, 1);
    const [row] = result.rows;
    assert.equal(row.id, '7717801318034787615');
    assert.equal(row.views, 0);
    assert.equal(row.likes, 9);
    assert.equal(row.shares, null);
    assert.equal(row.publishedAt, new Date(2000000).toISOString());
});

test('Sort by time after removing duplicate and pinned overlap', async () => {
    const state = { ended: true, items: [{ ...item('1', 1), isPinnedItem: true },
        item('3', 3), item('2', 2), item('3', 3)] };
    const result = await collectPosts(fakePage(), input, state);
    assert.deepEqual(result.rows.map(r => r.id), ['3', '2']);
});

test('Do not substitute another profile or a private profile', async () => {
    const state = { items: [item('1', 1)] };
    const other = await collectPosts(fakePage({ ...user, uniqueId: 'other' }), input, state);
    assert.equal(other.reason, 'unverified_profile');
    const hidden = await collectPosts(fakePage({ ...user, privateAccount: true }), input, state);
    assert.equal(hidden.reason, 'private_profile');
});

test('Verify embed identity and the authors of individual videos, retain partial results', async () => {
    const data = { userInfo: user, videoList: ['1','2'].map(id => ({ id, authorUniqueId: 'example' })) };
    assert.deepEqual(embeddedIds(data, { ...user, id: '2' }), []);
    const page = fakePage();
    page.request = { get: async url => {
        const embed = url.includes('/embed/');
        const id = url.slice(-1);
        const video = { ...item(id, 5), author: id === '1' ? user : { ...user, id: '99' } };
        const payload = embed ? { source: { data: { '/embed/@example': data } } }
            : { __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: video } } } };
        const key = embed ? '__FRONTITY_CONNECT_STATE__' : '__UNIVERSAL_DATA_FOR_REHYDRATION__';
        return { ok: () => true, dispose: async () => {},
            text: async () => '<script id="' + key + '">' + JSON.stringify(payload) + '</script>' };
    } };
    const result = await collectPosts(page, input, { items: [], issue: 'unreadable_list' });
    assert.equal(result.usedEmbed, true);
    assert.deepEqual(result.rows.map(r => r.id), ['1']);
    assert.notEqual(result.reason, 'limit_reached');
});

test('Stop at explicit HTTP restrictions', async () => {
    const result = await collectPosts(fakePage(), input, { items: [], issue: 'list_http_403' });
    assert.deepEqual(result.rows, []);
    assert.equal(result.reason, 'list_http_403');
});
