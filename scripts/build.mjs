import { cp, mkdir, copyFile, readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild-wasm";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const file = name => path.join(projectRoot, name);
await mkdir(file("dist/runtime"), { recursive: true });
const appFiles = ["index.html", "studio.css", "studio.js", "studio-updates.js", "cache-picker.js", "map-locator.js", "showcase.js", "showcase-mov.js", "showcase-prores.js", "studio.ico"];
for (const name of appFiles) {
  await copyFile(file("src/" + name), file("dist/" + name));
}
await cp(file("src/runtime"), file("dist/runtime"), { recursive: true });
await copyFile(file("engine/studio-engine.ts"), file("dist/runtime/studio-engine.ts"));
await copyFile(file("node_modules/esbuild-wasm/esm/browser.min.js"), file("dist/runtime/esbuild.js"));
await copyFile(file("node_modules/esbuild-wasm/esbuild.wasm"), file("dist/runtime/esbuild.wasm"));

const result = await build({
  absWorkingDir: projectRoot,
  entryPoints: { "runtime/vendor": "scripts/vendor.mjs", "showcase-mp4": "src/showcase-mp4.js" },
  outdir: "dist",
  bundle: true, format: "esm", platform: "browser", target: "es2022", metafile: true,
  minify: true, legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: {
    stream: "stream-browserify", assert: "assert", util: "util", path: "path-browserify",
    buffer: "buffer", zlib: "browserify-zlib"
  },
  inject: ["scripts/vendor-globals.mjs"]
});
const packages = new Set(["esbuild-wasm"]);
for (const input of Object.keys(result.metafile.inputs)) {
  for (const match of input.matchAll(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g)) packages.add(match[1]);
}
const notices = [];
for (const name of [...packages].sort()) {
  const folder = file("node_modules/" + name);
  const packageInfo = JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));
  const files = (await readdir(folder)).filter(entry => /^licen[cs]e(?:\..+)?$|^copying(?:\..+)?$/i.test(entry));
  notices.push(name + " " + packageInfo.version + " — " + (packageInfo.license || "See package"));
  for (const entry of files) notices.push(await readFile(path.join(folder, entry), "utf8"));
}
await writeFile(file("dist/runtime/licenses.txt"), notices.join("\n\n") + "\n");
const keyedFiles = ["upstream-tree.json", "boot.js", "studio-engine.ts", "vendor.js"];
const sha = createHash("sha256");
for (const name of keyedFiles) sha.update(await readFile(file("dist/runtime/" + name)));
await writeFile(file("dist/runtime/build.json"), JSON.stringify({ revision: sha.digest("hex") }) + "\n");

const { version } = JSON.parse(await readFile(file("package.json"), "utf8"));
const buildHash = createHash("sha256").update(version);
const buildFiles = [
  ...[...appFiles, "showcase-mp4.js"].map(name => "dist/" + name),
  ...[...keyedFiles, "esbuild.js", "esbuild.wasm"].map(name => "dist/runtime/" + name),
  "server.cjs", "source/Launcher.cs", "source/save_blend.py"
];
for (const name of buildFiles) {
  buildHash.update(name).update(await readFile(file(name)));
}
const buildId = buildHash.digest("hex").slice(0, 8);
const index = await readFile(file("dist/index.html"), "utf8");
await writeFile(file("dist/index.html"), index
  .replace('id="studio-build"', `id="studio-build" data-edition="windows" data-version="${version}" data-build-id="${buildId}"`)
  .replace("<!-- studio-build -->", `Windows v${version} (${buildId})`));
