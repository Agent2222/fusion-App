import { describe, expect, it } from 'vitest';
import {
    buildProgramRunSidebarDateLines,
    formatProgramRunDateRangeLine,
} from './programSidebarRunDates.js';

describe('formatProgramRunDateRangeLine', () => {
    it('joins a normal start/end pair', () => {
        expect(formatProgramRunDateRangeLine('October 10', '15')).toBe('October 10 - 15');
    });

    it('collapses placeholder runs so new programs do not read "TBA - TBA"', () => {
        expect(formatProgramRunDateRangeLine('TBA', 'TBA')).toBe('TBA');
        expect(formatProgramRunDateRangeLine('TBA', '')).toBe('TBA');
        expect(formatProgramRunDateRangeLine('', 'TBA')).toBe('TBA');
    });

    it('returns an empty string when both dates are missing', () => {
        expect(formatProgramRunDateRangeLine(undefined, null)).toBe('');
    });
});

describe('buildProgramRunSidebarDateLines', () => {
    it('passes TBA through for the detail sidebar', () => {
        expect(buildProgramRunSidebarDateLines({ startDate: 'TBA', endDate: 'TBA', year: '2027' }, 'en')).toEqual({
            start: 'TBA',
            end: 'TBA',
        });
        expect(buildProgramRunSidebarDateLines({ startDate: 'TBA', endDate: 'TBA', year: '2027' }, 'ja')).toEqual({
            start: 'TBA',
            end: 'TBA',
        });
    });

    it('appends the year to month-day dates', () => {
        expect(buildProgramRunSidebarDateLines({ startDate: 'October 10', endDate: '15', year: '2026' }, 'en')).toEqual({
            start: 'October 10, 2026',
            end: 'October 15, 2026',
        });
    });
});
