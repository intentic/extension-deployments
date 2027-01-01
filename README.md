# intentic-deployments

Installs as **`intentic.deployments`**, from the registry (Extensions → Browse) or by repository URL at a commit. A
first-party intentic extension that is LISTED rather than baked into the sandbox: a sandbox is itself without it,
so it arrives only where someone reaches for it. Moved out of the monorepo at `intentic/intentic@41f72ba4aae6`
(`_extensions/deployments` there; this repository is where it lives now).

What is actually running on the servers you own: read from a Komodo you already operate, or straight from a computer
you paired with Intentic, with no Komodo at all; and the deployments this extension runs there, the stacks your
repositories declare in `.intentic/stacks.json`. They were called managed environments until 2026-12-20, a word the
sandbox's own Environment (its image and tools) already had; the tool names and the code keep `environment`.

## Responsibilities

- Show the estate down to each service, with its container, ports, restart policy and times where the computer
  reports them. Read memory and disk usage on a computer, and the service states a Komodo supplies.
- Inspect one stack on a computer. Read its running services' resource use, the compose files and the names set in
  their `.env`, browse a service's files and see which ones the container changed against its image.
- Say whose a stack is where another sandbox deployed it, the only one that may drive it: its row wears that sandbox's
  logo with the stack's own state on the corner. The backend passes on the address the computer recorded; the editor's kit
  (`SandboxMark`) finds the name and logo in the reader's account, and draws an initial or a plain glyph where there is none.
- Join a running thing back to the repository it was built from.
- Notice incidents, keep their opening and recovery times, carry them to the rail as a badge, and carry that same badge on
  through the index and a computer's heading to the stack it is about.
- List a managed stack that is down, or whose last deploy went wrong, in the Inbox (host 2.103.0 on), with the board's own Fix.
- Act on what is running: deploy, restart, start, stop, pull-and-deploy, and start an agent to fix a broken one. That
  agent runs as the **Deployment fixes** job the manifest declares (`contributes.modelRoles`, `deployment-fix`,
  suggested High), which the owner puts on a rung of the model ladder in Sandbox ▸ Agent ▸ Jobs; the sandbox's own table held it
  until 2026-11-26, under the same id. It starts through the sandbox's own desk (`api.problems`, extension API 2.92,
  which `engines` asks for), as whoever pressed: a model picked on the button's caret applies, one stack has one agent at
  a time, and a press after one that ended carries on with it or starts over.
