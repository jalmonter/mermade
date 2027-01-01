# Changelog

## 0.3.1

- The link above a flowchart is now called **Edit diagram**, and the command **Edit Mermaid Diagram**.

## 0.3.0

- Arrows go around cards instead of behind them, and arrows between the same two cards no longer cover each other.
- The middle of an arrow can be moved. Diagrams that use this need this version of Mermade to open, and so does
  `.mermade/styles.json` once this version has changed it.
- Arrow labels move along their arrow to where they can be read, unless you placed them.
- Cards have dark colors on dark pages. Card styles with colors of your own look the same as before.
- Cards with a style keep their Mermaid shape, such as a database or a decision. Pill cards and slot cards stay rectangles.
- Arrows reach the outline of slanted shapes, and no longer have small kinks between cards that are close together.
- The panel for an arrow says when a shift is too large for its side.
- There is also a command line tool, `@jalmonter/mermade` on npm, which checks, draws and arranges diagrams, and lets AI models do the same.

## 0.2.1

- When choosing Pill card or Slot card turns text in square brackets into a pill or slots, you can keep it as text.
- On Linux, the edge of the code panel can be dragged right after a double-click.
- The bar for arranging cards no longer counts selected cards that are gone.

## 0.2.0

- Layouts are now saved inside the Mermaid block, as comments, so a diagram and its layout stay together when you copy or
  move them. Diagrams don't need a name any more. Mermade no longer reads the files in `.mermade/layouts`, so diagrams saved
  with 0.1.0 are placed automatically until you arrange and save them again.
- Pasting or importing a block with a layout also brings its layout.
- Diagrams in Markdown files that Git ignores can be edited too.

## 0.1.0

The first version.

- Edit the layout and styles of the Mermaid flowcharts in Markdown files.
- Save layouts and shared styles in the repository's `.mermade` folder.
- Seven themes that blend into light and dark pages.
- Build diagrams on the canvas with a toolbox.
- Type on cards, arrows and groups in place, and press Tab to add the next card.
- Copy, paste and duplicate cards, move arrows to other cards, and change shapes.
- Line cards up with guides, align and space them, tidy up, and change the diagram's direction.
- Copy a diagram as an image.
- Group cards, and drag them in and out of groups.
- Draw flowcharts in VS Code's Markdown preview, with their saved layouts.
- Highlight flowcharts in Markdown.
- Export diagrams as PNG or SVG images.
