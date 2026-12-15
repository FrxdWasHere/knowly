/**
 * Animated Paper & Ink backdrop shared by the landing, sign-in and
 * account surfaces (CSS in styles.css, "Landing texture" section):
 * drifting graph paper, flat colour blocks at the edges, a notebook
 * margin rule and a red-pen loop. Decorative only (aria-hidden,
 * pointer-events none, absolutely positioned so it never shifts layout);
 * `calm` (Potato Mode / reduced motion) stills it completely into a
 * static texture. Content always sits on solid sheets above it.
 */
export function PaperTexture({
  calm,
  fixed = false,
}: {
  calm: boolean;
  /** Pin to the viewport (long pages) instead of the parent box. */
  fixed?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`landing-texture ${calm ? "landing-texture--still" : ""}`}
      style={fixed ? { position: "fixed" } : undefined}
    >
      <div className="landing-texture-grid" />
      <div className="landing-texture-margin" />
      <div className="landing-texture-block landing-texture-block--a -right-40 -top-20 size-64 bg-block-lemon/60 sm:-right-16 sm:size-80" />
      <div className="landing-texture-block landing-texture-block--b -left-44 bottom-[-6rem] size-56 bg-block-mint/50 sm:-left-40 sm:size-72" />
      <div className="landing-texture-block landing-texture-block--c right-[16%] top-[58%] hidden size-28 bg-block-grape/35 md:block" />
      <div className="landing-texture-block landing-texture-block--b left-[54%] top-[-3.5rem] hidden size-24 bg-block-sky/45 lg:block" />
      <svg
        viewBox="0 0 320 120"
        className="landing-texture-pen right-[4%] top-[6%] hidden w-72 md:block"
        fill="none"
      >
        <path
          d="M8 84 C 70 10, 150 118, 205 52 C 245 6, 300 30, 312 66"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path
          d="M286 44 L313 68 L282 78"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
