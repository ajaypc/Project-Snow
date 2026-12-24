# Workflows, recorded

Each GIF is one job done from start to finish in the real app, with a caption for every step and a label for whose screen it is. The groups and people are made up. The campus is Texas A&M University.

| Workflow | Who does it |
| --- | --- |
| [Sign up and invite members](#sign-up-and-invite-members) | New president |
| [Join with an invite code](#join-with-an-invite-code) | New member |
| [Charge dues](#charge-dues) | Treasurer, member |
| [Ask to be paid back](#ask-to-be-paid-back) | Member, treasurer |
| [Create an event, reply and check in](#create-an-event-reply-and-check-in) | Social chair, member |
| [Recruiting: add, vote, offer](#recruiting-add-vote-offer) | Recruitment chair, member |
| [Assign a task and finish it](#assign-a-task-and-finish-it) | President, member |
| [Award points](#award-points) | Secretary, member |
| [A standards case and an appeal](#a-standards-case-and-an-appeal) | Standards chair, member |
| [Team trip: plan it and charge players](#team-trip-plan-it-and-charge-players) | Travel coordinator, player |

## Sign up and invite members
![Sign up, start a chapter, and share the invite code](sign-up.gif)

## Join with an invite code
![Sign up, type the code, and land in the chapter](join-with-code.gif)

## Charge dues
![The treasurer charges dues and a member sees the balance](dues.gif)

Advisors, alumni, parents and campus staff are left out unless the treasurer ticks "Also charge people who aren't members".

## Ask to be paid back
![A member sends a receipt, the treasurer approves and pays it](reimbursement.gif)

## Create an event, reply and check in
![The social chair makes an event, a member says they're going, and is checked in at the door](event.gif)

## Recruiting: add, vote, offer
![A recruit is added, voted on, and given a bid](recruiting.gif)

## Assign a task and finish it
![The president assigns a task and the member finishes it](task.gif)

## Award points
![The secretary awards points and the member sees them](points.gif)

## A standards case and an appeal
![A case is opened and resolved, the member appeals, and the chair reads the appeal](standards.gif)

## Team trip: plan it and charge players
![A trip is planned, players are added and charged, and a player sees their share](team-trip.gif)

## Record them again

Do this after changing a screen that appears in one. It needs a local copy running on port 3000 (see the `run-locally` skill) and Google Chrome.

```
node scripts/workflow-gifs/record.mjs              # all ten
node scripts/workflow-gifs/record.mjs dues event   # only these
```

A step that no longer matches the app stops that recording, says which step, and saves a picture of the screen in `test-results/`. Each recording makes its own demo group and logins and deletes them when it ends. The scripts refuse to run against anything but this computer. The steps are in `scripts/workflow-gifs/workflows.mjs`.
