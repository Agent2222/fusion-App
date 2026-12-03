/**
 * Story & World editor: per-section "Suggest copy" for the AI (`worldNew`) column.
 *
 * One call rewrites ONE section from the artist's own words for that section (the
 * "Your words" column). The reply is plain text (no JSON envelope, so short replies
 * stay cheap and a single failed section never blocks the other five). The
 * prompt/parse contract is shared by every section via {@link WORLD_SECTION_SPECS};
 * Japanese is produced by translating the English result unit-by-unit so array order
 * is preserved.
 *
 * Call shape matters as much as the wording. The backend
 * (`memberReinterpretWithPrompt` in main.mo) builds:
 *
 *     Rewrite the source text according to the user instruction. Output only …
 *     Instruction:
 *     <prompt>
 *     Locale: en
 *     Source:
 *     <sourceText>
 *
 * so `sourceText` is the text the model is told to rewrite. The artist's own words
 * therefore go in `sourceText` — NOT a profile JSON blob, which the model happily
 * rewrote instead (generic bio copy that never changed when the artist edited their
 * words). Everything else (field rules, display shape, a few stored facts) belongs in
 * the instruction, and prose we do not control (bio, previous world copy) stays out.
 */
import { isLlmFailureText, sanitizeLlmTextOutput } from './llmTextSanitize.js';
import { isStorySuggestErrorCopy } from './memberStorySuggestError.js';
import { worldTextToParagraphs } from './worldNormalize.js';

/**
 * @typedef {'practice' | 'perspective' | 'vision' | 'constructing' | 'context' | 'quote'} WorldSectionField
 */

/** Section ids, in editor order. */
export const WORLD_SECTION_FIELD_KEYS = /** @type {const} */ ([
    'practice',
    'perspective',
    'vision',
    'constructing',
    'context',
    'quote',
]);

/** Placeholder an array section uses when a slot cannot be supported by the source. */
export const WORLD_SECTION_EMPTY_LINE = 'NONE';

/**
 * The ✦ button rewrites the artist's own words, so a section with an empty
 * "Your words" column has nothing to work from.
 */
export const WORLD_SECTION_NEEDS_ARTIST_WORDS =
    'Write your own words in this section first — the ✦ suggestion rewrites what you typed.';

/** Guards the LLM source payload against a pasted essay in the editor. */
const ARTIST_WORDS_MAX_CHARS = 4000;

/**
 * Stored facts (name, discipline, location, shows) are the only context the model
 * gets beyond the artist's words. Kept small on purpose: a big payload outvotes the
 * artist's own text in an 8B model and drags the copy back to generic profile prose.
 */
export const ARTIST_CONTEXT_MAX_CHARS = 900;

/**
 * @typedef {object} WorldSectionSpec
 * @property {'text' | 'paragraphs' | 'lines'} kind
 * @property {number} count    - fixed item count for `lines` sections
 * @property {number} maxItems - cap for `paragraphs` sections
 * @property {string} label
 * @property {string} shape    - how the field is rendered on the public profile
 * @property {string} rule     - what the model must write (length and content)
 */

/**
 * Section rules mirror the public profile layout in `components/profile.js`:
 * `practice` is one line under the name, `perspective`/`constructing` are body
 * paragraphs, `vision` is four large "what they see" lines, `context` is three
 * stacked lines (based / works across / shows), `quote` is a single pull line.
 * @type {Record<WorldSectionField, WorldSectionSpec>}
 */