- Run a sandbox from a host folder: point a Komodo stack at a folder already on one of its servers (what
  `ic sandbox compose <slug> --out <dir>` writes there), with `files_on_host` and `run_directory`, created by
  name (default `intentic-<slug>`), then deployed. Running the same folder again redeploys its stack; a name another
  stack already uses (git-backed, defined in Komodo, or another folder's) is refused rather than repointed.
- Read and drive the compose stacks on a paired computer (a device card) through the daemon's device-stack routes, each
  naming the folder its compose project runs from (a repository's own dev stack reads apart from a deploy). The
  computer's Intentic sandboxes are never stacks on it (Devices drives them), but the line its name heads counts them,
  named on hover, read from the daemon's device list, with the way to Devices. A workspace
  repository deploys there too: its committed HEAD is packed in the sandbox, carried over the device link and
  started with `docker compose up -d --build`. A `.env` beside the stack on the computer is never sent or overwritten;
  "Set up its .env with the agent" starts a turn that fills it from stored secrets, through the secret gates a turn has.
- Own the deployments, policy and all: the compose stacks a repository declares in `.intentic/stacks.json`
  (this extension owns that format). Its backend's DEPLOYS ENGINE reads the manifests with git, queues one deploy per
  stack at a time (a newer one replaces the one waiting), keeps the records and their history (50 per stack) in its
  state directory, recovers them on a restart, rolls a failed deploy back to the last good one with its images pinned,
  rolls back and promotes on request, and deploys by itself: on a CI job or run passing (the daemon's CI feed), on newer
  images behind a stack's tags, after another stack (`after`), and when a secret it runs with changed. A monitor reads
  each stack's state every minute and its server's disk and memory every five. Each deploy is reported to its forge.
- Show and drive them on a computer's board: each stack it runs, its state, the commit it runs and since when, a deploy
  under way, the last outcome and its error, its triggers in words, secrets not granted yet (the owner grants, and
  revokes, them here), secrets changed since it deployed, and what stops it deploying; Deploy, Roll back, Promote and
  its history.
- Follow deploys across the workspace, who asked for each and how far each stage is behind its predecessor, from the
  repository's HEAD through the stacks that follow one another.
- Supply the `deploys` listener events (`contributes.listener`): `deploy_succeeded`, `deploy_failed`,
  `deploy_rolled_back`, `deploy_refused`, `stack_unhealthy`, `stack_recovered`, `secrets_changed`, `host_low_disk` and
  `host_low_memory`, dispatched from the backend, so the owner's automations hear deploys as they hear CI.
- Give the agent a `deployments` tool server: `environments`, `deploy_environment`, `rollback_environment`,
  `promote_environment` and `environment_history` for the deployments, and `deploy_targets`, `device_stacks` and
  `deploy_to_device` for a repository without a stacks manifest, so a fix turn can redeploy its own fix.
- Offer two automations on those `deploys` events, neither of which deploys: "Investigate a failed deploy or an
  unhealthy stack" and "Low disk or memory on a server". CI deploys by itself through a manifest's `ci` trigger, with no
  model, so there is no "redeploy on green" template.
- Talk to Komodo itself: the extension ships its own backend, and the daemon core carries no Komodo feature.
- Own the Komodo connection: the `komodo` card on the Capabilities page, its agent skill and the deployment-alert
  automation template all come from this manifest, so connecting Komodo and getting this view are one install.

## Key files

- [src/contract.ts](src/contract.ts): the extension's OWN wire shapes, imported by both halves so their wire
  cannot drift; zod only, so the web bundle never pulls the route table in.
- [src/deploysWire.ts](src/deploysWire.ts): the managed-environment wire: the board's records and environments, and the
  daemon's primitives the engine stands on (managed deploy, host stats, stack grants, the CI feed and runs, forge
  reports, secret marks, listener dispatch), mirrored because the published sandbox contract predates them, loose so a
  newer daemon's fields never drop a read; and how a refusal reads: a bare 404 is a sandbox from before managed deploys.
- [src/server/engine/](src/server/engine/): the deploys engine.
  [manifest.ts](src/server/engine/manifest.ts) the stacks manifest's schema and the `{{deploy:…}}` facts filled here;
  [git.ts](src/server/engine/git.ts) manifests off a commit, HEAD, a missing commit fetched, ancestry and commit counts;
  [records.ts](src/server/engine/records.ts) the durable records and activity across stacks; [engine.ts](src/server/engine/engine.ts) and
  [lanes.ts](src/server/engine/lanes.ts) the queue, the lanes, rollback, promotion and restart recovery;
  [run.ts](src/server/engine/run.ts) one attempt (device, grant, owner, then `deploy-managed`);
  [operations.ts](src/server/engine/operations.ts) a deploy handed to the computer whole, and the switch that turns it off;
  [daemon.ts](src/server/engine/daemon.ts) the client for the primitives and how `deploy-managed`'s status reads;
  [environments.ts](src/server/engine/environments.ts) the board's read and [pipelines.ts](src/server/engine/pipelines.ts)
  those same environments in promotion order; [watch.ts](src/server/engine/watch.ts) the
  minute's pass over [triggers.ts](src/server/engine/triggers.ts), [ci-feed.ts](src/server/engine/ci-feed.ts),
  [registry.ts](src/server/engine/registry.ts), [monitor.ts](src/server/engine/monitor.ts),
  [rotation.ts](src/server/engine/rotation.ts) and [forge.ts](src/server/engine/forge.ts);
  [events.ts](src/server/engine/events.ts) the `deploys` events; [index.ts](src/server/engine/index.ts) how the
  backend composes it. [engine.testing.ts](src/server/engine/engine.testing.ts) is a fake of the daemon's routes the
  suites run it against, and [operations.testing.ts](src/server/engine/operations.testing.ts) a computer behind it that
  carries deploys out by itself.
- [src/environments.ts](src/environments.ts): managed environments in the board's words, pure and tested: triggers in
  words, a record's origin and end, the row's state, and how a computer's board gives way to the environments on it.
- [src/useEnvironments.ts](src/useEnvironments.ts): the managed environments' read, their presses (to the backend; a
  grant or revoke to the daemon as the person) and one stack's history.
- [src/server/server.ts](src/server/server.ts): the backend half (`activateServer`), built to `dist/server.js`
  (`pnpm build`) and run by the daemon's backend host. Reads the Komodo credential through the daemon's
  connection route, puts agents on stacks through `api.problems` and runs the deploys engine: every daemon route it calls is
  declared in `permissions.daemon`. The daemon serves a connection only to the extension that contributes its card,
  which is why the card lives here.
- [skills/komodo/SKILL.md](skills/komodo/SKILL.md): the agent's Komodo skill, mounted with the `komodo` card.
- [src/server/komodo-client.ts](src/server/komodo-client.ts): the Komodo Core API behind one client shape.
- [src/server/komodo-host-stack.ts](src/server/komodo-host-stack.ts): "Run a sandbox from a host folder", the
  stack it writes and the create-or-update-then-deploy order; [src/HostStackDialog.vue](src/HostStackDialog.vue) asks for it.
- [src/server/komodo-overview.ts](src/server/komodo-overview.ts): Komodo's vocabulary → the view's, pure and tested.
- [src/server/komodo-repos.ts](src/server/komodo-repos.ts): which workspace repo belongs to which stack.
- [src/server/board-agents.ts](src/server/board-agents.ts): the agents both boards put on a stack, one per stack and kind,
  through the sandbox's desk; who is on a stack now is read off the sandbox's roster, never kept. A fix starts with the
  log lines the reader picked, fenced, with the usual log tail after the brief.
- [src/server/komodo-store.ts](src/server/komodo-store.ts): seen-timestamps and repo→stack links for both kinds of
  board, keyed by connection, in `komodo.json` of the extension's own state (`api.document`); a file this version cannot
  read is left as it is, and a change to it refused.
- [src/server/device-board.ts](src/server/device-board.ts): the device board's backend, answering in the Komodo board's
  shapes; [src/server/device-daemon.ts](src/server/device-daemon.ts) is its client for the daemon's
  `/system/devices/{id}/stacks…` and `host-stats` routes, including the five reads inside a stack.
  [src/server/stack-lists.ts](src/server/stack-lists.ts) keeps each computer's last stack list, so the rail badge takes
  the one the monitor just read; what the badge shows is two minutes old at most.
- [src/server/native-overview.ts](src/server/native-overview.ts): compose stacks → the board's rows, and the alert log a
  computer doesn't keep, built from the state moves the backend sees; pure and tested. Its memory is
  [src/server/native-store.ts](src/server/native-store.ts) (`native.json` beside `komodo.json`).
- [src/server/device-operations.ts](src/server/device-operations.ts): what a device board started and how it ended.
- [src/server/tools.ts](src/server/tools.ts): the agent's `deployments` tools.
- [src/DeploymentsView.vue](src/DeploymentsView.vue): the view, composed. [src/estate.ts](src/estate.ts) is its
  arithmetic, pure and tested: every computer with its stacks, an environment in place of the raw stack it manages, a
  stopped sibling beside running ones read as trouble, what is wrong in words with the reason it was given, what needs
  somebody (a computer that cannot be read and a disk past 90% count too), what is new since the reader last looked and
  which part of the page wears it, what a scope or a search shows, and what the URL names. [src/changes.ts](src/changes.ts) is the list of changes: newest first, a run of
  the same thing on one stack told once, who did it, and where the reader last looked.
  [src/room.ts](src/room.ts) is the room a computer has left: memory, disk and a Komodo's CPU as what is free, and when that
  is worth noticing. [src/images.ts](src/images.ts) reads an image's reference as a person would ("PostgreSQL 18.6", never its
  digest) and knows the products worth a logo; [src/stackWords.ts](src/stackWords.ts) is what a stack's row says from that: its
  mark, its one line and the moment at its end. Both are pure and tested.
  [src/useEstate.ts](src/useEstate.ts) reads every board at once and the stack inspector's five reads.
