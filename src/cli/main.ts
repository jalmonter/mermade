#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { version } from '../../package.json';
import { HELP, readArgs, UsageError } from './args';
import { closeBrowser } from './browser';
import { describe, describeProblems } from './describe';
import { countDiagrams, readDataUrl, run, type Opened } from './diagrams';
import guide from './guide.md?raw';
import { serve } from './mcp';

/** Returns whether everything is fine. */
async function main(): Promise<boolean> {
  const command = readArgs(process.argv.slice(2));
  switch (command.name) {
    case 'help':
      console.log(HELP);
      return true;
    case 'version':
      console.log(version);
      return true;
    case 'guide':
      console.log(guide.trimEnd());
      return true;
    case 'mcp':
      serve(process.cwd());
      return true;
    case 'check':
    case 'inspect': {
      const found: Opened[] = [];
      for (const file of command.files) {
        const count = command.diagram === undefined ? await countDiagrams(file) : 0;
        const numbers = command.diagram === undefined ? Array.from({ length: count }, (_, i) => i + 1) : [command.diagram];
        for (const diagram of numbers) {
          try {
            found.push(await run({ file, diagram }));
          } catch (error) {
            throw new Error(`${file}, diagram ${diagram}: ${messageOf(error)}`, { cause: error });
          }
        }
      }
      const isCheck = command.name === 'check';
      if (command.json) {
        const data = isCheck
          ? found.map(({ file, diagram, heading, problems }) => ({ file, diagram, heading, problems }))
          : found;
        console.log(JSON.stringify(data, undefined, 2));
      } else if (found.length === 0) console.log('There are no Mermaid flowcharts in there.');
      else console.log(found.map(isCheck ? describeProblems : describe).join('\n'));
      return !isCheck || found.every(({ problems }) => problems.length === 0);
    }
    case 'render': {
      const { place, output, mode, scale } = command;
      const format = output.toLowerCase().endsWith('.svg') ? 'svg' : 'png';
      const { image } = await run({ ...place, mode, image: { format, scale } });
      await writeFile(output, readDataUrl(image!));
      console.log(`Saved ${output}`);
      return true;
    }
    case 'tidy': {
      const { place, cards, direction } = command;
      console.log(describeProblems(await run({ ...place, change: { cards, direction } })));
      return true;
    }
    case 'place':
      console.log(describeProblems(await run({ ...command.place, change: { edits: [command.edit] } })));
      return true;
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

try {
  // Set instead of exiting, so that long output is written to the end.
  if (!(await main())) process.exitCode = 1;
} catch (error) {
  console.error(
    `mermade: ${messageOf(error)}${error instanceof UsageError ? '\nRun "mermade help" to see what it can do.' : ''}`,
  );
  process.exitCode = 2;
}
if (process.argv[2] !== 'mcp') await closeBrowser();
