import { FINANCE_VIEWERS } from "@/lib/finance-access";
import type { Permission, RoleName } from "@/lib/permissions";
import { POINT_MANAGERS } from "@/lib/point-access";

/**
 * What a connected AI app can look up. Nothing outside this list is readable,
 * and the database's access rules still apply to every row.
 *
 * Adding something: list only columns the person would see on the page named in
 * `page`, and copy any limit that page has (`everyone`, `hide`), because some
 * tables are readable more widely in the database than the app shows them.
 * Left out on purpose: links that work without signing in, contact details,
 * private messages, GreekMatch, votes, conduct cases, incident and injury
 * reports, hardship requests, and officers' notes on recruits.
 */

export type FieldKind = "id" | "text" | "number" | "date" | "time" | "yes/no" | "list" | readonly string[];

export interface Dataset {
  table: string;
  about: string;
  /** The app page that shows this. Switched off there means switched off here. */
  page: string;
  fields: Record<string, FieldKind>;
  /** Details from a linked record: name -> its table and columns. */
  joins?: Record<string, { table: string; fields: Record<string, FieldKind> }>;
  /** Unique column. Default `id`. */
  key?: string;
  /** Where the group's id is. Default `org_id`; `event.org_id` means through that join. */
  org?: string;
  /** Which rows are the person's own: by roster entry or by login. */
  mine?: { by: "member" | "user"; column: string };
  /**
   * Who sees everyone's rows in a group. Others get only their own rows (none
   * if `mine` is not set), and the answer says so. When the database already
   * limits the rows, repeat its rule here: otherwise "nobody owes anything"
   * and "you can't see what others owe" look the same.
   */
  everyone?: Rule;
  /** Rows hidden from people the rule doesn't pass. */
  hide?: { column: string; value: string; unless: Rule };
}

type Rule = (who: { role: string; permissions: ReadonlySet<string> }) => boolean;
const can = (...any: readonly Permission[]): Rule => ({ permissions }) => any.some((p) => permissions.has(p));
const isOneOf = (...roles: readonly RoleName[]): Rule => ({ role }) => (roles as readonly string[]).includes(role);

/** Same roles as `is_org_finance_officer` in the database. */
const financeOfficer = isOneOf("owner", "president", "vice_president", "treasurer");
/** Same roles as `can_view_org_payments`. */
const seesDues = isOneOf("owner", "president", "vice_president", "treasurer", "advisor", "coach", "captain");
/** Same roles as `is_org_officer`. */
const officer = isOneOf(
  "owner", "president", "vice_president", "treasurer", "secretary", "social_chair", "recruitment_chair", "risk_manager", "philanthropy_chair", "alumni_chair",
  "nme_chair", "standards_chair", "pr_chair", "advisor", "captain", "co_captain", "coach", "travel_coordinator", "equipment_manager", "safety_officer",
);

const member = { table: "member_profiles", fields: { full_name: "text" } } as const;
const event = { table: "events", fields: { title: "text", starts_at: "time" } } as const;

