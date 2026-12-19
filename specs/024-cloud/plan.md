# 024 Cloud plan

Each step is its own pull request, proven before it is pushed. Until a copy can be made, Settings, Cloud shows only with `SATELLITE_CLOUD=1`, so `main` stays ready to release.

## 1. Core

- **Client, `spec/024-cloud-client`.** `src/cloud/cloud-client.ts`, `cloud-copy.ts` and `network.ts`, one client over a passed in transport that only ever names Satellite's own sandboxes. Proof, `cloud-client.test.ts` and a run against a real account.
- **Script, `spec/024-cloud-kit`.** `src/cloud/kit/`, one Node script bundled by `scripts/cloud-kit-build.ts` that runs inside a copy. It prepares the repository, holds sessions in `tmux`, reads hook events, reports, and answers Changes, Files, Processes and pull request with Satellite's own readers. Proof, unit tests and a run in a real sandbox.

## 2. Settings, Cloud

- **Vercel.** `vercel` as a tool, its login, team, members, plan, project and protection, and the cards. Proof, a scenario with a stand-in `vercel`.
- **Agents.** The base sandbox, what is installed there and its terminal.
- **Web app.** The first deployment with the renewal function, and the check that it is protected.

## 3. In the window

- **Copies.** Add a cloud copy with its steps, then its terminals and the resume after a wake.
- **Sidebar and page.** The tucked card, the states, the menu, the Cloud panel and the header chip, light and dark.
- **Panels and Inbox.** Changes, Files, Processes, pull request, statuses and notifications.
- **The rest.** A copy's settings, the deletion warning, cloud only projects, Clone to this Mac and the cloud Deck, then the `cloud` journey.

## 4. The web app

- The bridge in the browser and its functions, then the wide layout, terminals, the medium and phone layouts, management on a phone, and install and update. Proof, browser tests at three widths.

## 5. Finish

- An independent security review of the whole feature, its fixes, every doc true, spec Done and this plan deleted.
