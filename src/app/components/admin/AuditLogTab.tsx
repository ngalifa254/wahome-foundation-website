import React, {useMemo, useState} from "react";
import {formatAuditTime, type AuditEntry} from "./teamApi";

/*
 * The audit log.
 *
 * Newest first, and ordered by time alone. Each entry carries a finished
 * sentence written when the change happened, so a role that has since been
 * renamed or deleted still reads correctly here; the raw before and after are
 * kept on the document for anyone who needs the exact ids.
 *
 * The filter works over the page in the browser. Filtering on the server would
 * mean a composite index for a log a small team will not fill, and it would
 * also mean this list could not say how many entries it is filtering out of.
 */

export interface AuditLogTabProps {
  entries: AuditEntry[];
  isLoading: boolean;
  error: string;
}

/** What the action column shows instead of the stored id. */
const ACTION_LABELS: Record<string, string> = {
  "member.added": "Member added",
  "member.roles_changed": "Roles changed",
  "member.removed": "Member removed",
  "role.created": "Role created",
  "role.updated": "Role edited",
  "role.deleted": "Role deleted",
};

/** Everyone who appears in the log, as actor or as target. */
interface Person {
  uid: string;
  label: string;
}

/**
 * The people this page could be filtered by.
 *
 * Both sides of every entry: somebody who was added and never acted still
 * belongs in the list, because "what happened to Jane" is the question this
 * filter is usually being asked.
 */
function peopleIn(entries: readonly AuditEntry[]): Person[] {
  const byUid = new Map<string, string>();
  const remember = (uid: string, label: string) => {
    if (!uid) return;
    const existing = byUid.get(uid);
    if (!existing && label) byUid.set(uid, label);
    else if (!existing) byUid.set(uid, uid);
  };
  for (const entry of entries) {
    remember(entry.actorUid, entry.actorName || entry.actorEmail);
    if (entry.targetType === "member") {
      remember(entry.targetId, entry.targetLabel);
    }
  }
  return [...byUid.entries()]
    .map(([uid, label]) => ({uid, label}))
    .sort((a, b) => a.label.localeCompare(b.label, "en", {sensitivity: "base"}));
}

export function AuditLogTab({entries, isLoading, error}: AuditLogTabProps) {
  const [person, setPerson] = useState("all");
  const people = useMemo(() => peopleIn(entries), [entries]);

  const shown = useMemo(() => {
    if (person === "all") return entries;
    return entries.filter((entry) =>
      entry.actorUid === person ||
      (entry.targetType === "member" && entry.targetId === person));
  }, [entries, person]);

  if (isLoading) {
    return <p role="status" className="admin-state-message">Loading the audit log…</p>;
  }
  if (error) {
    return <p role="alert" className="admin-state-message">{error}</p>;
  }
  if (entries.length === 0) {
    return (
      <p className="admin-state-message">
        Nothing yet. Every change to the team or to a role is recorded here.
      </p>
    );
  }

  return (
    <div className="admin-audit-tab">
      <div className="admin-view-tools">
        <div className="admin-field">
          <span className="admin-field-label">Person</span>
          <select
            aria-label="Filter the audit log by person"
            className="admin-filter-select"
            value={person}
            onChange={(event) => setPerson(event.target.value)}
          >
            <option value="all">Everyone</option>
            {people.map(({uid, label}) => (
              <option key={uid} value={uid}>{label}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="admin-field-help">
        {person === "all" ?
          `The last ${entries.length} ${entries.length === 1 ? "change" : "changes"}, newest first.` :
          `${shown.length} of ${entries.length} ${entries.length === 1 ? "change" : "changes"}, as the person who made it or the person it was made to.`}
      </p>
      {shown.length === 0 ? (
        <p className="admin-state-message">
          This person does not appear in the entries on this page.
        </p>
      ) : (
        <ol className="admin-audit-list">
          {shown.map((entry) => (
            <li key={entry.id} className="admin-audit-entry">
              <div className="admin-audit-meta">
                <span className="admin-audit-action">
                  {ACTION_LABELS[entry.action] ?? entry.action}
                </span>
                <time dateTime={entry.at || undefined}>
                  {formatAuditTime(entry.at)}
                </time>
              </div>
              <p className="admin-audit-summary">{entry.summary}</p>
              <p className="admin-audit-detail">
                {entry.actorEmail || entry.actorUid}
                {entry.targetType === "role" && <> · role <code>{entry.targetId}</code></>}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
