# Profile data contract (artist records)

This document locks the **canonical shape** for artist roster rows (`testData.allArtists.artists[]` and canister `ArtistRecord`) and how the **public profile** and **feeds** consume them.

## Top-level (per artist, locale-agnostic)

| Field | Consumed by | Notes |
|------|-------------|--------|
| `id` | Studio, indexes | Stable internal id |
| `slug` | `/profile/:slug`, `getArtistBySlug` | Public URL key |
| `image` | `profile.js` hero, feeds | URL or dev asset path |
| `featuredOrder` | `listArtists`, homepage ordering | **Admin / policy** |
| `visibility` | feeds, listings | **Admin / policy** |
| `updatedAt` | audit | Mirror on write |
| `filter` | `app-feed-filter`, `deriveArtistFilterRow` | **Admin default** for discovery |
| `galleryFilter` | gallery access UI | **Admin default** |
| `locales` | All copy | In canister: JSON in `localesJson` |
| `account` | Private bucket | **Not** in Motoko `ArtistRecord` today; lives in seed `testData` only until `accountJson` (future) |

## Per-locale block (`locales.en` / `locales.ja`)

See inventory in the product plan. Fields include `name`, optional `firstName` / `lastName` (member settings UI derives `name` as `firstName` + `lastName` for compatibility), `discipline`, `status`, `location`, `bio`, **`world`**, optional **`worldNew`** (legacy / alternate bucket), `links`, `programs`, `masterPortfolio`, `events`, `wordsFromArtist`, `notes`, etc. Legacy data may still contain `seo`; the **member profile settings** UI does not edit SEO (Discovery) — use Studio or JSON import if you need to change `seo`.

### Public profile: `world` vs `worldNew`

On `/profile/:slug`, each section (**practice**, **perspective**, **vision**, **constructing**, **context**, **quote**, and **introGallery**) resolves copy per field (see `src/fusion-app-frontend/src/utils/worldPublicPick.js`). Resolution order:

1. `locales.worldSourceByField[key]` — the per-section column the artist picked in member settings (`"world"` or `"newWorld"`).
2. `locales.publicWorldSource` — legacy single toggle (Studio batch, older saves).
3. **New World (`worldNew`) is the default** when usable generated copy exists, else `world`.

Per field the preferred block is tried first; if that field is empty, the other block is used. Placeholders apply only when **both** are empty for the active locale.

**Story tab editor (`settingsProfile.js`):** a two-column editor — **Your words** (`mpd_w_*` → `locales.*.world`) and **AI version** (`mpd_wn_*` → `locales.*.worldNew`). Both columns are editable. Each section has one radio per column; the picked column gets the green (theme `--c4`) outline and is saved to `locales.worldSourceByField`. The card summary (`#mpd_story_pick_summary`) reports how many sections publish the AI version.

Saving writes the artist's `world` draft plus the AI column for the language being edited (`applyStorySaveToLocales` in `src/fusion-app-frontend/src/utils/memberStorySave.js`): `worldNew` for the *other* language is preserved as stored, because translation of AI copy stays per language. AI copy is **never** copied into `world`, and an AI column that is empty (or only contains LLM refusal text) is removed instead of persisted.

Failure feedback is **only** rendered in the row note under the AI column (`[data-mpd-story-ai-note]`), never in either text control and never in the page status line. Those sentences live in `STORY_SUGGEST_ERROR_COPY` (`src/fusion-app-frontend/src/utils/memberStorySuggestError.js`) and `isStorySuggestErrorCopy()` drops them anywhere profile copy is read or written (`stripStorySuggestErrorCopy` / `stripStorySuggestErrorBlock`): a value that matches is painted empty instead of shown, and is removed on save. Old profiles that captured an error sentence therefore self-heal on the next load/save.

### Per-section AI suggestions (`memberWorldSectionSuggest.js`)

The ✦ button in each row generates **one** section instead of the whole block:

- Call shape: `memberReinterpretWithPrompt(prompt, sourceText, locale)` wraps the call as `Rewrite the source text according to the user instruction… Instruction: <prompt> … Source: <sourceText>`. Whatever lands in `sourceText` is what the model rewrites, so `sourceText` is **the artist's own words for that section** — the current `mpd_w_<field>` value (active language, unsaved edits included), capped by `ARTIST_WORDS_MAX_CHARS`. An empty field is refused before the LLM call (`WORLD_SECTION_NEEDS_ARTIST_WORDS`).
- Prompt: `buildWorldSectionPrompt(field, { context })` names the field, states how that field is displayed on the public profile (`shape`), the length/kinds rule (`rule`), and fences the model off inventing material. Two failure modes it exists to prevent: (a) sending the whole profile JSON as `sourceText`, which the model then rewrote into generic bio prose ("memory, identity, isolation…") — that was the old behaviour and why regenerating gave near-identical text while the artist edited their words; (b) padding a short, casual line into a paragraph.
- Context: `buildStorySectionContext(row)` sends **facts only** — `name`, `discipline`, `location`, up to four `exhibitions`/`programs`, two `currentWork` lines — as one compact JSON block capped at `ARTIST_CONTEXT_MAX_CHARS` (900). The bio, the stored `world` copy and the other Story sections are deliberately excluded (prose we do not control is what hijacked the reply). No bio/discipline/location is required: the artist's words alone are enough.
- Display contract per section (mirrors `components/profile.js`): `practice` = one line under the name; `perspective`/`constructing` = one or two short paragraphs (blank-line separated); `vision` = exactly four short lines, each ≤ ~10 words, rendered large; `context` = exactly three ordered lines (based → works across → recent/upcoming, `NONE` for unsupported slots); `quote` = one line, first person allowed. Plain text reply, third person except quotes.
- LLM: `memberReinterpretWithPrompt`; for Japanese the English result is translated unit-by-unit with `memberTranslateEnToJa` so array slots keep their order.
- Reply parsing (`parseWorldSectionReply`) strips fences/labels/quotes, rejects LLM failure text, rejects our own error copy, pads short array replies, and throws instead of writing an empty section.
- The artist's column is read only: the result is written with `applyMpdStorySuggestion` into `mpd_wn_<field>`, and `restoreMpdStoryOwnWordsIfClobbered` puts their words back if anything else ever copies AI text into `mpd_w_<field>`.
- Nothing is published until the user presses **Save**; a successful suggestion pre-selects that row's AI column.

