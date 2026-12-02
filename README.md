<p align="center"><img src="assets/geo-autopilot/banner.svg" alt="geo-autopilot: SEO and GEO on autopilot, self-hosted. It researches, drafts and tracks; you approve every post. Built on OpenSEO." width="100%"></p>

<p align="center">
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-lightgrey"></a>
<a href="https://github.com/every-app/open-seo"><img alt="Built on OpenSEO v0.1.33" src="https://img.shields.io/badge/built%20on-OpenSEO%20v0.1.33-a78bfa"></a>
<a href="#connect-your-ai-agent"><img alt="MCP tools: 85" src="https://img.shields.io/badge/MCP%20tools-85-34d399"></a>
<a href="docs/geo-autopilot/ARCHITECTURE.md"><img alt="Tests: 2,141 passing" src="https://img.shields.io/badge/tests-2%2C141%20passing-22c55e"></a>
<a href="docs/SELF_HOSTING_DOCKER.md"><img alt="Self-hosted: Docker" src="https://img.shields.io/badge/self--hosted-Docker-0f172a"></a>
<a href="docs/geo-autopilot/ROADMAP.md"><img alt="Status: phase 0 done, MVP next" src="https://img.shields.io/badge/status-phase%200%20done%2C%20MVP%20next-f59e0b"></a>
</p>

