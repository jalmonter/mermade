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

`pnpm dev` runs the standalone editor, which updates as you change the code. Most of the code can be worked on there. To try
the others:

| Part | How to run it |
| :--- | :--- |
| VS Code extension | Open this folder in VS Code and press `F5`. A second window opens with the extension. After a change, stop it and press `F5` again. |
| Command line tool | `pnpm build:cli`, then `node dist-cli/cli.js <folder>` with a Git repository that has Markdown files |
| Browser extension | `pnpm build:extension`, then load the `dist-extension` folder in `chrome://extensions` |

## Find your way around

| Folder | What is in it |
| :--- | :--- |
| `src/core` | Everything that isn't about the screen: reading and changing Mermaid text, layouts, styles, and undo. No React. |
| `src/ui` | The editor's React components, shared by every version of Mermade |
| `src/repository` | Finding diagrams in Markdown files, and saving them |
| `src/cli`, `src/vscode`, `src/extension` | The command line tool, the VS Code extension, and the browser extension |
| `e2e` | Browser tests |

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

If you changed how something looks or behaves on screen, also run the browser tests if you can. They need a Mac with Chrome
and VS Code, and take a minute or two:

```sh
pnpm exec playwright-core install chromium   # once
pnpm test:e2e                                # everything
pnpm test:e2e app                            # or one of app, cli, github, vscode
```

Their screenshots go in `e2e/output`. Without a Mac, say so in the pull request, and a maintainer will run them.

## Open a pull request

- Keep it to one change, and add a test that fails without it. Core code has unit tests next to it, and things that need a
  browser go in `e2e`.
- Update the README files if people would notice the change.
- If the editor looks different, retake the README's pictures with `pnpm build:cli && node scripts/picture.mjs`.
- Add a line to `src/vscode/static/CHANGELOG.md` if people who use the VS Code extension would notice.
- Write commit messages as [Conventional Commits](https://www.conventionalcommits.org), in 60 characters or less, such as
  `fix: keep arrows attached when a card moves`.

By contributing, you agree that your work is shared under the [MIT license](LICENSE).

## Release a version

For maintainers:

1. Run `pnpm set-version 0.2.0`, which updates the package, both extensions, and the badge in the README. Add the version to
   the changelog, and commit that.
2. Create and push the tag `v0.2.0`.

GitHub then runs every test and creates a release with the VS Code and browser extensions attached.
