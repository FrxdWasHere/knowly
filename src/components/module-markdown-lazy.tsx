import { lazy, Suspense, type ComponentProps } from "react";
import type { ModuleMarkdownText as ModuleMarkdownTextType } from "@/components/module-markdown";

/**
 * Item 106: the Markdown renderer (react-markdown + remark-gfm,
 * remark-math, rehype-katex) loads on demand, not in the initial bundle.
 *
 * Call sites import `ModuleMarkdownText` from here instead of
 * `@/components/module-markdown` directly. The real component — and its
 * heavy renderer dependencies — arrive in a separate chunk the first time
 * a lesson or module page renders Markdown. While it loads, the raw
 * Markdown shows as plain text, so the page never blanks.
 *
 * The type-only import above is erased at compile time, so this wrapper
 * itself pulls nothing heavy in. (The test file imports the real
 * component directly, so its synchronous server render is unaffected.)
 */
const LazyModuleMarkdownText = lazy(() =>
  import("@/components/module-markdown").then((mod) => ({
    default: mod.ModuleMarkdownText,
  })),
);

export function ModuleMarkdownText(props: ComponentProps<typeof ModuleMarkdownTextType>) {
  return (
    <Suspense fallback={<div className={props.className}>{props.markdown}</div>}>
      <LazyModuleMarkdownText {...props} />
    </Suspense>
  );
}
