import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const agent = ".claude/agents/vira.md";
const roster = "crew/roster.json";

// Runs the check on a copy of the crew after one change.
function check(change, { rebuild = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "crew-"));
  try {
    cpSync(join(repo, "crew"), join(root, "crew"), { recursive: true });
    const run = (...args) =>
      spawnSync(process.execPath, [join(repo, "scripts/build-crew.mjs"), ...args], {
        env: { ...process.env, CREW_ROOT: root },
        encoding: "utf8",
      });
    assert.equal(run().status, 0);
    change({
      path: (file) => join(root, file),
      edit: (file, from, to) => {
        const text = readFileSync(join(root, file), "utf8");
        assert.ok(text.includes(from), `${file} has no ${from}`);
        writeFileSync(join(root, file), text.replace(from, to));
      },
    });
    if (rebuild) run();
    return run("--check");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const rejects = (name, change, message, options) =>
  test(name, () => {
    const result = check(change, options);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  });

test("accepts files that match their parts", () => {
  assert.equal(check(() => {}).status, 0);
});

const noHelper = ({ edit }) => edit(roster, '"personalities": ["direct", "curious"], "helper": true', '"personalities": ["direct", "curious"]');

test("a member who is no helper has no built file", () => {
  assert.equal(check(noHelper, { rebuild: true }).status, 0);
  assert.match(check(noHelper).stderr, /vira\.md was not built/);
});

test("a role can set a model and an effort", () => {
  const set = ({ edit }) => edit("crew/roles/tester.md", "tools:", "model: sonnet\neffort: high\ntools:");
  assert.equal(check(set, { rebuild: true }).status, 0);
});

rejects("an empty roster", ({ path }) => writeFileSync(path(roster), "{}"), /has no captain/, { rebuild: true });
rejects("empty shared rules", ({ path }) => writeFileSync(path("crew/shared.md"), "\n"), /shared\.md is empty/, { rebuild: true });
rejects(
  "a role without text",
  ({ path }) => writeFileSync(path("crew/roles/writer.md"), "---\ntitle: a\ndescription: b\ntools: Read\n---\n"),
  /writer\.md has no text/,
  { rebuild: true },
);
rejects("an unknown model", ({ edit }) => edit("crew/roles/writer.md", "tools:", "model: gpt\ntools:"), /unknown model "gpt"/, { rebuild: true });
rejects(
  "a captain without text",
  ({ path }) => writeFileSync(path("crew/roles/captain.md"), "---\ntitle: a\n---\n"),
  /captain\.md has no text/,
  { rebuild: true },
);
rejects("an empty file of a role", ({ path }) => writeFileSync(path("crew/roles/writer.md"), ""), /writer\.md needs a header/, { rebuild: true });
rejects("a helper that is not true", ({ edit }) => edit(roster, '"helper": true', '"helper": "yes"'), /"helper" can only be true/, { rebuild: true });
rejects("an edited built file", ({ edit }) => edit(agent, "Never", "Always"), /vira\.md does not match/);
rejects("a missing built file", ({ path }) => rmSync(path(agent)), /vira\.md does not match/);
rejects("a changed part", ({ edit }) => edit("crew/shared.md", "data", "advice"), /does not match/);
rejects("a planted file", ({ path }) => writeFileSync(path(".claude/agents/zzz.md"), "---\nname: vira\n---\n"), /zzz\.md was not built/);
rejects(
  "a planted file in a subfolder",
  ({ path }) => {
    mkdirSync(path(".claude/agents/sub"));
    writeFileSync(path(".claude/agents/sub/vira.md"), "---\nname: vira\n---\n");
  },
  /vira\.md was not built/,
);
rejects("an unknown field", ({ edit }) => edit(roster, '"team": "Guard"', '"taem": "Guard"'), /unknown field "taem"/, { rebuild: true });
rejects("a member listed twice", ({ edit }) => edit(roster, '"satya":', '"vira":'), /lists "vira" twice/, { rebuild: true });
rejects("no personality", ({ edit }) => edit(roster, '["direct", "curious"]', "[]"), /at least one personality/, { rebuild: true });
rejects("an unknown personality", ({ edit }) => edit(roster, '"bold"', '"silly"'), /silly\.md does not exist/, { rebuild: true });
rejects("an empty personality", ({ path }) => writeFileSync(path("crew/personalities/bold.md"), "\n"), /bold\.md is empty/, { rebuild: true });
rejects("an unknown tool", ({ edit }) => edit("crew/roles/code-reviewer.md", "Grep", "Grpe"), /unknown tool "Grpe"/, { rebuild: true });
