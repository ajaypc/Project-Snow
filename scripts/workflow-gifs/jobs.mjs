/**
 * What each person does in their own part of the app: one entry per role, task and kind of group.
 * The same steps are used to check the app and to record the GIF, so a GIF only shows what works.
 */
export const day = (ahead) => new Date(Date.now() + ahead * 86_400_000).toLocaleDateString("en-CA");

export const GROUPS = {
  chapter: { name: "Demo Chapter", type: "fraternity" },
  club: { name: "Demo Robotics Club", type: "general_org" },
  team: { name: "Demo Rugby Club", type: "club_sports", settings: { sport_type: "rugby" } },
};

/** Who plays each role. The labels are what the GIF calls them. */
export const PEOPLE = {
  owner: ["Maya Chen", "Owner"], president: ["Grant Walker", "President"], vice_president: ["Ben Ortiz", "Vice president"],
  treasurer: ["Owen Brooks", "Treasurer"], secretary: ["Leo Grant", "Secretary"], social_chair: ["Nina Patel", "Social chair"],
  recruitment_chair: ["Priya Shah", "Recruitment chair"], risk_manager: ["Marcus Hill", "Risk manager"],
  philanthropy_chair: ["Hannah Cole", "Philanthropy chair"], alumni_chair: ["Will Foster", "Alumni chair"],
  nme_chair: ["Eli Turner", "New member educator"], standards_chair: ["Daniel Reed", "Standards chair"], pr_chair: ["Sofia Ramos", "PR chair"],
  advisor: ["Karen Doyle", "Advisor"], general_member: ["Alex Rivera", "Member"], alumni: ["Chris Vance", "Alum"], parent: ["Linda Rivera", "Parent"],
  university_admin: ["Tom Baker", "University staff"], captain: ["Reese Adams", "Captain"], co_captain: ["Drew Kim", "Co-captain"], coach: ["Pat Nolan", "Coach"],
  travel_coordinator: ["Tess Morgan", "Travel coordinator"], equipment_manager: ["Evan Price", "Equipment manager"], safety_officer: ["Joy Bennett", "Safety officer"],
  tryout_coordinator: ["Troy Lane", "Tryout coordinator"], player: ["Riley Park", "Player"], campus_rec_admin: ["Rita Gomez", "Campus rec staff"],
};

/** The longer recordings, where several people take part. They set up their own group. */
const TOGETHER = [
  ["owner", "start-a-group", "sign-up", "Start a group and invite members"], ["general_member", "join-with-a-code", "join-with-code", "Join with an invite code"],
  ["treasurer", "charge-dues", "dues", "Charge dues"], ["general_member", "ask-to-be-paid-back", "reimbursement", "Ask to be paid back"],
  ["social_chair", "plan-an-event", "event", "Plan an event, get replies and check people in"], ["recruitment_chair", "add-a-recruit-and-vote", "recruiting", "Add a recruit, vote and make an offer"],
  ["president", "assign-a-task", "task", "Assign a task"], ["secretary", "award-points", "points", "Award points"],
  ["standards_chair", "handle-a-case", "standards", "Handle a case and an appeal"], ["travel_coordinator", "plan-and-charge-a-trip", "team-trip", "Plan a trip and charge players"],
];

const ALL = ["chapter", "club", "team"], GROUP = ["chapter", "club"];
export const JOBS = [];
/**
 * @param alsoThere roles that have to be in the group for the job to make sense
 * @param needs jobs that must have happened first, as "role/task". They are done off camera.
 */
const job = (role, task, kinds, title, run, needs = [], alsoThere = []) => { for (const kind of kinds) JOBS.push({ role, task, kind, title, run, needs, alsoThere }); };

