import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { type Explanation, explanationSchema } from "../shared/explain";

// The daemon's PATH may not include ~/.local/bin, where Claude Code's installer puts the CLI.
const LOCAL_CLAUDE = join(homedir(), ".local", "bin", "claude");
const CLAUDE = existsSync(LOCAL_CLAUDE) ? LOCAL_CLAUDE : "claude";
const MAX_CACHED = 200;

const SYSTEM = [
  "You explain shell commands that an AI coding agent asks the user's permission to run.",
  "Reply in Korean.",
  "summary: one short sentence on what the whole command does.",
  "risks: every part that deletes, overwrites, moves, changes permissions, escalates privileges, kills processes,",
  "force-pushes or rewrites git history, sends data out, or runs downloaded code.",
  "Each risk's text must be copied exactly from the command, as short as still clear; reason is under 40 characters.",
  "Return an empty risks list when nothing qualifies.",
].join(" ");

const SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    summary: { type: "string" },
    risks: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, reason: { type: "string" } },
        required: ["text", "reason"],
      },
    },
  },
  required: ["summary", "risks"],
});

function runHaiku(command: string): Promise<Explanation | null> {
  return new Promise((resolve) => {
    execFile(
      CLAUDE,
      [
        "-p",
        "--model", "haiku",
        "--output-format", "json",
        "--json-schema", SCHEMA,
        "--system-prompt", SYSTEM,
        // No user settings, hooks, MCP servers, tools or saved session: one plain completion.
        "--setting-sources", "",
        "--strict-mcp-config",
        "--tools", "",
        "--disable-slash-commands",
        "--no-session-persistence",
        command,
      ],
      {
        cwd: tmpdir(),
        timeout: 60_000,
        maxBuffer: 1024 * 1024,
        // Without USER the CLI cannot read its login from the keychain ("OAuth session expired").
        env: { ...process.env, USER: process.env.USER ?? userInfo().username, LOGNAME: process.env.LOGNAME ?? userInfo().username },
      },
      (error, stdout) => {
        if (error) {
          // The CLI reports its own failure (auth, quota) in the JSON result, not on stderr.
          console.error("[session-watch] haiku explain failed", error.message.split("\n")[0], stdout.slice(0, 300));
          return resolve(null);
        }
        try {
          const parsed = explanationSchema.safeParse(JSON.parse(stdout).structured_output);
          resolve(parsed.success ? parsed.data : null);
        } catch (cause) {
          console.error("[session-watch] haiku explain returned unreadable output", cause);
          resolve(null);
        }
      },
    );
  });
}

const cache = new Map<string, Promise<Explanation | null>>();

/** One Haiku call per permission request, shared by the hook that starts it and every card that asks. */
export function explain(requestId: string, command: string): Promise<Explanation | null> {
  let pending = cache.get(requestId);
  if (!pending) {
    pending = runHaiku(command);
    cache.set(requestId, pending);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }
  return pending;
}
