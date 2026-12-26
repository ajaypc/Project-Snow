import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Group, Reader } from "@/lib/mcp/access";
import { DATASETS, fieldKind, fieldNames, type Dataset, type FieldKind } from "@/lib/mcp/catalog";
import { dateKeyInZone, resolveTimeZone } from "@/lib/datetime";
import { isModulePathAllowedForUser } from "@/lib/module-access";
import { fetchAllRows } from "@/lib/supabase/paging";

/** Something the asker can fix. The text goes back to the AI app as it is. */
export class AskError extends Error {}

export const OPERATORS = ["is", "is_not", "more_than", "at_least", "less_than", "at_most", "contains", "one_of", "is_empty", "is_not_empty"] as const;
export interface Filter {
  field: string;
  op: (typeof OPERATORS)[number];
  value?: string | number | boolean | (string | number)[];
}

export const MAX_ROWS = 200;
/** How far paging goes. Past it, a total or a narrower question is the right tool. */
const MAX_REACH = 1000;
const MAX_TOTAL_ROWS = 20_000;
const MAX_TEXT = 2000;

type Row = Record<string, unknown>;
/** A set of groups that share the same limit on whose rows show. */
interface Scope { groups: Group[]; own?: boolean; hide?: boolean }
// The select is built from the list in catalog.ts, so the typed query builder can't follow it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Query = any;

export function findDataset(name: string): Dataset {
  if (!Object.hasOwn(DATASETS, name)) throw new AskError(`There is no data called "${name}". Choose one of: ${Object.keys(DATASETS).join(", ")}.`);
  return DATASETS[name];
}

function kindOf(dataset: Dataset, name: string): FieldKind {
  const kind = fieldKind(dataset, name);
  if (!kind) throw new AskError(`There is no field called "${name}" here. Choose from: ${fieldNames(dataset).join(", ")}.`);
  return kind;
}

/** Groups named by id or by name. All of them when nothing is named. */
export function pickGroups(groups: Group[], wanted?: string): Group[] {
  if (!groups.length) throw new AskError("You are not an active member of any group in TouseOS, so there is nothing to show.");
  if (!wanted) return groups;
  const text = wanted.trim().toLowerCase();
  const exact = groups.filter((g) => g.id === text || g.name.toLowerCase() === text);
  const found = exact.length ? exact : groups.filter((g) => g.name.toLowerCase().includes(text));
  if (found.length !== 1) throw new AskError(`${found.length ? "More than one group matches" : "You are not in a group called"} "${wanted}". Your groups: ${groups.map((g) => g.name).join(", ")}.`);
  return found;
}

/** Splits the groups by what the person may see in each. An empty list means they may see nothing here. */
export function scopesFor(dataset: Dataset, groups: Group[], mineOnly = false): Scope[] {
  if (mineOnly && !dataset.mine) throw new AskError("This data does not belong to one person, so `mine` can't be used with it.");
  const scopes = new Map<string, Scope>();
  for (const group of groups) {
    const own = mineOnly || Boolean(dataset.everyone && !dataset.everyone(group));
    if (own && (!dataset.mine || (dataset.mine.by === "member" && !group.memberId))) continue;
    const hide = Boolean(dataset.hide && !dataset.hide.unless(group));
    const key = `${own}|${hide}`;
    const scope = scopes.get(key) ?? { groups: [], own, hide };
    scope.groups.push(group);
    scopes.set(key, scope);
  }
  return [...scopes.values()];
}

/** The instant a calendar day starts in a zone. */
function dayStart(day: string, timeZone: string): string {
  const midnightUtc = Date.parse(`${day}T00:00:00Z`);
  const shown = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "medium" }).format(midnightUtc);
  return new Date(2 * midnightUtc - Date.parse(`${shown.replace(" ", "T")}Z`)).toISOString();
}

/** "2026-10-03 18:00" in the group's own time zone. */
function clockTime(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(new Date(instant));
}

