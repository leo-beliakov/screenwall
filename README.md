# Screenwall

Shows an app's screens side by side in your browser, Figma style, from a folder of pictures the app makes itself. It
works for any project on any platform, as long as the pictures follow a few folder rules.

Stage 1 is built. Screenwall is a working name.

- [docs/spec.md](docs/spec.md): what stage 1 does.
- [docs/guide.md](docs/guide.md): the folder rules, for people and agents who make the pictures.

## Running it

Needs Node 24 or later, which runs the TypeScript directly.

```bash
npm install
npm run build
npm link
```

`npm link` makes the `screenwall` command work in any folder. Then, from an app's repo, run `screenwall .`, or try
the example with `screenwall examples/demo`. Add `--no-open` to print the address instead of opening a browser tab.
Stop it with Ctrl+C.

On the Mac it can also be opened like any app. After the steps above, `npm run mac-app` puts a Screenwall app in
`~/Applications` (it needs Xcode for the icon). Open it from Spotlight or the Dock to get the start screen, where you
pick any project; quit it to stop Screenwall. Run `npm run mac-app` again after moving this folder or Node.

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
examples/demo/        the example project; examples/make-demo.ts makes its pictures
```
