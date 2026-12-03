import { describe, expect, it } from 'vitest';
import {
    extractCanisterReason,
    formatStorySuggestError,
    isStorySuggestErrorCopy,
    STORY_SUGGEST_ERROR_COPY,
    storySuggestErrorDetail,
} from './memberStorySuggestError.js';

/** Shape of a real IC update rejection when the canister traps. */
const IC_REJECTION = [
    'Call failed:',
    '  The replica returned a rejection error:',
    '    Request ID: 0x8f2c1d9a7b6e5f40312233445566778899aabbccddeeff00',
    '    Reject code: 5',
    '    Reject text: Canister called `ic0.trap` with message: Active membership required for world generation.',
    '    Error code: IC0503',
].join('\n');

describe('extractCanisterReason', () => {
    it('pulls the trap message out of a long IC rejection', () => {
        expect(extractCanisterReason(IC_REJECTION)).toBe(
            'Active membership required for world generation',
        );
    });

    it('falls back to Reject text and strips surrounding quotes', () => {
        const raw = 'Call failed:\n  Reject text: "Linked artist not found for caller"\n  Error code: IC0503';
        expect(extractCanisterReason(raw)).toBe('Linked artist not found for caller');
    });

    it('returns an empty string when there is no reason to extract', () => {
        expect(extractCanisterReason('')).toBe('');
        expect(extractCanisterReason('Reject code: 5')).toBe('');
    });
});

describe('storySuggestErrorDetail', () => {
    it('keeps the full raw text, including agent noise', () => {
        expect(storySuggestErrorDetail(new Error(IC_REJECTION))).toContain('Request ID:');
    });

    it('survives non-Error throwables', () => {
        expect(storySuggestErrorDetail('plain string')).toBe('plain string');
        expect(storySuggestErrorDetail(null)).toBe('');
    });
});

describe('formatStorySuggestError', () => {
    it('no longer hides a membership refusal behind the generic connection line', () => {
        const message = formatStorySuggestError(new Error(IC_REJECTION));
        expect(message).toMatch(/active membership/i);
        expect(message).not.toMatch(/check your connection/i);
    });

    it('passes the "write your own words first" hint straight through', () => {
        const raw =
            'Write your own words in this section first — the ✦ suggestion rewrites what you typed.';
        expect(formatStorySuggestError(new Error(raw))).toBe(raw);
    });

    it('maps an unlinked artist account', () => {
        const raw = 'Call failed:\n  Reject text: No linked artist on account\n  Error code: IC0503';
        expect(formatStorySuggestError(new Error(raw))).toMatch(/isn’t linked to an artist profile/i);
    });

    it('maps an expired identity delegation', () => {
        const raw =
            'Call failed: Specified sender delegation has expired. Reject code: 4';
        expect(formatStorySuggestError(new Error(raw))).toMatch(/session expired/i);
    });

    it('maps the live-data guard', () => {
        const raw = 'Member world LLM requires Live data source (IC LLM runs on the backend canister).';
        expect(formatStorySuggestError(new Error(raw))).toMatch(/need Live data/i);
    });

    it('keeps the timeout hint instead of a generic failure', () => {
        const raw = 'The AI is taking longer than usual. Try that section again in a moment.';
        expect(formatStorySuggestError(new Error(raw))).toMatch(/taking longer than usual/i);
    });

    it('maps network failures', () => {
        expect(formatStorySuggestError(new Error('TypeError: Failed to fetch'))).toMatch(
            /couldn’t reach the AI service/i,
        );
    });

    it('shows an unrecognised canister reason instead of the generic line', () => {
        const raw = [
            'Call failed:',
            '  The replica returned a rejection error:',
            '    Request ID: 0xdeadbeef',
            '    Reject code: 5',
            '    Reject text: Canister called `ic0.trap` with message: queue full, retry later',
            '    Error code: IC0503',
        ].join('\n');
        const message = formatStorySuggestError(new Error(raw));
        expect(message).toBe('AI suggestion failed: queue full, retry later');
    });

    it('shows the first meaningful line of a long non-canister error', () => {
        const raw = `Something odd happened in the LLM worker ${'x'.repeat(300)}`;
        const message = formatStorySuggestError(new Error(raw));
        expect(message.startsWith('AI suggestion failed: ')).toBe(true);
        expect(message.length).toBeLessThanOrEqual(330);
    });

    it('keeps short app errors verbatim', () => {
        const raw = 'AI suggestions are not available right now.';
        expect(formatStorySuggestError(new Error(raw))).toMatch(/add a little more detail/i);
    });

    it('falls back to the generic line only when there is nothing at all', () => {
        expect(formatStorySuggestError(null)).toMatch(/couldn’t generate this section/i);
        expect(formatStorySuggestError(new Error(''))).toMatch(/couldn’t generate this section/i);
    });
});

describe('isStorySuggestErrorCopy', () => {
    it('recognises every sentence this module can render', () => {
        for (const copy of Object.values(STORY_SUGGEST_ERROR_COPY)) {
            expect(isStorySuggestErrorCopy(copy)).toBe(true);
        }
        expect(
            isStorySuggestErrorCopy(
                'AI suggestions need an active membership. Renew your membership, then press ✦ again.',
            ),
        ).toBe(true);
    });

    it('recognises a raw canister refusal and the wrapped rejection', () => {
        expect(isStorySuggestErrorCopy('Active membership required for world generation')).toBe(
            true,
        );
        expect(isStorySuggestErrorCopy(IC_REJECTION)).toBe(true);
    });

    it('leaves real profile copy alone', () => {
        expect(
            isStorySuggestErrorCopy('My practice looks at membership and belonging.'),
        ).toBe(false);
        expect(isStorySuggestErrorCopy('Maya Ito paints coastal light from Kanazawa.')).toBe(false);
        expect(isStorySuggestErrorCopy('')).toBe(false);
        expect(isStorySuggestErrorCopy(null)).toBe(false);
        expect(isStorySuggestErrorCopy(['Active membership required'])).toBe(false);
    });
});
