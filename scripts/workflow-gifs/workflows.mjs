/** What happens in each GIF. A step that no longer matches the app stops the recording and says where. */
import sharp from "sharp";
import { db, demoEmail, makeGroup, password } from "./demo-group.mjs";

const BLUE = "#2563eb", GREEN = "#15803d", PURPLE = "#7c3aed";
const CHAPTER = { name: "Demo Chapter", type: "fraternity" };
const MAYA = ["Maya Chen", "owner"], ALEX = ["Alex Rivera", "general_member"], JORDAN = ["Jordan Lee", "general_member"];

const day = (ahead) => new Date(Date.now() + ahead * 86_400_000).toLocaleDateString("en-CA");
const button = (scope, name) => scope.getByRole("button", { name, exact: typeof name === "string" });
const tab = (page, name) => page.getByRole("tab", { name }).or(page.getByRole("button", { name })).first();

async function signUp(r, page, name, email) {
  await r.type(page.getByLabel(/^Full name/), name, 300);
  await r.type(page.getByLabel(/^Email/), email, 300);
  await r.set(page.getByLabel("Password", { exact: true }), password, 200);
  await r.set(page.getByLabel("Confirm password"), password, 400);
  await r.click(button(page, "Create account"), 300);
}

export const WORKFLOWS = {
  async "sign-up"(r, key) {
    const page = await r.as("New president", PURPLE);
    await r.open("/signup", "Starting a chapter? Make an account first", 1200);
    await signUp(r, page, "Maya Chen", demoEmail(key, "Maya"));
    await page.waitForURL(/onboarding/);
    await r.settle();
    r.say("Choose to start something new");
    await r.click(page.getByRole("button", { name: /Start something new/ }));
    r.say("Pick what kind of group it is");
    await r.click(page.getByRole("button", { name: /Fraternity/ }).first());
    r.say("Name it");
    await r.type(page.getByLabel(/^Organization name/), "Demo Chapter");
    r.say("Choose your campus to get its colors");
    await r.set(page.getByLabel(/^University/).first(), { label: "Texas A&M University" }, 1400);
    await r.click(button(page, "Create"), 300);
    await page.waitForURL((url) => !url.pathname.startsWith("/onboarding"));
    await r.settle();
    r.say("The chapter is ready, and you own it");
    await r.hold(2200);
    await r.open("/roster", "Next, bring in your members", 1000);
    await r.click(button(page, "Invite members"), 1200);
    r.say("Share this link or code, or paste a list of emails");
    await r.moveTo(page.getByRole("button", { name: /^Copy code/ }));
    await r.hold(3000);
  },

  async "join-with-code"(r, key) {
    const group = await makeGroup(key, CHAPTER, [MAYA, ALEX]);
    const page = await r.as("New member", BLUE);
    await r.open("/signup", "Got a code from an officer? Make an account first", 1200);
    await signUp(r, page, "Jordan Lee", demoEmail(key, "Jordan"));
    await page.waitForURL(/onboarding/);
    await r.settle();
    r.say("Choose to join");
    await r.click(page.getByRole("button", { name: /Join my chapter/ }));
    r.say("Type the code the officer sent you");
    await r.type(page.getByLabel("Invite code"), group.invite_code);
    await r.click(button(page, "Join"), 300);
    await button(page, "Skip for now").waitFor();
    r.say("Add your details now or later");
    await r.hold(1600);
    await r.click(button(page, "Skip for now"), 300);
    await page.waitForURL((url) => !url.pathname.startsWith("/onboarding"));
    await r.settle();
    r.say("You're in");
    await r.hold(2200);
    await r.as("President", PURPLE, demoEmail(key, "Maya"));
    await r.open("/roster", "The new member is on the roster straight away", 3000);
  },

  async dues(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ["Owen Brooks", "treasurer"], ALEX, JORDAN]);
    let page = await r.as("Treasurer", GREEN, demoEmail(key, "Owen"));
    await r.open("/payments", "The treasurer opens Dues");
    await r.click(page.getByRole("button", { name: /charge/i }).first());
    const form = page.getByRole("dialog");
    r.say("Say what it's for, how much, and when it's due");
    await r.type(form.getByLabel(/^Title/), "Spring dues");
    await r.type(form.getByLabel("Amount ($)", { exact: true }), "150");
    await r.set(form.getByLabel("Due date"), day(21));
    r.say("Add a late fee if you want one");
    await r.type(form.getByLabel(/^Late fee/), "15");
    await r.click(button(form, "Create"), 1000);
    r.say("Every member is charged, and you see who still owes");
    await r.hold(2800);
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/payments", "Each member sees what they owe and when it's due", 3500);
  },

  async reimbursement(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ["Owen Brooks", "treasurer"], ALEX]);
    const what = "Snacks for the study night";
    const receipt = { name: "snack-receipt.png", mimeType: "image/png", buffer: await sharp(Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><rect width="400" height="500" fill="#fff"/><text x="60" y="80" font-size="30" font-family="Helvetica">SAMPLE RECEIPT</text></svg>')).png().toBuffer() };
    let page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/reimbursements", "Paid for something? Open Reimbursements");
    await r.click(button(page, "Request reimbursement"));
    const form = page.getByRole("dialog");
    r.say("Enter the amount and what you bought");
    await r.type(form.getByLabel("Amount ($)"), "42.50");
    await r.type(form.getByLabel(/^Description/), what);
    r.say("Add a photo of the receipt");
    await r.attach(form.getByText("Upload receipt (photo or PDF)"), page.locator("#reimb-receipt"), receipt);
    r.say("Send it");
    await r.click(button(form, "Submit"), 500);
    await page.getByText(what).first().waitFor();
    r.say("The request now waits for the treasurer");
    await r.hold(2200);
    page = await r.as("Treasurer", GREEN, demoEmail(key, "Owen"));
    await r.open("/reimbursements", "The treasurer sees the request");
    r.say("Check the amount and receipt, then approve");
    await r.click(page.getByText(what).first(), 1800);
    await r.click(button(page, "Treasurer approve"), 1400);
    r.say("Pay the member, then mark it as paid");
    await r.click(tab(page, /^Approved/), 800);
    await r.click(page.getByText(what).first(), 900);
    await r.click(button(page, "Mark as paid"), 1400);
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/reimbursements", "The member looks under Paid", 700);
    await r.click(tab(page, /^Paid/), 500);
    r.say("Done: the request shows as paid");
    await r.hold(3000);
  },

  async event(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ["Nina Patel", "social_chair"], ALEX, JORDAN]);
    let page = await r.as("Social chair", GREEN, demoEmail(key, "Nina"));
    await r.open("/events/new", "The social chair creates an event", 1200);
    r.say("Give it a name, a time and a place");
    await r.type(page.getByLabel(/^Event title/), "Movie night");
    await r.type(page.getByLabel("Description"), "Popcorn is on us. Bring a blanket.");
    await r.set(page.getByLabel(/^Start date/), `${day(1)}T19:00`);
    await r.click(button(page, "Create event"), 400);
    await page.waitForURL(/\/events\/[0-9a-f-]{36}/);
    await r.settle();
    r.say("It's on the calendar");
    await r.hold(2000);
    const path = new URL(page.url()).pathname;
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/events", "Members see it under Events", 1500);
    await r.click(page.getByRole("link", { name: /Movie night/ }).first(), 1200);
    r.say("Say if you're coming");
    await r.click(page.getByRole("group", { name: "RSVP" }).getByRole("button", { name: "Going", exact: true }), 2000);
    page = await r.as("Social chair", GREEN, demoEmail(key, "Nina"));
    await r.open(`${path}/checkin`, "At the door, open the check-in list", 1700);
    r.say("Tap Check in as people arrive");
    await r.click(page.getByText("Alex Rivera", { exact: true }).first().locator("xpath=following::button[1]"), 1200);
    r.say("Done: the event counts who came");
    await r.hold(2800);
  },

  async recruiting(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ["Priya Shah", "recruitment_chair"], ALEX, JORDAN]);
    const name = "Sam Taylor";
    let page = await r.as("Recruitment chair", GREEN, demoEmail(key, "Priya"));
    await r.open("/pnm", "The recruitment chair keeps track of recruits");
    await r.click(button(page, "Add recruit").first());
    const form = page.getByRole("dialog");
    r.say("Add someone you met");
    await r.type(form.getByLabel(/^Full name/), name);
    await r.type(form.getByLabel(/^Email/), "sam@example.test");
    await r.click(button(form, "Add recruit"), 1300);
    r.say("Move them along as you get to know them");
    await r.set(page.getByLabel(`Stage for ${name}`), { label: "Met" }, 1600);
    r.say("Ready to decide? Open a vote");
    await r.click(tab(page, /^Bid votes/), 900);
    await r.set(page.getByLabel("Recruit", { exact: true }), { label: name });
    await r.click(button(page, "Open vote"), 1500);
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/pnm", "Each member votes once, in private", 1500);
    await r.click(button(page, `Vote yes on ${name}`), 1600);
    page = await r.as("Recruitment chair", GREEN, demoEmail(key, "Priya"));
    await r.open("/pnm", "The recruitment chair closes the vote", 700);
    await r.click(tab(page, /^Bid votes/), 900);
    await r.click(page.getByRole("button", { name: /^Close/ }).first(), 1800);
    r.say("It passed, so make the offer");
    await r.click(tab(page, /^By stage/), 900);
    await r.set(page.getByLabel(`Stage for ${name}`), { label: "Bid extended" }, 1200);
    r.say("Done: the bid is out, waiting for an answer");
    await r.hold(2800);
  },

  async task(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ALEX, JORDAN]);
    const title = "Book the van";
    let page = await r.as("President", PURPLE, demoEmail(key, "Maya"));
    await r.open("/tasks", "The president needs something done");
    await r.click(page.getByRole("button", { name: /new task|add task|create task/i }).first());
    const form = page.getByRole("dialog");
    r.say("Say what, who and by when");
    await r.type(form.getByLabel(/^Title/), title);
    await r.set(form.getByLabel("Assigned to"), { label: "Alex Rivera" });
    await r.set(form.getByLabel("Due date"), day(5));
    r.say("Give points for finishing, if you like");
    await r.type(form.getByLabel("Points for finishing"), "10");
    await r.click(button(form, "Create"), 1800);
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/tasks", "It shows on Alex's board", 1700);
    const card = page.getByText(title, { exact: true }).first();
    r.say("Tap the circle to start it");
    await r.click(card.locator("xpath=preceding::button[1]"), 1600);
    r.say("Tap again when it's finished");
    await r.click(page.getByText(title, { exact: true }).first().locator("xpath=preceding::button[1]"), 1600);
    page = await r.as("President", PURPLE, demoEmail(key, "Maya"));
    await r.open("/tasks", "Done: the president sees it's finished", 3000);
  },

  async points(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ["Leo Grant", "secretary"], ALEX, JORDAN]);
    let page = await r.as("Secretary", GREEN, demoEmail(key, "Leo"));
    await r.open("/attendance-points", "Someone helped out? Open Points");
    await r.click(page.getByRole("button", { name: /^(award|add)/i }).first());
    const form = page.getByRole("dialog");
    r.say("Choose the member, the points and why");
    await r.set(form.getByRole("combobox").first(), { label: "Alex Rivera" });
    await r.type(form.getByLabel("Points"), "15");
    await r.type(form.getByLabel("Reason"), "Ran the food drive");
    await r.click(button(form, "Award"), 1500);
    r.say("The leaderboard updates");
    await r.click(tab(page, /^Leaderboard/), 2200);
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/attendance-points", "Done: Alex sees the points", 3500);
  },

  async standards(r, key) {
    await makeGroup(key, CHAPTER, [MAYA, ["Daniel Reed", "standards_chair"], ALEX, JORDAN]);
    let page = await r.as("Standards chair", GREEN, demoEmail(key, "Daniel"));
    await r.open("/standards", "Only standards officers can open this page");
    await r.click(button(page, "New case"));
    let box = page.getByRole("dialog");
    r.say("Say who it's about and what happened");
    await r.set(box.getByLabel("Member the case is about"), { label: "Alex Rivera" });
    await r.set(box.getByLabel("Case type"), { label: "Attendance violation" });
    await r.type(box.getByLabel(/^Description/), "Missed three required meetings");
    await r.click(button(box, "Create case"), 1500);
    r.say("Decide on a consequence");
    await r.click(page.getByText("Alex Rivera").first(), 1300);
    box = page.getByRole("dialog");
    await r.set(box.getByRole("combobox").first(), { index: 1 });
    await r.click(button(box, "Add").first(), 1000);
    r.say("Mark the case resolved");
    await r.click(button(box, "Mark resolved"), 1500);
    page = await r.as("Member", BLUE, demoEmail(key, "Alex"));
    await r.open("/standards/mine", "The member sees the decision, but not the private notes", 2200);
    await r.click(button(page, "Appeal this decision"), 700);
    r.say("They can appeal once");
    await r.type(page.getByLabel("Why are you appealing?"), "I was in class for two of the three. I can show my schedule.");
    await r.click(button(page, "Send appeal"), 1800);
    page = await r.as("Standards chair", GREEN, demoEmail(key, "Daniel"));
    await r.open("/standards", "The standards chair reads the appeal", 600);
    await r.click(tab(page, /^Appeals/), 800);
    await r.click(page.getByText("Alex Rivera").first(), 1800);
    r.say("Done: uphold the decision, or open the case again");
    await r.moveTo(button(page, "Reopen case"));
    await r.hold(2800);
  },

  async "team-trip"(r, key) {
    const team = await makeGroup(key, { name: "Demo Rugby Club", type: "club_sports", settings: { sport_type: "rugby" } },
      [["Sam Ortiz", "owner"], ["Tess Morgan", "travel_coordinator"], ["Riley Park", "player"], ["Casey Young", "player"]]);
    let page = await r.as("Travel coordinator", GREEN, demoEmail(key, "Tess"));
    await r.open("/travel", "The travel coordinator plans an away match");
    await r.click(button(page, "New trip"));
    let box = page.getByRole("dialog");
    r.say("Name the trip and pick the dates");
    await r.type(box.getByLabel(/^Trip title/), "Away match in Austin");
    await r.set(box.getByLabel(/^Departure date/), day(20));
    await r.set(box.getByLabel("Return date"), day(21));
    await r.click(button(box, "Create trip"), 1200);
    if (!/\/travel\/[0-9a-f-]{36}/.test(page.url())) await r.click(page.getByText("Away match in Austin").first(), 1000);
    r.say("Add who's going");
    for (const name of ["Riley Park", "Casey Young"]) {
      await r.set(page.locator("select").filter({ has: page.locator("option", { hasText: name }) }).first(), { label: name }, 400);
      await r.click(button(page, "Add").first(), 700);
    }
    r.say("Work out what each player pays");
    await r.click(button(page, "Trip calculator"), 900);
    box = page.getByRole("dialog");
    await r.type(box.getByLabel("Players on trip"), "2", 300);
    await r.type(box.locator("input[type=number]").nth(1), "240");
    await r.click(button(box, "Save to trip"), 1300);
    r.say("Charge everyone on the trip");
    await r.click(button(page, "Charge players"), 900);
    box = page.getByRole("dialog");
    await r.set(box.getByLabel("Due date"), day(14));
    await r.click(button(box, "Charge them"), 1500);
    const { data: trip } = await db.from("sports_travel_trips").select("id").eq("org_id", team.id).single();
    page = await r.as("Player", BLUE, demoEmail(key, "Riley"));
    await r.open(`/travel/${trip.id}`, "Players see their share on the trip", 2200);
    await r.open("/payments", "Done: it's in their dues too", 3200);
  },
};