- [src/board/](src/board/): what the view is drawn with. [EstateRail](src/board/EstateRail.vue) is the index beside the
  page, a picker on a phone, and holds places only; which of a place's stacks are listed is the
  [StateFilter](src/board/StateFilter.vue) over the list.
  [BadgeChip](src/board/BadgeChip.vue) is the rail's chip on the page. A
  [MachineGroup](src/board/MachineGroup.vue) per computer heads its rows with that room [in a line](src/board/RoomLine.vue),
  or, on the computer's own page, [as figures](src/board/MachineHead.vue). A [StackRow](src/board/StackRow.vue) per stack is
  its [face](src/board/StackFace.vue) with its [state](src/board/StateMark.vue) on the corner, its name over what is wrong or
  else what it is, its services as [a line of marks](src/board/ServiceStrip.vue), and [since when](src/board/SinceLine.vue).
  [marks.ts](src/board/marks.ts) says which state a stack or a computer wears, [serviceLook.ts](src/board/serviceLook.ts) a
  service's. [ChangeFeed](src/board/ChangeFeed.vue) is what changed; [Pipelines](src/board/Pipelines.vue) is one repository's
  newest commit and the stages it travels through, top to bottom, with Promote on the stage it would change.
- [src/inspector/](src/inspector/): one stack, opened. [StackInspector](src/inspector/StackInspector.vue) holds its
  step, its facts and its [services](src/inspector/ServicesTable.vue) with live figures and a shell each, over four
  tabs: [Logs](src/inspector/LogsTab.vue) (lines picked for the agent, [logLines.ts](src/inspector/logLines.ts)),
  [Files](src/inspector/FilesTab.vue), [Config](src/inspector/ConfigTab.vue) and [History](src/inspector/HistoryTab.vue).
  A new thing to see inside a stack is a new tab here, never something more on the list.
