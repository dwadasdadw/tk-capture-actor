import { Actor } from 'apify';
import { chromium, request } from 'playwright';
import { actorInput, summarize } from './actor.js';
import { observePosts, collectPosts, collectSample, collectVideo } from './routes.js';

async function getProxy(input) {
    if (!Actor.isAtHome() && process.env.LOCAL_PROXY_URL) return { server: process.env.LOCAL_PROXY_URL };
    if (!input.useApifyProxy) return undefined;
    if (!Actor.isAtHome()) throw Error('proxy_requires_apify');
    const config = await Actor.createProxyConfiguration();
    const info = await config?.newProxyInfo(Actor.getEnv().actorRunId);
    if (!info) throw Error('proxy_unavailable');
    return { server: new URL(info.url).origin, username: info.username, password: info.password };
}

async function collect(input, proxy) {
    if (input.mode !== 'profile') {
        const client = await request.newContext({ proxy });
        try {
            return await (input.mode === 'video' ? collectVideo : collectSample)(client, input);
        } finally {
            await client.dispose();
        }
    }
    const browser = await chromium.launch({
        headless: true, proxy, timeout: 20000,
        executablePath: Actor.isAtHome() ? undefined : process.env.LOCAL_BROWSER_PATH,
    });
    try {
        const page = await browser.newPage();
        const state = observePosts(page);
        const response = await page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        if (!response?.ok()) return { rows: [], reason: 'page_http_' + (response?.status() ?? 'unknown') };
        return await collectPosts(page, input, state);
    } finally {
        await browser.close();
    }
}

await Actor.main(async () => {
    const input = actorInput(await Actor.getInput());
    let result;
    try {
        const proxy = await getProxy(input);
        result = await collect(input, proxy);
    } catch (error) {
        // Avoid logging request URLs, headers or proxy credentials.
        const reason = /^(page_http_\d+|proxy_requires_apify|proxy_unavailable)$/.test(error.message)
            ? error.message : error.name === 'TimeoutError' ? 'timeout' : 'request_failed';
        result = { rows: [], reason };
    }
    const summary = summarize(input, result);
    if (result.rows.length) await Actor.pushData(result.rows);
    await Actor.setValue('SUMMARY', summary);
    console.log(JSON.stringify(summary));
    if (!result.rows.length) throw Error('No verified public videos: ' + summary.reason);
});
