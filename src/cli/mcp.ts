import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';
import { version } from '../../package.json';
import { readEdit } from '../core/edits';
import { DIRECTIONS } from '../core/parse';
import { HANDLES } from '../core/workspace';
import { closeBrowser } from './browser';
import { describe, describeProblems } from './describe';
import { run } from './diagrams';
import guide from './guide.md?raw';

/** Larger images are made smaller by most models anyway. */
const MAX_SIDE = 1568;

const place = {
  file: z.string().describe('Path of a Markdown file, from the folder the server was started in'),
  diagram: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('Which flowchart in the file, counted from 1. Only needed if there are several'),
};
const page = z.enum(['light', 'dark']).optional().describe('The kind of page to draw it for. The default is light');
const offset = z.number().nullable().optional();
const edit = z.union([
  z.strictObject({
    card: z.string().describe('ID of the card to move or resize'),
    x: z.number().optional().describe('Left edge'),
    y: z.number().optional().describe('Top edge'),
    side: z.enum(HANDLES).optional().describe('Puts it on this side of `of`, with their centers in line. Use this or x and y'),
    of: z.string().optional().describe('ID of another card or a group'),
    gap: z.number().optional().describe('Distance from `of`. The default is 64'),
    width: offset.describe('Null makes it automatic again'),
    height: offset.describe('A minimum. Null makes it automatic again'),
  }),
  z.strictObject({
    arrow: z.string().describe('ID of the arrow, such as a->b#0'),
    from: z
      .string()
      .nullable()
      .optional()
      .describe('Side it leaves from, with an optional shift along it, such as right-26. Null is automatic'),
    to: z.string().nullable().optional().describe('Side it arrives at, written the same way'),
    lane: offset.describe('Moves its middle stretch right or down, from halfway. Null is automatic'),
    label: z
      .object({ x: z.number(), y: z.number() })
      .nullable()
      .optional()
      .describe('Moves its label from the middle. Null is automatic'),
  }),
]);

/** Serves the tools on standard input and output. Files outside `folder` can't be read or changed. */
export function serve(folder: string): void {
  serveStdio(
    () => {
      const server = new McpServer({ name: 'mermade', version }, { instructions: guide });
      const answer = async (options: Omit<Parameters<typeof run>[0], 'within'>, isDetailed: boolean) => {
        try {
          const result = await run({ ...options, within: folder });
          const [, data] = result.image?.split(',') ?? [];
          return {
            content: [
              { type: 'text' as const, text: isDetailed ? describe(result) : describeProblems(result) },
              ...(data ? [{ type: 'image' as const, mimeType: 'image/png', data }] : []),
            ],
          };
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          return { isError: true, content: [{ type: 'text' as const, text }] };
        }
      };
      const image = { format: 'png', maxSide: MAX_SIDE } as const;

      server.registerTool(
        'inspect_diagram',
        {
          description: 'Lists where every card, group, arrow and label of a flowchart is, and what is hard to read.',
          inputSchema: z.object(place),
          annotations: { readOnlyHint: true },
        },
        (options) => answer(options, true),
      );
      server.registerTool(
        'render_diagram',
        {
          description: 'Draws a flowchart with its saved layout. Returns a picture, and what is hard to read.',
          inputSchema: z.object({ ...place, page }),
          annotations: { readOnlyHint: true },
        },
        ({ page: mode, ...options }) => answer({ ...options, mode, image }, false),
      );
      server.registerTool(
        'edit_layout',
        {
          description:
            'Moves and resizes cards and reroutes arrows, then saves the Markdown file. Edits are applied in order, and nothing is saved if one fails. Returns a picture and what is hard to read. To change the text, cards or arrows themselves, edit the Mermaid code in the file.',
          inputSchema: z.object({ ...place, edits: z.array(edit).min(1), page }),
        },
        ({ page: mode, edits, ...options }) => {
          try {
            return answer({ ...options, mode, image, change: { edits: edits.map(readEdit) } }, false);
          } catch (error) {
            return { isError: true, content: [{ type: 'text', text: (error as Error).message }] };
          }
        },
      );
      server.registerTool(
        'tidy_diagram',
        {
          description:
            'Arranges all cards of a flowchart again, or only some, then saves the Markdown file. Replaces their places. Returns a picture and what is hard to read.',
          inputSchema: z.object({
            ...place,
            cards: z.array(z.string()).min(1).optional().describe('IDs of the cards to arrange. The default is all of them'),
            direction: z.enum(DIRECTIONS).optional().describe('Also changes the direction of the whole diagram'),
            page,
          }),
        },
        ({ page: mode, cards, direction, ...options }) =>
          answer({ ...options, mode, image, change: { cards, direction } }, false),
      );
      return server;
    },
    { onerror: (error) => console.error(`mermade: ${error.message}`) },
  );
  // Nothing else ends the browser once the client is gone.
  process.stdin.once('close', () => void closeBrowser());
}
