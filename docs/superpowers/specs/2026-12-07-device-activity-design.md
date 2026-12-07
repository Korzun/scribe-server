# Device activity: a page and an activity log per Mac

Status: approved by Simon (2026-12-07).

## Intent

The Devices page lists each Mac with its name, when it enrolled and when it was last seen. This
brings it in line with Assistants: one list of rows, a page per Mac, and a log of what each Mac
wrote to the library, so a Mac that is lost, sold or misbehaving can be checked before or after
it is revoked.

Decided with Simon (2026-12-07):

- **A page per Mac with an activity log**, `/devices/:id`, linked from its row.
- **The list works like Assistants**: one list of large link rows on the page, active Macs first,
  revoked ones after with the yellow Revoked chip on the right.
- **Revoked Macs show for 90 days** after they are revoked, then the vault forgets them.
- **One name.** A Mac names itself when it enrols; Rename replaces that name. There is no
  "Registered as" line and no way back to the enrolled name.

## What exists today

- `Device` rows: `name`, `createdAt` (enrolled), `lastSeenAt`, `revokedAt`. `GET`, `PATCH`
  (rename) and `DELETE` (revoke) under `/api/v1/devices`. Revoked rows are kept forever.
- **Every write is already logged with the Mac that made it.** The library-wide change log
  (`changes`, spec §6) gets one row per blob write and per tombstone, in the same transaction as
  the write: `seq`, `meetingId` (null for a library blob), `kind`, `revision`, `size`, `deleted`,
  `deviceId` (null for a browser session) and `at`. Audio arrives through chunked uploads and
  lands as an ordinary change on completion. Macs sync by paging this table, so nothing prunes it
  short of a library reset.
- Reprocessing jobs record the Mac holding the lease (`leaseDeviceId`), but clear it when the job
  finishes, so a finished job no longer says which Mac ran it.
- **The vault never holds the Library Key for a Mac's request.** It opens the key only inside an
  MCP call, from the assistant token's wrap. Meeting titles and contents are sealed by the Mac
  before upload, so the vault cannot seal or name anything in a Mac's log.

## 1. What the log shows

The log is read from the change log; nothing new is recorded per write. A Mac's activity in the
last 90 days is its `changes` rows with `at` in that window, newest first.

The browser turns rows into plain entries:

| Rows | Entry |
| ---- | ----- |
| a meeting's `manifest` at revision 1, with the other kinds that came with it | Added "Weekly sync" |
| later revisions of a meeting's kinds | Updated "Weekly sync": tags, summary |
| `audio-mic` / `audio-system` | Uploaded audio for "Weekly sync" (412 MB) |
| a tombstone (`deleted`) | Deleted "Weekly sync" |
| a library blob (`tag-list`, `voice/<id>`) | Updated the tag list / Updated a voice |
| a finished job the Mac ran (below) | Reprocessed "Weekly sync" (done or failed) |

Rows for the same meeting, close together in time, fold into one entry, so recording one
meeting, which writes up to ten kinds, reads as one "Added" line, not ten. Each entry opens to
the kinds it wrote, with revision and size, like an assistant call opens to its arguments.

**Titles come from the browser.** The vault has only meeting ids. An unlocked browser fetches
the manifests of the meetings on screen through the existing batch read (`POST
/api/v1/meetings/blobs`) and decrypts them, as the meeting list does. A meeting deleted and
purged since shows as "a deleted meeting". A locked browser shows the Unlock card instead of
the log, as an assistant's page does.

**Not logged:** what a Mac downloads or reads. Every Mac downloads every meeting to sync, so a
read log would be large and say little; it would also be new logging on every request. Out of
scope for now (§6).

## 2. Vault changes

- **`GET /api/v1/devices/:id/activity?before=<seq>&limit=<n>`** (owner only): the Mac's
  `changes` rows in the last 90 days, newest first, `limit` at most 500 (default 200), and
  `nextCursor` (the last row's `seq`) when there are more. Plus the jobs it finished in the same
  window (`id`, `meetingId`, `outcome`, `finishedAt`), on the first page only.
- **Index** `changes(device_id, at)`, so the query does not scan the whole log.
- **Jobs remember who ran them:** a `finished_by_device_id` column, set when a job completes or
  lapses, alongside clearing the lease as today.
- **`GET /api/v1/devices`** adds `changesThisWeek` and `changesIn90Days` for each Mac (counts of
  its change rows), and drops Macs revoked more than 90 days ago.
- **Pruning:** reading the device list deletes `Device` rows revoked more than 90 days ago (the
  vault has no daily job; browser sessions are swept the same way). Their
  `changes` rows stay: the change log belongs to sync, and `deviceId` has no foreign key.
- One migration, `0008_device_activity`: the index and the job column.

## 3. The pages

**Devices list** (`/devices`): one list of `CardRow size="large"` link rows on the page, active
Macs first by last seen, then revoked ones. Each row:

- the Mac's name, with a yellow **Revoked** chip on the right once revoked;
- "Last seen 2 hours ago · 14 changes this week · enrolled 11/15/2026", or, once revoked,
  "Last seen 4 days ago · revoked 12/3/2026".

The per-row Rename and Revoke buttons go; both move to the Mac's page.

**A Mac's page** (`/devices/:id`):

- **Card**, laid out like an assistant's: the name as a large heading, a divider, then enrolled,
  last seen, changes this week, changes in the last 90 days, and the revoked date once revoked.
  On phones a revoked Mac also shows the Revoked chip in the card.
- **Page actions:** **Revoke** (danger) for an active Mac, with the existing confirmation;
  **Revoked** (warning) for a revoked one, opening an explanation ("This Mac can no longer sync.
  Its meetings stay in the library. To use it again, enrol it again from Scribe on that Mac.");
  **Rename** in the menu, through the same dialog as assistants but with no "leave blank" line,
  since a blank name is refused.
- **Log:** entries grouped into sessions (no gap over 15 minutes, as for assistants), each a
  collapsible card: the sentence in the header; opened, the kinds written with revision and
  size, and the time. Older pages load as the list scrolls near its end.
- **Not found:** "It may have been revoked more than 90 days ago."

## 4. Shared parts

The assistant page's session grouping (`bySession`, `sessionHeading`), infinite scroll and
collapsible-card layout move into shared pieces both pages use, rather than being copied.

## 5. Demo data

The demo vault's Macs already have change rows from the seed script. The script gains a revoked
Mac and some later edits (tags, a reprocess, a delete) so each kind of entry shows.

## 6. Not in this version

- Logging what a Mac reads or downloads.
- Sealed details: there is nothing secret in the log beyond what the change log already holds.
- Alerts, such as a Mac deleting many meetings at once.
- Browser-session writes (rename a speaker in the browser, once editing exists) in any log.
