import { accounts } from "./accounts.mjs";
import { ipBucket } from "./security.mjs";
import { pageSize, pageResult, corrected } from "./calls.mjs";
import { resolve } from "node:path";
export function limit(req, kind, max) {
  const key = "ip:" + ipBucket(req, kind),
    now = Date.now();
  accounts.prepare("DELETE FROM attempts WHERE until<=?").run(now);
  const { failures } = accounts
    .prepare(
      "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(login) DO UPDATE SET failures=failures+1 RETURNING failures",
    )
    .get(key, now + 600000);
  return failures > max;
}
function connect() {
  if (
    !accounts
      .prepare("pragma database_list")
      .all()
      .some((x) => x.name === "library")
  )
    accounts
      .prepare("ATTACH DATABASE ? AS library")
      .run(resolve("prisma/calls.db"));
}
export function summaries(opts) {
  connect();
  const { owner, term, status, star, ascending, since, before, skip } = opts;
  const clauses = [],
    values = [];
  function where(test, sql, value) {
    if (test) {
      clauses.push(sql);
      values.push(value);
    }
  }
  where(owner, "o.uid=?", owner);
  where(status, "c.status=?", status);
  where(star, "c.starred=?", 1);
  where(since, "c.created>=?", since);
  where(before, "c.created<?", before);
  where(
    term,
    "instr(lower(concat_ws(' ',c.id,c.title,o.client,u.name,json_extract(c.result,'$.turns'))),lower(?))>0",
    term,
  );
  const order = ascending ? "ASC" : "DESC";
  const rows = accounts
    .prepare(
      `SELECT c.id,c.title,c.created,c.starred,c.status,c.provider,o.client,u.name agent,json_extract(c.result,'$.duration') duration FROM library.Call c LEFT JOIN ownership o ON o.callId=c.id LEFT JOIN users u ON u.id=o.uid ${clauses.length ? "WHERE " + clauses.join(" AND ") : ""} ORDER BY c.created ${order},c.id ${order} LIMIT ? OFFSET ?`,
    )
    .all(...values, pageSize + 1, skip);
  return pageResult(
    rows.map((r) => ({
      ...r,
      starred: !!r.starred,
      created: new Date(r.created),
    })),
  );
}
export function changeCall(user, b) {
  connect();
  accounts.exec("BEGIN IMMEDIATE");
  try {
    const row = accounts
      .prepare(
        "SELECT c.result,c.status,o.uid FROM library.Call c LEFT JOIN ownership o ON o.callId=c.id WHERE c.id=?",
      )
      .get(b.id);
    if (!row || (!user.admin && row.uid !== user.id)) return false;
    row.result = JSON.parse(row.result);
    const patch = corrected(row, b);
    if (!patch) return false;
    accounts
      .prepare(
        "UPDATE library.Call SET result=?,title=coalesce(?,title) WHERE id=?",
      )
      .run(JSON.stringify(patch.result), patch.title ?? null, b.id);
    if (patch.title)
      accounts
        .prepare(
          "INSERT INTO ownership VALUES(?,?,?) ON CONFLICT(callId) DO UPDATE SET client=excluded.client",
        )
        .run(b.id, row.uid || user.id, patch.client);
    accounts.exec("COMMIT");
    return true;
  } finally {
    if (accounts.isTransaction) accounts.exec("ROLLBACK");
  }
}
