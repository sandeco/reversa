# Audit Report (fg-report-audit)

**Command:** `/fg-report-audit`
**Phase:** Forward (after `/reversa-audit`, before `/reversa-coding`)

---

## 📊 The designer who turns the auditor's report into a dashboard

The auditor hands in a dense report, full of tables. The designer doesn't redo the audit or argue with the findings: they copy every number faithfully and lay it out as a dashboard that anyone understands at a glance. If the report says three findings, the dashboard shows three. If something doesn't add up, the designer fixes the dashboard, never the report.

---

## What it does

`fg-report-audit` reads the `audit/cross-check.md` that `/reversa-audit` wrote for the active feature and turns it into a self-contained HTML page. It also reads `requirements.md`, `roadmap.md` and `actions.md`, only to build the requirements coverage matrix.

It doesn't audit, doesn't fix and doesn't change any feature artifact, not even if you ask. To fix a finding, use `/reversa-clarify`, `/reversa-plan`, `/reversa-to-do` or edit the file by hand.

The page is assembled by the skill's own script (`references/build-report.mjs`) from a fixed template (`references/template.html`), so it looks the same in every feature. It requires Node.js on the PATH.

This skill belongs to the `@flaviogarrido/reversa` fork and doesn't exist in the original `reversa` package.

---

## What the page shows

| Card | Content |
|------|---------|
| Header | Feature ID and name, audit date and a short subtitle |
| Findings by severity | Ring with the total, bars for CRITICAL, HIGH, MEDIUM and LOW, and the verdict: `review` (orange) if there is CRITICAL or HIGH, otherwise `ok` (green) |
| Findings | Filter chips (All, Critical, High, Medium, Low) and the findings table with ID, severity, description and location |
| Functional requirements coverage | Each `RF-xx` against the `D-xx` decisions of the roadmap and the `Txxx` actions, with its status |
| What passed | One card per audit axis with the checks that found no problem |

The page has light and dark themes following the system and depends on no network or external fonts. The template's fixed labels are in Portuguese; the extracted texts follow the `chat_language` of `state.json`.

---

## Coverage status

| Status | When |
|--------|------|
| `gap` | The requirement has no decision or no action |
| `warn` | It has a decision and an action, but a finding cites it (the finding ID is shown) |
| `ok` | It has a decision and an action, and no finding |

The order of precedence is `gap`, then `warn`, then `ok`. The skill never invents coverage: if it can't find the link in the documents, the status is `gap`.

---

## When it stops or warns

| Situation | What happens |
|-----------|--------------|
| No `.reversa/active-requirements.json` | Stops and points to `/reversa-requirements` |
| No `audit/cross-check.md` | Stops and points to `/reversa-audit` |
| `cross-check.md` without the findings table or the severity summary | Stops and suggests running `/reversa-audit` again; it doesn't build the page from guesses |
| `requirements.md`, `roadmap.md` or `actions.md` missing | Leaves the coverage matrix out and warns in the final report |
| An artifact newer than `cross-check.md` | Warns that the audit may be outdated and suggests running `/reversa-audit` again |
| Node.js not available | Stops; it doesn't write the HTML by hand |

---

## What it produces

| File | Content |
|------|---------|
| `<feature-dir>/audit/report.html` | Self-contained visual report of the audit, fully rewritten on each run |

It is the only file the skill writes in the project. The intermediate JSON goes to a temporary folder outside the repository and is deleted at the end. The final report in the chat brings the page path, the count by severity (the same as in `cross-check.md`), any warnings and the next step suggested by the audit.

---

## When to use

Use it right after `/reversa-audit`, when you want to review the findings, or show them to someone, in a visual page instead of the Markdown report:

```
/fg-report-audit
```

If you change `requirements.md`, `roadmap.md` or `actions.md`, run `/reversa-audit` again before generating a new page.
