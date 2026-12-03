import { describe, it, expect } from 'vitest';
import {
    applyStorySaveToLocales,
    setWorldNewFieldForLocale,
    stripStorySuggestErrorBlock,
    stripStorySuggestErrorCopy,
    worldNewBlockHasContent,
} from './memberStorySave.js';

const LLM_GARBAGE = "I don't see any source text provided for translation.";
const MEMBERSHIP_ERROR =
    'AI suggestions need an active membership. Renew your membership, then press ✦ again.';

describe('stripStorySuggestErrorCopy', () => {
    it('drops our failure sentences from scalars and array units', () => {
        expect(stripStorySuggestErrorCopy(MEMBERSHIP_ERROR)).toBe('');
        expect(stripStorySuggestErrorCopy('Active membership required for world generation')).toBe('');
        expect(stripStorySuggestErrorCopy(['Real line', MEMBERSHIP_ERROR])).toEqual(['Real line']);
    });

    it('leaves real profile copy alone, even when it mentions membership', () => {
        const words = 'My practice looks at membership and belonging in coastal towns.';
        expect(stripStorySuggestErrorCopy(words)).toBe(words);
        expect(stripStorySuggestErrorCopy(['Own vision one'])).toEqual(['Own vision one']);
    });

    it('cleans a whole world block', () => {
        expect(
            stripStorySuggestErrorBlock({
                practice: MEMBERSHIP_ERROR,
                quote: 'Own quote',
                vision: [MEMBERSHIP_ERROR, 'Own vision'],
            }),
        ).toEqual({ quote: 'Own quote', vision: ['Own vision'] });
        expect(stripStorySuggestErrorBlock(null)).toEqual({});
    });
});

describe('worldNewBlockHasContent', () => {
    it('accepts strings and non-empty arrays', () => {
        expect(worldNewBlockHasContent({ practice: 'Works in clay' })).toBe(true);
        expect(worldNewBlockHasContent({ vision: ['One', 'Two'] })).toBe(true);
        expect(worldNewBlockHasContent({ perspective: ['', ''] })).toBe(false);
        expect(worldNewBlockHasContent({ quote: '   ' })).toBe(false);
        expect(worldNewBlockHasContent({})).toBe(false);
        expect(worldNewBlockHasContent(null)).toBe(false);
    });
});

describe('applyStorySaveToLocales', () => {
    const prev = {
        en: { bio: 'EN bio', world: { practice: 'own en' }, worldNew: { practice: 'AI en' } },
        ja: { bio: 'JA bio', world: { practice: 'own ja' }, worldNew: { practice: 'AI ja' } },
        publicWorldSource: 'newWorld',
    };

    it('writes the AI column for the language being edited', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: { worldNew: { practice: 'Edited AI en', quote: 'Line' } },
        });
        expect(out.en.worldNew).toEqual({ practice: 'Edited AI en', quote: 'Line' });
    });

    it('keeps the other language AI copy untouched', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: { worldNew: { practice: 'Edited AI en' } },
        });
        expect(out.ja.worldNew).toEqual({ practice: 'AI ja' });
    });

    it('writes JA when JA is the active language', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'ja',
            story: { worldNew: { practice: '編集した AI' } },
        });
        expect(out.ja.worldNew).toEqual({ practice: '編集した AI' });
        expect(out.en.worldNew).toEqual({ practice: 'AI en' });
    });

    it('drops worldNew for the active language when the AI column is cleared', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: { worldNew: { practice: '', quote: '', vision: [] } },
        });
        expect(out.en.worldNew).toBeUndefined();
        expect(out.ja.worldNew).toEqual({ practice: 'AI ja' });
    });

    it('never copies AI copy into world and never drops world', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: { worldNew: { practice: 'Edited AI en' } },
        });
        expect(out.en.world).toEqual({ practice: 'own en' });
        expect(out.ja.world).toEqual({ practice: 'own ja' });
    });

    it('drops suggestion-error copy from the AI column on save', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: { worldNew: { practice: MEMBERSHIP_ERROR, quote: 'Real AI quote' } },
        });
        expect(out.en.worldNew).toEqual({ quote: 'Real AI quote' });
        expect(out.en.world).toEqual({ practice: 'own en' });
    });

    it('heals stored suggestion-error copy when only picks are saved', () => {
        const polluted = {
            en: { world: { practice: 'own en' }, worldNew: { practice: MEMBERSHIP_ERROR } },
            ja: { world: { practice: 'own ja' } },
        };
        const out = JSON.parse(JSON.stringify(polluted));
        applyStorySaveToLocales(out, polluted, { active: 'en', story: {} });
        expect(out.en.worldNew).toBeUndefined();
        expect(out.en.world).toEqual({ practice: 'own en' });
    });

    it('stores the per-section publish choice once', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: {
                worldNew: { practice: 'AI' },
                worldSourceByField: { practice: 'world', vision: 'newWorld', bogus: 'world' },
            },
        });
        expect(out.worldSourceByField).toEqual({ practice: 'world', vision: 'newWorld' });
        expect(out.en.worldSourceByField).toBeUndefined();
    });

    it('leaves the stored choice alone when the editor sends none', () => {
        const withPicks = {
            ...JSON.parse(JSON.stringify(prev)),
            worldSourceByField: { practice: 'world' },
        };
        const out = JSON.parse(JSON.stringify(withPicks));
        applyStorySaveToLocales(out, withPicks, { active: 'en', story: {} });
        expect(out.worldSourceByField).toEqual({ practice: 'world' });
    });

    it('leaves legacy publicWorldSource as-is', () => {
        const out = JSON.parse(JSON.stringify(prev));
        applyStorySaveToLocales(out, prev, {
            active: 'en',
            story: { worldNew: { practice: 'AI' }, worldSourceByField: { practice: 'newWorld' } },
        });
        expect(out.publicWorldSource).toBe('newWorld');
    });

    it('is safe for missing story options', () => {
        const out = JSON.parse(JSON.stringify(prev));
        expect(applyStorySaveToLocales(out, prev)).toBe(out);
        expect(out.en.worldNew).toEqual({ practice: 'AI en' });
    });

    it('handles locales without blocks', () => {
        const out = {};
        applyStorySaveToLocales(out, null, {
            active: 'en',
            story: { worldNew: { practice: LLM_GARBAGE } },
        });
        expect(out.en.worldNew).toBeUndefined();
        expect(out.ja).toEqual({});
    });
});

