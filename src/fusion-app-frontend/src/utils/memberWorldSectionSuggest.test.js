import { describe, it, expect } from 'vitest';
import {
    ARTIST_CONTEXT_MAX_CHARS,
    buildStorySectionContext,
    buildWorldSectionPrompt,
    formatArtistContext,
    parseWorldSectionReply,
    suggestWorldSectionValue,
    translateWorldSectionValue,
    WORLD_SECTION_FIELD_KEYS,
    WORLD_SECTION_NEEDS_ARTIST_WORDS,
    WORLD_SECTION_SPECS,
} from './memberWorldSectionSuggest.js';

const LLM_GARBAGE = "I don't see any source text provided for translation.";

describe('buildWorldSectionPrompt', () => {
    it('names the section and asks for plain text, not JSON', () => {
        const prompt = buildWorldSectionPrompt('practice');
        expect(prompt).toContain('"Practice"');
        expect(prompt.match(/no JSON/i)).toBeTruthy();
        expect(prompt).toContain('THIRD PERSON');
    });

    it('tells the model the Source block is the artist’s own words', () => {
        const prompt = buildWorldSectionPrompt('practice');
        expect(prompt).toMatch(/Source block/);
        expect(prompt).toMatch(/artist's own words/i);
        expect(prompt).toMatch(/owns the subject/i);
        expect(prompt).toMatch(/copied verbatim/i);
    });

    it('forbids inventing themes the artist did not write about', () => {
        const prompt = buildWorldSectionPrompt('practice');
        expect(prompt).toMatch(/Never add themes/i);
        expect(prompt).toMatch(/memory, identity, isolation/i);
        expect(prompt).toMatch(/keep that character and stay brief/i);
    });

    it('states how each field is displayed and how long it may be', () => {
        expect(buildWorldSectionPrompt('practice')).toMatch(/under the artist name/i);
        expect(buildWorldSectionPrompt('practice')).toContain('ONE sentence');
        expect(buildWorldSectionPrompt('vision')).toMatch(/displayed large/i);
        expect(buildWorldSectionPrompt('vision')).toContain('at most 10 words');
        expect(buildWorldSectionPrompt('context')).toMatch(/three short lines/i);
    });

    it('asks for an exact line count on array sections', () => {
        expect(buildWorldSectionPrompt('vision')).toContain('exactly 4 lines');
        expect(buildWorldSectionPrompt('context')).toContain('exactly 3 lines');
        expect(buildWorldSectionPrompt('context')).toContain('NONE');
    });

    it('asks for blank-line separated paragraphs on paragraph sections', () => {
        expect(buildWorldSectionPrompt('perspective')).toContain('single blank line');
        expect(buildWorldSectionPrompt('constructing')).toContain('single blank line');
    });

    it('carries a compact context block only when there is one', () => {
        expect(buildWorldSectionPrompt('practice')).not.toContain(
            'ARTIST CONTEXT (stored profile facts',
        );
        const withContext = buildWorldSectionPrompt('practice', {
            context: { name: 'Ada', location: 'Kanazawa' },
        });
        expect(withContext).toContain('ARTIST CONTEXT (stored profile facts');
        expect(withContext).toContain('"name":"Ada"');
        expect(withContext).toContain('"location":"Kanazawa"');
        expect(withContext).toMatch(/never print this JSON/i);
    });

    it('covers every editor section and rejects unknown ones', () => {
        for (const field of WORLD_SECTION_FIELD_KEYS) {
            expect(buildWorldSectionPrompt(field).length).toBeGreaterThan(400);
        }
        expect(() => buildWorldSectionPrompt('nope')).toThrow(/Unknown story section/);
    });
});

describe('formatArtistContext', () => {
    it('drops empty values and serialises the rest as compact JSON', () => {
        expect(formatArtistContext({ name: 'Ada', discipline: '', location: null })).toBe(
            '{"name":"Ada"}',
        );
        expect(formatArtistContext({ name: 'Ada', exhibitions: ['', 'A show'] })).toBe(
            '{"name":"Ada","exhibitions":["A show"]}',
        );
        expect(formatArtistContext({})).toBe('');
        expect(formatArtistContext('   ')).toBe('');
    });

    it('keeps the block far smaller than the artist’s own words', () => {
        const big = formatArtistContext({
            name: 'Ada',
            exhibitions: ['x'.repeat(5000)],
        });
        expect(big.length).toBeLessThanOrEqual(ARTIST_CONTEXT_MAX_CHARS);
        const text = formatArtistContext('y'.repeat(5000));
        expect(text.length).toBeLessThanOrEqual(ARTIST_CONTEXT_MAX_CHARS);
    });
});

describe('buildStorySectionContext', () => {
    it('sends stored facts only — never bio prose or previous world copy', () => {
        const ctx = JSON.parse(
            buildStorySectionContext({
                locales: {
                    en: {
                        name: 'Test User',
                        discipline: 'Painting',
                        location: { city: 'Berlin', country: 'Germany' },
                        bio: 'A long bio that used to hijack the rewrite.',
                        world: { practice: 'Old AI copy about memory and isolation.' },
                        programs: ['Residency 2024'],
                        events: { past: { title: 'Group show' } },
                    },
                },
            }),
        );
        expect(ctx.name).toBe('Test User');
        expect(ctx.discipline).toBe('Painting');
        expect(ctx.location).toBe('Berlin, Germany');
        expect(ctx.exhibitions).toEqual(['Group show', 'Residency 2024']);
        expect(JSON.stringify(ctx)).not.toMatch(/hijack|memory and isolation/);
    });

    it('returns an empty string when there are no facts at all', () => {
        expect(buildStorySectionContext({ locales: { en: {} } })).toBe('');
        expect(buildStorySectionContext(undefined)).toBe('');
    });
});

describe('parseWorldSectionReply', () => {
    it('unwraps fenced and labelled scalar replies', () => {
        expect(parseWorldSectionReply('practice', '```\nPractice: Works in clay.\n```')).toBe(
            'Works in clay.',
        );
        expect(parseWorldSectionReply('quote', '"A single quiet line"')).toBe(
            'A single quiet line',
        );
        expect(parseWorldSectionReply('quote', '“引用”')).toBe('引用');
    });

    it('collapses multi-line scalar replies to one line', () => {
        expect(parseWorldSectionReply('practice', 'Line one\nline two')).toBe('Line one line two');
    });

    it('splits paragraphs on blank lines and caps the count', () => {
        const value = parseWorldSectionReply(
            'perspective',
            'First thought.\n\nSecond thought.\n\nThird thought.',
        );
        expect(value).toEqual(['First thought.', 'Second thought.']);
    });

    it('keeps NONE slots as empty strings so context order is stable', () => {
        expect(
            parseWorldSectionReply('context', 'Based in Santiago\nCeramics, installation\nNONE'),
        ).toEqual(['Based in Santiago', 'Ceramics, installation', '']);
    });

    it('pads short vision replies to four lines and strips bullets', () => {
        expect(parseWorldSectionReply('vision', '- Slow\n- Material\n')).toEqual([
            'Slow',
            'Material',
            '',
            '',
        ]);
    });

    it('rejects empty and LLM-failure replies', () => {
        expect(() => parseWorldSectionReply('practice', '   ')).toThrow(/empty suggestion/);
        expect(() => parseWorldSectionReply('practice', LLM_GARBAGE)).toThrow(
            /could not write this section/,
        );
        expect(() => parseWorldSectionReply('vision', 'NONE\nNONE\nNONE\nNONE')).toThrow(
            /empty suggestion/,
        );
    });

    it('never turns our own failure copy into a suggestion', () => {
        expect(() =>
            parseWorldSectionReply(
                'practice',
                'AI suggestions need an active membership. Renew your membership, then press ✦ again.',
            ),
        ).toThrow(/error message instead of a suggestion/);
        expect(() =>
            parseWorldSectionReply('practice', 'Active membership required for world generation'),
        ).toThrow(/error message instead of a suggestion/);
    });
});

describe('translateWorldSectionValue', () => {
    it('translates each array unit and preserves empty slots', async () => {
        const translate = async (s) => `JA:${s}`;
        await expect(
            translateWorldSectionValue(['Based in Santiago', ''], translate),
        ).resolves.toEqual(['JA:Based in Santiago', '']);
    });

    it('translates scalars and needs a translate function', async () => {
        await expect(
            translateWorldSectionValue('Works', async (s) => s.toUpperCase()),
        ).resolves.toBe('WORKS');
        await expect(translateWorldSectionValue('Works', undefined)).rejects.toThrow(
            /Translation is not available/,
        );
    });
});

describe('suggestWorldSectionValue', () => {
    it('sends the artist’s own words as the Source the model must rewrite', async () => {
        const calls = [];
        const value = await suggestWorldSectionValue('practice', {
            artistWords: 'I love art, but I love food more.',
            context: { name: 'Test User' },
            reinterpret: async (prompt, source, tag) => {
                calls.push({ prompt, source, tag });
                return 'Test User works between art and food.';
            },
        });
        expect(value).toBe('Test User works between art and food.');
        expect(calls).toHaveLength(1);
        expect(calls[0].tag).toBe('en');
        /* Source = the words to rewrite (backend framing), NOT a profile JSON blob. */
        expect(calls[0].source).toBe('I love art, but I love food more.');
        expect(calls[0].source.startsWith('{')).toBe(false);
        expect(calls[0].prompt).toContain('"Practice"');
        expect(calls[0].prompt).toContain('"name":"Test User"');
    });

    it('does not need a bio or discipline — the artist’s words are enough', async () => {
        const value = await suggestWorldSectionValue('practice', {
            artistWords: 'I love art, but I love food more.',
            reinterpret: async () => 'Test User works between art and food.',
        });
        expect(value).toBe('Test User works between art and food.');
    });

    it('asks for the artist’s own words before calling the LLM', async () => {
        let called = false;
        await expect(
            suggestWorldSectionValue('practice', {
                artistWords: '   ',
                context: { name: 'Ada' },
                reinterpret: async () => {
                    called = true;
                    return 'x';
                },
            }),
        ).rejects.toThrow(WORLD_SECTION_NEEDS_ARTIST_WORDS);
        expect(called).toBe(false);
    });

    it('translates to Japanese when asked', async () => {
        const value = await suggestWorldSectionValue('vision', {
            artistWords: 'Own vision copy',
            locale: 'ja',
            reinterpret: async () => 'One\nTwo\nThree\nFour',
            translate: async (s) => `JA ${s}`,
        });
        expect(value).toEqual(['JA One', 'JA Two', 'JA Three', 'JA Four']);
    });

    it('needs a reinterpret function and rejects unknown sections', async () => {
        await expect(
            suggestWorldSectionValue('practice', { artistWords: 'Own words' }),
        ).rejects.toThrow(/not available right now/);
        await expect(
            suggestWorldSectionValue('nope', { artistWords: 'Own words' }),
        ).rejects.toThrow(/Unknown story section/);
    });
});

describe('WORLD_SECTION_SPECS', () => {
    it('describes every editor section', () => {
        for (const field of WORLD_SECTION_FIELD_KEYS) {
            const spec = WORLD_SECTION_SPECS[field];
            expect(spec.label).toBeTruthy();
            expect(['text', 'paragraphs', 'lines']).toContain(spec.kind);
        }
    });
});
