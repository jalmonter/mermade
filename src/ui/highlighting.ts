import { RangeSetBuilder, StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { TOKEN_TYPES, type Token } from '../core/highlight';

const MARKS = Object.fromEntries(TOKEN_TYPES.map((type) => [type, Decoration.mark({ class: `code-${type}` })]));

/** Colors the text with one of the highlighters in `core/highlight`. The colors are in `index.css`. */
export function highlighting(highlight: (text: string) => Token[]) {
  const decorate = (doc: Text): DecorationSet => {
    const builder = new RangeSetBuilder<Decoration>();
    for (const { from, to, type } of highlight(doc.toString())) builder.add(from, to, MARKS[type]);
    return builder.finish();
  };
  return StateField.define<DecorationSet>({
    create: (state) => decorate(state.doc),
    update: (marks, transaction) => (transaction.docChanged ? decorate(transaction.newDoc) : marks),
    provide: (field) => EditorView.decorations.from(field),
  });
}
