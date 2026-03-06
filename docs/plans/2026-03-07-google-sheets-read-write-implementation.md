# Google Sheets Read/Write Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add 7 Google Sheets MCP tools (read, write, append, create, add/delete tabs, format) via gateway-proxied IPC, plus upgrade OAuth scope for write access.

**Architecture:** Container MCP tools write IPC task files, gateway picks them up and calls Google Sheets API with user OAuth tokens, writes results back via IPC. Same pattern as existing Gmail/Drive/Calendar tools.

**Tech Stack:** googleapis (already installed), Google Sheets API v4, zod for MCP tool schemas.

**Design doc:** `docs/plans/2026-03-07-google-sheets-read-write-design.md`

**Repo:** `BaseThesis-Labs/proactive-agents` (main branch)

**Important context:** This is a remote repo. You need to clone or have a local copy to work. The three files to modify are:
- `gateway/src/api.ts`
- `gateway/src/google-tasks.ts`
- `container/agent-runner/src/ipc-mcp-stdio.ts`

---

## Task 1: OAuth Scope Upgrade

**Files:**
- Modify: `gateway/src/api.ts` — the `generateAuthUrl` scope array

**Step 1: Change the scope**

Find the line:
```typescript
'https://www.googleapis.com/auth/spreadsheets.readonly',
```

Replace with:
```typescript
'https://www.googleapis.com/auth/spreadsheets',
```

This is in the `app.get('/api/auth/google/url', ...)` handler's `oauth2.generateAuthUrl` call.

**Step 2: Verify the change**

Run: `cd gateway && npx tsc --noEmit`
Expected: No type errors

**Step 3: Commit**

```bash
git add gateway/src/api.ts
git commit -m "feat(sheets): upgrade OAuth scope from readonly to read+write"
```

---

## Task 2: Gateway Handlers — parseA1Range Helper + Read Operations

**Files:**
- Modify: `gateway/src/google-tasks.ts` — add helper and two handler functions

**Step 1: Add the parseA1Range helper**

Add this after the existing import block and before the Gmail section. This helper converts A1 notation (e.g. `Sheet1!A1:D10`) into a Google `GridRange` object:

```typescript
// ─── Sheets Helpers ───

function columnLetterToIndex(col: string): number {
  let index = 0;
  for (let i = 0; i < col.length; i++) {
    index = index * 26 + (col.charCodeAt(i) - 64);
  }
  return index - 1; // 0-based
}

interface GridRange {
  sheetId: number;
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
}

async function parseA1Range(
  userId: string,
  spreadsheetId: string,
  range: string,
): Promise<GridRange> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });

  // Parse "Sheet1!A1:D10" or "A1:D10"
  let tabName = 'Sheet1';
  let cellRange = range;
  if (range.includes('!')) {
    const parts = range.split('!');
    tabName = parts[0].replace(/^'+|'+$/g, '');
    cellRange = parts[1];
  }

  // Get sheetId from tab name
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,title))',
  });
  const tab = (meta.data.sheets || []).find(
    (s) => s.properties?.title === tabName,
  );
  if (!tab?.properties?.sheetId && tab?.properties?.sheetId !== 0) {
    throw new Error(`Tab "${tabName}" not found`);
  }

  // Parse cell range "A1:D10" or "A1"
  const match = cellRange.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!match) {
    throw new Error(`Invalid range format: ${cellRange}`);
  }

  const startCol = columnLetterToIndex(match[1]);
  const startRow = parseInt(match[2], 10) - 1; // 0-based
  const endCol = match[3] ? columnLetterToIndex(match[3]) + 1 : startCol + 1;
  const endRow = match[4] ? parseInt(match[4], 10) : startRow + 1;

  return {
    sheetId: tab.properties.sheetId,
    startRowIndex: startRow,
    endRowIndex: endRow,
    startColumnIndex: startCol,
    endColumnIndex: endCol,
  };
}
```

**Step 2: Add sheetsReadRange handler**

```typescript
// ─── Sheets ───

async function sheetsReadRange(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = data.spreadsheetId as string;
  const range = data.range as string;

  if (!spreadsheetId || !range) {
    return { success: false, message: 'Missing spreadsheetId or range' };
  }

  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  return {
    success: true,
    message: `Read ${res.data.values?.length || 0} rows`,
    data: { values: res.data.values || [] },
  };
}
```

**Step 3: Add sheetsGetMetadata handler**