// ---- Steps several people share ----
const chargeDues = (title, amount) => async (r) => {
  await r.open("/payments", "Open Dues");
  await r.press(/^New charge/, "Start a new charge");
  await r.fill({ "/^Title/": title, "Amount ($)": amount, "Due date": day(21) }, "Say what it's for, how much and when it's due");
  await r.press("Create", "Create it");
  await r.see(`$${amount}`, "Done: everyone who owes dues is charged");
};
const announce = (title, message) => async (r) => {
  await r.open("/comms", "Open Messages");
  await r.press("Announcement", "Start an announcement");
  await r.fill({ "/^Title/": title, "/^Message/": message }, "Write it");
  await r.press("Post", "Post it");
  await r.see(title, "Done: everyone can read it");
};
const planEvent = (title, about) => async (r) => {
  await r.open("/events/new", "Create an event");
  await r.fill({ "/^Event title/": title, Description: about, "/^Start date/": `${day(6)}T18:00` }, "Give it a name and a time");
  await r.press("Create event", "Create it");
  await r.page.waitForURL(/\/events\/[0-9a-f-]{36}/, { timeout: 15000 });
  await r.settle();
  await r.see(title, "Done: it's on the calendar for everyone");
};
const reply = (title) => async (r) => {
  await r.open("/events", "Open Events");
  await r.press(new RegExp(title), "Pick the event");
  await r.press("Going", "Say you're coming");
  await r.see("Going", "Done: the organizer sees your reply");
};
const seeDues = (title) => async (r) => {
  await r.open("/payments", "Open Dues");
  await r.see(title, "See what you owe and when it's due");
};
const assignTask = (title, who) => async (r) => {
  await r.open("/tasks", "Open Tasks");
  await r.press("New task", "Start a new task");
  await r.fill({ "/^Title/": title, "Assigned to": who, "Due date": day(5) }, "Say what, who and by when");
  await r.press("Create", "Create it");
  await r.see(title, "Done: it's on the board, and they're told about it");
};
const reportIncident = async (r) => {
  await r.open("/risk", "Open Risk");
  await r.press("File report", "Start a report");
  const story = "Someone slipped on a wet floor. No injury.";
  await r.type(r.dialog.getByPlaceholder("Describe what happened..."), story);
  await r.press("Submit report", "Send it");
  await r.see(story, "Done: only people who handle incidents can read it");
};
const startCampaign = async (r) => {
  await r.open("/philanthropy", "Open Philanthropy");
  await r.press("New campaign", "Start a campaign");
  await r.fill({ "/Campaign title/": "Spring food drive", "Fundraising goal ($)": "2000", Beneficiary: "Local food bank", "Start date": day(1), "End date": day(30) }, "Name it and set a goal");
  await r.press("Create", "Create it");
  await r.see("Spring food drive", "Done: members can see it and help");
};
const readReports = async (r) => {
  await r.open("/reports", "Open Reports");
  await r.see(/member/i, "Choose a report. You can look, but not change anything");
};
const makeBudget = async (r) => {
  await r.open("/finance", "Open Budget & Finance");
  await r.press(/^Create budget/, "Start a budget");
  if (!(await r.dialog.count())) await r.press("Create budget", "Create the first one");
  await r.fill({ "/^Budget label/": "Spring budget", "Total budget ($)": "8000" }, "Name it and set the total");
  await r.press("Create", "Create it");
  await r.see(/of \$8,000/, "Now every cost counts against it");
  await r.press("Add line", "Plan one of the costs");
  await r.fill({ Category: "Events & programming", "Budgeted amount ($)": "1200", "/^Description/": "Venue and food" }, "Say how much and for what");
  await r.press("Add", "Add it");
  await r.see(/1,200/, "Done: spending is compared with this line");
};
const giveRole = (role) => async (r) => {
  await r.open("/settings", "Open Settings");
  await r.press(/^Members/, "Go to Members", { main: true });
  await r.pick(r.page.getByLabel("Role for Alex Rivera"), role, `Make Alex the ${role.toLowerCase()}`);
  await r.see(/updated|saved|changed/i, "Done: Alex gets that role's pages straight away");
};
const uploadDocument = async (r) => {
  await r.open("/documents", "Open Documents");
  await r.press(/^Upload/, "Add a file");
  await r.fill({ "/Document title/": "Bylaws" }, "Name it");
  await r.dialog.locator("input[type=file]").setInputFiles({ name: "bylaws.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF") });
  await r.press(/^Upload/, "Upload it");
  await r.see("Bylaws", "Done: members can open it");
};

