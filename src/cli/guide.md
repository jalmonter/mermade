# Mermade layouts

Mermade saves the layout of a Mermaid flowchart as comments at the end of its Mermaid block. Mermaid ignores them.

```
flowchart LR
  web["Website"]:::mainCard -- "orders" --> db[("Orders")]

  %% mermade layout 1
  %% @web 0,16 160x80 icon=globe
  %% @db 424,16 160x icon=database
  %% @web->db#0 right-10>left label=0,-18
  %% mermade end
```

Keep the first and last line, and only one line for each card or arrow. Anything without a line is placed automatically, so
leave out what you don't need. `mermade layout 2` is the same, and is needed when an arrow has a `lane`.

## Cards

`@id x,y WIDTHxHEIGHT icon=name`

- `x,y` is the top left corner. x grows to the right, and y grows downward.
- The size is optional, and so is each half: `160x` and `x80`. Without a width, the card fits its text. The height is a minimum.
- Pick a style with a class in the Mermaid code: `:::plainCard`, `:::mainCard`, `:::accentCard`, `:::pillCard` or
  `:::slotCard`. A card with one of the first three keeps its Mermaid shape, such as a database's `[(…)]`.
- The first line of a label is the title. The rest, after `<br/>`, is the subtitle.
- Groups are subgraphs. They have no line, because they always fit their cards: 24 around them, and 28 more at the top.

## Arrows

`@from->to#0 side+shift>side+shift lane=40 label=dx,dy`

- The number counts arrows between the same two cards, in the same direction, from 0.
- `right>left` says which side the arrow leaves from and arrives at: `top`, `right`, `bottom` or `left`.
- A shift moves an end along its side, right or down from the middle: `right-26>left+6`. It can't reach past the corners.
  Diamonds and circles only have the middle.
- `lane` moves the middle stretch right or down, from halfway between the cards. Arrows with a single turn don't have one.
- `label` moves the label right and down, from the middle of the arrow.

Without these, arrows pick the closest sides, go around cards, and stay apart from other arrows between the same two cards.
Labels move along their arrow to a free place. What you set stays as you set it, so set as little as possible.

## A good way to work

1. Draw the diagram and look at it.
2. Fix the reported problems. Move cards first, because arrows follow. Set an arrow's sides or lane only if that isn't enough.
3. Line up the centers of connected cards, so that their arrows are straight. Leave about 64 between cards, or the width of the
   label and 60 more if there is one.
4. Draw it again, and check it on a light and a dark page.