```typescript
async function sheetsGetMetadata(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = data.spreadsheetId as string;

  if (!spreadsheetId) {
    return { success: false, message: 'Missing spreadsheetId' };
  }

  const res = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'spreadsheetUrl,sheets(properties),namedRanges',
  });

  const tabs = (res.data.sheets || []).map((s) => ({
    sheetId: s.properties?.sheetId,
    title: s.properties?.title,
    rowCount: s.properties?.gridProperties?.rowCount,
    columnCount: s.properties?.gridProperties?.columnCount,
    frozenRowCount: s.properties?.gridProperties?.frozenRowCount || 0,
    frozenColumnCount: s.properties?.gridProperties?.frozenColumnCount || 0,
  }));

  return {
    success: true,
    message: `Spreadsheet has ${tabs.length} tabs`,
    data: {
      spreadsheetUrl: res.data.spreadsheetUrl,
      tabs,
      namedRanges: res.data.namedRanges || [],
    },
  };
}
```

**Step 4: Verify compilation**

Run: `cd gateway && npx tsc --noEmit`
Expected: No type errors

**Step 5: Commit**

```bash
git add gateway/src/google-tasks.ts
git commit -m "feat(sheets): add parseA1Range helper, sheetsReadRange, sheetsGetMetadata"
```

---

## Task 3: Gateway Handlers — Write Operations

**Files:**
- Modify: `gateway/src/google-tasks.ts` — add two handler functions after the read operations

**Step 1: Add sheetsWriteRange handler**

```typescript
async function sheetsWriteRange(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = data.spreadsheetId as string;
  const range = data.range as string;
  const values = data.values as unknown[][];

  if (!spreadsheetId || !range || !values) {
    return { success: false, message: 'Missing spreadsheetId, range, or values' };
  }

  const res = await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });

  return {
    success: true,
    message: `Updated ${res.data.updatedCells} cells`,
    data: { updatedCells: res.data.updatedCells, updatedRange: res.data.updatedRange },
  };
}
```

**Step 2: Add sheetsAppendRows handler**

```typescript
async function sheetsAppendRows(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = data.spreadsheetId as string;
  const tabName = data.tabName as string;
  const values = data.values as unknown[][];

  if (!spreadsheetId || !tabName || !values) {
    return { success: false, message: 'Missing spreadsheetId, tabName, or values' };
  }

  const range = `'${tabName}'!A:A`;
  const res = await sheets.spreadsheets.values.append({
    spreadsheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });

  return {
    success: true,
    message: `Appended ${values.length} rows`,
    data: {
      updatedRange: res.data.updates?.updatedRange,
      updatedRows: res.data.updates?.updatedRows,
    },
  };
}
```

**Step 3: Verify compilation**

Run: `cd gateway && npx tsc --noEmit`
Expected: No type errors

**Step 4: Commit**

```bash
git add gateway/src/google-tasks.ts
git commit -m "feat(sheets): add sheetsWriteRange, sheetsAppendRows handlers"
```

---

## Task 4: Gateway Handlers — Structural Operations

**Files:**
- Modify: `gateway/src/google-tasks.ts` — add three handler functions

**Step 1: Add sheetsCreate handler**

```typescript
async function sheetsCreate(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const title = data.title as string;
  const tabNames = (data.tabNames as string[]) || ['Sheet1'];

  if (!title) {
    return { success: false, message: 'Missing title' };
  }

  const res = await sheets.spreadsheets.create({
    requestBody: {
      properties: { title },
      sheets: tabNames.map((name) => ({ properties: { title: name } })),
    },
  });

  return {
    success: true,
    message: `Created spreadsheet "${title}"`,
    data: {
      spreadsheetId: res.data.spreadsheetId,
      spreadsheetUrl: res.data.spreadsheetUrl,
    },
  };
}
```

**Step 2: Add sheetsAddTab handler**

```typescript
async function sheetsAddTab(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = data.spreadsheetId as string;
  const tabName = data.tabName as string;

  if (!spreadsheetId || !tabName) {
    return { success: false, message: 'Missing spreadsheetId or tabName' };
  }

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{ addSheet: { properties: { title: tabName } } }],
    },
  });

  return { success: true, message: `Added tab "${tabName}"` };
}
```

**Step 3: Add sheetsDeleteTab handler**

```typescript
async function sheetsDeleteTab(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = data.spreadsheetId as string;
  const tabName = data.tabName as string;

  if (!spreadsheetId || !tabName) {
    return { success: false, message: 'Missing spreadsheetId or tabName' };
  }

  // Resolve tab name to sheetId
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,title))',
  });
  const tab = (meta.data.sheets || []).find(
    (s) => s.properties?.title === tabName,
  );
  if (!tab?.properties?.sheetId && tab?.properties?.sheetId !== 0) {
    return { success: false, message: `Tab "${tabName}" not found` };
  }

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{ deleteSheet: { sheetId: tab.properties.sheetId } }],
    },
  });

  return { success: true, message: `Deleted tab "${tabName}"` };
}
```

