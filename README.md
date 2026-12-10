# WTF Wrapped

Your year with AI coding tools, told as a full-screen story. See your streak, biggest token burn, top model, cache hits, commits, and how many times you swore at a machine.

![Token burn slide: 8.2 million tokens with cost, cache hit rate and input/output breakdown](docs/tokens.png)

| | |
|---|---|
| ![Intro slide](docs/intro.png) | ![Daily activity heatmap and longest streak](docs/rhythm.png) |
| ![Most-played model with top-five leaderboard](docs/models.png) | ![Share card builder with PNG, PDF and HTML export](docs/share.png) |

<sub>Screenshots use the built-in synthetic demo (`npm start -- --demo`).</sub>

## Run it

Install Node.js 24 or newer and Git. There are no npm dependencies.

```sh
git clone https://github.com/etherops/wtf-wrapped.git
cd wtf-wrapped
npm ci
npm start
```

Open [WTF Wrapped](http://127.0.0.1:4327/) in your browser while `npm start` is running. The app starts immediately and shows scan progress as it reads local history. If port 4327 is occupied, startup exits with an error. Refresh the browser after editing frontend files. Press Ctrl+C in that terminal to stop it.

Add `--no-open` to skip automatic browser launch, `--port 4330` to choose a port, or `--demo` to start with synthetic data. A running private app also serves the demo at `/demo`. The server binds to your computer’s loopback address. It requires no account or credentials.

Use the arrow keys, swipe, or the progress bar to move through the story. Slides with deeper data have an **Explore more** drawer for full tables, counting rules, and local evidence. **Settings** controls the reporting period. **Share** creates a public PNG, an HTML recap, or a printable view.

## Where it looks

| Source | Discovery | Coverage |
|---|---|---|
| Codex CLI/TUI and Desktop | `$CODEX_HOME/sessions` and `$CODEX_HOME/archived_sessions`, defaulting to `~/.codex` | Local `.jsonl` and `.jsonl.zst` rollout records. Client surface follows origin metadata when present. |
| Claude Code | `$CLAUDE_CONFIG_DIR/projects`, defaulting to `~/.claude/projects` | Local project transcripts and observed subagent records. |
| Claude Desktop on macOS | `~/Library/Application Support/Claude/local-agent-mode-sessions` and `~/Library/Application Support/Claude/claude-code-sessions` | Local session metadata. Linked transcripts contribute additional detail when available. |
| Antigravity and Antigravity CLI | `$GEMINI_HOME/antigravity/brain` and `$GEMINI_HOME/antigravity-cli/brain`, defaulting to `~/.gemini` | Local `transcript.jsonl` files paired with sibling `conversation_summaries.db` workspace and subagent metadata. |
| ChatGPT and Claude account histories | Explicit extracted conversation JSON | Import only. Desktop provenance and usage telemetry depend on the fields in the export. |
| Git | Local repositories referenced by a session or given via `--repo` | Local history and corroboration for recorded commit actions. |

The report shows detected formats and versions under **Sources & coverage**. Local retention and available fields vary by client and session.

```sh
npm start -- --doctor
npm start -- --source chatgpt-export=/path/to/conversations.json
npm start -- --source claude-export=/path/to/conversations.json
npm start -- --all-time --no-open
npm start -- --dump-normalized --out wrapped-output
npm start -- --help
```

## Numbers and sharing

Token totals combine fresh input, cached input, cache writes and output. Request hit rate covers records with per-request cache counters. The API cost estimate applies the bundled rate snapshot to usage with supported pricing and shows the share of tokens covered. Subscription charges require separate billing information.

Keep the state directory, transcript exports, and normalized dumps private. Review the share preview before posting.

The private app reads local evidence and paths through its local API. Share exports contain only the approved stats and award text you choose. PNG export offers feed and story sizes. For PDF, choose **Print / Save PDF** in the public recap tab.

`npm test` exercises the web server, story navigation, exports, and usage calculations with synthetic data.
