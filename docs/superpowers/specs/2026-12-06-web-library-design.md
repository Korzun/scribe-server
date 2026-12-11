# Web library: reading meetings in the browser

Status: approved by Simon (2026-12-06).

## Intent

The admin page becomes a place to read the library: a list of meetings in Bookplate's book-row
style, and a meeting page modelled on the Scribe Mac app, timeline included. The main spec
(2026-11-05, §1 "Non-goals") deferred this as "a later design"; this is that design.

Decided with Simon (2026-12-06):

- **Read-only.** No title, speaker or tag edits in this version. Edits mean writing sealed blobs
  back and merging `labels` with the Macs (§6 of the main spec); that is its own step.
- **Meetings is the landing tab.** Nav: Meetings, Storage, Devices, Assistants, and Account on
  the right.
- **Unlock is split between this browser and the vault**, after 1Password's device-key pattern,
  with a **1 hour idle lock**.

## What exists today

- A browser session (access JWT plus a rotating, httpOnly refresh cookie, 30 days) is already
  accepted by `GET /api/v1/meetings`, `GET /api/v1/meetings/:id/blobs/:kind` and
  `GET /api/v1/library/blobs/*` (`ownerAuth`).
- The client derives the Account Unlock Key, the KEK and the auth key in WebCrypto
  (`lib/kdf.ts`) and opens sealed blobs (`lib/seal.ts`, version 1 only). The connect page already
  unwraps the Library Key in the browser after a password prompt.
- The vault's MCP reader (`mcp/library-reader.ts`, `mcp/artifacts.ts`) is the reference for
  reading a meeting: current revision, `blobAad(libraryId, meetingId, kind, revision)`, and the
  artifact JSON shapes, which mirror Scribe's Swift `Codable` types.
- The vault knows no titles or dates: those are inside `manifest` (§3 "What stays in plaintext").

## 1. Unlocking the library in the browser

### The model

