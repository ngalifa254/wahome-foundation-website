#!/usr/bin/env node
/*
 * Rewrites the generated tables in docs/rbac-permissions.md.
 *
 * The document is part prose and part data. The prose - what each role is for,
 * which judgement calls were made, what is enforced where - is written by hand
 * and left alone. The tables are the catalogue, and a catalogue of sixty-odd
 * permissions across six roles is not something anybody should be editing by
 * hand: one missed tick and the document says the opposite of the code.
 *
 * So the tables sit between markers and this script replaces what is between
 * them. Run it after any change to permissions.ts:
 *
 *   node functions/scripts/write-permission-docs.cjs
 *
 * It reads the compiled catalogue, so run `npm --prefix functions run build`
 * first. permissionCatalogue.test.cjs then checks the result: that every
 * permission is documented, that nothing is documented which does not exist,
 * and that the sizes the prose quotes are the real ones.
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  BUILT_IN_ROLES,
  BUILT_IN_ROLE_IDS,
  PERMISSION_CATALOGUE,
} = require("../lib/permissions.js");

const DOC = path.join(__dirname, "..", "..", "docs", "rbac-permissions.md");

/** The role columns of the catalogue table, in order, with their headings. */
const COLUMNS = [
  {id: "superadmin", heading: "super"},
  {id: "staff-legacy", heading: "staff-legacy"},
  {id: "race-coordinator", heading: "race"},
  {id: "finance", heading: "finance"},
  {id: "scholarship-officer", heading: "scholar"},
  {id: "viewer", heading: "viewer"},
];

/** Who each role is assigned to, for the summary table's last column. */
const ASSIGNED = {
  "superadmin": "the three superadmin accounts",
  "staff-legacy": "every other existing admin",
  "race-coordinator": "nobody yet",
  "finance": "nobody yet",
  "scholarship-officer": "nobody yet",
  "viewer": "nobody yet",
};

/** The heading each app's section carries. */
const SECTIONS = [
  {app: "website", title: "Website"},
  {app: "student-center", title: "Student Center"},
  {app: "both", title: "Both apps"},
];

const held = new Map(BUILT_IN_ROLE_IDS.map(
  (id) => [id, new Set(BUILT_IN_ROLES[id].permissions)]));

/**
 * The summary table of roles and their sizes.
 * @return {string} The markdown table.
 */
function rolesTable() {
  const rows = BUILT_IN_ROLE_IDS.map((id) => {
    const role = BUILT_IN_ROLES[id];
    return `| \`${id}\` | ${role.name} | ${role.permissions.length} | ` +
      `${ASSIGNED[id] ?? "nobody yet"} |`;
  });
  return [
    "| Role id | Name | Permissions | Assigned to |",
    "| --- | --- | --: | --- |",
    ...rows,
  ].join("\n");
}

/**
 * One app's permission table, with a tick per role that holds each name.
 * @param {string} app The PermissionApp value to list.
 * @return {string} The markdown table.
 */
function catalogueTable(app) {
  const headings = COLUMNS.map((column) => column.heading).join(" | ");
  const rows = PERMISSION_CATALOGUE
    .filter((entry) => entry.app === app)
    .map((entry) => {
      const ticks = COLUMNS
        .map((column) => held.get(column.id).has(entry.name) ? "✓" : "—")
        .join(" | ");
      return `| \`${entry.name}\` | ${ticks} | ${entry.summary} |`;
    });
  return [
    `| Permission | ${headings} | Covers |`,
    `| --- | ${COLUMNS.map(() => ":-:").join(" | ")} | --- |`,
    ...rows,
  ].join("\n");
}

/**
 * Every app section, each with its heading and table.
 * @return {string} The markdown.
 */
function catalogueSections() {
  return SECTIONS.map(({app, title}) => {
    const count = PERMISSION_CATALOGUE.filter((e) => e.app === app).length;
    return `### ${title} (${count})\n\n${catalogueTable(app)}`;
  }).join("\n\n");
}

/**
 * Replaces the text between one pair of markers.
 * @param {string} text The whole document.
 * @param {string} marker The marker name.
 * @param {string} body The replacement text.
 * @return {string} The document with that region replaced.
 */
function replaceRegion(text, marker, body) {
  const open = `<!-- generated:${marker} -->`;
  const close = `<!-- /generated:${marker} -->`;
  const start = text.indexOf(open);
  const end = text.indexOf(close);
  if (start === -1 || end === -1 || end < start) {
    console.error(`docs/rbac-permissions.md has no ${marker} region. ` +
      `Expected ${open} ... ${close}.`);
    process.exit(1);
  }
  return text.slice(0, start + open.length) +
    `\n\n${body}\n\n` +
    text.slice(end);
}

const original = fs.readFileSync(DOC, "utf8");
const crlf = original.includes("\r\n");
let text = original.replace(/\r\n/g, "\n");
text = replaceRegion(text, "roles", rolesTable());
text = replaceRegion(text, "catalogue", catalogueSections());
fs.writeFileSync(DOC, crlf ? text.replace(/\n/g, "\r\n") : text, "utf8");

const changed = text !== original.replace(/\r\n/g, "\n");
console.log(changed ?
  "docs/rbac-permissions.md: tables rewritten from the catalogue." :
  "docs/rbac-permissions.md: already up to date.");