function checkValue(name: string, kind: FieldKind, value: unknown, timeZone: string): string | number | boolean {
  if (typeof kind === "object") {
    const known = kind.find((k) => k === String(value).toLowerCase());
    if (!known) throw new AskError(`"${name}" can be: ${kind.join(", ")}.`);
    return known;
  }
  if (kind === "number") {
    const n = typeof value === "string" && value.trim() ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) throw new AskError(`"${name}" needs a number.`);
    return n;
  }
  if (kind === "yes/no") {
    if (value !== true && value !== false && value !== "true" && value !== "false") throw new AskError(`"${name}" needs true or false.`);
    return value === true || value === "true";
  }
  const text = String(value ?? "");
  if (kind === "id" && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text)) throw new AskError(`"${name}" needs an id from an earlier answer.`);
  if ((kind === "date" || kind === "time") && (!/^\d{4}-\d{2}-\d{2}/.test(text) || Number.isNaN(Date.parse(text)))) {
    throw new AskError(`"${name}" needs a date such as 2026-09-01${kind === "time" ? ", or a time such as 2026-09-01T18:00:00-05:00" : ""}.`);
  }
  if (kind === "date") return text.slice(0, 10);
  if (kind !== "time") return text;
  // Without an offset it means the group's own clock, not the server's.
  if (text.length === 10) return dayStart(text, timeZone);
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return new Date(text).toISOString();
  const day = text.slice(0, 10);
  return new Date(Date.parse(dayStart(day, timeZone)) + Date.parse(`${day}T${text.slice(11)}Z`) - Date.parse(`${day}T00:00:00Z`)).toISOString();
}

function applyFilter(query: Query, dataset: Dataset, { field, op, value }: Filter, timeZone: string): Query {
  const kind = kindOf(dataset, field);
  if (op === "is_empty") return query.is(field, null);
  if (op === "is_not_empty") return query.not(field, "is", null);
  if (value === undefined || value === "") throw new AskError(`The filter on "${field}" needs a value.`);
  if (op === "one_of") {
    const list = Array.isArray(value) ? value : [value];
    if (!list.length || list.length > 100) throw new AskError("`one_of` takes 1 to 100 values.");
    return query.in(field, list.map((v) => checkValue(field, kind, v, timeZone)));
  }
  if (Array.isArray(value)) throw new AskError(`Use \`one_of\` to give "${field}" several values.`);
  if (op === "contains") {
    if (kind !== "text") throw new AskError(`\`contains\` works on text, and "${field}" is not text.`);
    return query.ilike(field, `%${String(value).replace(/[\\%_]/g, "\\$&")}%`);
  }
  const checked = checkValue(field, kind, value, timeZone);
  if (op === "is") return kind === "text" ? query.ilike(field, String(checked).replace(/[\\%_]/g, "\\$&")) : query.eq(field, checked);
  if (op === "is_not") return query.neq(field, checked);
  if (kind !== "number" && kind !== "date" && kind !== "time") throw new AskError(`"${field}" can't be compared with \`${op}\`.`);
  return query[{ more_than: "gt", at_least: "gte", less_than: "lt", at_most: "lte" }[op]](field, checked);
}

/** `id, event:events!inner(org_id, title)`. A join is `!inner` when a filter or the group depends on it. */
function selectFor(dataset: Dataset, fields: string[], filters: Filter[]): string {
  const orgJoin = dataset.org?.split(".")[0];
  const joined = new Map<string, Set<string>>();
  const plain = new Set([dataset.key ?? "id"]);
  if (orgJoin) joined.set(orgJoin, new Set(["org_id"]));
  else plain.add("org_id");
  for (const name of [...fields, ...filters.map((f) => f.field)]) {
    kindOf(dataset, name);
    const [join, field] = name.split(".");
    if (field === undefined) plain.add(join);
    else joined.set(join, (joined.get(join) ?? new Set()).add(field));
  }
  const inner = new Set([orgJoin, ...filters.filter((f) => f.field.includes(".")).map((f) => f.field.split(".")[0])]);
  return [...plain, ...[...joined].map(([join, cols]) => `${join}:${dataset.joins![join].table}${inner.has(join) ? "!inner" : ""}(${[...cols].join(", ")})`)].join(", ");
}

