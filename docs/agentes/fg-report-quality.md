# Quality Report (fg-report-quality)

**Command:** `/fg-report-quality`
**Phase:** Forward (after `/reversa-quality`, optional)

---

## 📊 The analyst who turns the spreadsheet into a dashboard

The audit is done and the numbers are in a long text report. The analyst doesn't redo the audit or change a single figure: they take the same results and lay them out on one page with a big colored banner, a score dial and charts, so anyone can see in a few seconds where the feature stands and what failed.

---

## What it does

`fg-report-quality` turns the `/reversa-quality` report of the active feature (`audit/requirements-audit.md`) into a self-contained HTML page. It only changes how you see a report that already exists: it doesn't audit, doesn't change the verdict and doesn't fix the text.

The skill reads the report, extracts the evaluated items (`Q-NNN`), categories, verdict and next step into a temporary JSON outside the repository, and runs the `references/build-report.mjs` script, which injects that JSON into the skill's fixed template (`references/template.html`). The look is the same for every feature. The temporary JSON is deleted at the end.

This skill belongs to the `@flaviogarrido/reversa` fork and doesn't exist in the original `reversa` package.

---

## Before it starts

| Check | If it fails |
|-------|-------------|
| `.reversa/active-requirements.json` points to an active feature | Aborts and points to `/reversa-requirements` |
| `audit/requirements-audit.md` exists in the feature folder | Aborts and points to `/reversa-quality` |
| `requirements.md` is not newer than `requirements-audit.md` | Warns that the report may be outdated and only continues if you confirm |
| The report has `Q-NNN` items and a verdict | Aborts explaining what is missing. It never invents items, categories or verdicts. |
| `node` is available | Aborts asking you to install Node.js. It doesn't build the HTML by hand as a fallback. |

---

## What the page shows

| Section | Content |
|---------|---------|
| Header | Feature name and date |
| Verdict banner | `Aprovado` (green), `Aprovado com ressalvas` (amber) or `Reprovado` (red), the reason and the two criteria rules: up to 3 failed items, zero critical |
| Score | Circular dial with the percentage and the totals |
| Approval by category | Radar chart (only with 3 or more categories) |
| Result by category | Green and red bars with the score per category |
| Evaluated items | Filter chips (All, Failed, Passed), groups by category, `CRITICAL` badge and expandable reason and suggestion on failed items |

Light and dark themes follow the system, and the page has no network dependency.

Totals, percentage and bars are calculated from the items. The skill checks that passed and failed counts match the report's summary table; if the report contradicts itself, the page follows the items and the divergence is pointed out in the final summary.

---

## What it produces

| File | Content |
|------|---------|
| `<feature-dir>/audit/quality-report.html` | Self-contained visual page of the quality report, rewritten in full on every run |

It is the only file the skill writes. `requirements.md`, `requirements-audit.md` and every other project file stay untouched. To fix a failed item, edit `requirements.md` by hand or use `/reversa-clarify` or `/reversa-requirements`, then run `/reversa-quality` again.

At the end the skill shows the absolute path of the page, the verdict and the score (passed, failed, critical), confirms that no feature artifact was changed and repeats the next step from the quality report. It only opens the page in the browser if you ask.

---

## When to use

Use it after `/reversa-quality`, when you want to review the result visually or share it with someone who won't read the Markdown report:

```
/fg-report-quality
```

If you change `requirements.md` and run `/reversa-quality` again, run `/fg-report-quality` once more to refresh the page.
