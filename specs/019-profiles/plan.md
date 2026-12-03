# Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A project can run every agent, the Terminal tab and Satellite's own GitHub calls with a profile's own Claude Code, Codex and GitHub logins and commit identity, and Satellite shows the account each tool reports.

**Architecture:** A profile is stored data in `~/.satellite`, never a token. One pure function turns a profile into an environment overlay, folders to set and sign-in variables to remove, and every place that starts a tool for a project applies it. The tools themselves answer who is signed in. The page never sends a path, folders come from Satellite or the system dialog.

**Tech Stack:** Electron, TypeScript, zod, React, Tailwind, node-pty, Vitest, the verify driver and stand-ins.

**Spec:** `specs/019-profiles/spec.md`. Read it with this plan, plus skills `satellite-stack`, `satellite-conventions`, `satellite-verify` and `DESIGN.md`.

## Global Constraints

- Nothing changes for a project on your setup. Its environment is byte for byte today's, and with no profile made the sidebar, Agents and Project settings render as today.
- Your setup has no name or mark in the window. It is called "your setup" only where it has to be named, Settings › Profiles, the project's profile picker and "Same as your setup".
- At most 10 profiles, names of 1 to 40 characters, plain text, unique, case-insensitively.
- A profile's own folder is a full path with links resolved and no trailing separator, stored once and passed as that exact text every time.
- Satellite never reads `.credentials.json`, `auth.json`, `hosts.yml` or the system keychain, never shows, logs or sends a copied file's contents, and holds no token in its own files.
- The page never sends a path. Folders are made by Satellite in `~/.satellite/profiles/<id>/<tool>` or picked in the system's folder dialog.
- Sign-in variables removed for an own part, exactly. Claude Code `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`. Codex `OPENAI_API_KEY`, `CODEX_API_KEY`. GitHub `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN`. Own commits also remove `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`. On Windows names compare without case.
- Status is asked only when Settings › Profiles or Project settings opens and after a sign-in tab ends, one question per folder at a time, never on a timer.
- Codex keeps `--no-daemon`.
- Copy follows the Voice section of `DESIGN.md`, no colons in prose, and every part follows its Components section, light and dark.
- `profiles.json` and `project-profiles.json` follow the State rules of `ARCHITECTURE.md`, strict, versioned, a bad file set aside, a newer one never written.

## Review Focus

1. A shell or settings file that already sets `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GH_CONFIG_DIR` or `GIT_CONFIG_COUNT`. The profile's value wins, the user's other `GIT_CONFIG_*` entries survive, and your setup keeps the user's value. Test in Task 3.
2. Your setup's own `settings.json` holding `apiKeyHelper`, `forceLoginOrgUUID`, `forceLoginMethod` or a sign-in key under `env`, or being unreadable JSON. None reaches the profile, and an unreadable one is skipped with a sentence, never copied raw. Test in Task 4.
3. A chosen folder that is your setup's own folder, a link to it, or inside a project. The first two are refused with a sentence, since passing it explicitly can look signed out. Test in Task 2.
4. `claude auth status` or `codex` printing unexpected or oversized output, or hanging. Status reads Unknown, nothing throws, the page still renders. Test in Task 5.
5. A project removed, or a profile removed while its projects have sessions open. The project's entry is forgotten, projects fall back to your setup, open sessions keep running until restarted. Test in Task 2 and Task 8.

---

### Task 1: Contract and shared model

**Files:**
- Create: `src/shared/profiles.ts`
- Modify: `src/shared/bridge-contract.ts`, `src/main/bridge/registry.test.ts`, `src/main/main.ts` (stub handlers only, real ones land in later tasks)

**Interfaces:**
- Produces, in `src/shared/profiles.ts`:
  - `profileLimits = { profiles: 10, nameChars: 40, commitNameChars: 100, emailChars: 254, folderChars: 4096 }`
  - `profileTools = ["claude", "codex", "gh"] as const`, `type ProfileTool`
  - `signInVariables: Readonly<Record<ProfileTool, readonly string[]>>` and `commitVariables: readonly string[]`, the exact lists of Global Constraints
