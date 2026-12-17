import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { askRules, matchAskRules } from "../server/rules.ts";

const hits = (command: string, ...rules: string[]) =>
  matchAskRules(command, rules.length ? rules : ["Bash(rm:*)"]).map(({ start, end }) => command.slice(start, end));

test("only the command that hits the rule is marked", () => {
  assert.deepEqual(hits("./mvnw test 2>&1 | grep -E 'BUILD|rm x' | tail -2; docker rm -f pg >/dev/null 2>&1; echo removed"), []);
  assert.deepEqual(hits("grep -c x a.log 2>/dev/null; rm -f a.log; sleep 5; echo 'rm -rf /'"), ["rm -f a.log"]);
  assert.deepEqual(hits("cd /tmp && rm -rf chk && mkdir chk && rm -f a b &"), ["rm -rf chk", "rm -f a b"]);
  assert.deepEqual(hits("git rm -q a && rmdir b && /bin/rm c && ssh h 'sudo rm -f d; ls'"), []);
});

test("quotes, heredocs and comments hide text that is not a command", () => {
  assert.deepEqual(hits("python3 - <<'E'\nrm -rf a\nE\nrm -rf b"), ["rm -rf b"]);
  assert.deepEqual(hits("cat <<-EOF > x; rm y\n\trm a\n\tEOF\nls # it's fine; rm z\nrm c"), ["rm y", "rm c"]);
  assert.deepEqual(hits('git commit -m "정리\n\nrm -rf dist" && rm -f "a;b"'), ['rm -f "a;b"']);
  assert.deepEqual(hits("cat <<< 'rm a'; rm b"), ["rm b"]);
});

test("nested commands, keywords, assignments and wrappers are looked through", () => {
  assert.deepEqual(hits('echo "$(rm -f a)"; (cd x && rm b); X=`rm c`'), ["rm -f a", "rm b", "rm c"]);
  assert.deepEqual(hits("for f in *; do rm \"$f\"; done; if true; then FOO='a b' rm x; fi"), ['rm "$f"', "rm x"]);
  assert.deepEqual(hits("timeout 30 rm a; ls | xargs rm; ls | xargs -n1 rm; nohup nice -n 5 rm b; true && \\\n  rm c"), ["rm a", "rm", "rm b", "rm c"]);
  assert.deepEqual(hits("echo $((1 << 2)); rm a"), ["rm a"]);
});

test("rule forms follow Claude Code's documented wildcards", () => {
  assert.deepEqual(hits("ls; lsof; ls -la", "Bash(ls *)"), ["ls", "ls -la"]);
  assert.deepEqual(hits("ls; lsof", "Bash(ls*)"), ["ls", "lsof"]);
  assert.deepEqual(hits("npm run build; npm run build --watch", "Bash(npm run build)"), ["npm run build"]);
  assert.deepEqual(hits("git log main; git push origin main", "Bash(git * main)"), ["git log main", "git push origin main"]);
  assert.deepEqual(hits("npm --help; npm --help x", "Bash(* --help *)"), ["npm --help x"]);
  assert.deepEqual(hits("ls", "Read(./.env)", "mcp__x"), []);
  assert.deepEqual(hits("ls a", "Bash"), ["ls a"]);
});

test("ask rules come from user, project and local settings; missing or broken files are skipped", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rules-"));
  try {
    await mkdir(path.join(dir, "repo/.claude"), { recursive: true });
    await writeFile(path.join(dir, "settings.json"), '{"permissions":{"ask":["Bash(rm:*)"],"allow":["Bash(ls)"]}}');
    await writeFile(path.join(dir, "repo/.claude/settings.json"), '{"permissions":{"ask":["Bash(rm:*)","Bash(git push *)"]}}');
    await writeFile(path.join(dir, "repo/.claude/settings.local.json"), "{broken");
    const rules = await askRules(path.join(dir, "repo"), dir);
    assert.ok(rules.includes("Bash(rm:*)") && rules.includes("Bash(git push *)") && !rules.includes("Bash(ls)"));
    assert.equal(rules.filter((rule) => rule === "Bash(rm:*)").length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
