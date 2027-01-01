import { realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import * as vscode from 'vscode';
import { TOKEN_TYPES } from '../core/highlight';
import type { SaveRequest } from '../repository/api';
import { findBlocks, findFlowcharts, findSame } from '../repository/markdown';
import { findRoot, Repository, type OpenFiles } from '../repository/repository';
import { highlightMarkdown, VSCODE_TYPES } from './highlighting';
import type { PageData, PreviewContext, Reply, Request } from './messages';
import { extendMarkdownIt } from './preview';

const COMMAND = 'mermade.editLayout';
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function activate(context: vscode.ExtensionContext) {
  const editors = new Editors(context.extensionUri);
  const watcher = vscode.workspace.createFileSystemWatcher('**/.mermade/styles.json');
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({ language: 'markdown', scheme: 'file' }, { provideCodeLenses }),
    vscode.languages.registerDocumentSemanticTokensProvider({ language: 'markdown' }, { provideDocumentSemanticTokens }, LEGEND),
    vscode.commands.registerCommand(COMMAND, async (from?: vscode.Uri | PreviewContext, index?: number) => {
      try {
        if (from && 'mermadeBlock' in from) return await editors.showFromPreview(from);
        const uri = from;
        const document = uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
        if (document) await editors.show(document, index ?? diagramAtCursor(document));
      } catch (error) {
        void vscode.window.showErrorMessage(`Mermade: ${messageOf(error)}`);
      }
    }),
    watcher,
    watcher.onDidCreate(refreshPreviews),
    watcher.onDidChange(refreshPreviews),
    watcher.onDidDelete(refreshPreviews),
  );
  // VS Code's Markdown preview looks for this.
  return { extendMarkdownIt };
}

/** Previews only follow changes to the text by themselves, not to the shared styles. */
const refreshPreviews = () => void vscode.commands.executeCommand('markdown.preview.refresh').then(undefined, () => {});

const flowcharts = (document: vscode.TextDocument) => findFlowcharts(document.getText());

/** Finds a diagram again after its file changed. If its own text changed too, it is the one that is now in its place. */
function findAgain(document: vscode.TextDocument, block: string, index: number) {
  const all = flowcharts(document);
  return findSame(all, block, index) ?? all.find((b) => b.index === index);
}

function provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
  return flowcharts(document).map(({ line, index }) => {
    const command = { title: 'Edit diagram', command: COMMAND, arguments: [document.uri, index] };
    return new vscode.CodeLens(new vscode.Range(line - 1, 0, line - 1, 0), command);
  });
}

const LEGEND = new vscode.SemanticTokensLegend(TOKEN_TYPES.map((type) => VSCODE_TYPES[type]));

function provideDocumentSemanticTokens(document: vscode.TextDocument): vscode.SemanticTokens {
  const builder = new vscode.SemanticTokensBuilder(LEGEND);
  for (const { line, start, length, type } of highlightMarkdown(document.getText())) {
    builder.push(line, start, length, TOKEN_TYPES.indexOf(type));
  }
  return builder.build();
}

/** The last flowchart that starts at or above the cursor, or else the first one. */
function diagramAtCursor(document: vscode.TextDocument): number {
  const all = flowcharts(document);
  const cursor = vscode.window.activeTextEditor?.selection.active.line ?? 0;
  const found = all.findLast((block) => block.line - 1 <= cursor) ?? all[0];
  if (!found) throw new Error('There are no Mermaid flowcharts in this file.');
  return found.index;
}

interface OpenEditor {
  panel: vscode.WebviewPanel;
  uri: string;
  /** The text and position of the diagram when it was last opened or saved. */
  block: string;
  index: number;
}

class Editors {
  private extensionUri: vscode.Uri;
  private open = new Set<OpenEditor>();
  private repositories = new Map<string, Repository>();
  constructor(extensionUri: vscode.Uri) {
    this.extensionUri = extensionUri;
  }