- Produces, in the contract:
  - `profileView = { id: uuid, name, hue: enum(projectHues), parts: { claude: folder | null, codex: folder | null, gh: folder | null }, commits: { name, email } | null }`, `folder` a string up to `folderChars`
  - `partChoice = enum(["same", "own"])`
  - `accountStatus` discriminated on `state`: `same`, `signed-in { account: string | null, detail: string | null, folder }`, `signed-out { folder }`, `missing`, `unknown { folder | null }`, every string bounded
  - Requests:
    - `profiles.list {}` → `{ profiles: profileView[], used: { projectId, profileId }[], notice: string | null }`
    - `profiles.save { id: uuid | null, name, hue, parts: Record<ProfileTool, { choice: partChoice, copy: boolean }>, commits: { name, email } | null }` → `{ profile: profileView, skipped: string[] }`, `skipped` naming files the copy left out, up to 20 short names
    - `profiles.remove { id }` → `{}`
    - `profiles.choose-folder { id, tool }` → `{ outcome: "canceled" } | { outcome: "chosen", profile: profileView }`
    - `profiles.status { id: uuid | null }` → `{ claude, codex, gh: accountStatus, commits: { name, email } | null }`, `null` id for your setup
    - `profiles.environment { id }` → `{ set: [name, value][], removed: string[] }`, at most 16 each
    - `profiles.use { projectId, profileId: uuid | null }` → `{}`
  - `terminal.start` gains `{ id, program: "sign-in", profile: uuid, tool: enum(profileTools), cols, rows }`

- [ ] **Step 1:** Add the schemas and the entries. In `registry.test.ts` add the seven spies and an `invalid-request` case for `profiles.save` with a 41-character name, an eleventh-profile-shaped payload with an unknown key, and `terminal.start` `sign-in` carrying a `workspace` key.
- [ ] **Step 2:** Run `npx vitest run src/main/bridge/registry.test.ts`. It fails on the missing handlers, then passes once `main.ts` maps each channel to a stub that throws `BridgeFailure("failed", "Profiles are not ready yet.")`.
- [ ] **Step 3:** `npm run typecheck`, then commit `feat(profiles): add the profiles contract`.

### Task 2: Profile store

**Files:**
- Create: `src/main/profiles/profile-store.ts`, `src/main/profiles/profile-store.test.ts`
- Modify: `src/main/main.ts` (create the store, pass `forgetProject` into `createProjects` beside `forgetLook`)

**Interfaces:**
- Consumes: `readJsonFile`, `createJsonWriter` from `src/main/state/json-file.ts`, `ProjectStore` from `src/main/projects/project-list.ts`, as `createLooks` does.
- Produces: `createProfileStore({ home, store, chooseFolder, window, yourFolders }): ProfileStore` where
  - `yourFolders: () => Promise<{ claude: string; codex: string; gh: string }>`, your setup's folders after links are resolved (Task 5 provides it)
  - `ProfileStore = { list(): Promise<StoredProfiles>; profile(id): Promise<StoredProfile>; profileOf(projectId): Promise<StoredProfile | undefined>; save(draft): Promise<{ profile: StoredProfile; made: ProfileTool[] }>; remove(id): Promise<void>; chooseFolder(id, tool): Promise<StoredProfile | undefined>; use(projectId, profileId | null): Promise<void>; forgetProject(projectId): Promise<void>; flush(): Promise<void> }`
  - `StoredProfile = { id, name, hue, parts: Record<ProfileTool, string | null>, commits: { name, email } | null }`

- [ ] **Step 1: Tests**, in `profile-store.test.ts` on a temp home:
  - `saves a profile and reads it back after a restart`
  - `makes each own folder in profiles/<id>/<tool> with mode 0700 and stores its real path` (skip the mode on Windows)
  - `keeps an own folder when the part stays own`, and `forgets the folder when the part goes back to same but leaves it on disk`
  - `refuses an eleventh profile`, `refuses a name another profile has in other case`
  - `refuses a chosen folder that is your setup's, or links to it` with the sentence "That's your setup's own folder. Choose Same as your setup instead."
  - `use and profileOf round trip, and use(null) removes the entry`
  - `remove moves its projects back to your setup and keeps its folders`
  - `forgetProject drops the project's entry`
  - `a corrupt profiles.json is set aside and every project reads as your setup`, `a newer version is never written and save is refused with a sentence`
