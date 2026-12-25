/**
 * Small in-memory stand-in for the two Supabase clients, used by the 02 tests.
 * It applies filters for real, so a route that forgets one reads the wrong
 * rows here too, and it records which client made each write.
 *
 * It answers permission lookups from the role grants the database is seeded
 * with. It does not know about database access rules. Those are proved in
 * supabase/tests/database/02_access_gaps.test.sql.
 */
import type { Permission } from "@/lib/permissions";
import { grantsOf } from "./role-grants";

type Row = Record<string, unknown>;

export interface Write {
  client: "user" | "service";
  table: string;
  op: "insert" | "update" | "upsert" | "delete";
  values: Row | Row[];
}

export interface FakeDb {
  userId: string | null;
  tables: Record<string, Row[]>;
  writes: Write[];
  /** Permissions the caller holds through a seat, on top of their role. */
  seats: Permission[];
  /** `table.op` that should fail, e.g. "payment_items.update" or "rpc.has_permission". */
  failOn: Set<string>;
  /** What other database functions return, by name. */
  answers: Record<string, unknown>;
  /** Unique rules, as [table, columns]. Rows with a column missing are not compared. */
  unique: Array<[table: string, columns: string[]]>;
}

export function createFakeDb(): FakeDb {
  return { userId: "u1", tables: {}, writes: [], seats: [], failOn: new Set(), answers: {}, unique: [] };
}

export function writesTo(db: FakeDb, table: string): Write[] {
  return db.writes.filter((w) => w.table === table);
}

let nextId = 0;

/** As in the real project: a longer list is cut here without an error. */
const MAX_ROWS = 1000;
/** Filters go in the address, so a real request with 500 ids is refused. */
const MAX_IDS = 250;

export function fakeClient(db: FakeDb, client: "user" | "service") {
  function from(table: string) {
    const tests: Array<(row: Row) => boolean> = [];
    let op: "select" | Write["op"] = "select";
    let values: Row | Row[] = {};
    let sort: { column: string; ascending: boolean } | null = null;
    let max = MAX_ROWS;
    let head = false;
    let tooLong = false;

    // Filters on an embedded table ("housing_rooms.org_id") are left out.
    const where = (column: string, test: (value: unknown) => boolean) => {
      if (!column.includes(".")) tests.push((row) => test(row[column]));
      return query;
    };

    function run(): { data: Row[] | null; error: { message: string; code?: string } | null; count?: number } {
      if (tooLong) return { data: null, error: { message: "URI too long" } };
      if (op !== "select") {
        db.writes.push({ client, table, op, values });
      }
      if (db.failOn.has(`${table}.${op}`)) return { data: null, error: { message: "db failure" } };
      const rows = (db.tables[table] ??= []);
      if (op === "insert" || op === "upsert") {
        const added = [values].flat().map((v) => ({ id: `new-${(nextId += 1)}`, ...v }));
        const repeats = op === "insert" && db.unique.some(([t, columns]) => t === table && added.some((a: Row) =>
          rows.some((row) => columns.every((c) => a[c] != null && a[c] === row[c]))));
        if (repeats) return { data: null, error: { message: "duplicate key", code: "23505" } };
        rows.push(...added);
        return { data: added, error: null };
      }
      const matched = rows.filter((row) => tests.every((test) => test(row)));
      if (op === "delete") db.tables[table] = rows.filter((row) => !matched.includes(row));
      if (op === "update") matched.forEach((row) => Object.assign(row, values));
      if (sort) {
        const { column, ascending } = sort;
        const text = (row: Row) => String(row[column] ?? "");
        matched.sort((a, b) => (text(a) < text(b) ? -1 : text(a) > text(b) ? 1 : 0) * (ascending ? 1 : -1));
      }
      const shown = op === "select" ? matched.slice(0, Math.min(max, MAX_ROWS)) : matched;
      // Copies, as a real database gives: a later update must not change them.
      return { data: head ? null : shown.map((row) => ({ ...row })), error: null, count: matched.length };
    }

    const one = async () => {
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    };
    const write = (kind: Write["op"]) => (v: Row | Row[] = {}) => {
      op = kind;
      values = v;
      return query;
    };

    const query = {
      select: (_columns?: string, options?: { count?: string; head?: boolean }) => {
        if (options?.head) head = true;
        return query;
      },
      insert: write("insert"),
      update: write("update"),
      upsert: write("upsert"),
      delete: write("delete"),
      eq: (c: string, v: unknown) => where(c, (x) => x === v),
      neq: (c: string, v: unknown) => where(c, (x) => x !== v),
      gt: (c: string, v: unknown) => where(c, (x) => String(x) > String(v)),
      gte: (c: string, v: unknown) => where(c, (x) => x != null && String(x) >= String(v)),
      lt: (c: string, v: unknown) => where(c, (x) => x != null && String(x) < String(v)),
      lte: (c: string, v: unknown) => where(c, (x) => x != null && String(x) <= String(v)),
      in: (c: string, v: unknown[]) => {
        if (v.length > MAX_IDS) tooLong = true;
        return where(c, (x) => v.includes(x));
      },
      is: (c: string, v: null) => where(c, (x) => (x ?? null) === v),
      not: (c: string, _op: "in" | "is", list: string | null) => where(c, (x) => list === null ? x != null : !list.replace(/[()"]/g, "").split(",").includes(String(x))),
      or: () => query,
      order: (column: string, options?: { ascending?: boolean }) => {
        sort ??= { column, ascending: options?.ascending !== false };
        return query;
      },
      limit: (count: number) => {
        max = count;
        return query;
      },
      single: one,
      maybeSingle: one,
      then: (resolve: (r: ReturnType<typeof run>) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return query;
  }

  // has_permission() and effective_permissions(), as migration 101 defines
  // them: the caller's role plus `seats`, skipping removed, invited and
  // suspended members.
  async function rpc(fn: string, args: { p_org_id?: string; p_permission?: string; p_task_id?: string } = {}) {
    if (db.failOn.has(`rpc.${fn}`)) return { data: null, error: { message: "db failure" } };
    if (db.answers[fn] !== undefined) return { data: db.answers[fn], error: null };
    // can_assign_task(), as migration 227 defines it, looks at the task's chapter.
    const task = (db.tables.tasks ?? []).find((t) => t.id === args.p_task_id);
    const member = (db.tables.org_members ?? []).find((m) =>
      m.org_id === (args.p_org_id ?? task?.org_id) && m.user_id === db.userId
      && !["removed", "pending_invite", "suspended"].includes(String(m.status)));
    const held: string[] = member ? [...grantsOf(String(member.role)), ...db.seats] : [];
    if (fn === "has_permission") return { data: held.includes(String(args.p_permission)), error: null };
    if (fn === "can_assign_task") {
      return { data: held.includes("manage_tasks") || Boolean(member && task?.created_by === db.userId), error: null };
    }
    if (fn === "effective_permissions") return { data: [...new Set(held)], error: null };
    return { data: null, error: { message: `unknown function ${fn}` } };
  }

  return { from, rpc, auth: { getUser: async () => ({ data: { user: db.userId ? { id: db.userId } : null } }) } };
}
