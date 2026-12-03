import { describe, expect, it } from 'vitest';
import {
    buildRepeatProgramDrawConfig,
    buildRepeatProgramLocales,
    buildRepeatProgramRecord,
    normalizeProgramRecordForRepeat,
    normalizeProgramRouteForCompare,
    parseProgramLocalesRoot,
    programYearFromLocalesRoot,
    repeatProgramBaseId,
    suggestRepeatProgramId,
    suggestRepeatProgramRoute,
    validateProgramRepeat,
} from './studioProgramRepeat.js';

/**
 * @param {Record<string, unknown>} overrides
 */
function makeLocales(overrides = {}) {
    const en = {
        id: 'fusionKaga',
        routeLink: '/program/kaga-ishikawa',
        year: '2026',
        startDate: 'October 10, 2026',
        endDate: 'October 15, 2026',
        totalSlots: 24,
        availableSlots: 2,
        acceptingApplications: true,
        imageSrc: '/uploads/programs/2026/cover.jpg',
        focus: 'Japan Artist Residency',
        programPage: {
            headline: 'Fusion Kaga - Fall 2026 Cohort',
            confirmedArtists: ['KAMAUU', 'Bria Whitney'],
            totalSlots: 24,
            availableSlots: 2,
            description: 'Apply or read more: https://example.com/2026/kaga',
            programDetails: {
                keyDates: [
                    { date: 'July 5, 2026', description: 'Application Deadline' },
                    { sectionTitle: 'Arrival', date: '' },
                    { date: 'August 20', description: 'Orientation — Studio Setup' },
                ],
            },
            applicationForm: {
                applicationDeadlineIso: '2026-09-05',
                applicationDeadlineDisplay: 'September 5, 2026',
                depositAmountDisplay: '$1,000 USD',
            },
            fadeGalleryImages: ['/uploads/programs/2026/gallery-a.jpg'],
        },
    };
    const ja = {
        id: 'fusionKaga',
        routeLink: '/program/kaga-ishikawa',
        year: '2026',
        startDate: '2026年10月10日',
        endDate: '2026年10月15日',
        totalSlots: 24,
        availableSlots: 2,
        acceptingApplications: true,
        programPage: {
            headline: 'Fusion Kaga - 2026年秋コホート',
            confirmedArtists: ['KAMAUU'],
            programDetails: {
                keyDates: [{ date: '7月5日', description: '応募締切' }],
            },
            applicationForm: { applicationDeadlineIso: '2026-09-05', applicationDeadlineDisplay: '2026年9月5日' },
        },
    };
    return {
        en,
        ja,
        finance: { partner1Cents: 100000, partner2Cents: 50000, partner3Cents: 0 },
        draw: { closed: true },
        ...overrides,
    };
}

describe('repeatProgramBaseId / suggestRepeatProgramId', () => {
    it('strips trailing season and year tokens', () => {
        expect(repeatProgramBaseId('fusionKagaFall2026')).toBe('fusionKaga');
        expect(repeatProgramBaseId('fusionKaga')).toBe('fusionKaga');
        expect(repeatProgramBaseId('fusion-kaga-2026')).toBe('fusionKaga');
        expect(repeatProgramBaseId('FusionKagaSpring2025')).toBe('fusionKaga');
    });

    it('builds a new lowerCamel id from source + season + year', () => {
        expect(suggestRepeatProgramId({ sourceId: 'fusionKaga', season: 'Fall', year: '2027' })).toBe(
            'fusionKagaFall2027',
        );
        expect(
            suggestRepeatProgramId({ sourceId: 'fusionKagaFall2026', season: 'Fall', year: '2027' }),
        ).toBe('fusionKagaFall2027');
        expect(suggestRepeatProgramId({ sourceId: 'fusionKaga', season: 'None', year: 2028 })).toBe(
            'fusionKaga2028',
        );
    });

    it('falls back to a usable base when the source id is empty', () => {
        expect(suggestRepeatProgramId({ sourceId: '', season: 'Fall', year: '2027' })).toBe(
            'programFall2027',
        );
    });
});

describe('normalizeProgramRouteForCompare', () => {
    it('normalizes programs/private/absolute/trailing slash forms', () => {
        expect(normalizeProgramRouteForCompare('/program/kaga-ishikawa')).toBe('/program/kaga-ishikawa');
        expect(normalizeProgramRouteForCompare('/programs/kaga-ishikawa/')).toBe('/program/kaga-ishikawa');
        expect(normalizeProgramRouteForCompare('/program/private/kaga-ishikawa')).toBe(
            '/program/kaga-ishikawa',
        );
        expect(
            normalizeProgramRouteForCompare('https://fusion.example/program/kaga-ishikawa?x=1#top'),
        ).toBe('/program/kaga-ishikawa');
        expect(normalizeProgramRouteForCompare('program/kaga-ishikawa')).toBe('/program/kaga-ishikawa');
        expect(normalizeProgramRouteForCompare('')).toBe('');
    });
});

