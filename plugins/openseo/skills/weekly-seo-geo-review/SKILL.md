---
name: weekly-seo-geo-review
description: Turn the past week of geo-autopilot changes (rank drops, AI citations lost or gained, backlinks, audit issues, content shipped) into one to three actions for this week. Use for a Monday review, when the weekly digest arrives, or when the user asks "what should I do this week" or "what changed".
---

# Weekly SEO and GEO review

## Goal

Give the user a short, ranked to-do list for the week, grounded in what actually changed. One to three actions, each with why and the first step. Fewer, better actions beat a long list.

## Project context

1. Resolve the project with `list_projects`, then `get_project_context` for the current goal, positioning and key pages. Rank actions by that goal.
2. On finish, append a research log entry: `{ appendResearchLog: { summary: "Weekly review <date>: <the actions>" } }`.

## OpenSEO MCP tools

- `get_change_feed`: the alerts and changes from the past week. Start here.
- `get_autopilot_status`: content queue, scheduler health, spend.
- `list_content_items`: drafts waiting for review and posts published.
- `get_rank_history`, `get_ai_visibility_trend`, `get_ai_visibility_results`: context for a change in the feed.
- `get_audit_issues`: detail behind a new audit issue.
- `list_reports`: the latest weekly digest, if one was saved.

## Workflow

1. Read `get_change_feed` (limit 50) and `get_autopilot_status`.
2. **Health first.** A stale scheduler, a failure, a full budget or a low DataForSEO balance outranks everything: if any is present, it is action 1.
3. **Group the changes.**
   - Rankings: drops on keywords that matter to the goal; a keyword that left the top 10 is the strongest signal.
   - AI answers: lost citations, a new competitor cited, gains worth repeating.
   - Backlinks: lost referring domains with authority.
   - Audit: new critical issues.
   - Content: drafts waiting for review, posts published last week.
4. **Look one level deeper** on the 2 or 3 biggest changes only, with the history and trend tools, so each action rests on more than one data point.
5. **Choose 1 to 3 actions.** Prefer actions that fix a loss on something the goal depends on, then quick wins. Typical actions: review the drafts waiting (hand off to `content-review`), rewrite a page that lost AI citations (hand off to `geo-optimize-page`), fix a critical audit issue, reach out to recover a lost link.

## What to return

A list of 1 to 3 actions. For each: the action, why (the change that triggered it, with numbers), and the first step. Then one line on anything worth watching but not acting on yet. Offer to save it as a report through `seo-report` with `skill: "weekly-seo-geo-review"`.

## Guardrails

- Don't overreact to one data point: rankings move day to day. Say when a change needs another week to confirm.
- Don't spend credits beyond reading what the feed points at; ask before any new research.
- Never approve drafts or change settings from this skill; hand off and ask.