- [ ] **Step 2:** Run `npx vitest run src/main/profiles/profile-store.test.ts`. Expected FAIL, module missing.
- [ ] **Step 3:** Implement. Two files, `profiles.json` `{ version: 1, profiles }` and `project-profiles.json` `{ version: 1, used: [{ projectId, profileId }] }`, each with its own writer and a queue as `createLooks` has. `use` checks the project and the profile exist. `chooseFolder` opens the folder dialog with `createDirectory` allowed, resolves links with `realpath`, refuses your setup's folders, saves at once and returns the profile, or `undefined` on cancel. A second dialog while one is open is refused, as `looks.choose-image` does.
- [ ] **Step 4:** Run the tests. Expected PASS.
- [ ] **Step 5:** Commit `feat(profiles): keep profiles and the profile each project uses`.

### Task 3: Environment overlay, applied everywhere a project starts a tool

**Files:**
- Create: `src/main/profiles/profile-environment.ts`, `src/main/profiles/profile-environment.test.ts`
- Modify: `src/main/platform/tools.ts` (`runTool` takes `overlay?: Overlay`), `src/main/terminal/terminal-sessions.ts` (`launch`), `src/main/pull-request/pull-request-reads.ts` (`runGh`), `src/main/workspaces/create-steps.ts` (the `fetch`), `src/main/main.ts` (pass `overlayOf` into those three)

**Interfaces:**
- Produces:
  - `type Overlay = { set: Readonly<Record<string, string>>; remove: readonly string[]; gitConfig: readonly (readonly [string, string])[] }`
  - `profileOverlay(profile: StoredProfile | undefined, gh: string | undefined): Overlay`, `gh` the resolved `gh` path for the credential helper. `undefined` profile gives the empty overlay.
  - `applyOverlay(env: Record<string, string>, overlay: Overlay, platform = process.platform): Record<string, string>`
  - `overlayOf(projectId: string): Promise<Overlay>` in `main.ts`, from `store.profileOf` and `resolveTool("gh")`
- Own GitHub adds two `gitConfig` entries, `credential.https://github.com.helper` set to `""`, which clears the list, then to `!"<gh path>" auth git-credential`, with the path quoted for the shell git uses. Own commits add `user.name` and `user.email`.
- `applyOverlay` appends `gitConfig` after any `GIT_CONFIG_COUNT` entries already in `env`, so `runTool`'s own `core.fsmonitor` entry and the user's keep their places.

- [ ] **Step 1: Tests**
  - `your setup returns the environment unchanged`, deep-equal to the input
  - `own Claude Code sets CLAUDE_CONFIG_DIR and removes its three sign-in variables`, and the same for Codex and GitHub with their lists
  - `own parts override a CLAUDE_CONFIG_DIR, CODEX_HOME or GH_CONFIG_DIR the shell already set`
  - `own commits set user.name and user.email and remove the four GIT_AUTHOR and GIT_COMMITTER variables`
  - `git config entries append after existing GIT_CONFIG_COUNT entries`, with a user env holding count 2
  - `on win32 removal ignores case`, `gh_token` removed
  - `the credential helper quotes a gh path with spaces`
- [ ] **Step 2:** Run, expected FAIL.
- [ ] **Step 3:** Implement the two pure functions.
- [ ] **Step 4:** Wire them:
  - `launch` in `terminal-sessions.ts` builds `env` as `applyOverlay(claudeEnvironment(await childEnvironment()), await overlayOf(session.workspace.projectId))` for every program, the shell included, and keeps the overlay on the `Session` so a sign-in tab and the status read use the same one.
  - `runTool` applies `options.overlay` after `toolEnvironment`, so `gh`'s steering keys are still dropped and the profile still wins.
  - `runGh` and the workspace `fetch` pass the overlay of the project they read.
  - Add to `terminal-sessions.test.ts` `a session in a profile project starts with the overlay` and `a session on your setup starts with today's environment`.
- [ ] **Step 5:** Run `npx vitest run src/main/profiles src/main/terminal src/main/pull-request src/main/workspaces src/main/platform`. Expected PASS.
- [ ] **Step 6:** Commit `feat(profiles): start a project's tools with its profile`.

### Task 4: Start with your setup's settings

**Files:**
- Create: `src/main/profiles/profile-copy.ts`, `src/main/profiles/profile-copy.test.ts`
- Modify: `src/main/profiles/profile-store.ts` (`save` calls it for each part that just became own with `copy: true`)

