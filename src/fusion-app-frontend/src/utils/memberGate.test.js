import { describe, expect, it } from 'vitest';
import {
    canViewMembersOnly,
    isMemberOnlyContent,
    memberOnlyIdsForKind,
    membersOnlyText,
    normalizeMemberOnlyIndex,
    resolveContentGate,
    videoFeatureGate,
} from './memberGate.js';

describe('normalizeMemberOnlyIndex', () => {
    it('defaults to empty lists so every legacy item stays public', () => {
        expect(normalizeMemberOnlyIndex(null)).toEqual({ videoIds: [], journalIds: [] });
        expect(normalizeMemberOnlyIndex({})).toEqual({ videoIds: [], journalIds: [] });
        expect(normalizeMemberOnlyIndex('nope')).toEqual({ videoIds: [], journalIds: [] });
    });

    it('trims ids, drops blanks and de-duplicates while keeping order', () => {
        const index = normalizeMemberOnlyIndex({
            videoIds: [' vid_b ', 'vid_a', '', null, 'vid_a'],
            journalIds: ['1'],
        });
        expect(index.videoIds).toEqual(['vid_b', 'vid_a']);
        expect(index.journalIds).toEqual(['1']);
    });

    it('accepts snake_case payloads from localStorage test stores', () => {
        expect(normalizeMemberOnlyIndex({ video_ids: ['a'], journal_ids: ['b'] })).toEqual({
            videoIds: ['a'],
            journalIds: ['b'],
        });
    });
});

describe('isMemberOnlyContent', () => {
    const index = { videoIds: ['vid_locked'], journalIds: ['entry_7'] };

    it('locks only ids present in the matching list', () => {
        expect(isMemberOnlyContent(index, 'video', 'vid_locked')).toBe(true);
        expect(isMemberOnlyContent(index, 'video', 'vid_public')).toBe(false);
        expect(isMemberOnlyContent(index, 'journal', 'entry_7')).toBe(true);
        expect(isMemberOnlyContent(index, 'journal', 'entry_1')).toBe(false);
    });

    it('ignores empty ids and unknown kinds', () => {
        expect(isMemberOnlyContent(index, 'video', '')).toBe(false);
        expect(isMemberOnlyContent(index, 'video', null)).toBe(false);
        expect(memberOnlyIdsForKind(index, 'journal')).toEqual(['entry_7']);
    });
});

describe('canViewMembersOnly', () => {
    it('allows subscribed and exempt callers only', () => {
        expect(canViewMembersOnly('ok')).toBe(true);
        expect(canViewMembersOnly('exempt')).toBe(true);
        expect(canViewMembersOnly('needsSubscription')).toBe(false);
        expect(canViewMembersOnly('noAccount')).toBe(false);
        expect(canViewMembersOnly('')).toBe(false);
        expect(canViewMembersOnly(null)).toBe(false);
    });
});

describe('resolveContentGate', () => {
    it('leaves unlocked content open for anonymous visitors (default off)', () => {
        expect(resolveContentGate({ memberOnly: false, access: 'noAccount' })).toEqual({
            requiresMembership: false,
            canView: true,
            locked: false,
            showBadge: false,
        });
        expect(resolveContentGate()).toEqual({
            requiresMembership: false,
            canView: true,
            locked: false,
            showBadge: false,
        });
    });

    it('shows a badge and blocks the body for locked content', () => {
        expect(resolveContentGate({ memberOnly: true, access: 'noAccount' })).toEqual({
            requiresMembership: true,
            canView: false,
            locked: true,
            showBadge: true,
        });
        expect(resolveContentGate({ memberOnly: true, access: 'needsSubscription' }).locked).toBe(true);
    });

    it('shows the badge but no lock for members', () => {
        const gate = resolveContentGate({ memberOnly: true, access: 'ok' });
        expect(gate.showBadge).toBe(true);
        expect(gate.locked).toBe(false);
        expect(gate.canView).toBe(true);
    });
});

describe('videoFeatureGate', () => {
    it('flags locked feature items from feature-item payloads', () => {
        expect(videoFeatureGate({ memberOnly: true }, false)).toEqual({ memberOnly: true, locked: true });
        expect(videoFeatureGate({ memberOnly: true }, true)).toEqual({ memberOnly: true, locked: false });
        expect(videoFeatureGate({}, false)).toEqual({ memberOnly: false, locked: false });
        expect(videoFeatureGate(null, false)).toEqual({ memberOnly: false, locked: false });
    });
});

describe('membersOnlyText', () => {
    it('returns localized badge and notice copy', () => {
        expect(membersOnlyText('badge', 'en')).toBe('Members only');
        expect(membersOnlyText('badge', 'ja')).toBe('メンバー限定');
        expect(membersOnlyText('missing', 'en')).toBe('');
    });
});
