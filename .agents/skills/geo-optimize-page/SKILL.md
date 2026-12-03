---
name: geo-optimize-page
description: Rewrite one existing page so AI answers (ChatGPT, Gemini, Perplexity, Claude, Google AI Overviews) are more likely to cite it, using the sources those engines already cite and the questions they fan out to. Use when the user says "optimize this page for AI", "why doesn't ChatGPT cite us", "GEO this page", or names a URL that lost AI citations.
---

# GEO optimize a page

## Goal

Make one existing page the most quotable answer for the prompts it should win. The output is a concrete, section-by-section rewrite plan with draft copy the user can paste into their CMS, saved as a report. You never publish anything.

## Project context

1. Resolve the project with `list_projects`, then `get_project_context` for positioning, writing preferences, competitors and key pages.
2. Check the research log: if this page was optimized in the last 30 days, say so and ask before spending again.
3. On finish, append a research log entry: `{ appendResearchLog: { summary: "GEO rewrite: <url>. Verdict: <one line>" } }`.

## OpenSEO MCP tools

- `get_ai_visibility_results`, `get_ai_visibility_sources`, `explore_prompt`: which prompts the page should win, who gets cited instead, and the fan-out questions engines ask.
- `get_serp_results`: the Google results for the page's main query.
- `get_change_feed`: recent citation losses that may point at this page.
- `inspect_urls` (Search Console, when connected): whether the page is indexed.
- Your own web reading tools: to read the page and the cited competitor pages.
- `save_report` via the `seo-report` skill: the deliverable.

## Workflow

1. **Pick the prompts.** From AI visibility results, take the 3 to 5 prompts closest to the page's topic where the brand is not cited. If AI visibility isn't tracked yet, ask the user for the questions their buyers ask, and say tracking would make this sharper.
2. **Read what wins.** For each prompt, read the 2 or 3 most cited sources. Note what they have that the page lacks: a direct one-paragraph answer, a definition, numbers with sources, a comparison table, named entities, a recent date, FAQ-style headings.
3. **Fan-out.** Use `explore_prompt` to list the sub-questions engines ask. Each one the page doesn't answer is a gap.
4. **Read the page.** Check: does the first paragraph answer the main question in 40 to 70 words? Do headings match how people ask? Are claims sourced? Is there schema (Article, FAQPage, Product)? Is the page indexed?
5. **Plan the rewrite.** For each gap, one change with paste-ready draft copy in the brand's voice. Keep everything the page already does well. Every number you add must come with its source URL, from pages you actually read.
6. **Report.** Save through `seo-report` with `skill: "geo-optimize-page"`.

## What to return

- In chat, at most 3 bullets: the biggest gap, the first change to make, and the report link.
- In the report: prompts targeted, who is cited now and why, the change list with draft copy, and what to re-check in AI visibility after publishing (2 to 4 weeks).

## Guardrails

- Never invent statistics, quotes or sources. If a fact would help but you can't source it, say what to find.
- Don't copy competitor sentences; describe what they do and write original copy.
- Don't change the page yourself or tell the user it's done; they publish.
