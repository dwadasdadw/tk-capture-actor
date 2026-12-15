import { parseInput } from './routes.js';

export function actorInput(raw) {
    for (const key of ['sampleOnly', 'useApifyProxy']) {
        if (raw?.[key] !== undefined && typeof raw[key] !== 'boolean') throw Error('Invalid ' + key);
    }
    const video = /^https:\/\/(?:www\.)?tiktok\.com\/@([\w.]{1,32})\/video\/(\d{1,24})\/?(?:[?#].*)?$/i
        .exec(String(raw?.profile ?? '').trim());
    const input = parseInput(video ? { profile: video[1], limit: 1 } : raw);
    return { ...input, videoId: video?.[2], mode: video ? 'video' : raw.sampleOnly ? 'sample' : 'profile',
        useApifyProxy: raw.useApifyProxy ?? false };
}

export function summarize(input, result) {
    const returned = result.rows.length;
    const status = !returned ? 'unavailable'
        : result.usedEmbed || result.listIssue || returned < input.limit ? 'partial' : 'limit_reached';
    return {
        mode: input.mode, handle: input.handle, authorId: result.authorId ?? null,
        requested: input.limit, returned, status, reason: result.reason,
        usedEmbed: result.usedEmbed ?? false, listIssue: result.listIssue ?? null,
    };
}
