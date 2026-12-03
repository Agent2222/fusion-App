/**
 * Studio → Programs → **Repeat Program** helpers.
 *
 * A repeat creates a *new* `ProgramRecord` (new id + route + year) that reuses the source
 * program's editorial copy, timeline blocks, application copy and finance partner defaults,
 * with every run date set to `TBA`, an empty artist cohort and a fresh Program Draw.
 *
 * Everything else in the canister is keyed by program id — applicants
 * (`artistId|programId`), payments/ledger/plans, team members, comms, travel prep,
 * schedule events, draw entries — so a new id automatically means a clean roster and
 * finance card while the source program stays untouched.
 *
 * This module is pure (no canister / storage IO). Persistence lives in
 * `database.js#repeatProgramStudio`.
 */

export const PROGRAM_REPEAT_TBA = 'TBA';

/** Season tokens offered in the repeat dialog (id/route naming only — `year` stays numeric). */
export const PROGRAM_REPEAT_SEASONS = /** @type {const} */ (['Fall', 'Spring', 'None']);

export const PROGRAM_REPEAT_DEFAULT_DRAW_SLOTS = 100;

const ROUTE_PREFIX = '/program/';
const YEAR_RE = /^(19|20)\d{2}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

/**
 * Card keys that must never be year-rewritten (identifiers, routes, media URLs, galleries).
 * Compared lowercase.
 */
const YEAR_COPY_SKIP_KEYS = new Set([
    'id',
    'routelink',
    'imagesrc',
    'imagekey',
    'heromediasrc',
    'lightboxherosrc',
    'href',
    'url',
    'src',
    'link',
    'gallery',
    'fadegalleryimages',
    'stripgalleryimages',
    'applicationdeadlineiso',
]);

/**
 * @param {unknown} v
 * @returns {string}
 */
function str(v) {
    return v == null ? '' : String(v).trim();
}

/**
 * Split an id/slug into capitalized words (`fusionKaga-2026` → `['Fusion','Kaga','2026']`).
 * @param {string} raw
 * @returns {string[]}
 */
function wordsOf(raw) {
    return String(raw || '')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/([A-Za-z])(\d)/g, '$1 $2')
        .replace(/(\d)([A-Za-z])/g, '$1 $2')
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
}

/**
 * @param {string[]} words
 * @returns {string} lowerCamelCase
 */
function lowerCamelOf(words) {
    return words
        .map((w, i) =>
            i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1),
        )
        .join('');
}

/**
 * @param {unknown} season
 * @returns {'' | 'Fall' | 'Spring'}
 */
export function normalizeRepeatSeason(season) {
    const s = str(season).toLowerCase();
    if (s === 'fall' || s === 'autumn') return 'Fall';
    if (s === 'spring') return 'Spring';
    return '';
}

/**
 * @param {string} raw
 * @returns {string}
 */
function slugifyRouteSegment(raw) {
    return String(raw || '')
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 120);
}

/**
 * Drop a trailing run token (`Fall`, `Spring`, `2026`) so repeated suggestions do not
 * stack (`fusionKagaFall2026` → `fusionKaga`).
 * @param {string} sourceId
 * @returns {string} lowerCamelCase base id ('' when nothing usable)
 */
export function repeatProgramBaseId(sourceId) {
    const words = wordsOf(str(sourceId));
    while (words.length > 1) {
        const last = words[words.length - 1].toLowerCase();
        if (YEAR_RE.test(last) || last === 'fall' || last === 'spring' || last === 'autumn') {
            words.pop();
            continue;
        }
        break;
    }
    return lowerCamelOf(words);
}

/**
 * Suggested new program id — `<base><Season><Year>` (`fusionKagaFall2027`).
 * @param {{ sourceId?: string, season?: string, year?: string | number }} [opts]
 * @returns {string}
 */
export function suggestRepeatProgramId(opts = {}) {
    const base = repeatProgramBaseId(opts.sourceId) || 'program';
    const season = normalizeRepeatSeason(opts.season);
    const year = str(opts.year);
    const id = `${base}${season}${YEAR_RE.test(year) ? year : ''}`;
    return id.slice(0, 64);
}

/**
 * Canonical, comparable form of a program route: origin/query/hash dropped,
 * `/programs/x` → `/program/x`, `/program/private/x` → `/program/x`, trailing slash trimmed.
 * @param {unknown} route
 * @returns {string} '' when empty
 */
