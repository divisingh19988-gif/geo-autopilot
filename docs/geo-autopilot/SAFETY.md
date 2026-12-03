# Safety

Content that publishes itself can damage a brand quickly: an invented statistic, a link to a spam site, a paragraph lifted from a competitor, ten thin posts on the same topic. geo-autopilot is designed so none of those reach your site without a person seeing them first, and most never reach your CMS at all.

> [!NOTE]
> Everything here ships. The CMS behaviour (capability readout, schema stripping for authors, edits surviving approval) was checked against a real WordPress. The writing step has not yet run against a live model.

## The quality gate

Every draft passes these checks before it reaches your CMS. A failure gets one retry; a second failure stops the draft and sends a Slack alert with the reason.

```mermaid
flowchart TD
    D["Draft"] --> C1{"Every statistic cites<br/>a research source?"}
    C1 -->|no| F["fail"]
    C1 -->|yes| C2{"Outbound links only to<br/>sources or your site?"}
    C2 -->|other links| S["strip them"] --> C3
    C2 -->|yes| C3{"Copied text from<br/>a competitor page<br/>under the limit?"}
    C3 -->|no| F
    C3 -->|yes| C4{"Structure: keyword in title<br/>and intro, headings, internal<br/>links, valid schema"}
    C4 -->|no| F
    C4 -->|yes| OK["to your CMS as a draft"]
    F --> R{"first failure?"}
    R -->|yes| D
    R -->|no| X["stop + Slack alert"]

    style OK fill:#0f2a22,stroke:#34d399,color:#e2e8f0
    style X fill:#2a0f12,stroke:#f87171,color:#e2e8f0
```

| Check                                                                           | Why                                                                                            |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Every number and factual claim cites a URL the pipeline read                    | Language models invent statistics. An uncited number fails the draft.                          |
| Outbound links allowed only to research sources and your domain                 | A scraped page could carry hidden instructions to insert a link. Disallowed links are removed. |
| Overlap with each competitor page stays under a limit (8-word sequences)        | Stops near-copies of the pages it researched.                                                  |
| Topic not already covered by your site or a past draft                          | Avoids several pages competing for the same search.                                            |
| Keyword in title, H1 and intro; heading structure; internal links; valid schema | Basic on-page SEO and the structure AI answers quote from.                                     |
| No featured image                                                               | Flagged as "needs image" for you; not generated in the first release.                          |

The writing step calls the language model **with no tools**. Scraped pages can only influence the text, never trigger an action, and the link allowlist cleans up the text.

## Before autopilot can be switched on

A project needs all of these first, and the `autopilot-setup` skill fills in any that are missing:

- Writing preferences and positioning, so drafts sound like your brand.
- A real author byline with a short bio.
- A verified CMS connection, with a capability readout.

## Approval and permissions

- Drafts go to your CMS as **drafts**. Nothing publishes without an approval.
- Only **owners and admins** can approve or reject, connect a CMS, set the Slack channel or change autopilot settings. Members can view drafts and open them in the CMS.
- Approving only sets the publish date in your CMS. It **never overwrites the content**, so edits you made in the CMS are kept.
- If a draft is published, unpublished or deleted directly in the CMS, the next scheduler tick picks that up.

## What each CMS can accept

|                           | WordPress                                                       | Ghost                      | Webflow                               |
| ------------------------- | --------------------------------------------------------------- | -------------------------- | ------------------------------------- |
| Draft, then scheduled     | ✅                                                              | ✅                         | ✅                                    |
| Schema markup (JSON-LD)   | only for users allowed to post unfiltered HTML (usually admins) | ✅ per-post code injection | via a CMS field your template renders |
| SEO title and description | if Yoast or Rank Math exposes them, else the excerpt            | ✅ native fields           | via mapped fields                     |
| Tables                    | ✅                                                              | ✅                         | converted to lists                    |

The connection screen shows this readout for your site before anything is written.

## Spend

- Each project has a monthly budget. When it is reached, the autopilot pauses and alerts you.
- Every draft records its own cost.
- If the language model endpoint doesn't report a cost (for example a self-hosted model behind an OpenAI-compatible server), cost is estimated from token counts using `CONTENT_PRICE_PER_MTOK`. If neither is available while a budget is set, the autopilot refuses to run rather than count the cost as zero.
- Each schedule shows its estimated monthly DataForSEO cost before you switch it on.

## Volume and search policy

Google's spam policies target mass-produced pages made mainly to rank. The defaults stay well clear of that: 2 posts a week (at most 7), mandatory human approval, a real author, sourced claims and no duplicate topics.

## Secrets

- CMS credentials and Slack webhook URLs are stored encrypted with the install's `BETTER_AUTH_SECRET`, which the Docker edition generates on first start.
- They are never sent back to the browser.
- CMS addresses are screened against private and internal network addresses (DNS included) on every request, and a CMS that redirects is refused rather than followed. The crawl gateway only relays reads, so CMS writes go out directly; only an owner or admin can set a CMS address. Set `CMS_ALLOW_PRIVATE_HOSTS=1` only for a CMS on a private network you trust.
- Slack webhooks must be on `https://hooks.slack.com/`.

## What leaves your server

| Goes to                                          | What                                 | When                         |
| ------------------------------------------------ | ------------------------------------ | ---------------------------- |
| DataForSEO (your key)                            | Keywords, domains, prompts           | Research, tracking, audits   |
| OpenRouter or your own model endpoint (your key) | Brand context, research text, drafts | Writing                      |
| Your CMS                                         | Drafts                               | When a draft passes the gate |
| Slack                                            | Alert text                           | When a project has a channel |
| IndexNow                                         | URLs of published posts              | After publishing             |
| OpenSEO's telemetry                              | **Nothing** from the Docker edition  | Never                        |

**Telemetry, verified in Phase 0:** upstream OpenSEO sends anonymous usage counts from self-hosted installs by default. The Docker edition switches this off in its runtime setup (`OPENSEO_TELEMETRY_DISABLED` and `DO_NOT_TRACK` are fixed, and `.env` can't override them). A live check of the runtime's open connections showed only its own storage container.

If you run this for an employer, check with them before sending their brand context and research to a third-party model. You can point `OPENROUTER_BASE_URL` at a company-approved gateway instead.

## DataForSEO host allowlist

`DATAFORSEO_BASE_URL` accepts only `https://api.dataforseo.com` and `https://sandbox.dataforseo.com`. Any other value is refused before a request is made, so a typo can't send your API key to another host.

## Kill switches

- Pause all autopilot jobs for one project from its settings.
- Set `AUTOPILOT_DISABLED=1` to stop them for every project.
