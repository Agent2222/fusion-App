import { describe, expect, it } from 'vitest';
import {
    buildStudioAccountStatusPayload,
    normalizeStudioAccountStatus,
    studioAccountAdminWarning,
    studioAccountDisableBlockedReason,
    studioAccountIsDisabled,
    studioAccountStatusBadgeClass,
    studioAccountStatusLabel,
    studioAccountStatusTitle,
    studioAccountStatusToggleBusyLabel,
    studioAccountStatusToggleLabel,
    studioAccountStatusToggleTarget,
} from './studioAccountStatus.js';

const ACTIVE_ROW = { principal: 'aaaaa-aa', role: 'artist', status: 'active' };
const SUSPENDED_ROW = { principal: 'aaaaa-aa', role: 'artist', status: 'suspended' };

describe('normalizeStudioAccountStatus', () => {
    it('reads candid variant objects from listAccounts', () => {
        expect(normalizeStudioAccountStatus({ suspended: null })).toBe('suspended');
        expect(normalizeStudioAccountStatus({ active: null })).toBe('active');
        expect(normalizeStudioAccountStatus({ pending: null })).toBe('pending');
    });

    it('reads plain strings and normalizes case/whitespace', () => {
        expect(normalizeStudioAccountStatus(' ACTIVE ')).toBe('active');
        expect(normalizeStudioAccountStatus('Suspended')).toBe('suspended');
    });

    it('returns empty for unknown or missing values', () => {
        expect(normalizeStudioAccountStatus(undefined)).toBe('');
        expect(normalizeStudioAccountStatus(null)).toBe('');
        expect(normalizeStudioAccountStatus({ withdrawn: null })).toBe('');
        expect(normalizeStudioAccountStatus('deleted')).toBe('');
    });
});

describe('status presentation', () => {
    it('labels suspended as Disabled for Studio', () => {
        expect(studioAccountStatusLabel('active')).toBe('Active');
        expect(studioAccountStatusLabel({ pending: null })).toBe('Pending');
        expect(studioAccountStatusLabel({ suspended: null })).toBe('Disabled');
        expect(studioAccountStatusLabel('nope')).toBe('Unknown');
    });

    it('builds badge classes and tooltips per status', () => {
        expect(studioAccountStatusBadgeClass({ suspended: null })).toBe(
            'studio-user-status-badge studio-user-status-badge--suspended',
        );
        expect(studioAccountStatusBadgeClass('active')).toContain('--active');
        expect(studioAccountStatusBadgeClass(undefined)).toContain('--unknown');
        expect(studioAccountStatusTitle('suspended')).toMatch(/Studio access is closed/);
    });
});

describe('disable / enable toggle', () => {
    it('disables active rows and enables suspended rows', () => {
        expect(studioAccountIsDisabled(ACTIVE_ROW)).toBe(false);
        expect(studioAccountIsDisabled(SUSPENDED_ROW)).toBe(true);
        expect(studioAccountStatusToggleTarget(ACTIVE_ROW)).toBe('suspended');
        expect(studioAccountStatusToggleTarget(SUSPENDED_ROW)).toBe('active');
        expect(studioAccountStatusToggleLabel(ACTIVE_ROW)).toBe('Disable');
        expect(studioAccountStatusToggleLabel(SUSPENDED_ROW)).toBe('Enable');
        expect(studioAccountStatusToggleBusyLabel(ACTIVE_ROW)).toBe('Disabling…');
        expect(studioAccountStatusToggleBusyLabel(SUSPENDED_ROW)).toBe('Enabling…');
    });

    it('blocks self-disable so an admin cannot lock themselves out', () => {
        expect(studioAccountDisableBlockedReason(ACTIVE_ROW, 'aaaaa-aa')).toMatch(/cannot disable/i);
        expect(studioAccountDisableBlockedReason(ACTIVE_ROW, 'bbbbb-bb')).toBe('');
        expect(studioAccountDisableBlockedReason(ACTIVE_ROW, '')).toBe('');
    });

    it('never blocks enabling a suspended row, including your own', () => {
        expect(studioAccountDisableBlockedReason(SUSPENDED_ROW, 'aaaaa-aa')).toBe('');
    });

    it('warns that admin-role rows keep canister admin access', () => {
        expect(studioAccountAdminWarning({ role: 'admin' })).toMatch(/canister admin principals/i);
        expect(studioAccountAdminWarning({ role: 'artist' })).toBe('');
        expect(studioAccountAdminWarning(null)).toBe('');
    });
});


describe('buildStudioAccountStatusPayload', () => {
    const rawAccount = {
        role: { staff: null },
        status: { active: null },
        linkedArtistId: ['artist-1'],
        linkedOrgId: [],
        updatedAt: '2026-01-01T00:00:00.000Z',
        stripeCustomerId: ['cus_123'],
        stripeSubscriptionId: [],
        stripeSubscriptionStatus: ['active'],
        paypalSubscriptionId: [],
        paypalSubscriptionStatus: [],
        paymentProvider: ['stripe'],
        stripeCurrentPeriodEnd: ['2026-02-01T00:00:00.000Z'],
        membershipExemptManual: false,
        trialStartedAtSec: [],
        trialEndsAtSec: [],
    };

    it('changes only status and updatedAt, preserving membership + links', () => {
        const patch = buildStudioAccountStatusPayload(rawAccount, 'suspended', '2026-03-01T12:00:00.000Z');
        expect(patch.status).toEqual({ suspended: null });
        expect(patch.updatedAt).toBe('2026-03-01T12:00:00.000Z');
        expect(patch.role).toEqual(rawAccount.role);
        expect(patch.linkedArtistId).toEqual(['artist-1']);
        expect(patch.stripeCustomerId).toEqual(['cus_123']);
        expect(patch.stripeSubscriptionStatus).toEqual(['active']);
        expect(patch.paymentProvider).toEqual(['stripe']);
        expect(patch.membershipExemptManual).toBe(false);
        expect(rawAccount.status).toEqual({ active: null });
    });

    it('re-enables by writing the active variant', () => {
        const patch = buildStudioAccountStatusPayload(
            { ...rawAccount, status: { suspended: null } },
            'active',
        );
        expect(patch.status).toEqual({ active: null });
    });

    it('falls back to pending for unknown input and keeps the payload minimal', () => {
        const patch = buildStudioAccountStatusPayload(null, 'nope', '2026-03-01T00:00:00.000Z');
        expect(patch.status).toEqual({ pending: null });
        expect(Object.keys(patch).sort()).toEqual(['status', 'updatedAt']);
    });
});
