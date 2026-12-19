# To-Do Gantt (fg-report-to-do)

**Command:** `/fg-report-to-do`
**Phase:** Forward (after `/reversa-to-do`, before `/reversa-coding`)

---

## 📊 The site foreman with the schedule on the wall

The site foreman doesn't redo the architect's plan. He takes the list of jobs, pins it on the wall as a chart, and draws arrows showing what has to wait for what. At a glance the crew sees which jobs can run side by side and which chain sets the finish date. If something in the plan is wrong, he points it out, but he doesn't change it himself.

---

## What it does

`fg-report-to-do` turns the `actions.md` of the active feature into a self-contained HTML Gantt chart, with phases, dependencies, critical path, parallel actions and conditional actions. It only reads the feature's artifacts: it doesn't break down, audit or change any action.

The skill extracts the actions into a temporary JSON, validates it and builds the page with a bundled Node.js script (`references/build-report.mjs`) on top of a fixed template (`references/template.html`). The template computes bar positions, slack and the critical path from the dependencies and durations. The temporary JSON lives outside the repository and is deleted at the end.

This skill belongs to the `@flaviogarrido/reversa` fork and doesn't exist in the original `reversa` package.

---

## Before it runs

| Needs | If missing |
|-------|------------|
| `.reversa/active-requirements.json` with an active feature | Stops and points to `/reversa-requirements` |
| `<feature-dir>/actions.md` | Stops and points to `/reversa-to-do` |
| Node.js (`node --version`) | Stops and explains the skill requires Node.js. It never builds the HTML by hand. |

---

## How it reads actions.md

| In `actions.md` | In the chart |
|-----------------|--------------|
| Action ID | Kept as is, never renumbered |
| "Dependências" column (`-` = none) | Dependency arrows |
| `[//]` in the "Paralelismo" column | `//` badge on the bar |
| Description saying "Condicional", "plano B" or "só se" | Dashed bar, outside the critical path, with the condition in the tooltip |
| Status `[X]` | Faded bar with ✓ and the "concluídas" KPI |
| "Emendas" section | Actions go into the indicated phase, or into a final "Emendas" phase |

`actions.md` has no time estimates, so each action gets a duration by a fixed rule, to keep charts comparable across features: **1** for a short action (one file, localized change, document) and **2** for an action with risk, several spots in the same large file, or a spike. The axis is relative effort, not dates.

---

## Checks

Before building the page, the skill checks that every dependency exists, no action depends on itself, there are no cycles, every action belongs to a listed phase, and the totals match the summary in `actions.md` (total actions and total `[//]`).

If the problem is in the JSON, it fixes the JSON. If it's in `actions.md` itself, it **doesn't** fix the document: it generates the chart anyway, lists the inconsistencies in the final report and recommends `/reversa-audit`.

---

## What the page shows

- Header with the feature and KPIs: actions, parallel, steps on the critical path, conditional and, if any, completed.
- Gantt with bands per phase, grid lines per step, bars colored by phase, curved dependency arrows and a "Pronto" marker.
- Critical path in red (bars and arrows).
- Tooltip per bar (mouse or Tab): target file, phase, steps, dependencies and slack.
- Legend and a "Como ler" note. Fixed labels are in Portuguese; data texts follow the chat language.
- Light and dark theme following the system, with no network dependency.

---

## What it produces

| File | Content |
|------|---------|
| `<feature-dir>/todo-gantt.html` | Self-contained Gantt chart of the feature's actions |

It's the only file the skill writes. If it already exists, it's overwritten, since it's a derived artifact that can be regenerated. `requirements.md`, `roadmap.md` and `actions.md` are never changed. The browser only opens if you ask.

The final report brings the file path, the totals (actions, `[//]`, conditional, critical path size), any inconsistencies found, and the next step: `/reversa-audit` if there's an inconsistency, otherwise `/reversa-coding`.

---

## When to use

Use it after `/reversa-to-do`, when you want to see the order of the work, what can run in parallel and which chain of actions sets the pace before starting `/reversa-coding`:

```
/fg-report-to-do
```

To change an action, edit `actions.md` by hand or run `/reversa-to-do` again, then run `/fg-report-to-do` to regenerate the chart.
