/**
 * `Promise.withResolvers` polyfill for pdf.js on Chromium 109.
 *
 * pdfjs-dist 6.4.299 calls `Promise.withResolvers()` (Chrome 119+) in both
 * its main-thread bundle (28 calls) and its worker (13 calls). The main
 * thread is covered by `ensurePromiseWithResolvers()` below, called before
 * the dynamic `pdfjs-dist` import in both PDF call sites. The worker loads
 * as a separate `?url` asset that the build target does not transpile and
 * that a main-thread polyfill cannot reach, so the 109 build patches the
 * emitted worker asset instead (see `chromium109CssPlugin` in
 * `vite.config.ts`, which rewrites its `Promise.withResolvers()` calls to
 * the same shape defined here).
 *
 * The polyfill is installed only when the runtime lacks it, so modern
 * browsers keep the native implementation.
 */
export function ensurePromiseWithResolvers(): void {
  const promiseCtor = Promise as unknown as Record<string, unknown>;
  if (typeof promiseCtor.withResolvers === "function") return;
  promiseCtor.withResolvers = function <T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}
