import type { PluginServerContext } from "@getpaseo/plugin/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { explain } from "./server/explain";
import { listEntries, matchFiles } from "./server/files";
import { askRules, matchAskRules } from "./server/rules";
import { explainRpc, triggersRpc } from "./shared/explain";
import { hostIdRpc } from "./shared/host";
import { clientLog, searchFiles } from "./shared/search";
import { triggerSettings } from "./shared/settings";
import { domDumpRpc } from "./shared/vertical-tabs";
import { installTitles } from "./server/titles/index.ts";

const FOLDERS = 8;
const HOME = process.env.PASEO_HOME ?? join(homedir(), ".paseo");

export default function contribute(server: PluginServerContext) {
  // The daemon keeps its serverId in PASEO_HOME/server-id; the app routes hosts by the same value.
  server.handle(hostIdRpc, async () => ({
    serverId: (await readFile(join(HOME, "server-id"), "utf8")).trim(),
  }));
  // `cwd` is set only for Claude sessions: the ask rules are Claude Code's.
  const explainRequest = async (requestId: string, command: string, reason?: string, cwd?: string) =>
    explain(requestId, command, reason, cwd !== undefined && matchAskRules(command, await askRules(cwd)).length > 0);
  server.handle(explainRpc, async ({ requestId, command, reason, cwd }) => ({ explanation: await explainRequest(requestId, command, reason, cwd) }));
  server.handle(triggersRpc, async ({ command, cwd }) => ({ triggers: matchAskRules(command, await askRules(cwd)) }));
  // Start as soon as the agent asks, so the summary is often ready when the card appears. Not awaited:
  // the hook must not hold up the request.
  server.addHook("agent.permission.before", async ({ agent, request }) => {
    const command = request.detail?.type === "shell" ? request.detail.command : request.input?.command;
    if (typeof command === "string" && command.trim()) void explainRequest(request.id, command, request.description, request.provider === "claude" ? agent.cwd : undefined);
  });
  // Reference search. The client reads these through settings RPCs the daemon only exposes once the server registers them.
  server.registerSettings(triggerSettings);
  server.handle(clientLog, ({ message }) => {
    console.log(`[client] ${message}`);
    return {};
  });
  // Matching folders lead, so a reference to a whole folder is one pick; files follow.
  server.handle(searchFiles, async ({ cwd, query, limit }) => {
    const { files, dirs } = await listEntries(cwd);
    const folders = matchFiles(dirs, query, FOLDERS).hits.map((path) => ({ path, kind: "directory" as const }));
    const { hits, total } = matchFiles(files, query, limit);
    return { files: [...folders, ...hits.map((path) => ({ path, kind: "file" as const }))], total: total + folders.length, indexed: files.length };
  });
  // Vertical tabs, debug only: saves the tab area markup for realigning the CSS selectors.
  server.handle(domDumpRpc, async ({ name, html }) => {
    const dir = join(HOME, "vertical-tabs");
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${name.replace(/[^\w.-]/g, "_")}.html`);
    await writeFile(path, html);
    return { path };
  });
  // Purpose titles for sessions (formerly the session-titles plugin).
  return installTitles(server);
}
