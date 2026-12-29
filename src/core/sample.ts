import { newLayout, type EdgeLayout, type NodeLayout, type Workspace } from './workspace';

/** A made-up diagram for the tests, with every kind of card. Unlike the starter, it never has to change. */
export const SAMPLE = `flowchart LR
  new_order["New order<br/>Cart + address"]:::neutral
  checkout["Checkout<br/>Adds the taxes and<br/>a delivery date"]:::orangeCard
  packing["Packing<br/>Puts the items<br/>into the boxes"]:::orangeCard
  parcel["Parcel contents<br/>[Items] [Gift wrap] [Items]"]:::slotContainer
  payment["Payment service<br/>[Payment cache]"]:::cacheCard
  stock["Stock cache<br/>Skip known items"]:::kvBadge
  invoice["Invoice maker<br/>[Invoice cache]"]:::cacheCard
  delivery["Delivery van<br/>[Items] [Invoice] [Items]"]:::slotContainer

  new_order --> checkout
  checkout --> packing
  packing --> parcel
  new_order --> payment
  payment -- "Number of gift boxes" --> parcel
  payment -- "Paid amount" --> invoice
  parcel --- stock
  stock --> delivery
  invoice --> delivery
`;

/** A hand-made arrangement of the sample. Centers sit on the grid, so straight edges stay straight. */
export function sampleWorkspace(): Workspace {
  const nodes: Record<string, NodeLayout> = {
    new_order: { position: { x: 16, y: 24 }, size: { width: 160, height: 112 } },
    checkout: { position: { x: 222, y: 24 }, size: { width: 196, height: 112 } },
    packing: { position: { x: 466, y: 24 }, size: { width: 188, height: 112 } },
    parcel: {
      position: { x: 692, y: 24 },
      size: { width: 312, height: 112 },
      props: {
        slots: [
          { state: 'solid', weight: 1 },
          { state: 'dashed', weight: 2.2 },
          { state: 'solid', weight: 1 },
        ],
      },
    },
    payment: {
      position: { x: 222, y: 179 },
      size: { width: 196, height: 90 },
      props: { icon: 'database' },
    },
    stock: { position: { x: 772, y: 180 }, size: { width: 184, height: 56 }, props: { icon: 'database' } },
    invoice: {
      position: { x: 466, y: 291 },
      size: { width: 188, height: 90 },
      props: { icon: 'database' },
    },
    delivery: {
      position: { x: 692, y: 280 },
      size: { width: 312, height: 112 },
      props: {
        slots: [
          { state: 'solid', weight: 1 },
          { state: 'highlighted', weight: 2.2 },
          { state: 'solid', weight: 1 },
        ],
      },
    },
  };
  const edges: Record<string, EdgeLayout> = {
    'new_order->payment#0': { sourceHandle: 'bottom', targetHandle: 'left' },
    'payment->parcel#0': {
      sourceHandle: 'right',
      targetHandle: 'bottom',
      targetOffset: -120,
      labelOffset: { x: 0, y: -18 },
    },
    'payment->invoice#0': { sourceHandle: 'bottom', targetHandle: 'left', labelOffset: { x: 0, y: -18 } },
    'parcel->stock#0': { sourceOffset: 16 },
    'stock->delivery#0': { targetOffset: 16 },
  };
  return {
    mermaid: SAMPLE,
    layout: { ...newLayout(), nodes: new Map(Object.entries(nodes)), edges: new Map(Object.entries(edges)) },
  };
}