**Interfaces:**
- Produces: `copyYourSetup(tool: ProfileTool, from: YourSources, to: string): Promise<{ skipped: string[] }>` where `YourSources = { folder: string; claudeJson: string | null }`, `claudeJson` being `~/.claude.json`, or `.claude.json` inside `CLAUDE_CONFIG_DIR` when the user sets it.
- Lists, exactly:
  - Claude Code: `settings.json`, `CLAUDE.md`, `rules`, `skills`, `agents`, `commands`, `output-styles`, `plugins`, `keybindings.json`, and `{ "mcpServers": … }` from `.claude.json` into `<to>/.claude.json`
  - Codex: `config.toml`, `AGENTS.md`, `prompts`, `skills`
  - GitHub: `config.yml`
- `settings.json` is parsed and written back without `apiKeyHelper`, `forceLoginMethod`, `forceLoginOrgUUID`, `awsAuthRefresh`, `awsCredentialExport`, `gcpAuthRefresh` and without these keys under `env`, the Claude Code sign-in variables plus `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`. Unparseable, it is skipped and named in `skipped`.
- `config.toml` is copied line by line without top-level `forced_login_method` and `forced_chatgpt_workspace_id`, the lines before its first `[table]` header.
- Folders copy with `cp` recursive, links kept as links, nothing followed outside, files mode `0600`. Anything missing is simply not copied.

- [ ] **Step 1: Tests** on a sample folder holding every listed entry plus `.credentials.json`, `auth.json`, `hosts.yml`, `history.jsonl`, `projects/`, `sessions/`:
  - `copies exactly the listed entries`, asserting the target's file list
  - `never copies a login, history or conversations`
  - `drops apiKeyHelper, force login keys and sign-in env keys from settings.json and keeps the rest`
  - `keeps only mcpServers from .claude.json`
  - `skips an unreadable settings.json and names it`
  - `drops Codex's forced login lines and keeps the rest of config.toml`
- [ ] **Step 2:** Run, expected FAIL. **Step 3:** Implement. **Step 4:** Run, expected PASS.
- [ ] **Step 5:** Commit `feat(profiles): start a profile with your setup's settings`.

### Task 5: Who is signed in

**Files:**
- Create: `src/main/profiles/profile-status.ts`, `src/main/profiles/profile-status.test.ts`
- Modify: `src/main/tools/gh-auth.ts` only if it needs exporting, `src/main/main.ts` (the real `profiles.status` and `yourFolders`)

**Interfaces:**
- Produces:
  - `parseClaudeStatus(run: ToolRun): AccountStatus`, from the JSON of `claude auth status`. Exit 1 or `loggedIn: false` is signed out. `email` is the account, `orgName` or `subscriptionType` the detail, both optional, and `configDirectory` the folder.
  - `parseCodexLogin(run: ToolRun): "signed-in" | "signed-out"` from `codex login status`, exit code first.
  - `readCodexAccount(env): Promise<{ email: string; plan: string | null } | undefined>`, `codex app-server` over stdio with `initialize`, `initialized` and `account/read { refreshToken: false }`, 10 seconds at most, any failure is `undefined`.
  - `createStatusReader(): { read(id: string | null, overlay: Overlay): Promise<StatusAnswer> }`, one question per folder at a time, a second ask for the same folder joins the one in flight.
  - `yourFolders()`, `CLAUDE_CONFIG_DIR` or `~/.claude`, `CODEX_HOME` or `~/.codex`, `GH_CONFIG_DIR` or gh's default, from the user's environment, links resolved.
- Every read runs with `applyOverlay` of the profile and a 20 second limit. Output over 64 KB, a hang or a parse failure is `unknown`. A missing tool is `missing`. A part that is Same as your setup answers `same`.

- [ ] **Step 1: Tests**
  - `claude signed in with email and organisation`, `claude signed in with an API key and no email` gives account `null` and detail `API key`
  - `claude exit 1 is signed out`, `claude garbage is unknown`, `claude output over the limit is unknown`
  - `codex exit 0 is signed in and exit 1 signed out`
  - `two reads of one folder at once run the tool once`
  - `a same part answers same without running anything`
- [ ] **Step 2:** Run, FAIL. **Step 3:** Implement. **Step 4:** Run, PASS.
- [ ] **Step 5:** Commit `feat(profiles): ask each tool who is signed in`.