export function normalizeProgramRouteForCompare(route) {
    let raw = str(route);
    if (!raw) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
        try {
            raw = new URL(raw).pathname;
        } catch {
            /* keep as typed */
        }
    }
    raw = raw.split('?')[0].split('#')[0];
    if (!raw.startsWith('/')) raw = `/${raw}`;
    if (raw.startsWith('/programs/')) raw = `/program/${raw.slice('/programs/'.length)}`;
    if (raw.startsWith('/program/private/')) {
        raw = `/program/${raw.slice('/program/private/'.length)}`;
    }
    if (raw.length > 1) raw = raw.replace(/\/+$/, '');
    return raw;
}

/**
 * Suggested new public route — reuse the source slug, replace/append `<season>-<year>`.
 * @param {{
 *   sourceRoute?: string,
 *   sourceId?: string,
 *   focus?: string,
 *   season?: string,
 *   year?: string | number,
 * }} [opts]
 * @returns {string} `/program/<slug>` ('' when no slug can be derived)
 */
export function suggestRepeatProgramRoute(opts = {}) {
    const canonical = normalizeProgramRouteForCompare(opts.sourceRoute);
    let slug = '';
    if (canonical.startsWith(ROUTE_PREFIX)) {
        slug = canonical.slice(ROUTE_PREFIX.length).split('/').filter(Boolean)[0] || '';
    }
    if (!slug) slug = slugifyRouteSegment(opts.focus || opts.sourceId || '');
    const parts = slug.split('-').filter(Boolean);
    while (parts.length > 1) {
        const last = parts[parts.length - 1].toLowerCase();
        if (YEAR_RE.test(last) || last === 'fall' || last === 'spring' || last === 'autumn') {
            parts.pop();
            continue;
        }
        break;
    }
    const season = normalizeRepeatSeason(opts.season);
    const year = str(opts.year);
    const suffix = [season ? slugifyRouteSegment(season) : '', YEAR_RE.test(year) ? year : ''].filter(
        Boolean,
    );
    const next = [...parts, ...suffix].filter(Boolean).join('-');
    return next ? `${ROUTE_PREFIX}${next}` : '';
}

/**
 * Validate the identity of a repeat before anything is written.
 *
 * Hard errors matter: `upsertProgram` keys by id, so reusing the source id would overwrite
 * the source program, and reusing its route makes `/program/<slug>` resolve ambiguously.
 *
 * @param {{
 *   existingPrograms?: object[],
 *   sourceId?: string,
 *   newId?: string,
 *   newRouteLink?: string,
 *   year?: string | number,
 * }} opts
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateProgramRepeat(opts = {}) {
    /** @type {string[]} */
    const errors = [];
    /** @type {string[]} */
    const warnings = [];

    const sourceId = str(opts.sourceId);
    const newId = str(opts.newId);
    const route = normalizeProgramRouteForCompare(opts.newRouteLink);
    const year = str(opts.year);
    const existing = Array.isArray(opts.existingPrograms) ? opts.existingPrograms : [];

    if (!sourceId) errors.push('Choose a source program.');
    if (!newId) errors.push('New program ID is required.');
    else if (!ID_RE.test(newId)) {
        errors.push(
            'Program ID must be 1–64 characters: letters, numbers, dashes or underscores (no spaces).',
        );
    }

    const slug = route.startsWith(ROUTE_PREFIX) ? route.slice(ROUTE_PREFIX.length) : '';
    if (!route) errors.push('New public route is required (e.g. /program/kaga-ishikawa-fall-2027).');
    else if (!slug || !SLUG_RE.test(slug) || slug.includes('/')) {
        errors.push('Route must be /program/<slug> using letters, numbers, dashes, dots or underscores.');
    }

    if (!YEAR_RE.test(year)) errors.push('Year must be a four-digit year (e.g. 2027).');

    if (sourceId && newId && newId.toLowerCase() === sourceId.toLowerCase()) {
        errors.push('New program ID must differ from the source program — saving would overwrite it.');
    }

    const idKey = newId.toLowerCase();
    const routeKey = route.toLowerCase();
    for (const row of existing) {
        const rec = /** @type {Record<string, unknown>} */ (row || {});
        const rowId = str(rec.id).toLowerCase();
        if (idKey && rowId === idKey) errors.push(`Program ID "${newId}" already exists.`);
        const rowRoute = normalizeProgramRouteForCompare(rec.routeLink).toLowerCase();
        if (routeKey && rowRoute && rowRoute === routeKey) {
            errors.push(`Route "${route}" is already used by program "${str(rec.id)}".`);
        }
    }

    const routeYearMatch = route.match(/(19|20)\d{2}/g);
    const routeYear = routeYearMatch?.length ? routeYearMatch[routeYearMatch.length - 1] : '';
    if (routeYear && year && routeYear !== year) {
        warnings.push(`Route mentions ${routeYear}, but the program year is ${year}.`);
    }

    return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}