**geo-autopilot** runs SEO and GEO (generative engine optimization: getting cited in ChatGPT, Gemini, Perplexity, Claude and Google's AI answers) on a schedule, on your own server. It finds the topics where you are missing from search results and AI answers. Then it researches them, writes a cited draft in your brand voice and puts it in your CMS as a draft. It tells you in Slack, waits for your approval, then tracks how the post ranks and whether AI engines start citing you.

It is a fork of [OpenSEO](https://github.com/every-app/open-seo), the open-source alternative to Semrush and Ahrefs. Everything OpenSEO does still works here: keyword research, rank tracking, competitor research, backlinks, site audits, AI visibility and 85 MCP tools for AI agents. geo-autopilot adds the loop that ties them together and runs it without anyone clicking.

You bring your own [DataForSEO](https://dataforseo.com) key (pay per call) and an [OpenRouter](https://openrouter.ai) key for writing. No subscription, and your data stays on your server.

> [!IMPORTANT]
> **Early build.** Phase 0 is shipped and verified: the fork, a free DataForSEO sandbox mode, and proof that schedules run in the Docker edition. The content loop, CMS publishing and Slack alerts are **planned** and marked as such everywhere below. Nothing here writes or publishes content yet. See [ROADMAP](docs/geo-autopilot/ROADMAP.md).

## Contents

- [How it works](#how-it-works)
- [What is shipped, what is planned](#what-is-shipped-what-is-planned)
- [What you get from OpenSEO today](#what-you-get-from-openseo-today)
- [Quickstart](#quickstart)
- [Connect your AI agent](#connect-your-ai-agent)
- [The review queue](#the-review-queue)
- [Safety](#safety)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Design principles](#design-principles)
- [How it compares](#how-it-compares)
- [Docs](#docs)
- [Credits and license](#credits-and-license)

## How it works

<p align="center"><img src="assets/geo-autopilot/loop.svg" alt="Six stages: pick a keyword, research it, draft, quality gate, you approve, publish and track. Results feed the next pick." width="100%"></p>

```mermaid
flowchart LR
    subgraph pick["1 Pick a target"]
        K["Saved keywords"]
        G["Search Console<br/>page-2 terms"]
        A["AI prompts where<br/>you are not cited"]
    end

    K & G & A --> C{"Already covered?<br/>ranking, existing page,<br/>same results as a past post"}
    C -->|yes| X["skip"]
    C -->|no| R["2 Research<br/>live Google top 10,<br/>top pages, AI-cited sources"]
    R --> D["3 Draft<br/>brief, then article<br/>in your voice"]
    D --> Q{"4 Quality gate"}
    Q -->|fails twice| F["failed, with reason<br/>Slack alert"]
    Q -->|passes| CMS["CMS draft<br/>Slack: draft ready"]
    CMS -->|you approve| S["5 Scheduled<br/>in your CMS"]
    CMS -->|you reject| RJ["rejected, with reason"]
    S --> P["6 Published"]
    P --> T["IndexNow ping<br/>rank tracking<br/>AI visibility tracking"]
    T -.->|weekly digest + alerts| pick

    style Q fill:#0f172a,stroke:#a78bfa,color:#e2e8f0
    style CMS fill:#0f2a22,stroke:#34d399,color:#e2e8f0
    style S fill:#0f2a22,stroke:#34d399,color:#e2e8f0
```

Every arrow marked "you" is a human decision. The autopilot prepares; an owner or admin approves. Nothing goes live on its own.

## What is shipped, what is planned

| Area                                                                                                             | Status       | Where                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Everything OpenSEO v0.1.33 ships (see next section)                                                              | ✅ inherited | [upstream](https://github.com/every-app/open-seo)                                                                   |
| `DATAFORSEO_BASE_URL`: route every call to DataForSEO's free sandbox for testing; only DataForSEO hosts accepted | ✅ shipped   | [`core.ts`](src/server/lib/dataforseo/core.ts), [PR #1](https://github.com/divisingh19988-gif/geo-autopilot/pull/1) |
| Verified: the 5-minute scheduler fires inside the Docker edition                                                 | ✅ verified  | [ARCHITECTURE](docs/geo-autopilot/ARCHITECTURE.md#scheduling)                                                       |
| Verified: no telemetry leaves a Docker install                                                                   | ✅ verified  | [SAFETY](docs/geo-autopilot/SAFETY.md#what-leaves-your-server)                                                      |
| Slack alerts: draft ready, autopilot failure; status card with last scheduler tick                               | 📋 MVP       |                                                                                                                     |
| WordPress connection: drafts, scheduling, capability check                                                       | 📋 MVP       |                                                                                                                     |
| Content autopilot: pick, research, draft, quality gate, approval, CMS sync                                       | 📋 MVP       |                                                                                                                     |
| MCP tools for content + `autopilot-setup` and `content-review` agent skills                                      | 📋 MVP       |                                                                                                                     |
| Own Docker image on GitHub Container Registry                                                                    | 📋 MVP       |                                                                                                                     |
| Ghost and Webflow connections                                                                                    | 📋 release 2 |                                                                                                                     |
| Change alerts: rank drops, AI citations lost or gained, lost backlinks, new audit issues                         | 📋 release 2 |                                                                                                                     |
| Scheduled site audits, backlink monitoring, weekly digest report                                                 | 📋 release 3 |                                                                                                                     |
| `geo-optimize-page` and `weekly-seo-geo-review` agent skills                                                     | 📋 release 3 |                                                                                                                     |

## What you get from OpenSEO today

These run now, unchanged from upstream:

- **Keyword research**: ideas, metrics, difficulty, clustering.
- **Rank tracking**: daily, weekly or monthly checks on a schedule, desktop and mobile, Google Maps grids for local SEO.
- **Competitor research**: what competitors rank for that you don't, SERP competitors, domain overview.
- **Backlinks**: profile, referring domains, link prospects.
- **Site audits**: crawl, technical issues, Lighthouse.
- **AI visibility**: track prompts in ChatGPT, Gemini, Perplexity, Claude, Google AI Mode and AI Overviews, with mentions, citations and competitors, on a schedule.
- **Google Search Console and Analytics** connections.
- **Reports** you can share, and **12 agent skills** that walk an AI agent through full SEO workflows.

## Quickstart

You need Docker (Docker Desktop, [Colima](https://github.com/abiosoft/colima) or OrbStack) and a DataForSEO account.

```bash
git clone https://github.com/divisingh19988-gif/geo-autopilot.git
cd geo-autopilot/deploy/standalone
cp .env.example .env
```

In `.env`, set `STORAGE_SECRET_KEY` to a long random value (`openssl rand -hex 32`) and `DATAFORSEO_API_KEY` to your key. For a free test run with canned data, also set `DATAFORSEO_BASE_URL=https://sandbox.dataforseo.com`. Then build from this checkout and start:

```bash
export COMPOSE_FILE=compose.yaml:compose.build.yaml
docker compose up -d --build
```

Open <http://localhost:3001>. The first visitor creates the admin account. Full guide, including HTTPS, backups and upgrades: [SELF_HOSTING_DOCKER](docs/SELF_HOSTING_DOCKER.md).

> [!NOTE]
> Phase 0 was verified on upstream's published image, which runs the same runtime. Building the fork's own image is checked in the MVP release, when the fork's image is published.

## Connect your AI agent

The app exposes an MCP server at `/mcp`, so Claude Code, Codex, Cursor or ChatGPT can use your SEO data directly. For Claude Code:

```bash
claude mcp add --transport http geo-autopilot http://localhost:3001/mcp
```

Then ask: _"List my geo-autopilot projects."_ Sign in when prompted, or create an API key under Settings and pass it as `Authorization: Bearer oseo_...` for clients that can't sign in. The planned `autopilot-setup` skill will walk an agent through connecting Slack and your CMS and setting a posting cadence, with costs shown first.

## The review queue

<p align="center"><img src="assets/geo-autopilot/review-card.svg" alt="Design illustration of the planned review card: why the keyword was picked and its sources on the left, quality gate results in the middle, the WordPress draft with approve, edit and reject on the right" width="100%"></p>

Every draft arrives with the reason it was picked, the sources it used, and the result of every quality check. You edit in your own CMS, so your edits are kept. Approving only sets the publish slot.

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> researching
    researching --> drafted
    drafted --> in_cms_draft: gate passed
    drafted --> failed: gate failed twice
    in_cms_draft --> approved: owner or admin approves
    in_cms_draft --> rejected: rejected, or deleted in CMS
    approved --> scheduled
    scheduled --> published
    in_cms_draft --> published: published directly in CMS
    published --> [*]
    rejected --> [*]
    failed --> [*]
```

## Safety

Automated content can hurt a brand fast, so the autopilot is built around checks. Summary below; details in [SAFETY](docs/geo-autopilot/SAFETY.md).

- **A human approves every post.** Only owners and admins can approve. Approval never overwrites CMS edits.
- **No made-up numbers.** Every statistic must cite one of the research sources, or the draft fails.
- **No planted links.** Outbound links are allowed only to research sources and your own site. Scraped pages are treated as data, and the writing step has no tools it could be tricked into using.
- **No copying, no duplicates.** Drafts are checked for copied passages and for topics your site already covers.
- **Spend caps.** A monthly budget per project. If the cost of a call can't be measured, the autopilot refuses to run instead of guessing zero.
- **Low volume by default.** 2 posts a week, at most 7, with a real author byline, in line with Google's policy on mass-produced pages.
- **Secrets encrypted**, CMS URLs screened against internal network addresses, Slack limited to `hooks.slack.com`.
- **Kill switches**: pause one project, or set `AUTOPILOT_DISABLED=1` for all.

## Architecture

```mermaid
flowchart TB
    U["You / your AI agent"] -->|browser, MCP| W["web<br/>nginx, 127.0.0.1:3001"]
    W --> RT

    subgraph RT["runtime (celld: Workers code on your machine)"]
        APP["app<br/>UI, API, MCP server"]
        CRON["scheduler<br/>every 5 min + daily"]
        WF["durable workflows<br/>rank, AI visibility, audits,<br/>content (planned)"]
        CRON --> WF
        APP --> WF
    end

    RT --> ST[("storage<br/>RustFS: SQLite + files")]
    RT --> CG["crawl gateway<br/>blocks private addresses"]

    WF -->|your key| DFS["DataForSEO"]
    WF -->|your key| OR["OpenRouter LLM"]
    WF -.->|planned| CMS["WordPress / Ghost / Webflow"]
    WF -.->|planned| SL["Slack"]
    WF --> IX["IndexNow"]
```

More in [ARCHITECTURE](docs/geo-autopilot/ARCHITECTURE.md).

## Data model

New tables the autopilot adds (planned). Each sits beside OpenSEO's own tables and is scoped to a project.

```mermaid
erDiagram
    projects ||--o| cms_connections : "publishes to"
    projects ||--o| content_autopilot : "runs"
    projects ||--o{ content_items : "has"
    projects ||--o| alert_channels : "alerts via"
    projects ||--o{ alert_events : "logs"
    projects ||--o{ rank_tracking_configs : "tracks (OpenSEO)"
    projects ||--o| ai_trackers : "tracks (OpenSEO)"

    cms_connections {
        text provider "wordpress, ghost, webflow"
        text base_url
        text credentials "encrypted"
    }
    content_autopilot {
        int posts_per_week "default 2, max 7"
        text timezone
        real monthly_budget_usd
    }
    content_items {
        text keyword
        text status
        text cms_post_id
        real cost_usd
    }
    alert_channels {
        text slack_webhook_url "encrypted"
    }
```

## Design principles

1. **Draft, never publish.** The loop stops at your CMS's draft folder. A person moves it on.
2. **Grounded or nothing.** Every claim traces to a source the pipeline actually read.
3. **Close the loop.** A post isn't done when it's published. It's tracked in Google and in AI answers, and the results shape what gets written next.
4. **Your server, your keys.** Self-hosted, pay-as-you-go data, no telemetry from Docker installs.
5. **Stay mergeable.** New code lives in its own folders, so upstream OpenSEO releases keep flowing in. See [FORK_SYNC](docs/geo-autopilot/FORK_SYNC.md).

## How it compares

|                                          | geo-autopilot | OpenSEO      | Semrush / Ahrefs | AI writing SaaS |
| ---------------------------------------- | ------------- | ------------ | ---------------- | --------------- |
| Keyword, rank, backlink, audit data      | ✅            | ✅           | ✅               | ❌              |
| AI answer visibility tracking            | ✅            | ✅           | add-on           | rarely          |
| Writes drafts into your CMS              | 📋 planned    | ❌           | ❌               | ✅              |
| Every statistic tied to a source it read | 📋 planned    | ❌           | ❌               | varies          |
| Picks topics from your own gaps          | 📋 planned    | ❌           | manual           | manual          |
| Tracks each post after publishing        | 📋 planned    | manual       | manual           | ❌              |
| Self-hosted, your data stays with you    | ✅            | ✅           | ❌               | ❌              |
| Pricing                                  | pay per call  | pay per call | subscription     | subscription    |

Full comparison and when to pick something else: [COMPARISON](docs/geo-autopilot/COMPARISON.md).

## Docs

| Doc                                                | What it covers                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------- |
| [ROADMAP](docs/geo-autopilot/ROADMAP.md)           | Phases, what ships in each release, how each is verified         |
| [ARCHITECTURE](docs/geo-autopilot/ARCHITECTURE.md) | Services, scheduling, workflows, where new code lives            |
| [SAFETY](docs/geo-autopilot/SAFETY.md)             | Quality gate, approvals, secrets, spend, what leaves your server |
| [COMPARISON](docs/geo-autopilot/COMPARISON.md)     | Versus OpenSEO, Semrush, Ahrefs and AI writers                   |
| [FORK_SYNC](docs/geo-autopilot/FORK_SYNC.md)       | Pulling upstream OpenSEO releases into the fork                  |
| [SELF_HOSTING_DOCKER](docs/SELF_HOSTING_DOCKER.md) | Install, HTTPS, accounts, backups, upgrades (from upstream)      |
| [DATAFORSEO_API_KEY](docs/DATAFORSEO_API_KEY.md)   | Getting a DataForSEO key, or using treg instead                  |

## Credits and license

geo-autopilot is built on [OpenSEO](https://github.com/every-app/open-seo) by Every App and its contributors, and keeps its [MIT license](LICENSE). It is an independent fork, not affiliated with or endorsed by the OpenSEO project. For OpenSEO itself, its hosted version and its community, see the [upstream repository](https://github.com/every-app/open-seo).