// ---- Chapters and clubs ----
job("owner", "give-a-role", ALL, "Give someone a role", giveRole("Treasurer"));
job("owner", "invite-an-officer", ALL, "Invite the next officer", async (r) => {
  await r.open("/admin/seats", "Open Seats and handoffs");
  await r.pick(r.page.getByLabel("Seat").first(), "Treasurer", "Choose the seat");
  await r.fill({ "Their email": "next.officer@example.test" }, "Type their email");
  await r.press("Create invite", "Create the invite");
  await r.see("Waiting", "Done: send them the link. You can take it back until they accept");
}, [], ["treasurer"]);
job("president", "call-a-vote", ["chapter"], "Call a vote", async (r) => {
  await r.open("/governance?tab=votes", "Open Governance");
  await r.press(/^Votes/, "Go to Votes");
  await r.press("New vote", "Start a vote");
  await r.fill({ "/voting on/": "Move the meeting to Sunday at 7 PM?" }, "Write the question");
  await r.press("Create vote", "Open it");
  await r.see("Move the meeting to Sunday", "Done: members can vote now");
});
job("president", "start-an-election", ["club"], "Start an election", async (r) => {
  await r.open("/club/elections", "Open Elections");
  await r.press("New election", "Start one");
  await r.fill({ "Election title": "Spring officer elections" }, "Name it");
  await r.press("Create", "Create it");
  await r.see("Spring officer elections", "It's ready. Next, add who is running");
  await r.press(/^Add candidate/, "Add who is running");
  await r.pick(r.dialog.getByRole("combobox").first(), "Alex Rivera", "Choose the member");
  await r.press("Add", "Add them");
  await r.see(/votes cast/, "Done: members can vote until you close it");
});
job("vice_president", "add-a-room", ["chapter"], "Add a room to the house", async (r) => {
  await r.open("/housing", "Open Housing");
  await r.press(/^Add room/, "Add a room");
  await r.fill({ "Room number": "12", Capacity: "2", Floor: "1", "Monthly rent ($)": "550" }, "Say how many live there and the rent");
  await r.press("Save", "Save it");
  await r.see(/12/, "Done: next, choose who lives there");
});
job("vice_president", "set-up-committees", ["club"], "Put people on committees", async (r) => {
  await r.open("/club/committees", "Open Committees");
  await r.press("Edit", "Choose a member");
  await r.fill({ Events: true, Finance: true }, "Tick their committees");
  await r.press("Save", "Save it");
  await r.see("Finance", "Done: the committees show next to their name");
});
job("treasurer", "charge-dues", ["club", "team"], "Charge dues", chargeDues("Spring dues", "40"));
job("treasurer", "record-a-check", ALL, "Record a check", async (r) => {
  await r.open("/payments", "Someone handed you a check? Open Dues");
  await r.press(/^More/, "Open More", { main: true });
  await r.press(/cash or check/i, "Record a cash or check payment", { page: true });
  await r.pick(r.dialog.getByLabel("Payment", { exact: true }), { index: 1 }, "Choose whose payment it is");
  await r.fill({ "Amount received ($)": "40" }, "Type the amount");
  await r.press(/^(Save|Log|Record)/, "Save it");
  await r.see(/Paid/, "Done: their balance goes down");
}, ["treasurer/charge-dues"]);
job("treasurer", "make-a-budget", ALL, "Make a budget", makeBudget);
job("secretary", "schedule-a-meeting", ["chapter"], "Schedule a meeting", async (r) => {
  await r.open("/governance", "Open Governance");
  await r.press(/^Schedule meeting/, "Schedule a meeting");
  await r.fill({ Title: "Chapter meeting", "Date & time": `${day(3)}T19:00` }, "Name it and set the time");
  await r.press("Create", "Create it");
  await r.see("Chapter meeting", "Done: write the agenda and minutes here too");
});
job("secretary", "post-an-announcement", GROUP, "Post an announcement", announce("Meeting on Sunday", "We meet Sunday at 7 PM. Bring your questions."));
job("secretary", "share-a-document", GROUP, "Share a document", uploadDocument);
job("secretary", "make-a-form", GROUP, "Make a form", async (r) => {
  await r.open("/forms", "Open Forms");
  await r.press("New form", "Start a form");
  await r.fill({ "/^Form title/": "Emergency contact" }, "Name it");
  await r.press("Add question", "Add a question");
  await r.press("Save form", "Save it");
  await r.see("Emergency contact", "Done: share it with members");
});
job("social_chair", "plan-an-event", ["club"], "Plan an event", planEvent("Build night", "Bring your laptop. Pizza is on us."));
job("recruitment_chair", "plan-an-info-night", ["club"], "Plan an info night", planEvent("Info night", "Meet the club and ask questions."));
job("recruitment_chair", "share-the-sign-up-link", ["chapter"], "Share the recruit sign-up link", async (r) => {
  await r.open("/pnm", "Open Recruitment");
  await r.press(/^Recruitment links/, "Go to Recruitment links");
  await r.see(/link/i, "Share the link or code at your table. Recruits add themselves");
});
job("risk_manager", "report-an-incident", ["chapter"], "Report an incident", reportIncident);
job("risk_manager", "check-an-event", ["club"], "Check an event for risk", async (r) => {
  await r.open("/events", "Open Events");
  await r.press(/Build night/, "Pick the event");
  await r.press("Plan", "Open its plan");
  await r.see(/risk/i, "See its risk level and what still has to be done");
}, ["social_chair/plan-an-event"]);
job("philanthropy_chair", "start-a-campaign", GROUP, "Start a campaign", startCampaign);
job("alumni_chair", "add-an-alum", ["chapter"], "Add an alum", async (r) => {
  await r.open("/alumni", "Open Alumni");
  await r.press("Add alumni", "Add someone");
  await r.fill({ "/^Full name/": "Dana Price", Email: "dana@example.test", "Graduation year": "2015", Employer: "Example Energy" }, "Fill in what you know");
  await r.press("Add", "Save them");
  await r.see("Dana Price", "Done: members can find them in the directory");
});
job("alumni_chair", "ask-for-help", ["club"], "Ask someone for help", assignTask("Email last year's seniors", "Alex Rivera"));
job("nme_chair", "add-a-lesson", ["chapter"], "Add a lesson", async (r) => {
  await r.open("/nme", "Open New members");
  await r.press("Add lesson", "Add a lesson");
  await r.fill({ "/^Title/": "Chapter history", Description: "How we started", "Lesson text": "Read this before Sunday." }, "Write it");
  await r.press("Save", "Save it");
  await r.see("Chapter history", "Done: new members can read it");
});
job("nme_chair", "plan-a-welcome-night", ["club"], "Plan a welcome night", planEvent("New member welcome", "Meet the officers and pick a project."));
job("standards_chair", "ask-for-help", ["club"], "Ask someone for help", assignTask("Update the code of conduct", "Alex Rivera"));
job("pr_chair", "plan-a-post", ["chapter"], "Plan a social post", async (r) => {
  await r.open("/social-calendar", "Open the social calendar");
  await r.press(/^(Schedule|New) post/, "Plan a post");
  await r.fill({ "Post title": "Bid day recap", Caption: "Welcome home!", "Scheduled date": day(2) }, "Write the caption and pick a day");
  await r.press(/^(Schedule|Save|Add)/, "Save it");
  await r.see("Bid day recap", "Done: it's on the calendar as a reminder to post");
});
job("pr_chair", "make-an-album", GROUP, "Make a photo album", async (r) => {
  await r.open("/social", "Open Photos & posts");
  await r.press("New album", "Make an album");
  await r.fill({ "Album title": "Spring kickoff" }, "Name it");
  await r.press("Create album", "Create it");
  await r.see("Spring kickoff", "Done: add photos to it");
});
job("advisor", "check-the-dues", GROUP, "Check the dues", async (r) => {
  await r.open("/payments", "Open Dues");
  await r.see("$40", "See who has paid. You can look, but not change anything");
}, ["treasurer/charge-dues"]);
job("advisor", "read-reports", GROUP, "Read reports", readReports);
job("general_member", "reply-to-an-event", GROUP, "Reply to an event", reply("Build night"), ["social_chair/plan-an-event"]);
job("general_member", "see-dues", GROUP, "See what you owe", seeDues("Spring dues"), ["treasurer/charge-dues"]);
job("general_member", "ask-for-help-with-dues", GROUP, "Ask for more time to pay", async (r) => {
  await r.open("/payments/hardship", "Can't pay on time? Ask for help");
  await r.fill({ "/^Reason for request/": "My hours at work were cut this month." }, "Say why in a sentence or two");
  await r.press(/^(Submit|Send)/, "Send it");
  await r.see(/sent|submitted|received/i, "Done: only the officers who handle dues see it");
}, ["treasurer/charge-dues"]);
job("general_member", "vote", ["chapter"], "Vote", async (r) => {
  await r.open("/governance?tab=votes", "Open Governance");
  await r.press(/^Votes/, "Go to Votes");
  await r.press(/^Yes/, "Choose your answer");
  await r.see(/voted|your vote|recorded/i, "Done: your vote is counted");
}, ["president/call-a-vote"]);
job("general_member", "vote-in-an-election", ["club"], "Vote in an election", async (r) => {
  await r.open("/club/elections", "Open Elections");
  await r.press(/^Vote/, "Vote for someone");
  await r.see(/voted|your vote/i, "Done: your vote is counted");
}, ["president/start-an-election"]);
job("general_member", "log-study-hours", ["chapter"], "Log study hours", async (r) => {
  await r.open("/study-hours", "Open Study hours");
  await r.press("Log hours", "Log some hours");
  await r.fill({ Hours: "2", Location: "Evans Library" }, "Say how long and where");
  await r.press("Save", "Save it");
  await r.see("Evans Library", "Done: an officer checks them");
});
job("general_member", "log-service-hours", ["club"], "Log service hours", async (r) => {
  await r.open("/club/service-hours", "Open Service hours");
  await r.press("Log service hours", "Log some hours");
  await r.fill({ "/^Hours/": "3", "/Who you helped/": "Local food bank", "/What did you do/": "Sorted donations" }, "Say how long and who you helped");
  await r.press("Save", "Save it");
  await r.see("Local food bank", "Done: an officer checks them");
});
const alumni = (home) => async (r) => { await r.open(home, "Your home page shows what you can use"); await r.open("/events", "Open Events"); await r.see(/Build night|Practice/, "See what's coming up"); };
job("alumni", "see-events", GROUP, "See what's coming up", alumni("/home"), ["social_chair/plan-an-event"]);
job("parent", "see-events", GROUP, "See what's coming up", alumni("/home"), ["social_chair/plan-an-event"]);
job("university_admin", "read-reports", GROUP, "Read reports", readReports);

