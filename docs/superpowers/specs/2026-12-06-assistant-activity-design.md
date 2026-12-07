# Assistant activity: a viewable log of what each assistant did

Status: approved by Simon (2026-12-06).

## Intent

An assistant connected over MCP can search and read every meeting. The Assistants page says
when each one was connected and last used, but not what it did. This adds a log of every tool
call an assistant makes, viewable per assistant in the web library.

Decided with Simon (2026-12-06):

- **Sealed details.** The time, the assistant, the tool and the outcome are plain, so the vault
  can sort and prune the log. What the call asked for and what it got back (search text, dates,
  meeting titles, line numbers) is sealed under the Library Key and read only in an unlocked
  browser, the same as meetings.
- **Kept for 90 days.**
- **Kept after Disconnect**, for the 90 days, under "Disconnected" on Assistants.
- **A page per assistant**, `/assistants/:clientId`, linked from its card.

## What exists today

- `mcp/handler.ts` opens the Library Key for the length of one MCP request (`withLibraryKey`)
  and zeroes it after; `mcp/server.ts` answers `tools/call` through `callTool` in `mcp/tools.ts`.
- `callToolRecordingAccess` already returns which arguments a call read (`Arguments.read`).
- Results are one JSON text block (`reply`), whose payloads (`mcp/queries/payloads.ts`) carry
  `meeting_id`, `title` and utterance indexes.
- A grant (`McpGrant`) is the owner's approval and cascades away on Disconnect. Its client
  (`McpClient`) row survives Disconnect once ever approved (`lastGrantedAt`), and a reconnect of
  the same client makes a new grant for the same `clientId`.
- `GET /api/v1/mcp/grants` lists grants for the Assistants page; reset wipes clients and grants.

## 1. What is recorded

One entry per `tools/call`, the only request that touches meetings. `initialize`, `tools/list`
and token refreshes are not logged; `lastUsedAt` on the grant already covers "is it alive".

Plain columns, in a new table `assistant_calls`:

| Column        | What                                                                 |
| ------------- | -------------------------------------------------------------------- |
| `id`          | random UUID                                                          |
| `library_id`  | FK to the library, cascade (a reset wipes the log)                   |
| `client_id`   | the assistant, **no FK**: the log outlives the grant                 |
| `at`          | when the call arrived (ms)                                           |
| `tool`        | the tool name, or `unknown` for a name the vault does not serve      |
| `outcome`     | `ok`, `error` (a `QueryError`: bad arguments, no such meeting), `failed` (a bug on our side) |
| `duration_ms` | how long the vault took                                              |
| `details`     | sealed JSON, below                                                   |

Indexed on `(library_id, client_id, at)`.

Sealed `details`, AAD `<libraryId>/assistant-calls/<id>` (the shape of the other AADs) so an entry
cannot be moved to another row or library:

```json
{
  "arguments": { "query": "budget", "from": "2026-11-01" },
  "returned": [
    { "meetingId": "…", "title": "Weekly sync", "utterances": [12, 40, 41] }
  ],
  "counts": { "meetings": 3, "hits": 12, "utterances": 0 },
  "error": "No meeting with id …",
  "bytes": 18234
}
```

- **`arguments`**: only the parameters the tool declares (`Arguments.read`), strings cut to 500
  characters and lists to 50 items. A stray parameter is not stored.
- **`returned`**: read from the result payload, per tool: `list_meetings` and `search_transcripts`
  list their meetings (search with the hit utterances, first 20 per meeting); `get_transcript`
  its meeting and the first and last index it returned; `get_meeting` and `list_speakers` their
  meeting. Titles are copied in, so the log still reads after a meeting is deleted. At most 100
  meetings per entry; `counts` keeps the true totals.
- **`error`**: the `QueryError` message the assistant saw; nothing for `failed` (the vault never
- **`requestedTool`**: for a tool the vault does not serve, the name asked for. The plain
  `tool` column says `unknown`, since the name is the assistant's own text.
  tells the assistant why, and the log does not keep a stack either).

### When it is written

Inside the request, after the tool returns and **before the response is sent**, while the
Library Key is still open. If the insert fails the call fails (an MCP internal error), so no
assistant can read a meeting without an entry. Sealing costs one AES-GCM pass over a few KB.

### Retention

At most 90 days: every write deletes entries older than that, and the routes never list them. A hard cap of 50,000 entries per library (the oldest go first) bounds
a runaway assistant.

## 2. API

Owner routes (`ownerAuth`), next to the existing `/mcp/grants`:

- `GET /api/v1/mcp/assistants`: every client with a live grant **or** a log entry in the last 90
  days: `clientId`, name and website (from the client's registered metadata, already plain),
  `grantId` or null when disconnected, `connectedAt`, `lastUsedAt`, `callCount` and `lastCallAt`.
  The Assistants page moves to this from `/mcp/grants`.
- `GET /api/v1/mcp/assistants/:clientId/calls?before=<cursor>&limit=<≤200>`: newest first, each
  entry's plain columns plus `details` as base64. Cursor is `(at, id)`.

The browser opens `details` with the Library Key it already holds (`lib/seal.ts`).

## 3. The pages

**Assistants** (`/assistants`): each connected assistant's card gains **Activity** in its
header, before Disconnect, and a third detail, "12 calls this week". Below, a **Disconnected**
heading lists assistants with a log but no grant: the same card, "Disconnected 3 days ago",
Activity only.

**An assistant** (`/assistants/:clientId`), back to Assistants:

- A card with the name, website, connected and last used, "214 calls in the last 90 days", and
  Disconnect when connected.
- Then the calls, newest first, one card per day ("Today", "Yesterday", "Tuesday", "3 December").
  Each call is a row: the time, a sentence, and a red `Failed` chip when it did not succeed.
  - `search_transcripts`: Searched for "budget": 12 hits in 3 meetings
  - `list_meetings`: Listed meetings from 1–30 November tagged Work: 25 meetings
  - `get_transcript`: Read "Weekly sync", lines 0–120
  - `get_meeting`: Opened "Weekly sync"
  - `list_speakers`: Listed the speakers in "Weekly sync"
  - an error: the sentence, then the message the assistant saw
- Clicking a row opens it in place: the exact arguments, and each meeting it got back, linked to
  `/meetings/:id`, at the first hit line (`?utterance=N`) for a search.
- Loads 100 calls at a time, with **Show older** at the end.
- Locked, the page shows the Unlock card, as the meeting pages do: without the key a row would
  say only "search_transcripts, 2:14 pm", which is not worth a separate design.

## 4. Testing

- Vault: an entry per call, for each tool and each outcome; nothing logged for `tools/list`; the
  insert failing fails the call; details open with the Library Key and the right AAD and fail
  with another row's; arguments trimmed; retention and cap; the log surviving Disconnect and
  following a reconnect; reset wiping it; the list and page routes, cursor included.
- Client: the sentence for each tool and outcome, day grouping, the row opening with links, the
  Disconnected section, Show older.
- The demo seed gains a few days of calls for the example assistants.

## Not in this version

- Alerts (an assistant suddenly reading everything). The plain `tool` and `outcome` columns
  leave room for them later.
- Logging the owner's own reads in the browser, or the Macs' syncs.
- Export.
