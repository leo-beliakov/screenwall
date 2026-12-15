# Screenwall

Stage 1 was agreed with Leo on 2026-11-29 and built the same day. Stage 2, comments for agents, was agreed on
2026-12-06, and sub-pages on 2026-12-07. "Screenwall" is a working name.

## What it is

Screenwall shows an app's screens side by side in the browser, the way a Figma page would, so you can take in the
whole app at a glance: every screen in several states, plus designs of features that aren't built yet.

It only shows pictures. Each app makes its own and puts them in a folder: previews rendered on Android, snapshot tests
on iPhone, the window picture on the Mac, or plain screenshots. Screenwall doesn't care how they were made or which
platform they come from, so it works for any project. The folder rules it reads are in [guide.md](guide.md); they are
part of this spec.

## Rules that always hold

- Screenwall never creates, changes, moves or deletes anything in a project, except in the project's `.screenwall`
  folder, where it keeps comments. The only other file it writes is its own settings file in your home folder.
- Only this computer can open it.
- Anything Screenwall can't place goes last.
- Screenwall never hides a picture without saying so.
- Nothing in Screenwall knows about Android, iPhone, Mac or any particular app.

## Opening a project

### The command

- `screenwall` starts Screenwall and opens a browser tab with the start screen.
- `screenwall <folder>` opens that project directly; `screenwall .` opens the folder you're in.
- `--no-open` starts it without opening a tab and prints the address instead. Agents use this and open the address in
  their own browser.
- If Screenwall is already running, the command opens the project in the running one instead of starting a second
  copy. If that one runs older code, from before Screenwall was updated or built again, the command takes its place
  on its port, and its open tabs reload into the new one.
- It stops by itself a few seconds after its last tab closes, so it never runs forgotten, on old code. A reload or a
  tab in the background keeps it running. If no tab opens it within 2 minutes, as after `--no-open`, it stops too.
  Ctrl+C in that terminal stops it at once.

### The Mac app

- `npm run mac-app` puts a Screenwall app in `~/Applications`, so Screenwall opens without a terminal: from Spotlight,
  Launchpad or the Dock. It's an AppleScript app that runs the command, not a native app.
- Opening it does what `screenwall` does: starts Screenwall, or finds the one running, and opens a browser tab with the
  start screen, where you pick a project. Clicking it in the Dock while it runs opens the start screen again.
- Quitting it stops the Screenwall it started, and it quits by itself once that Screenwall stops, so it shows in the
  Dock only while its Screenwall runs. With one it didn't start, say from a terminal, it opens the start screen and
  quits, leaving that one running.
- If Screenwall can't start, the app shows why. What the command prints goes to `~/Library/Logs/Screenwall.log`.
- The app keeps the paths of this repo and of Node from when it was made, so moving either means making it again.

### Start screen

- An "Open folder" button shows the computer's folder picker. You normally pick the app's repo, like
  `leo-applock-android`.
- Recent projects, newest first: the folder's name, its path, and when you last opened it. One click opens one. A
  remove button takes it off the list without touching the folder. A folder that no longer exists shows greyed out
  with "Folder not found".
- Opening a project in any way adds it to the list. With no recent projects, the screen shows only the button and one
  line: "Open an app's folder to see its screens."

### Which folder Screenwall shows

- If the folder you open has a `screenwall` folder inside, Screenwall shows that.
- Otherwise it shows the folder you opened.
- The project is named after the folder you opened. If you open a `screenwall` folder directly, the project takes its
  parent folder's name.

### Empty project

A project with no pictures shows:

- "No pictures here yet"
- a small example of the folder layout
- a sentence to paste to an agent, with a Copy button: "Make Screenwall pictures of this app's screens. The folder
  rules are in ~/StudioProjects/screenwall/docs/guide.md." The path is wherever Screenwall is installed.

As soon as pictures appear, the page shows them by itself.

### Addresses

Every page has its own address, so a reload keeps your place, you can keep projects in separate tabs (Android in one,
iPhone in another), and an agent can open exactly the page it just made.

- Start screen: `http://localhost:4100/`
- A project: `http://localhost:4100/leo-applock-android` opens its first page.
- A page: `http://localhost:4100/leo-applock-android/current`. The page part is the folder name without its order
  number, so reordering pages doesn't break addresses.
