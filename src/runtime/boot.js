import * as esbuild from "./esbuild.js";
import { modules } from "./vendor.js";
import { attachCachePicker } from "../cache-picker.js";

const message = document.getElementById("loading-text");
const retry = document.getElementById("retry-engine");
const hostedCache = "rune-studio-desktop-runtime-v1";
const origins = [
  commit => "https://cdn.jsdelivr.net/gh/skillbert/rsmv@" + commit + "/",
  commit => "https://raw.githubusercontent.com/skillbert/rsmv/" + commit + "/"
];

async function checkedFetch(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(24_000) });
  if (!response.ok) throw new Error("HTTP " + response.status + " for " + new URL(url).pathname);
  return response;
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function packSources({ commit, files }, entry) {
  let loaded = 0;
  const text = new TextDecoder();
  const base = "https://source.rsmv.invalid/";
  const candidate = (input, parent) => {
    const resolved = new URL(input, new URL(parent, base)).pathname.slice(1).replace(/\/$/, "");
    return [
      resolved, resolved.replace(/\.js$/, ".ts"), resolved + ".ts", resolved + ".tsx",
      resolved + ".js", resolved + "/index.ts", resolved + "/index.tsx", resolved + "/index.js",
      resolved + "/dist/index.js"
    ].find(name => Object.hasOwn(files, name));
  };
  const stubs = new Map([
    ["src/cache/fscache.ts", "export class FileSourceFsCache { static tryCreate() { return null; } }"],
    ["src/cache/sqlitewasm.ts", "export class WasmGameCacheLoader {}"],
    ["node-fetch", "export default (...args) => globalThis.RuneStudioFetch(...args);"],
    ["electron", "export default {};"],
    ["electron/renderer", "export default {};"],
    ["sharp", "export default {};"],
    ["@sqlite.org/sqlite-wasm", "export default async () => { throw new Error('The browser edition reads from the online archive.'); };"],
    ["sqlite3", "export default {};"],
    ["fs", "export default {};"],
    ["fs/promises", "export default {};"],
    ["net", "export default {};"]
  ]);

  async function upstreamFile(path) {
    const errors = [];
    for (const origin of origins) {
      try {
        const bytes = await (await checkedFetch(origin(commit) + path)).arrayBuffer();
        if (await sha256(bytes) !== files[path]) throw new Error("Source verification failed for " + path);
        return text.decode(bytes);
      } catch (error) { errors.push(error.message); }
    }
    throw new Error("Could not load " + path + " from RSMV. " + errors.join(" / "));
  }

  return {
    name: "public-rsmv-source",
    setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (args.kind === "entry-point") return { path: "studio-engine.ts", namespace: "studio-entry" };
        if (args.path.startsWith(".")) {
          const resolved = candidate(args.path, args.importer);
          if (resolved) return { path: resolved, namespace: stubs.has(resolved) ? "shim" : "upstream" };
        }
        if (stubs.has(args.path)) return { path: args.path, namespace: "shim" };
        if (Object.hasOwn(modules, args.path)) return { path: args.path, namespace: "npm" };
        return { errors: [{ text: "Cannot resolve " + args.path + " from " + args.importer }] };
      });
      build.onLoad({ filter: /.*/, namespace: "studio-entry" }, () => ({
        contents: 'import { Buffer as WebBuffer } from "buffer"; import browserProcess from "process";\n' +
          'globalThis.Buffer = WebBuffer; globalThis.process = browserProcess;\n' + entry,
        loader: "ts"
      }));
      build.onLoad({ filter: /.*/, namespace: "shim" }, args => ({ contents: stubs.get(args.path), loader: "js" }));
      build.onLoad({ filter: /.*/, namespace: "npm" }, args => {
        const pkg = modules[args.path];
        const names = new Set([...Object.keys(pkg), ...Object.keys(pkg.default ?? {})]);
        const exports = [...names].filter(key => key !== "default" && /^[$A-Z_a-z][$\w]*$/.test(key))
          .map((key, index) => "const value" + index + " = pkg." + key + " ?? pkg.default?." + key + "; export {value" + index + " as " + key + "};");
        return {
          contents: "const pkg = globalThis.RuneStudioModules[" + JSON.stringify(args.path) + "];\n" +
            "export default pkg.default ?? pkg;\n" + exports.join("\n"),
          loader: "js"
        };
      });
      build.onLoad({ filter: /.*/, namespace: "upstream" }, async args => {
        let contents = await upstreamFile(args.path);
        if (++loaded % 18 === 0) message.textContent = "Preparing the cache reader · " + loaded + " source files";
        const ext = args.path.split(".").at(-1);
        const loader = ["js", "jsx", "ts", "tsx"].includes(ext) ? ext : ext === "mjs" ? "js" : "text";
        if (loader !== "text") {
          contents = contents.replace(/new URL\(\s*(['"])([^'"]+)\1,\s*import\.meta\.url\s*\)/g,
            (_, _quote, target) => "new URL(" + JSON.stringify(new URL(target, origins[0](commit) + args.path).href) + ")");
        }
        return { contents, loader };
      });
    }
  };
}

async function start() {
  const revision = await (await checkedFetch(new URL("./build.json", import.meta.url))).json();
  const cache = await caches.open(hostedCache).catch(() => null);
  const cacheKey = new URL("./compiled/" + revision.revision + ".js", import.meta.url);
  const previous = cache && await cache.match(cacheKey);
  let code = previous ? await previous.text() : "";
  if (!code) {
    message.textContent = "Preparing the cache reader for this browser…";
    const [manifest, entry] = await Promise.all([
      checkedFetch(new URL("./upstream-tree.json", import.meta.url)).then(response => response.json()),
      checkedFetch(new URL("./studio-engine.ts", import.meta.url)).then(response => response.text()),
      esbuild.initialize({ wasmURL: new URL("./esbuild.wasm", import.meta.url), worker: true })
    ]);
    const result = await esbuild.build({
      entryPoints: ["studio-engine.ts"], bundle: true, write: false,
      platform: "browser", format: "esm", target: "es2022", jsx: "automatic",
      tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: true } },
      logLevel: "silent", treeShaking: true, plugins: [packSources(manifest, entry)]
    });
    code = result.outputFiles[0].text;
  }
  globalThis.RuneStudioCache = activeCache;
  globalThis.RuneStudioModules = modules;
  globalThis.RuneStudioFetch = globalThis.fetch.bind(globalThis);
  globalThis.Buffer = modules.buffer.Buffer;
  globalThis.process = modules.process.default;
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    await import(url);
    if (!globalThis.RuneEngine) throw new Error("The cache reader did not initialize.");
  } catch (error) {
    if (previous) await cache.delete(cacheKey).catch(() => {});
    throw error;
  } finally { URL.revokeObjectURL(url); }
  if (!previous && cache) {
    cache.put(cacheKey, new Response(code)).catch(() => {});
    cache.keys().then(keys => Promise.all(keys.filter(request => request.url !== cacheKey.href).map(request => cache.delete(request))))
      .catch(() => {});
  }

  message.textContent = "Connecting to the OpenRS2 archive…";
  await import("../studio.js");
}

const activeCache = attachCachePicker();
retry.addEventListener("click", () => location.reload());
start().catch(error => {
  const details = error.errors?.slice(0, 4).map(entry => entry.text).join(" · ") || error.message;
  console.error(error);
  message.textContent = "Could not open the online cache reader.";
  document.getElementById("status").textContent = details;
  document.getElementById("status").classList.add("error");
  retry.hidden = false;
});