/**
 * Parse `localesJson` (string or already-parsed object) into a mutable root object.
 * @param {unknown} localesJsonOrRoot
 * @returns {Record<string, unknown>}
 */
export function parseProgramLocalesRoot(localesJsonOrRoot) {
    if (
        localesJsonOrRoot &&
        typeof localesJsonOrRoot === 'object' &&
        !Array.isArray(localesJsonOrRoot)
    ) {
        return /** @type {Record<string, unknown>} */ (
            JSON.parse(JSON.stringify(localesJsonOrRoot))
        );
    }
    const raw = str(localesJsonOrRoot);
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? /** @type {Record<string, unknown>} */ (parsed)
            : {};
    } catch {
        return {};
    }
}

/**
 * Source program year from the EN card (`year`), else the first 4-digit token in its dates.
 * @param {unknown} localesJsonOrRoot
 * @returns {string}
 */
export function programYearFromLocalesRoot(localesJsonOrRoot) {
    const root = parseProgramLocalesRoot(localesJsonOrRoot);
    const en = /** @type {Record<string, unknown>} */ (
        root.en && typeof root.en === 'object' && !Array.isArray(root.en) ? root.en : {}
    );
    const direct = str(en.year);
    if (YEAR_RE.test(direct)) return direct;
    for (const candidate of [en.startDate, en.endDate]) {
        const m = str(candidate).match(/(19|20)\d{2}/);
        if (m) return m[0];
    }
    return '';
}

/**
 * The `upsertProgramStudio` payload shape, filled from a Studio list row.
 * Test-mode rows carry card fields on the root and have no `localesJson`; live rows carry
 * `localesJson` + parsed cards. Normalize both.
 * @param {unknown} sourceRow
 * @returns {{
 *   id: string,
 *   routeLink: string,
 *   featuredOrder: number,
 *   visibility: string,
 *   studioStatus: string,
 *   updatedAt: string,
 *   depositAmountDisplay: string,
 *   localesJson: string,
 * } | null}
 */
export function normalizeProgramRecordForRepeat(sourceRow) {
    if (!sourceRow || typeof sourceRow !== 'object' || Array.isArray(sourceRow)) return null;
    const src = /** @type {Record<string, unknown>} */ (sourceRow);
    const id = str(src.id);
    if (!id) return null;

    let localesJson = typeof src.localesJson === 'string' ? src.localesJson : '';
    if (!localesJson || localesJson.trim() === '' || localesJson.trim() === '{}') {
        if (src.enCard && typeof src.enCard === 'object' && !Array.isArray(src.enCard)) {
            const hasJa = src.jaCard && typeof src.jaCard === 'object' && !Array.isArray(src.jaCard);
            localesJson = JSON.stringify({ en: src.enCard, ja: hasJa ? src.jaCard : {} });
        } else {
            /** @type {Record<string, unknown>} */
            const rootCard = {};
            for (const [k, v] of Object.entries(src)) {
                if (
                    k === '_source' ||
                    k === '_raw' ||
                    k === 'enCard' ||
                    k === 'jaCard' ||
                    k === 'localesJson'
                ) {
                    continue;
                }
                rootCard[k] = v;
            }
            localesJson = JSON.stringify({ en: rootCard, ja: {} });
        }
    }

    const featuredRaw = Math.floor(Number(src.featuredOrder ?? 0));
    return {
        id,
        routeLink: str(src.routeLink),
        featuredOrder: Number.isFinite(featuredRaw) && featuredRaw > 0 ? featuredRaw : 0,
        visibility: str(src.visibility),
        studioStatus: str(src.studioStatus),
        updatedAt: str(src.updatedAt),
        depositAmountDisplay: str(src.depositAmountDisplay),
        localesJson,
    };
}


/**
 * @param {string} text
 * @param {string} year
 * @returns {number}
 */
function countYearTokens(text, year) {
    let n = 0;
    const re = /\d{4}/g;
    let m;
    while ((m = re.exec(text))) {
        if (m[0] === year) n += 1;
    }
    return n;
}

/**
 * Free-text year rewriting is unsafe for URLs, media keys and ISO dates.
 * @param {string} text
 * @returns {boolean}
 */
function isYearRewriteUnsafeString(text) {
    const t = text.trim();
    if (!t) return true;
    if (t.includes('://') || t.startsWith('data:') || t.startsWith('mailto:') || t.startsWith('//')) {
        return true;
    }
    if (t.startsWith('/')) return true;
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) return true;
    return false;
}

