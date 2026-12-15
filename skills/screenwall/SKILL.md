---
name: screenwall
description: Screenwall pictures, an app's screens drawn into the `screenwall` folder at its repo's root and shown side by side. Use when asked to make them for an app, to add or change a screen, state or prototype on Screenwall, to look at them, to address Screenwall comments, or when given a picture path like `screenwall/1_current/2_home/1_blocking.png`.
---

# Screenwall

The app's own code draws the pictures, and Screenwall shows them. [guide.md](guide.md), next to this file, has the
folder rules: how pages, sub-pages, groups and pictures are laid out, named and ordered, and where notes go. Read it
before you name, place or move a picture.

## Find the render command

Look for how the app already makes its pictures: a Screenwall section in its README, a script or build task named
after Screenwall, and the code that lists each page's pictures: the page's listing. Done when you have the command and
every page's listing, or know the app has neither.

- **The app has one:** add the screen or state to its page's listing, with its made-up data beside the rest, and run
  the command for only the pages or groups you changed, as its README says. Other sessions may be drawing in the same
  checkout at the same time.
- **It has none:** set one up, as below.

### Setting one up

An app that already does it is the best start. If either of these is on this machine, read the Screenwall section of
its README, and the code it names, first:

- `~/StudioProjects/leo-applock-android` draws its Compose screens with Robolectric, with no emulator.
- `~/StudioProjects/leo-applock-ios` draws its SwiftUI screens in Simulators of its own, several runs at once.

If neither is there, those ways still suit those platforms. Either way, a new one does what both do:

- Every picture comes from the app's own screen code, fed made-up data on a fixed date, so a run changes a picture
  only when its screen changed. A screen that scrolls is drawn whole, as tall as its content.
- Each page's listing names its groups and pictures in order, with their notes. The page's note says which command
  draws it again and which file lists its pictures.
- One command draws every page it owns and replaces each one whole, notes included. The README says how to run it.
- Given pages or groups by their folders, the command draws and replaces only those. Several sessions may run it at
  once in one checkout, and each run finishes without breaking another: it has a device and folders of its own, or
  waits for the run before it.
- The drawing code stays out of the build users get, and git ignores the `screenwall` folder.

Done when one run of the command draws every screen the app's navigation can reach, each in its main states.

## Prototypes

An idea that isn't in the app yet goes on a page of its own, or on the app's Prototypes page if it has one. Write it
as screen code with made-up data, apart from the real screens, so it can later be folded in or thrown away. Its
options are groups, as in the guide's example.

## Look at the result

From the repo's root, run `screenwall . --no-open` in the background. It prints the project's address, such as
`http://localhost:4100/my-app`; a page's address adds its folder name without the number, such as
`/current`. If Screenwall is already running, for example from the Mac app, the command opens the project there,
prints the address and exits. If that one runs older code, the command takes its place, and its tabs reload. Open the
address within 2 minutes: Screenwall stops by itself once no tab has it open, so run the command again before each
later look.

Open the address in a browser you can drive. Done when each picture you drew shows on its page, in its row and order,
under the label you meant and at the same scale as the rest, and nothing shows at the bottom as loose or skipped.

If `screenwall` isn't found, `npm run skill` in Screenwall's repo puts it on the PATH. To find that repo,
`readlink ~/.claude/skills/screenwall` shows the skill's folder inside it.

## Address comments

The user leaves comments in Screenwall on a spot of a picture, a group or a page, and you answer them with
`screenwall comments`, run in the app's folder. Change comments only through that command; its `--help` has the rest.

1. Run `screenwall comments` to list the comments waiting on you, or `screenwall comments current/settings` for only
   the part the user gave you. Each comes with an id, the picture's path now, a copy of the picture as it was when the
   comment was written (`Then:`), the spot, and every message.
2. Fix each comment in the screen's code and draw the pictures again, in whatever order suits the work. Open the
   comment's copy to see what it meant: a pin marks a spot, and a redraw since may have moved what was there.
3. Look at each fix in the picture you drew, then answer with the id as listed: `ready` with what you changed once the
   picture shows the fix, or `reply` with a question when the comment is unclear, or with why you can't do it.
4. When you rename a picture, group or page, move its comments with it:
   `screenwall comments move current/settings/password_set current/settings/password_saved`.
5. If an answer is refused because the user changed the comment since you listed it, take in what changed and answer
   again with the new id the command prints.

Done when one more `screenwall comments` at the end, for the same part if you were given one, says no comments wait
on you: comments that came in while you worked are yours too.

## Point at pictures

Name a picture by its path, like `screenwall/1_current/3_settings/2_password_set.png`, which is what Screenwall's
Copy path button gives the user. The file name without its extension is the picture's name in the listing, so a
search of the code for it finds where it's drawn. When you finish, list the paths you added or changed, and the
page's address.
