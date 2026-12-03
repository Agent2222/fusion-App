import { describe, it, expect } from 'vitest';
import { isLocalDevHostname, shouldEnableWebTracking } from './trackingEnvironment.js';

describe('isLocalDevHostname', () => {
    it('detects the hosts Vite and dfx serve on', () => {
        expect(isLocalDevHostname('localhost')).toBe(true);
        expect(isLocalDevHostname('LOCALHOST')).toBe(true);
        expect(isLocalDevHostname('127.0.0.1')).toBe(true);
        expect(isLocalDevHostname('0.0.0.0')).toBe(true);
        expect(isLocalDevHostname('[::1]')).toBe(true);
        expect(isLocalDevHostname('ekqmo-uiaaa-aaaab-af7ca-cai.localhost')).toBe(true);
    });

    it('leaves real hosts alone', () => {
        expect(isLocalDevHostname('fusionart.world')).toBe(false);
        expect(isLocalDevHostname('www.fusionart.world')).toBe(false);
        expect(isLocalDevHostname('ekqmo-uiaaa-aaaab-af7ca-cai.icp0.io')).toBe(false);
        expect(isLocalDevHostname('localhost.fusionart.world')).toBe(false);
    });

    it('treats empty/missing hostnames as not-local', () => {
        expect(isLocalDevHostname('')).toBe(false);
        expect(isLocalDevHostname()).toBe(false);
        expect(isLocalDevHostname(/** @type {any} */ (null))).toBe(false);
    });
});

describe('shouldEnableWebTracking', () => {
    it('disables tracking on local dev hosts by default', () => {
        expect(shouldEnableWebTracking({ hostname: 'localhost', allowLocal: false })).toBe(false);
        expect(shouldEnableWebTracking({ hostname: '127.0.0.1', allowLocal: false })).toBe(false);
    });

    it('enables tracking on production hosts', () => {
        expect(shouldEnableWebTracking({ hostname: 'fusionart.world', allowLocal: false })).toBe(
            true,
        );
        expect(
            shouldEnableWebTracking({ hostname: 'ekqmo-uiaaa-aaaab-af7ca-cai.icp0.io', allowLocal: false }),
        ).toBe(true);
    });

    it('honours the explicit allow-local escape hatch', () => {
        expect(shouldEnableWebTracking({ hostname: 'localhost', allowLocal: true })).toBe(true);
    });
});
