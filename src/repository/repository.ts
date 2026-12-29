import { execFile } from 'node:child_process';
import { lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { diagramName, layoutPath, readRepoLayout, readSharedStyles, STYLES_PATH } from '../core/repo';
import type { DiagramEntry, DiagramList, DiagramRef, OpenedDiagram, SavedDiagram, SaveRequest } from './api';
import { findBlocks, isFlowchart, replaceBlock } from './markdown';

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
const git = async (cwd: string, ...args: string[]) =>
  (await run('git', ['-c', 'core.fsmonitor=false', ...args], { cwd, maxBuffer: 1e8 })).stdout;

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

  async list(): Promise<DiagramList> {
    const found = await this.scan();
    const counts = new Map<string, number>();
    for (const { name } of found) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    const diagrams = found.map(async ({ source, ...entry }): Promise<DiagramEntry> => {
      const layout = entry.name && (await this.readOptional(layoutPath(entry.name)));
      return { ...entry, hasLayout: layout !== undefined, isDuplicate: (counts.get(entry.name ?? '') ?? 0) > 1 };
    });
    return { repository: basename(this.root), diagrams: await Promise.all(diagrams) };
  }

  async open(ref: DiagramRef): Promise<OpenedDiagram> {
    const found = await this.scan();
    const diagram = found.find((d) => d.file === ref.file && d.index === ref.index);
    if (!diagram) throw new RequestError("This diagram can't be found. Its file may have changed, or Git may ignore it.");
    const { file, index, source, name, heading } = diagram;
    const taken = new Set(found.map((d) => d.name));
    const wanted = slug(heading) || slug(basename(file).replace(MARKDOWN, '')) || 'diagram';
    let suggestedName = wanted;
    for (let i = 2; taken.has(suggestedName) || (await this.readOptional(layoutPath(suggestedName))) !== undefined; i++) {
      suggestedName = `${wanted}-${i}`;
    }
    return {
      file,
      index,
      source,
      suggestedName,
      layout: name ? await this.readOptional(layoutPath(name)) : undefined,
      styles: await this.readOptional(STYLES_PATH),
    };
  }

  /** Writes the layout file and, if they changed, the shared styles and the Markdown file. Writes nothing on a conflict. */
  save(request: SaveRequest): Promise<SavedDiagram> {
    // One at a time, so two saves can't both pass the checks and then overwrite each other.
    const result = this.queue.then(() => this.write(request));
    this.queue = result.catch(() => {});
    return result;
  }

  private async write({ file, index, source, layout, styles, base }: SaveRequest): Promise<SavedDiagram> {
    const found = await this.scan();
    const same = found.filter((d) => d.file === file && d.source === base.source);
    // The diagram may have moved because of changes elsewhere in the file.
    const mine = same.find((d) => d.index === index) ?? (same.length === 1 ? same[0] : undefined);
    if (!mine) {
      throw new RequestError(`This diagram was changed in ${file} since you opened it.`);
    }
    const name = diagramName(source);
    if (!name) throw new RequestError('The diagram needs a name before it can be saved.');
    if (found.some((d) => d !== mine && d.name === name)) {
      throw new RequestError(`Another diagram is already called "${name}".`);
    }
    try {
      readRepoLayout(name, layout);
      readSharedStyles(styles);
    } catch (error) {
      throw new RequestError(error instanceof Error ? error.message : String(error));
    }
    const path = layoutPath(name);
    const onDisk = await this.readOptional(path);
    const isRenamed = name !== mine.name;
    if (onDisk !== undefined && onDisk !== layout && (isRenamed || onDisk !== base.layout)) {
      throw new RequestError(isRenamed ? `${path} already exists.` : `${path} was changed since you opened it.`);
    }
    const stylesOnDisk = await this.readOptional(STYLES_PATH);
    const writesStyles = styles !== undefined && styles !== base.styles && styles !== stylesOnDisk;
    if (writesStyles && stylesOnDisk !== base.styles) {
      throw new RequestError(`${STYLES_PATH} was changed since you opened this diagram.`);
    }
    const before = await this.readMarkdown(file);
    let after: string;
    try {
      after = replaceBlock(before, mine.index, source);
    } catch (error) {
      throw new RequestError(error instanceof Error ? error.message : String(error));
    }

    const folder = join(this.root, dirname(path));
    await mkdir(folder, { recursive: true });
    if (!(await realpath(folder)).startsWith(this.root + sep)) {
      throw new RequestError('.mermade points outside this repository.');
    }
    // Both are checked before either is written.
    const writes = [...(onDisk !== layout ? [[path, layout]] : []), ...(writesStyles ? [[STYLES_PATH, styles]] : [])];
    for (const [target] of writes) {
      const info = await lstat(join(this.root, target)).catch(() => undefined);
      if (info?.isSymbolicLink()) throw new RequestError(`${target} is a link, so it can't be saved.`);
    }
    for (const [target, text] of writes) await writeFile(join(this.root, target), text);
    if (after !== before && !(await this.openFiles?.write(file, after))) await writeFile(join(this.root, file), after);
    return { source, layout, styles: styles ?? base.styles, index: mine.index };
  }

  /** Every flowchart in the repository's Markdown files. */
  private async scan() {
    const files = await this.markdownFiles();
    const perFile = files.map(async (file) => {
      const text = await this.readMarkdown(file).catch(() => '');
      return findBlocks(text)
        .map((block, index) => ({ file, index, ...block, name: diagramName(block.source) }))
        .filter((block) => isFlowchart(block.source));
    });
    return (await Promise.all(perFile)).flat();
  }

  private async markdownFiles(): Promise<string[]> {
    const tracked = await git(this.root, 'ls-files', '-co', '--exclude-standard', '-z').catch(() => undefined);
    const files = tracked === undefined ? await this.walk(this.root) : [...new Set(tracked.split('\0'))];
    const usable = await Promise.all(
      files
        .filter((file) => MARKDOWN.test(file))
        .map(async (file) => {
          // Links are skipped, because they can lead outside the repository.
          const info = await lstat(join(this.root, file)).catch(() => undefined);
          return info?.isFile() && info.size <= MAX_FILE_SIZE ? [file] : [];
        }),
    );
    return usable.flat().sort();
  }

  private async walk(folder: string): Promise<string[]> {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    const nested = entries.map(async (entry) => {
      const path = join(folder, entry.name);
      if (entry.isFile()) return [relative(this.root, path).split(sep).join('/')];
      const skip = !entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules';
      return skip ? [] : this.walk(path);
    });
    return (await Promise.all(nested)).flat();
  }

  private async readMarkdown(file: string): Promise<string> {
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

const slug = (text = '') =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .slice(0, 50)
    .replace(/^-|-$/g, '');
