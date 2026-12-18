# My Paseo Toolkit (my-paseo-toolkit)

The plugin ID stays `session-watch` and the repository `paseo-session-watch`, so existing installs and their settings carry over.

A [Paseo](https://paseo.sh) plugin that keeps sessions waiting on you in view on the desktop app, and finds files and other sessions to reference from the chat box.

- **Approval cards.** When an agent asks for permission, a card appears at the bottom right of the window, above the message box, and stays until the request is answered or you open the session from the card. It shows the session title, the request (a shell command is shown as one `$ command` line) and the request's own actions, or allow and deny when it has none. Questions have no buttons and are answered in the session; clicking the card title opens it. At most three cards are shown, with a count for the rest. Cmd+Option+Y allows and Cmd+Option+N denies the first request on the top card, and Cmd+Option+G opens its session (Ctrl+Alt on Windows and Linux).
- **Command summaries.** When an agent asks to run a shell command, the daemon asks Claude Haiku, through the local Claude Code CLI (`claude -p --model haiku`), for a one-sentence summary (a few seconds, sooner when an ask rule matched and Haiku need not find the cause). The red highlight marks what caused the request: for Claude agents the daemon splits the command the way Claude Code does and matches each part against the `permissions.ask` rules in `~/.claude/settings.json`, the session folder's `.claude/settings.json` and `settings.local.json`, and managed settings, and the card names the rule. When no rule matches, Haiku picks the parts from the reason the agent gave. If the CLI is missing or fails, the rule highlight still works. Rules passed on the command line are not seen.
- **Session list.** A row in the sidebar header shows how many sessions are running and how many need input. Hovering or clicking it shows the list beside the row. Sessions are ordered by your most recent message, newest first, and labelled needs input, failed, running, or finished but unread. Finished sessions are folded away behind a count. Selecting a session opens it.
- **Workspace badges.** Each workspace row in the sidebar shows how many sessions it has (background helpers without a tab are not counted), with running and needs-input counts when there are any. Hovering the badges lists that workspace's sessions beside the sidebar; selecting one opens it. The badges can be hidden from the sidebar's Show menu. They count sessions only, not terminal or file tabs.
- **Reference search.** A "참조 검색" control in the composer toolbar (phones and new sessions too) finds files and folders by name or path, every typed word required, no fuzzy matching, and up to five other sessions on the same host by title. A pick inserts a quoted path, or `[Paseo 세션 "title" agentId=…]` for a session so the agent can message it with `send_agent_prompt`. `Cmd+Shift+O` opens it on desktop and web (Settings → Plugins → My Paseo Toolkit → 참조 검색). This was the separate paseo-file-search plugin; remove that one when you install this.
- **Session titles.** When a turn finishes (1st, 3rd, then every 10th), the daemon reads the conversation (`~/.claude/projects/**/<sessionId>.jsonl`, `~/.codex/sessions/**`, else the finished turn) and asks Claude Code (Haiku by default) or Codex for a purpose title, then applies it with `paseo agent update <id> --name`. Hand-set titles are left alone. Settings → Plugins → My Paseo Toolkit → 제목 자동화 picks the CLI, model and context size. `/retitle` or Command Center "세션 제목 다시 짓기" retitles now and resumes auto titles. State: `$PASEO_HOME/plugin-data/session-titles/titles.json`. This was the separate paseo-session-titles plugin; remove that one when you install this.
- **Vertical tabs.** Workspace tabs stack in a column on the left (desktop and web, on by default, saved per device). Settings → Plugins → My Paseo Toolkit → Vertical tabs, or ⌘K `Toggle vertical tabs`, turns them off. The `‹`/`›` button collapses the column to a 36px icon rail; in a split it changes only its own pane, while ⌘K and the settings change every pane. An option (off by default) shows horizontal tabs while a workspace is split side by side. Drag the column's right edge to resize (140–600px, double-click resets to 220px), and drag tabs to reorder. Only workspaces of hosts with this plugin are affected. This was the separate paseo-vertical-tabs plugin; remove that one when you install this.

The cards, the list and the badges cover every online host that has this plugin installed. Settings → Plugins → My Paseo Toolkit → 기능 안내 lists every feature, shortcut and setting in Korean. A host without the plugin is left out, so install it on each daemon you want included. They are not shown on mobile or in windows narrower than 768 pixels. The interface is in English or Korean, following the app language.

## Install

```bash
paseo plugin install github:kyago/paseo-session-watch
```

Requires Paseo 0.16.0 or later. Plugins are trusted, unsandboxed code; read the source before installing.

## What it stores and sends

- The daemon side has one RPC, which returns the daemon's server id from `PASEO_HOME/server-id` so the app can tell hosts apart.
- Reference search lists file names under the workspace folder on the daemon machine (`rg --files`, else `git ls-files`, else a directory walk; `FILE_SEARCH_RG` sets the ripgrep path) and keeps them in memory for ten seconds.
- Shell command summaries send the command text to Anthropic through the local Claude Code CLI.
- Session titles send your sampled messages (up to the configured size) to Anthropic or OpenAI through the local Claude Code or Codex CLI. Nothing else is sent outside Paseo.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin install /absolute/path/to/paseo-session-watch
paseo plugin reload session-watch
```

How it is put together:

- The cards and the list render in a separate React root on a click-through layer appended to `document.body` (`index.client.tsx`, `client/web.ts`), so they stay visible when the sidebar is collapsed.
- That root is outside Paseo's plugin surfaces. `usePaseo()`, `useRpc()` and `useSettings()` do not work there, and there is no `theme` prop. Use `getPaseoClient(serverId)` for Paseo calls and the theme CSS variables Paseo puts on `:root` for colors (`client/palette.ts`).
- Each host with the plugin loads its own client bundle into the same window. The bundles share a registry on `globalThis` so that only one mounts the layer (`client/hosts.ts`). The sidebar row and the layer share a second store for hover and counts (`client/popover.ts`).
- Reference search relies on the DOM for what the SDK lacks: key events for the shortcut and the toolbar control's `aria-label` to press it (`client/composer.ts`). Client diagnostics go to `paseo plugin logs session-watch` through the `files.log` RPC.
- Sessions open through Paseo's own route, `/h/<server>/workspace/<id>?open=agent:<id>` (`openAgentRoute` in `client/web.ts`).
- Vertical tabs are injected CSS that targets the app DOM (`client/vertical-tabs/layout.ts`), since the SDK has no layout API. If a Paseo update changes that DOM, the plugin falls back to horizontal tabs for that run and shows a notice. To realign the selectors, run `localStorage.setItem("paseo-vertical-tabs:debug", "1")` in the developer console and reload; ⌘K `Vertical tabs: dump DOM (debug)` then saves the markup to `~/.paseo/vertical-tabs/tabs.html`.
- Paseo decides where a dragged tab lands from horizontal positions only, so `client/vertical-tabs/drag.ts` adjusts the pointer's X while a tab is dragged over the column.