- [src/DeployDialog.vue](src/DeployDialog.vue): deploying a repo to a computer, both picked in it.
- [src/overviewQuery.ts](src/overviewQuery.ts): the one cache key the view and the rail badge both read a board by.
- [src/presses.ts](src/presses.ts): the board's presses as the sandbox's operations (`api.operations`), so a stack stays
  busy, and its refusal stays said, after the reader leaves and comes back, and in another window.
- [src/launchAgent.ts](src/launchAgent.ts): the two presses that put an agent on a stack, behind the agents board's
  launch card.
- [src/incidents.ts](src/incidents.ts): what counts as an incident rather than as noise.
- [src/badge.ts](src/badge.ts): the one badge the tile, the index and the headings wear, each for its part.
  [src/attention.ts](src/attention.ts) feeds the tile and keeps when the reader last looked, over a visit.
- [src/stateVisual.ts](src/stateVisual.ts): one mapping from a state to how it reads, so nothing invents its own colour.
- [src/extension.ts](src/extension.ts): activation, and why it is one tile however many Komodos are connected.

## How it fits

Capability-driven, not repo-driven: the same shape as `ext-pipelines`, for the same reason. Gating on the
intent and desired-state repos would mean someone who simply connects a Komodo they already run gets nothing.

**Two kinds of connection, one board.** A connection is a Komodo capability (`komodo/<id>/…` on the wire) or a paired
computer, `device:<card id>` in the view and `device/<card id>/…` on the wire (`connectionRoutes` in
[src/contract.ts](src/contract.ts)). Both answer `DeployOverviewResponse`, with `source` saying which; the view hides
what only a Komodo has (its links, host-folder stacks) and shows what only a computer has (deploy, `.env`).

A computer keeps no alert log, so the device board makes one. The backend remembers each stack's last state and turns a
move into `unhealthy`, or a running stack going down, into an alert, resolved when it is back up. A stack the board
itself stopped going down is not news. A stack that is merely down is a level, never a breakage: `docker stop` leaves
exit codes 137 and 143 as often as 0. Intentic sandboxes' own compose projects never appear; the Devices view drives them.

The board and the managed stack monitor read the same services. With siblings running, a service that exited with an
error is failing. Even an exit of 0 leaves a service set to `always` or `unless-stopped` down and its stack unhealthy.
One that is created and never starts shows as deploying on the board, and the monitor, which does not count the
engine's own deploys, reads its stack as unhealthy. A migration that finished cleanly counts as done, as does a clean
exit on an older computer that cannot report a restart policy. The alert keeps the time the board saw the recovery
(`resolvedAt`), or Komodo's own time when it gives one. Each overview also carries the agents put on that connection's
stacks and how each stands, read off the sandbox's roster.

The computer's memory and disk figures come beside its stack list, with a three-second deadline of their own.
The monitor checks all volumes and remembers only which are low. The board shows Docker's volume when available,
else the first one measured. On an older agent the figures drop out. Opening a stack adds the inspector's reads
under `POST /device/{device}/`. Each takes `stack`. The backend relays `stats` and `config` for the whole stack,
`diff` for one `service`, and `files` and `file` for an absolute `path` inside that service. The daemon answers each
through its matching GET under `/system/devices/{id}/stacks/{name}/`. A refusal reaches the inspector in its own words.