**Step 4: Verify compilation**

Run: `cd gateway && npx tsc --noEmit`
Expected: No type errors

**Step 5: Commit**

```bash
git add gateway/src/google-tasks.ts
git commit -m "feat(sheets): add sheetsCreate, sheetsAddTab, sheetsDeleteTab handlers"
```

---

## Task 5: Gateway Handlers — Formatting + Scope Error Handling

**Files:**
- Modify: `gateway/src/google-tasks.ts` — add format handler and wrap all sheets handlers with scope error detection

**Step 1: Add sheetsFormatRange handler**

```typescript
function hexToRgb(hex: string): { red: number; green: number; blue: number } {
  const h = hex.replace('#', '');
  return {
    red: parseInt(h.substring(0, 2), 16) / 255,
    green: parseInt(h.substring(2, 4), 16) / 255,
    blue: parseInt(h.substring(4, 6), 16) / 255,
  };
}

async function sheetsFormatRange(userId: string, data: Record<string, unknown>): Promise<TaskResult> {
  const spreadsheetId = data.spreadsheetId as string;
  const range = data.range as string;
  const format = data.format as Record<string, unknown>;

  if (!spreadsheetId || !range || !format) {
    return { success: false, message: 'Missing spreadsheetId, range, or format' };
  }

  const gridRange = await parseA1Range(userId, spreadsheetId, range);

  // Build CellFormat from simple format object
  const cellFormat: Record<string, unknown> = {};
  const fields: string[] = [];

  if (format.bold !== undefined || format.italic !== undefined || format.font_size !== undefined) {
    const textFormat: Record<string, unknown> = {};
    if (format.bold !== undefined) { textFormat.bold = format.bold; fields.push('userEnteredFormat.textFormat.bold'); }
    if (format.italic !== undefined) { textFormat.italic = format.italic; fields.push('userEnteredFormat.textFormat.italic'); }
    if (format.font_size !== undefined) { textFormat.fontSize = format.font_size; fields.push('userEnteredFormat.textFormat.fontSize'); }
    if (format.text_color) {
      textFormat.foregroundColorStyle = { rgbColor: hexToRgb(format.text_color as string) };
      fields.push('userEnteredFormat.textFormat.foregroundColorStyle');
    }
    cellFormat.textFormat = textFormat;
  }

  if (format.bg_color) {
    cellFormat.backgroundColorStyle = { rgbColor: hexToRgb(format.bg_color as string) };
    fields.push('userEnteredFormat.backgroundColorStyle');
  }

  if (format.number_format) {
    cellFormat.numberFormat = { type: 'NUMBER', pattern: format.number_format as string };
    fields.push('userEnteredFormat.numberFormat');
  }

  if (format.horizontal_alignment) {
    cellFormat.horizontalAlignment = (format.horizontal_alignment as string).toUpperCase();
    fields.push('userEnteredFormat.horizontalAlignment');
  }

  if (fields.length === 0) {
    return { success: false, message: 'No format fields specified' };
  }

  const auth = getAuthClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        repeatCell: {
          range: gridRange,
          cell: { userEnteredFormat: cellFormat },
          fields: fields.join(','),
        },
      }],
    },
  });

  return { success: true, message: `Formatted range ${range}` };
}
```

**Step 2: Add scope error wrapper**

Add a helper that wraps all sheets handlers to catch 403 and return a friendly message:

```typescript
async function withSheetsErrorHandling(
  fn: () => Promise<TaskResult>,
): Promise<TaskResult> {
  try {
    return await fn();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('insufficientPermissions') || message.includes('403')) {
      return {
        success: false,
        message: 'Google Sheets write access required. Please re-authenticate at getsynth.io to grant permission.',
      };
    }
    throw err;
  }
}
```

**Step 3: Verify compilation**

Run: `cd gateway && npx tsc --noEmit`
Expected: No type errors

**Step 4: Commit**

```bash
git add gateway/src/google-tasks.ts
git commit -m "feat(sheets): add sheetsFormatRange handler and scope error handling"
```

---

## Task 6: Gateway Dispatcher — Wire Up All Sheets Handlers

**Files:**
- Modify: `gateway/src/google-tasks.ts` — add 8 cases to the `switch` block in `handleTask`

**Step 1: Add dispatcher cases**

In the `handleTask` function's `switch (type)` block, add these cases before the `default:` case. Each case wraps the handler call in `withSheetsErrorHandling`:

