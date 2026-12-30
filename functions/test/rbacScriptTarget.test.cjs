const assert = require("node:assert/strict");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {describe, it} = require("node:test");
const {decideScriptTarget, readFlag} = require("../lib/rbacScriptTarget.js");

/*
 * The refusal guards on the RBAC scripts.
 *
 * These are what stand between a mistyped command and a write to the wrong
 * database, so they are tested rather than trusted - and tested without ever
 * running a script with --apply against a real project. The unit tests below
 * cover the rules; the subprocess tests at the end run the real scripts, with
 * a project id that does not exist and a deliberately mismatched --confirm, so
 * every one of them refuses before a Firestore handle is created.
 */

const PRODUCTION = "wahome-foundation";
const DEV = "wahome-foundation-dev";

describe("reading a script flag", () => {
  it("reads a value that follows the flag", () => {
    assert.equal(readFlag(["--project", DEV], "project"), DEV);
    assert.equal(readFlag(["--apply", "--project", DEV], "project"), DEV);
  });

  it("treats an absent flag as empty", () => {
    assert.equal(readFlag([], "project"), "");
    assert.equal(readFlag(["--apply"], "project"), "");
  });

  it("does not read the next flag as a value", () => {
    // `--project --apply` is a missing project, not a project called --apply.
    assert.equal(readFlag(["--project", "--apply"], "project"), "");
    assert.equal(readFlag(["--confirm", "--apply"], "confirm"), "");
  });

  it("treats a trailing flag with nothing after it as empty", () => {
    assert.equal(readFlag(["--project"], "project"), "");
  });
});

describe("deciding what an RBAC script may do", () => {
  const options = {script: "migrate-admin-roles.cjs"};

  it("refuses to assume a project", () => {
    const decision = decideScriptTarget([], options);
    assert.equal(decision.ok, false);
    assert.equal(decision.refusal, "no-project");
    assert.match(decision.messages.join("\n"), /No project is assumed/);
    // A script that defaulted to anything could default to production, so a
    // refusal carries no project at all - and the hint points at dev.
    assert.equal("projectId" in decision, false);
    assert.match(decision.messages.join("\n"), new RegExp(`--project ${DEV}`));
  });

  it("refuses --apply with no --confirm at all", () => {
    const decision = decideScriptTarget(["--project", DEV, "--apply"], options);
    assert.equal(decision.ok, false);
    assert.equal(decision.refusal, "confirm-mismatch");
    assert.match(decision.messages[0], /Refusing to write/);
    assert.match(decision.messages[0], new RegExp(`--confirm ${DEV}`));
  });

  it("refuses --apply when --confirm names a different project", () => {
    /*
     * The case the guard exists for: an --apply meant for dev, pointed at
     * production by editing one half of the command and not the other.
     */
    for (const [project, confirmed] of [
      [PRODUCTION, DEV],
      [DEV, PRODUCTION],
      [PRODUCTION, "wahome-foundation-staging"],
    ]) {
      const decision = decideScriptTarget(
        ["--project", project, "--apply", "--confirm", confirmed], options);
      assert.equal(decision.ok, false,
        `--project ${project} --confirm ${confirmed} must be refused`);
      assert.equal(decision.refusal, "confirm-mismatch");
    }
  });

  it("refuses --apply when --confirm is only a prefix of the project", () => {
    // "wahome-foundation" is a prefix of "wahome-foundation-dev"; a substring
    // match here would be the whole guard undone.
    const decision = decideScriptTarget(
      ["--project", DEV, "--apply", "--confirm", PRODUCTION], options);
    assert.equal(decision.ok, false);
    assert.equal(decision.refusal, "confirm-mismatch");
  });

  it("refuses --apply on a script that never writes", () => {
    const decision = decideScriptTarget(
      ["--project", DEV, "--apply", "--confirm", DEV],
      {script: "report.cjs", writes: false});
    assert.equal(decision.ok, false);
    assert.equal(decision.refusal, "apply-not-supported");
  });

  it("checks for a project before anything else", () => {
    // Otherwise --apply with no project could be reported as a confirm
    // mismatch against an empty project name.
    const decision = decideScriptTarget(["--apply", "--confirm", DEV], options);
    assert.equal(decision.ok, false);
    assert.equal(decision.refusal, "no-project");
  });

  it("allows a dry run with nothing but a project", () => {
    const decision = decideScriptTarget(["--project", PRODUCTION], options);
    assert.equal(decision.ok, true);
    assert.equal(decision.projectId, PRODUCTION);
    // Dry run is the default, including on production.
    assert.equal(decision.apply, false);
  });

  it("allows --apply when the project is named twice and matches", () => {
    const decision = decideScriptTarget(
      ["--project", DEV, "--apply", "--confirm", DEV], options);
    assert.equal(decision.ok, true);
    assert.equal(decision.projectId, DEV);
    assert.equal(decision.apply, true);
  });

  it("ignores --confirm without --apply", () => {
    const decision = decideScriptTarget(
      ["--project", DEV, "--confirm", PRODUCTION], options);
    assert.equal(decision.ok, true);
    assert.equal(decision.apply, false);
  });
});

/*
 * The real scripts, refusing for real.
 *
 * "no-such-project-rbac-test" is not a Google Cloud project, and every
 * invocation below is refused before resolveTarget creates a Firestore handle,
 * so nothing is contacted and nothing is written. The mismatched --confirm is
 * the point: it proves the guard fires on the exact shape of a mistyped apply.
 */
const SCRIPTS = [
  "seed-rbac-roles.cjs",
  "migrate-admin-roles.cjs",
  "seed-event-sponsors.cjs",
];
const FAKE_PROJECT = "no-such-project-rbac-test";

/**
 * Runs a script and returns its exit code and stderr.
 * @param {string} script The script filename.
 * @param {string[]} args The arguments to pass.
 * @return {{status: number, stderr: string, stdout: string}} The result.
 */
function run(script, args) {
  try {
    const stdout = execFileSync(
      process.execPath,
      [path.join(__dirname, "..", "scripts", script), ...args],
      {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 20000},
    );
    return {status: 0, stdout, stderr: ""};
  } catch (error) {
    return {
      status: error.status ?? -1,
      stdout: error.stdout ?? "",
      stderr: error.stderr ?? "",
    };
  }
}

describe("the scripts refuse a mistyped apply", () => {
  for (const script of SCRIPTS) {
    it(`${script} exits non-zero with no project`, () => {
      const result = run(script, []);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /No project is assumed/);
      assert.equal(result.stdout, "");
    });

    it(`${script} refuses --apply with no --confirm`, () => {
      const result = run(script, ["--project", FAKE_PROJECT, "--apply"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Refusing to write/);
      // Nothing was connected to, so nothing was printed about a project.
      assert.equal(result.stdout, "");
    });

    it(`${script} refuses --apply with a mismatched --confirm`, () => {
      const result = run(script, [
        "--project", FAKE_PROJECT,
        "--apply",
        "--confirm", `${FAKE_PROJECT}-other`,
      ]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(`--confirm ${FAKE_PROJECT} as well`));
      assert.equal(result.stdout, "");
    });
  }
});