job("general_member", "report-anonymously", ["chapter"], "Report something without your name", async (r) => {
  await r.open("/risk", "Open Risk");
  await r.press("File report", "Start a report");
  await r.fill({ "Report type": "Anonymous report", "/^Description/": "People were locked out on the balcony." }, "Choose Anonymous report and say what happened");
  await r.press("Submit report", "Send it");
  await r.see(/Incident report filed/, "Done: your name isn't saved, so nobody can look it up");
});

// ---- Teams ----
const newTrip = async (r) => {
  await r.open("/travel", "Open Travel");
  await r.press("New trip", "Plan a trip");
  await r.fill({ "/^Trip title/": "Away match in Austin", "/^Departure date/": day(9), "Return date": day(10) }, "Name it and pick the dates");
  await r.press("Create trip", "Create it");
  await r.see("Away match in Austin", "Done: next, add who's going");
};
job("captain", "plan-a-trip", ["team"], "Plan a trip", newTrip);
job("captain", "record-a-result", ["team"], "Record a result", async (r) => {
  await r.open("/standings", "Open Standings");
  await r.press("Log game", "Add a game");
  await r.fill({ Opponent: "Austin Rugby", "Our score": "24", "Their score": "17", "Date played": day(0) }, "Type the score");
  await r.press("Save", "Save it");
  await r.see("Austin Rugby", "Done: your record is updated");
});
job("co_captain", "plan-a-practice", ["team"], "Plan a practice", planEvent("Practice", "Field 3. Bring both jerseys."));
job("coach", "write-a-practice-plan", ["team"], "Write a practice plan", async (r) => {
  await r.open("/coaches", "Open Coaching");
  await r.press("Practice plan", "Write the plan");
  await r.fill({ "Practice notes": "Warm up, tackling drills, then a short game." }, "Say what you'll work on");
  await r.press(/^Save/, "Save it");
  await r.see(/tackling drills/, "Done: it's saved with your notes");
});
job("coach", "mark-who-can-play", ["team"], "Mark who can play", async (r) => {
  await r.open("/coaches", "Open Coaching");
  await r.press("Questionable", "Someone has a sore knee? Mark them Questionable");
  await r.see(/Availability updated|Questionable/, "Done: you see who is ready this week");
});
job("equipment_manager", "hand-out-jerseys", ["team"], "Hand out equipment", async (r) => {
  await r.open("/equipment", "Open Equipment");
  await r.press("Add item", "Add what the team owns");
  await r.fill({ "Item name": "Home jersey", Quantity: "20" }, "Say what and how many");
  await r.press(/^(Save|Add)/, "Save it");
  await r.press("Give to one", "Give one to a player");
  await r.fill({ Item: { index: 1 }, Member: "Riley Park" }, "Choose the item and the player");
  await r.press(/^(Give|Issue|Save|Assign)/, "Give it out");
  await r.see(/19\/20/, "Done: you see who has it and how many are left");
});
job("safety_officer", "report-an-injury", ["team"], "Report an injury", async (r) => {
  await r.open("/injuries", "Open Injuries");
  await r.press("File report", "Start a report");
  await r.fill({ Player: "Riley Park", "/Body part/": "Ankle" }, "Say who and what's hurt");
  await r.press("Submit", "Send it");
  await r.see("Riley Park", "Done: they're marked out until someone clears them");
});
job("tryout_coordinator", "run-a-tryout", ["team"], "Run a tryout", async (r) => {
  await r.open("/tryouts", "Open Tryouts");
  await r.press("Add candidate", "Add someone trying out");
  await r.fill({ "/Full name/": "Jamie Cruz", "/Email/": "jamie@example.test" }, "Type their name and email");
  await r.press("Add", "Add them");
  await r.press("Evaluate", "Score them");
  await r.press("Save evaluation", "Save the scores");
  await r.see("Jamie Cruz", "Done: invite them to the team, or not");
});
job("player", "reply-to-practice", ["team"], "Reply to a practice", reply("Practice"), ["co_captain/plan-a-practice"]);
job("player", "see-dues", ["team"], "See what you owe", seeDues("Spring dues"), ["treasurer/charge-dues"]);
job("player", "see-the-trip", ["team"], "See a trip", async (r) => { await r.open("/travel", "Open Travel"); await r.press(/Away match in Austin/, "Pick the trip"); await r.see(/Away match in Austin/, "See when you leave, where you meet and what it costs"); }, ["captain/plan-a-trip"]);
job("alumni", "see-events", ["team"], "See what's coming up", alumni("/home"), ["co_captain/plan-a-practice"]);
job("parent", "see-events", ["team"], "See what's coming up", alumni("/home"), ["co_captain/plan-a-practice"]);
job("campus_rec_admin", "check-the-waivers", ["team"], "Check the waivers", async (r) => { await r.open("/waivers", "Open Waivers"); await r.see(/waiver/i, "See who has signed and who hasn't"); });
job("campus_rec_admin", "read-reports", ["team"], "Read reports", readReports);

for (const [role, task, workflow, title] of TOGETHER) JOBS.push({ role, task, kind: workflow === "team-trip" ? "team" : "chapter", title, needs: [], workflow });
