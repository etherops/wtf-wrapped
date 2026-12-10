# WTF Wrapped
## Product and implementation spec for Sol · v1

**“You said ‘one quick fix.’ That was Tuesday. The last commit was Friday.”**

Turn the recoverable history of a developer’s local AI harnesses into a retrospective they would actually send a friend. In the first minute they should discover one surprising habit, see the evidence behind it, and recognize something they shipped. The closing card should work as a joke even for someone who has never opened a terminal.

### The first run

Clone the GitHub repo, run npm ci, then npm start. Pin the tested Node LTS major in the repo. The start script builds any missing assets, scans recognized local history roots, prints progress by source, starts a loopback web app, streams scan progress to the page, and opens it in the default browser. README starts with those three commands, prerequisites, a sample share card, and the exact folders each supported adapter reads. No account, API key, paid model, or running desktop app required. Ship a synthetic demo accessible with npm start -- --demo.

Scan all available history before choosing a reporting window. Default to the current calendar year to date when populated, otherwise the latest populated year. Offer all time, each observed year and a custom inclusive date range. Show actual coverage dates and timezone. A person with three sessions gets a short true story. A person with three years can explore which habits changed. A person with zero sessions gets source diagnostics and a clearly labeled demo.

### The experience

Present a full-bleed, user-paced story. Give each slide an oversized stat, a short punchline, its own high-contrast palette and an original dimensional illustration. Put tables, rules and evidence behind an optional detail control. Use the same art direction on public exports.

| Chapter | Interaction and editorial direction |
|---|---|
| Your year | Reveal active days, sessions and observed projects. Tap any total to open its breakdown. |
| It was supposed to be a quick fix | Calendar heatmap and busiest day. Open a day to see its sessions and timeline across harnesses. |
| The project shelf | Browse new arrivals, ongoing work, explicitly stopped projects, sleepers and comebacks. Let the user merge aliases and mark a project finished, paused or abandoned. |
| Meet the band | Rank models by answered turns. Toggle sessions or reported tokens. Show model switches within a session and source coverage beside the ranking. |
| The org chart | Expand the most delegated session as a parent/child tree. “One developer. Four assistants. Somehow still a meeting.” |
| Incident report | Toggle gentle, spicy or clean copy. Separate general swearing from direct scolding. Let the user hide this chapter. |
| Things actually shipped | Commits, collaborators and evidenced deployments. Link counts to local evidence. Give a quiet win equal billing with the loudest failure. |
| Closing card | Default to a broad selection of available highlights and one earned award. Allow every available stat on one card. Let the user swap individual highlights. Reorder, preview the public version and export. End on the user's choice of flex or roast. |

Arrow keys, buttons and swipe move through chapters. Include overview navigation, visible focus, high contrast, reduced motion, text equivalents for charts and keyboard-accessible details. No timed auto-advance. On a narrow screen the ranked table becomes a labeled list. Preserve filter state when returning from details.

### Source contract and compatibility

Support Claude and OpenAI independently across desktop and terminal. Treat Claude Code TUI, Claude Desktop (including coding sessions where available), Codex CLI/TUI, Codex Desktop and ChatGPT Desktop as distinct discovery targets. Display the producing surface only when provenance identifies it. Shared storage can establish provider while leaving surface unknown.

| Adapter target | Implementation contract |
|---|---|
| Claude Code | Discover version-tested local transcript roots and configured overrides. Parse role-tagged turns, tool results, model IDs, forks and child transcripts when present. |
| Claude Desktop | Probe documented or fixture-verified local session stores for each supported mode. Treat ordinary chats and desktop coding sessions as separate capabilities. Accept an explicit local conversation export for gaps. |
| Codex CLI and Desktop | Discover tested active and archived rollout stores, including an explicitly configured home. Attach origin metadata where available. Reconcile shared session IDs across both surfaces. |
| ChatGPT Desktop | Probe only validated readable conversation stores. Provide an offline importer for user-supplied ChatGPT conversation exports. Label imported account history as such unless individual desktop provenance exists. |
| Git | Inspect only repositories referenced by sessions or specifically included by the user. Use read-only local Git operations. Git is optional and unavailable repos remain visible as unresolved. |