```typescript
      case 'gw_sheets_read_range':
        result = await withSheetsErrorHandling(() => sheetsReadRange(userId, data));
        break;
      case 'gw_sheets_get_metadata':
        result = await withSheetsErrorHandling(() => sheetsGetMetadata(userId, data));
        break;
      case 'gw_sheets_write_range':
        result = await withSheetsErrorHandling(() => sheetsWriteRange(userId, data));
        break;
      case 'gw_sheets_append_rows':
        result = await withSheetsErrorHandling(() => sheetsAppendRows(userId, data));
        break;
      case 'gw_sheets_create':
        result = await withSheetsErrorHandling(() => sheetsCreate(userId, data));
        break;
      case 'gw_sheets_add_tab':
        result = await withSheetsErrorHandling(() => sheetsAddTab(userId, data));
        break;
      case 'gw_sheets_delete_tab':
        result = await withSheetsErrorHandling(() => sheetsDeleteTab(userId, data));
        break;
      case 'gw_sheets_format_range':
        result = await withSheetsErrorHandling(() => sheetsFormatRange(userId, data));
        break;
```

**Step 2: Verify compilation**

Run: `cd gateway && npx tsc --noEmit`
Expected: No type errors

**Step 3: Commit**

```bash
git add gateway/src/google-tasks.ts
git commit -m "feat(sheets): wire up sheets handlers in dispatcher"
```

---

## Task 7: MCP Tools — Read Operations

**Files:**
- Modify: `container/agent-runner/src/ipc-mcp-stdio.ts` — add two MCP tool definitions

**Step 1: Add sheets_read_range tool**

Add after the existing `get_environment_scan` tool definition, before the `// Start the stdio transport` line:

```typescript
// ─── Google Sheets Tools ───

server.tool(
  'sheets_read_range',
  'Read cell values from a Google Sheets range. Returns a 2D array of values. Use sheets_get_metadata first to understand the sheet structure.',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID (from the URL or from drive_list)'),
    range: z.string().describe('A1 notation range (e.g., "Sheet1!A1:D10", "Sheet1!A:A" for full column)'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-read');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_read_range',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      range: args.range,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data, null, 2)}`
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 2: Add sheets_get_metadata tool**

```typescript
server.tool(
  'sheets_get_metadata',
  'Get spreadsheet structure: tab names, row/column counts, frozen rows/cols, named ranges, and URL. Use this before reading or writing to understand the layout.',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-meta');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_get_metadata',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data, null, 2)}`
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 3: Verify compilation**

Run: `cd container/agent-runner && npx tsc --noEmit`
Expected: No type errors

**Step 4: Commit**

```bash
git add container/agent-runner/src/ipc-mcp-stdio.ts
git commit -m "feat(sheets): add sheets_read_range, sheets_get_metadata MCP tools"
```

---

## Task 8: MCP Tools — Write Operations

**Files:**
- Modify: `container/agent-runner/src/ipc-mcp-stdio.ts` — add two MCP tool definitions

**Step 1: Add sheets_write_range tool**

