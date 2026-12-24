"use client";

import { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  BarChart2, Download, ExternalLink, FileText,
} from "lucide-react";
import {
  Badge, Button, Card, CardHeader, PageHeader, Select, Tabs,
} from "@/components/ui";
import { downloadCsv, formatDate } from "@/lib/utils";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrg } from "@/hooks/use-org";
import { Alert } from "@/components/ui";
import type { Permission } from "@/lib/permissions";

/** A failed request must not become an empty spreadsheet that looks like "no records". */
async function rowsOf(res: Response) {
  if (!res.ok) throw new Error(`Report request failed: ${res.status}`);
  return res.json();
}

export default function ReportsPage() {
  const { can, loading: permLoading } = usePermissions();
  const { orgId, orgName, orgType } = useOrg();
  const [tab, setTab] = useState("core");
  const [loading, setLoading] = useState(false);
  const [reportType, setReportType] = useState("roster");

  async function runReport() {
    if (!orgId) return;
    if (!can("view_reports")) return;
    setLoading(true);

    try {
      switch (reportType) {
        case "roster": {
          const rosterRes = await fetch(`/api/members?org_id=${encodeURIComponent(orgId)}&scope=roster`);
          const data = await rowsOf(rosterRes);
          downloadCsv(`${orgName}-roster.csv`, (data as Record<string, unknown>[]).map((m) => ({
            "Full Name": m.full_name,
            "Preferred Name": m.preferred_name ?? "",
            Email: m.email,
            Phone: m.phone ?? "",
            Role: m.role,
            Status: m.membership_status,
            "Class Year": m.class_year ?? "",
            "Graduation Year": m.graduation_year ?? "",
            Major: m.major ?? "",
            Hometown: m.hometown ?? "",
            "Payment Status": m.payment_status,
            "Attendance %": m.attendance_rate,
            "Forms Completed": `${m.forms_completed}/${m.forms_required}`,
            Committees: Array.isArray(m.committees) ? (m.committees as string[]).join(", ") : "",
            "Emergency Contact": m.emergency_contact_name ?? "",
            "Emergency Phone": m.emergency_contact_phone ?? "",
          })));
          break;
        }
        case "dues": {
          const duesRes = await fetch(`/api/payments?org_id=${encodeURIComponent(orgId)}`);
          const data = await rowsOf(duesRes);
          downloadCsv(`${orgName}-dues.csv`, (data as Record<string, unknown>[]).map((p) => ({
            Member: (p.member_profiles as Record<string, unknown>)?.full_name ?? "—",
            Email: (p.member_profiles as Record<string, unknown>)?.email ?? "—",
            Amount: p.amount,
            "Paid Amount": p.paid_amount,
            Status: p.status,
            "Due Date": p.due_date ?? "",
            "Paid At": p.paid_at ?? "",
            Method: p.method,
          })));
          break;
        }
        case "attendance": {
          const evRes = await fetch(`/api/events?org_id=${encodeURIComponent(orgId)}`);
          const orgEvents = await rowsOf(evRes);
          const eventIds = (orgEvents as Array<{ id: string }>).map((e) => e.id);
          if (eventIds.length === 0) {
            downloadCsv(`${orgName}-attendance.csv`, []);
            break;
          }
          const attRes = await fetch(
            `/api/events/rsvps?org_id=${encodeURIComponent(orgId)}&event_ids=${eventIds.join(",")}&expand=1`,
          );
          const attPayload = await rowsOf(attRes);
          downloadCsv(`${orgName}-attendance.csv`, ((attPayload.rsvps ?? []) as Record<string, unknown>[]).map((r) => ({
            Member: (r.member_profiles as Record<string, unknown>)?.full_name ?? "—",
            Event: (r.events as Record<string, unknown>)?.title ?? "—",
            Date: formatDate(String((r.events as Record<string, unknown>)?.starts_at ?? "")),
            RSVP: r.status,
            "Checked In": r.checked_in ? "Yes" : "No",
          })));
          break;
        }
        case "reimbursements": {
          const reimRes = await fetch(`/api/reimbursements?org_id=${encodeURIComponent(orgId)}`);
          const data = await rowsOf(reimRes);
          downloadCsv(`${orgName}-reimbursements.csv`, (data as Record<string, unknown>[]).map((r) => ({
            Submitter: r.submitted_by_name ?? "—",
            Amount: r.amount,
            Category: r.category,
            Description: r.description,
            Status: r.status,
            "Receipt": r.receipt_url ? "Yes" : "No",
            "Submitted": formatDate(String(r.created_at)),
            "Paid At": r.paid_at ? formatDate(String(r.paid_at)) : "",
          })));
          break;
        }
        case "semester_rewind": {
          const res = await fetch(`/api/reports/semester-rewind?orgId=${orgId}`);
          const data = await rowsOf(res);
          downloadCsv(`${orgName}-semester-rewind.csv`, [{
            "Total Revenue": data.summary?.totalRevenue,
            "Total Expenses": data.summary?.totalExpenses,
            "Unpaid Balances": data.summary?.unpaidBalances,
            "Avg Attendance %": data.summary?.avgAttendance,
            "Events Hosted": data.summary?.eventsHosted,
            "Task Completion %": data.summary?.taskCompletion,
            "PNM Conversion %": data.summary?.pnmConversion ?? "N/A",
          }]);
          break;
        }
        case "pnm": {
          const pnmRes = await fetch(`/api/pnm?org_id=${encodeURIComponent(orgId)}`);
          const data = await rowsOf(pnmRes);
          downloadCsv(`${orgName}-pnm.csv`, (data as Record<string, unknown>[]).map((p) => ({
            Name: p.full_name,
            Email: p.email ?? "",
            Phone: p.phone ?? "",
            Status: p.status,
            "Class Year": p.class_year ?? "",
            Major: p.major ?? "",
            Hometown: p.hometown ?? "",
            "Referral Source": p.referral_source ?? "",
            "SMS Consent": p.communication_consent ? "Yes" : "No",
            "Opted Out": p.opted_out ? "Yes" : "No",
            Campaign: p.campaign ?? "",
            Tags: Array.isArray(p.tags) ? (p.tags as string[]).join(", ") : "",
            Created: formatDate(String(p.created_at)),
          })));
          break;
        }
        case "alumni": {
          const alumRes = await fetch(`/api/alumni?org_id=${encodeURIComponent(orgId)}`);
          const data = await rowsOf(alumRes);
          downloadCsv(`${orgName}-alumni.csv`, (data as Record<string, unknown>[]).map((a) => ({
            Name: a.full_name,
            Email: a.email ?? "",
            Phone: a.phone ?? "",
            "Graduation Year": a.graduation_year ?? "",
            "Pledge Class": a.pledge_class ?? "",
            City: a.city ?? "",
            State: a.state ?? "",
            "Career Field": a.career_field ?? "",
            Employer: a.employer ?? "",
            "Giving History": a.giving_history ?? 0,
            "Mentorship Interest": a.mentorship_interest ? "Yes" : "No",
          })));
          break;
        }
        case "budget": {
          const budgetRes = await fetch(`/api/budget?org_id=${encodeURIComponent(orgId)}`);
          const budgets = await rowsOf(budgetRes);
          const rows: Record<string, unknown>[] = [];
          (budgets as Record<string, unknown>[]).forEach((b) => {
            (b.budget_lines as Record<string, unknown>[]).forEach((l) => {
              rows.push({
                Budget: b.label,
                Category: l.category,
                Type: l.type,
                Description: l.description ?? "",
                Budgeted: l.budgeted,
                Actual: l.actual,
                Variance: Number(l.actual) - Number(l.budgeted),
              });
            });
          });
          downloadCsv(`${orgName}-budget.csv`, rows);
          break;
        }
        case "waivers": {
          const waiverRes = await fetch(`/api/waivers?org_id=${encodeURIComponent(orgId)}`);
          const data = await rowsOf(waiverRes);
          downloadCsv(`${orgName}-waivers.csv`, (data as Record<string, unknown>[]).map((w) => ({
            Member: (w.member_profiles as Record<string, unknown>)?.full_name ?? "—",
            "Waiver Type": String(w.waiver_type).replace(/_/g, " "),
            Status: w.status,
            "Signed At": w.signed_at ? formatDate(String(w.signed_at)) : "",
            "Expires At": w.expires_at ? formatDate(String(w.expires_at)) : "",
          })));
          break;
        }
        case "tasks": {
          const tasksRes = await fetch(`/api/tasks?org_id=${encodeURIComponent(orgId)}`);
          const data = await rowsOf(tasksRes);
          downloadCsv(`${orgName}-tasks.csv`, (data as Record<string, unknown>[]).map((t) => ({
            Title: t.title,
            Status: t.status,
            Priority: t.priority,
            Assignee: t.assignee_name ?? "",
            "Due Date": t.due_date ? formatDate(String(t.due_date)) : "",
            Tags: Array.isArray(t.tags) ? (t.tags as string[]).join(", ") : "",
            Completed: t.completed_at ? formatDate(String(t.completed_at)) : "",
          })));
          break;
        }
        default:
          break;
      }
    } catch {
      toast.error("Couldn't load the report, so nothing was downloaded. Try again.");
    } finally {
      setLoading(false);
    }
  }

  const isGreek = orgType === "fraternity" || orgType === "sorority";
  const isSports = orgType === "club_sports";

  // The database leaves out rows a person may not read, so these would come out
  // as a whole-group report holding only their own charge, or nothing.
  const NEEDS: Record<string, Permission[]> = {
    "unpaid-balances": ["view_payments", "manage_payments", "view_team_dues"],
    dues: ["view_payments", "manage_payments", "view_team_dues"],
    "semester-rewind": ["view_payments", "manage_payments"],
    budget: ["manage_budget", "view_payments"],
    reimbursements: ["manage_payments", "manage_budget"],
    pnm: ["view_recruitment", "manage_recruitment"],
    alumni: ["view_roster", "manage_alumni"],
    waivers: ["manage_waivers", "view_injuries", "edit_roster"],
  };
  const canRun = (id: string) => !NEEDS[id] || NEEDS[id].some((p) => can(p));

  const PREVIEW_REPORTS = [
    { id: "roster", label: "Roster preview", description: "Browse active members before exporting" },
    { id: "unpaid-balances", label: "Unpaid balances", description: "Pending and overdue payment records" },
    { id: "dues", label: "Dues", description: "Every charge and payment" },
    { id: "tasks", label: "Tasks", description: "Task status and assignees" },
    { id: "budget", label: "Budget", description: "Planned and actual spending" },
    { id: "semester-rewind", label: "Semester recap", description: "The semester in numbers" },
    ...(isGreek ? [{ id: "nme-progress", label: "New member progress", description: "Which required lessons each new member has finished" }, { id: "pnm", label: "Recruits", description: "Everyone you are recruiting and their stage" }] : []),
  ].filter((r) => canRun(r.id));

  const REPORTS = {
    core: [
      { id: "roster", label: "Roster report", description: "Every member with their details, status and dues" },
      { id: "dues", label: "Dues report", description: "All payment records with member info, amounts, and statuses" },
      { id: "attendance", label: "Attendance report", description: "Who said they'd come and who checked in" },
      { id: "reimbursements", label: "Reimbursement report", description: "All reimbursement requests with status and amounts" },
      { id: "budget", label: "Budget report", description: "Each budget line with planned and actual spending" },
      { id: "tasks", label: "Task report", description: "All tasks with status, priority, assignee, and due dates" },
    ],
    greek: [
      { id: "pnm", label: "Recruitment report", description: "Every recruit with their stage, contact details and whether they agreed to texts" },
      { id: "alumni", label: "Alumni report", description: "Every alum with giving history and career details" },
    ],
    sports: [
      { id: "waivers", label: "Waiver completion report", description: "All waiver statuses by member and waiver type" },
    ],
  };

  const visibleReports = [
    ...REPORTS.core,
    ...(isGreek ? REPORTS.greek : []),
    ...(isSports ? REPORTS.sports : []),
  ].filter((r) => canRun(r.id));

  const canViewReports = !permLoading && can("view_reports");

  if (!canViewReports && !permLoading) {
    return (
      <div className="ds-page-stack">
        <PageHeader title="Reports" />
        <Alert type="info" title="For officers and advisors" description="They can download the roster, dues and attendance here. Your own details are in Profile & account." />
      </div>
    );
  }

  return (
    <div className="ds-page-stack">
      <PageHeader
        title="Reports"
        description="Download your records as spreadsheets (CSV)"
      />

      {canViewReports && (
        <div className="grid sm:grid-cols-3 gap-3">
          {PREVIEW_REPORTS.map((report) => (
            <Link key={report.id} href={`/reports/${report.id}`}>
              <Card padding="sm" className="h-full hover:border-greek-300 transition-colors cursor-pointer">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-sm">{report.label}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{report.description}</p>
                  </div>
                  <ExternalLink size={14} className="text-greek-600 flex-shrink-0 mt-0.5" />
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Card>
        <CardHeader title="Generate report" icon={<BarChart2 size={16} />} />
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <Select
              label="Report type"
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              options={visibleReports.map((r) => ({ value: r.id, label: r.label }))}
            />
          </div>
          <Button
            onClick={runReport}
            loading={loading}
            disabled={!canViewReports}
            icon={<Download size={14} />}
            className="flex-shrink-0"
          >
            Export CSV
          </Button>
        </div>
        {visibleReports.find((r) => r.id === reportType)?.description && (
          <p className="text-xs text-muted-foreground mt-2">
            {visibleReports.find((r) => r.id === reportType)?.description}
          </p>
        )}
      </Card>

      <Tabs
        tabs={[
          { id: "core", label: "Core" },
          ...(isGreek ? [{ id: "greek", label: "Greek" }] : []),
          ...(isSports ? [{ id: "sports", label: "Sports" }] : []),
        ]}
        active={tab}
        onChange={setTab}
      />

      <div className="grid sm:grid-cols-2 gap-3">
        {(tab === "core" ? REPORTS.core : tab === "greek" ? REPORTS.greek : REPORTS.sports).filter((r) => canRun(r.id)).map((report) => (
          <Card
            key={report.id}
            padding="sm"
            className={`cursor-pointer transition-colors hover:border-greek-300 ${reportType === report.id ? "border-greek-400 bg-greek-50 dark:bg-greek-950/20" : ""}`}
            onClick={() => setReportType(report.id)}
          >
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-greek-50 dark:bg-greek-950/30 flex items-center justify-center text-greek-600 flex-shrink-0">
                <FileText size={14} />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <p className="font-medium text-sm">{report.label}</p>
                  {reportType === report.id && <Badge label="Selected" color="green" />}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{report.description}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
