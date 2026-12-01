import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { explain } from "./server/explain";
import { explainRpc } from "./shared/explain";
import { hostIdRpc } from "./shared/host";

const HOME = process.env.PASEO_HOME ?? join(homedir(), ".paseo");

export default function contribute(server: PluginServerContext) {
  // The daemon keeps its serverId in PASEO_HOME/server-id; the app routes hosts by the same value.
  server.handle(hostIdRpc, async () => ({
    serverId: (await readFile(join(HOME, "server-id"), "utf8")).trim(),
  }));
  server.handle(explainRpc, async ({ requestId, command }) => ({ explanation: await explain(requestId, command) }));
  // Start as soon as the agent asks, so the summary is often ready when the card appears. Not awaited:
  // the hook must not hold up the request.
  server.addHook("agent.permission.before", async ({ request }) => {
    const command = request.detail?.type === "shell" ? request.detail.command : request.input?.command;
    if (typeof command === "string" && command.trim()) void explain(request.id, command);
  });
  return () => {};
}
