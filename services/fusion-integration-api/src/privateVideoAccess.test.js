import assert from 'node:assert/strict';
import test from 'node:test';

import { createPrivateVideoPublicResolver } from './privateVideoAccess.js';

/**
 * @param {object} opts
 * @param {boolean | Error} opts.answer
 * @param {() => number} [opts.now]
 */
function makeResolver({ answer, now = () => 1_000 }) {
    const calls = [];
    const warnings = [];
    const resolver = createPrivateVideoPublicResolver({
        getActor: async () => ({
            integrationIsPrivateVideoPublic: async (key) => {
                calls.push(key);
                if (answer instanceof Error) throw answer;
                return answer;
            },
        }),
        now,
        warn: (message, detail) => warnings.push({ message, detail }),
    });
    return { resolver, calls, warnings };
}

const KEY = 'fusionMedia/private-video/vid_1/Clip-Full.mp4';

test('unlocked video is public for an anonymous viewer', async () => {
    const { resolver, calls } = makeResolver({ answer: true });
    assert.equal(await resolver.resolve(KEY), true);
    assert.deepEqual(calls, [KEY]);
    assert.equal(resolver.getState(), 'available');
});

test('locked video stays private', async () => {
    const { resolver } = makeResolver({ answer: false });
    assert.equal(await resolver.resolve(KEY), false);
    assert.equal(resolver.getState(), 'available');
});

test('blank key is refused without touching the canister', async () => {
    const { resolver, calls } = makeResolver({ answer: true });
    assert.equal(await resolver.resolve('   '), false);
    assert.deepEqual(calls, []);
    assert.equal(resolver.getState(), 'unknown');
});

test('canister failure denies and reports unavailable', async () => {
    const { resolver, warnings } = makeResolver({ answer: new Error('method not found') });
    assert.equal(await resolver.resolve(KEY), false);
    assert.equal(resolver.getState(), 'unavailable');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].message, /integrationIsPrivateVideoPublic/);
    assert.match(warnings[0].detail, /method not found/);
});

test('missing integration actor denies and reports unavailable', async () => {
    const resolver = createPrivateVideoPublicResolver({
        getActor: async () => null,
        warn: () => {},
    });
    assert.equal(await resolver.resolve(KEY), false);
    assert.equal(resolver.getState(), 'unavailable');
});

test('result is cached for the TTL window only', async () => {
    let clock = 5_000;
    const { resolver, calls } = makeResolver({ answer: true, now: () => clock });
    assert.equal(await resolver.resolve(KEY), true);
    assert.equal(await resolver.resolve(KEY), true);
    assert.equal(calls.length, 1);
    clock += 30_001;
    assert.equal(await resolver.resolve(KEY), true);
    assert.equal(calls.length, 2);
});

test('warnings are throttled per interval', async () => {
    let clock = 0;
    const { resolver, warnings } = makeResolver({
        answer: new Error('boom'),
        now: () => clock,
    });
    await resolver.resolve(KEY);
    clock += 1_000;
    await resolver.resolve(`${KEY}-b`);
    assert.equal(warnings.length, 1);
    clock += 61_000;
    await resolver.resolve(`${KEY}-c`);
    assert.equal(warnings.length, 2);
});
