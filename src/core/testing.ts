import { ownLayout, readSharedStyles, withShared, type SharedStyles } from './repo';
import { VERSION } from './migrations';
import { deserializeLayout, type Layout } from './workspace';

/** Helpers for the tests, which describe layouts as JSON. */

export const openLayout = (json = `{ "version": ${VERSION}, "nodes": {}, "edges": {} }`, styles?: string): Layout =>
  withShared(deserializeLayout({ ...JSON.parse(json), diagramId: 'x' }), readSharedStyles(styles));

export const saveLayout = (layout: Layout, shared: SharedStyles): string =>
  JSON.stringify({ version: VERSION, ...ownLayout(layout, shared) });
