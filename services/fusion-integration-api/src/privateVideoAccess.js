/**
 * Private-video playback policy helpers.
 *
 * A video lives in the private bucket, so playback always needs a signed URL. Signing is allowed
 * when **either** the caller has an active membership **or** the video is not flagged
 * "Members only" in Studio. The second rule is answered by the backend
 * (`integrationIsPrivateVideoPublic`), cached briefly because it is on the playback hot path.
 *
 * Failure is always **deny**: if the canister call fails (network, or a stale canister that does
 * not implement the method yet) the key is treated as locked.
 */

export const PRIVATE_VIDEO_PUBLIC_CACHE_TTL_MS = 30_000;
export const PRIVATE_VIDEO_PUBLIC_WARN_INTERVAL_MS = 60_000;

/**
 * @typedef {object} PrivateVideoPublicResolverOptions
 * @property {() => Promise<{ integrationIsPrivateVideoPublic: (key: string) => Promise<unknown> } | null>} getActor
 * @property {number} [ttlMs]
 * @property {() => number} [now]
 * @property {(message: string, detail: string) => void} [warn]
 */

/**
 * @param {PrivateVideoPublicResolverOptions} opts
 */
export function createPrivateVideoPublicResolver(opts) {
    const {
        getActor,
        ttlMs = PRIVATE_VIDEO_PUBLIC_CACHE_TTL_MS,
        now = () => Date.now(),
        warn = (message, detail) => console.warn(message, detail),
    } = opts;

    /** @type {Map<string, { value: boolean, expiresAt: number }>} */
    const cache = new Map();
    /** @type {'unknown' | 'available' | 'unavailable'} */
    let state = 'unknown';
    let warnedAt = Number.NEGATIVE_INFINITY;

    /**
     * @param {string} key
     * @returns {Promise<boolean>}
     */
    async function resolve(key) {
        const normalized = String(key ?? '').trim();
        if (!normalized) return false;
        const cached = cache.get(normalized);
        if (cached && cached.expiresAt > now()) return cached.value;

        let value = false;
        try {
            const actor = await getActor();
            if (!actor) {
                state = 'unavailable';
            } else {
                value = Boolean(await actor.integrationIsPrivateVideoPublic(normalized));
                state = 'available';
            }
        } catch (e) {
            value = false;
            state = 'unavailable';
            if (now() - warnedAt > PRIVATE_VIDEO_PUBLIC_WARN_INTERVAL_MS) {
                warnedAt = now();
                warn(
                    '[private-video] integrationIsPrivateVideoPublic failed — public videos will be refused until the backend canister runs the current code:',
                    e instanceof Error ? e.message : String(e),
                );
            }
        }

        cache.set(normalized, { value, expiresAt: now() + ttlMs });
        return value;
    }

    return {
        resolve,
        /** @returns {'unknown' | 'available' | 'unavailable'} */
        getState: () => state,
        clear: () => cache.clear(),
    };
}