```typescript
server.tool(
  'sheets_write_range',
  'Write values to a specific range in a Google Sheet (overwrites existing content). Values are interpreted as user-entered (formulas like =SUM() and number formats like $100 work).',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID'),
    range: z.string().describe('A1 notation range to write to (e.g., "Sheet1!A1:C3")'),
    values: z.array(z.array(z.unknown())).describe('2D array of values to write. Each inner array is a row. Example: [["Name", "Age"], ["Alice", 30]]'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-write');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_write_range',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      range: args.range,
      values: args.values,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 2: Add sheets_append_rows tool**

```typescript
server.tool(
  'sheets_append_rows',
  'Append rows after existing data in a Google Sheet tab. Automatically detects the last row and adds below it.',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID'),
    tab_name: z.string().describe('Name of the tab to append to (e.g., "Sheet1")'),
    values: z.array(z.array(z.unknown())).describe('2D array of rows to append. Each inner array is a row.'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-append');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_append_rows',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      tabName: args.tab_name,
      values: args.values,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 3: Verify compilation**

Run: `cd container/agent-runner && npx tsc --noEmit`
Expected: No type errors

**Step 4: Commit**

```bash
git add container/agent-runner/src/ipc-mcp-stdio.ts
git commit -m "feat(sheets): add sheets_write_range, sheets_append_rows MCP tools"
```

---

## Task 9: MCP Tools — Structural Operations

**Files:**
- Modify: `container/agent-runner/src/ipc-mcp-stdio.ts` — add three MCP tool definitions

**Step 1: Add sheets_create tool**

```typescript
server.tool(
  'sheets_create',
  'Create a new Google Sheets spreadsheet. Returns the spreadsheet ID and URL.',
  {
    title: z.string().describe('Title for the new spreadsheet'),
    tab_names: z.array(z.string()).optional().describe('Optional list of tab names to create (defaults to ["Sheet1"])'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-create');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_create',
      requestId,
      title: args.title,
      tabNames: args.tab_names,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? `${result.message}\n${JSON.stringify(result.data)}`
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 2: Add sheets_add_tab tool**

```typescript
server.tool(
  'sheets_add_tab',
  'Add a new tab (sheet) to an existing Google Sheets spreadsheet.',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID'),
    tab_name: z.string().describe('Name for the new tab'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-addtab');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_add_tab',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      tabName: args.tab_name,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? result.message
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 3: Add sheets_delete_tab tool**

```typescript
server.tool(
  'sheets_delete_tab',
  'Delete a tab (sheet) from a Google Sheets spreadsheet. Cannot delete the last remaining tab.',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID'),
    tab_name: z.string().describe('Name of the tab to delete'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-deltab');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_delete_tab',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      tabName: args.tab_name,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? result.message
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 4: Verify compilation**

Run: `cd container/agent-runner && npx tsc --noEmit`
Expected: No type errors

**Step 5: Commit**

```bash
git add container/agent-runner/src/ipc-mcp-stdio.ts
git commit -m "feat(sheets): add sheets_create, sheets_add_tab, sheets_delete_tab MCP tools"
```

---

## Task 10: MCP Tools — Formatting

**Files:**
- Modify: `container/agent-runner/src/ipc-mcp-stdio.ts` — add one MCP tool definition

**Step 1: Add sheets_format_range tool**

```typescript
server.tool(
  'sheets_format_range',
  'Apply formatting to a range in a Google Sheet. All format fields are optional — only specified fields are applied.',
  {
    spreadsheet_id: z.string().describe('Google Sheets spreadsheet ID'),
    range: z.string().describe('A1 notation range to format (e.g., "Sheet1!A1:D1")'),
    format: z.object({
      bold: z.boolean().optional().describe('Make text bold'),
      italic: z.boolean().optional().describe('Make text italic'),
      font_size: z.number().optional().describe('Font size in points'),
      bg_color: z.string().optional().describe('Background color as hex (e.g., "#4285F4")'),
      text_color: z.string().optional().describe('Text color as hex (e.g., "#FFFFFF")'),
      number_format: z.string().optional().describe('Number format pattern (e.g., "#,##0.00", "$#,##0")'),
      horizontal_alignment: z.string().optional().describe('Horizontal alignment: "LEFT", "CENTER", or "RIGHT"'),
    }).describe('Formatting options to apply'),
  },
  async (args) => {
    const requestId = generateRequestId('gw-sheets-format');
    writeIpcFile(TASKS_DIR, {
      type: 'gw_sheets_format_range',
      requestId,
      spreadsheetId: args.spreadsheet_id,
      range: args.range,
      format: args.format,
      groupFolder,
      timestamp: new Date().toISOString(),
    });

    const result = await waitForGwResult(requestId);
    return {
      content: [{ type: 'text' as const, text: result.success
        ? result.message
        : result.message }],
      isError: !result.success,
    };
  },
);
```

**Step 2: Verify compilation**

Run: `cd container/agent-runner && npx tsc --noEmit`
Expected: No type errors

**Step 3: Commit**

```bash
git add container/agent-runner/src/ipc-mcp-stdio.ts
git commit -m "feat(sheets): add sheets_format_range MCP tool"
```

---

## Task 11: Build, Deploy, and Verify

**Step 1: Build gateway**

```bash
cd gateway && npm run build
```

Expected: Clean compilation, no errors.

**Step 2: Build container**

```bash
cd container && ./build.sh
```

Expected: Docker image builds successfully.

**Step 3: Final commit**

```bash
git add -A
git commit -m "feat(sheets): Google Sheets read/write — 7 MCP tools, gateway handlers, OAuth scope upgrade

Adds full Google Sheets manipulation:
- Read: sheets_read_range, sheets_get_metadata
- Write: sheets_write_range, sheets_append_rows
- Structural: sheets_create, sheets_add_tab, sheets_delete_tab
- Formatting: sheets_format_range

All operations are gateway-proxied via IPC (tokens never enter containers).
OAuth scope upgraded from spreadsheets.readonly to spreadsheets.
Existing users re-consent on first write attempt."
```

**Step 4: Push and deploy to EC2**

This depends on the deployment setup — ask the user for the deployment procedure.
