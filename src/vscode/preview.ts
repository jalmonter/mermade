import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseFlowchart } from '../core/parse';
import { diagramName, layoutPath, readRepoLayout, STYLES_PATH } from '../core/repo';
import { isFlowchart } from '../repository/markdown';
import type { PreviewContext, PreviewDiagram } from './messages';

/** The parts of markdown-it used here. VS Code's Markdown preview brings its own copy. */
interface Token {
  info: string;
  content: string;
  attrGet: (name: string) => string | null;
}
type Rule = (tokens: Token[], index: number, options: unknown, env: Env | undefined, self: unknown) => string;
interface Env {
  currentDocument?: { scheme: string; fsPath: string; toString: () => string };
}
export interface MarkdownIt {
  renderer: { rules: { fence?: Rule } };
}

/** The text of a flowchart, or undefined for any other block. */
function flowchartIn({ info, content }: Token): string | undefined {
  if (!/^mermaid\b/i.test(info.trim())) return undefined;
  const source = content.replace(/\r\n/g, '\n').replace(/\n$/, '');
  return isFlowchart(source) ? source : undefined;
}

/**
 * Makes VS Code's Markdown preview leave a place for each flowchart, which `previewPage.ts` then draws.
 * All other blocks, and flowcharts with a problem, are rendered as they would be anyway.
 */
export function extendMarkdownIt<T extends MarkdownIt>(md: T): T {
  const { rules } = md.renderer;
  const original = rules.fence!;
  rules.fence = (tokens, index, options, env, self) => {
    const token = tokens[index];
    const asBefore = () => original(tokens, index, options, env, self);
    const source = flowchartIn(token);
    const document = env?.currentDocument;
    if (source === undefined || document?.scheme !== 'file') return asBefore();
    const saved = diagramName(source);
    const number = tokens.slice(0, index + 1).filter((t) => flowchartIn(t) !== undefined).length;
    try {
      const diagram = load(document.fsPath, saved, source, String(number));
      const context: PreviewContext = { webviewSection: 'mermade', mermadeFile: document.toString(), mermadeSource: source };
      const line = token.attrGet('data-line');
      const isLost = saved !== undefined && diagram.layout === undefined;
      return (
        // The preview uses ids to recognize elements that moved, so that they aren't drawn again.
        `<div id="mermade-${saved === undefined ? `number-${number}` : `name-${saved}`}" class="mermade-diagram code-line"` +
        `${line === null ? '' : ` data-line="${escape(line)}"`}` +
        ` data-mermade="${escape(JSON.stringify(diagram))}" data-vscode-context="${escape(JSON.stringify(context))}"></div>\n` +
        (isLost ? note(`Placed automatically, because ${layoutPath(saved)} doesn't exist.`) : '')
      );
    } catch (error) {
      // Mermaid can read more than Mermade, so this is only worth a note if the reader expects a saved layout.
      if (saved === undefined && error instanceof SourceProblem) return asBefore();
      const reason = error instanceof Error ? error.message : String(error);
      return asBefore() + note(`Mermade left this diagram as it is: ${reason}.`);
    }
  };
  return md;
}

const note = (text: string) => `<p><small>${escape(text)}</small></p>\n`;

class SourceProblem extends Error {}

function load(file: string, saved: string | undefined, source: string, number: string): PreviewDiagram {
  const parsed = parseFlowchart(source);
  if (!parsed.ok) {
    const [{ line, message }] = parsed.errors;
    throw new SourceProblem(`line ${line}: ${message.replace(/\.$/, '')}`);
  }
  const root = findRootSync(dirname(realpathSync(file)));
  const name = saved ?? number;
  const layout = saved === undefined ? undefined : readOptional(join(root, layoutPath(saved)));
  const styles = readOptional(join(root, STYLES_PATH));
  readRepoLayout(name, layout, styles);
  return { name, source, layout, styles };
}

/** Like `findRoot`, but without running Git, because the preview can't wait for an answer. */
function findRootSync(folder: string): string {
  for (let at = folder; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return at;
    if (at === dirname(at)) return folder;
  }
}

function readOptional(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
