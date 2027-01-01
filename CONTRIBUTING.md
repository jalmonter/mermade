# Contributing to Mermade

Bug reports, ideas, and pull requests are all welcome. For anything larger than a small fix, please open an issue first,
so we can agree on the approach before you spend time on it.

Please be kind and assume good intentions. Comments that insult or harass people will be removed.

## Report a problem

[Open an issue](https://github.com/jalmonter/mermade/issues/new/choose) with the smallest Mermaid diagram that shows the
problem. Issues are public, so replace any private names in it first. For security problems, follow
[SECURITY.md](SECURITY.md) instead.

## Set up

You need Git, [pnpm](https://pnpm.io/installation), and the Node version in `.nvmrc`. With nvm, run `nvm install` in this
folder.

```sh
git clone https://github.com/jalmonter/mermade.git
cd mermade
pnpm install
pnpm dev
```

`pnpm dev` runs the web editor, which updates as you change the code. Most of the code can be worked on there. To try the
VS Code extension, open this folder in VS Code and press `F5`. A second window opens with the extension. After a change, stop
it and press `F5` again. `pnpm package:vscode` makes a file in `output/vscode` that you can install with **Extensions: Install from
VSIX...** in the command palette.

## Find your way around

| Folder | What is in it |
| :--- | :--- |
| `src/core` | Everything that isn't about the screen: reading and changing Mermaid text, layouts, styles, and undo. No React. |
| `src/ui` | The editor's React components, shared by the web editor and VS Code |
| `src/repository` | Finding diagrams in Markdown files, and saving them |
| `src/vscode` | The VS Code extension, with its Markdown preview |
| `src/cli` | The command line tool and its MCP server. `page.tsx` draws diagrams in a browser without a window. |
| `e2e` | Browser tests |

This is how the parts work together:

```mermaid
flowchart LR
  subgraph repo["Your repository"]
    text["Markdown file<br/>[Mermaid text] [Layout]"]:::slotCard
    saved[".mermade/<br/>[Shared styles]"]:::pillCard
  end
  subgraph core["src/core"]
    edits["Text edits<br/>Change a few characters,<br/>then check the result"]:::accentCard
    parser["Parser<br/>Finds cards and arrows"]:::mainCard
    store["Store<br/>Text, layout, and undo"]:::mainCard
  end
  canvas["Canvas<br/>Drag, type, connect"]:::plainCard

  text --> parser
  parser --> store
  saved <-- "Styles" --> store
  store <-- "Moves" --> canvas
  canvas -- "New text" --> edits
  edits --> text

  %% mermade layout 1
  %% @text 0,152 224x112 icon=document
  %% @saved 0,336 224x96 icon=folder
  %% @edits 456,-4 240x104 icon=shield
  %% @parser 336,168 224x80 icon=search
  %% @store 608,168 224x80 icon=layers
  %% @canvas 968,168 208x80 icon=image
  %% @saved->store#0 right>bottom
  %% @canvas->edits#0 top>right
  %% @edits->text#0 left>top
  %% mermade end
```

A diagram's layout is saved in comments at the end of its Mermaid block, which `src/core/embed.ts` reads and writes. Moving a
card only changes its line there. Renaming, adding, or connecting cards changes the Mermaid text itself, which is then read
again like any other text. Cards without a saved position are placed automatically. `src/core/route.ts` decides where arrows
and their labels go, for the canvas and for the command line. In VS Code, the files only change when
you save.

Some rules matter more than the rest:

- **The Mermaid text belongs to its author.** An edit on the canvas replaces the smallest part it can. The result is read
  again, and refused unless exactly the requested change happened. See `src/core/build.ts` and `src/core/writeback.ts`.
- **Saved files keep working.** If you change a saved format, raise its version and add a migration in
  `src/core/migrations.ts`. Names and IDs that are saved in files never change.
- **Diagrams are untrusted.** Labels are shown as text, never as HTML.

## Check your change

```sh
pnpm check
```

This checks the formatting, looks for mistakes, checks the types, and runs the unit tests. `pnpm format` fixes the
formatting. GitHub runs the same checks on every pull request.

If you changed how something looks or behaves on screen, also run the browser tests if you can. They need a Mac or Linux with
Chrome and VS Code, and take a minute or two:

```sh
pnpm test:e2e        # everything
pnpm test:e2e app    # or one of app, vscode, cli
```

Their screenshots go in `e2e/output`. On Linux without a screen, put `xvfb-run -a -s '-screen 0 1280x1024x24'` in front. If you
can't run them, GitHub does it on your pull request.

## Open a pull request

- Keep it to one change, and add a test that fails without it. Core code has unit tests next to it, and things that need a
  browser go in `e2e`.
- Update the README files if people would notice the change.
- If the editor looks different, retake the README's pictures with `pnpm build && node scripts/picture.mjs`.
- Add a line to `src/vscode/static/CHANGELOG.md` if people who use the VS Code extension would notice.
- Write commit messages as [Conventional Commits](https://www.conventionalcommits.org), in 60 characters or less, such as
  `fix: keep arrows attached when a card moves`.

By contributing, you agree that your work is shared under the [MIT license](LICENSE).

## Release a version

For maintainers:

1. Run `pnpm set-version 0.2.0`, which updates the package, the extension, and the badge in the README. Add the version to
   the changelog, and commit that.
2. Create and push the tag `v0.2.0`.

GitHub then runs every test, and if they pass, it:

- creates a release with the VS Code extension attached,
- publishes the command line tool on npm, as `@jalmonter/mermade`,
- publishes the extension on the VS Code Marketplace.

If one of these fails, the others still go out. Fix the cause and rerun only the failed job. The web editor doesn't wait for a
release: every push to `main` publishes it.

There are no tokens to renew, because npm and the Marketplace trust this repository's `release.yml`. If you rename that file or
move the repository, change it in the package's settings on npmjs.com and under **Trusted Publishing** on the
[publisher's page](https://marketplace.visualstudio.com/manage) too.