export const DATASETS: Record<string, Dataset> = {
  members: {
    table: "member_profiles", page: "/roster",
    about: "The roster. `id` is the member_id used elsewhere.",
    fields: {
      id: "id", full_name: "text", preferred_name: "text", role: "text",
      membership_status: ["active", "pending_invite", "inactive", "alumni", "removed", "advisor", "admin", "suspended", "new_member"],
      position: "text", jersey_number: "text", created_at: "time",
    },
    mine: { by: "user", column: "user_id" },
  },
  officer_positions: {
    table: "org_position_holders", page: "/roster",
    about: "Who holds which officer position. `ends_on` empty means they hold it now.",
    fields: { id: "id", member_id: "id", starts_on: "date", ends_on: "date" },
    joins: { position: { table: "org_positions", fields: { title: "text" } }, member },
    mine: { by: "user", column: "user_id" },
  },
  events: {
    table: "events", page: "/events",
    about: "Events of every kind, including practices, games and meetings.",
    fields: {
      id: "id", title: "text",
      type: ["chapter_meeting", "recruitment", "mixer", "formal", "date_party", "brotherhood", "sisterhood", "philanthropy", "service", "tailgate", "alumni_event", "new_member_education", "standards", "retreat", "practice", "game", "tournament", "tryout", "team_meeting", "fundraiser", "travel", "conditioning", "volunteer", "other"],
      status: ["draft", "upcoming", "live", "past", "cancelled"],
      description: "text", location: "text", address: "text", starts_at: "time", ends_at: "time",
      theme: "text", dress_code: "text", rsvp_enabled: "yes/no", rsvp_limit: "number", is_point_opportunity: "yes/no", point_value: "number",
    },
  },
  event_replies: {
    table: "event_rsvps", page: "/events",
    about: "Replies to events and who checked in. Without event permissions, only your own.",
    fields: { id: "id", event_id: "id", member_id: "id", guest_name: "text", status: ["going", "not_going", "maybe", "waitlist"], checked_in: "yes/no", checked_in_at: "time" },
    joins: { event, member },
    org: "event.org_id",
    mine: { by: "member", column: "member_id" },
    everyone: can("manage_events", "manage_guest_lists", "scan_tickets"),
  },
  charges: {
    table: "payment_balances", page: "/payments",
    about: "Each charge (dues, rent, fines, trips): what was charged, paid and is still owed, in dollars. Without a role that sees dues, only your own. Use `outstanding` for what is owed. Waived and refunded charges are left out.",
    fields: {
      id: "id", member_id: "id", status: ["pending", "paid", "overdue", "failed", "partial"], due_date: "date",
      charged: "number", paid: "number", outstanding: "number", is_overdue: "yes/no", created_at: "time",
    },
    joins: { member, item: { table: "payment_items", fields: { title: "text", category: "text" } } },
    mine: { by: "member", column: "member_id" },
    everyone: seesDues,
  },
  balances: {
    table: "member_balances", page: "/payments", key: "member_id",
    about: "One row per member: total charged, paid and still owed, in dollars. Best for \"who owes the most\". Without a role that sees dues, only your own.",
    fields: { member_id: "id", charged: "number", paid: "number", outstanding: "number", overdue_amount: "number", overdue_charges: "number", next_due_date: "date" },
    joins: { member },
    mine: { by: "member", column: "member_id" },
    everyone: seesDues,
  },
  announcements: {
    table: "announcements", page: "/feed",
    about: "Announcements posted to the group.",
    fields: { id: "id", title: "text", body: "text", author_name: "text", pinned: "yes/no", created_at: "time" },
  },
  tasks: {
    table: "tasks", page: "/tasks",
    about: "Tasks. For one person's tasks use `task_people`, because a task can have several.",
    fields: {
      id: "id", title: "text", description: "text", status: ["todo", "in_progress", "done", "cancelled"],
      priority: ["low", "medium", "high", "urgent"], due_date: "date", assignee_name: "text", completed_at: "time", created_at: "time",
    },
    joins: { event },
  },
  task_people: {
    table: "task_assignees", page: "/tasks",
    about: "Who each task is given to.",
    fields: { id: "id", task_id: "id", assignee_name: "text" },
    joins: { task: { table: "tasks", fields: { title: "text", status: ["todo", "in_progress", "done", "cancelled"], priority: ["low", "medium", "high", "urgent"], due_date: "date" } } },
    org: "task.org_id",
    mine: { by: "user", column: "user_id" },
  },
  budgets: {
    table: "budgets", page: "/budget",
    about: "Budgets by period. Needs a finance permission.",
    fields: { id: "id", label: "text", period: "text", fiscal_year: "number", semester: "text", total_budget: "number", archived_at: "time" },
    everyone: can(...FINANCE_VIEWERS),
  },
  budget_lines: {
    table: "budget_lines", page: "/budget",
    about: "Planned (`budgeted`) and real (`actual`) money for each line of a budget. Needs a finance permission.",
    fields: { id: "id", budget_id: "id", category: "text", type: ["income", "expense"], description: "text", budgeted: "number", actual: "number" },
    joins: { budget: { table: "budgets", fields: { label: "text", semester: "text" } } },
    org: "budget.org_id",
    everyone: can(...FINANCE_VIEWERS),
  },
  transactions: {
    table: "finance_transactions", page: "/finance",
    about: "Money in and out of the group's account. Needs a finance permission.",
    fields: { id: "id", occurred_at: "time", amount: "number", description: "text", merchant_name: "text", category_key: "text", source: ["plaid", "stripe", "manual"], status: ["posted", "pending", "failed", "disputed", "uncategorized"] },
    everyone: financeOfficer,
  },
  reimbursements: {
    table: "reimbursements", page: "/reimbursements",
    about: "Requests to be paid back. Without a finance permission, only your own.",
    fields: { id: "id", submitted_by_name: "text", amount: "number", category: "text", description: "text", status: ["submitted", "needs_info", "approved", "rejected", "paid"], created_at: "time", paid_at: "time" },
    joins: { event },
    mine: { by: "user", column: "submitted_by" },
    everyone: (who) => officer(who) && can(...FINANCE_VIEWERS)(who),
  },
  recruits: {
    table: "pnm_leads", page: "/pnm",
    about: "People being recruited. Needs a recruitment permission. Contact details and officers' notes are left out.",
    fields: {
      id: "id", full_name: "text", class_year: "text", major: "text", hometown: "text", referral_source: "text",
      status: ["lead", "contacted", "invited", "attended", "interested", "high_priority", "bid_discussion", "bid_extended", "accepted", "declined", "removed"],
      stage: "text", stage_changed_at: "time", created_at: "time",
    },
    everyone: can("view_recruitment", "manage_recruitment", "manage_events"),
  },
  meetings: {
    table: "governance_meetings", page: "/governance",
    about: "Formal meetings, with agenda and minutes.",
    fields: { id: "id", title: "text", meeting_type: "text", scheduled_at: "time", location: "text", agenda: "text", minutes: "text", quorum_required: "number", quorum_present: "number", status: ["scheduled", "in_progress", "completed", "cancelled"] },
  },
  documents: {
    table: "documents", page: "/documents",
    about: "Names of files in the library. The files themselves can't be opened from here. Private files show only to officers.",
    fields: { id: "id", title: "text", category: "text", version: "number", created_at: "time" },
  },
  forms: {
    table: "forms", page: "/forms",
    about: "Forms and when they are due.",
    fields: { id: "id", title: "text", description: "text", type: "text", is_required: "yes/no", due_date: "date", created_at: "time" },
  },
  points: {
    table: "member_point_entries", page: "/attendance-points",
    about: "Points given to members. Without permission to manage events or the roster, only your own.",
    fields: { id: "id", member_id: "id", points: "number", reason: "text", category: "text", created_at: "time" },
    joins: { member, event },
    mine: { by: "member", column: "member_id" },
    everyone: can(...POINT_MANAGERS),
  },
  study_hours: {
    table: "study_hours", page: "/study-hours",
    about: "Study sessions members logged.",
    fields: { id: "id", member_id: "id", session_date: "date", location: "text", hours: "number", verified_at: "time" },
    joins: { member },
    mine: { by: "member", column: "member_id" },
  },
  service_hours: {
    table: "club_service_hours", page: "/club",
    about: "Service hours members logged.",
    fields: { id: "id", member_id: "id", member_name: "text", hours: "number", activity: "text", event_date: "date", organization_served: "text", service_type: "text", verified: "yes/no" },
    mine: { by: "member", column: "member_id" },
  },
  rooms: {
    table: "housing_rooms", page: "/housing",
    about: "Rooms in the house.",
    fields: { id: "id", room_number: "text", floor: "number", capacity: "number" },
  },
  room_assignments: {
    table: "housing_assignments", page: "/housing",
    about: "Who lives in which room. `move_out` empty means still there.",
    fields: { id: "id", room_id: "id", member_id: "id", move_in: "date", move_out: "date" },
    joins: { room: { table: "housing_rooms", fields: { room_number: "text" } }, member },
    mine: { by: "member", column: "member_id" },
  },
  repairs: {
    table: "maintenance_requests", page: "/housing",
    about: "Repair requests for the house.",
    fields: { id: "id", description: "text", priority: "text", status: ["open", "in_progress", "resolved", "closed"], created_at: "time", resolved_at: "time" },
    joins: { room: { table: "housing_rooms", fields: { room_number: "text" } } },
    mine: { by: "user", column: "submitted_by" },
    everyone: (who) => officer(who) || can("manage_housing")(who),
  },
  game_results: {
    table: "sports_game_results", page: "/sports",
    about: "Scores of games played.",
    fields: { id: "id", opponent: "text", played_at: "date", score_us: "number", score_them: "number", result: "text", location: "text" },
  },
  equipment: {
    table: "sports_equipment", page: "/equipment",
    about: "Team equipment and how much is free.",
    fields: { id: "id", item_name: "text", category: "text", quantity_total: "number", quantity_available: "number", storage_location: "text" },
  },
  team_trips: {
    table: "sports_travel_trips", page: "/travel",
    about: "Trips of a sports team.",
    fields: { id: "id", title: "text", destination: "text", departure_date: "date", return_date: "date", cost_per_player: "number", status: "text", meeting_point: "text" },
  },
  chapter_trips: {
    table: "greek_travel_trips", page: "/travel",
    about: "Trips of a fraternity or sorority chapter.",
    fields: { id: "id", name: "text", type: "text", destination: "text", start_date: "date", end_date: "date", cost_per_member: "number", status: "text", meeting_point: "text" },
    hide: { column: "visibility", value: "exec_only", unless: can("manage_travel") },
  },
  campaigns: {
    table: "philanthropy_campaigns", page: "/philanthropy",
    about: "Fundraising campaigns: goal and amount raised, in dollars.",
    fields: { id: "id", title: "text", description: "text", beneficiary: "text", goal_amount: "number", raised_amount: "number", start_date: "date", end_date: "date", is_active: "yes/no" },
  },
  notifications: {
    table: "notifications", page: "/notifications",
    about: "Your own alerts. `read_at` empty means unread.",
    fields: { id: "id", type: "text", title: "text", body: "text", read_at: "time", created_at: "time" },
    mine: { by: "user", column: "user_id" },
  },
};

/** The kind of a field, for `name` or `join.name`. Undefined when it is not on the list. */
export function fieldKind(dataset: Dataset, name: string): FieldKind | undefined {
  const own = (fields: Record<string, FieldKind>, key: string) => (Object.hasOwn(fields, key) ? fields[key] : undefined);
  const [join, field, extra] = name.split(".");
  if (extra !== undefined) return undefined;
  if (field === undefined) return own(dataset.fields, join);
  const linked = dataset.joins && Object.hasOwn(dataset.joins, join) ? dataset.joins[join] : undefined;
  return linked && own(linked.fields, field);
}

/** Every field name the dataset has, joined ones as `member.full_name`. */
export function fieldNames(dataset: Dataset): string[] {
  return [
    ...Object.keys(dataset.fields),
    ...Object.entries(dataset.joins ?? {}).flatMap(([join, { fields }]) => Object.keys(fields).map((f) => `${join}.${f}`)),
  ];
}
