/*
 * What an RBAC script was asked to do, decided without doing any of it.
 *
 * The refusal rules are the only thing standing between a mistyped command and
 * a write to the wrong database, so they are kept pure and tested rather than
 * verified by running the scripts with --apply and seeing what happens. Nothing
 * here reads argv, touches Firestore or exits the process: scripts/rbac-target
 * does that, and this decides.
 */

/** Why a script refused to run. */
export type ScriptTargetRefusal =
  | "no-project"
  | "apply-not-supported"
  | "confirm-mismatch";

/** What to do, or why not. */
export type ScriptTargetDecision =
  | {
      readonly ok: true;
      readonly projectId: string;
      /** False for a dry run, which is always the default. */
      readonly apply: boolean;
    }
  | {
      readonly ok: false;
      readonly refusal: ScriptTargetRefusal;
      /** The lines to print before exiting non-zero. */
      readonly messages: readonly string[];
    };

/** How a script may be invoked. */
export interface ScriptTargetOptions {
  /** The script's filename, for the usage line. */
  readonly script: string;
  /** Whether the script can write at all. Defaults to true. */
  readonly writes?: boolean;
}

/**
 * Reads a --name value from a script's arguments.
 *
 * A flag whose next argument is itself a flag counts as absent, so
 * `--project --apply` is a missing project rather than a project called
 * "--apply".
 * @param {string[]} argv The arguments, without the node and script entries.
 * @param {string} name The flag name, without dashes.
 * @return {string} The value, or "" when the flag is absent or has no value.
 */
export function readFlag(argv: readonly string[], name: string): string {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return "";
  const value = argv[index + 1];
  return value && !value.startsWith("--") ? value : "";
}

/**
 * Decides which project a script should touch, and whether it may write.
 *
 * Three refusals, in order:
 *
 * 1. no-project - nothing is assumed. A script that picked a default could
 *    pick production.
 * 2. apply-not-supported - --apply passed to a script that never writes, which
 *    means the caller believes something is about to happen that is not.
 * 3. confirm-mismatch - --apply without --confirm naming the same project.
 *    Naming it twice is what stops an --apply meant for dev reaching
 *    production, and it is checked before any Firestore handle exists.
 * @param {string[]} argv The arguments, without the node and script entries.
 * @param {ScriptTargetOptions} options How this script may be invoked.
 * @return {ScriptTargetDecision} The target, or the refusal and its wording.
 */
export function decideScriptTarget(
  argv: readonly string[],
  options: ScriptTargetOptions,
): ScriptTargetDecision {
  const writes = options.writes ?? true;
  const projectId = readFlag(argv, "project");
  const apply = argv.includes("--apply");
  const confirmed = readFlag(argv, "confirm");

  if (!projectId) {
    const usage = writes ?
      " [--apply --confirm <projectId>]" :
      "";
    return {
      ok: false,
      refusal: "no-project",
      messages: [
        `Usage: node functions/scripts/${options.script} ` +
          `--project <projectId>${usage}`,
        "No project is assumed. Pass --project wahome-foundation-dev for the " +
          "dev project.",
      ],
    };
  }

  if (apply && !writes) {
    return {
      ok: false,
      refusal: "apply-not-supported",
      messages: ["This script never writes, so --apply means nothing here."],
    };
  }

  if (apply && confirmed !== projectId) {
    return {
      ok: false,
      refusal: "confirm-mismatch",
      messages: [
        `Refusing to write: --apply needs --confirm ${projectId} as well.`,
        "Naming the project twice is what stops an --apply meant for dev " +
          "landing on production.",
      ],
    };
  }

  return {ok: true, projectId, apply};
}
