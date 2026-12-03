/**
 * Story & World save: merge the editor's two columns plus the per-section publish
 * choice into a locales object.
 *
 * Both `world` (artist's words) and `worldNew` (AI version) stay per language: the
 * editor only ever shows one language, so the active language takes the typed AI
 * copy while the other language keeps what it already had. The publish choice is a
 * single map shared by both languages (`locales.worldSourceByField`).
 */
import { localeBlock } from './memberProfileForm.js';
import { isStorySuggestErrorCopy } from './memberStorySuggestError.js';
import {
    normalizeWorldSourceByField,
    WORLD_SECTION_KEYS,
    worldFieldHasContent,
} from './worldPublicPick.js';

/**
 * Drop suggestion-error copy from one story value.
 *
 * Error feedback ("AI suggestions need an active membership…") is not profile copy:
 * it must never be painted into a column or written to the artist's record. Array
 * sections lose only the offending unit; scalars become empty.
 * @param {unknown} value
 * @returns {unknown}
 */
export function stripStorySuggestErrorCopy(value) {
    if (Array.isArray(value)) {
        return value.filter((item) => !isStorySuggestErrorCopy(item));
    }
    return isStorySuggestErrorCopy(value) ? '' : value;
}

/**
 * Same as {@link stripStorySuggestErrorCopy}, applied to every field of a
 * `world` / `worldNew` block. Fields left without usable copy are omitted, so a
 * block that held only failure text becomes an empty block.
 * @param {Record<string, unknown> | null | undefined} block
 * @returns {Record<string, unknown>}
 */
export function stripStorySuggestErrorBlock(block) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) return {};
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [field, value] of Object.entries(block)) {
        const clean = stripStorySuggestErrorCopy(value);
        if (worldFieldHasContent(clean)) out[field] = clean;
    }
    return out;
}

/**
 * Write one generated AI section into the editor's locales snapshot.
 *
 * The Story & World editor renders unsaved copy straight from the DOM, but every
 * re-render (language switch, background profile reload, post-save refill) repaints
 * the columns from this snapshot — without this write a fresh suggestion disappears
 * as soon as the form is refilled, before the artist ever presses Save.
 *
 * @param {Record<string, unknown> | null | undefined} locales
 * @param {'en' | 'ja'} active
 * @param {string} field
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
export function setWorldNewFieldForLocale(locales, active, field, value) {
    if (!locales || typeof locales !== 'object') return /** @type {Record<string, unknown>} */ (locales);
    if (!WORLD_SECTION_KEYS.includes(/** @type {any} */ (field))) return locales;
    const code = active === 'ja' ? 'ja' : 'en';
    /** @type {Record<string, unknown>} */
    const out = { ...locales };
    const block = { ...localeBlock(locales, code) };
    const prevWorldNew =
        block.worldNew && typeof block.worldNew === 'object' && !Array.isArray(block.worldNew)
            ? /** @type {Record<string, unknown>} */ (cloneValue(block.worldNew))
            : {};
    const next = { ...prevWorldNew };
    const clean = stripStorySuggestErrorCopy(value);
    if (worldFieldHasContent(clean)) next[field] = cloneValue(clean);
    else delete next[field];
    if (worldNewBlockHasContent(next)) block.worldNew = next;
    else delete block.worldNew;
    out[code] = block;
    return out;
}

/**
 * @param {unknown} value
 * @returns {unknown}
 */
function cloneValue(value) {
    try {
        return JSON.parse(JSON.stringify(value ?? null));
    } catch {
        return value;
    }
}

/**
 * True when a `worldNew` block has at least one usable text unit (LLM refusal text
 * and placeholder junk count as empty, matching what the public page renders).
 * @param {unknown} worldNew
 * @returns {boolean}
 */
export function worldNewBlockHasContent(worldNew) {
    if (!worldNew || typeof worldNew !== 'object' || Array.isArray(worldNew)) return false;
    return Object.values(/** @type {Record<string, unknown>} */ (worldNew)).some((v) =>
        worldFieldHasContent(v),
    );
}

/**
 * @param {Record<string, unknown>} out - locales object being built (mutated)
 * @param {Record<string, unknown> | null | undefined} prev - currently stored locales
 * @param {{
 *   active?: 'en' | 'ja',
 *   story?: {
 *     worldNew?: Record<string, unknown>,
 *     worldSourceByField?: Record<string, unknown>,
 *   },
 * }} [options]
 * @returns {Record<string, unknown>}
 */
export function applyStorySaveToLocales(out, prev, options = {}) {
    if (!out || typeof out !== 'object') return out;
    const story = options.story && typeof options.story === 'object' ? options.story : null;
    const activeCode = options.active === 'ja' ? 'ja' : 'en';
    for (const code of ['en', 'ja']) {
        const prevWorldNew = localeBlock(prev, code).worldNew;
        /** @type {Record<string, unknown> | null} */
        let nextWorldNew =
            prevWorldNew && typeof prevWorldNew === 'object' && !Array.isArray(prevWorldNew)
                ? /** @type {Record<string, unknown>} */ (cloneValue(prevWorldNew))
                : null;
        if (
            code === activeCode &&
            story &&
            story.worldNew &&
            typeof story.worldNew === 'object' &&
            !Array.isArray(story.worldNew)
        ) {
            nextWorldNew = /** @type {Record<string, unknown>} */ (cloneValue(story.worldNew));
        }
        const block = localeBlock(out, code);
        const cleanedWorldNew = stripStorySuggestErrorBlock(nextWorldNew);
        if (worldNewBlockHasContent(cleanedWorldNew)) {
            block.worldNew = cleanedWorldNew;
        } else {
            delete block.worldNew;
        }
        out[code] = block;
    }
    const fieldPicks = normalizeWorldSourceByField(story ? story.worldSourceByField : null);
    if (Object.keys(fieldPicks).length) out.worldSourceByField = fieldPicks;
    return out;
}