  /** Opens a diagram from the Markdown preview. */
  async showFromPreview({ mermadeFile, mermadeBlock, mermadeNumber }: PreviewContext): Promise<void> {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(mermadeFile));
    const found = findAgain(document, mermadeBlock, flowcharts(document)[mermadeNumber]?.index ?? -1);
    if (!found) throw new Error('This diagram is no longer in the file.');
    await this.show(document, found.index);
  }

  async show(document: vscode.TextDocument, index: number): Promise<void> {
    const block = findBlocks(document.getText())[index];
    if (!block) throw new Error('This diagram is no longer in the file.');
    const uri = document.uri.toString();
    const existing = [...this.open].find(
      (editor) => editor.uri === uri && findAgain(document, editor.block, editor.index)?.index === index,
    );
    if (existing) {
      existing.panel.reveal();
      return closeTextTab(document);
    }

    const path = realpathSync(document.uri.fsPath);
    const root = await findRoot(dirname(path));
    const repository = this.repositories.get(root) ?? new Repository(root, openDocuments(root));
    this.repositories.set(root, repository);
    const diagram: PageData = { file: relative(root, path).split(sep).join('/'), index };

    const ui = vscode.Uri.joinPath(this.extensionUri, 'ui');
    const title = `Layout: ${block.heading ?? 'diagram'}`;
    const panel = vscode.window.createWebviewPanel(
      'mermade',
      title,
      textTab(document)?.group.viewColumn ?? vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [ui],
        retainContextWhenHidden: true,
      },
    );
    const editor: OpenEditor = { panel, uri, block: block.source, index };
    this.open.add(editor);
    let draft: SaveRequest | undefined;
    let isReplaced = false;

    const answers = {
      open: async () => {
        // Reloading should follow the diagram if it moved.
        const now = findAgain(await vscode.workspace.openTextDocument(document.uri), editor.block, editor.index);
        const opened = await repository.open({ file: diagram.file, index: now?.index ?? editor.index });
        Object.assign(editor, { block: opened.block, index: opened.index });
        // Only now, so a diagram that can't be opened doesn't take the text away.
        if (!isReplaced) await closeTextTab(document);
        isReplaced = true;
        return opened;
      },
      save: async (request: SaveRequest) => {
        const saved = await repository.save(request);
        Object.assign(editor, { block: saved.block, index: saved.index });
        // The watcher doesn't cover files outside the open folder.
        refreshPreviews();
        return saved;
      },
      confirm: async (question: string) =>
        (await vscode.window.showWarningMessage(question, { modal: true }, 'Reload')) !== undefined,
    };
    const reply = async (id: number, answer: Promise<unknown>) => {
      const message: Reply = await answer.then(
        (value) => ({ id, value }),
        (error: unknown) => ({ id, error: messageOf(error) }),
      );
      void panel.webview.postMessage(message);
    };
    panel.webview.onDidReceiveMessage((message: Request) => {
      if (message.type === 'open') void reply(message.id, answers.open());
      else if (message.type === 'save') void reply(message.id, answers.save(message.request));
      else if (message.type === 'confirm') void reply(message.id, answers.confirm(message.question));
      else if (message.type === 'showSource') void showSource(document.uri, editor);
      else if (message.type === 'draft') draft = message.draft;
      else void download(document.uri, message.name, message.base64);
    });
    panel.onDidDispose(() => {
      this.open.delete(editor);
      if (draft) void offerToSave(repository, draft);
    });
    panel.webview.html = await this.html(panel.webview, ui, diagram);
  }

  private async html(webview: vscode.Webview, ui: vscode.Uri, diagram: PageData): Promise<string> {
    const page = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(ui, 'vscode.html')));
    const own = webview.cspSource;
    const policy = [
      `default-src 'none'`,
      `script-src ${own}`,
      `style-src ${own} 'unsafe-inline'`,
      `img-src ${own} data: blob:`,
      `font-src ${own}`,
      `connect-src ${own} data: blob:`,
    ].join('; ');
    const data = JSON.stringify(diagram).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return page
      .replace(/(src|href)="\.\/([^"]+)"/g, (_, name, path) => `${name}="${webview.asWebviewUri(vscode.Uri.joinPath(ui, path))}"`)
      .replace('<head>', () => `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`)
      .replace('<div id="root">', () => `<div id="root" data-diagram="${data}">`);
  }
}

/** The tab to replace: the file's text in the group the user is in. */
function textTab(document: vscode.TextDocument): vscode.Tab | undefined {
  const uri = document.uri.toString();
  return vscode.window.tabGroups.all
    .toSorted((a, b) => Number(b.isActive) - Number(a.isActive))
    .flatMap((group) => group.tabs)
    .find((tab) => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri);
}

/** Leaves tabs with unsaved edits open, since closing those would ask about saving. Pinned tabs stay too. */
async function closeTextTab(document: vscode.TextDocument): Promise<void> {
  const tab = textTab(document);
  if (tab && !tab.isDirty && !tab.isPinned) await vscode.window.tabGroups.close(tab, true);
}

async function showSource(uri: vscode.Uri, { block, index }: OpenEditor): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const line = findAgain(document, block, index)?.line ?? 1;
  const selection = new vscode.Range(line - 1, 0, line - 1, 0);
  const viewColumn = textTab(document)?.group.viewColumn ?? vscode.ViewColumn.Beside;
  await vscode.window.showTextDocument(document, { viewColumn, selection });
}

/** Lets the repository see and change Markdown files as they are in VS Code, including unsaved edits. */
function openDocuments(root: string): OpenFiles {
  const find = (file: string) =>
    vscode.workspace.textDocuments.find((document) => {
      if (document.uri.scheme !== 'file' || document.isClosed) return false;
      try {
        return realpathSync(document.uri.fsPath) === join(root, file);
      } catch {
        return false;
      }
    });
  return {
    read: (file) => find(file)?.getText(),
    write: async (file, text) => {
      const document = find(file);
      if (!document) return false;
      const wasDirty = document.isDirty;
      const edit = new vscode.WorkspaceEdit();
      const { start, end, inserted } = difference(document.getText(), text);
      edit.replace(document.uri, new vscode.Range(document.positionAt(start), document.positionAt(end)), inserted);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`VS Code couldn't change ${file}.`);
      // Edits the user hasn't saved yet stay theirs to save.
      if (!wasDirty && !(await document.save())) throw new Error(`VS Code couldn't save ${file}.`);
      return true;
    },
  };
}

/** The smallest single replacement, so the cursor and folding elsewhere in the file stay put. */
function difference(before: string, after: string) {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < shortest - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return { start, end: before.length - tail, inserted: after.slice(start, after.length - tail) };
}

/** VS Code can't stop a page from closing, so unsaved changes are offered back afterwards. */
async function offerToSave(repository: Repository, draft: SaveRequest) {
  const question = `A diagram in ${draft.file} has unsaved changes.`;
  if ((await vscode.window.showWarningMessage(question, 'Save', 'Discard')) !== 'Save') return;
  await repository
    .save(draft)
    .catch((error: unknown) => vscode.window.showErrorMessage(`Mermade: not saved. ${messageOf(error)}`));
}

async function download(near: vscode.Uri, name: string, base64: string) {
  const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(near, '..', name) });
  if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(base64, 'base64'));
}