describe('setWorldNewFieldForLocale', () => {
    const locales = {
        en: { bio: 'EN bio', world: { practice: 'own en' }, worldNew: { quote: 'AI quote' } },
        ja: { bio: 'JA bio' },
        worldSourceByField: { practice: 'world' },
    };

    it('adds one section to the edited language without touching the other', () => {
        const out = setWorldNewFieldForLocale(locales, 'en', 'practice', 'Fresh AI practice');
        expect(out.en.worldNew).toEqual({ quote: 'AI quote', practice: 'Fresh AI practice' });
        expect(out.ja).toEqual({ bio: 'JA bio' });
        expect(out.worldSourceByField).toEqual({ practice: 'world' });
        expect(out.en.world).toEqual({ practice: 'own en' });
    });

    it('keeps array sections as arrays', () => {
        const out = setWorldNewFieldForLocale(locales, 'en', 'vision', ['One', 'Two']);
        expect(out.en.worldNew.vision).toEqual(['One', 'Two']);
    });

    it('does not mutate the snapshot it is given', () => {
        setWorldNewFieldForLocale(locales, 'en', 'context', ['Kanazawa']);
        expect(locales.en.worldNew).toEqual({ quote: 'AI quote' });
    });

    it('writes to ja when ja is the active language', () => {
        const out = setWorldNewFieldForLocale(locales, 'ja', 'practice', 'AI ja');
        expect(out.ja.worldNew).toEqual({ practice: 'AI ja' });
        expect(out.en.worldNew).toEqual({ quote: 'AI quote' });
    });

    it('removes a section when the new value is unusable', () => {
        const out = setWorldNewFieldForLocale(locales, 'en', 'quote', '   ');
        expect(out.en.worldNew).toBeUndefined();
    });

    it('ignores unknown section keys and missing snapshots', () => {
        expect(setWorldNewFieldForLocale(locales, 'en', 'bogus', 'x')).toBe(locales);
        expect(setWorldNewFieldForLocale(null, 'en', 'practice', 'x')).toBe(null);
    });

    it('never stores suggestion-error copy as the AI version', () => {
        const out = setWorldNewFieldForLocale(locales, 'en', 'practice', MEMBERSHIP_ERROR);
        expect(out.en.worldNew).toEqual({ quote: 'AI quote' });
        const arr = setWorldNewFieldForLocale(locales, 'en', 'vision', [MEMBERSHIP_ERROR]);
        expect(arr.en.worldNew).toEqual({ quote: 'AI quote' });
    });

    it('never touches the artist’s own words when an AI section is written', () => {
        const out = setWorldNewFieldForLocale(locales, 'en', 'practice', 'Fresh AI practice');
        expect(out.en.world).toEqual({ practice: 'own en' });
        expect(out.ja.world).toBeUndefined();
    });
});