/**
 * Rewrite every standalone 4-digit token that equals `oldYear` (never part of a longer
 * number), skipping identifiers/URLs/ISO dates. Mutates and returns `node`.
 * @param {unknown} node
 * @param {string} oldYear
 * @param {string} newYear
 * @param {{ replacedYearCount: number }} stats
 * @returns {unknown}
 */
function replaceYearsDeep(node, oldYear, newYear, stats) {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i += 1) {
            node[i] = replaceYearsDeep(node[i], oldYear, newYear, stats);
        }
        return node;
    }
    if (!node || typeof node !== 'object') return node;
    const obj = /** @type {Record<string, unknown>} */ (node);
    for (const [key, value] of Object.entries(obj)) {
        if (YEAR_COPY_SKIP_KEYS.has(key.toLowerCase())) continue;
        if (typeof value === 'string') {
            if (isYearRewriteUnsafeString(value)) continue;
            const next = value.replace(/\d{4}/g, (m) => (m === oldYear ? newYear : m));
            if (next !== value) {
                obj[key] = next;
                stats.replacedYearCount += countYearTokens(value, oldYear);
            }
            continue;
        }
        obj[key] = replaceYearsDeep(value, oldYear, newYear, stats);
    }
    return obj;
}

/**
 * Rewrite one locale card for the new cycle.
 * @param {unknown} card
 * @param {{
 *   newId: string,
 *   newRouteLink: string,
 *   newYear: string,
 *   acceptingApplications: boolean,
 *   counts: { keyDateCount: number, clearedConfirmedArtists: number },
 * }} ctx
 * @returns {unknown}
 */
function transformRepeatLocaleCard(card, ctx) {
    if (!card || typeof card !== 'object' || Array.isArray(card)) return card;
    const loc = /** @type {Record<string, unknown>} */ (card);

    if (ctx.newId) loc.id = ctx.newId;
    if (ctx.newRouteLink) loc.routeLink = ctx.newRouteLink;
    if (ctx.newYear) loc.year = ctx.newYear;

    loc.startDate = PROGRAM_REPEAT_TBA;
    loc.endDate = PROGRAM_REPEAT_TBA;

    const totalRaw = Math.floor(Number(loc.totalSlots));
    const total = Number.isFinite(totalRaw) && totalRaw > 0 ? totalRaw : 0;
    loc.totalSlots = total;
    loc.availableSlots = total;
    loc.acceptingApplications = ctx.acceptingApplications;

    const pp =
        loc.programPage && typeof loc.programPage === 'object' && !Array.isArray(loc.programPage)
            ? /** @type {Record<string, unknown>} */ (loc.programPage)
            : null;
    if (!pp) return loc;

    if (Array.isArray(pp.confirmedArtists) && pp.confirmedArtists.length > 0) {
        pp.confirmedArtists = [];
        ctx.counts.clearedConfirmedArtists += 1;
    }

    const ppTotalRaw = Math.floor(Number(pp.totalSlots));
    if (Number.isFinite(ppTotalRaw) && ppTotalRaw > 0) {
        pp.totalSlots = ppTotalRaw;
        if ('availableSlots' in pp) pp.availableSlots = ppTotalRaw;
    }

    const af =
        pp.applicationForm &&
        typeof pp.applicationForm === 'object' &&
        !Array.isArray(pp.applicationForm)
            ? /** @type {Record<string, unknown>} */ (pp.applicationForm)
            : null;
    if (af) {
        af.applicationDeadlineIso = '';
        af.applicationDeadlineDisplay = PROGRAM_REPEAT_TBA;
    }

    const details =
        pp.programDetails &&
        typeof pp.programDetails === 'object' &&
        !Array.isArray(pp.programDetails)
            ? /** @type {Record<string, unknown>} */ (pp.programDetails)
            : null;
    const keyDates = details && Array.isArray(details.keyDates) ? details.keyDates : null;
    if (keyDates) {
        for (const row of keyDates) {
            if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
            const r = /** @type {Record<string, unknown>} */ (row);
            // Section headers carry no date of their own.
            if (str(r.sectionTitle)) continue;
            r.date = PROGRAM_REPEAT_TBA;
            ctx.counts.keyDateCount += 1;
        }
    }

    return loc;
}


