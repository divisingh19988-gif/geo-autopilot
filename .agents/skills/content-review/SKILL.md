---
name: content-review
description: Review geo-autopilot drafts waiting in the CMS. Reads each draft, its quality gate results and its sources, checks claims and fit with the brand, and approves or rejects with a reason after the user agrees. Use when the user says "review drafts", "what's waiting for approval", "approve the posts", or gets a "draft ready" alert.
---

# Content review

## Goal

Help the user decide, quickly and well, which autopilot drafts go live. Every decision is the user's: you read, check and recommend; they say yes or no.

## Project context

1. Resolve the project with `list_projects`, then call `get_project_context` for the brand voice, positioning and competitors. Judge each draft against them.
2. On finish, if the user rejected drafts for a reason that will recur (tone, a topic they never want, a competitor they never mention), offer to add it to `writing_preferences` with `update_project_context`, so future drafts avoid it.

## OpenSEO MCP tools

- `list_content_items` with `status: "in_cms_draft"`: the drafts waiting for review.
- `get_content_item`: one draft in full, with its brief, gate results and sources.
- `approve_content_item`: schedules the post in the CMS at the next slot (or a time the user picks). It never changes the content.
- `reject_content_item`: rejects with a reason; the topic is not written again.
- `get_autopilot_status`: the cadence and queue, if the user asks about timing.

## Workflow

1. List drafts waiting (`in_cms_draft`). If none, say so and stop.
2. For each draft, oldest first, call `get_content_item` and check:
   - **Why it exists.** The `reason` should be a real gap: page 2 in Search Console, an AI prompt that doesn't cite them, or a saved keyword.
   - **Gate results.** Any warn (a stripped link, no image) needs a sentence. The gate already blocked failures.
   - **Claims.** Spot-check 2 or 3 statistics: is the number actually on the cited source page? Use your web tools to open the source. Say plainly if you couldn't check one.
   - **Fit.** Does it sound like the brand's writing preferences? Does it say anything the positioning would never say, or praise a competitor?
   - **Image.** Drafts have no featured image yet; the user adds one in the CMS before the slot.
3. Give a verdict per draft in 3 bullets at most: approve, edit first (what exactly), or reject (why).
4. Ask the user to confirm each decision, or one batch decision. Then call `approve_content_item` or `reject_content_item`. For "edit first", give them the CMS edit link and leave it waiting; after they edit, approval keeps their changes.
5. Report the slots the approved posts got.

## What to return

- Per draft: title, verdict, one reason.
- After decisions: approved with their publish times, rejected with reasons, and any still waiting.

## Guardrails

- Never approve or reject without the user's explicit yes in this conversation, even if the draft looks perfect.
- Approving does not publish now: it schedules. Say the time.
- A claim you could not verify is a reason to say "check this", not to approve silently.
- Only owners and admins can decide. If a tool says forbidden, tell the user who can.
