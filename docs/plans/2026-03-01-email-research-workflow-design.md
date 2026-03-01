# Email Research & Analysis Workflow

## Overview

Automated workflow that monitors Gmail in real-time, analyzes qualifying business emails and their attachments, performs deep web research, generates structured xlsx reports on Google Drive, and sends WhatsApp summaries with draft replies for user confirmation.

## Integrations

| Service | Method | Purpose |
|---------|--------|---------|
| Gmail | OAuth (channel) | Read inbox, send replies |
| Google Drive | OAuth (same token) | Push xlsx reports |
| Google Calendar | OAuth (same token) | Check availability, create events |
| LinkedIn | WebSearch (no OAuth) | Sender/company context from public profiles |
| X (Twitter) | `/x-integration` skill | Fetch sender/company social presence |
| WhatsApp | Already connected | Summaries, confirmations |

## OAuth Scopes (Single GCP Project)

- `gmail.readonly` - read incoming mail
- `gmail.send` - send replies after confirmation
- `gmail.modify` - mark processed emails / manage labels
- `drive.file` - create/upload xlsx files
- `calendar.events` - read availability, create events

## Email Filtering

**Process:** Everything in Primary inbox.

**Skip:**
- Labels: Promotions, Social, Updates, Spam
- Patterns: "verification code", "OTP", "no-reply@", newsletter unsubscribes

## Email Classification

| Type | Research Dimensions |
|------|-------------------|
| Pitch deck | Company analysis, market size, competitors, founding team, traction metrics |
| Vendor/sales proposal | Competitive alternatives, pricing comparison, reviews, case studies |
| Client brief/RFP | Industry context, similar projects, scope feasibility, timeline benchmarks |
| Meeting request | Attendee background, agenda context, calendar availability |
| General business query | Topic research, relevant context from previous interactions |

## Processing Pipeline

1. Email arrives in Gmail → channel polls, picks it up
2. Filter check → not promotion/OTP → qualifies
3. Container spawns → receives email content + attachments + OAuth secrets
4. Agent classifies email type
5. Agent downloads and parses attachments (PDF, PPTX, DOCX, XLSX)
6. Agent runs WebSearch research (company, market, sender, LinkedIn, X)
7. Agent fact-checks specific claims from attachments against public data
8. Agent generates xlsx → downloads existing month workbook from Drive → appends → uploads
9. Agent checks Google Calendar for availability
10. Agent sends WhatsApp summary with draft reply
11. User responds with SEND/EDIT/SCHEDULE/SKIP
12. Agent acts on confirmation → container closes

## XLSX Report Structure

### Master Index Sheet ("Dashboard")

One row per processed email, sorted by date descending (newest first).

| Column | Description |
|--------|-------------|
| Date | Email received date |
| Sender | Name + email |
| Company | Sender's company |
| Email Type | Classification (pitch deck, proposal, etc.) |
| Subject | Email subject line |
| Research Score | 1-10 rating |
| Key Takeaway | One-line summary |
| Risk Flags | Notable concerns |
| Suggested Action | Recommended next step |
| Link to Detail Sheet | Internal sheet reference |

New emails append to the top. Agent fetches current month's xlsx from Drive before writing, maintaining a running document per month.

### Per-Email Detail Sheet (named: "YYYY-MM-DD Sender")

- **Header block:** Sender, company, date, subject, email type
- **Email Summary:** 3-5 sentence distillation
- **Attachment Analysis:** Key points from each attachment with page/slide references
- **Research Findings:** Organized by dimension (varies by email type)
- **Social Context:** Sender's role, company size, recent LinkedIn/X activity
- **Calendar Context:** Your availability if a meeting is implied
- **Draft Response:** Suggested reply text
- **Metadata:** Sources used, research confidence level, processing timestamp

### Drive Organization

```
Google Drive/
  2026-03/Reports/
    2026-03-research-report.xlsx
  2026-04/Reports/
    2026-04-research-report.xlsx
```

## WhatsApp Summary Format

```
New Email Analyzed

From: [Sender] ([Company])
Type: [Classification]
Subject: [Subject]

Key Takeaway: [2-3 sentences]

Risk Flags: [Notable concerns or "None"]

Research Score: [X/10]

Full Report: [Drive Link]

Calendar: [Availability or "No meeting requested"]

---
Draft Reply:
"[Suggested response text]"
---

Reply with:
SEND - send the draft as-is
EDIT: [your changes] - modify then send
SCHEDULE: [time] - also create calendar event
SKIP - don't reply
```

## Confirmation Handling

- Container stays alive (30 min idle timeout) waiting for WhatsApp response via IPC
- **SEND** → sends email via Gmail API
- **EDIT: [changes]** → modifies draft, sends modified version
- **SCHEDULE: [time]** → sends email + creates Google Calendar event
- **SKIP** → no action, container closes

If user doesn't respond within 30 min, container closes. Report is already on Drive. Agent can pick up pending confirmations next time user messages.

## Container Changes

### Additional packages (agent-runner)

- `exceljs` - xlsx generation and reading
- `pdf-parse` - PDF text extraction
- `googleapis` - Drive API and Calendar API client

### Token flow

- Host stores Google OAuth tokens in `.env` (refresh token + client credentials)
- Tokens passed to container via stdin secrets (same pattern as CLAUDE_CODE_OAUTH_TOKEN)
- Container uses refresh token to get short-lived access tokens
- Tokens never written to disk inside container

### New skill

`email-research-workflow` skill in `container/skills/` - contains full workflow instructions for the agent: classify, research, generate xlsx, push to Drive, format WhatsApp summary, handle confirmation.

### CLAUDE.md memory

Per-group memory stores user preferences over time: preferred meeting times, reply tone, previously evaluated companies, refined filtering criteria.

## Edge Cases

| Scenario | Handling |
|----------|----------|
| Large attachments (50+ slides) | Summarize in chunks |
| Multiple emails quickly | GroupQueue processes sequentially |
| No response within 30 min | Container closes, report already on Drive |
| Same sender follow-up | References prior analysis from xlsx |
| Unsupported attachment format | Notes in report, still analyzes email body |
| Drive upload fails | Saves xlsx locally as fallback, notifies via WhatsApp |

## Out of Scope

- Email thread tracking (each email is independent)
- Auto-labeling processed emails in Gmail
- Multi-language support
- Slack/Telegram forwarding
- Full LinkedIn OAuth integration (web search suffices)
- Auto-posting to socials
