---
name: autopilot-setup
description: Set up geo-autopilot's content autopilot for a project in one guided pass. Fills missing brand context, connects the CMS and Slack, sets the posting cadence and monthly budget, and turns it on only after the user confirms the costs. Use when the user says "set up autopilot", "write posts automatically", "connect WordPress", or "turn on the content autopilot".
---

# Autopilot setup

## Goal

Get the project to a state where the autopilot writes a cited draft into the user's CMS on a schedule, tells them in Slack, and waits for their approval. End with the autopilot on, or with a short list of what is still missing and who has to do it.

Nothing publishes without a human approving it. Say this once, early: it is the main reason people trust the setup.

## Project context

1. Resolve the project with `list_projects`, then call `get_project_context`.
2. The autopilot refuses to start without `writing_preferences` and `positioning`. If either is missing, ask 2 to 4 short questions (tone, words to avoid, who the readers are, what makes the brand different) and save the answers with `update_project_context`. Don't write a brand voice the user didn't give you.
3. Key pages become the internal links in every draft. If there are fewer than 3, ask for the pages they want posts to link to and save them as key pages.

## OpenSEO MCP tools

- `get_autopilot_status`: readiness checklist, scheduler health, spend, queue counts. Start and end with it.
- `connect_cms`, `get_cms_connection`: the CMS the drafts go into, and what it accepts.
- `set_alert_channel`: the Slack webhook and which alerts to send.
- `set_content_autopilot`: cadence, publish hour, timezone, budget, author, sources, on or off, and `writeOneNow` for a first draft.
- `get_project_context`, `update_project_context`: brand voice, positioning, key pages.

## Workflow

1. **Read the state.** Call `get_autopilot_status`. If `schedulerStale` is true, stop and tell the user the scheduler isn't running (the Docker stack is down or misconfigured); nothing else matters until it runs.
2. **Brand context.** Fill `writing_preferences`, `positioning` and key pages as described above.
3. **CMS.** Ask which CMS they use and walk them to the credential:
   - WordPress: Users, Profile, Application Passwords. An Administrator or Editor account keeps schema markup; an Author account loses it.
   - Ghost: Settings, Integrations, add a custom integration, copy the Admin API key.
   - Webflow: Site settings, Apps and integrations, generate an API token; also the site id and the blog collection id.
   Call `connect_cms`. Read the capability notes back in plain words, for example "Schema markup will be removed because this WordPress user can't post unfiltered HTML."
4. **Slack.** Recommend it: it is how they hear a draft is ready. Ask for an incoming webhook URL (Slack, Apps, Incoming Webhooks) and call `set_alert_channel`; it sends a test message.
5. **Author.** A real person's name and a one-line bio go in every byline. Ask; never invent one.
6. **Cadence and budget.** Propose 2 posts a week, at 09:00 in their timezone, with a 20 USD monthly model budget. Explain the costs in one bullet each:
   - Model spend: roughly 0.05 to 0.50 USD per draft depending on the model (two calls: a brief and the article, plus at most one rewrite).
   - DataForSEO: a few live Google lookups per draft, usually under 0.02 USD.
   Get an explicit yes before saving.
7. **Turn it on.** Call `set_content_autopilot` with the settings and `enabled: true`. If it fails, it names what is missing: fix it or tell the user what they need to do.
8. **First draft.** Offer `writeOneNow: true` so they see a real draft today. It lands as a draft in the CMS and in the Autopilot page.

## What to return

- One line: on or not, and when the first draft comes.
- The capability readout for their CMS, if anything is limited.
- Anything still missing, with who has to do it.
- Where to review drafts: the Autopilot page, or the `content-review` skill.

## Guardrails

- Credentials and webhook URLs are secrets. Ask the user to paste them, pass them straight to the tool, and never repeat them back or put them in a report.
- Never turn the autopilot on without the user agreeing to the cadence and budget in this conversation.
- Never raise posts per week above 3 without the user asking; more volume is a spam risk.
- Only owners and admins can change these settings. If a tool says forbidden, tell the user who can do it.