export const WORLD_SECTION_SPECS = {
    practice: {
        kind: 'text',
        count: 0,
        maxItems: 1,
        label: 'Practice',
        shape: 'One line directly under the artist name — the first line a visitor reads. It is never a paragraph.',
        rule: 'ONE sentence, usually 10–25 words, saying what the practice explores. Keep it shorter when the artist’s words are very short. No second sentence, no list, no greeting.',
    },
    perspective: {
        kind: 'paragraphs',
        count: 0,
        maxItems: 2,
        label: 'Perspective',
        shape: 'One or two short body paragraphs, set as text under the artist profile.',
        rule: 'ONE or TWO short paragraphs (2–3 sentences each) on how the artist sees the work in relation to the field.',
    },
    vision: {
        kind: 'lines',
        count: 4,
        maxItems: 4,
        label: 'Vision',
        shape: 'Exactly four lines displayed large and stacked as the artist’s “what they see” statements. Each line is read at a glance, so every line must be short.',
        rule: 'EXACTLY four short lines. Each line is a phrase of at most 10 words — never a full paragraph and never two sentences.',
    },
    constructing: {
        kind: 'paragraphs',
        count: 0,
        maxItems: 2,
        label: 'Constructing',
        shape: 'One or two short body paragraphs about the making of the work.',
        rule: 'ONE or TWO short paragraphs (2–3 sentences each) on how the work is made — materials, process, what is being made now.',
    },
    context: {
        kind: 'lines',
        count: 3,
        maxItems: 3,
        label: 'Context',
        shape: 'Exactly three short lines stacked under Context: where they are based, what they work across, and recent or upcoming shows.',
        rule: 'EXACTLY three lines in this fixed order: (1) where they are based, (2) disciplines / media / themes, (3) recent or upcoming exhibitions or projects. One short line each, no labels.',
    },
    quote: {
        kind: 'text',
        count: 0,
        maxItems: 1,
        label: 'Quote',
        shape: 'A single line pulled out on the profile as the artist’s own words.',
        rule: 'ONE memorable line of at most 25 words, in the artist’s voice.',
    },
};

/**
 * @param {string} section
 * @returns {WorldSectionSpec | null}
 */
function sectionSpec(section) {
    if (!section || typeof section !== 'string') return null;
    const spec = /** @type {Record<string, WorldSectionSpec>} */ (WORLD_SECTION_SPECS)[section];
    return spec ?? null;
}

/**
 * Prompt (the backend's `Instruction:` block) for one section.
 *
 * The artist's own words arrive as the backend's `Source:` text — the thing it tells
 * the model to rewrite — so the prompt's job is to name the field, state the display
 * length, and fence the model off from inventing material.
 * @param {string} section
 * @param {{ context?: string | Record<string, unknown> }} [options]
 * @returns {string}
 */
export function buildWorldSectionPrompt(section, options = {}) {
    const spec = sectionSpec(section);
    if (!spec) throw new Error(`Unknown story section: ${section}`);
    const context = formatArtistContext(options.context);
    const lines = [
        `Rewrite the artist's own words — the text in the Source block — into their "${spec.label}" field.`,
        '',
        'THE SOURCE TEXT',
        "- The Source is the artist's own words for this exact field. It is the material you rewrite, and it owns the subject: keep its meaning, facts, places, materials, images, tone and intent.",
        '- Do not answer with the Source copied verbatim, but never swap its subject for a different one and never widen it into a general statement about art.',
        '- Never add themes, concepts, materials, awards, exhibitions, places or intentions that are absent from the Source and from ARTIST CONTEXT. Do not describe the work as being about memory, identity, isolation, the body or similar unless the Source or ARTIST CONTEXT says so.',
        '- If the Source is brief, casual, funny or blunt, keep that character and stay brief. Do not upgrade it into grander claims and do not pad it with new ideas to fill the field.',
        '',
    ];
    if (context) {
        lines.push(
            'ARTIST CONTEXT (stored profile facts — the only outside facts you may use; never print this JSON)',
            context,
            '',
        );
    }
    lines.push(
        'HOW THIS FIELD IS DISPLAYED ON THE PROFILE',
        spec.shape,
        '',
        'RULES',
        `- ${spec.rule}`,
        '- Refer to the artist in the THIRD PERSON and use their name from ARTIST CONTEXT (prefer "name", else first name + last name); if no name is given, write without a subject name. First person ("I", "my", "me") is allowed only in the Quote field.',
        '- Answer in English. If the Source is written in another language, read it and still answer in English.',
    );
    if (spec.kind === 'lines') {
        lines.push(
            `- Reply with exactly ${spec.count} lines, one item per line, no numbering, no bullets. If the Source and ARTIST CONTEXT cannot honestly support one of the lines, put ${WORLD_SECTION_EMPTY_LINE} alone on that line.`,
        );
    } else if (spec.kind === 'paragraphs') {
        lines.push('- Separate paragraphs with a single blank line.');
    } else {
        lines.push('- Reply with one line of text and no line breaks.');
    }
    lines.push(
        '',
        'OUTPUT',
        '- Only the field text: no field label, no JSON, no markdown, no surrounding quotation marks, no notes before or after.',
    );
    return lines.join('\n');
}

