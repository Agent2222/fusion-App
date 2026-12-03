# Page access control — roadmap

## Current implementation (hardcoded gate)

- **Source of truth**: [`config.pageStatus`](../src/fusion-app-frontend/src/config.js) per logical page (`home`, `programs`, `galleryAccess`, `editions`, `journal`, `videos`, `context`).
- **Rule**: In production builds (`devMode` / `DEV_MODE` false), `status.public` must be `true` for the page to render its normal module. In dev, `status.dev` is used instead.
- **Behavior when gated**: The router skips loading the real route module and renders a `shoutHeadline` plus [`app-join-network`](../src/fusion-app-frontend/src/components/subComponents/joinNetwork.js) with band copy from config. The band **Open** control is hidden when the user has an Internet Identity session (`data-hide-band-open-when-authenticated`).
- **Limitations**: This is **client-side only** — it hides UI and avoids running page `init` logic. It does not replace authorization for APIs, canister calls, or sensitive data. Any protected resource must still be enforced on the backend.

## Future: fine-grained access control

### 1. Persisted flags (canister or CMS)

- Store per-route (or per-feature) flags in the **Fusion backend** or **Studio-managed content**, with:
  - Effective date / version
  - Optional environment dimension (local / staging / mainnet)
- Frontend reads flags at startup or on navigation and merges with the static `pageStatus` defaults (defaults as fallback when offline).

### 2. Identity and roles

- Map **Internet Identity** principals to roles: anonymous, signed-in, subscriber, artist, admin.
- Gate rules become: `allow: { anonymous: false, authenticated: true, subscriber: true, … }` per route or component.
- Reuse patterns from existing **early access** / **subscriber** flows where appropriate.

### 3. Admin UI (Studio)

- Surface route visibility and role rules in **Studio** so non-developers can change access without redeploying the asset canister.
- Require authentication for Studio already; add audit fields (who changed what, when).

### 4. Feature flags and rollout

- Support percentage rollout or cohorts (e.g. beta testers) using the same flag system.
- Log exposure events sparingly for debugging (privacy-conscious).

### 5. Maintenance and incident modes

- Global “maintenance” or “read-only” switches that override per-route rules.
- Clear messaging via the same gated shell (shout + join band or a dedicated component).

### 6. Security and compliance

- Treat all **client-side** checks as UX; **authorize** mutations and private data in **Motoko** (or off-chain services) using caller identity.
- Document which endpoints are public vs authenticated for audits.

### Suggested migration path

1. Keep `config.pageStatus` as **defaults** and **offline** behavior.
2. Add a small **query** (e.g. `getPublicSiteFlags`) returning overrides; merge in [`getGateStateForPath`](../src/fusion-app-frontend/src/utils/pageGate.js) or a thin wrapper.
3. Add Studio editors for the same payload.
4. Extend rules from boolean “page on/off” to **role matrices** when product requirements solidify.

## Members only content (per-item lock — shipped)

Page-level gates are all-or-nothing; individual videos and journal entries can also be locked to members.

### Data model

- `Types.MemberOnlyContentIndex = { videoIds : [Text]; journalIds : [Text] }` in [`types.mo`](../src/fusion-app-backend/types.mo), stored as **two stable arrays** (`videoMemberOnlyIdsStable`, `journalMemberOnlyIdsStable`) — intentionally **not** fields on `CommunityVideoRecord` / `JournalRecord`.
- Therefore: **absent id = public**. Every existing video and journal entry stays public with no migration or backfill, and the toggle defaults to **off** for all current content.
- Deleting a video / entry prunes its id from the index (`deleteCommunityVideo`, `deleteJournalEntry`).

### Backend endpoints

| Endpoint | Auth | Notes |
|---|---|---|
| `getMemberOnlyContentIndex()` | public query | Returns both id lists; feeds the public badges and Studio rows |
| `adminSetVideoMemberOnly(videoId, memberOnly)` | staff+ (`videos` canEdit) | Traps if the video does not exist |
| `adminSetJournalMemberOnly(entryId, memberOnly)` | staff+ (`journal` canEdit) | Traps if the entry does not exist |
| `integrationIsPrivateVideoPublic(fullVideoKey)` | public query | Used by the Integration API when signing private video playback |

The `community` Studio feature key is no longer used by any endpoint; the five video-library endpoints now assert the **`videos`** key.

### Enforcement points

1. **Frontend (UX)** — [`utils/memberGate.js`](../src/fusion-app-frontend/src/utils/memberGate.js): `resolveContentGate({ memberOnly, access })` where `access` mirrors `getMembershipAccessForCaller()` (`ok` / `exempt` allow; `noAccount` / `needsSubscription` do not).
   - `/videos`: locked hero/cards show a “Members only” badge; the full video only signs for members.
   - Journal entry page: non-members get the title, cover and a short teaser plus a join CTA; meta/OG/canonical JSON‑LD are stripped and the page is `noindex`.
2. **Storage (real)** — `/storage/private-video/sign-playback` in [`services/fusion-integration-api/src/index.js`](../services/fusion-integration-api/src/index.js) now signs when **either** the caller has an active membership **or** the key belongs to a video that is not flagged members-only (`isPrivateVideoPublic`, 30 s in-process cache, deny on error).
   - ⚠️ This gate lives in the **Integration API deploy**, not in the frontend or canister. Order: upgrade the backend canister (method must exist) → redeploy the Integration API → rebuild the frontend. A stale service keeps demanding a principal, so **unlocked videos only play for signed-in members** (`403 Membership required`, and the hero falls back to the preview + “temporarily unavailable” note).
   - Diagnose with `GET /health` → `privateVideoPublicQuery` (`available` / `unavailable` / `unknown`) and with a `curl` to `sign-playback` sending `"principal": ""` (must be `200`). See [DEPLOY_RENDER_AND_ICP.md](./DEPLOY_RENDER_AND_ICP.md#deploy-order-rule-backend--integration-api).

### Known limitation

The canister has no JSON library (`mops.toml` = `core` + `llm`), so a members-only `JournalRecord` is **not** redacted server-side: the record is still returned to the public `getJournalEntries` / `getJournalEntry` queries. The journal lock is presentation-only in this release — treat it as “not linked/promoted publicly”, not as confidentiality. Videos are enforced for real because playback goes through signed storage URLs.