Every press on a device board answers at once and runs on in the backend (`operations` in the overview), since a pull
or a build outlasts the backend proxy's 20 second wait for headers. The agent's `deploy_to_device` waits for its
deploy instead, inside the host's ten-minute tool deadline.

**The engine lives here; the core keeps only what an extension may not hold.** Deploy POLICY is this extension's: the
manifest format, the queue, the records, the triggers, rollback, promotion, the monitor and the events. The daemon
keeps the primitives (sandbox-contract `device-stacks`, `stack-grants`, `ci`, `secrets`): it FILLS secret values into a
managed deploy under the owner's grant for that stack on that computer, packs the repository at the commit, relays the
deploy to the machine and waits for its health (`POST /system/devices/{id}/stacks/{name}/deploy-managed`); it relays the
stack list, `pull` and the server's fill; it FEEDS CI events (`GET /ci/feed`, `GET /ci/runs`); it REPORTS to the forge
through the CI connection (`POST /ci/deployments`); and it answers keyed MARKS of secret values (`POST /secrets/marks`).
The engine sends `{{secret:NAME}}` references with its own `{{deploy:sha|sha8|ref|stack}}` facts filled in, and never
sees a value: a deploy answers the names it filled and a mark of each, and a later mark that differs is a secret that
changed under a running stack.

`deploy-managed`'s status says where a deploy ended: 400, 403 (a grant not covering a name, a switch off, another
sandbox's stack), 409 (a computer offline, an agent too old) and 412 (a secret it cannot fill) never reached the stack
and end `refused`; 422 is the machine's own word that the deploy failed there, the one case rolled back; 502 and anything
else leave it unknown, `failed` with no rollback. Before calling it the engine reads the grants (`GET /stack-grants`)
and refuses an ungranted name itself, naming every name missing.

**A deploy handed to the computer whole** ([operations.ts](src/server/engine/operations.ts), `HANDS_OVER`, on since
2027-01-01). `deploy-managed` also takes an `operation`: the deploy record's id, and what to go back to (the last good
commit with its `.env` digest, health check, hooks and images by digest). The computer's agent writes it down, carries it
out, checks health and goes back by itself, whatever becomes of this backend, the sandbox or the link; the engine asks how
it stands by that id, a minute a call, and has the computer forget it once the outcome is in the records.

- A record handed over carries `operation: { stands, backTo? }`: `open` from before the first call until all of it is
  written down, then `settled`. A restart asks for every `open` one by its id instead of ending it as unknown, and never
  begins it twice. One the computer has none of is handed over again when it is less than an hour old.
- The computer has 30 minutes for a deploy (`LIMIT_SECONDS`), then it has failed like any other. Under `onFailure: "stay"`
  the computer is given nothing to go back to: a version whose containers compose had begun on stays as it is, and before
  that the old one was never stopped.
- A computer that does not answer is asked for 105 minutes. The deploy then ends `failed`, saying that how it ended is
  unknown, with `stands: "lost"`, and is asked for once more before the stack's next deploy, which puts how it really
  ended in its record.
- A rollback the computer ran by itself is written as the record of its own it has always been, with the same words and
  events. One it could not run (nothing to go back to that it still holds) is set off from here, handed over the same way.
- An agent that does not advertise `stacks-operations`, and a sandbox that refuses the field, are deployed to as before:
  one call held open to the end, which has the daemon's 15 minutes. That call, a plain deploy and a `pull` are `patient`
  (`api.daemon.request`, extension API 2.115.0). Under an older sandbox Node's fetch ends them at five minutes.

Both halves it needs are in every release from 1.499.0. Turned off, it still settles what was handed over meanwhile.

The engine's records (`deploys.json`) and its watch's memory (`deploy-watch.json`) live in the extension's state
directory. A restart ends a deploy left running `failed` ("the sandbox restarted during this deploy") and runs the
newest one waiting per stack. One pass a minute reads every manifest at HEAD first, so a workspace whose repositories
declare nothing makes no daemon call at all, and the CI feed is open only while some stack has a `ci` trigger. A run
that passed while the feed was down is caught up from `/ci/runs` when it opens again; CI deploys a commit to a stack at
most once, and never one older than what the stack runs or waits on (ancestry read with git after a fetch).

