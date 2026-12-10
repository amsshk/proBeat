import {
  BaseEdge,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';

import type { BeatCanvasFlowEdge } from './beatcanvas-react-flow-types';

export function BeatCanvasReferenceEdge(props: EdgeProps<BeatCanvasFlowEdge>) {
  const lineageRole = props.data?.beatdesignLineageRole;
  const isLineageEdge =
    lineageRole === 'upstream' || lineageRole === 'downstream';
  const [path] = getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
    curvature: 0.34,
  });
  const stroke =
    props.selected || isLineageEdge
      ? 'var(--beat-graph)'
      : 'var(--beatcanvas-edge, rgba(214, 222, 232, 0.78))';
  const opacity =
    lineageRole === 'dimmed'
      ? 0.22
      : props.selected || isLineageEdge
        ? 1
        : 0.82;

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        interactionWidth={18}
        style={{
          stroke,
          strokeWidth: props.selected || isLineageEdge ? 2.2 : 1.8,
          strokeLinecap: 'round',
          opacity,
          transition: 'stroke 160ms ease, opacity 160ms ease',
        }}
      />
      {/* End dots: hidden by default, shown (glowing) by the hosted proGen Flow theme. */}
      <circle className="beatcanvas-edge-dot" cx={props.sourceX} cy={props.sourceY} r={3} style={{ opacity }} />
      <circle className="beatcanvas-edge-dot" cx={props.targetX} cy={props.targetY} r={3} style={{ opacity }} />
    </>
  );
}