### Task 6: Sign in from the profile page

**Files:**
- Modify: `src/main/terminal/terminal-sessions.ts` (a `sign-in` program), `src/main/terminal/terminal-sessions.test.ts`
- Create: `src/renderer/profiles/sign-in-terminal.tsx`
- Modify: `src/renderer/terminal/terminal-view.tsx` only to share its xterm setup if the sign-in view needs it

**Interfaces:**
- Consumes: `terminal.start` `sign-in` from Task 1, `profileOverlay` from Task 3.
- A sign-in session has no workspace. It runs `claude auth login`, `codex login` or `gh auth login --hostname github.com --web --git-protocol https`, resolved with `resolveTool`, in the profile's own folder for that tool as its working folder, with the profile's overlay. It never counts in `sessionsInside`, `last`, notices, Inbox or Agents, sends no status and is refused when the profile's part is Same as your setup.
- `SignInTerminal({ profileId, tool, onDone })` draws the terminal inline under the tool's row, 12 rows tall, with a Close button, and calls `onDone` when it exits, which asks `profiles.status` again.

- [ ] **Step 1: Tests**, `a sign-in starts the tool's login in the profile folder with its overlay`, `a sign-in for a same part is refused`, `a sign-in never reaches the needing list`.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Implement. **Step 4:** Run, PASS.
- [ ] **Step 5:** Commit `feat(profiles): sign in to a profile in its own terminal`.

### Task 7: Settings › Profiles and the profile page

**Files:**
- Create: `src/renderer/profiles/profiles-section.tsx`, `src/renderer/profiles/profile-page.tsx`, `src/renderer/profiles/use-profiles.tsx` (a `ProfilesProvider` with `profiles`, `used`, `profileOf(projectId)`, `refresh()`)
- Modify: `src/renderer/settings/settings-page.tsx` (a Profiles section after Agents), `src/renderer/window/app-window.tsx` (the provider and the page), `src/renderer/commands/command-registry.ts` (`profiles.new`)

**Interfaces:**
- Consumes: every `profiles.*` request, `SignInTerminal`.
- Section, as `example.html` sections 2 and 3 show:
  - Your setup first, unnamed and unmarked, titled "Your setup", with each tool's account, folder and status from `profiles.status { id: null }`.
  - Each profile with its mark, its project count, Edit, and per tool its account and folder, or "Same as your setup".
  - New profile, a primary button, disabled at 10 with the tooltip "Satellite keeps up to 10 profiles."
- The page, a full page through `Page`, never a dialog:
  - Name with `Input`, hue with the seven project hues.
  - Per tool a `Segmented` of "Same as your setup" and "Own account". Own shows "Start with your setup's settings", ticked for a new own part, with the copy line of the mock, then Choose folder…, and Sign in once saved.
  - Commits a `Segmented` of "Same as your setup" and "Own name and email" with two inputs.
  - "What a session in this profile gets", the `profiles.environment` answer in Geist Mono, set lines then removed names in `sigfg`.
  - Save, Cancel and, for a saved profile, Remove profile, `danger`, after a `Dialog` that names the projects that go back to your setup.
- The profile mark is a new `ProfileMark` in `src/renderer/ui/profile-mark.tsx`, the profile's first letter on its hue in a 14px tile inside an 18px chip with the name, built on `data-hue` as `ProjectTile` is. Add it to the Interface parts list of skill `satellite-stack`.

- [ ] **Step 1:** Build the section and the page against a scenario `profiles` in `verify/scenarios/profiles/` with two profiles, one own Claude Code part and stand-ins.
- [ ] **Step 2:** `npm run --silent verify -- profiles` with steps that open Settings › Profiles, New profile and Edit, screenshots in light and dark. Compare with `.superpowers/profiles/example.html` sections 2 and 3.
- [ ] **Step 3:** Commit `feat(profiles): add Settings, Profiles and the profile page`.

### Task 8: Project settings, the mark and switching

