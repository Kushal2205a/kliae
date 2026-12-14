import { memo, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";
import { getRelationshipMarkerKey } from "../../constants/relationships";

/**
 * Builds an SVG path string for a bundled edge.
 *
 * The path has two segments:
 *   1. Trunk  — a straight line from the source handle to the zip point.
 *              All edges in the same bundle share this geometry, giving the
 *              "zipped together" visual.
 *   2. Diverge — a cubic bezier from the zip point to the target handle.
 *              The curve exits the zip point in the bundle's primary direction
 *              and then sweeps to the target, producing the fan-out effect.
 */
function buildBundlePath(
  sourceX: number,
  sourceY: number,
  zipX: number,
  zipY: number,
  targetX: number,
  targetY: number,
  bundleDx: number,
  bundleDy: number,
): string {
  const dist = Math.hypot(targetX - zipX, targetY - zipY);
  // Scale the bezier handles relative to the remaining distance so short
  // and long diverge segments both curve proportionally.
  const curveSize = Math.min(dist * 0.55, 140);

  // CP1: exits the zip point continuing in the trunk's direction.
  const cp1x = zipX + bundleDx * curveSize;
  const cp1y = zipY + bundleDy * curveSize;

  // CP2: approaches the target from the bundle-direction side so the
  // arrowhead arrives pointing roughly along the bundle axis.
  const cp2x = targetX - bundleDx * curveSize * 0.4;
  const cp2y = targetY - bundleDy * curveSize * 0.4;

  return (
    `M ${sourceX},${sourceY} ` +
    `L ${zipX},${zipY} ` +
    `C ${cp1x},${cp1y} ${cp2x},${cp2y} ${targetX},${targetY}`
  );
}

function CustomEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps) {
  const { screenToFlowPosition } = useReactFlow();
  const gradientId = useId();
  const labelRef = useRef<HTMLDivElement>(null);
  const [labelSize, setLabelSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState(false);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  // Fallback bezier — used for non-bundled (singleton) edges.
  const [defaultEdgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const edgeData = data as any;
  const color            = edgeData?.color            ?? "#71717a";
  const label            = edgeData?.displayLabel     ?? "";
  const relationshipType = edgeData?.relationshipType ?? "custom";
  const customLabel      = edgeData?.customLabel;
  const isBundleLeader   = edgeData?.isBundleLeader   ?? true;
  const bundleOriginX    = edgeData?.bundleOriginX;
  const bundleOriginY    = edgeData?.bundleOriginY;
  const markerEnd        = `url(#edge-arrow-${getRelationshipMarkerKey({ id: relationshipType, customLabel })})`;

  // --- Zip / bundle data (injected by GraphCanvas.edgesWithOrigins) ---
  const isInBundle: boolean                                      = edgeData?.isInBundle      ?? false;
  const zipX: number | undefined                                 = edgeData?.zipX;
  const zipY: number | undefined                                 = edgeData?.zipY;
  const bundleDx: number                                         = edgeData?.bundleDx        ?? 1;
  const bundleDy: number                                         = edgeData?.bundleDy        ?? 0;
  const bundleHx: number                                         = edgeData?.bundleHx        ?? 0;
  const bundleHy: number                                         = edgeData?.bundleHy        ?? 0;
  const bundleAxisLength: number                                 = edgeData?.bundleAxisLength ?? 1;
  const bundleKey: string                                        = edgeData?.bundleKey        ?? "";
  const onZipDrag: ((key: string, t: number) => void) | undefined = edgeData?.onZipDrag;

  // --- Derived display flags ---
  const isBundleLabel = isBundleLeader && bundleOriginX != null;
  const isZippable    = isBundleLabel && !!onZipDrag;
  const showLabel = Boolean(label && isBundleLeader);
  const clipId = isInBundle && bundleKey
    ? `edge-label-gap-${Array.from(bundleKey, (char) => char.codePointAt(0)!.toString(16)).join("-")}`
    : `${gradientId}-gap`;

  useLayoutEffect(() => {
    const element = labelRef.current;
    if (!showLabel || !element) return;

    const measure = () => {
      // Layout dimensions are in graph coordinates and unaffected by zoom.
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      setLabelSize((size) => size.width === width && size.height === height ? size : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [showLabel]);

  // --- Edge path ---
  // Bundled edges use the trunk-then-diverge path; singletons keep the
  // standard bezier so existing behaviour is completely unchanged.
  const edgePath =
    isInBundle && zipX != null && zipY != null
      ? buildBundlePath(sourceX, sourceY, zipX, zipY, targetX, targetY, bundleDx, bundleDy)
      : defaultEdgePath;

  // --- Label position ---
  const displayLabelX = isBundleLabel ? bundleOriginX : labelX;
  const displayLabelY = isBundleLabel ? bundleOriginY : labelY;
  const active = hovered || selected;
  const gradientRadius = Math.max(
    Math.hypot(sourceX - displayLabelX, sourceY - displayLabelY),
    Math.hypot(targetX - displayLabelX, targetY - displayLabelY),
    1,
  );
  const colorStyle = { "--relationship-color": color } as CSSProperties;
  // The outer rectangle keeps the stroke and arrow visible. The inner one
  // cuts out the label, including its padding, from every branch in a bundle.
  const clipReach = Math.max(1_000_000, gradientRadius + 160);
  const hasGap = showLabel && labelSize.width > 0;

  // --- Drag handlers ---
  // We use pointer-capture so the label keeps receiving events even when the
  // cursor moves off it mid-drag. Cursor style is set directly on the element
  // via currentTarget to avoid a state-driven re-render during the drag loop.

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isZippable || e.button !== 0) return;
    e.stopPropagation();
    dragStart.current = { x: e.clientX, y: e.clientY };
    dragged.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.cursor = "grabbing";
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStart.current;
    if (!isZippable || !start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.stopPropagation();
    if (!dragged.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 3) return;
    dragged.current = true;

    // Convert screen coords → flow-space coords.
    const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY });

    // Project the cursor position onto the bundle's primary axis.
    // The axis runs from (bundleHx, bundleHy) in direction (bundleDx, bundleDy).
    const relX  = flowPos.x - bundleHx;
    const relY  = flowPos.y - bundleHy;
    const along = relX * bundleDx + relY * bundleDy;

    // Map that distance to a 0–1 ratio along the full axis length.
    // Clamp to [0.05, 0.95] so the label can't fly into the node or the targets.
    const newT =
      bundleAxisLength > 0
        ? Math.max(0.05, Math.min(0.95, along / bundleAxisLength))
        : 0.3;

    onZipDrag!(bundleKey, newT);
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStart.current = null;
    e.currentTarget.style.removeProperty("cursor");
  };

  return (
    <g
      className="relationship-edge"
      style={colorStyle}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      {(active || hasGap) && (
        <defs>
          {active && (
            <radialGradient id={gradientId} gradientUnits="userSpaceOnUse" cx={displayLabelX} cy={displayLabelY} r={gradientRadius}>
              <stop offset="0%" className="relationship-edge-highlight" />
              <stop offset="100%" stopColor={color} />
            </radialGradient>
          )}
          {hasGap && (
            <clipPath id={clipId}>
              <path
                clipRule="evenodd"
                d={`M ${displayLabelX - clipReach} ${displayLabelY - clipReach} h ${2 * clipReach} v ${2 * clipReach} h ${-2 * clipReach} Z
                    M ${displayLabelX - labelSize.width / 2} ${displayLabelY - labelSize.height / 2} h ${labelSize.width} v ${labelSize.height} h ${-labelSize.width} Z`}
              />
            </clipPath>
          )}
        </defs>
      )}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: active ? `url("#${gradientId}")` : color,
          clipPath: hasGap || (isInBundle && !isBundleLeader && bundleKey) ? `url("#${clipId}")` : undefined,
          strokeWidth: selected ? 2.5 : 1.5,
          opacity: selected ? 1 : 0.7,
        }}
      />

      {showLabel && (
        <EdgeLabelRenderer>
          <div
            ref={labelRef}
            className={`relationship-edge-label nopan${isZippable ? " relationship-edge-label-draggable" : ""}`}
            data-active={active || undefined}
            title={label}
            style={{
              ...colorStyle,
              transform: `translate(-50%, -50%) translate(${displayLabelX}px, ${displayLabelY}px)`,
            }}
            onPointerDown={isZippable ? handlePointerDown : undefined}
            onPointerMove={isZippable ? handlePointerMove : undefined}
            onLostPointerCapture={isZippable ? handleLostPointerCapture : undefined}
            onClick={isZippable ? (event) => {
              if (dragged.current) event.stopPropagation();
              dragged.current = false;
            } : undefined}
          >
            <span className="relationship-edge-label-text">{label}</span>
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}

export default memo(CustomEdge);