/**
 * Build the new program's `localesJson`.
 *
 * Kept: all editorial copy, offerings, FAQ, costs, payment options, residences, galleries,
 * key-date blocks (description + section titles), application copy, and `finance` partner
 * defaults. Reset: id/route/year, run dates + key dates + application deadline (`TBA`),
 * `availableSlots`, `acceptingApplications`, confirmed artists, and `draw.closed`.
 *
 * @param {{
 *   localesJson?: string,
 *   oldId?: string,
 *   newId?: string,
 *   newRouteLink?: string,
 *   oldYear?: string | number,
 *   newYear?: string | number,
 *   studioStatus?: string,
 *   replaceYearInCopy?: boolean,
 * }} [opts]
 * @returns {{
 *   localesJson: string,
 *   replacedYearCount: number,
 *   keyDateCount: number,
 *   clearedConfirmedArtists: number,
 * }}
 */
export function buildRepeatProgramLocales(opts = {}) {
    const root = parseProgramLocalesRoot(opts.localesJson);
    const newYear = str(opts.newYear);
    const oldYear = str(opts.oldYear);
    const studioStatus = str(opts.studioStatus) || 'open';
    const counts = { keyDateCount: 0, clearedConfirmedArtists: 0 };

    const ctx = {
        newId: str(opts.newId),
        newRouteLink: str(opts.newRouteLink),
        newYear,
        acceptingApplications: studioStatus === 'open',
        counts,
    };

    if (!root.en || typeof root.en !== 'object' || Array.isArray(root.en)) {
        root.en = {};
    }
    root.en = transformRepeatLocaleCard(root.en, ctx);
    if (root.ja && typeof root.ja === 'object' && !Array.isArray(root.ja)) {
        root.ja = transformRepeatLocaleCard(root.ja, ctx);
    }

    if (root.draw && typeof root.draw === 'object' && !Array.isArray(root.draw)) {
        root.draw = { .../** @type {Record<string, unknown>} */ (root.draw), closed: false };
    }

    const stats = { replacedYearCount: 0 };
    if (
        opts.replaceYearInCopy !== false &&
        YEAR_RE.test(oldYear) &&
        YEAR_RE.test(newYear) &&
        oldYear !== newYear
    ) {
        replaceYearsDeep(root, oldYear, newYear, stats);
    }

    return {
        localesJson: JSON.stringify(root),
        replacedYearCount: stats.replacedYearCount,
        keyDateCount: counts.keyDateCount,
        clearedConfirmedArtists: counts.clearedConfirmedArtists,
    };
}

/**
 * `upsertProgramStudio` payload for the new cycle.
 * @param {{
 *   source?: { depositAmountDisplay?: string, featuredOrder?: number } | null,
 *   newId?: string,
 *   newRouteLink?: string,
 *   studioStatus?: string,
 *   visibility?: string,
 *   featuredOrder?: number | null,
 *   localesJson?: string,
 *   now?: string,
 * }} [opts]
 * @returns {{
 *   id: string,
 *   routeLink: string,
 *   featuredOrder: number,
 *   visibility: string,
 *   studioStatus: string,
 *   updatedAt: string,
 *   depositAmountDisplay: string,
 *   localesJson: string,
 * }}
 */
export function buildRepeatProgramRecord(opts = {}) {
    const source = opts.source || {};
    const explicitOrder = Math.floor(Number(opts.featuredOrder));
    const sourceOrder = Math.floor(Number(source.featuredOrder ?? 0));
    const baseOrder = Number.isFinite(sourceOrder) && sourceOrder > 0 ? sourceOrder : 0;
    return {
        id: str(opts.newId),
        routeLink: str(opts.newRouteLink),
        featuredOrder:
            Number.isFinite(explicitOrder) && explicitOrder >= 0 ? explicitOrder : baseOrder + 1,
        visibility: str(opts.visibility) || 'private',
        studioStatus: str(opts.studioStatus) || 'open',
        updatedAt: str(opts.now) || new Date().toISOString(),
        depositAmountDisplay: str(source.depositAmountDisplay),
        localesJson: str(opts.localesJson) || '{}',
    };
}

/**
 * Fresh Program Draw config for the new program (entries are keyed `principal|programId`,
 * so a new id starts with zero entries).
 * @param {{
 *   sourceDraw?: { totalSlots?: number, active?: boolean } | null,
 *   active?: boolean,
 *   totalSlots?: number | null,
 * }} [opts]
 * @returns {{ active: boolean, totalSlots: number }}
 */
export function buildRepeatProgramDrawConfig(opts = {}) {
    const raw = Math.floor(Number(opts.totalSlots ?? opts.sourceDraw?.totalSlots));
    const totalSlots = Number.isFinite(raw) && raw > 0 ? raw : PROGRAM_REPEAT_DEFAULT_DRAW_SLOTS;
    return { active: opts.active === true, totalSlots };
}