**Compatibility gate.** These are build targets. Exact storage paths, formats, OS support and accessible desktop history are unverified at spec time. Sol’s first deliverable is a matrix per app, mode, OS and tested version recording discovery paths, readable fields, retention limits, import fallback and a sanitized fixture. Start on macOS, then verify Windows and Linux where the client exists. Publish native discovery, import-only, partial and unsupported statuses separately. Never advertise complete desktop coverage from an account export. If an opaque or encrypted store prevents native access, show that limitation and the supported import route. Do not read credentials or bypass app protections.

Discovery reports found, imported, duplicate, skipped, unreadable and unknown-schema counts per source. Include explicit source paths and exclusions. Never recursively search the entire home folder. A broken line, locked store or deleted repo should degrade just the affected metric or source. Show actionable diagnostics without transcript contents.

### Counting rules

Every metric carries its unit, denominator, time window, source capability, evidence class (observed, derived or user-labeled) and completeness. Distinguish observed zero from unavailable. For partial coverage say, for example, “3 deployments verified across 7 sessions with deployment evidence.” Date filters use local calendar boundaries in a selectable IANA timezone. Use an explicit report cutoff for reproducible historical snapshots. Apply filters before ranking. Resolve ties by displaying joint winners or a stable alphabetical order.

| Metric | Rule |
|---|---|
| Sessions and turns | One root conversation per provider session ID. Resumes count once. Count actual human inputs and finalized assistant answers separately. Exclude system injections, streaming deltas, retries of the same event, tool chatter and child-agent turns from human-facing totals. |
| Repos and projects | Repository identity uses sanitized canonical remote identity when available, else local Git common directory. Worktrees share a repo. Project defaults to repo, then a stable workspace identity. Allow monorepo splits and multi-repo merges through explicit mappings. Unassigned chat stays unassigned. |
| Started and stopped | “First seen” is the earliest supported human activity across all loaded history. “Started” requires explicit user labeling or recorded creation evidence. Count a stop only from a user status change or structured closure evidence, and distinguish completed from abandoned. |
| Graveyard and resurrection | Sleeper = previously active on at least two distinct days and silent for 30 days as of cutoff. Exclude projects explicitly closed or paused. Comeback = first activity after a 30-day gap. Show the gap. Reserve “abandoned” for an explicit label. |
| Commits and collaborators | Deduplicate by repo and commit object ID. Count harness-linked commits only with a successful commit result and matching local object. List broader repository activity separately. Count distinct other observed Git authors/co-authors after mailmap and configured self aliases. Same repo during the period means shared repo activity only. |
| Deployments | Adapter for structured successful deployment results with environment and stable release/run identity. Deduplicate retries of the same successful rollout by environment and release identity. Separate attempts, successes, failures and unknown outcomes. A push, shell command or assistant saying “shipped” alone earns no deployment. |
| Agents and collaboration | Count unique child runs with explicit spawn/parent IDs. Track maximum depth, fan-out and confirmed completions. A resumed child counts once. Separate human collaborators, agent runs and projects touched by both provider families. |
| Models and usage | Attribute each final answer to its recorded model ID. Preserve raw version and group by a versioned alias map. Rank on known IDs, show unknown count. Sum usage deltas once, convert cumulative counters by run, and preserve provider-specific cache categories. Omit incompatible token comparisons. |
| Cursing | Versioned, editable English lexicon with word boundaries, common inflections and exclusions for code, quotations, pasted logs and assistant text. Count matched tokens, distinct spicy turns and spicy turns per 100 eligible human turns. Publish lexicon version. Other languages show unsupported coverage. |
| Model abuse, played for laughs | Call it “Things you said to a machine.” Conservative local phrase patterns for direct scolding, e.g. “you ignored my instructions again.” “What the fuck is this stack trace?” can count as swearing without counting as scolding. Display matched turns as a heuristic, let the user dismiss false positives. No personality diagnosis. |
| Rhythm | Active days require human input. Streak = consecutive local dates. Compute active-time estimate by unioning intervals between successive events in a session at most five minutes apart. Overlapping agents cannot manufacture a 37-hour workday. Show estimate and rule. |

