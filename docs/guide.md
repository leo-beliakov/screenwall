# Making pictures for Screenwall

Screenwall shows the pictures in a folder, arranged and labelled by how the folder is laid out. It doesn't care how
the pictures were made: rendered previews, snapshot tests, a script, or screenshots dropped in by hand all work. This
page is for anyone, person or agent, who makes pictures for it.

## Where they go

A folder called `screenwall` at the root of the app's repo. Opening the repo in Screenwall shows that folder.

Whether the folder is kept in git is up to each app.

## How the folder is laid out

```
screenwall/
  <page>/
    <group>/
      <picture>
```

- **Page:** a set of screens you look at together, like the app as it is now, the next iteration, or one new feature.
  Screenwall doesn't care what a page means; it's just a name.
- **Group:** one screen or one flow, shown as a row: Home in each of its states, or the onboarding steps in order.
- **Picture:** one state or one step.

For example:

```
screenwall/
  1_current/
    1_onboarding/
      1_welcome.png
      2_permissions.png
      3_device_owner.png
    2_home/
      1_no_schedules.png
      2_work_blocking.png
      3_on_a_break.png
    3_settings/
      1_no_password.png
      2_password_set.png
  2_NFC_unlock/
    note.md
    1_option_A/
      1_tap_the_tag.png
    2_option_B/
      1_big_button.gif
```

This shows two pages, "Current" and "NFC unlock". On Current, the rows are "Onboarding" (Welcome, Permissions,
Device owner), then "Home", then "Settings".

## Sub-pages

When a page grows too long, split it into sub-pages: a page of references to other apps, say, with one sub-page per
app. A folder inside a page that holds only folders, no pictures, is a sub-page, and its folders are its groups:

```
screenwall/
  9_references/
    note.md
    1_app_one/
      1_setup/
        1_welcome.png
      2_blocked/
        1_blocked_app.png
    2_app_two/
      1_main/
        1_home.png
```

Screenwall lists "App one" and "App two" under "References" in its sidebar, where they fold away, and the References
page shows a row for each. A sub-page's address is its page's plus its own name, like `references/app_one`.

- Sub-pages don't nest: inside a sub-page, every folder is a group.
- A folder that holds pictures is a group, even if it holds folders too.
- A page can have groups of its own beside its sub-pages, in folder order.

## Names

- Underscores become spaces: `no_schedules` shows as "No schedules".
- The first letter shows as a capital. Everything else stays as you typed it, dashes included: `NFC_unlock` shows as
  "NFC unlock" and `wi-fi_off` as "Wi-fi off".
- A number and an underscore at the start set the order and aren't shown: `2_home` shows as "Home", second. Numbered
  names come first, lowest number first (2 before 10); names without a number follow, A to Z. `2-step_check` has no
  underscore after its number, so it shows as "2-step check" and sorts with the names without a number.
- Folders follow the same rules as pictures.
- Keep names stable. A name is how people and agents point at a picture, and how comments find it. Renumbering to
  change the order is fine; renaming is for when the meaning changes.

## Picture files

- PNG, JPEG, WebP, or GIF for an animation. Other files are ignored, and so is anything whose name starts with a dot.
- Make every picture of a project at the same scale: the same device size and pixel density. Screenwall shows them all
  at one scale, so a dialog saved on its own looks smaller than a full screen, as it really is.
- One picture per state. Show the status bar in all of them or in none.

## Notes

A `note.md` in a page or sub-page folder shows at the top of that page. One in a group folder shows above that
group's pictures. Use notes to explain an idea: what changed, which option you'd pick and why. Keep them short; bold,
italics, lists, links and code work.

For example, `2_NFC_unlock/note.md`:

> Unlock a break by tapping the NFC tag instead of typing the password. Two options; B is my pick, because the button
> is easier to hit.

Notes sit next to the pictures, so a tool that empties the folder before each run deletes them too. Either have the
tool write the notes as well, or have it replace only the pictures.

## What doesn't fit

Screenwall reads pages, their sub-pages, and groups. Anything else still shows up, last:

- Pictures straight inside a page folder: a box with no name at the bottom of that page.
- Pictures straight inside `screenwall`: a page called "Unsorted", last in the list. If `screenwall` has no folders at
  all, that's the only page, so a handful of screenshots dropped into an empty `screenwall` folder show up with no
  setup.
- Folders inside a group aren't shown; the bottom of the page says how many pictures were skipped.
- Empty folders show as an empty page or an empty row.

## Seeing them

From the repo's root:

```
screenwall .
```

An open Screenwall page updates by itself within a second or two of pictures changing. Agents can run
`screenwall . --no-open` and open the address it prints in their own browser. Screenwall stops by itself a few
seconds after its last tab closes, or after 2 minutes if no tab opens it, so run the command again to look later.

## Comments

In Screenwall you can leave comments on pictures, groups and pages for agents to address. They're kept in
`.screenwall/comments/` at the repo's root, next to `screenwall/`, so a render that empties `screenwall/` leaves them
alone. Agents read and answer them with `screenwall comments`.

## Pointing an agent at a picture

Use the picture's path: `screenwall/1_current/3_settings/2_password_set.png`. In Screenwall, clicking a picture opens
it large, with a button that copies this path.

To get pictures made for an app that has none yet, tell the agent: "Make Screenwall pictures of this app's screens.
The folder rules are in ~/screenwall/docs/guide.md", with the path of your own Screenwall folder. Claude Code with
Screenwall's skill installed (`npm run skill`) needs only the first sentence.