describe('suggestRepeatProgramRoute', () => {
    it('appends season + year to a slug that has neither', () => {
        expect(
            suggestRepeatProgramRoute({
                sourceRoute: '/program/kaga-ishikawa',
                season: 'Fall',
                year: '2027',
            }),
        ).toBe('/program/kaga-ishikawa-fall-2027');
    });

    it('replaces an existing season + year suffix instead of stacking it', () => {
        expect(
            suggestRepeatProgramRoute({
                sourceRoute: '/programs/kaga-ishikawa-fall-2026/',
                season: 'Spring',
                year: '2028',
            }),
        ).toBe('/program/kaga-ishikawa-spring-2028');
    });

    it('omits the season when "None" is chosen and falls back to focus', () => {
        expect(
            suggestRepeatProgramRoute({
                sourceId: 'fusionKaga',
                focus: 'Japan Artist Residency',
                season: 'None',
                year: '2027',
            }),
        ).toBe('/program/japan-artist-residency-2027');
    });
});

describe('validateProgramRepeat', () => {
    const existing = [
        { id: 'fusionKaga', routeLink: '/program/kaga-ishikawa' },
        { id: 'fusionTokyo', routeLink: '/programs/tokyo-2026' },
    ];

    it('accepts a new id + route', () => {
        const out = validateProgramRepeat({
            existingPrograms: existing,
            sourceId: 'fusionKaga',
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            year: '2027',
        });
        expect(out).toEqual({ ok: true, errors: [], warnings: [] });
    });

    it('rejects reusing the source id', () => {
        const out = validateProgramRepeat({
            existingPrograms: existing,
            sourceId: 'fusionKaga',
            newId: 'FusionKaga',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            year: '2027',
        });
        expect(out.ok).toBe(false);
        expect(out.errors.join(' ')).toMatch(/must differ from the source program/i);
    });

    it('rejects duplicate ids and routes case-insensitively (incl. /programs/ forms)', () => {
        const dupId = validateProgramRepeat({
            existingPrograms: existing,
            sourceId: 'fusionKaga',
            newId: 'fusiontokyo',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            year: '2027',
        });
        expect(dupId.errors).toContain('Program ID "fusiontokyo" already exists.');

        const dupRoute = validateProgramRepeat({
            existingPrograms: existing,
            sourceId: 'fusionKaga',
            newId: 'fusionTokyoFall2027',
            newRouteLink: '/program/TOKYO-2026/',
            year: '2027',
        });
        expect(dupRoute.errors.join(' ')).toMatch(/already used by program "fusionTokyo"/);
    });

    it('rejects bad ids, routes and years', () => {
        const out = validateProgramRepeat({
            existingPrograms: existing,
            sourceId: 'fusionKaga',
            newId: 'fusion kaga/2027',
            newRouteLink: '/about',
            year: '27',
        });
        expect(out.ok).toBe(false);
        expect(out.errors).toHaveLength(3);
    });

    it('warns when the route year disagrees with the program year', () => {
        const out = validateProgramRepeat({
            existingPrograms: existing,
            sourceId: 'fusionKaga',
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2026',
            year: '2027',
        });
        expect(out.warnings).toEqual(['Route mentions 2026, but the program year is 2027.']);
    });
});


