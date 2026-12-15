# Screenwall

Shows an app's screens side by side in your browser, Figma style, from a folder of pictures the app makes itself. It
works for any project on any platform, as long as the pictures follow a few folder rules.

Stage 1 is built. Screenwall is a working name.

- [docs/spec.md](docs/spec.md): what stage 1 does.
- [docs/guide.md](docs/guide.md): the folder rules, for people and agents who make the pictures.
- [skills/screenwall/SKILL.md](skills/screenwall/SKILL.md): how Claude Code makes the pictures, looks at them and
  points at them.

## Running it

Needs Node 24 or later, which runs the TypeScript directly.

```bash
git clone https://github.com/leo-beliakov/screenwall.git
cd screenwall
npm install
npm run build
npm link
```

`npm link` makes the `screenwall` command work in any folder. Then, from an app's repo, run `screenwall .`, or try
the example with `screenwall examples/demo`. Add `--no-open` to print the address instead of opening a browser tab.
It stops by itself a few seconds after you close its last tab, or with Ctrl+C.

On the Mac it can also be opened like any app. After the steps above, `npm run mac-app` puts a Screenwall app in
`~/Applications` (it needs Xcode for the icon). Open it from Spotlight or the Dock to get the start screen, where you
pick any project. Closing the last Screenwall tab stops Screenwall and the app quits with it; quitting the app stops
it too. Run `npm run mac-app` again after moving this folder or Node.

For Claude Code, `npm run skill` adds the Screenwall skill to `~/.claude/skills`, as a link to `skills/screenwall`
here. Claude in any repo on this Mac then knows how to make the pictures, look at them and point at them, without
being told where the guide is. It runs `npm link` too, because the skill uses the command. Run it again after moving
this folder.

## Working on Screenwall

- `npm run dev`: the page with hot reload at http://127.0.0.1:5173, with Screenwall's server behind it.
- `npm test`: reading folders, labels and order, the server's safety rules, and the command.
- `npm run check`: the type check.
- `npm run demo`: makes the example pictures in `examples/demo` again (the JPEG needs macOS's `sips`).

```
bin/screenwall.ts     the command
src/server/           reading folders, watching, serving
src/web/              the page
mac/                  the Mac app; make-app.sh makes it
skills/screenwall/    the skill for Claude Code; its guide.md links to docs/guide.md
examples/demo/        the example project; examples/make-demo.ts makes its pictures
```