### Awards engine

Use deterministic templates with typed slots, eligibility predicates and evidence references. Pick up to three awards from distinct chapters. Rank by specificity then evidence count, break ties by stable award ID. A single eligible award beats three generic ones. All example numbers below are fictional. Offer a clean version of every shareable line.

| Award | Unlock and example |
|---|---|
| The Smallest Possible Change | User says “quick fix” or “one-line change” and the same session records at least five distinct edited files. “One quick fix. Seventeen files have entered the chat.” |
| The Committee to Rename a Variable | One root spawns at least three distinct children. “You delegated delegation.” Use the latter line only if depth reaches two. |
| The Reassurance Pipeline | At least three distinct normalized “are you sure?” turns in one session. “Trust, but verify. Then verify the verification.” |
| The Lazarus Repo | A project returns after at least 60 days. “It wasn't dead. It was waiting for a newer model.” Use the model punchline only if a newer version is evidenced, otherwise “The tab was still open” as an explicitly playful caption. |
| Green on the Fourth Try | Same identifiable test target fails three consecutive times then passes in one session. “The first three runs were character development.” |
| The Model Audition | At least three known models answer in one root conversation. “One ticket. Three auditions. The role went to whoever passed the tests.” Use the last sentence only with a recorded passing test. |
| The Quiet Professional | At least one verified commit and zero eligible spicy turns in a session with supported language and complete text coverage. “Shipped without invoking the ancestors.” |
| The 11:59 Club | A verified commit in the local minute before midnight. Print the actual time. Friday-at-4:59 deploys get their own badge only with verified production environment and timestamp. |

### Implementation design

Use TypeScript, a Node CLI, streaming parsers, a local SQLite index and a small browser UI. Serve the shell, assets and private story from a loopback HTTP server. Pin the default port so links and local preferences survive restarts. Use local templates for analysis and humor. Heavy browser automation belongs in export QA, keeping the end-user install small.

1. **Discover** recognized stores and capture a scan boundary. For live files read complete records through that boundary. Use consistent read-only snapshots for databases.
2. **Normalize** into source, session, event, project, repository, agent edge and evidence records. Each event has source/schema version, native IDs or scoped fallback, UTC timestamp, role, kind and optional model, parent, outcome, usage or project fields. Extract counts and bounded evidence locators in memory, discard raw text by default.
3. **Reconcile** native IDs first. For ID-less mirrored records use a local keyed digest of role, normalized payload, precise timestamp and shared conversation context. Collapse only unambiguous matches, retain ambiguous records with a warning. Explicitly model forks and shared prefixes. Break malformed parent cycles for display.
4. **Index** by file identity, size, offset and prefix fingerprint. Resume append-only sources, reindex replacements, remove stale contributions from deleted/excluded sources on rebuild. Transactionally replace affected contributions and publish outputs by atomic rename. Include schema, extractor and rule versions in cache validity.
5. **Aggregate** into a versioned report model. Separate public-safe numeric aggregates from private aliases, evidence locators and overrides. Build selected windows from dated aggregates and lifecycle events. Develop all renderers against the same fixture report.
6. **Render** the local web app and a dedicated share-card view. Private details show source type, timestamp, session alias and evidence reason. Detailed source location is available in the private local view. Escape all imported content as data.

CLI contract after npm start -- accepts --year YYYY, --all-time, --timezone ZONE, --source TYPE=PATH (repeatable), --exclude PATH, --out DIR, --no-open, --rebuild, --demo and --doctor. Doctor lists supported capabilities, discovery status and remediation. Return success for a usable partial report, a distinct documented code for empty input and nonzero for invalid configuration or failed output. Keep configuration and user labels outside project source trees. Print the browser URL on startup.

