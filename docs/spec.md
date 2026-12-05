# Screenwall: stage 1

Agreed with Leo on 2026-11-29 and built the same day. "Screenwall" is a working name.

## What it is

Screenwall shows an app's screens side by side in the browser, the way a Figma page would, so you can take in the
whole app at a glance: every screen in several states, plus designs of features that aren't built yet.

It only shows pictures. Each app makes its own and puts them in a folder: previews rendered on Android, snapshot tests
on iPhone, the window picture on the Mac, or plain screenshots. Screenwall doesn't care how they were made or which
platform they come from, so it works for any project. The folder rules it reads are in [guide.md](guide.md); they are
part of this spec.

## Rules that always hold

- Screenwall never creates, changes, moves or deletes anything in a project. The only file it writes is its own
  settings file in your home folder.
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
  copy.
- It runs until you press Ctrl+C in that terminal.

### The Mac app

- `npm run mac-app` puts a Screenwall app in `~/Applications`, so Screenwall opens without a terminal: from Spotlight,
  Launchpad or the Dock. It's an AppleScript app that runs the command, not a native app.
- Opening it does what `screenwall` does: starts Screenwall, or finds the one running, and opens a browser tab with the
  start screen, where you pick a project. Clicking it in the Dock while it runs opens the start screen again.
- Quitting it stops the Screenwall it started. One started from a terminal keeps running.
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
- The Unsorted page: `…/unsorted`.
- If two projects have the same folder name, the second one's address gets `-2`.
- An address for a project Screenwall doesn't know (say, after it was removed from the recent list) goes to the start
  screen with a short message.
- The browser tab's title is the page and the project, like "Current – leo-applock-android", so tabs are easy to tell
  apart.

## The page

### Layout

- On the left: the project's name, which opens the project menu, and the list of pages below it, the open one
  highlighted, Unsorted last. With only one page, the list is hidden.
- The rest of the window is a canvas that scrolls down.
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

- Clicking a picture opens it large over the page, as big as fits the window, with its label, group and page above it,
  and where it is on the page, like "3 of 12".
- A long picture, like a screen that scrolls drawn whole, would be too small to read if all of it had to fit. It opens
  at the size the project's other pictures of its width open at, and scrolls down, by trackpad or with the keys that
  scroll. "Long" means all of it would show at less than three quarters of that size; a picture only a little longer
  than the others still shows whole.
- Pinching zooms the open picture around the point under your fingers: out until all of it is in sight, in until it's
  at 100% of its own size. Bigger than the window, it scrolls both ways, and stops short of the header and the side
  buttons. Stepping to another picture starts that one at its opening size, from its top.
- The page stays visible behind a dark veil, so the picture reads as lying on top of the page, not as a page of its
  own. The veil is the one dark surface in Screenwall.
- The picture grows out of its place on the page as it opens and shrinks back into it as it closes.
- A Close button, a click anywhere but the picture, or Esc closes it. After stepping to other pictures, closing lands
  on the last one shown, scrolling the page to it if needed.
- Buttons at the left and right edges, and the left and right arrow keys, step to the previous and next picture in
  reading order: along the row, then on to the next group.
- A "Copy path" button copies the picture's file path from the folder you opened, like
  `screenwall/1_current/3_settings/2_password_set.png`, so an agent working in that repo can open it. When the folder
  you opened is the pictures folder itself, it copies the full path.
- While a picture is open, the address includes it, so a reload keeps it open.
- If the picture changes on disk while it's open, the large view shows the new version.

## The skill for agents

- `npm run skill` adds a skill named `screenwall` for Claude Code to `~/.claude/skills`, as a link to
  `skills/screenwall` in this repo. Claude in any repo on this computer then finds it by itself, and a change to it
  takes effect at once. It runs `npm link` too, because the skill uses the command.
- The skill holds what an agent does, not the folder rules: find the app's render command or set one up the way
  leo-applock-android and leo-applock-ios do, look at the result with `screenwall . --no-open`, and name pictures by
  their paths. The rules stay in guide.md, which the skill's folder links to, so there is one copy of them.
- Other agents are still pointed at guide.md, as the empty project's sentence does.

## Not in stage 1

- **Comments.** The plan: pin a comment to a spot on a picture, like "Remove app is too close to the edge" near the
  bottom of Settings › Password set. Screenwall saves comments to a file in the app's repo, outside any folder the app
  empties before making pictures, so agents can read them and act on them. A comment finds its picture by its page,
  group and picture names without order numbers, so reordering and re-rendering don't break the link. Not planned:
  linking a comment to a real element on the screen, which would need every app to export where each element sits.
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
- **Reading a folder:** one function turns a pictures folder into what the page shows: pages, groups, pictures with
  their labels and order, notes, loose pictures, the skipped count and the newest time. It is the heart of Screenwall,
  and tests cover every rule in guide.md with small made-up folders. File types match without regard to case, so
  `.PNG` counts.
- **Watching:** watch the pictures folder, react only to changes in its top three levels, and wait about 300 ms after
  the last change before telling the page.
- **Folder picker:** on the Mac, the server asks macOS to show its folder picker (`osascript` with `choose folder`)
  and brings it to the front. Elsewhere, the start screen shows a field to type a path.
- **Safety:** listen on 127.0.0.1 only. Hand out a file only if, after following links, it is inside an opened
  project's pictures folder and is a picture or a note. Screenwall's own routes start with `/_screenwall/`, so no
  project name can clash with them. Counting skipped pictures stops after a fixed number of files, so opening a huge
  folder by mistake stays fast.
- **Port:** 4100. If another Screenwall is already there, reuse it; if something else is, take the next free port.
- **Installing:** `package.json` lists `bin/screenwall.ts` as the `screenwall` command; `npm link` in this repo makes
  it work in any folder.
- **Mac app:** `mac/make-app.sh` compiles `mac/Screenwall.applescript` into an app that stays open, with
  `mac/run-screenwall.sh` inside it. The script starts the command in the background and keeps its process number in
  `~/Library/Caches/Screenwall/server.pid`, so quitting stops only that one. `mac/draw-icon.swift` draws the icon.
- **Settings file:** recent projects and each project's picture size, in `~/.config/screenwall/settings.json`.
- **Example project:** `examples/demo/screenwall/` holds placeholder pictures that exercise every rule: several pages,
  groups, notes, loose pictures, a folder inside a group, a GIF and a wide Mac-window picture. Tests use it, and it's
  what you open to try Screenwall out.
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
