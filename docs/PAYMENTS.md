# Payments — PayPal primary, Stripe legacy

## Overview

- **New checkouts** (membership, application fee, program deposit/full/manual) use **PayPal** via `POST /payments/*` when PayPal is the active provider in Studio.
- **One-time PayPal checkouts** use **embedded Card Fields** (no popup for card entry) plus a **Pay with PayPal** wallet button fallback. Implemented in `mountPayPalAdvancedOneTimeCheckout()` (`paymentCheckout.js`).
- **Subscription checkouts** (membership monthly / quarterly / annual, program application subscription plans) use **PayPal Buttons** with popup approval — Card Fields do not support `createSubscription`. Legacy bi-monthly subscribers remain supported for detection and Settings plan changes.
- **Program installment plans** are **disabled** for PayPal until variable-cycle plan creation ships. Members can use manual payments; legacy Stripe plans can still be cancelled.
- **Stripe** remains available as an **alternative provider** for new checkouts when selected in Studio (embedded Elements). Legacy Stripe subscriptions still use webhooks, sync, status-by-email, cancel-at-period-end, receipts, and Finance MRR.

**Studio → Services → Payments:** site-wide **Provider** toggle (PayPal / Stripe) plus **Environment** (Test / Live).

## PayPal Card Fields (ACDC)

Embedded card checkout requires **Advanced Card Processing (ACDC)** enabled on the PayPal business account. If `CardFields.isEligible()` returns false, the UI falls back to the PayPal wallet button only (popup).

| Flow | UI |
|------|-----|
| Program application one-time fee | Card Fields + Pay & submit (card) or PayPal button |
| Member dashboard deposit / full / manual | Card Fields + Pay now or PayPal button |
| Membership / application subscriptions | PayPal subscription buttons (popup) |

No backend changes are required for Card Fields — same `POST /payments/one-time` + `/confirm` Orders v2 flow.

## Integration API env (`services/fusion-integration-api/.env`)

| Variable | Purpose |
|----------|---------|
| `PAYPAL_CLIENT_ID` | REST + JS SDK |
| `PAYPAL_CLIENT_SECRET` | Server OAuth |
| `PAYPAL_MODE` | `sandbox` or `live` |
| `PAYPAL_WEBHOOK_ID` | Webhook signature verification (when implemented) |
| `PAYPAL_SUBSCRIPTION_MONTHLY_ID` | Membership monthly plan ($30) — join / Settings |
| `PAYPAL_SUBSCRIPTION_MONTHLY_APPLICATION_ID` | Monthly + application add-on plan — program application checkout |
| `PAYPAL_SUBSCRIPTION_QUARTERLY_ID` | Membership quarterly plan ($75) — new checkouts |
| `PAYPAL_SUBSCRIPTION_ANNUAL_ID` | Membership annual plan ($260) — new checkouts |
| `PAYPAL_PLAN_ANNUAL_ID` | Fallback annual plan id if `PAYPAL_SUBSCRIPTION_ANNUAL_ID` unset |
| `PAYPAL_PLAN_BIMONTHLY_ID` | Legacy bi-monthly plan id (detection / Settings only — not offered for new checkout) |
| `PAYPAL_PLAN_INSTALLMENT_ID` | Program installment template plan |
| `STRIPE_SECRET_KEY` | Legacy Stripe (keep until last legacy sub ends) |
| `STRIPE_WEBHOOK_SECRET` | Legacy Stripe webhooks |

## Frontend env / Studio

| Key | Purpose |
|-----|---------|
| `VITE_PAYPAL_CLIENT_ID` | PayPal JS SDK (fallback) |
| Studio → Services → PayPal client ID (test/live) | localStorage override; built-in live default when unset |
| Studio → Services → Provider | `paypal` (default) or `stripe` |
| Studio → Services → Environment | `test` or `live` (defaults to live) |
| `VITE_INTEGRATION_API_URL` | Integration API base |

## Bootstrap billing plans (sandbox)

Use PayPal Developer Dashboard or the `user-paypal` MCP in Cursor:

1. `create_product` — e.g. "Fusion Platform Membership"
2. `create_subscription_plan` — monthly (`MONTH` ×1, $30), quarterly (`MONTH` ×3, $75), annual (`YEAR` ×1, $260)
3. Record `plan_id` values as `PAYPAL_SUBSCRIPTION_MONTHLY_ID`, `PAYPAL_SUBSCRIPTION_QUARTERLY_ID`, `PAYPAL_SUBSCRIPTION_ANNUAL_ID`
4. Keep `PAYPAL_PLAN_BIMONTHLY_ID` if legacy subscribers still exist (labeling / plan-change detection)

## Routes

| Route | Provider |
|-------|----------|
| `GET /payments/config` | PayPal |
| `POST /payments/one-time` | PayPal |
| `POST /payments/one-time/confirm` | PayPal |
| `POST /payments/subscription` | PayPal |
| `POST /payments/subscription/link` | PayPal |
| `POST /payments/subscription/sync` | PayPal |
| `POST /payments/subscription/cancel` | PayPal |
| `POST /payments/subscription/revise` | PayPal (plan change; buyer re-consent via approve URL; new rate at next cycle) |
| `POST /payments/member-billing-summary` | PayPal (tier / planLabel / planPriceLine for Settings) |
| `POST /payments/plan` | PayPal (disabled — returns 503) |
| `POST /payments/plan/cancel` | PayPal (legacy / existing plans) |
| `POST /payments/receipts` | PayPal |
| `POST /webhooks/paypal` | PayPal |
| `POST /webhooks/stripe` | Stripe legacy |
| `POST /stripe/sync-subscription*` | Stripe legacy |
| `POST /stripe/subscription-status-by-email` | Stripe legacy |
| `POST /stripe/cancel-subscription-at-period-end` | Stripe legacy |
| `POST /stripe/membership-revenue-summary` | Stripe legacy MRR (optional Finance supplement only) |