**Files:**
- Modify: `src/renderer/projects/project-settings.tsx` (a Profile section after About, before Remove this project), `src/renderer/projects/sidebar.tsx` (`ProfileMark` on a project row), `src/renderer/sessions/agents-page.tsx` (the mark on a row and the Agents filter's project rows), `src/renderer/sessions/use-sessions.ts` (`restartProject(projectId)`), `src/main/sessions/last-sessions.ts` (`forgetProject(projectId)`), `src/main/main.ts` (the real `profiles.use`)

**Interfaces:**
- Consumes: `ProfilesProvider`, `profiles.use`, `profiles.status`, `restart` in `use-sessions.ts`.
- The Profile section renders only while at least one profile exists. A `Select` of "Your setup" and each profile, then each tool's account, folder and status, and "Edit <name> in Settings" as a link to the profile page.
- The mark shows on a project row only when that project uses a profile.
- Picking another profile with sessions open in the project opens a `Dialog`, title "Switch <project> to <profile or your setup>?", body "<n> sessions are running as <old>. They restart with <new>, <account>, and start new conversations, since a conversation stays with the account it ran in.", buttons Switch and restart and Cancel. With none open it switches at once. Saving an edit that changes an own part or commits of a profile in use asks the same for every project using it.
- `profiles.use` saves, then calls `last.forgetProject` for the project, then the page calls `restartProject`, which restarts every tab of the project, the Terminal tab included.

- [ ] **Step 1: Tests**, `forgetProject removes every saved session of that project and no other` in `last-sessions.test.ts`.
- [ ] **Step 2:** Run, FAIL, implement, PASS.
- [ ] **Step 3:** Scenario steps for Project settings with and without profiles, the sidebar with a marked and an unmarked project, and the switch dialog, light and dark.
- [ ] **Step 4:** Commit `feat(profiles): pick a project's profile and switch with one question`.

### Task 9: Stand-ins and the profiles journey

**Files:**
- Modify: `verify/stand-ins/claude.ts` (`auth status` prints JSON from `STAND_IN_CLAUDE_ACCOUNT`, keyed by `CLAUDE_CONFIG_DIR`, and `auth login`), `verify/stand-ins/codex.ts` (`login status`, `login`), `verify/stand-ins/gh.ts` (`auth status` per `GH_CONFIG_DIR`), each logging the profile variables it received and never their values beyond paths
- Create: `verify/journeys/profiles.ts`

**Interfaces:**
- The journey, on a fresh home:
  - With no profile, the sidebar shows no mark and Project settings has no Profile section.
  - Creates Work with own Claude Code. Sign in runs the stand-in login. The page then shows the stand-in's account.
  - Sets the project to Work. Starts Claude Code, Codex, a custom agent and the Terminal tab, and asserts from the stand-in log that only Claude Code's part got `CLAUDE_CONFIG_DIR` and the three variables were gone, with `ANTHROPIC_API_KEY` set in the launch environment.
  - Reads Ready and asserts `gh` ran without `GH_CONFIG_DIR` set by Satellite, since GitHub is Same as your setup. Makes GitHub own and asserts it then ran with it.
  - Switches the project back with a session open, confirms, and asserts the tab restarted on your setup.
- Add `profiles` to the journeys that run on `main`, not to the smoke set.

- [ ] **Step 1:** Write the journey. **Step 2:** `npm run build && npm run journeys -- profiles`, expected all steps pass. **Step 3:** Commit `test(profiles): prove profiles in the real app`.

### Task 10: Docs, then the spec is Done

**Files:**
- Modify: `SATELLITE.md` (principle 5 names the one-time copy, a Profiles paragraph in what Satellite does, the Decisions rows of the spec that shape the product), `ARCHITECTURE.md` (seven Bridge rows and the `sign-in` start, the two state files, the Sessions environment rule, the folder layout for `src/main/profiles/` and `src/renderer/profiles/`, the `gh` environment sentence), `DESIGN.md` (the profile mark in Components), `README.md` only if it describes sign-in, `specs/019-profiles/spec.md` (Status Done, acceptance ticked with proof), `specs/README.md`, `.claude/skills/satellite-stack/SKILL.md` (ProfileMark, the overlay rule for any new tool start), delete this `plan.md`

- [ ] **Step 1:** Update every doc above and anything `git grep -n "sign-in\|CLAUDE_CONFIG_DIR\|GH_CONFIG_DIR"` shows the change made wrong.
- [ ] **Step 2:** `./scripts/check`, expected green, last lines quoted in the pull request.
- [ ] **Step 3:** Commit `docs(profiles): describe profiles`, then the independent review, `/code-review high` and `/security-review`, since this spawns tools and sets their environment.
