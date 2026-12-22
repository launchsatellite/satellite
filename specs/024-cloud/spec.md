# 024 Cloud

Status **In progress** · Depends on **002, 003, 004, 005, 006, 007, 008, 009, 012, 014, 015, 016, 022, 023**

## Why

Agents stop when the laptop closes, and away from the desk there is no way to see what they did, answer them or give them the next task. With this, a project can also live in the cloud, as one Vercel Sandbox in your own Vercel account. Its lead session and every worktree its subagents make run there and keep working while your computer sleeps. Satellite shows that cloud copy beside the local project, and a web app in your own Vercel project opens the same copies in any browser, on a phone, a tablet or another computer.

## Scope

Until a person scrolls to Settings, Cloud, nothing of this runs, not even Vercel's command, and until they connect Vercel there Satellite reaches no network of its own. Once this Satellite has connected, it checks the account at launch. Settings shows the Cloud section and a project's menu offers Add a cloud copy, which leads there. Local projects work as they do today, with no account and no network of Satellite's own. The change that finishes this spec updates Hold no credentials, Leave the repository alone and Local first in `SATELLITE.md` to say what the cloud adds.

### Connecting Vercel

- Settings gains a section, Cloud, one column of cards that open from top to bottom, Vercel, GitHub, Agents, Web app and Cloud copies. A card that waits says what opens it, and the next step is always the one primary button.
- Connect Vercel runs Vercel's own `vercel login` and shows its code in the card. The command keeps the sign-in in the system's credential store. Satellite never reads it, and a `vercel` older than the first version that can keep it there is refused with a sentence naming both versions.
- Everything Satellite makes sits in one Vercel project, `satellite-cloud`, in the team you pick. Satellite names that team and project on every call and touches nothing else in the account.
- The card says who else is on the team. With others there, it names them, says they could open your copies and use the sign-ins inside, and offers Pick another team and Use anyway.
- The card names the plan in grey and what the project used this month. One run lasts at most 45 minutes on Hobby and 24 hours on Pro, set by Vercel. At that limit a copy stops, even mid-task, keeps its files and stays asleep until you open it.

### The base sandbox

- One sandbox holds the tools every copy starts from, the agents you install from the Agents card and whatever you add in its own terminal through Open the base sandbox, in Settings, Cloud. That terminal stays open for up to 15 minutes, and the base sleeps again once it closes. Satellite puts no sign-in there, and the card asks you not to sign in there either. A new copy drops any sign-in of `gh` or a built-in agent it finds from the base.
- You set it up once and pick its region then, the nearest one at first. Every copy runs in that region, since Vercel starts a copy only where the base's files are.
- Claude Code and Codex come with it and get Update, and Grok Build gets Install. Each shows its version, read without waking the base.
- Claude Code, Codex, Grok Build and your custom agents are listed as in Settings, Agents. A custom agent is installed by you in that terminal.

### A cloud copy

- Add a cloud copy, in a project's More menu, opens a page with the repository, the lead agent, the size, the quiet time and a setup command. It starts from the project's GitHub remote, so a project without one can't have a copy, and it says that uncommitted work stays on your computer.
- The steps show as they run, and the first copy waits until the web app is deployed. The copy starts from the base sandbox, waits for `gh auth login` in its own terminal, clones the repository, runs the setup command once and opens the lead agent, which asks for its own sign-in.
- Each copy signs in once with each tool's own login and keeps it through sleep. Satellite copies no sign-in between machines or copies. Removing a copy deletes the sign-ins stored in it, and the page says where each one is revoked.
- A copy is on, asleep, waking, stopping, being made, or couldn't start. Asleep keeps every file and costs only storage. Opening a sleeping copy, or Wake, wakes it and resumes the lead's conversation with the agent's own resume. Nothing else does, so a restored tab, a terminal that lost its connection and every background read leave it asleep.
- A copy sleeps after about 30 quiet minutes, or 15 minutes, or 2 hours on Pro, when you choose so. Quiet means no terminal output, no agent working and no clone or setup running. On Pro the sandbox runs on a short limit that the web app renews only while there was work, so any failure ends in sleep. On Hobby a run starts with its full 45 minutes, and the web app checks about every 15 to 30 minutes, as often as that plan allows.
- Stop, Restart, Change size and Remove are in the plate's More menu, the Cloud panel and Settings. Stop asks only while an agent works. Remove always asks and names the branches that hold work that isn't pushed, in their submodules too.
- A copy unused for 30 days is deleted with its files and sign-ins, by the expiry Vercel puts on its saved files. In the last week its plate, its Cloud panel and Settings say so and name the unpushed branches noted before it slept. Opening it starts the 30 days again. Keep turns the expiry off, and a sleeping copy wakes for a moment to be saved that way. The Deck's copy starts with Keep on.
- Project settings gain a Cloud section with the size, the quiet time, Keep, the setup command with Run again, plain variables, the GitHub sign-in and the network. The network is Only listed at first, your agents, GitHub and the npm and Python registries, with hosts you add, or Anywhere.