describe('normalizeProgramRecordForRepeat', () => {
    it('wraps test-mode root card fields into localesJson', () => {
        const row = {
            id: 'fusionKaga',
            routeLink: '/program/kaga-ishikawa',
            focus: 'Japan Artist Residency',
            year: '2026',
            totalSlots: 24,
            _source: 'test',
        };
        const rec = normalizeProgramRecordForRepeat(row);
        expect(rec).not.toBeNull();
        expect(rec.id).toBe('fusionKaga');
        const root = parseProgramLocalesRoot(rec.localesJson);
        expect(root.en.focus).toBe('Japan Artist Residency');
        expect(root.en.totalSlots).toBe(24);
        expect(root.en).not.toHaveProperty('_source');
        expect(root.ja).toEqual({});
    });

    it('prefers parsed cards when the row has no localesJson', () => {
        const rec = normalizeProgramRecordForRepeat({
            id: 'fusionKaga',
            routeLink: '/program/kaga-ishikawa',
            enCard: { focus: 'EN' },
            jaCard: { focus: 'JA' },
            localesJson: '{}',
        });
        const root = parseProgramLocalesRoot(rec.localesJson);
        expect(root.en.focus).toBe('EN');
        expect(root.ja.focus).toBe('JA');
    });

    it('keeps a live localesJson payload and normalized scalars', () => {
        const localesJson = JSON.stringify(makeLocales());
        const rec = normalizeProgramRecordForRepeat({
            id: 'fusionKaga',
            routeLink: '/program/kaga-ishikawa',
            featuredOrder: 3,
            visibility: 'public',
            studioStatus: 'open',
            depositAmountDisplay: '$1,000 USD',
            localesJson,
            _raw: { id: 'fusionKaga' },
        });
        expect(rec).toMatchObject({
            id: 'fusionKaga',
            featuredOrder: 3,
            visibility: 'public',
            studioStatus: 'open',
            depositAmountDisplay: '$1,000 USD',
            localesJson,
        });
    });

    it('returns null without an id', () => {
        expect(normalizeProgramRecordForRepeat(null)).toBeNull();
        expect(normalizeProgramRecordForRepeat({ id: '  ' })).toBeNull();
    });
});

describe('programYearFromLocalesRoot', () => {
    it('reads the EN card year, else the date year', () => {
        expect(programYearFromLocalesRoot(makeLocales())).toBe('2026');
        expect(programYearFromLocalesRoot({ en: { startDate: 'October 10, 2029' } })).toBe('2029');
        expect(programYearFromLocalesRoot({})).toBe('');
    });
});


describe('buildRepeatProgramLocales', () => {
    const build = (opts = {}) =>
        buildRepeatProgramLocales({
            localesJson: JSON.stringify(makeLocales()),
            oldYear: '2026',
            newYear: '2027',
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            studioStatus: 'open',
            ...opts,
        });

    it('sets run dates, key dates and the application deadline to TBA', () => {
        const out = build();
        const root = parseProgramLocalesRoot(out.localesJson);
        const en = root.en;
        const ja = root.ja;

        expect(en.startDate).toBe('TBA');
        expect(en.endDate).toBe('TBA');
        expect(ja.startDate).toBe('TBA');
        expect(ja.endDate).toBe('TBA');

        const keyDates = en.programPage.programDetails.keyDates;
        expect(keyDates.map((d) => d.date)).toEqual(['TBA', '', 'TBA']);
        expect(keyDates[0].description).toBe('Application Deadline');
        expect(keyDates[1].sectionTitle).toBe('Arrival');
        expect(keyDates[2].description).toBe('Orientation — Studio Setup');
        expect(ja.programPage.programDetails.keyDates[0].date).toBe('TBA');

        expect(en.programPage.applicationForm.applicationDeadlineIso).toBe('');
        expect(en.programPage.applicationForm.applicationDeadlineDisplay).toBe('TBA');
        expect(ja.programPage.applicationForm.applicationDeadlineDisplay).toBe('TBA');

        expect(out.keyDateCount).toBe(3);
    });

    it('rewrites id, route and numeric year inside both locale cards', () => {
        const root = parseProgramLocalesRoot(build().localesJson);
        for (const loc of [root.en, root.ja]) {
            expect(loc.id).toBe('fusionKagaFall2027');
            expect(loc.routeLink).toBe('/program/kaga-ishikawa-fall-2027');
            expect(loc.year).toBe('2027');
        }
    });

    it('clears the artist cohort and refills capacity for the new cycle', () => {
        const out = build();
        const root = parseProgramLocalesRoot(out.localesJson);
        expect(root.en.programPage.confirmedArtists).toEqual([]);
        expect(root.ja.programPage.confirmedArtists).toEqual([]);
        expect(out.clearedConfirmedArtists).toBe(2);
        expect(root.en.availableSlots).toBe(24);
        expect(root.en.programPage.availableSlots).toBe(24);
        expect(root.en.acceptingApplications).toBe(true);
    });

    it('derives acceptingApplications from studioStatus and reopens the draw', () => {
        const root = parseProgramLocalesRoot(build({ studioStatus: 'full' }).localesJson);
        expect(root.en.acceptingApplications).toBe(false);
        expect(root.draw).toEqual({ closed: false });
    });

    it('keeps finance partner defaults and editorial copy (year references advanced)', () => {
        const out = build();
        const root = parseProgramLocalesRoot(out.localesJson);
        expect(root.finance).toEqual({
            partner1Cents: 100000,
            partner2Cents: 50000,
            partner3Cents: 0,
        });
        expect(root.en.programPage.headline).toBe('Fusion Kaga - Fall 2027 Cohort');
        expect(root.ja.programPage.headline).toBe('Fusion Kaga - 2027年秋コホート');
        expect(out.replacedYearCount).toBe(2);
    });

    it('never rewrites years inside media URLs, gallery lists or link strings', () => {
        const root = parseProgramLocalesRoot(build().localesJson);
        expect(root.en.imageSrc).toBe('/uploads/programs/2026/cover.jpg');
        expect(root.en.programPage.fadeGalleryImages).toEqual(['/uploads/programs/2026/gallery-a.jpg']);
        expect(root.en.programPage.description).toBe(
            'Apply or read more: https://example.com/2026/kaga',
        );
    });

    it('can skip free-text year rewriting', () => {
        const out = build({ replaceYearInCopy: false });
        const root = parseProgramLocalesRoot(out.localesJson);
        expect(out.replacedYearCount).toBe(0);
        expect(root.en.programPage.headline).toBe('Fusion Kaga - Fall 2026 Cohort');
    });

    it('creates an EN card when the source only has a JA card', () => {
        const out = buildRepeatProgramLocales({
            localesJson: { ja: { totalSlots: 12, year: '2026' } },
            oldYear: '2026',
            newYear: '2027',
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            studioStatus: 'open',
        });
        const root = parseProgramLocalesRoot(out.localesJson);
        expect(root.en).toMatchObject({
            id: 'fusionKagaFall2027',
            year: '2027',
            startDate: 'TBA',
            endDate: 'TBA',
            availableSlots: 0,
        });
        expect(root.ja.availableSlots).toBe(12);
    });

    it('does not mutate the source locales and does not invent draw settings', () => {
        const source = makeLocales();
        buildRepeatProgramLocales({
            localesJson: source,
            oldYear: '2026',
            newYear: '2027',
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            studioStatus: 'open',
        });
        expect(source.en.startDate).toBe('October 10, 2026');
        expect(source.en.programPage.confirmedArtists).toEqual(['KAMAUU', 'Bria Whitney']);
        expect(source.en.programPage.headline).toBe('Fusion Kaga - Fall 2026 Cohort');

        const noDraw = { en: { totalSlots: 10 }, ja: {} };
        const out = buildRepeatProgramLocales({
            localesJson: noDraw,
            newYear: '2027',
            newId: 'x',
            newRouteLink: '/program/x',
            studioStatus: 'open',
        });
        expect(parseProgramLocalesRoot(out.localesJson)).not.toHaveProperty('draw');
    });
});


