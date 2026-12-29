import { useEffect, useState } from 'react';
import type { DiagramEntry, DiagramList, DiagramRef } from '../../repository/api';
import { listDiagrams, messageOf } from './request';

export function DiagramListPage({ hrefOf }: { hrefOf: (diagram: DiagramRef) => string }) {
  const [list, setList] = useState<DiagramList>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    const load = () =>
      listDiagrams().then(
        (next) => {
          setList(next);
          setProblem(undefined);
        },
        (error: unknown) => setProblem(messageOf(error)),
      );
    void load();
    // Files may have been edited while another window was in front.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, []);

  const files = Map.groupBy(list?.diagrams ?? [], (d) => d.file);
  return (
    <main className="min-h-full bg-surface px-6 py-10 text-ink">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-xl font-semibold">{list ? `Diagrams in ${list.repository}` : 'Mermade'}</h1>
        {problem && (
          <p role="alert" className="mt-4 rounded border border-danger-line bg-danger px-4 py-2 text-sm text-danger-ink">
            {problem}
          </p>
        )}
        {list?.diagrams.length === 0 && (
          <p className="mt-4 text-sm text-muted">
            There are no Mermaid flowcharts in this repository's Markdown files yet. Add a <code>```mermaid</code> block that
            starts with <code>flowchart LR</code>, and it will show up here.
          </p>
        )}
        {[...files].map(([file, diagrams]) => (
          <section key={file} className="mt-8">
            <h2 className="text-sm text-muted">{file}</h2>
            <ul className="mt-2 divide-y divide-line-soft rounded border border-line-soft">
              {diagrams.map((diagram) => (
                <li key={diagram.index}>
                  <a href={hrefOf(diagram)} className="flex items-baseline gap-3 px-4 py-3 hover:bg-hover">
                    <span className="min-w-0 flex-1 truncate font-medium">{diagram.name ?? diagram.heading ?? 'Untitled'}</span>
                    <Status diagram={diagram} />
                    <span className="text-xs text-muted">Line {diagram.line}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}

function Status({ diagram }: { diagram: DiagramEntry }) {
  if (diagram.isDuplicate) return <span className="text-xs text-warning-ink">Name used more than once</span>;
  return <span className="text-xs text-muted">{diagram.hasLayout ? 'Layout saved' : 'No layout yet'}</span>;
}
