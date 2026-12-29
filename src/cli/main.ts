#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { version } from '../../package.json';
import { findRoot, Repository } from '../repository/repository';
import { startServer } from './server';

const DEFAULT_PORT = 4747;
const HELP = `Usage: mermade [folder] [options]

Opens an editor for the Mermaid flowcharts in a repository's Markdown files.
Layouts are saved in its .mermade folder.

Options:
  -p, --port <number>  Port to use (default ${DEFAULT_PORT}, or any free one)
      --no-open        Don't open the browser
  -v, --version        Show the version
  -h, --help           Show this help
`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string', short: 'p' },
      'no-open': { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(version);
  if (positionals.length > 1) throw new Error('Give one folder at most.');
  const port = Number(values.port ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`"${values.port}" isn't a valid port.`);
  const folder = resolve(positionals[0] ?? '.');
  if (!(await stat(folder).catch(() => undefined))?.isDirectory()) throw new Error(`There is no folder at ${folder}.`);

  const root = await findRoot(folder);
  const server = await startServer(new Repository(root), fileURLToPath(new URL('./ui', import.meta.url)), port);
  const url = `http://localhost:${(server.address() as AddressInfo).port}/`;
  console.log(`Mermade is open at ${url}\nEditing diagrams in ${root}\nPress Ctrl+C to stop.`);
  if (!values['no-open']) openBrowser(url);
}

function openBrowser(url: string) {
  const [command, ...args] =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  // Without a browser to open, the printed address still works.
  spawn(command, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

main().catch((error: unknown) => {
  console.error(`mermade: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
