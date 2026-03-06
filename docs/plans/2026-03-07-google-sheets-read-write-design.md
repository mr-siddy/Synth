# Google Sheets Read/Write + Local XLSX Design

Date: 2026-03-07

## Summary

Add Google Sheets read/write capability through the existing gateway-proxied IPC pattern. Seven new MCP tools in the container, corresponding handlers in the gateway. Local xlsx handling via existing exceljs + Bash (no new tools needed).

## Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Interaction model | Gateway-proxied (IPC) | Consistent with Gmail/Drive/Calendar. Tokens stay on gateway. |
| Operation granularity | Cell-level + structural | Read, write, append, create, add/delete tabs, format. Batch not needed yet. |
| Local xlsx | Agent uses Bash + exceljs | Already a dependency. No MCP wrapper needed. |
| OAuth scope upgrade | Re-consent on next use | Simplest. Existing users re-auth when they hit a 403. |

## Architecture

```
Agent (container)                    Gateway (host)
-----------------                    --------------
sheets_read_range ----> IPC task --> google-tasks.ts --> Sheets API
sheets_get_metadata                  (user OAuth)
sheets_write_range                        |
sheets_append_rows                        v
sheets_create                       IPC result file
sheets_add_tab                           |
sheets_delete_tab   <-- gw_results <-----+
sheets_format_range
```

No new files. No new dependencies. Three files changed.

## Files Changed

| File | Change |
|------|--------|
| `gateway/src/api.ts` | OAuth scope: `spreadsheets.readonly` -> `spreadsheets` |
| `gateway/src/google-tasks.ts` | 8 new functions (7 handlers + A1-to-GridRange helper) + 7 dispatcher cases |
| `container/agent-runner/src/ipc-mcp-stdio.ts` | 7 new MCP tool definitions |

## MCP Tools (Container Side)

### Read Operations

**`sheets_read_range`**
- Params: `spreadsheet_id` (string), `range` (string, A1 notation e.g. `Sheet1!A1:D10`)
- Returns: `{ values: string[][] }` — 2D array of cell values
- IPC type: `gw_sheets_read_range`

**`sheets_get_metadata`**
- Params: `spreadsheet_id` (string)
- Returns: tab names, grid dimensions, frozen rows/cols, named ranges, spreadsheet URL
- IPC type: `gw_sheets_get_metadata`

### Write Operations

**`sheets_write_range`**
- Params: `spreadsheet_id` (string), `range` (string), `values` (2D array)
- Uses `valueInputOption: 'USER_ENTERED'` (formulas and number formats interpreted)
- Returns: `{ updatedCells, updatedRange }`
- IPC type: `gw_sheets_write_range`

**`sheets_append_rows`**
- Params: `spreadsheet_id` (string), `tab_name` (string), `values` (2D array)
- Appends below existing data using range `{tabName}!A:A`
- Returns: `{ updatedRange, updatedRows }`
- IPC type: `gw_sheets_append_rows`

### Structural Operations

**`sheets_create`**
- Params: `title` (string), `tab_names` (optional string array, defaults to `["Sheet1"]`)
- Returns: `{ spreadsheetId, spreadsheetUrl }`
- IPC type: `gw_sheets_create`

**`sheets_add_tab`**
- Params: `spreadsheet_id` (string), `tab_name` (string)
- IPC type: `gw_sheets_add_tab`

**`sheets_delete_tab`**
- Params: `spreadsheet_id` (string), `tab_name` (string)
- Resolves tab name to sheetId via metadata internally
- IPC type: `gw_sheets_delete_tab`

### Formatting

**`sheets_format_range`**
- Params: `spreadsheet_id` (string), `range` (string), `format` (object)
- Format fields (all optional): `bold`, `italic`, `font_size`, `bg_color` (hex), `text_color` (hex), `number_format`, `horizontal_alignment`
- Uses `batchUpdate` with `repeatCell` request
- Parses A1 notation into `GridRange` using helper
- IPC type: `gw_sheets_format_range`

## Gateway Handlers (Host Side)

All handlers in `google-tasks.ts` using the existing `getAuthClient(userId)` pattern.

