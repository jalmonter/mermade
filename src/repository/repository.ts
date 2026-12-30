import { execFile } from 'node:child_process';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { readBlock, readSharedStyles, STYLES_PATH } from '../core/repo';
import type { DiagramRef, OpenedDiagram, SavedDiagram, SaveRequest } from './api';
import { findFlowcharts, findSame, replaceBlock } from './markdown';

const MARKDOWN = /\.(?:md|markdown)$/i;
const MAX_FILE_SIZE = 5_000_000;
const run = promisify(execFile);

/** A problem the reader can act on, such as a file that changed on disk. */
export class RequestError extends Error {}

/** The Git repository a folder belongs to, or the folder itself. */
export async function findRoot(folder: string): Promise<string> {
  const top = await git(folder, 'rev-parse', '--show-toplevel').catch(() => undefined);
  return realpath(top?.trim() || folder);
}

// A repository's own settings could otherwise make Git run a program.
const git = async (cwd: string, ...args: string[]) => (await run('git', ['-c', 'core.fsmonitor=false', ...args], { cwd })).stdout;

/** Markdown files that are open in an editor, whose text can be newer than what is on disk. */
export interface OpenFiles {
  read: (file: string) => string | undefined;
  /** Returns false if the file isn't open. */
  write: (file: string, text: string) => Promise<boolean>;
}

export class Repository {
  readonly root: string;
  private openFiles?: OpenFiles;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(root: string, openFiles?: OpenFiles) {
    this.root = root;
    this.openFiles = openFiles;
  }

  async open({ file, index }: DiagramRef): Promise<OpenedDiagram> {
    const diagram = findFlowcharts(await this.readMarkdown(file)).find((block) => block.index === index);
    if (!diagram) throw new RequestError("This diagram can't be found. Its file may have changed.");
    return { file, index, block: diagram.source, heading: diagram.heading, styles: await this.readOptional(STYLES_PATH) };
  }

  /** Writes the Markdown file and, if they changed, the shared styles. Writes nothing on a conflict. */
  save(request: SaveRequest): Promise<SavedDiagram> {
    // One at a time, so two saves can't both pass the checks and then overwrite each other.
    const result = this.queue.then(() => this.write(request));
    this.queue = result.catch(() => {});
    return result;
  }

  private async write({ file, index, block, styles, base }: SaveRequest): Promise<SavedDiagram> {
    const before = await this.readMarkdown(file);
    const mine = findSame(findFlowcharts(before), base.block, index);
    if (!mine) throw new RequestError(`This diagram was changed in ${file} since you opened it.`);
    let after: string;
    try {
      readBlock(block, readSharedStyles(styles));
      after = replaceBlock(before, mine.index, block);
    } catch (error) {
      throw new RequestError(error instanceof Error ? error.message : String(error));
    }
    const stylesOnDisk = await this.readOptional(STYLES_PATH);
    if (styles !== undefined && styles !== base.styles && styles !== stylesOnDisk) {
      if (stylesOnDisk !== base.styles) {
        throw new RequestError(`${STYLES_PATH} was changed since you opened this diagram.`);
      }
      await this.writeStyles(styles);
    }
    if (after !== before && !(await this.openFiles?.write(file, after))) await writeFile(join(this.root, file), after);
    return { block, styles: styles ?? base.styles, index: mine.index };
  }

  private async writeStyles(styles: string): Promise<void> {
    const path = join(this.root, STYLES_PATH);
    await mkdir(dirname(path), { recursive: true });
    if (!(await realpath(dirname(path))).startsWith(this.root + sep)) {
      throw new RequestError('.mermade points outside this repository.');
    }
    const info = await lstat(path).catch(() => undefined);
    if (info?.isSymbolicLink()) throw new RequestError(`${STYLES_PATH} is a link, so it can't be saved.`);
    await writeFile(path, styles);
  }

  /** Refuses links, because they can lead outside the repository. */
  private async readMarkdown(file: string): Promise<string> {
    const path = join(this.root, file);
    const real = await realpath(path).catch(() => undefined);
    if (!MARKDOWN.test(file) || real !== path || !path.startsWith(this.root + sep)) {
      throw new RequestError(`${file} isn't a Markdown file in this repository.`);
    }
    if ((await lstat(path)).size > MAX_FILE_SIZE) throw new RequestError(`${file} is too large.`);
    return this.openFiles?.read(file) ?? this.readText(file);
  }

  private async readOptional(path: string): Promise<string | undefined> {
    return this.readText(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
  }

  /** Refuses files that aren't UTF-8, since writing them back would damage them. */
  private async readText(path: string): Promise<string> {
    const bytes = await readFile(join(this.root, path));
    const text = bytes.toString('utf8');
    if (!Buffer.from(text).equals(bytes)) throw new RequestError(`${path} isn't UTF-8 text.`);
    return text;
  }
}
