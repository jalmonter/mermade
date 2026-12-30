# Mermade

[![CI](https://github.com/jalmonter/mermade/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jalmonter/mermade/actions/workflows/ci.yml)
[![Browser tests](https://github.com/jalmonter/mermade/actions/workflows/browser-tests.yml/badge.svg?branch=main)](https://github.com/jalmonter/mermade/actions/workflows/browser-tests.yml)
[![Version 0.1.0](https://img.shields.io/badge/version-0.1.0-blue)](https://github.com/jalmonter/mermade/releases)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Arrange and style the Mermaid flowcharts in your Markdown files, and keep them as plain Mermaid.

Mermaid places everything for you, which often isn't what you want. Mermade lets you drag cards, route arrows, and
change styles. The text stays in your Markdown, and the layout goes in a `.mermade` folder next to it. Anyone without
Mermade still sees a normal Mermaid diagram.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editor-dark.png">
  <img alt="The Mermade editor, with a flowchart's Mermaid text on the left and its cards arranged on a canvas" src="docs/editor-light.png">
</picture>

**[Try it in your browser](https://jalmonter.github.io/mermade/)**, or [use it in VS Code](#edit-diagrams-in-vs-code) to edit the diagrams in your files.

## How it works

```mermaid
%% mermade: how-it-works
flowchart LR
  author["You<br/>Write or draw"]:::neutral
  editor["Mermade<br/>In VS Code or a browser"]:::orangeCard
  subgraph repo["Your repository"]
    doc["README.md<br/>[Mermaid text]"]:::cacheCard
    saved[".mermade/<br/>[Layout] [Styles]"]:::slotContainer
  end
  plain["Without Mermade<br/>Plain Mermaid"]:::neutral
  arranged["With Mermade<br/>Your layout and style"]:::orangeCard

  author --> editor
  editor -- "Text" --> doc
  editor -- "Layout" --> saved
  doc --> plain
  doc --> arranged
  saved --> arranged
```

GitHub draws this one as plain Mermaid. The picture at the top is the same text, with the layout saved in this repository's
`.mermade` folder.

## Edit diagrams in VS Code

The extension isn't on the VS Code Marketplace yet, so build it from this repository. That needs
[pnpm](https://pnpm.io/installation) and the Node version in `.nvmrc`.

1. Run `pnpm install` and `pnpm package:vscode`.
2. In VS Code, run **Extensions: Install from VSIX...** from the command palette and choose
   `output/vscode/mermade-vscode-<version>.vsix`.
3. Open a Markdown file and choose **Edit layout** above a flowchart.

Saving adds a name to the diagram and writes its layout:

````markdown
```mermaid
%% mermade: chat-flow
flowchart LR
  a --> b
```
````

```
.mermade/
  layouts/chat-flow.json
  styles.json              optional colors and styles for every diagram
```

Commit both along with your Markdown. VS Code's Markdown preview then shows the diagram with its saved layout. To give every
diagram the same look, pick a theme or change a style in the editor and choose **Use for all diagrams**.

## Edit a diagram in your browser

The [web editor](https://jalmonter.github.io/mermade/) needs no installation. Paste a flowchart into the code panel, arrange it,
and use the **File** menu to export an image, the Mermaid text, or a file you can import again later. Your diagram stays in
your browser and isn't uploaded. To share it, copy a link from the **File** menu: the diagram is inside the link itself.

## Contribute

Bug reports, ideas, and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project, run
each part, and test a change.

## License

[MIT](LICENSE). Each build also includes the licenses of the libraries in it, in `THIRD-PARTY-LICENSES.md`.

The canvas is built with [React Flow](https://reactflow.dev), and diagrams are read by [Mermaid](https://mermaid.js.org).