describe('buildRepeatProgramRecord', () => {
    it('defaults to private + open and orders after the source', () => {
        const rec = buildRepeatProgramRecord({
            source: { featuredOrder: 2, depositAmountDisplay: '$1,000 USD' },
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            localesJson: '{"en":{}}',
            now: '2026-11-19T00:00:00.000Z',
        });
        expect(rec).toEqual({
            id: 'fusionKagaFall2027',
            routeLink: '/program/kaga-ishikawa-fall-2027',
            featuredOrder: 3,
            visibility: 'private',
            studioStatus: 'open',
            updatedAt: '2026-11-19T00:00:00.000Z',
            depositAmountDisplay: '$1,000 USD',
            localesJson: '{"en":{}}',
        });
    });

    it('honours explicit visibility, status and order (0 allowed)', () => {
        const rec = buildRepeatProgramRecord({
            source: { featuredOrder: 5 },
            newId: 'fusionKagaFall2027',
            newRouteLink: '/program/kaga-ishikawa-fall-2027',
            studioStatus: 'comingUp',
            visibility: 'public',
            featuredOrder: 0,
            localesJson: '{}',
        });
        expect(rec.featuredOrder).toBe(0);
        expect(rec.studioStatus).toBe('comingUp');
        expect(rec.visibility).toBe('public');
        expect(rec.depositAmountDisplay).toBe('');
        expect(rec.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
});

describe('buildRepeatProgramDrawConfig', () => {
    it('copies the source slot count but starts closed', () => {
        expect(
            buildRepeatProgramDrawConfig({ sourceDraw: { totalSlots: 250, active: true } }),
        ).toEqual({ active: false, totalSlots: 250 });
    });

    it('honours explicit values and falls back to the default slot count', () => {
        expect(buildRepeatProgramDrawConfig({ totalSlots: 40, active: true })).toEqual({
            active: true,
            totalSlots: 40,
        });
        expect(buildRepeatProgramDrawConfig({ sourceDraw: null, totalSlots: 0 })).toEqual({
            active: false,
            totalSlots: 100,
        });
    });
});

