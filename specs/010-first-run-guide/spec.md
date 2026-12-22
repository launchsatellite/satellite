# 010 First-run guide

Status **Done** · Depends on **002, 003, 004, 005, 006**

## Why

A new user sees three columns and no agent, and has to guess that a workspace is a worktree, that the terminal is their own agent and that orange means them. The guide shows this once, on the real controls, while they do it.

## Scope

- The guide starts once the first project is added. The start page never holds it.
- One small card sits beside the control it explains, with a grey ring around that control. Nothing is dimmed, nothing is blocked and the card takes no focus by itself. Show the guide moves focus into the card, the card draws the standard focus ring while it holds keyboard focus, and the card and ring step aside while a dialog or the command menu is open, and step 01 also while the New workspace page it sends you to is open.
- Four steps, each a readout, a title, one sentence and one action. Step 01 sits beside New workspace in the sidebar, 02 beside the start button in the centre, 03 beside the top of the rail and 04 beside the Inbox button in the sidebar's foot.
  - 01 Make a workspace. "A workspace is a git worktree and a branch made in one step with your agent started in it, so agents work side by side and never in each other's files."
  - 02 Start your agent. "This is your own agent in a real terminal, with your settings and skills."
  - 03 Read what it did. "The panels here show the work in this workspace, read only, because your agent does the writing."
  - 04 Orange means you. "A square pixel shows the state of each session, and signal orange means one cannot go on without you, so it waits in Inbox." With a legend of Idle, Working, Needs you and Done.
- A step leaves when the user does what it describes, or on Next. Step 02 leaves as soon as a session starts, so a workspace made from the New workspace page, which starts the chosen agent in it, passes 01 and 02 together and the guide moves on to 03. Step 02 shows only while no session runs, such as when Show the guide starts again after every session ended. The last step ends on Done. Next is a secondary button, so the real control stays the main action, and Done is primary.
- The close control ends the guide at any step. Escape ends it only while focus is inside the card, so Escape in the terminal still reaches what runs there.
- After an early close a toast says "The guide is closed. Show the guide in the command menu opens it again." After Done nothing remains.
- Once finished or closed the guide never shows by itself again. The command Show the guide starts it from the first step that still applies.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| A card beside the real control that follows what the user does | A sequence of full-screen slides before the app | People learn the control by using it, and nothing stands between them and their first agent. |
| No scrim and no focus taken | A spotlight that blocks the rest of the window | The app stays usable at every step, and the terminal keeps its keys. |
| Four steps | A step for every pane | The four things nobody guesses. The rest reads by itself. |
| No Back button | Back and Next | Each step is one sentence, and the command starts the guide again. |

## Not in scope

Tips for later features, a help centre, videos, and any tracking of what the user did.

## Acceptance

- [x] After the first project is added the first card appears beside New workspace in the sidebar, and never before. Proof, scenario `first-run` and the `guide` journey, which leaves step 1 through that button.
- [x] Each step leaves when the user does the thing and on Next, and the card sits beside its control without covering it at 960 by 600 and a normal size, light and dark. Proof, the same scenario.
- [x] The card takes no focus by itself, and Escape closes it only while focus is inside it. Proof, the same scenario with a running session.
- [x] An early close shows the toast, Done shows none, and neither shows the guide again after a restart. Proof, the same scenario.
- [x] Show the guide in the command menu starts it again. Proof, the same scenario.

