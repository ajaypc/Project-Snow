/**
 * Names and labels only. Which role holds which permission lives in the
 * database (role_permissions, position_permissions), so nothing here decides
 * access. On the server use requirePermission, requireAnyPermission or loadCan
 * from lib/api-org-role; in the browser use the usePermissions hook.
 */
export type RoleName =
  | "owner"
  | "president"
  | "vice_president"
  | "treasurer"
  | "secretary"
  | "social_chair"
  | "recruitment_chair"
  | "risk_manager"
  | "philanthropy_chair"
  | "alumni_chair"
  | "nme_chair"
  | "standards_chair"
  | "pr_chair"
  | "advisor"
  | "general_member"
  | "alumni"
  | "parent"
  | "university_admin"
  // SportsOS
  | "captain"
  | "co_captain"
  | "coach"
  | "travel_coordinator"
  | "equipment_manager"
  | "safety_officer"
  | "tryout_coordinator"
  | "player"
  | "campus_rec_admin";

export const PERMISSION_KEYS = [
  "view_roster",
  "edit_roster",
  "view_payments",
  "manage_payments",
  "view_recruitment",
  "manage_recruitment",
  "send_mass_texts",
  "manage_events",
  "manage_guest_lists",
  "view_incidents",
  "manage_incidents",
  "view_photos",
  "approve_photos",
  "view_standards",
  "manage_standards",
  "view_documents",
  "manage_documents",
  "view_reports",
  "manage_org_settings",
  "manage_budget",
  "manage_housing",
  "manage_nme",
  "view_injuries",
  "manage_injuries",
  "manage_waivers",
  "manage_tryouts",
  "manage_travel",
  "manage_equipment",
  "manage_vendors",
  "manage_alumni",
  "admin",
  "manage_philanthropy",
  "manage_social",
  "manage_governance",
  "manage_study_hours",
  "manage_points",
  "manage_forms",
  "manage_tasks",
  "manage_club",
  "send_announcements",
  "scan_tickets",
  "manage_interchapter",
  "view_team_dues",
] as const;

export type Permission = (typeof PERMISSION_KEYS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  view_roster: "View the roster",
  edit_roster: "Edit the roster",
  view_payments: "View chapter payments",
  manage_payments: "Manage chapter payments",
  view_recruitment: "View recruitment records",
  manage_recruitment: "Manage recruitment",
  send_mass_texts: "Send group texts",
  manage_events: "Manage events",
  manage_guest_lists: "Manage guest lists",
  view_incidents: "View incident reports",
  manage_incidents: "Manage incident reports",
  view_photos: "View photos",
  approve_photos: "Approve photos",
  view_standards: "View standards cases",
  manage_standards: "Manage standards cases",
  view_documents: "View documents",
  manage_documents: "Manage documents",
  view_reports: "View reports",
  manage_org_settings: "Edit chapter settings",
  manage_budget: "Manage the budget",
  manage_housing: "Manage rooms and housing",
  manage_nme: "Manage new member education",
  view_injuries: "View injury reports",
  manage_injuries: "Manage injury reports",
  manage_waivers: "Manage waivers",
  manage_tryouts: "Manage tryouts",
  manage_travel: "Manage travel",
  manage_equipment: "Manage equipment",
  manage_vendors: "Manage vendors",
  manage_alumni: "Manage alumni activities",
  admin: "Use organization administration",
  manage_philanthropy: "Manage philanthropy campaigns",
  manage_social: "Manage the social calendar",
  manage_governance: "Manage meetings and votes",
  manage_study_hours: "Manage study hours",
  manage_points: "Manage points",
  manage_forms: "Manage forms",
  manage_tasks: "Manage chapter tasks",
  manage_club: "Manage club settings",
  send_announcements: "Send announcements",
  scan_tickets: "Scan event tickets",
  manage_interchapter: "Manage interchapter activities",
  view_team_dues: "View team dues",
};

/** Answers "may this person do X?", from the database (usePermissions or loadCan). */
export type Can = (permission: Permission) => boolean;

export const GREEK_ROLES: RoleName[] = [
  "owner","president","vice_president","treasurer","secretary",
  "social_chair","recruitment_chair","risk_manager","philanthropy_chair",
  "alumni_chair","nme_chair","standards_chair","pr_chair",
  "advisor","general_member","alumni","parent","university_admin",
];

export const SPORTS_ROLES: RoleName[] = [
  "captain","co_captain","coach","treasurer","travel_coordinator",
  "equipment_manager","safety_officer","tryout_coordinator","player",
  "alumni","parent","campus_rec_admin",
];

export const ROLE_LABELS: Record<RoleName, string> = {
  owner: "Owner/Admin",
  president: "President",
  vice_president: "Vice President",
  treasurer: "Treasurer",
  secretary: "Secretary",
  social_chair: "Social Chair",
  recruitment_chair: "Recruitment Chair",
  risk_manager: "Risk Manager",
  philanthropy_chair: "Philanthropy Chair",
  alumni_chair: "Alumni Chair",
  nme_chair: "New Member Educator",
  standards_chair: "Standards Chair",
  pr_chair: "PR/Social Media Chair",
  advisor: "Advisor",
  general_member: "General Member",
  alumni: "Alumni/Alumnae",
  parent: "Parent/Guardian",
  university_admin: "University Admin",
  captain: "Captain",
  co_captain: "Co-Captain",
  coach: "Coach",
  travel_coordinator: "Travel Coordinator",
  equipment_manager: "Equipment Manager",
  safety_officer: "Safety Officer",
  tryout_coordinator: "Tryout Coordinator",
  player: "Player",
  campus_rec_admin: "Campus Recreation Admin",
};