Deprecated for **new** sessions: `POST /stripe/create-subscription`, `POST /stripe/create-payment-intent`, `POST /stripe/program-payment-intent`, `POST /stripe/program-payment-plan`.

## Canister

After Motoko changes, run `dfx generate` and redeploy `fusion-app-backend`. New fields:

- `MembershipFields`: `paypalSubscriptionId`, `paypalSubscriptionStatus`, `paymentProvider`
- `ProgramPaymentLedgerRow`: `paymentProvider`, `externalPaymentId`, `externalChargeId`, `externalReceiptUrl`
- `ProgramPaymentPlan`: `paymentProvider`, `paypalSubscriptionId`
- `integrationRecordPayPalSubscription` / `integrationRecordStripeSubscription` — accept optional `planOrPriceId` (PayPal `P-…` / Stripe `price_…`); stored in `membershipPlanIdByPrincipal`
- `membershipTierByPrincipal` + quarterly application credit maps; `applicationFeeDueForCaller`; `integrationSetMembershipTier` (called on every subscribe/sync from plan/price id)
- `adminListMembershipPlanIds` — Studio list of captured plan/price ids

**Application fees:** guest one-time **$50**. Active members: monthly / legacy bi-monthly **$35** per formal application; quarterly **+1** stackable application credit per calendar quarter; annual **4** stackable application credits per membership year. When balance ≥ 1, submit is free (`credit`) and consumes one credit; when balance is 0, member fee is **$35**. Program Award entries are separate (not application credits) and mutually exclusive with a formal application for the same program. See [`FIXES_APPLICATION_CREDITS_AND_PROGRAM_AWARD.md`](./FIXES_APPLICATION_CREDITS_AND_PROGRAM_AWARD.md). If `TEMP_WAIVE_MEMBER_APPLICATION_FEES` is still `true` in Motoko + `applicationFeePolicy.js`, all active members submit free (`membership_temp`) — flip both to `false` when credits are live.

**AI access (Story & World ✦ + editor translation):** `assertCallerCanUseMemberWorldLlm` in `main.mo` normally rejects `#needsSubscription`. It is currently bypassed by `MEMBER_WORLD_LLM_REQUIRES_MEMBERSHIP = false` (**temporary**) so signed-in accounts without an active membership can still generate Story & World AI suggestions and member translations. Anonymous callers and accounts without a linked artist are still rejected. Flip the flag back to `true` and redeploy (`dfx deploy fusion-app-backend --network ic`) to restore the membership requirement.

**Program Draw paid entry:** one-time **$50** via PayPal with `paymentType` / `purpose` `program_award_entry` (synthetic `applicationId` `award:{programId}`).

- **Guest pay-first:** `POST /payments/one-time` allows empty principal. After PayPal approve, FE calls `POST /payments/one-time/confirm` **without** principal → **capture only** (`captured: true`, `awaitingPrincipal: true`; pending S3 meta patched). UI shows `app-program-draw-paid-modal` (“Payment received”) — II is **not** opened until Continue. Second confirm **with** principal writes the ledger (no deposit/confirmed-artist side effects) and may `integrationEnterProgramAward`; FE then `enterProgramAward` with the order id.
- **Signed-in:** confirm with principal captures + ledger in one step, then enter.
- **Webhook:** if award entry capture arrives with empty principal, soft-skip ledger (keep pending). Repair still requires principal.
- Empty order id on enter = award credit path.

Webhook signature verification remains optional — see [`PROGRAM_DRAW_SELECTION_AND_DISPLAY.md`](./PROGRAM_DRAW_SELECTION_AND_DISPLAY.md) §8. **Redeploy the integration API** after the capture-without-principal confirm change.

**Studio Users / Manage account (PayPal):** membership status reads PayPal `ACTIVE`/`APPROVED` (not Stripe-only). Staff can **Check PayPal** / **Push** with subscription id `I-…` via `POST /payments/subscription/status` + `/sync` (tier inferred from plan env ids for monthly / quarterly / annual). Deploy backend for `adminListMembershipTiers` after Motoko update.

**Studio Finance → Users (membership revenue):** headline **Normalized MRR** is computed in the frontend from canister accounts + `membershipTier` (monthly $30, quarterly $75→$25, annual $260→~$21.67, legacy bi-monthly $50/2mo→$25), including PayPal and Stripe members. `POST /stripe/membership-revenue-summary` is only an optional supplement / drift note — not the primary revenue source. ARR = MRR × 12. Exempt and non-paying accounts are excluded.

## Deploy checklist

1. Provision PayPal sandbox/live products and plans; set env vars.
2. Enable **Advanced Card Processing** on the live PayPal business account for embedded card fields.
3. Deploy integration API with PayPal + Stripe credentials.
4. Register `POST /webhooks/paypal` in PayPal Developer Dashboard.
5. `dfx deploy fusion-app-backend` (types + `integrationRecordPayPalSubscription`).
6. `npm run build` + deploy frontend (CSP already allows PayPal script/frame/connect domains).
7. Test: application one-time fee (card + wallet), MPD deposit/manual, join subscription (popup), legacy Stripe member still has access.