function build(supabase: SupabaseClient, dataset: Dataset, scope: Scope, userId: string, select: string, filters: Filter[], options?: { count: "exact" }): Query {
  let query: Query = supabase.from(dataset.table).select(select, options).in(dataset.org ?? "org_id", scope.groups.map((g) => g.id));
  if (scope.own && dataset.mine) {
    query = dataset.mine.by === "user"
      ? query.eq(dataset.mine.column, userId)
      : query.in(dataset.mine.column, scope.groups.flatMap((g) => g.memberId ?? []));
  }
  if (scope.hide && dataset.hide) query = query.neq(dataset.hide.column, dataset.hide.value);
  return filters.reduce((q, f) => applyFilter(q, dataset, f, resolveTimeZone(scope.groups[0].timeZone)), query);
}

function valueAt(row: Row, name: string): unknown {
  const [first, second] = name.split(".");
  return second === undefined ? row[first] : (row[first] as Row | null | undefined)?.[second];
}

const orgOf = (dataset: Dataset, row: Row) => String(valueAt(row, dataset.org ?? "org_id"));

/** Empty values last, whichever way the list runs. */
function compare(a: unknown, b: unknown, descending: boolean): number {
  if (a == null || b == null) return a == null ? (b == null ? 0 : 1) : -1;
  const order = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
  return descending ? -order : order;
}

async function start(reader: Reader, groups: Group[], name: string, wanted: string | undefined, mineOnly: boolean | undefined) {
  const dataset = findDataset(name);
  const chosen = pickGroups(groups, wanted);
  if (!(await isModulePathAllowedForUser(dataset.page, reader.userId))) throw new AskError("This part of TouseOS is switched off for your group.");
  const scopes = scopesFor(dataset, chosen, mineOnly);
  if (!scopes.length) throw new AskError(`Your role doesn't let you see "${name}" in ${chosen.map((g) => g.name).join(", ")}.`);
  const notes: string[] = [];
  const own = scopes.filter((s) => s.own && !mineOnly).flatMap((s) => s.groups);
  if (own.length) notes.push(`Only your own rows are shown for ${own.map((g) => g.name).join(", ")}, because your role there doesn't show everyone's.`);
  const seen = new Set(scopes.flatMap((s) => s.groups));
  const missing = chosen.filter((g) => !seen.has(g));
  if (missing.length) notes.push(`Your role doesn't let you see this in ${missing.map((g) => g.name).join(", ")}, so it is left out.`);
  return { dataset, scopes, notes, byId: new Map(chosen.map((g) => [g.id, g])) };
}

export interface LookUp { data: string; group?: string; fields?: string[]; filters?: Filter[]; mine?: boolean; order_by?: string; descending?: boolean; limit?: number; skip?: number }