### In the window

- A project stays one plate. Its other place tucks under it as a second card with its icon, its name, Cloud or This Mac, which reads This computer on Windows and Linux, its pixel and its readout. Pressing that card swaps the two, so the place you work in is in front with its lead line and its worktrees. A cloud badge on the tile marks the cloud in front.
- The machine speaks only through its grey readout, On with its time, Asleep, Waking, Stopping or Sleeps in. Colour stays with the agents, and only a copy that couldn't start takes `signal`, with the fix named.
- The centre, the session tabs, the rail and Inbox work as for a local workspace, read from the copy. A cloud project has no archive, no profile choice and no extension helper, its worktrees are made by its agents, and its open files are read only. The rail's first panel is Cloud, with the size, when the copy stops at the latest, this month's use and the actions. The header carries a chip with the copy's state.
- Cloud work that needs you joins the same Inbox with a Cloud chip and notifies like any other.
- A project that exists only in the cloud is a quiet row with the badge and nothing tucked under. Its Project settings hold only the Cloud section. Clone to this Mac, or to this computer, clones its repository into a folder you pick.
- The Deck can have a cloud copy of its own, a sandbox with no repository. It tucks under the Deck's plate, needs no GitHub sign-in, and its size, quiet time, Keep and network are set from its Cloud panel. The files of the two Decks stay apart.
- With Vercel signed out, cloud plates keep their last state, read only, with Connect.

### The web app

- Deploy, in Settings, uploads the web build this version of Satellite carries into `satellite-cloud`. Every address of it sits behind Vercel Authentication, which Satellite turns on before the first upload and checks as a stranger after it. Update does the same for a newer version, only when you press it, and a page that was open meanwhile then offers Reload. Deploying it is part of setup, since it keeps working copies on. When the deployment is gone, Settings says so and copies sleep at their short limit.
- It is the desktop's own interface in a browser, with cloud copies only. From 1100px it has the three columns, from 700px the sidebar and the centre with the rail as a drawer, and under that or under 500px of height one column at a time. It can be added to a home screen.
- The centre is the agent's real terminal under its session tabs. On a touch keyboard a strip adds Esc, Tab, Shift+Tab, the arrows, Ctrl+C, Enter and Paste. Paste reads the clipboard only on that press and lands as any other paste, and when the browser refuses, a sentence says so.
- It adds a copy from a GitHub repository you type or paste, adds the Deck's copy when there is none, and stops, wakes, restarts, tunes and removes copies. Connecting Vercel, installing agents and deploying stay on the computer.

## Decisions

| Chosen | Rejected | Why |
| --- | --- | --- |
| A sandbox in your own Vercel account | Machines Satellite runs, your own server over ssh | Satellite holds no one's code or accounts and runs no server. Your own machine has to be set up, secured and left on. |
| One region for the base and every copy | A region per project | Vercel starts a copy only in a region that holds the base's saved files, so each further region would need a base of its own to install and update. |
| One sandbox per project | One per worktree | The lead and its subagents share one repository, as on your computer, and each tool signs in once. |
| Each copy signs in once with each tool's own login | Copying sign-ins from your computer or the base | Two machines that share one login renew it apart and sign each other out, and every copy would hold every account. |
| Vercel's own command for the desktop | A token pasted into Satellite | Satellite holds no credentials. A token narrowed to one project can't read who is on the team. |
| A web app in your own Vercel project | One site for everyone | One site would hold everyone's access to Vercel. In your project the app acts with that project's own short-lived token and stores no key. |
| A short limit renewed only while there is work | A long limit and a timer that stops it | A timer that fails leaves a machine on. A renewal that fails lets it sleep. |
| A private scheduled function renews | Your computer renews, or a public address with a secret | The computer is the part that sleeps. A private function has no address to call and no secret to keep. |
| Deleting a copy after 30 unused days through Vercel's expiry, with a warning and Keep | Keeping every copy for ever, or a cleanup of Satellite's own | A forgotten copy holds sign-ins and costs storage, and an expiry still works when nothing of Satellite runs. |
| Warning about a shared team | Refusing it | Who you trust is your call. On Vercel everyone in a team reaches its sandboxes, so the card says what that means. Anyone who can open the web app fully controls every copy, people with a Viewer role and outside accounts whose access request was approved included. |
| The other place tucked under the plate | Two plates, or a line per place | A project is one thing. Two plates double the list and a line per place crowds it. |
| Only listed hosts at first | The whole internet | It narrows where an agent misled by something it read can send your code. GitHub and the registries can still receive it. |
| A responsive web app | Store apps | One build covers every screen and updates with Satellite. |