There is **no** automatic generation after save anymore — the artist triggers each section explicitly.

### Studio: LLM batch job (“Generate world from bio (batch)”)

- **Where:** Studio → **Artists** tab, below the shout headline; opens a modal with per-artist pills, **Select all (up to N)**, optional **Overwrite existing world fields**, and a progress readout.
- **Data source:** **Live** only (IC canister LLM). The entry control is disabled when the app data source is not live.
- **Batch cap:** `STUDIO_WORLD_BATCH_MAX` (25) in `src/fusion-app-frontend/src/utils/studioArtistWorldLlm.js` — staging and “Select all” cannot exceed this per run; order matches `getArtistsForStudio()` roster order.
- **Pipeline:** Builds a trimmed JSON blob from the artist row (`buildTrimmedSourceJsonForLlm` — English `name`, `bio`, `bioLong`, `discipline`, `status`, normalized `location` (string or city/state/country), `wordsFromArtist`, `programs`, `events`, `masterPortfolio`, `currentWork`, `notes`, plus roster `slug` / `filter` / `galleryFilter`) and calls `studioReinterpretWithPrompt` with a fixed JSON-shape prompt. Copy is **third person** (artist named from source), grounded in that blob only; **context** slots use `""` when unsupported so the public profile can show **placeholders** for missing lines. Parses JSON with fence stripping, smart-quote normalization, trailing-comma repair, and loose `{…}` extraction; on failure, **one automatic retry** with a stricter minified-JSON instruction. Validates shape, normalizes with `normalizeWorldBlockForStorage` (`src/utils/worldNormalize.js`). Merges into **`locales.en.world`** using **fill empty** (default) or **overwrite** (checkbox — empty generated fields never wipe existing values). Then translates each text unit to Japanese with `studioTranslateEnToJa` and merges into **`locales.ja.world`** with the same rule. Persists via `bulkUpsertArtistsStudio` (`generateAndUpsertArtistWorldFromBio` in `src/utils/database.js`).
- **Generated shape (canonical “Kamauu-style”):** `practice` (one-line micro-bio), `perspective` (prose), `vision` (**exactly four** short lines), `constructing` (prose), `context` (**exactly three** strings: based → working across → recent/upcoming; may include `""` slots), `quote` (one block). `introGallery` is not generated by this job.

## `world.*` polymorphism (string vs array)

Seed data is inconsistent: `perspective`, `vision`, `constructing`, and `context` may be a **string** or **string[]**.

**UI contract:** `profile.js` and shared helpers treat any value as **paragraphs**:

- `Array` → one `<p>` per non-empty string entry.
- Non-array → single paragraph from `String(raw)` if truthy.

**Storage / API contract:** Callers **should** normalize before PATCH using `normalizeWorldBlockForStorage()` in `src/utils/worldNormalize.js` so persisted JSON uses **arrays of strings** for those fields (string → one-element array). The canister stores opaque `localesJson` and does not re-encode today; normalization is enforced in the **settings UI** and any import scripts.

## Consumption matrix

| Area | Fields |
|------|--------|
| **Public profile (`profile.js`)** | `image`, locale `name`, `world.*` (practice, perspective, vision, constructing, context, quote, introGallery), `links`, `programs` (veteran banner) |
| **Feeds** | `image`, `filter`, locale labels as implemented in feed components |
| **Member profile settings (`settingsProfile.js`)** | Full `locales` JSON via `updateMyArtistLocalesJson`; hero image via `updateMyArtistProfilePatch`; no SEO fields in the form |

## Collector / non-artist profiles

Not represented in `testData` as a first-class row. See `CollectorProfileRecord` in `types.mo` and `docs/ADMIN_PROFILE_FIELDS.md` for the stub schema and future routing.

## Seed → canister migration

Use `buildArtistRecordsFromSeedArtists` in `src/fusion-app-frontend/src/utils/seedArtistRecordsFromTestData.js` to turn `allArtists.artists[]` into `ArtistRecord`-shaped rows (world text normalized, then `bulkUpsertArtists` in Studio). Parity checks: `npm test` in the frontend workspace (includes `seedArtistRecordsFromTestData.test.js`).
