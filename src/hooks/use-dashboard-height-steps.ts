import { useLayoutEffect, useRef, useState } from "react";

const DESKTOP_GRID = "(min-width: 1280px)";
const HEIGHT_STEP = 24;
const MIN_HEIGHT_STEPS = 5;
const MAX_HEIGHT_STEPS = 48;

export function useDashboardHeightSteps(manualHeightSteps?: number, enabled = true) {
  const ref = useRef<HTMLElement>(null);
  const [naturalHeightSteps, setNaturalHeightSteps] = useState(MIN_HEIGHT_STEPS);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || !enabled) return;

    const update = () => {
      const grid = panel.parentElement;
      if (!grid || manualHeightSteps !== undefined) return;
      const balanced = grid.dataset.layout === "balanced";
      if (!balanced && !window.matchMedia(DESKTOP_GRID).matches) return;
      const header = panel.querySelector<HTMLElement>(".dashboard-widget-header");
      const body = panel.querySelector<HTMLElement>(".dashboard-widget-body");
      if (!header || !body) return;
      const panelStyles = getComputedStyle(panel);
      const naturalHeight =
        header.getBoundingClientRect().height +
        Number.parseFloat(getComputedStyle(header).marginBottom) +
        (balanced ? body.getBoundingClientRect().height : body.scrollHeight) +
        Number.parseFloat(panelStyles.paddingTop) +
        Number.parseFloat(panelStyles.paddingBottom) +
        Number.parseFloat(panelStyles.borderTopWidth) +
        Number.parseFloat(panelStyles.borderBottomWidth);
      const step = balanced
        ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5
        : HEIGHT_STEP;
      const span = Math.min(
        MAX_HEIGHT_STEPS,
        Math.max(balanced ? 1 : MIN_HEIGHT_STEPS, Math.ceil(naturalHeight / step)),
      );
      setNaturalHeightSteps((current) => (current === span ? current : span));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    for (const child of panel.children) observer.observe(child);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [manualHeightSteps, enabled]);

  return {
    ref,
    heightSteps: manualHeightSteps ?? naturalHeightSteps,
  };
}
