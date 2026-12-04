# Phase 7.2.2 — Character portrait assignment

## Confirmed cause and request path

The sheet iframe sends `ravenland:portrait-open` to `SheetEmbed`. `PortraitDialog` previews a selected existing canonical image, then sends `PATCH /api/portraits` with `campaignId`, `characterId`, `imageId` and `expectedImageId`. Previewing only reads the image; it does not assign it.

Both the Next proxy and the route invoke mutation authorization. The isolated Phase 7 allowlist omitted `/api/portraits`, so confirmation returned HTTP 409, code `phase7_boundary`, with the legacy planning/Pending Rolls notice. This happened **before** `ImageLibrary.assign`, so no association reached SQLite. There was no missing character record, duplicate image requirement or rendering failure. The existing transaction already validates campaign image membership and rejects stale replacement. Its generic campaign save also initialized missing exploration defaults; the preservation regression exposed this unwanted map side effect once the endpoint was enabled. `SheetEmbed` already immediately syncs the saved image URL to the iframe and refreshes the campaign after success.

A second authorization gap would have prevented a safe one-line allowlist fix: portrait requests previously relied on global trusted-local mutation permission, without per-character permission in the route. Hosted image uploads also required global local administration even for an assigned Table GM.

## Narrow correction

- Permit `/api/portraits` as a supported Phase 7 character-editing endpoint; keep all other legacy gameplay exclusions.
- Persist only `characters[index].portraitId` with SQLite `json_set`, inside the existing immediate transaction and campaign revision check. The array index comes from the canonical character ID, never from a client-supplied path. This avoids generic campaign normalization and clock/map side effects.
- Validate the exact portrait command; reject extra fields. Permit an assigned campaign Table GM or the character's existing owner, using canonical server-side grants. Unauthenticated requests return 401 and unauthorized portrait edits return 403.
- Return the existing privacy-filtered character response rather than an unrestricted campaign snapshot. Preserve existing image membership and concurrent-edit checks; failed/stale saves leave the assigned portrait intact and display the actual error in the dialog.
- Permit authenticated image management requests through the boundary, with upload/category authorization still enforced in the image route: existing trusted local administration or the configured library/Table GM authority. Ordinary players do not gain image-management permissions by choosing a character.
- Clarify the boundary error: character editing includes portraits; unsupported legacy gameplay mutations remain disabled. No new dialog, workflow or sheet design was added.

No migration, campaign reset, data import or duplicate character/image creation is necessary. Existing-library selection uses the existing image ID; upload retains the existing content-hash deduplication and private image storage.

## Validation

`npm run test:portrait-phase72:browser` starts a real isolated Phase 7.2 profile in headless Chromium with the restored Rules Library and an assigned remote Table GM. It navigates Characters → Rose Underbough's sheet → Portrait → existing image → Confirm Portrait. It tests immediate iframe display, replacement, refresh, server restart, upload of a new image, repeated upload reuse, visible stale-save rejection, image-not-in-library rejection, extra-field rejection, unauthenticated and unrelated-player rejection, owner editing, and a Table GM editing a character outside that GM's character grants. It confirms images remain in the library, character counts stay unchanged, and legacy journey mutations still return `phase7_boundary`.

The browser compares every saved session field (ignoring only the explicitly tested portrait associations) and hashes of sourcebook/curated, campaign memory, geography and Phase 7 tables. The baseline is captured after the sheet loads, before portrait edits; even an absent exploration field must remain absent. The original supplied Handbook and synthetic recovered custom rules are used by the existing disposable fixture; no private source body or live campaign database is committed. No paid model call is made. This does not claim native Windows browser execution or another live-provider narration acceptance test.

## Windows ZIP update

1. Stop the existing development server with **Ctrl+C**. Retain your existing sandbox, recovered library, images and private configuration. The earlier library backup remains valuable; this update does not require rerunning recovery or creating a campaign.
2. Download the fixed commit's ZIP from the completion message and **Extract All** into a new code folder. Do not extract over the sandbox or replace its database. Use Node.js 24 or newer.
3. Privately copy your existing `.env.local` into the new code folder's `ravenland` directory if needed. Open PowerShell in that directory and run:

```powershell
npm ci
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

4. Open the printed sandbox URL. Hard-refresh both the main campaign page and any already-open character windows (**Ctrl+F5**), or close and reopen the sheet.
5. Characters → **Open Rose Underbough character sheet** → click the portrait → **Choose from Image Library** → select the existing image → **Confirm Portrait**. The portrait should appear immediately. Refresh the sheet, then stop/restart the same command to confirm persistence. The selected image remains available in Image Library.

If a stale portrait error appears, close and reopen the selector to review the current saved choice before replacing it. Permission errors require the correct assigned Table GM or owner session; never disable authentication or edit the database to work around them.

Final results: **187/187 Phase 7 regression tests**, **27/27 focused image, gameplay-boundary and player-access checks**, the complete Rose browser acceptance flow (including nonempty saved conversation/Journal and opening a recovered curated rule afterward), **TypeScript typecheck**, and **production build** passed. All writes were confined to disposable test profiles; the existing cloud sandbox and recovered library were not modified.