- A picture open large: `http://localhost:4100/leo-applock-android/current/settings/password_set`.
- A sub-page: its page's address plus its own part, like `…/references/opal`, and a picture on it
  `…/references/opal/setup/welcome`.
- The Unsorted page: `…/unsorted`.
- If two projects have the same folder name, the second one's address gets `-2`.
- An address for a project Screenwall doesn't know (say, after it was removed from the recent list) goes to the start
  screen with a short message.
- The browser tab's title is the page and the project, like "Current – leo-applock-android", so tabs are easy to tell
  apart. A sub-page's names its page too: "References › Opal – leo-applock-android".

## The page

### Layout

- On the left: the project's name, which opens the project menu, and the list of pages below it, the open one
  highlighted, Unsorted last. A page's sub-pages are listed under it. With only one page, the list is hidden.
- The rest of the window is a canvas that scrolls down, with the page's comments in a panel on its right while
  comments show.
- At the top of the canvas: the page's name, "Made 5 minutes ago" under it, then the page's note if it has one.
- Then the groups, top to bottom in order. Each group is one row of pictures, and all rows start at the same left
  edge, so they line up.
- A row too long for the window scrolls sideways on its own, inside its box, so scrolling one group leaves the others
  where they are. On a trackpad, two-finger scrolling over a row moves it sideways and scrolling up or down moves the
  page. The group's name and note stay put, and swiping past either end of a row doesn't take the browser back a page.
- A reload, or coming back to the page, keeps how far the page and each row were scrolled.
- At the bottom: the box with no name for loose pictures, then the line about skipped pictures, if there are any.

### Project menu

- Clicking the project's name, or pressing the down arrow on it, opens a menu under it: the recent projects, newest
  first, with a tick by the open one, then All projects, which goes to the start screen, and Open folder.
- Choosing a project opens it straight away, without the start screen. Cmd-click opens it in a new tab, to keep two
  projects side by side.
- A recent project whose folder is gone shows greyed out, as on the start screen.
- The arrow keys move through the menu. Escape, a click anywhere else, or choosing something closes it.

### Groups

- A group is a light grey box as wide as the canvas, with its name at the top, then its note if it has one, then its
  pictures in one row.
- Each picture has its label above it in small grey text, never on top of the picture. Long labels are cut short with
  "…" and shown whole on hover.
- Pictures get a thin outline, so white screens don't blend into the box. No shadows, no phone frames.
- Pictures line up along their top edge, with the same gap between each.
- An empty group shows its box with "No pictures yet". An empty page shows "No pictures on this page yet".
- Plain black and white, light only, in the system font. No color anywhere in stage 1. The one dark surface is the
  veil behind a picture open large.

### Sub-pages

A page that grows too long can be split into sub-pages, like a page of references to other apps split into one page
per app. The folder rule is in guide.md: a folder inside a page that holds only folders is a sub-page.

- In the sidebar, a page's sub-pages are listed under it, indented, with a thin line down their left side.
- An arrow beside the page, in the sidebar's margin, folds its sub-pages away and back. They start unfolded, and
  Screenwall remembers which pages are folded for each project. A folded page shows its sub-pages' comment counts
  added to its own, and stays highlighted while one of its sub-pages is open.
- A sub-page looks like any page, with its page's name above its own as a link back.
- The page itself shows a row for each sub-page, in folder order among its own groups: the sub-page's name, which opens
  it, how many rows and pictures it has, its comment count, and the first picture of each of its rows, labelled with
  the row's name and how many pictures it has. Clicking one of those pictures opens the sub-page.
- "Made 5 minutes ago" on the page counts its sub-pages' pictures too.
- Sub-pages don't nest: inside a sub-page, every folder is a group.

### Size

- One slider scales every picture by the same amount, so their sizes stay true to each other: a dialog saved on its
  own stays smaller than a full screen, and a Mac window bigger than a phone screen.
- Pinching on the trackpad moves the slider instead of zooming the whole browser page. While a picture is open large,
  pinching zooms that picture instead, and the page behind it keeps its size.
- When the size changes, the picture under your fingers stays where it is, and every other row keeps showing what
  was at its left edge.
- The size is shown in percent of the pictures' own size, from 5% to 100%, starting at 25%. Screenwall remembers it for
  each project.

### How fresh the pictures are

