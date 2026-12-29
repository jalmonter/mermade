import { Controls, ReactFlow, useReactFlow, type Node, type NodeProps } from '@xyflow/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceState } from '../core/store';
import { classicPicture, type Picture } from './classicPicture';

type PictureNode = Node<{ picture: Picture }, 'picture'>;

/** An image, so nothing in the drawing can run scripts or affect the page's styles. */
function PictureCard({ data: { picture } }: NodeProps<PictureNode>) {
  return (
    <img
      src={picture.url}
      width={picture.width}
      height={picture.height}
      alt="Diagram drawn by Mermaid"
      draggable={false}
      className="max-w-none"
    />
  );
}
const nodeTypes = { picture: PictureCard };

/** The diagram as Mermaid draws it: read-only, with its own layout. Panning and zooming still work. */
export function ClassicView({ state }: { state: WorkspaceState }) {
  const { source, graph, fitRequest } = state;
  const { fitView } = useReactFlow();
  const [picture, setPicture] = useState<Picture>();
  const [problem, setProblem] = useState<string>();
  const latestSource = useRef(source);
  useEffect(() => {
    latestSource.current = source;
  });

  // A new graph means the source was just parsed without errors. Until then, keep the last picture.
  useEffect(() => {
    if (!graph) {
      setPicture(undefined);
      return;
    }
    let cancelled = false;
    classicPicture(latestSource.current).then(
      (next) => {
        if (cancelled) return;
        setPicture(next);
        setProblem(undefined);
      },
      (error: unknown) => {
        if (!cancelled) setProblem(error instanceof Error ? error.message : String(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [graph]);

  // Fit the first picture, and again when another diagram is opened, but not after every edit.
  const fitted = useRef<number>(undefined);
  useEffect(() => {
    if (!picture || fitted.current === fitRequest) return;
    fitted.current = fitRequest;
    void fitView({ padding: '6%', maxZoom: 1.5 });
  }, [picture, fitRequest, fitView]);

  const nodes = useMemo((): PictureNode[] => {
    if (!picture) return [];
    const { width, height } = picture;
    return [
      { id: 'picture', type: 'picture', position: { x: 0, y: 0 }, data: { picture }, width, height, measured: { width, height } },
    ];
  }, [picture]);

  return (
    <div data-testid="classic-view" className="absolute inset-0 bg-white">
      <ReactFlow<PictureNode>
        // The README credits React Flow, and builds include its license.
        proOptions={{ hideAttribution: true }}
        nodes={nodes}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        minZoom={0.1}
        maxZoom={4}
        style={{ '--xy-background-color': '#ffffff' } as React.CSSProperties}
      >
        <Controls showInteractive={false} />
      </ReactFlow>
      {problem && (
        <p role="alert" className="absolute inset-x-0 bottom-0 bg-danger px-4 py-2 text-sm text-danger-ink">
          Mermaid couldn't draw this. {problem}
        </p>
      )}
    </div>
  );
}
