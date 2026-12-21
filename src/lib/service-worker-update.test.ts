/**
 * Service-worker update watcher tests (#114).
 *
 * The watcher is a pure state machine over a registration + the
 * serviceWorker global, so it is tested here with fakes — no browser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { shouldFillRuntimeCache, watchServiceWorkerUpdates } from "./service-worker-update";

type Listener = (...args: never[]) => void;

function makeEventTarget() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    listeners,
    addEventListener(type: string, fn: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn);
    },
    emit(type: string, ...args: never[]) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(...args);
    },
  };
}

function makeWorker(state: string) {
  const target = makeEventTarget();
  return {
    ...target,
    state,
    setState(next: string) {
      (this as { state: string }).state = next;
      target.emit("statechange");
    },
  };
}

function setup(options: {
  controller?: object | null;
  installing?: ReturnType<typeof makeWorker> | null;
  waiting?: object | null;
}) {
  const registrationTarget = makeEventTarget();
  const registration = {
    ...registrationTarget,
    installing: options.installing ?? null,
    waiting: options.waiting ?? null,
  };
  const swTarget = makeEventTarget();
  const serviceWorker = {
    ...swTarget,
    controller: options.controller ?? null,
  };
  vi.stubGlobal("navigator", { serviceWorker });
  return { registration, serviceWorker };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("watchServiceWorkerUpdates (#114)", () => {
  it("notifies when a new worker installs while a controller exists", () => {
    const worker = makeWorker("installing");
    const { registration } = setup({ controller: {}, installing: worker });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    worker.setState("installed");

    expect(onUpdateReady).toHaveBeenCalledTimes(1);
  });

  it("stays silent on first install (no controller to replace)", () => {
    const worker = makeWorker("installing");
    const { registration } = setup({ controller: null, installing: worker });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    worker.setState("installed");

    expect(onUpdateReady).not.toHaveBeenCalled();
  });

  it("notifies immediately when a worker is already waiting", () => {
    const { registration } = setup({ controller: {}, waiting: {} });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    expect(onUpdateReady).toHaveBeenCalledTimes(1);
  });

  it("notifies on controllerchange when the tab already had a controller", () => {
    const { registration, serviceWorker } = setup({ controller: {} });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    serviceWorker.emit("controllerchange");

    expect(onUpdateReady).toHaveBeenCalledTimes(1);
  });

  it("stays silent on the first controllerchange (first install)", () => {
    const { registration, serviceWorker } = setup({ controller: null });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    serviceWorker.emit("controllerchange");

    expect(onUpdateReady).not.toHaveBeenCalled();
  });

  it("notifies at most once across updatefound + controllerchange", () => {
    const worker = makeWorker("installing");
    const { registration, serviceWorker } = setup({ controller: {}, installing: worker });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    worker.setState("installed");
    serviceWorker.emit("controllerchange");
    worker.setState("activated");

    expect(onUpdateReady).toHaveBeenCalledTimes(1);
  });

  it("cleanup removes both listeners", () => {
    const { registration, serviceWorker } = setup({ controller: {} });
    const onUpdateReady = vi.fn();
    const stop = watchServiceWorkerUpdates(registration as never, { onUpdateReady });
    stop();

    expect(registration.listeners.get("updatefound")?.size ?? 0).toBe(0);
    expect(serviceWorker.listeners.get("controllerchange")?.size ?? 0).toBe(0);
    serviceWorker.emit("controllerchange");
    expect(onUpdateReady).not.toHaveBeenCalled();
  });

  it("tracks a worker that starts installing after updatefound fires", () => {
    const { registration } = setup({ controller: {} });
    const onUpdateReady = vi.fn();
    watchServiceWorkerUpdates(registration as never, { onUpdateReady });

    const worker = makeWorker("installing");
    (registration as { installing: unknown }).installing = worker;
    registration.emit("updatefound");
    worker.setState("installed");

    expect(onUpdateReady).toHaveBeenCalledTimes(1);
  });
});

describe("shouldFillRuntimeCache (Wave D)", () => {
  it("fills by default and on fast connections", () => {
    expect(shouldFillRuntimeCache(undefined)).toBe(true);
    expect(shouldFillRuntimeCache({ effectiveType: "4g" })).toBe(true);
    expect(shouldFillRuntimeCache({ effectiveType: "3g" })).toBe(true);
  });

  it("never fills on data-saver or 2g", () => {
    expect(shouldFillRuntimeCache({ saveData: true, effectiveType: "4g" })).toBe(false);
    expect(shouldFillRuntimeCache({ effectiveType: "2g" })).toBe(false);
    expect(shouldFillRuntimeCache({ effectiveType: "slow-2g" })).toBe(false);
  });
});