"Made 5 minutes ago" is the time of the newest picture file on the page. It keeps itself up to date ("just now",
"5 minutes ago", "yesterday at 18:40"). An empty page doesn't show it.

### Live updates

- When pictures or notes are added, changed, renamed or removed, the open page updates within a second or two,
  without a reload and without losing your scroll position.
- A full re-render that changes many pictures at once updates the page once, not picture by picture.
- A changed picture always shows its new version, never an old copy the browser kept.
- If the open page's folder disappears, Screenwall says so and links to the first page.

### Large view

- Clicking a picture opens it large over the page, as big as fits the window, with its label, group and page above it
  (a sub-page's page too). A dock under the picture holds the rest: the arrows that step, with where it is on the page
  between them, like "3 of 12", then Comment, an eye that shows and hides comments, and Copy path. Their tooltips name
  the keys.
- A long picture, like a screen that scrolls drawn whole, would be too small to read if all of it had to fit. It opens
  at the size the project's other pictures of its width open at, and scrolls down, by trackpad or with the keys that
  scroll. "Long" means all of it would show at less than three quarters of that size; a picture only a little longer
  than the others still shows whole.
- Pinching zooms the open picture around the point under your fingers: out until all of it is in sight, in until it's
  at 100% of its own size. Bigger than the window, it scrolls both ways, and stops short of the header and the dock.
  Stepping to another picture starts that one at its opening size, from its top.
- The page stays visible behind a dark veil, so the picture reads as lying on top of the page, not as a page of its
  own. The veil is the one dark surface in Screenwall.
- The picture grows out of its place on the page as it opens and shrinks back into it as it closes.
- The cross in the top right corner, a click anywhere but the picture or the dock, or Esc closes it. After stepping to
  other pictures, closing lands on the last one shown, scrolling the page to it if needed.
- The dock's arrows, and the left and right arrow keys, step to the previous and next picture in reading order: along
  the row, then on to the next group. At either end of the page, its arrow is dimmed.
- Copy path copies the picture's file path from the folder you opened, like
  `screenwall/1_current/3_settings/2_password_set.png`, so an agent working in that repo can open it. Pointing at it
  shows the path. When the folder you opened is the pictures folder itself, it copies the full path.
- While a picture is open, the address includes it, so a reload keeps it open.
- If the picture changes on disk while it's open, the large view shows the new version.

## Comments

Leave a comment on a picture, a group or a page, and an agent addresses it: it changes the screen's code, draws the
picture again and answers. Screenwall writes your comments into the app's repo, agents read and answer them with the
`screenwall comments` command, and an open page shows their answers within a second or two. An agent looks only when
you ask it to, like "address the Screenwall comments".

### Leaving a comment

- On a picture: open it large, press Comment, click the spot the comment is about, type and send it with the paper
  plane in the box, or Enter. The pin stays on that spot.
- On a group or a page: press the Comment button next to its name.
- Cancel or Esc drops a new comment, and so does a click anywhere else while nothing is typed in it. Once something
  is, a click elsewhere leaves the card open, so a stray click can't lose it.
- Only you start comments; agents answer them.
- Every action has a button. In the large view, C starts a pin, Esc cancels, Enter sends and Shift+Enter starts a new
  line.

### What a comment is on

- A comment finds its picture by the page, group and picture names without order numbers or file extension, the parts
  of the picture's address, like `current/settings/password_set`. A group comment uses the page and group names, a page
  comment the page name. On a sub-page, its page's name comes first, like `references/opal/setup/welcome`.
  Renumbering, drawing again or switching from PNG to WebP keeps the link; renaming doesn't.
- The spot is measured from the picture's top left corner in shares of the picture's width, both across and down. A
  screen drawn whole that grows taller keeps its pins on what's above the change, and a change of pixel density keeps
  them where they were.
- A comment on a picture keeps a copy of the picture as it was when the comment was written. Comments on the same
  version of a picture share one copy. When an agent marks a comment ready for review, its card shows the picture then
  and now side by side.
- A pin marks a spot, not an element on the screen. When a redraw moves things, the pin stays where it was put, and the
  copy shows what it was on.
- If a comment's picture or group is gone, its page's panel lists it under Not on the wall any more until you resolve
  it, and if its page is gone, every page's panel does. It opens right there in the panel, as there's no pin to open it
  beside. It finds its picture again by itself if the picture comes back. A render that fails halfway can't wipe out
  comments.

### Whose turn it is

- A comment waits on whoever didn't write last. Your comment or your reply puts it on the agent; any answer from the
  agent puts it on you.
- The agent marks a comment Ready for review once it has drawn the picture again and seen the fix. Otherwise it answers
  with a question, or with why it can't.
- Only you resolve a comment, with Resolve at the top of its card, away from the box you reply in, so it isn't taken
  for a way to close the card. A resolved comment's pin leaves the page, and for a few seconds a note at the bottom of
  the window offers Undo. Replying to a resolved comment, or its Reopen button, opens it again.
- Show resolved, at the bottom of the panel, lists the page's resolved comments and shows their pins in grey. Clear,
  next to them, deletes every resolved comment in the project, on every page, with the copies no other comment uses,
  after asking once in the panel, under the Resolved heading. Esc says no.
- While a comment waits on the agent, it shows when an agent last read it, like "Agent read this 4 minutes ago".
  Nothing is locked: if you add, change or finish something in a comment after an agent read it, the agent's answer is
  refused and it's shown what changed. That also stops a second agent from answering a comment another one answered.
- You can add messages at any time, and change or delete any of yours the agent hasn't answered yet. Deleting a
  comment's only message deletes the comment. The trash at the top of its card deletes a whole comment, replies and
  all, whatever the agent answered. So does the trash on its row in the panel, which shows while the pointer is on the
  row.
- Deleting a comment doesn't ask first. It goes at once, and for a few seconds a note at the bottom of the window offers
  Undo, which brings it back as it was.

### How comments look

- Pins are black and white, with a black and a white ring, so they show on light and dark screens. A filled pin is
  your turn: a check mark for ready for review, a question mark for a question. A hollow pin waits on the agent, and
  shows three dots once an agent has read it.
- A picture's pins sit at their spots, both on the page and in the large view. Group and page comments sit next to the
  group's or page's name.
- Clicking a pin opens its comment as a card next to it, on whichever side has room, right where the pin is: a pin on
  a picture's tile opens on the page, without opening the picture large. The card shows once the page has scrolled to
  the pin, and stays on its side while there's room there, so a pin near the panel doesn't make it jump from side to
  side.
- A card has no Close button: Esc, a click anywhere else or a click on its pin closes it, and its corner holds the
  trash instead. Send is a paper plane inside the box, which starts one line high and is grey until there's something
  to send.
- While a card is open on the page, the other pictures fade, and a click on a picture only closes the card rather than
  opening the picture large as well. The next click opens it.
- Messages show markdown, like notes, and are signed "You" or "Agent".
- A message of yours the agent hasn't answered yet shows Edit and Delete as a pencil and a trash can on its top line,
  while the pointer is on it, so a short message stays short.
- The Comments button in the window's top right corner, and the eye in the large view's dock, show and hide comments.
  Hidden, there are no pins, no Comment buttons and no panel, just the screens. Screenwall remembers it for each
  project. The button shows how many of the page's comments aren't resolved.
- While comments show, the panel lists the open page's comments: your turn first, then waiting on the agent, then
  those not on the wall any more, each in the order they sit on the page. It stays open from page to page. Picking a
  comment opens its card at its pin and brings the pin to the middle of the screen with a short pulse; picking it again
  closes it. J and K open the next and the previous comment. With none open on the page, the panel names the other
  pages that have some.
- Each page in the sidebar shows how many of its comments aren't resolved, in a filled badge when any of them is your
  turn.
- Each comment has its own address: its picture's or page's address plus `?comment=` and its id, like
  `…/current/settings/password_set?comment=k3x9m2`. A picture's comment opened on the page has the page's address
  plus `?comment=`. The old Comments page's address, `…/comments`, opens the comment it names where it is, or the
  first page.
- A comment file Screenwall can't read shows at the bottom of every page's panel as unreadable, rather than
  disappearing.

### Where comments are kept

- In `.screenwall/comments/`, in the folder the project is named after: the folder you opened, or its parent if you
  opened a `screenwall` folder. Each comment is a JSON file; the copies of pictures are in `pictures/` beside them,
  named after their content.
- A deleted comment's file waits in `deleted/` beside them for a minute, so Undo can bring it back with its copy. Then
  it goes for good, and so does its copy, unless another comment uses it.
- When Screenwall makes `.screenwall`, it puts a `.gitignore` in it that ignores everything, so comments stay out of
  commits. An app that wants its comments in git deletes that file; Screenwall doesn't put it back.
- Agents change comments only through the command, never by editing the files.
- Comments belong to one checkout. An agent working in another worktree of the same repo sees none.

### The command for agents

- `screenwall comments`, run in the app's folder, lists the comments waiting on an agent. `screenwall comments
  current/settings` lists only those on one page, group or picture, named by its address, so two agents can each be
  given a part.
- For each comment it prints an id, what the comment is on (the picture's path now, as Copy path gives it, or the
  group's or page's folder), the spot in pixels and in words, the copy's path, and every message. Its last line counts
  the comments waiting on you. Listing records that an agent read them.
- `screenwall comments reply <id> <text>` answers with a question or a reason. `screenwall comments ready <id> <text>`
  answers with what changed and marks the comment ready for review. `screenwall comments move <address> <new address>`
  moves every comment on a picture, group or page to its new name, for an agent that renames one. Their ids stay
  valid, so a move doesn't spoil an answer.
- The id ends in how many times the comment has changed, like `k3x9m2@3`, which is how the command tells whether a
  comment changed since the agent read it.
- The command works on the files directly, whether or not Screenwall is running.

### Not planned

- Pushing a comment into a running agent session. The agent looks when you ask.
- Tying a comment to an element on the screen, which would need every app to export where each element sits.
- Replies inside replies, comments started by agents, and agents splitting comments between themselves.

## The skill for agents

- `npm run skill` adds a skill named `screenwall` for Claude Code to `~/.claude/skills`, as a link to
  `skills/screenwall` in this repo. Claude in any repo on this computer then finds it by itself, and a change to it
  takes effect at once. It runs `npm link` too, because the skill uses the command.
- The skill holds what an agent does, not the folder rules: find the app's render command or set one up the way
  leo-applock-android and leo-applock-ios do, look at the result with `screenwall . --no-open`, and name pictures by
  their paths. The rules stay in guide.md, which the skill's folder links to, so there is one copy of them.
- Other agents are still pointed at guide.md, as the empty project's sentence does.
- The skill also says how to address comments: list them, fix and draw again in any order, using each comment's copy
  to see what it meant, look at each fix, then mark it ready for review or answer why not. An agent that renames a
  picture moves its comments along, and lists the comments again before finishing, to take ones that came in meanwhile.

## Not built yet

- **What changed** since the pictures were last made.
- **The Android, iPhone and Mac versions of a screen side by side.** Until then, use two tabs.
- **Viewing on a phone or sharing a link**, for example as an export of plain files.
- **A button that makes the pictures again.**
- **Phone frames.**
- **Search.**

## How it's built

- **Language:** TypeScript everywhere. Node runs the command and the server straight from the TypeScript files, so
  only use TypeScript that Node can run without a build step: no enums, namespaces or parameter properties. Node won't
  run TypeScript from inside `node_modules`, which is one more reason Screenwall is installed with `npm link`, not
  published.
- **The page:** React, built with Vite into plain files that the server hands out, styled with plain CSS.
  `npm run build` builds it; `npm run dev` runs Vite with the server behind it while working on Screenwall itself.
- **The server:** only Node's own modules, no framework: http to serve, folder watching for changes, and Server-Sent
  Events to tell the open page to update. No database, no accounts.
- **Reading a folder:** one function turns a pictures folder into what the page shows: pages and sub-pages, groups,
  pictures with their labels and order, notes, loose pictures, the skipped count and the newest time. It is the heart
  of Screenwall, and tests cover every rule in guide.md with small made-up folders. File types match without regard to
  case, so `.PNG` counts.
- **Watching:** watch the pictures folder, react only to changes in its top four levels, and wait about 300 ms after
  the last change before telling the page. Watch `.screenwall/comments/` the same way.
- **Comments:** `src/server/comments.ts` holds the rules, and `src/server/commentStore.ts` reads and writes the
  comment files by them. Both the server and the `screenwall comments` command (`src/server/commentsCommand.ts`) go
  through the store, so the rules live in one place, covered by tests. Each change reads the comment fresh and
  replaces its whole file at once, so the page and an agent writing at the same moment can't leave half a file.
- **Folder picker:** on the Mac, the server asks macOS to show its folder picker (`osascript` with `choose folder`)
  and brings it to the front. Elsewhere, the start screen shows a field to type a path.
- **Safety:** listen on 127.0.0.1 only. Hand out a file only if, after following links, it is inside an opened
  project's pictures folder and is a picture or a note. Screenwall's own routes start with `/_screenwall/`, so no
  project name can clash with them. Counting skipped pictures stops after a fixed number of files, so opening a huge
  folder by mistake stays fast. Comments are written only into `.screenwall`, and taken only from Screenwall's own
  page, by the same checks as every other change. Copies of pictures are handed out only from
  `.screenwall/comments/pictures/`, by names made of their content's hash.
- **Stopping:** the page checks in every 30 seconds, also from a background tab, and says goodbye on `pagehide`, sent
  with `keepalive` so it outlives the page. The command's Screenwall stops 5 seconds after the last goodbye, time
  enough for a reloaded page to check in again. A tab quiet for 10 minutes counts as closed, since a browser may slow
  a background tab to once a minute, put it to sleep, or close it without a goodbye. A new Screenwall waits 2 minutes
  for its first tab, and the command restarts that wait when it reuses a running one. Node's timers keep counting
  while the Mac sleeps, when no tab can check in, so each wait runs in short steps and starts over when a step ends
  long after it should have (`src/server/awakeTimer.ts`). `npm run dev` never stops by itself. The rules are in
  `src/server/openTabs.ts`, covered by tests.
- **Port:** 4100. If a Screenwall running this code is already there, reuse it; if one running other code is, take
  its place there; if something else is, take the next free port.
- **Updates:** a running Screenwall hands out the page it read as it started, never one built since, so its page
  always fits its server. Its version is a fingerprint of its server's code and of that page, named in the page and in
  every answer's `X-Screenwall-Version` header. The command compares it with its own and asks a Screenwall running
  other code to make way (`POST /_screenwall/api/stop`, which only a Screenwall the command started agrees to), then
  starts on the port it frees. That Screenwall's tabs reconnect, see another version answer, and reload. One from
  before versions can't be asked: it runs on until its tabs close, the command takes the next free port and says so.
  The rules are in `src/server/codeVersion.ts` and `bin/screenwall.ts`, covered by tests.
- **Installing:** `package.json` lists `bin/screenwall.ts` as the `screenwall` command; `npm link` in this repo makes
  it work in any folder.
- **Mac app:** `mac/make-app.sh` compiles `mac/Screenwall.applescript` into an app that stays open, with
  `mac/run-screenwall.sh` inside it. The script starts the command in the background and keeps its process number in
  `~/Library/Caches/Screenwall/server.pid`, so quitting stops only that one. Every 5 seconds the app checks that it's
  still running, and quits once it isn't. `mac/draw-icon.swift` draws the icon.
- **Settings file:** recent projects, and each project's picture size, whether its comments are off and which pages
  are folded, in `~/.config/screenwall/settings.json`.
- **Example project:** `examples/demo/screenwall/` holds placeholder pictures that exercise every rule: several pages,
  a page with sub-pages, groups, notes, loose pictures, a folder inside a group, a GIF and a wide Mac-window picture.
  Tests use it, and it's what you open to try Screenwall out.
- **Tests:** Vitest for reading folders, labels and order, and the server's safety rules. The page is checked in a
  browser against the example project.

Suggested layout:

```
bin/screenwall.ts     the command
src/server/           reading folders, watching, serving
src/web/              the page
docs/spec.md          this file
docs/guide.md         the folder rules
skills/screenwall/    the skill for agents
examples/demo/        the example project
```

## Stage 1 is done when

- `screenwall examples/demo` shows every rule in guide.md working as this spec describes.
- Replacing a picture in the example project updates an open page within two seconds, with the scroll position kept.
- A file outside an opened pictures folder can't be fetched from the server.
- A new Claude Code session in an app's repo uses the skill when asked to put a screen on Screenwall.
- The tests pass.

## Stage 2 is done when

- A comment pinned to a picture in the example project shows in `screenwall comments`, and an answer given with the
  command shows on the open page within two seconds.
- An answer to a comment that changed since the agent read it is refused.
- The tests pass.
