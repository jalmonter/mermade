import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import type { Edit } from '../core/edits';
import type { Inspection } from '../core/inspect';
import type { Direction } from '../core/parse';
import type { PageMode } from '../core/styles';
import type { OpenedDiagram } from '../repository/api';
import { findFlowcharts } from '../repository/markdown';
import { findRoot, Repository } from '../repository/repository';
import { openPage, type OpenPage } from './browser';

/** What the commands and the MCP server do with a diagram in a Markdown file. */

export interface Place {
  file: string;
  /** Counts the flowcharts in the file from 1. Only needed if there are several. */
  diagram?: number;
}
export interface Image {
  format: 'png' | 'svg';
  scale?: number;
  maxSide?: number;
}
export interface Opened extends Inspection {
  file: string;
  diagram: number;
  heading?: string;
}

/** The repository of a file, and the file's path in it. `within` is a folder that the file has to be in. */
async function locate(file: string, within?: string): Promise<{ repository: Repository; path: string }> {
  const folder = await realpath(dirname(resolve(within ?? '.', file))).catch(() => undefined);
  if (!folder) throw new Error(`${file} doesn't exist.`);
  if (within !== undefined) {
    const top = await realpath(within);
    if (folder !== top && !folder.startsWith(top + sep)) throw new Error(`${file} is outside ${top}.`);
  }
  const root = await findRoot(folder);
  return {
    repository: new Repository(root),
    path: relative(root, join(folder, basename(file)))
      .split(sep)
      .join('/'),
  };
}

/** How many flowcharts a file has. */
export async function countDiagrams(file: string, within?: string): Promise<number> {
  return (await list(file, within)).found.length;
}

async function list(file: string, within?: string) {
  const { repository, path } = await locate(file, within);
  const text = await readFile(join(repository.root, path), 'utf8').catch(() => undefined);
  if (text === undefined) throw new Error(`${file} doesn't exist.`);
  return { repository, path, found: findFlowcharts(text) };
}

async function find({ file, diagram }: Place, within?: string) {
  const { repository, path, found } = await list(file, within);
  if (found.length === 0) throw new Error(`${file} has no Mermaid flowcharts.`);
  if (diagram === undefined && found.length > 1) {
    const names = found.map(({ heading, line }, i) => `${i + 1} (line ${line}${heading ? `, under "${heading}"` : ''})`);
    throw new Error(`${file} has ${found.length} flowcharts. Choose one: ${names.join(', ')}.`);
  }
  const number = diagram ?? 1;
  const block = found[number - 1];
  if (!block) throw new Error(`${file} has no flowchart ${number}. It has ${found.length}.`);
  return { repository, number, opened: await repository.open({ file: path, index: block.index }) };
}

interface Options extends Place {
  within?: string;
  mode?: PageMode;
  image?: Image;
  /** Changes the diagram, which is then saved. */
  change?: { edits: Edit[] } | { cards?: string[]; direction?: Direction };
}

/** Opens a diagram, changes and saves it if asked to, and describes the result. */
export async function run({ within, mode = 'light', image, change, ...place }: Options): Promise<Opened & { image?: string }> {
  const { repository, number, opened } = await find(place, within);
  const page = await openPage(mode);
  try {
    await page.open({ block: opened.block, styles: opened.styles, mode });
    if (change) {
      await ('edits' in change ? page.edit(change.edits) : page.tidy(change));
      await save(repository, opened, page);
    }
    const inspection = await page.inspect();
    return {
      file: place.file,
      diagram: number,
      heading: opened.heading,
      ...inspection,
      image: image && (await page.capture(image.format, image)),
    };
  } finally {
    await page.close();
  }
}

async function save(repository: Repository, { file, index, block, styles }: OpenedDiagram, page: OpenPage): Promise<void> {
  await repository.save({ file, index, block: await page.block(), styles, base: { block, styles } });
}

export const readDataUrl = (url: string): Buffer => {
  const [, encoding, data] = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url)!;
  return encoding ? Buffer.from(data, 'base64') : Buffer.from(decodeURIComponent(data));
};
