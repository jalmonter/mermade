# Mermade

Arrange and style the Mermaid flowcharts in your Markdown files, right in VS Code.

Mermaid places everything for you, which often isn't what you want. Mermade lets you drag cards, route arrows, and change
styles. The text stays plain Mermaid in your Markdown, and the layout is saved next to it, in your repository. Anyone
without Mermade still sees a normal Mermaid diagram.

![The Mermade editor, with a flowchart's Mermaid text on the left and its cards arranged on a canvas](https://raw.githubusercontent.com/jalmonter/mermade/main/docs/editor-light.png)

## Get started

1. Open a Markdown file that has a Mermaid flowchart.
2. Choose **Edit layout** above it, or run **Mermade: Edit Mermaid Layout** from the command palette.
3. Drag the cards where you want them, then save with `Cmd+S` or `Ctrl+S`.

## Features

- **Build on the canvas:** add cards and shapes from the toolbox, drag from a card's side to connect it, and press Delete to
  remove things. Mermade writes the Mermaid for you.
- **Type right on the canvas:** double-click a card, arrow or group title, or press Enter. Press Tab to add the next connected
  card, so you can sketch a whole flow from the keyboard.
- **Copy and rearrange:** copy, paste and duplicate cards with their arrows, drag the end of an arrow to another card, and
  change a card's shape. Pasting into a text file gives plain Mermaid.
- **Line things up:** guides appear while you drag, and selected cards can be aligned, spaced evenly or tidied up. Turn the
  whole diagram to run down instead of right. You see a new arrangement before you keep it.
- **Copy as an image:** paste a diagram straight into a chat, slide or document.
- **Group cards:** select several with Cmd or Ctrl and click **Group**. Drag cards in and out of a group, and click its title
  to rename, ungroup or delete it.
- **Preview the whole file:** VS Code's Markdown preview draws your flowcharts with their saved layouts. Drag cards to look
  around, which saves nothing, or right-click a diagram to edit it.
- **Drag and snap:** move cards on a grid, and choose where each arrow starts and ends.
- **Edit both ways:** change the diagram on the canvas or in its text, with one shared undo.
- **Themes and styles:** pick one of seven themes, change colors and card styles, and use them for every diagram in the
  repository. Diagrams have separate colors for light and dark pages.
- **Pills and slots:** choose **Pill card** or **Slot card**, and write their text in square brackets on the
  last line of the label, such as `["Payment service<br/>[Payment cache]"]`.
- **Icons:** give any card one of 34 built-in icons.
- **Mermaid colors in Markdown:** flowcharts are highlighted in your Markdown files and in the editor.
- **Export:** save a diagram as a PNG or SVG image.
- **Classic view:** see how Mermaid itself draws the same diagram.

## What it saves

Saving adds a name to the diagram, and writes its layout to a `.mermade` folder at the top of the repository:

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

Commit both along with your Markdown. Outside a Git repository, the folder goes next to the Markdown file.

## Good to know

- Mermade edits flowcharts. Other Mermaid diagrams, such as sequence diagrams, are left alone.
- In the Markdown preview, flowcharts you haven't saved yet are placed automatically. Other diagrams are left to VS Code.
- The extension needs a trusted folder on your computer, because it reads and writes files there.
- If you close a diagram with unsaved changes, Mermade offers to save them. Closing the whole window loses them.
- To turn off the colors in Markdown, set `editor.semanticHighlighting.enabled` to `false` for Markdown.

## Help

Report problems and ideas on [GitHub](https://github.com/jalmonter/mermade/issues). Mermade is free and open source, under
the [MIT license](https://github.com/jalmonter/mermade/blob/main/LICENSE).