**Deployments among a computer's stacks.** A computer lists the deployments it runs as its stacks (and one of a
computer that does not resolve gets a group of its own, so its problem is seen somewhere), narrowed to the
open project; the raw stack of the same name on that computer gives way to it, and a repository with a manifest is no longer offered as a plain
compose deploy. A workspace whose repositories declare nothing sees no change at all.

The board reads them and presses deploy HEAD, roll back and promote through its backend (`/environments`,
`/environments/history`, `/environments/deploy|rollback|promote`), which also serves the agent's tools; a press the
backend queues is recorded as "from the Deployments board", since the backend sees its own token, not the person. A
GRANT is different: `POST /stack-grants/grant` (and `revoke`) is closed to every machine credential, an extension's
included, so the browser sends it as the person pressing (`permissions.sandbox`), behind a confirm listing exactly the
names it grants, on the stack's device card. It is offered to the owner and Full access only; anyone else sees what
waits on them. An agent asks for a grant on a card of its own (`secrets grant-stack <repo> <stack> <device> NAME...`).

`GET /environments/records?since=<epoch ms>` reads every stack's records queued, started or ended since that time,
newest change first, with an optional `limit` up to 2000. A board press leaves `trigger.by` as `person`, an agent's
tool as `agent`. Deploys the engine starts itself leave it out, including an automatic rollback. A plain compose
deploy keeps `by` on its operation. `GET /environments/pipelines` groups the same current successful deploys as the
board by repository. Each stack follows the one its `after` names, or HEAD. The count behind is what
`git rev-list --count <stage>..<before>` says locally. A missing commit leaves that count out.

The agent's environment tools queue a deploy and then wait for the engine to be done with it, about nine minutes at
most, under the host's ten-minute deadline: one that outlasts that answers that it is still running, with its record
id, since it carries on regardless. A failed deploy the engine rolls back is settled only once the rollback after it
has ended. A link `/ext/deployments?repo=<repo>&stack=<stack>` (what a forge's deployment points back to, built on the
address the board was last opened at) opens that stack in the inspector.

The computer checks its own switches: reading and driving stacks needs "Run commands", deploying also needs "Run
programs this sandbox sends". A refusal reaches the board in the computer's words, and a device whose agent predates
stacks (no `stacks` feature) says to update it.

**One tile, every connection at once (2026-12-16).** Every Komodo and every paired computer shares the one
Deployments tile, and the view draws them all together: a group per computer (a Komodo's servers each get one), so
"what runs where" is one look rather than a picker per connection. Each connection still keeps its own seen mark: the
tile's badge adds up what every connection owes, opening the view reads them all, and the list of changes draws a line
where the oldest of those marks stood.

**The badge leads to its stack (2026-12-29).** The tile's number stands for as long as the page is open, and clears on leaving:
opening the page used to clear it on the spot, so the page had nothing left to show for it. In between, the same chip stands on
its computer in the index and on that computer's heading, on the filter that lists it (Needs attention, or Updates for newer
images), and the stack itself says "New". A computer nobody could ask yet wears the tile's own mark, and a deploy turns on its
computer. These are the only numbers in the index: until then each row counted what it holds, and none of those was the
number that had led there. Trouble the reader has already seen is a mark, never a number.

**An index beside a list (2026-12-22).** Until then the page was a map: a plate per stack, its edge a bar cut one
segment per service, over a tape of dots. Most of its ink was unnamed green meaning "fine", a failure was said four
times and its reason nowhere, a nearly full disk sat at a card's foot, and opening a stack folded the map into a second,
different rail. Now the index stays where it is, whatever is open. It narrows the page and never gates it: the page opens on
every computer, one with a broken stack first, and does not reopen where it was left, since a page asked "is anything broken?"
would then answer for one computer. Only the disk turns red: memory and CPU run high on a computer that is simply working.

**The index holds places and says only exceptions (2026-12-29).** All stacks, each computer by its system's own mark, each
pipeline. A computer adds words when something is off: Offline, Disk low. Until then the filters stood among the places, so
nobody could ask what needs attention on one computer, and every computer wore two hairline bars and a percentage nobody
could name. Its stacks are the page's to list: an open one lights its computer instead of unfolding there. Room is said as
what is free everywhere, by the bar and by the figure: a bar of what was used beside a figure of what was free had to be
worked out.

