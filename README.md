# Mermade

[![CI](https://github.com/jalmonter/mermade/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jalmonter/mermade/actions/workflows/ci.yml)
[![Browser tests](https://github.com/jalmonter/mermade/actions/workflows/browser-tests.yml/badge.svg?branch=main)](https://github.com/jalmonter/mermade/actions/workflows/browser-tests.yml)
[![Version 0.3.1](https://img.shields.io/badge/version-0.3.1-blue)](https://github.com/jalmonter/mermade/releases)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/jalmonter.mermade-vscode.svg)](https://marketplace.visualstudio.com/items?itemName=jalmonter.mermade-vscode)
[![npm version](https://img.shields.io/npm/v/@jalmonter/mermade)](https://www.npmjs.com/package/@jalmonter/mermade)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Arrange and style the Mermaid flowcharts in your Markdown files, and keep them as plain Mermaid.

Mermaid places everything for you, which often isn't what you want. Mermade lets you drag cards, route arrows, and
change styles. The layout is saved with the diagram, as comments inside its Mermaid block. Anyone without Mermade still sees
a normal Mermaid diagram.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jalmonter/mermade/main/docs/editor-dark.png">
  <img alt="The Mermade editor, with a flowchart's Mermaid text on the left and its cards arranged on a canvas" src="https://raw.githubusercontent.com/jalmonter/mermade/main/docs/editor-light.png">
</picture>

**[Try it in your browser](https://jalmonter.github.io/mermade/)**, or [use it in VS Code](#edit-diagrams-in-vs-code) to edit the diagrams in your files.

## How it works

```mermaid
flowchart LR
  author["You<br/>Write or draw"]:::plainCard
  editor["Mermade<br/>In VS Code or a browser"]:::mainCard
  subgraph repo["Your repository"]
    doc["README.md<br/>[Mermaid text] [Layout]"]:::slotCard
    saved[".mermade/<br/>[Shared styles]"]:::pillCard
  end
  plain["Without Mermade<br/>Plain Mermaid"]:::plainCard
  arranged["With Mermade<br/>Your layout and style"]:::mainCard

  author --> editor
  editor -- "Text and layout" --> doc
  editor -- "Styles" --> saved
  doc --> plain
  doc --> arranged
  saved --> arranged

  %% mermade layout 1
  %% @author 0,152 160x80 icon=user
  %% @editor 216,152 208x80 icon=sparkles
  %% @doc 536,40 224x112 icon=document
  %% @saved 536,240 224x96 icon=folder
  %% @plain 856,56 224x80 icon=globe
  %% @arranged 856,248 224x80 icon=star
  %% @editor->doc#0 top>left
  %% @editor->saved#0 bottom>left
  %% mermade end
```

GitHub draws this one as plain Mermaid. The picture at the top is the same block, drawn by Mermade.

## Edit diagrams in VS Code

1. Install [Mermade from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=jalmonter.mermade-vscode), or run
   `code --install-extension jalmonter.mermade-vscode`.
2. Open a Markdown file and choose **Edit diagram** above a flowchart.

Saving adds the layout to the end of the Mermaid block, as comments that Mermaid ignores:

````markdown
```mermaid
flowchart LR
  a["Order"] --> b["Payment"]

  %% mermade layout 1
  %% @a 0,16 160x80 icon=user
  %% @b 256,16 160x80
  %% mermade end
```
````

There is one line for each card, so changes are easy to review, and a diagram keeps its layout when you copy the block
somewhere else. VS Code's Markdown preview then shows the diagram with its saved layout. To give every
diagram the same look, pick a theme or change a style in the editor and choose **Use for all diagrams**. That is
saved in `.mermade/styles.json`, which you should commit too.

The [extension's README](src/vscode/static/README.md#what-it-saves) explains the lines of arrows.

## Edit a diagram in your browser

The [web editor](https://jalmonter.github.io/mermade/) needs no installation. Paste a flowchart into the code panel, arrange it,
and use the **File** menu to export an image, the Mermaid text, or a file you can import again later. Your diagram stays in
your browser and isn't uploaded.

## Use it from the command line, or with an AI model

The command line tool checks, draws and arranges the diagrams in Markdown files. It needs [Node](https://nodejs.org) 20.12 or
later, and Chrome or Edge, which it uses without a window to measure text.

```sh
npm install --global @jalmonter/mermade

mermade check README.md docs/*.md            # lists what is hard to read, and fails if there is anything
mermade inspect README.md --json             # where every card, arrow and label is
mermade render README.md -o diagram.png --page dark
mermade place README.md db --right-of api --gap 170
mermade tidy README.md                       # arranges all the cards again
```

`check` finds arrows behind cards or on top of each other, labels that are in the way, cards that overlap, titles that wrap,
and settings that have no effect. `mermade help` lists every option.

`mermade mcp` lets an AI model do the same: it can read a diagram, change its layout, and see a picture of the result with
the remaining problems. It only reads and changes files in the folder it runs in. In Claude Code, for example:

```sh
claude mcp add mermade -- npx -y @jalmonter/mermade mcp
```

`mermade guide` prints the short explanation of the layout lines that models get.

## Contribute

Bug reports, ideas, and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project, run
each part, and test a change.

## License

[MIT](LICENSE). Each build also includes the licenses of the libraries in it, in `THIRD-PARTY-LICENSES.md`.

The canvas is built with [React Flow](https://reactflow.dev), and diagrams are read by [Mermaid](https://mermaid.js.org).
