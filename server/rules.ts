import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Trigger } from "../shared/explain";

/**
 * Start and end of every command Claude Code checks on its own: split at `&&`, `||`, `;`, `|`, `&` and
 * newlines, including inside subshells and substitutions, but not inside quotes, comments or heredocs.
 * shortcut: a small scanner, not a shell parser (no `case` patterns or arrays); use a real parser if a split is ever wrong.
 */
function subcommands(command: string): [number, number][] {
  const found: [number, number][] = [];
  const heredocs: { word: string; tabs: boolean }[] = [];
  const nested = (at: number): number | null => {
    if (command.startsWith("$((", at)) {
      const end = command.indexOf("))", at);
      return end < 0 ? command.length : end + 2;
    }
    if (/^[$<>]\(/.test(command.slice(at, at + 2))) return scan(at + 2, ")");
    return command[at] === "`" ? scan(at + 1, "`") : null;
  };
  const doubleQuoted = (from: number): number => {
    let at = from;
    while (at < command.length) {
      if (command[at] === '"') return at + 1;
      if (command[at] === "\\") at += 2;
      else at = (/[$`]/.test(command[at]) ? nested(at) : null) ?? at + 1;
    }
    return at;
  };
  const scan = (from: number, close?: string): number => {
    let at = from;
    let start = from;
    const flush = (next: number) => {
      if (command.slice(start, at).trim()) found.push([start, at]);
      at = start = next;
    };
    while (at < command.length) {
      const char = command[at];
      if (char === close) {
        flush(at + 1);
        return at;
      }
      if (char === "\\") at += 2;
      else if (char === "'") {
        const end = command.indexOf("'", at + 1);
        at = end < 0 ? command.length : end + 1;
      } else if (char === '"') at = doubleQuoted(at + 1);
      else if (char === "(") {
        flush(at + 1);
        at = start = scan(at, ")");
      } else if (char === "#" && (at === 0 || /[\s;&|(]/.test(command[at - 1]))) {
        const end = command.indexOf("\n", at);
        flush(end < 0 ? command.length : end);
      } else if (command.startsWith("<<<", at)) at += 3;
      else if (command.startsWith("<<", at)) {
        const tag = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|<>()]+))/.exec(command.slice(at));
        if (tag) heredocs.push({ word: tag[2] ?? tag[3] ?? tag[4], tabs: tag[1] === "-" });
        at += tag ? tag[0].length : 2;
      } else if (char === "\n") {
        let next = at + 1;
        for (const { word, tabs } of heredocs.splice(0)) {
          while (next < command.length) {
            const end = command.indexOf("\n", next);
            const line = command.slice(next, end < 0 ? command.length : end);
            next = end < 0 ? command.length : end + 1;
            if ((tabs ? line.replace(/^\t+/, "") : line) === word) break;
          }
        }
        flush(next);
      } else if (char === ";" || char === "|" || char === "&" || char === ")") {
        // `2>&1`, `&>file` and `>|file` are redirects, not separators.
        const redirect = (char === "&" && (/[<>]/.test(command[at - 1] ?? "") || command[at + 1] === ">")) || (char === "|" && command[at - 1] === ">");
        if (redirect) at += 1;
        else flush(at + 1);
      } else at = nested(at) ?? at + 1;
    }
    flush(command.length);
    return command.length;
  };
  scan(0);
  return found.sort((a, b) => a[0] - b[0]);
}

/** What ask rules look past: shell keywords, variable assignments, and the wrappers Claude Code strips. */
const PREFIXES = [
  /^(?:\s|\\\n)+/,
  /^(?:if|then|elif|else|while|until|do|!|\{)(?=\s)/,
  /^\w+\+?=(?:'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\$\([^)]*\)|\\[\s\S]|[^\s'"\\])*\s+/,
  /^timeout(?:\s+-\S+)*\s+\d\S*\s+/,
  /^nice(?:\s+-n\s+\S+|\s+-\S+)*\s+/,
  /^stdbuf(?:\s+-\S+)+\s+/,
  /^(?:time|nohup|builtin|noglob)\s+/,
  /^(?:command|xargs)\s+(?!-)/,
];

function stripPrefixes(text: string): number {
  let at = 0;
  for (let matched = true; matched; ) {
    matched = false;
    for (const prefix of PREFIXES) {
      const length = prefix.exec(text.slice(at))?.[0].length ?? 0;
      at += length;
      matched ||= length > 0;
    }
  }
  return at;
}

/** `Bash(rm:*)` or `Bash(rm *)` as a test on one command; null for other tools' rules. */
function matcher(rule: string): RegExp | null {
  const parts = /^Bash(?:\(([\s\S]*)\))?$/.exec(rule.trim());
  if (!parts) return null;
  const pattern = (parts[1] ?? "*").replace(/:\*$/, " *");
  const source = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*");
  // A trailing " *" that is the only wildcard also matches the bare command.
  const bare = pattern.endsWith(" *") && pattern.indexOf("*") === pattern.length - 1;
  return new RegExp(`^${bare ? `${source.slice(0, -" [\\s\\S]*".length)}(?:\\s[\\s\\S]*)?` : source}$`);
}

/** The parts of `command` that an ask rule stops at, each with the rule it matched. */
export function matchAskRules(command: string, rules: readonly string[]): Trigger[] {
  const matchers = rules.flatMap((rule) => {
    const test = matcher(rule);
    return test ? [{ rule, test }] : [];
  });
  if (!matchers.length) return [];
  return subcommands(command).flatMap(([from, to]) => {
    const start = from + stripPrefixes(command.slice(from, to));
    const text = command.slice(start, to).trimEnd();
    const hit = matchers.find(({ test }) => test.test(text));
    return hit ? [{ start, end: start + text.length, rule: hit.rule }] : [];
  });
}

/** Ask rules from every settings file Claude Code merges for a session in `cwd`. Read per request, so edits apply at once. */
export async function askRules(cwd: string, home = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")): Promise<string[]> {
  const files = [
    "/Library/Application Support/ClaudeCode/managed-settings.json",
    "/etc/claude-code/managed-settings.json",
    join(cwd, ".claude", "settings.local.json"),
    join(cwd, ".claude", "settings.json"),
    join(home, "settings.json"),
  ];
  const lists = await Promise.all(
    files.map(async (file) => {
      try {
        const ask: unknown = JSON.parse(await readFile(file, "utf8"))?.permissions?.ask;
        return Array.isArray(ask) ? ask.filter((rule) => typeof rule === "string") : [];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("[session-watch] unreadable Claude settings", file, error);
        return [];
      }
    }),
  );
  return [...new Set(lists.flat())];
}