/** One page of rows. */
export async function lookUp(reader: Reader, groups: Group[], ask: LookUp) {
  const { dataset, scopes, notes, byId } = await start(reader, groups, ask.data, ask.group, ask.mine);
  const filters = ask.filters ?? [];
  const fields = ask.fields?.length ? ask.fields : fieldNames(dataset);
  const limit = Math.min(ask.limit ?? 50, MAX_ROWS);
  const skip = ask.skip ?? 0;
  if (skip + limit > MAX_REACH) throw new AskError(`Lists stop at ${MAX_REACH} rows. Add a filter, or use \`add_up\` for counts and sums.`);

  const orderBy = ask.order_by;
  if (orderBy) {
    const kind = kindOf(dataset, orderBy);
    if (orderBy.includes(".") || !["text", "number", "date", "time"].includes(kind as string)) throw new AskError(`Rows can't be sorted by "${orderBy}". Use a text, number, date or time field without a dot.`);
  }
  const select = selectFor(dataset, orderBy ? [...fields, orderBy] : fields, filters);
  const key = dataset.key ?? "id";
  const pages = await Promise.all(scopes.map(async (scope) => {
    let query = build(reader.supabase, dataset, scope, reader.userId, select, filters, { count: "exact" });
    if (orderBy) query = query.order(orderBy, { ascending: !ask.descending, nullsFirst: false });
    // Each scope gives enough to fill the page alone; together they are cut to size below.
    const { data, error, count } = await query.order(key, { ascending: true }).range(scopes.length > 1 ? 0 : skip, skip + limit - 1);
    if (error?.code === "PGRST103") return { rows: [] as Row[], count: Number(count ?? 0) }; // Skipped past the end.
    if (error) throw error;
    return { rows: (data ?? []) as Row[], count: Number(count ?? 0) };
  }));

  let rows = pages.flatMap((p) => p.rows);
  if (scopes.length > 1) {
    if (orderBy) rows.sort((a, b) => compare(valueAt(a, orderBy), valueAt(b, orderBy), Boolean(ask.descending)));
    rows = rows.slice(skip, skip + limit);
  }
  const matching = pages.reduce((n, p) => n + p.count, 0);
  if (skip + rows.length < matching) notes.push(`These are rows ${skip + 1} to ${skip + rows.length} of ${matching}. Don't add up or count from a part of the list; use \`add_up\`.`);

  return {
    matching,
    rows: rows.map((row) => {
      const group = byId.get(orgOf(dataset, row));
      const out: Row = { group: group?.name };
      for (const name of fields) {
        const raw = valueAt(row, name);
        const value = raw && fieldKind(dataset, name) === "time" ? clockTime(String(raw), resolveTimeZone(group?.timeZone)) : raw;
        out[name] = typeof value === "string" && value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}… (cut short)` : value ?? null;
      }
      return out;
    }),
    ...(notes.length ? { notes } : {}),
  };
}

export interface AddUp { data: string; group?: string; filters?: Filter[]; mine?: boolean; sum?: string[]; by?: string; by_month?: boolean }

/** Counts and sums over every matching row, never a part of them. */
export async function addUp(reader: Reader, groups: Group[], ask: AddUp) {
  const { dataset, scopes, notes, byId } = await start(reader, groups, ask.data, ask.group, ask.mine);
  const filters = ask.filters ?? [];
  const sums = ask.sum ?? [];
  for (const name of sums) if (kindOf(dataset, name) !== "number") throw new AskError(`"${name}" is not a number, so it can't be added up.`);
  const byKind = ask.by && ask.by !== "group" ? kindOf(dataset, ask.by) : undefined;
  if (ask.by_month && byKind !== "date" && byKind !== "time") throw new AskError("`by_month` needs `by` to be a date or time field.");

  const select = selectFor(dataset, [...sums, ...(byKind ? [ask.by!] : [])], filters);
  const parts = await Promise.all(scopes.map(async (scope) => {
    const { data, error } = await fetchAllRows<Row>(() => build(reader.supabase, dataset, scope, reader.userId, select, filters, { count: "exact" }), { key: dataset.key, maxRows: MAX_TOTAL_ROWS });
    if (error) {
      if (error.message.includes(String(MAX_TOTAL_ROWS))) throw new AskError("That is too much to add up at once. Ask about one group or a shorter time.");
      throw error;
    }
    return data;
  }));

  interface Total { rows: number; sums: Record<string, number> }
  const add = (total: Total, row: Row) => {
    total.rows += 1;
    for (const name of sums) total.sums[name] = Math.round((total.sums[name] + Number(valueAt(row, name) ?? 0)) * 100) / 100;
  };
  const empty = (): Total => ({ rows: 0, sums: Object.fromEntries(sums.map((s) => [s, 0])) });
  const all = empty();
  const split = new Map<string, Total>();
  for (const row of parts.flat()) {
    add(all, row);
    if (!ask.by) continue;
    const group = byId.get(orgOf(dataset, row));
    let label = ask.by === "group" ? group?.name ?? "" : String(valueAt(row, ask.by) ?? "(empty)");
    if (byKind === "time" && label !== "(empty)") label = dateKeyInZone(label, resolveTimeZone(group?.timeZone));
    if (ask.by_month && label !== "(empty)") label = label.slice(0, 7);
    if (!split.has(label)) split.set(label, empty());
    add(split.get(label)!, row);
  }
  const lines = [...split].map(([label, t]) => ({ [ask.by ?? ""]: label, rows: t.rows, ...t.sums }));
  lines.sort((a, b) => (ask.by_month ? String(a[ask.by!]).localeCompare(String(b[ask.by!])) : Number(b[sums[0] ?? "rows"]) - Number(a[sums[0] ?? "rows"])));
  if (lines.length > MAX_ROWS) notes.push(`Showing the top ${MAX_ROWS} of ${lines.length}. \`total\` covers all of them.`);
  return { total: { rows: all.rows, ...all.sums }, ...(ask.by ? { split: lines.slice(0, MAX_ROWS) } : {}), ...(notes.length ? { notes } : {}) };
}
