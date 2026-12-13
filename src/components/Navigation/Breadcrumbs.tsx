import { useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Ellipsis } from "lucide-react";
import type { Breadcrumb } from "../../types";
import ToolbarPopover from "../UI/ToolbarPopover";

interface BreadcrumbsProps {
  breadcrumbs: Breadcrumb[];
  onNavigate: (index: number) => void;
}

export default function Breadcrumbs({ breadcrumbs, onNavigate }: BreadcrumbsProps) {
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [visibleParents, setVisibleParents] = useState(0);
  const labels = breadcrumbs.map((crumb, index) => index === 0 ? crumb.graphName : crumb.nodeLabel ?? crumb.graphName);
  const currentIndex = breadcrumbs.length - 1;

  useLayoutEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!nav || !measure) return;

    const update = () => {
      const [overflowWidth = 0, rootWidth = 0, ...widths] = Array.from(
        measure.children,
        (element) => element.getBoundingClientRect().width,
      );
      // Reserve space for both endpoints before fitting the nearest ancestors.
      const currentWidth = widths.pop() ?? 0;
      const available = nav.clientWidth - rootWidth - currentWidth;

      if (widths.reduce((sum, width) => sum + width, 0) <= available) {
        setVisibleParents(widths.length);
        return;
      }

      let remaining = available - overflowWidth;
      let count = 0;
      for (const width of widths.reverse()) {
        if (width > remaining) break;
        remaining -= width;
        count++;
      }
      setVisibleParents(count);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [breadcrumbs]);

  const firstVisibleParent = Math.max(1, currentIndex - visibleParents);
  const hiddenParents = breadcrumbs.slice(1, firstVisibleParent);
  const separator = <ChevronRight className="canvas-breadcrumb-separator" aria-hidden="true" />;

  const renderCrumb = (crumb: Breadcrumb, index: number) => {
    const current = index === currentIndex;
    return (
      <li
        key={crumb.graphId}
        className={`flex min-w-0 items-center gap-1 ${current ? "flex-auto" : index === 0 ? "" : "shrink-0"}`}
      >
        {index > 0 && separator}
        {current ? (
          <span aria-current="page" className="canvas-breadcrumb-current truncate" title={labels[index]}>
            {labels[index]}
          </span>
        ) : (
          <button
            type="button"
            className={`canvas-toolbar-button canvas-breadcrumb-parent ${index === 0 ? "canvas-breadcrumb-root" : ""}`}
            title={labels[index]}
            onClick={() => onNavigate(index)}
          >
            <span className="truncate">{labels[index]}</span>
          </button>
        )}
      </li>
    );
  };

  return (
    <nav ref={navRef} aria-label="Graph path" className="relative min-w-0 flex-1 text-sm">
      <ol className="flex items-center">
        {breadcrumbs[0] && renderCrumb(breadcrumbs[0], 0)}
        {hiddenParents.length > 0 && (
          <li className="flex shrink-0 items-center gap-1">
            {separator}
            <ToolbarPopover
              label="Show parent graphs"
              iconOnly
              panelClassName="w-64 max-h-64 overflow-y-auto"
              trigger={<Ellipsis aria-hidden="true" />}
            >
              {(close) => hiddenParents.map((parent, parentIndex) => (
                <button
                  key={parent.graphId}
                  type="button"
                  className="canvas-toolbar-option"
                  onClick={() => {
                    close();
                    onNavigate(parentIndex + 1);
                  }}
                >
                  <span className="min-w-0 break-words">{labels[parentIndex + 1]}</span>
                </button>
              ))}
            </ToolbarPopover>
          </li>
        )}
        {breadcrumbs.slice(firstVisibleParent).map((crumb, index) => renderCrumb(crumb, firstVisibleParent + index))}
      </ol>

      <div aria-hidden="true" className="invisible pointer-events-none absolute top-0 h-0 w-0 overflow-hidden">
        <div ref={measureRef} className="flex w-max items-center">
          <div className="flex items-center gap-1">
            {separator}
            <span className="canvas-toolbar-button canvas-toolbar-icon" />
          </div>
          {labels.map((label, index) => (
            <div
              key={breadcrumbs[index].graphId}
              className={`flex items-center gap-1 ${index === currentIndex ? "max-w-44" : ""}`}
            >
              {index > 0 && separator}
              <span className={index === currentIndex
                ? "canvas-breadcrumb-current"
                : `canvas-toolbar-button canvas-breadcrumb-parent ${index === 0 ? "canvas-breadcrumb-root" : ""}`}
              >
                <span className="truncate">{label}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </nav>
  );
}