/**
 * Compact, facts-only context for the prompt.
 *
 * Prose we do not control (the bio, the stored `world` copy, other Story sections) is
 * deliberately excluded: that material is what used to hijack the reply and make every
 * section read like generic profile copy. Extracted locally (no `studioArtistWorldLlm`
 * import) so this module stays free of DOM-dependent helpers.
 * @param {{ locales?: Record<string, unknown> }} [artistRow]
 * @returns {string} JSON with the facts that survived, or '' when there are none
 */
export function buildStorySectionContext(artistRow) {
    const row =
        artistRow && typeof artistRow === 'object'
            ? /** @type {Record<string, unknown>} */ (artistRow)
            : {};
    const locales =
        row.locales && typeof row.locales === 'object'
            ? /** @type {Record<string, unknown>} */ (row.locales)
            : {};
    const en =
        locales.en && typeof locales.en === 'object' && !Array.isArray(locales.en)
            ? /** @type {Record<string, unknown>} */ (locales.en)
            : {};
    const firstName = String(en.firstName ?? '').trim();
    const lastName = String(en.lastName ?? '').trim();
    const name = String(en.name ?? [firstName, lastName].filter(Boolean).join(' ')).trim();
    /** @type {Record<string, unknown>} */
    const ctx = {};
    if (name) ctx.name = name;
    const discipline = String(en.discipline ?? '').trim();
    if (discipline) ctx.discipline = discipline;
    const location = compactContextLocation(en.location);
    if (location) ctx.location = location;
    /** @type {string[]} */
    const exhibitions = [];
    const events =
        en.events && typeof en.events === 'object'
            ? /** @type {Record<string, unknown>} */ (en.events)
            : {};
    for (const slot of ['upcoming', 'past']) {
        const e = events[slot];
        const title =
            e && typeof e === 'object'
                ? String(/** @type {Record<string, unknown>} */ (e).title ?? '').trim()
                : '';
        if (title && !exhibitions.includes(title)) exhibitions.push(title);
    }
    const programs = Array.isArray(en.programs) ? en.programs : [];
    for (const item of programs) {
        const text = String(item ?? '').trim();
        if (text && !exhibitions.includes(text)) exhibitions.push(text);
    }
    if (exhibitions.length) ctx.exhibitions = exhibitions.slice(0, 4);
    const currentWork = Array.isArray(en.currentWork) ? en.currentWork : [];
    /** @type {string[]} */
    const making = [];
    for (const item of currentWork) {
        if (!item || typeof item !== 'object') continue;
        const o = /** @type {Record<string, unknown>} */ (item);
        const title = String(o.title ?? '').trim();
        const summary = String(o.summary ?? '').trim();
        const line = [title, summary].filter(Boolean).join(': ');
        if (line) making.push(line);
        if (making.length >= 2) break;
    }
    if (making.length) ctx.currentWork = making;
    if (!Object.keys(ctx).length) return '';
    return formatArtistContext(ctx);
}

/**
 * Normalise `locales.*.location` (string or `{ display, city, state, country }`).
 * @param {unknown} value
 * @returns {string}
 */
function compactContextLocation(value) {
    if (value == null) return '';
    if (typeof value === 'string') return value.trim();
    if (typeof value !== 'object' || Array.isArray(value)) return '';
    const o = /** @type {Record<string, unknown>} */ (value);
    const display = String(o.display ?? '').trim();
    if (display) return display;
    return [o.city, o.state, o.country]
        .map((x) => (x != null ? String(x).trim() : ''))
        .filter(Boolean)
        .join(', ');
}

