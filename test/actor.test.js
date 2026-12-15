import test from 'node:test';
import assert from 'node:assert/strict';
import { actorInput, summarize } from '../src/actor.js';
import { collectSample, collectVideo, observePosts } from '../src/routes.js';

const author = { id: '9999999999999999999', uniqueId: 'Driver' };
const videoId = '7733333333333333333';
const video = { author, id: videoId, createTime: 1746000000, video: { duration: 32, playAddr: 'omit-me' },
    statsV2: { playCount: '1440', shareCount: 0 } };
const single = actorInput({ profile: 'https://www.tiktok.com/@Driver/video/' + videoId + '?lang=en' });

function mockClient(item, user = author) {
    return { get: async (url, options) => {
        assert.equal(options.maxRedirects, 0);
        const embed = url === 'https://www.tiktok.com/embed/@driver';
        if (!embed) assert.equal(url, 'https://www.tiktok.com/@driver/video/' + videoId);
        const data = embed ? { source: { data: { '/embed/@driver': {
            userInfo: user, videoList: [{ id: videoId, authorUniqueId: 'driver' }],
        } } } } : { __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: item } } } };
        const key = embed ? '__FRONTITY_CONNECT_STATE__' : '__UNIVERSAL_DATA_FOR_REHYDRATION__';
        return { ok: () => true, text: async () => '<script id="' + key + '">' + JSON.stringify(data) + '</script>',
            dispose: async () => {} };
    } };
}

test('Only allow TikTok inputs and explicit proxy opt-in', () => {
    assert.equal(single.mode, 'video');
    assert.equal(single.videoId, videoId);
    assert.equal(single.limit, 1);
    assert.equal(single.useApifyProxy, false);
    assert.equal(actorInput({ profile: '@Driver' }).mode, 'profile');
    assert.throws(() => actorInput({ profile: '@Driver', useApifyProxy: 'false' }));
    for (const profile of ['https://tiktok.com.evil/@driver/video/123', 'https://www.tiktok.com/@driver/video/xyz']) {
        assert.throws(() => actorInput({ profile }));
    }
});

test('Single video requires matching id, author, public visibility and a video', async () => {
    const result = await collectVideo(mockClient(video), single);
    assert.equal(result.rows[0].id, videoId);
    assert.equal(result.rows[0].views, 1440);
    assert.equal(result.rows[0].shares, 0);
    assert.doesNotMatch(JSON.stringify(result), /omit-me/);
    for (const change of [{ id: '1' }, { author: { ...author, uniqueId: 'other' } },
        { privateItem: true }, { author: { ...author, privateAccount: true } }, { imagePost: {} }]) {
        const other = await collectVideo(mockClient({ ...video, ...change }), single);
        assert.equal(summarize(single, other).status, 'unavailable');
    }
});

test('Embed samples are partial even when the limit is met, verify author id across pages', async () => {
    const input = actorInput({ profile: 'driver', sampleOnly: true, limit: 1 });
    const result = await collectSample(mockClient(video), input);
    assert.equal(result.rows.length, 1);
    assert.equal(summarize(input, result).status, 'partial');
    const mismatch = await collectSample(mockClient(video, { ...author, id: '333' }), input);
    assert.equal(mismatch.rows.length, 0);
});

test('Distinguish blocked and empty responses from a verified list, including zero posts', async () => {
    let onResponse;
    const page = { on: (_, cb) => { onResponse = cb; } };
    for (const [code, body, issue] of [[403, '', 'list_http_403'], [200, '', 'empty_list_response'],
        [200, '<html>', 'unreadable_list'], [200, '{"itemList":[],"hasMore":false}', null]]) {
        const state = observePosts(page);
        await onResponse({ url: () => 'https://www.tiktok.com/api/post/item_list/?count=10',
            status: () => code, ok: () => code === 200, json: async () => JSON.parse(body), text: async () => body });
        assert.equal(state.issue, issue);
        assert.equal(state.ended, !issue);
    }
});