**`sheetsReadRange`** — `sheets.spreadsheets.values.get()`. Empty cells returned as empty strings.

**`sheetsGetMetadata`** — `sheets.spreadsheets.get()` with fields `sheets(properties),namedRanges,spreadsheetUrl`.

**`sheetsWriteRange`** — `sheets.spreadsheets.values.update()` with `valueInputOption: 'USER_ENTERED'`.

**`sheetsAppendRows`** — `sheets.spreadsheets.values.append()` on range `{tabName}!A:A`.

**`sheetsCreate`** — `sheets.spreadsheets.create()` with title and optional sheet properties.

**`sheetsAddTab`** — `sheets.spreadsheets.batchUpdate()` with `addSheet` request.

**`sheetsDeleteTab`** — Resolves tab name to sheetId via `get()`, then `batchUpdate()` with `deleteSheet`.

**`sheetsFormatRange`** — `sheets.spreadsheets.batchUpdate()` with `repeatCell`. Converts simple format object to Google `CellFormat`. Uses `parseA1Range()` helper to convert A1 notation to `GridRange`.

**`parseA1Range` helper** — Converts `Sheet1!A1:D10` into `{ sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex }`. Resolves tab name to sheetId via metadata.

### Dispatcher Cases

```
gw_sheets_read_range    -> sheetsReadRange
gw_sheets_get_metadata  -> sheetsGetMetadata
gw_sheets_write_range   -> sheetsWriteRange
gw_sheets_append_rows   -> sheetsAppendRows
gw_sheets_create        -> sheetsCreate
gw_sheets_add_tab       -> sheetsAddTab
gw_sheets_delete_tab    -> sheetsDeleteTab
gw_sheets_format_range  -> sheetsFormatRange
```

## OAuth Scope Change

In `gateway/src/api.ts`, the `generateAuthUrl` scope array:

```
- 'https://www.googleapis.com/auth/spreadsheets.readonly'
+ 'https://www.googleapis.com/auth/spreadsheets'
```

### Existing User Re-consent Flow

1. User tries a write operation (e.g. `sheets_write_range`)
2. Gateway calls Sheets API with old readonly token
3. Google returns `403 insufficientPermissions`
4. Handler catches this, returns: "Google Sheets write access required. Please re-authenticate at getsynth.io to grant permission."
5. Agent relays message to user via Telegram
6. User re-auths at getsynth.io -> new consent screen -> new refresh token stored
7. Subsequent write operations work

### Fallback for Non-re-authed Users

Agent can still: download sheet as xlsx via `drive_download`, modify locally with exceljs via Bash, upload via `drive_upload`. Creates a new file rather than editing in-place, but functional.

## Local XLSX Handling

No new tools. The agent writes Node.js scripts using `exceljs` (already a container dependency) via the Bash tool. Example:

```javascript
const ExcelJS = require('exceljs');
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile('/workspace/group/downloads/report.xlsx');
const ws = wb.getWorksheet('Sheet1');
ws.getCell('C3').value = 45000;
await wb.xlsx.writeFile('/workspace/group/report-updated.xlsx');
```

Then uses `send_message` (with file attachment) or `drive_upload` to deliver.

## Example Flows

### Update existing Google Sheet in-place

```
1. sheets_get_metadata(id)           -> learn structure
2. sheets_read_range("Sheet1!A1:F1") -> get headers
3. sheets_read_range("Sheet1!A:A")   -> find target row
4. sheets_write_range("Sheet1!C3", [["45000"]]) -> write value
```

### Create formatted report

```
1. sheets_create("Week 10 Report", ["Tasks"])
2. sheets_write_range("Tasks!A1:C1", [["Task", "Status", "Due"]])
3. sheets_format_range("Tasks!A1:C1", { bold: true, bg_color: "#4285F4", text_color: "#FFFFFF" })
4. sheets_append_rows("Tasks", [[...task data...]])
5. send_message("Report ready: {url}")
```

### Modify email attachment locally

```
1. gmail_download_attachment(...)     -> gets .xlsx
2. Bash: exceljs script to read, compute, add summary tab
3. send_message(file_path: "updated.xlsx") or drive_upload(...)
```
