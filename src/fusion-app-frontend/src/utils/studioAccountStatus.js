/**
 * Account lifecycle helpers for Studio → Users.
 *
 * Canister `AccountStatus` variants are `pending` | `active` | `suspended`.
 * Studio presents `suspended` as **Disabled** — the "Disable account" row action
 * writes `#suspended`, "Enable account" writes `#active`.
 *
 * Status affects Studio access only: `#suspended` closes the permission matrix for
 * staff / collaborator accounts (`effectiveStudioMatrixForCaller` in main.mo) and makes
 * staff-gated backend calls trap. Membership, billing, contacts, and artist/org links
 * are intentionally left untouched so enabling an account restores it fully.
 */

/** @typedef {'pending' | 'active' | 'suspended'} StudioAccountStatus */

/** @type {StudioAccountStatus[]} */
export const STUDIO_ACCOUNT_STATUSES = ['pending', 'active', 'suspended'];

/**
 * Accepts a candid variant (`{ suspended: null }`) or a plain string.
 *
 * @param {unknown} status
 * @returns {StudioAccountStatus | ''}
 */
export function normalizeStudioAccountStatus(status) {
    const raw =
        status && typeof status === 'object'
            ? Object.keys(status)[0] || ''
            : status == null
              ? ''
              : String(status);
    const s = String(raw).trim().toLowerCase();
    for (const candidate of STUDIO_ACCOUNT_STATUSES) {
        if (candidate === s) return candidate;
    }
    return '';
}

/**
 * Display label for the Users roster badge / Manage modal.
 *
 * @param {unknown} status
 * @returns {string}
 */
export function studioAccountStatusLabel(status) {
    const s = normalizeStudioAccountStatus(status);
    if (s === 'active') return 'Active';
    if (s === 'pending') return 'Pending';
    if (s === 'suspended') return 'Disabled';
    return 'Unknown';
}

/**
 * Tooltip for the roster badge (keeps the canister variant visible for admins).
 *
 * @param {unknown} status
 * @returns {string}
 */
export function studioAccountStatusTitle(status) {
    const s = normalizeStudioAccountStatus(status);
    if (s === 'active') return 'Account status: active';
    if (s === 'pending') return 'Account status: pending — awaiting approval';
    if (s === 'suspended') {
        return 'Account status: suspended (disabled) — Studio access is closed for staff/collaborators';
    }
    return 'Account status: unknown';
}

/**
 * @param {unknown} status
 * @returns {string} class list for the roster badge
 */
export function studioAccountStatusBadgeClass(status) {
    const s = normalizeStudioAccountStatus(status);
    return `studio-user-status-badge studio-user-status-badge--${s || 'unknown'}`;
}

/**
 * @param {{ status?: unknown } | null | undefined} row
 * @returns {boolean}
 */
export function studioAccountIsDisabled(row) {
    return normalizeStudioAccountStatus(row?.status) === 'suspended';
}

/**
 * Next status written by the roster Disable / Enable toggle.
 *
 * @param {{ status?: unknown } | null | undefined} row
 * @returns {StudioAccountStatus}
 */
export function studioAccountStatusToggleTarget(row) {
    return studioAccountIsDisabled(row) ? 'active' : 'suspended';
}

/**
 * @param {{ status?: unknown } | null | undefined} row
 * @returns {string}
 */
export function studioAccountStatusToggleLabel(row) {
    return studioAccountIsDisabled(row) ? 'Enable' : 'Disable';
}

/**
 * @param {{ status?: unknown } | null | undefined} row
 * @returns {string}
 */
export function studioAccountStatusToggleBusyLabel(row) {
    return studioAccountIsDisabled(row) ? 'Enabling…' : 'Disabling…';
}

/**
 * Why the signed-in admin cannot disable this row (empty string = allowed).
 *
 * Self-disable is blocked so an admin cannot lose their own Studio access by accident.
 *
 * @param {{ principal?: unknown, status?: unknown } | null | undefined} row
 * @param {string} [selfPrincipal]
 * @returns {string}
 */
export function studioAccountDisableBlockedReason(row, selfPrincipal) {
    if (studioAccountIsDisabled(row)) return '';
    const principal = String(row?.principal || '').trim();
    const self = String(selfPrincipal || '').trim();
    if (principal && self && principal === self) {
        return 'You cannot disable the account you are signed in with. Ask another admin to disable it.';
    }
    return '';
}

/**
 * Extra confirm-dialog warning for admin-role rows. Canister admins are allow-listed by
 * principal (`adminPrincipals`), so suspending the row does not revoke backend admin calls.
 *
 * @param {{ role?: unknown } | null | undefined} row
 * @returns {string}
 */
export function studioAccountAdminWarning(row) {
    return String(row?.role || '').trim() === 'admin'
        ? 'This row has the admin role. Canister admin principals keep backend admin access even when the account row is suspended.'
        : '';
}

/**
 * Build the full `UserAccount` payload for `adminUpsertUserAccount` with only the status
 * (and `updatedAt`) changed — membership, links, and contact-related fields are preserved.
 *
 * @param {unknown} rawAccount full account row from `listAccounts` (`row.rawAccount`)
 * @param {unknown} nextStatus `active` | `suspended` | `pending`
 * @param {string} [updatedAt] ISO timestamp; defaults to now
 * @returns {Record<string, unknown>}
 */
export function buildStudioAccountStatusPayload(rawAccount, nextStatus, updatedAt = new Date().toISOString()) {
    const base =
        rawAccount && typeof rawAccount === 'object'
            ? /** @type {Record<string, unknown>} */ (rawAccount)
            : {};
    const next = normalizeStudioAccountStatus(nextStatus) || 'pending';
    return {
        ...base,
        status: { [next]: null },
        updatedAt: String(updatedAt || new Date().toISOString()),
    };
}