/**
 * Normalise the context block: strings are trimmed, objects become compact JSON with
 * empty values dropped, and the result is capped so it can never outvote the Source.
 * @param {unknown} context
 * @returns {string}
 */
export function formatArtistContext(context) {
    if (typeof context === 'string') {
        const text = context.trim();
        if (!text) return '';
        return text.length > ARTIST_CONTEXT_MAX_CHARS
            ? `${text.slice(0, ARTIST_CONTEXT_MAX_CHARS - 1).trimEnd()}…`
            : text;
    }
    /** @type {Record<string, unknown>} */
    const obj = {};
    if (context && typeof context === 'object' && !Array.isArray(context)) {
        for (const [key, value] of Object.entries(
            /** @type {Record<string, unknown>} */ (context),
        )) {
            if (value == null) continue;
            if (Array.isArray(value)) {
                const items = value.map((v) => String(v ?? '').trim()).filter(Boolean);
                if (items.length) obj[key] = items;
                continue;
            }
            const text = String(value).trim();
            if (text) obj[key] = text;
        }
    }
    if (!Object.keys(obj).length) return '';
    /* Drop trailing keys (lowest priority last) until the block fits. */
    let json = JSON.stringify(obj);
    while (json.length > ARTIST_CONTEXT_MAX_CHARS && Object.keys(obj).length > 1) {
        const keys = Object.keys(obj);
        delete obj[keys[keys.length - 1]];
        json = JSON.stringify(obj);
    }
    return json.length > ARTIST_CONTEXT_MAX_CHARS
        ? `${json.slice(0, ARTIST_CONTEXT_MAX_CHARS - 1)}…`
        : json;
}

/**
 * Strip fences / leading labels that a chat model sometimes adds around plain text.
 * @param {string} raw
 * @returns {string}
 */
