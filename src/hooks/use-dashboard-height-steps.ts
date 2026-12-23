import { useLayoutEffect, useRef, useState } from "react";

const DESKTOP_GRID = "(min-width: 1280px)";
const HEIGHT_STEP = 24;
const MIN_HEIGHT_STEPS = 5;
const MAX_HEIGHT_STEPS = 48;

export function useDashboardHeightSteps(manualHeightSteps?: number) {
  const ref = useRef<HTMLElement>(null);
  const [naturalHeightSteps, setNaturalHeightSteps] = useState(MIN_HEIGHT_STEPS);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;

    const update = () => {
      if (!window.matchMedia(DESKTOP_GRID).matches || manualHeightSteps !== undefined) return;
      const grid = panel.parentElement;
      if (!grid) return;
      const header = panel.querySelector<HTMLElement>(".dashboard-widget-header");
      const body = panel.querySelector<HTMLElement>(".dashboard-widget-body");
      if (!header || !body) return;
      const panelStyles = getComputedStyle(panel);
      const naturalHeight =
        header.getBoundingClientRect().height +
        Number.parseFloat(getComputedStyle(header).marginBottom) +
        body.scrollHeight +
        Number.parseFloat(panelStyles.paddingTop) +
        Number.parseFloat(panelStyles.paddingBottom) +
        Number.parseFloat(panelStyles.borderTopWidth) +
        Number.parseFloat(panelStyles.borderBottomWidth);
      const span = Math.min(
        MAX_HEIGHT_STEPS,
        Math.max(MIN_HEIGHT_STEPS, Math.ceil(naturalHeight / HEIGHT_STEP)),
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
  }, [manualHeightSteps]);

  return {
    ref,
    heightSteps: manualHeightSteps ?? naturalHeightSteps,
  };
}