## Not in scope

- Providers other than Vercel Sandbox.
- Sending uncommitted work or a running session between your computer and the cloud. Work moves as branches and pull requests.
- Secrets handling. Variables are plain and agents can read them.
- Opening a copy's port to the internet.
- Notifications on a phone while the web app is closed.
- Two Vercel accounts at once.

## Acceptance

A Satellite feature is accepted on macOS, Windows and Linux. Scenarios run against a stand-in `vercel`.

- [x] Connect shows the login's code and ends connected, with team, plan and members read, and an older `vercel` is refused with both versions. Proof, the `cloud-settings` scenario and the `cloud` journey, `cloud-account.test.ts` and `tool-check.test.ts`, and a real account read with the published command on macOS.
- [x] No token, email, account name or member's id reaches Satellite's files, logs or any argument list. Proof, tests of every argument list and the security review.
- [x] Every request names the project `satellite-cloud`, and an update, stop or removal is refused for a sandbox whose name Satellite didn't make. Proof, unit tests.
- [x] Add a cloud copy runs its steps, waits for the GitHub sign-in before cloning and opens the lead. Proof, the `cloud-settings` scenario in the real window, unit tests, and a real account where `gh auth login` opened in a copy and a public repository was cloned. The `cloud` journey adds the Deck's copy, which needs no sign-in.
- [x] A copy's terminal types, resizes, survives a closed window with its tmux session and resumes the lead after a sleep. Proof, the real window against the stand-in, and runs on a real account, from the app and from the web app's page.
- [x] A background read, a restored tab and a terminal that lost its connection never wake a copy. Proof, unit tests, the `cloud` journey, where a sleeping copy stays asleep after a relaunch, and a real account, where a read and a terminal on a sleeping copy were refused and left it asleep.
- [x] Keep on a sleeping copy ends with saved files that have no expiry, and the last week names the unpushed branches. Proof, unit tests, the warning seen in the real window, and a real account, where a kept copy's files had no expiry and the deletion date matched Vercel's within a second.
- [x] Output from a sandbox that is too large, malformed or hostile changes nothing but that copy's own readout. Proof, unit tests.
- [x] Pressing the tucked card swaps the places, and every state shows as in DESIGN.md in light and dark. Proof, the real window against the stand-in and screenshots.
- [x] Changes, files, diffs, the pull request, worktrees and running processes of a copy show in the rail. Proof, the real window against the stand-in, and the same reads in the web app's `web-*` scenarios.
- [x] A copy with work is renewed, a quiet one is stopped, and one the function never reaches sleeps at its limit. Proof, unit tests and a run of the schedule on a real account.
- [x] Deploy refuses to finish when any address answers a stranger with anything but Vercel's login or when the project holds a bypass secret, a shareable link, a password, an exception or a trusted source of another project. Proof, unit tests and a run on a real account.
- [x] The web app's public function refuses a request from another origin, without its header, with a method other than its own or with a body its schema doesn't allow, and the scheduled one has no address. Proof, tests and a run on a real account.
- [x] The web app works at the three widths, with the key strip on a touch keyboard. Proof, the `web-*` scenarios in Chromium at each width with touch emulated, and a live run of the joined web app on a real account.
- [x] A sign-in left in the base by mistake is gone from a new copy. Proof, a test of the step that makes one.
- [x] Remove names unpushed work, then deletes the sandbox and its snapshots and confirms both are gone. Proof, the real window against the stand-in and runs on a real account.

It stays In progress until these are proven, the web app on real phones and in Safari, its home screen icon, Vercel's own command on Windows and Linux, and the base terminal's cut at 15 minutes on a real account.