function stripReplyNoise(raw) {
    let t = String(raw ?? '').trim();
    if (t.startsWith('```')) {
        t = t.replace(/^```[a-zA-Z0-9]*\s*/m, '');
        const idx = t.lastIndexOf('```');
        if (idx !== -1) t = t.slice(0, idx);
    }
    t = t.replace(
        /^(?:#{1,6}\s*)?(?:practice|perspective|vision|constructing|context|quote)\s*:\s*/i,
        '',
    );
    return t.trim();
}

/**
 * Remove one layer of surrounding quotes (LLMs like to quote a quote field).
 * @param {string} s
 * @returns {string}
 */
function stripOuterQuotes(s) {
    const t = String(s ?? '').trim();
    if (t.length < 2) return t;
    /** @type {[string, string][]} */
    const pairs = [
        ['"', '"'],
        ['“', '”'],
        ['「', '」'],
        ["'", "'"],
    ];
    for (const [open, close] of pairs) {
        if (t.startsWith(open) && t.endsWith(close)) return t.slice(1, -1).trim();
    }
    return t;
}

/**
 * @param {string} s
 * @returns {boolean}
 */
function isNoneLine(s) {
    return /^(?:none|n\/a|—|-)$/i.test(
        String(s ?? '')
            .trim()
            .replace(/[.。]$/, ''),
    );
}

/**
 * Parse a plain-text reply for one section.
 * @param {string} section
 * @param {unknown} raw
 * @returns {string | string[]}
 */
export function parseWorldSectionReply(section, raw) {
    const spec = sectionSpec(section);
    if (!spec) throw new Error(`Unknown story section: ${section}`);
    const cleaned = stripReplyNoise(raw);
    if (!cleaned) throw new Error('The AI returned an empty suggestion.');
    if (isStorySuggestErrorCopy(cleaned)) {
        /* A request error is never a suggestion: never paint it into a column. */
        throw new Error('The AI returned an error message instead of a suggestion. Press ✦ again.');
    }
    if (isLlmFailureText(cleaned)) {
        throw new Error('The AI could not write this section yet.');
    }

    if (spec.kind === 'text') {
        const oneLine = cleaned.replace(/\s*\n+\s*/g, ' ').trim();
        const text = sanitizeLlmTextOutput(stripOuterQuotes(oneLine));
        if (!text) throw new Error('The AI returned an empty suggestion.');
        return text;
    }

    if (spec.kind === 'paragraphs') {
        const chunks = cleaned
            .split(/\n\s*\n+/)
            .map((chunk) => chunk.replace(/\s*\n+\s*/g, ' ').trim())
            .filter(Boolean)
            .map((chunk) => sanitizeLlmTextOutput(stripOuterQuotes(chunk)))
            .filter(Boolean);
        const paragraphs = worldTextToParagraphs(chunks).slice(0, spec.maxItems);
        if (!paragraphs.length) throw new Error('The AI returned an empty suggestion.');
        return paragraphs;
    }

    /** @type {string[]} */
    const items = [];
    for (const line of cleaned.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const bullet = trimmed.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
        if (!bullet) continue;
        if (isNoneLine(bullet)) {
            items.push('');
            continue;
        }
        items.push(sanitizeLlmTextOutput(stripOuterQuotes(bullet)));
    }
    if (!items.length) throw new Error('The AI returned an empty suggestion.');
    /** @type {string[]} */
    const out = [];
    for (let i = 0; i < spec.count; i++) out.push(items[i] ?? '');
    if (!out.some(Boolean)) throw new Error('The AI returned an empty suggestion.');
    return out;
}

/**
 * Translate one section value to the requested locale, unit by unit.
 * @param {string | string[]} value
 * @param {(text: string) => Promise<string>} translate
 * @returns {Promise<string | string[]>}
 */
export async function translateWorldSectionValue(value, translate) {
    if (typeof translate !== 'function') {
        throw new Error('Translation is not available right now.');
    }
    if (Array.isArray(value)) {
        /** @type {string[]} */
        const out = [];
        for (const item of value) {
            const unit = String(item ?? '').trim();
            out.push(unit ? sanitizeLlmTextOutput(await translate(unit)) : '');
        }
        return out;
    }
    const text = String(value ?? '').trim();
    return text ? sanitizeLlmTextOutput(await translate(text)) : '';
}

/**
 * @param {unknown} value
 * @returns {string} the artist's own words for the section, trimmed and capped
 */
function artistWordsFrom(value) {
    const text = String(value ?? '').trim();
    if (text.length <= ARTIST_WORDS_MAX_CHARS) return text;
    return `${text.slice(0, ARTIST_WORDS_MAX_CHARS - 1).trimEnd()}…`;
}

/**
 * Generate (and optionally translate) one Story & World section from the artist's
 * own words for that section.
 *
 * `artistWords` becomes the backend's `Source:` text — the thing the model is
 * instructed to rewrite — while `context` (a few stored facts) rides in the
 * instruction. One call, one section: sections never share a generation.
 * @param {string} section
 * @param {{
 *   artistWords?: string,
 *   context?: string | Record<string, unknown>,
 *   locale?: 'en' | 'ja',
 *   reinterpret?: (prompt: string, source: string, localeTag: string) => Promise<string>,
 *   translate?: (text: string) => Promise<string>,
 * }} [options]
 * @returns {Promise<string | string[]>}
 */
export async function suggestWorldSectionValue(section, options = {}) {
    const spec = sectionSpec(section);
    if (!spec) throw new Error(`Unknown story section: ${section}`);
    const { reinterpret, translate } = options;
    if (typeof reinterpret !== 'function') {
        throw new Error('AI suggestions are not available right now.');
    }
    const artistWords = artistWordsFrom(options.artistWords);
    if (!artistWords) throw new Error(WORLD_SECTION_NEEDS_ARTIST_WORDS);
    const prompt = buildWorldSectionPrompt(section, { context: options.context });
    const raw = await reinterpret(prompt, artistWords, 'en');
    const value = parseWorldSectionReply(section, raw);
    if (options.locale === 'ja') return translateWorldSectionValue(value, translate);
    return value;
}