**A row is read by its mark and its name (2026-12-29).** The state is a small mark on the corner of the stack's logo or
glyph: as a dot of its own it opened every line, and most of them said "fine". Nothing on a list is a hash. A digest, a
commit and a full image reference identify and do not describe, so they stand on a hover card, or small in the open stack.
Services are marks in a line, broken ones first, with their names on hover; as words they ran into "api, cloudflared, ingress,
migrat…" on every row. A time stands beside the glyph of what happened then: a rocket for a deploy, a clock for running
since, a square for stopped. The line under a name is what is wrong, else the opening of the manifest's description (up to its
first colon or full stop), so a description is worth starting with what the stack is.

**The view's addresses.** `?show=` narrows the page to one computer (its connection, or `<komodo>#<server>`) or one
repository's pipeline (`repo:<repo>`); without it, or naming something gone, the page shows everything. `?state=` lists only
the stacks that are `needs`, `updates` or `stopped` there; until 2026-12-29 those three were `?show=` too, and such a link
still works. `?open=<connection>/<stack id>` opens a stack in the inspector, in the list's place, with `&service=` and `&tab=`
(`files`, `config`, `history`; logs by default). `?window=` sets how far back the changes reach (`1h`, `7d`, `30d`; `24h`
by default). `?lens=pipelines`, the address of every pipeline until 2026-12-22, lands on the first. A shell opens through the
host's `api.terminal.openDevice`.

**Environments narrow to the open project.** The boards come from the connections, not from
`api.workspace.repos()`, so the view filters managed environments and the repositories Deploy offers with
`api.workspace.inProject` and wears the shared `ProjectChip`. Raw stacks, computers and incidents are the estate's and
stay whole.

## Conventions & gotchas

- On a Komodo, this reads an estate and acts on what is in it; the one thing it writes to Komodo is the host-folder
  stack, whose folder the owner put on the server. It never writes into that folder, and it leaves the stack's
  `environment` empty so Komodo writes no `.env` over the folder's own.
- On a computer, nothing here removes a stack or a volume: the verbs are up, pull, restart, start and stop. A deploy
  copies files over the stack's folder and never deletes one, so data bind-mounted inside it survives a redeploy.
- The device routes ship with a sandbox newer than `engines` says; an older one answers 404, which the board reads as
  "update this sandbox" rather than as a computer that is down. The same goes for the managed-deploy primitives: a bare
  404 (no oRPC `message`) from `deploy-managed` or `/stack-grants` is a sandbox from before managed deploys, said on the
  refused record and as a problem on each environment; a 404 WITH a message is the daemon's own refusal and is shown as
  one.
- No secret value ever reaches this extension: manifests hold references, deploys answer names and keyed marks, and
  what the machine printed comes back masked by the daemon.
- `activateServer` hands back a `deactivate` that ends any wait a tool holds, stops the watch's passes and the CI feed,
  and waits for the engine's lanes (a deploy cut by it is left `running`, for the next start to end as unknown), so the
  host reloads this backend alone on a rebuild, an update or a toggle.

## Building and publishing

```sh
pnpm install     # pnpm, not npm: pnpm-workspace.yaml carries the build approvals the install needs
pnpm build       # dist/ — the UI bundle the host blob-imports, the backend bundle the daemon's backend host runs
pnpm typecheck
pnpm test        # the source (vitest), then the manifest and the BUILT bundle against a host stub (node --test)
```

`dist/` **is committed**: there is no build step at install time, so the sha you publish is literally the code
that runs in the owner's browser. Build before the commit, or a stale `dist` publishes stale behaviour under a
sha whose source says otherwise; `test/activate.test.mjs` runs against `dist/`, never `src/`, for that reason.

Publishing is a commit on `main` and a pull request against
[`intentic/registry`](https://github.com/intentic/registry) moving this extension's listing to the new sha. The
listing pins a commit, so fixing the code and leaving the listing is the one failure that reaches nobody but the
installer: **bumping `engines` means opening the listing pull request in the same sitting.**

The bundle inlines `@intentic/sandbox-contract` and `@intentic/extension-manifest` (and zod with them), since the host
publishes only `vue`, `@tanstack/vue-query`, `@intentic/extension-api` and `@intentic/extension-ui` to an installed
bundle. The managed-deploy primitives are already read through a wire file of this extension's own
([src/deploysWire.ts](src/deploysWire.ts)), since the published contract predates them; narrowing the rest of what this
extension reads the same way, as `intentic/extension-logs` did, is the follow-up that makes it a version boundary
rather than a coincidence.