### Sharing and privacy

The default report is private. The Share action creates a **fresh public projection** from an allowlist of approved card IDs, numeric values, approved model-family names, reporting period and bundled template strings. Generate anonymous project labels per export. Never serialize raw prompts, quotes, commands, emails, URLs, repo names, local paths, hashes, private metadata or offscreen private DOM into public artifacts. Changing tone or hiding a card must change every export surface and caption. Local processing and viewing work offline after install. No telemetry, remote fonts, API calls or upload service.

| Action | Deliverable and acceptance |
|---|---|
| Save image | Render the selected public card to PNG using bundled layout primitives. Offer 1080×1350 feed and 1080×1920 story. Preview uses the same layout and wrapping as the file. |
| Save PDF | Print-safe public recap, one chosen card per page, selectable text, no app chrome. Label browser-mediated flow “Print / Save PDF” and test saving from the print dialog. |
| Share to social | On explicit click use native file sharing where supported. Otherwise download PNG and offer Copy caption. Show cancellation accurately. Never auto-post. |
| Share interactive recap | Download a separate self-contained public HTML with selected cards and navigation. It must open offline or work on ordinary static hosting. The private report stays local. |

### Build order and release checks

**Milestone 1 — prove the inputs.** Deliver compatibility matrix, doctor, synthetic fixtures and a normalized dump for fixture inspection. Include shared desktop/TUI sessions, archived conversations, export imports, unsupported versions and absent fields. Offer a fixture contribution guide that uses synthetic reproductions.

**Milestone 2 — prove the numbers.** Implement identity, incremental indexing, Git enrichment, deployment evidence, metrics and award rules. Golden case: two surfaces expose the same root, two children, three final answers (two model A, one B), one cited commit, one failed deployment followed by a successful retry. Expect one root, two agents, model A at 2/3, one verified commit, one failed attempt and one successful deployment. Rebuild and incremental rerun must agree. Test DST, cutoff boundaries, truncated last records, history preceding selected year, project aliases and quote/code exclusions.

**Milestone 3 — deliver the story.** Ship the complete journey, metric drawers, filters, labels, story selection and all four share actions. Test with 0, 1 and 10,000 sessions, unknown models, profanity disabled and all optional sources missing. Every displayed award must resolve to its rule and evidence. Every screen must work at 360 px width, with keyboard alone and with reduced motion.

**Milestone 4 — release from a clean clone.** Exercise README commands from a fresh checkout on every advertised OS. Verify the private local app and exported HTML work without internet access in current Chromium, Firefox and Safari where available. Seed private test data with a fake secret, email, prompt and repo path. Check public HTML bytes, PNG pixels/metadata, PDF text/metadata and caption for leaks. Inspect page breaks and long-number clipping. On a documented 16 GB reference laptop target under 60 seconds for a 1 GiB synthetic cold scan, under five seconds unchanged, peak RSS below 512 MiB. Record measured results and corpus shape before release.

**Definition of done.** Sol can demo a clean install, open a real supported local history, explain how the most surprising number was counted, and export a card that a second person can open without the app or access to the first person's machine. Publish the tested compatibility matrix beside the install instructions. Native desktop coverage remains an explicit engineering milestone wherever only import works.

### The token tab

Add a chapter for reported input, output, cache-read, cache-write and reasoning tokens. Reasoning is a subset of output. A cache-hit request has at least one reported cache-read input token. Show request hit rate and cached share of input as distinct measures with their respective denominators. Keep child-agent usage in the token tab while excluding child turns from the human-facing conversation totals. Rank token burners by model and show unpriced usage alongside the cost subtotal.

Price observed usage at a dated standard API rate snapshot. Compute cache savings against the same input at the uncached rate and include the cache-write premium. Show coverage and keep unknown models and cache-write tiers unpriced. Display subscription billing as unavailable from local history. Allow explicit offline rate overrides. Export token counts and cache rates from the same public projection used by other cards.
