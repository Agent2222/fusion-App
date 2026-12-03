/**
 * Where analytics/pixels are allowed to fire.
 *
 * Local development intentionally runs against **live mainnet canister data**
 * (see `docs/LOCAL_DEV_LIVE_DATA.md`), so a dev session is indistinguishable from a real
 * visitor as far as PostHog / Meta Pixel are concerned. Without this guard, every reload
 * while rebranding pollutes production analytics and ad audiences.
 *
 * Opt back in with `VITE_PUBLIC_TRACKING_ALLOW_LOCAL=true` (e.g. when debugging a pixel event).
 */

/**
 * Hosts that only ever exist on a developer machine.
 * @param {string} [hostname]
 * @returns {boolean}
 */
export function isLocalDevHostname(hostname = '') {
    const h = String(hostname || '').trim().toLowerCase();
    if (!h) return false;
    if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '[::1]' || h === '::1') {
        return true;
    }
    // dfx serves canisters as `<canister-id>.localhost:4943`.
    return h.endsWith('.localhost');
}

/**
 * @param {{ hostname?: string | null, allowLocal?: boolean }} [opts]
 * @returns {boolean}
 */
export function shouldEnableWebTracking(opts = {}) {
    let hostname = opts.hostname;
    if (hostname === undefined) {
        hostname =
            typeof window !== 'undefined' && window.location ? window.location.hostname : '';
    }
    let allowLocal = opts.allowLocal;
    if (allowLocal === undefined) {
        try {
            allowLocal =
                typeof import.meta !== 'undefined' &&
                import.meta.env?.VITE_PUBLIC_TRACKING_ALLOW_LOCAL === 'true';
        } catch {
            allowLocal = false;
        }
    }
    if (allowLocal === true) return true;
    return !isLocalDevHostname(/** @type {string} */ (hostname));
}
