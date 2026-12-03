/**
 * "Members only" content gate — shared by `/videos` cards, the video hero and journal entry pages.
 *
 * The lock lives on the backend (`Types.MemberOnlyContentIndex`): an id in the set requires an
 * active membership, an absent id stays public. Default for every existing item is **public**.
 *
 * @typedef {{ videoIds: string[], journalIds: string[] }} MemberOnlyIndex
 * @typedef {'video' | 'journal'} MemberOnlyKind
 * @typedef {'noAccount' | 'exempt' | 'ok' | 'needsSubscription' | ''} MembershipAccess
 */

/** @type {Record<string, Record<string, string>>} */
export const MEMBERS_ONLY_LABELS = {
    badge: { en: 'Members only', ja: 'メンバー限定' },
    journalLockedTitle: { en: 'Members only entry', ja: 'メンバー限定の記事' },
    journalLockedBody: {
        en: 'This journal entry is for Fusion members. Join to read the full entry.',
        ja: 'この記事は Fusion メンバー限定です。ご参加いただくと全文をお読みいただけます。',
    },
    videoLockedBody: {
        en: 'This video is for Fusion members. Join to watch the full video.',
        ja: 'この動画は Fusion メンバー限定です。ご参加いただくと全編をご覧いただけます。',
    },
    joinCta: { en: 'JOIN THE COMMUNITY', ja: 'コミュニティに参加' },
};

/**
 * Localized copy for a members-only string key (`badge`, `journalLockedTitle`, …).
 *
 * @param {string} key
 * @param {'en' | 'ja' | string} [locale]
 * @returns {string}
 */
export function membersOnlyText(key, locale = 'en') {
    const entry = MEMBERS_ONLY_LABELS[String(key ?? '')];
    if (!entry) return '';
    return locale === 'ja' ? entry.ja : entry.en;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeIdList(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of value) {
        const id = String(raw ?? '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}

/**
 * Normalize a canister / localStorage payload into a stable index.
 *
 * @param {unknown} raw
 * @returns {MemberOnlyIndex}
 */
export function normalizeMemberOnlyIndex(raw) {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? /** @type {Record<string, unknown>} */ (raw)
        : {};
    return {
        videoIds: normalizeIdList(o.videoIds ?? o.video_ids),
        journalIds: normalizeIdList(o.journalIds ?? o.journal_ids),
    };
}

/**
 * @param {MemberOnlyIndex} index
 * @param {MemberOnlyKind} kind
 * @returns {string[]}
 */
export function memberOnlyIdsForKind(index, kind) {
    const safe = normalizeMemberOnlyIndex(index);
    return kind === 'journal' ? safe.journalIds : safe.videoIds;
}

/**
 * Is this specific video / journal entry locked to members?
 *
 * @param {unknown} index
 * @param {MemberOnlyKind} kind
 * @param {unknown} id
 * @returns {boolean}
 */
export function isMemberOnlyContent(index, kind, id) {
    const wanted = String(id ?? '').trim();
    if (!wanted) return false;
    return memberOnlyIdsForKind(/** @type {MemberOnlyIndex} */ (index), kind).includes(wanted);
}

/**
 * `getMembershipAccessForCaller()` mirror — only `ok` (subscribed) and `exempt` (staff /
 * lifetime) may open members-only content.
 *
 * @param {MembershipAccess | string | null | undefined} access
 * @returns {boolean}
 */
export function canViewMembersOnly(access) {
    const key = String(access ?? '').trim();
    return key === 'ok' || key === 'exempt';
}

/**
 * Resolve what to show for one item.
 *
 * @param {{ memberOnly?: boolean, access?: string | null }} [opts]
 * @returns {{ requiresMembership: boolean, canView: boolean, locked: boolean, showBadge: boolean }}
 */
export function resolveContentGate(opts = {}) {
    const requiresMembership = Boolean(opts.memberOnly);
    const canView = !requiresMembership || canViewMembersOnly(opts.access);
    return {
        requiresMembership,
        canView,
        locked: requiresMembership && !canView,
        showBadge: requiresMembership,
    };
}

/**
 * Gate a canister video record / feature item: locked items keep their poster + copy but lose
 * full playback until membership is confirmed.
 *
 * @param {Record<string, unknown> | null | undefined} item
 * @param {{ canViewMembersOnly?: boolean } | boolean} [access]
 * @returns {{ memberOnly: boolean, locked: boolean }}
 */
export function videoFeatureGate(item, access = false) {
    const allowed = typeof access === 'boolean'
        ? access
        : Boolean(access && access.canViewMembersOnly);
    const memberOnly = Boolean(item && typeof item === 'object' && (item.memberOnly ?? item.member_only));
    const gate = resolveContentGate({ memberOnly, access: allowed ? 'ok' : 'needsSubscription' });
    return { memberOnly, locked: gate.locked };
}
