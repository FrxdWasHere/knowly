/**
 * Runtime polyfills for older WebKit (macOS Monterey WKWebView).
 *
 * The bundle targets Chrome 109 (Windows 8.1 WebView2), but esbuild's
 * target is a syntax ceiling only — it never polyfills runtime APIs.
 * APIs that are native in Chrome 109 arrived later in Safari:
 * `Object.hasOwn` / `structuredClone` / `Array.prototype.at` /
 * `findLast` are Safari 15.4+, and an un-updated Monterey install
 * ships Safari 15.0-15.3. Astryx's Theme calls `Object.hasOwn`
 * during root render, so on those machines the whole app died into
 * the root error boundary ("This page didn't load") before any
 * route could mount.
 *
 * Imported first from src/router.tsx so the shims exist before the
 * route tree (and Astryx) evaluate. Every shim is feature-detected:
 * on a modern engine this module is a no-op.
 */

type AnyRecord = Record<string, unknown>;

function define(target: object, key: string, value: unknown): void {
  if (key in target) return;
  Object.defineProperty(target, key, {
    value,
    writable: true,
    configurable: true,
  });
}

export function installLegacyPolyfills(): void {
  // Object.hasOwn — Safari 15.4+, Chrome 93+.
  define(Object, "hasOwn", (object: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(object, key),
  );

  // structuredClone — Safari 15.4+, Chrome 98+. JSON fallback covers
  // the plain-data clones the app makes (deck/state snapshots); it
  // does not preserve Dates/Maps/Sets, which is why native wins when
  // present.
  if (typeof globalThis.structuredClone !== "function") {
    globalThis.structuredClone = <T>(value: T): T =>
      value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
  }

  const arrayProto = Array.prototype as unknown as AnyRecord;

  // Array.prototype.at — Safari 15.4+, Chrome 92+.
  define(arrayProto, "at", function (this: unknown[], index: number) {
    const i = Math.trunc(index) || 0;
    return this[i < 0 ? this.length + i : i];
  });

  // findLast / findLastIndex — Safari 15.4+, Chrome 97+.
  define(
    arrayProto,
    "findLast",
    function (
      this: unknown[],
      predicate: (value: unknown, index: number, array: unknown[]) => unknown,
      thisArg?: unknown,
    ) {
      for (let i = this.length - 1; i >= 0; i -= 1) {
        if (predicate.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    },
  );
  define(
    arrayProto,
    "findLastIndex",
    function (
      this: unknown[],
      predicate: (value: unknown, index: number, array: unknown[]) => unknown,
      thisArg?: unknown,
    ) {
      for (let i = this.length - 1; i >= 0; i -= 1) {
        if (predicate.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    },
  );

  // Change-array-by-copy — Safari 16.0+, Chrome 110+. (Past the
  // Chrome 109 ceiling too, so these also protect Win8.1 WebView2.)
  define(
    arrayProto,
    "toSorted",
    function (this: unknown[], compare?: (a: never, b: never) => number) {
      return [...this].sort(compare as ((a: unknown, b: unknown) => number) | undefined);
    },
  );
  define(arrayProto, "toReversed", function (this: unknown[]) {
    return [...this].reverse();
  });
  define(
    arrayProto,
    "toSpliced",
    function (this: unknown[], start: number, deleteCount?: number, ...items: unknown[]) {
      const copy = [...this];
      if (arguments.length <= 1) copy.splice(start);
      else copy.splice(start, deleteCount ?? 0, ...items);
      return copy;
    },
  );
  define(arrayProto, "with", function (this: unknown[], index: number, value: unknown) {
    const copy = [...this];
    const i = index < 0 ? copy.length + index : index;
    if (i < 0 || i >= copy.length) throw new RangeError(`Invalid index: ${index}`);
    copy[i] = value;
    return copy;
  });

  // String.prototype.replaceAll — Safari 13.1+ (already fine), kept
  // for completeness on any older WebView.
  define(
    String.prototype as unknown as AnyRecord,
    "replaceAll",
    function (this: string, search: string | RegExp, replacement: string) {
      if (search instanceof RegExp) {
        if (!search.global) {
          throw new TypeError("String.prototype.replaceAll called with a non-global RegExp");
        }
        return this.replace(search, replacement);
      }
      return this.split(search).join(replacement);
    },
  );

  // Promise.withResolvers — Safari 17.4+, Chrome 119+.
  define(Promise, "withResolvers", () => {
    let resolve!: (value: never) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res as (value: never) => void;
      reject = rej;
    });
    return { promise, resolve, reject };
  });

  // URL.canParse — Safari 17.0+, Chrome 120+. (Zod feature-detects
  // it, but other callers may not.)
  if (typeof URL !== "undefined") {
    define(URL, "canParse", (url: string, base?: string) => {
      try {
        new URL(url, base);
        return true;
      } catch {
        return false;
      }
    });
  }

  // Object.groupBy / Map.groupBy — Safari 17.4+, Chrome 117+.
  const groupBy = (
    items: Iterable<unknown>,
    callback: (item: unknown, index: number) => PropertyKey,
    asMap: boolean,
  ) => {
    const groups = new Map<PropertyKey, unknown[]>();
    let index = 0;
    for (const item of items) {
      const key = callback(item, index);
      index += 1;
      const bucket = groups.get(key);
      if (bucket) bucket.push(item);
      else groups.set(key, [item]);
    }
    return asMap ? groups : Object.fromEntries(groups);
  };
  define(Object, "groupBy", (items: Iterable<unknown>, callback: never) =>
    groupBy(items, callback as (item: unknown, index: number) => PropertyKey, false),
  );
  define(Map, "groupBy", (items: Iterable<unknown>, callback: never) =>
    groupBy(items, callback as (item: unknown, index: number) => PropertyKey, true),
  );
}

installLegacyPolyfills();

/**
 * Inline-script form of the critical shims, rendered into <head> by
 * the root shell. Module evaluation order across chunks is not
 * guaranteed to run the router import before Astryx's theme module,
 * but a classic inline script always runs before deferred module
 * scripts. Keep this list to boot-critical APIs; the module above
 * installs the full set.
 */
export const LEGACY_POLYFILL_SCRIPT = `(()=>{try{
if(!Object.hasOwn)Object.hasOwn=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)};
if(typeof structuredClone!=="function")window.structuredClone=function(v){return v===undefined?v:JSON.parse(JSON.stringify(v))};
var ap=Array.prototype;
if(!ap.at)ap.at=function(i){i=Math.trunc(i)||0;return this[i<0?this.length+i:i]};
if(!ap.findLast)ap.findLast=function(f,t){for(var i=this.length-1;i>=0;i--){if(f.call(t,this[i],i,this))return this[i]}return undefined};
if(!ap.findLastIndex)ap.findLastIndex=function(f,t){for(var i=this.length-1;i>=0;i--){if(f.call(t,this[i],i,this))return i}return -1};
if(!Promise.withResolvers)Promise.withResolvers=function(){var r,j;var p=new Promise(function(a,b){r=a;j=b});return{promise:p,resolve:r,reject:j}};
}catch(e){}})();`;