1Password's passkey/SSO unlock keeps a random **device key** on the client and the account's
unlock material on the server, encrypted under that device key, released only after a successful
sign-in: an attacker needs "a device key and successful passkey or SSO authentication"
([security design, ch. 9 and A.10.3](https://agilebits.github.io/security-design/passkeySSO.html)).
Scribe does the same with the Library Key (LK):

1. **Sign-in, as today:** password and Secret Key derive `AuthK` (sent) and the KEK (kept). New:
   the client fetches the password wrap, unwraps LK in memory, and drops the KEK.
2. **Device key:** the client generates a random AES-256-GCM key with `extractable: false` and
   stores the `CryptoKey` in IndexedDB. Script on the page can use it; nothing can read its
   bytes. A new one is made at every password unlock; the old one is deleted.
3. **Unlock bundle:** `seal(deviceKey, LK, aad = "<libraryId>/unlock/<sessionId>")`, sent to the
   vault and stored against the browser session. The client keeps no copy.
4. **Reload or new tab:** the refresh cookie gets an access token as today; the client asks for
   the bundle, opens it with the device key, and holds LK in memory. No password.
5. **Lock:** the vault deletes the bundle and the client deletes the device key and drops LK. The
   next visit asks for the password, and for the Secret Key too unless the owner ticked
   "Remember me" at sign-in (see "Remembering the Secret Key").

Why not unlock from the session token itself: the token travels to the vault on every request,
so a key derived from it would let the vault read the library, against "nothing stored on the
vault is readable without keys the owner holds". The MCP path accepts that for assistants
(main spec §10), which have nowhere else to keep a key; a browser does.

| Holder | Has | Can read meetings? |
|---|---|---|
| This browser profile | the device key only | no, without a live session |
| The vault (or its disk, or a backup) | the bundle, sealed under a key it never sees | no |
| Attacker | needs this browser's IndexedDB **and** a live session cookie | yes |

That matches 1Password's two-part requirement; their browser device key is stored "lightly
obfuscated" on disk, ours is a non-extractable WebCrypto key, at least as strong.

### Session timeout: 1 hour, which signs out and locks together

Revised 2026-12-08: there is no "signed in but locked" state. A browser is signed in exactly while
it can read the library, so the idle hour that locks it is the session timeout that signs it out.

- **Idle means no input in any Scribe tab**: no pointer, key or scroll events. Background token
  refreshes (every 15 min) are not activity, or an open tab would never time out.
- The client reports activity at most once every 5 minutes while there is input
  (`POST /api/v1/session/activity`). The vault records `lastActiveAt` on the session.
- A session is live while `now − lastActiveAt < 1 h`. Past that the vault ends it: the session,
  its refresh tokens and its bundle go together, every access token it issued stops working at
  once (owner auth checks the session on each request), and a refresh is refused.
- An open tab signs itself out after 1 h with no input, without waiting for a request. The
  sign-in page gives no reason: being signed out after inactivity is expected.
- Sign-in unlocks as it signs in; if the key cannot be unwrapped or parked, it signs straight back
  out. A reload that cannot get the key back (refused, or no device key here) signs out too, and
  the vault ends a session that asks for a bundle it does not hold. An unreachable vault keeps
  everything for a retry.
- There is no Lock now: **Sign out** is the lock.

### Vault changes

- **A stable browser session.** Refresh tokens rotate today with nothing linking one to the next.
  New `browser_sessions` row (`id`, `createdAt`, `lastActiveAt`, `expiresAt`); each refresh token
  gains `sessionId`, and rotation keeps it. The access JWT carries `sid`.
- **`unlock_bundles`**: `sessionId` (PK, cascades with the session), `bundle` (sealed bytes),
  `createdAt`. At most one per session.
- **Routes** (session auth only, never a device token):
  - `PUT /api/v1/session/unlock` stores the bundle for this session (replaces any).
  - `GET /api/v1/session/unlock` returns it while the session is live; a session without one is
    ended (`404`).
  - `POST /api/v1/session/activity` sets `lastActiveAt`.
  - `DELETE /api/v1/session` (sign-out) deletes the session, its refresh tokens and its bundle.
- Nothing logs a bundle, a device key or a session id with anything else.

## 2. Reading meetings

### Blob reading in the client

- `lib/seal.ts` opens **version 2** (raw DEFLATE before sealing) with `DecompressionStream
  ('deflate-raw')`, with the same 64 MiB inflate cap as the server.
- A `lib/library.ts` reader mirrors `mcp/library-reader.ts`: current revision from the listing,
  `blobAad`, parse JSON, and **a blob that does not open reads as absent**, so one bad file hides
  one artifact. Artifact types are shared with the server's `mcp/artifacts.ts` (moved to a shared
  module, or copied with the conformance fixture guarding drift).
- **Plaintext never touches storage in the browser:** decrypted artifacts live in memory only (a
  per-tab cache), never in IndexedDB, localStorage or the Cache API.

### Listing: one batch request

Sorting by date needs every manifest, and the vault cannot sort for us. One request per
meeting does not scale (hundreds of meetings, three blobs each). New, read-only:

- `POST /api/v1/meetings/blobs` with `{ kinds: ["manifest", "summary", "tags"], after?, limit? }`
  answers `{ meetings: [{ id, blobs: [{ kind, revision, data: base64 }] }], nextAfter }`. The
  vault returns ciphertext only, as the single-blob route does; limit 200 meetings per page.
  With `ids` (up to 200, and neither `after` nor `limit`) it reads just those live meetings.

The client loads every page of manifests at start (small), sorts and groups them. Summaries and
tags are read by `ids` a page of 25 rows at a time, as the end of the list scrolls near, and
rows wait for theirs so the list grows without shifting; the search, once focused, reads the
rest, since it filters and suggests by summary and tags. The tag list
(`library/blobs/tag-list`) is read once.

### Nav and routes

- `/` Meetings (the list), `/meetings/:id` a meeting, then `/storage`, `/devices`, `/assistants`,
  `/account`. The meeting page has the nav bar and a back link to the list.

## 3. The meeting list

Bookplate's `BookRow` shape: a `CardRow` per meeting, the whole row a link to `/meetings/:id`.

- **Groups, newest first**, as the Mac sidebar (`ScribeLibrary/MeetingGrouping.swift`): Today,
  Yesterday, weekday names for the past 6 days, Last Week, month names for this year, then years.
  (Group headings do not stick yet; the Mac's do.)
- **Row:**
  1. title (one line, truncated), start time on the right: clock only when the group names the
     day ("9:00 AM"), else "Aug 20, 9:00 AM"; `scheduledStart` when there is one.
  2. details, muted: "50 min", plus "ran 12 min over" or "ended 5 min early" past 2 minutes.
  3. tag chips (Context tags with their colour), or nothing.
  4. the summary's first line, muted. Freshness is not checked here: that takes the
     transcript's fingerprint, so the list would download every transcript. The meeting page
     checks it.
- **Speaker count is left out of the row.** It needs `transcript.json`, the largest blob; the
  Mac has it locally, the browser would download every transcript to show it. The meeting page
  shows it.
- **States:** Loading (spinner), "No meetings yet", "Couldn't load", and the Unlock screen.
- **Search is out of this version.** The Mac's palette searches transcripts, which means
  decrypting all of them in the browser; it is its own design.

## 4. The meeting page

Modelled on Scribe's `LibraryWindow.swift` detail view, read-only, top to bottom:

- **Header:** title (`Heading`); date line "Tue 3 Sep, 9:00–9:30 AM · ran 5 min over" or
  "50 min"; on the right "4 speakers · 2 unidentified", which opens a read-only roster (name,
  line count, and how the name was found: named, recognised voice, inferred, generated).
- **Tags:** one chip per applied tag, in Context, Format, Topic order.
- **Summary:** a paragraph; dimmed when stale (an older summarizer, or a fingerprint that no
  longer matches the raw transcript, computed in the browser the way the server does).
- **Timeline card:**
  - Header: "Timeline" with the duration ("15min 35sec"), and "Speakers" on the right to show
    or hide the lanes.
  - **Stays in view:** the card sticks to the top of the window while the transcript scrolls
    (below the back button on a phone).
  - **Keyboard:** the bar is a slider; the arrow keys, Page Up/Down, Home and End step through
    the meeting.
  - Bar: speaker-coloured segments over a track; silence unpainted; shortest segments drawn
    first so a long turn covers a backchannel. Scale is the last utterance's end, as on the Mac.
  - **Follows the transcript:** parts not in view are dimmed and each visible stretch gets a
    cursor outline; a click or drag on the bar or a lane scrolls the transcript to that moment.
  - **Expanded:** one lane per speaker, by talk time, with name in their colour and
    "4min 10sec · 37%".
- **Transcript:** a timestamp gutter (`mm:ss` or `h:mm:ss`), the speaker name in their colour,
  the text. The Mac's markers carry over: "Name (?)" in muted for an uncertain speaker
  (`speakerConfidence < 0.5`), "~" before overlapped speech, "[crosstalk]" for overlapped low
  confidence text, "continues" for a resumed turn, and "5 min of silence" between lines 60 s or
  more apart.
- **Speaker colours:** Scribe's six, light and dark (blue, orange, purple, teal, pink, green),
  assigned in order of first appearance; added to the app through the design system's
  `labelTone`/theme `extend`, never literal hex in components.
- **States:** loading, "Meeting not found", and "No transcript" (not transcribed yet, or it
  could not be read).
- **Links:** `/meetings/:id?utterance=N` scrolls to that line and tints it briefly, matching the
  MCP's `scribe://meeting/<id>?utterance=<index>`.

The display rules (which lines merge or split, backchannels, silence) are ported from
`ScribeLibrary/TranscriptRendering.swift` and `TimelineRendering.swift`, with tests from
fixtures, so the page reads a meeting the way the Mac does.

## Testing

- Unit: v2 opening; the reader's "absent on failure"; grouping and time labels; the rendering
  and timeline geometry ported from Swift, against fixtures.
- Vault: session id survives rotation; bundle stored, released within the hour, deleted after,
  on lock and on sign-out; never released to a device token or another session.
- Client: Unlock screen on a missing bundle; the in-tab idle lock; no plaintext written to
  IndexedDB or localStorage (asserted).
- By hand on the demo vault with generated meetings, Chromium and Safari.

## Build order

1. Vault: browser sessions, unlock bundle, activity, batch blob read. Client: v2 opening, device
   key, the session timeout (first built as an Unlock screen, an idle lock and Lock now).
2. The meeting list as the landing page.
3. The meeting page, transcript first, then the timeline.
4. Demo data: `scripts/seed-demo-meetings.ts` seeds a vault with six meetings (titles,
   transcripts, labels, summaries, tags) through the command-line client's cache.

## Calls for Simon

1. The speaker count left out of list rows (§3).
2. Search deferred (§3).
3. A device key per password unlock, rather than one per browser kept across unlocks: it makes
   a lock also forget the device key, at the cost of nothing.

## Remembering the Secret Key (revised 2026-12-08)

As in Context, remembering is the owner's choice at sign-in, off by default:

- **Opt-in.** The sign-in page has a "Remember me" checkbox under the
  Secret Key field. Only a successful sign-in with it ticked remembers the key. Setup, recovery
  and approving an assistant never remember it.
- **Kept unreadable.** The key is imported as a WebCrypto HKDF key with `extractable: false` and
  the single usage `deriveBits`, and stored in IndexedDB (`scribe-secret-key` / `keys` /
  `secretKey`). The key derivation takes it in place of the typed bytes, so script on the page,
  Scribe included, can use it but never read it back. Account therefore no longer shows or copies
  the Secret Key; the Emergency Kit is where it is read from.
- **Remembered.** The sign-in page asks only for the password, and the password, recovery code and
  recovery forms use the remembered key instead of asking for it.
- **Forget this device.** A button below the sign-in card, next to "Forgot password", shown only
  while a key is remembered. It deletes the key, and the Secret Key field returns. A failure says
  so ("Couldn't forget the Secret Key on this device").
- **Never blocks.** Every IndexedDB failure or a call that takes over 2 s counts as "nothing
  remembered", and the owner types the key.
- **Upgrade.** A key an earlier version kept as text in `localStorage['scribe:secret-key']` is
  moved into the store on the next load and the text deleted.
