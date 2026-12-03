import type { LocateFile, ViroWebModule, ViroWebModuleFactory } from "./types.js";

/**
 * Resolve the base URL (ending in "/") where the WASM assets
 * (viro-web.js/.wasm/.data) are served from. Resolution order:
 *
 *   1. explicit `baseUrl` argument (from ViroWebRenderer options)
 *   2. `globalThis.VIRO_WEB_ASSET_BASE` — set this when a bundler (Vite/webpack)
 *      rewrites `import.meta.url` and breaks relative resolution, or when assets
 *      are hosted elsewhere (CDN, /public, etc.)
 *   3. `new URL("../wasm/", import.meta.url)` — the default for direct ESM use,
 *      where the glue sits next to this module under the package's wasm/ dir.
 */
function resolveAssetBase(baseUrl?: string): string {
  const explicit = baseUrl ?? (globalThis as { VIRO_WEB_ASSET_BASE?: string }).VIRO_WEB_ASSET_BASE;
  if (typeof explicit === "string" && explicit.length > 0) {
    return explicit.endsWith("/") ? explicit : explicit + "/";
  }
  // The path goes through a variable so bundlers leave the expression alone. Written
  // as `new URL("../wasm/", import.meta.url)`, Vite treats it as an asset to resolve at
  // build time and warns that a directory "doesn't exist at build time" (the app still
  // ran), and at dev time rewrote it to the directory without its trailing slash.
  const dir = "../wasm/";
  const href = new URL(dir, import.meta.url).href;
  return href.endsWith("/") ? href : href + "/";
}

/**
 * Load and instantiate the WASM renderer module.
 *
 * The Emscripten glue (viro-web.js) is fetched from the asset base at runtime
 * rather than bundled, so the ~2MB payload is only paid for on demand. The
 * .wasm/.data sidecars are located from the same base (see resolveAssetBase).
 */
export interface LoadOptions {
  locateFile?: LocateFile;
  baseUrl?: string;
  /**
   * Custom loader for the Emscripten glue module. Provide this under bundlers
   * that can't dynamically import a runtime URL (e.g. Vite: pass
   * `() => import("./viro-web.js?url").then(u => import(u.default))`, or import
   * the glue directly). When set, you should also provide `locateFile` (or
   * `baseUrl`) so the .wasm/.data sidecars resolve correctly.
   */
  importGlue?: () => Promise<{ default?: ViroWebModuleFactory } | ViroWebModuleFactory>;
  /** Handed to the runtime as Module.onAbort; see ViroWebRendererOptions.onAbort. */
  onAbort?: (what: unknown) => void;
  /** Handed to the runtime as Module.preMainLoop and Module.postMainLoop. */
  preMainLoop?: () => void;
  postMainLoop?: () => void;
}

export async function loadViroWebModule(
  canvas: HTMLCanvasElement,
  opts: LoadOptions = {},
): Promise<ViroWebModule> {
  const base = resolveAssetBase(opts.baseUrl);

  let imported: { default?: ViroWebModuleFactory } | ViroWebModuleFactory;
  if (opts.importGlue) {
    imported = await opts.importGlue();
  } else {
    const glueUrl = base + "viro-web.js";
    // Indirect so no bundler parses a non-literal import(). Metro rejects one
    // outright, and strips the webpackIgnore comment before it would help.
    const importModule = new Function("u", "return import(u)") as (
      u: string,
    ) => Promise<{ default?: ViroWebModuleFactory } | ViroWebModuleFactory>;
    imported = await importModule(glueUrl);
  }

  const factory = ((imported as { default?: ViroWebModuleFactory }).default ??
    imported) as ViroWebModuleFactory;

  // Pin .wasm/.data resolution to the same base. Without this, Emscripten
  // resolves the preloaded .data against the host page's URL (→ 404) instead of
  // where the assets actually live.
  const moduleArg: Partial<ViroWebModule> = { canvas };
  (moduleArg as { locateFile?: LocateFile }).locateFile =
    opts.locateFile ?? ((path: string) => base + path);
  if (opts.onAbort) moduleArg.onAbort = opts.onAbort;
  if (opts.preMainLoop) moduleArg.preMainLoop = opts.preMainLoop;
  if (opts.postMainLoop) moduleArg.postMainLoop = opts.postMainLoop;

  return factory(moduleArg);
}
