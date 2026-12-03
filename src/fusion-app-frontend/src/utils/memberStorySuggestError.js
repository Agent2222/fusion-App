/**
 * Human-readable failure text for the Story & World "✦ AI version" column.
 *
 * The IC agent wraps a canister trap in a long rejection error — `Call failed:` plus
 * `Request ID` / `Reject code` / `Reject text` / `Error code` lines, often well over
 * 200 characters. Mapping only short messages meant every real canister refusal
 * ("Active membership required…", expired delegation, …) collapsed into the generic
 * "Couldn’t generate this section. Check your connection and try again."
 *
 * So: extract the buried reason first, map the reasons we know, and otherwise still
 * show the extracted line instead of throwing the detail away.
 */

/** Lines of an IC rejection that carry no information for an artist. */
const CANISTER_NOISE_LINE =
    /^(?:call failed:?|the replica returned a rejection error:?|request id:.*|reject code:.*|reject message:?|error code:.*|certified reject.*|retried \d+ times\.?)$/i;

/**
 * Patterns that expose the reason inside an IC rejection/trap message.
 * @type {RegExp[]}
 */
const CANISTER_REASON_PATTERNS = [
    /ic0\.trap`?\s*(?:with\s+)?message:?\s*([^\n]+)/i,
    /Reject text:\s*([^\n]+)/i,
    /reject message:?\s*([^\n]+)/i,
    /trapped(?:\s+with)?:?\s+([^\n]+)/i,
];

const MAX_REASON_CHARS = 220;
const MAX_DETAIL_CHARS = 300;

/**
 * Every sentence this module can render, in one place.
 *
 * The Story & World editor must never mistake this text for profile copy: it is
 * feedback about a failed request, not the artist's words and not an AI version.
 * The save/suggest paths use {@link isStorySuggestErrorCopy} to drop it.
 */
export const STORY_SUGGEST_ERROR_COPY = Object.freeze({
    membership:
        'AI suggestions need an active membership. Renew your membership, then press ✦ again.',
    noLinkedArtist:
        'This account isn’t linked to an artist profile yet, so there is nowhere to save the AI version. Contact Fusion if this keeps happening.',
    noAccount:
        'This Internet Identity isn’t linked to a Fusion member account. Sign in with the identity you joined with.',
    sessionExpired: 'Your session expired. Sign in again, then retry the AI suggestion.',
    sourceTooLong:
        'Your source text is too long for the AI. Shorten your bio or that section, then try again.',
    needsLiveData: 'AI suggestions need Live data. Connect the live backend to generate copy.',
    slow: 'The AI is taking longer than usual. Try that section again in a moment.',
    unreachable: 'Couldn’t reach the AI service. Check your connection and try again.',
    thinSource: 'Couldn’t write that section yet. Add a little more detail to your bio, then try again.',
    generic: 'Couldn’t generate this section. Check your connection and try again.',
});

/**
 * Prefixes we have rendered in the past (or that an IC trap carries) and that an
 * artist would never have written themselves. Prefix-anchored so real copy that
 * merely mentions "membership" is left alone.
 * @type {RegExp[]}
 */
const ERROR_COPY_PATTERNS = [
    /^ai suggestions need an active membership\b/i,
    /^renew your membership\b/i,
    /^ai suggestion failed\b/i,
    /^couldn[’']t (?:generate this section|reach the ai service|write that section yet)\b/i,
    /^this internet identity isn[’']t linked\b/i,
    /^this account isn[’']t linked to an artist profile\b/i,
    /^your session expired\b/i,
    /^your source text is too long\b/i,
    /^ai suggestions need live data\b/i,
    /^the ai is taking longer than usual\b/i,
    /^active membership required\b/i,
    /* `ic0.trap` only ever appears in a replica rejection, never in artist copy. */
    /ic0\.trap/i,
];

/**
 * Longer than any sentence we render, so real profile copy is never touched.
 */
const MAX_STORED_ERROR_COPY_CHARS = 400;

/**
 * @param {unknown} value
 * @returns {string}
 */
function normalizedCopy(value) {
    return String(value ?? '')
        .replace(/\s+/g, ' ')
        .replace(/[\s.!?。！？]+$/u, '')
        .trim()
        .toLowerCase();
}

/**
 * True when `value` is one of this module's own error sentences (or a raw canister
 * refusal) rather than profile copy the artist wrote.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isStorySuggestErrorCopy(value) {
    if (typeof value !== 'string') return false;
    const text = value.replace(/\s+/g, ' ').trim();
    if (!text) return false;
    if (text.length > MAX_STORED_ERROR_COPY_CHARS) return false;
    const normalized = normalizedCopy(text);
    for (const copy of Object.values(STORY_SUGGEST_ERROR_COPY)) {
        if (normalizedCopy(copy) === normalized) return true;
    }
    return ERROR_COPY_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
function trimTo(text, max) {
    const value = String(text ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    if (value.length <= max) return value;
    return `${value.slice(0, max - 1).trimEnd()}…`;
}

/**
 * The raw error message, kept for tooltips/logs so a support request can include it.
 * @param {unknown} err
 * @returns {string}
 */
export function storySuggestErrorDetail(err) {
    const raw = err instanceof Error ? err.message : String(err ?? '');
    return String(raw ?? '').trim();
}

/**
 * Pull the meaningful reason out of an IC trap / rejection error.
 * @param {unknown} raw
 * @returns {string} reason text, or an empty string when nothing could be extracted
 */
export function extractCanisterReason(raw) {
    const text = String(raw ?? '');
    if (!text.trim()) return '';
    for (const pattern of CANISTER_REASON_PATTERNS) {
        const match = text.match(pattern);
        const captured = match && match[1] ? match[1] : '';
        /* A trap message can carry the reason on the following line. */
        const firstLine = captured
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)[0];
        if (!firstLine) continue;
        const cleaned = firstLine
            .replace(/^["'“]|["'”]$/g, '')
            .replace(/\s+/g, ' ')
            .replace(/[.;]$/, '')
            .trim();
        if (!cleaned || CANISTER_NOISE_LINE.test(cleaned)) continue;
        return cleaned;
    }
    return '';
}

/**
 * First line of an error that actually says something (skips IC boilerplate).
 * @param {string} raw
 * @returns {string}
 */
function firstMeaningfulLine(raw) {
    const lines = String(raw ?? '')
        .split(/[\n\r]+/)
        .map((line) => line.trim())
        .filter(Boolean);
    for (const line of lines) {
        const stripped = line.replace(/^call failed:?\s*/i, '').trim();
        if (!stripped) continue;
        if (CANISTER_NOISE_LINE.test(stripped)) continue;
        return stripped;
    }
    return '';
}

/**
 * Turn any Story & World suggestion failure into one readable sentence.
 * Never silently drops the underlying reason: unknown errors keep the extracted line.
 * @param {unknown} err
 * @returns {string}
 */
export function formatStorySuggestError(err) {
    const raw = storySuggestErrorDetail(err);
    const reason = extractCanisterReason(raw);
    const blob = `${raw}\n${reason}`;

    if (/Active membership required|membership required|not an active member|subscription .*required/i.test(blob)) {
        return STORY_SUGGEST_ERROR_COPY.membership;
    }
    if (/No linked artist/i.test(blob)) {
        return STORY_SUGGEST_ERROR_COPY.noLinkedArtist;
    }
    if (/No account for caller/i.test(blob)) {
        return STORY_SUGGEST_ERROR_COPY.noAccount;
    }
    /* The editor asks for the artist's own words before it calls the AI; that hint is
       already final copy, so it passes straight through. */
    if (/Your words.*first|ARTIST_WORDS/i.test(blob)) {
        return firstMeaningfulLine(raw) || STORY_SUGGEST_ERROR_COPY.generic;
    }
    if (
        /delegation .*expired|expired delegation|Invalid delegation|Anonymous caller|Not authenticated|Unauthorized|session expired|Identity .*expired/i.test(
            blob,
        )
    ) {
        return STORY_SUGGEST_ERROR_COPY.sessionExpired;
    }
    if (/Text too long/i.test(blob)) {
        return STORY_SUGGEST_ERROR_COPY.sourceTooLong;
    }
    if (/requires Live data|Live data source/i.test(blob)) {
        return STORY_SUGGEST_ERROR_COPY.needsLiveData;
    }
    if (/taking longer than usual|timed out|timeout/i.test(blob)) {
        return STORY_SUGGEST_ERROR_COPY.slow;
    }
    if (
        /Failed to fetch|NetworkError|network request failed|fetch failed|ServiceUnavailable|ERR_NETWORK|connection/i.test(
            blob,
        )
    ) {
        return STORY_SUGGEST_ERROR_COPY.unreachable;
    }
    if (
        /empty suggestion|could not write this section|source text|not available right now|missing —|not configured/i.test(
            blob,
        )
    ) {
        return STORY_SUGGEST_ERROR_COPY.thinSource;
    }
    if (reason) {
        return `AI suggestion failed: ${trimTo(reason, MAX_DETAIL_CHARS)}`;
    }
    const line = firstMeaningfulLine(raw);
    if (!line) {
        return STORY_SUGGEST_ERROR_COPY.generic;
    }
    if (line.length <= MAX_REASON_CHARS) return line;
    return `AI suggestion failed: ${trimTo(line, MAX_DETAIL_CHARS)}`;
}
