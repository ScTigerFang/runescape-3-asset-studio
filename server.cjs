const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");

const run = promisify(execFile);
const host = "127.0.0.1";
const port = Number(process.env.RUNE_STUDIO_PORT || 47361);
const origin = "http://" + host + ":" + port;
const web = path.join(__dirname, "dist");
const maxModel = 1024 * 1024 * 1024;
const contentTypes = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8", ".ts": "text/plain; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".wasm": "application/wasm", ".ico": "image/x-icon"
};

function respond(res, status, body, type = "text/plain; charset=utf-8") {
    res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(body);
}

function findBlender() {
    const install = path.join(process.env.ProgramFiles || "C:/Program Files", "Blender Foundation");
    const versions = fs.existsSync(install) ? fs.readdirSync(install)
        .filter(name => /^Blender [\d.]+$/.test(name))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
    return [process.env.RUNE_STUDIO_BLENDER, ...versions.map(name => path.join(install, name, "blender.exe"))]
        .find(candidate => candidate && fs.existsSync(candidate));
}

function projectFileName(suggestedName) {
    const stem = suggestedName.replace(/\.blend$/i, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
        .trim().replace(/[. ]+$/, "").slice(0, 90) || "Rune asset";
    const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem);
    return (reserved ? "_" : "") + stem + ".blend";
}

async function saveProject(res, launcher, output, name) {
    try {
        await run(launcher, ["--save-blend", output, name], { cwd: __dirname });
        return respond(res, 201, "");
    } catch (error) {
        if (error.code === 2) {
            res.writeHead(204).end();
            return;
        }
        console.error(error.stderr || error.message);
        return respond(res, 409, "Windows could not save the Blender project. Try a new filename or a different folder.");
    }
}

async function convert(req, res, suggestedName) {
    if (req.headers.origin !== origin || req.headers["x-rune-studio"] !== "1") {
        return respond(res, 403, "Open Rune Asset Studio to export a Blender project.");
    }
    const length = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length < 20 || length > maxModel) {
        return respond(res, 413, "The model is larger than 1 GB. Export a smaller map area.");
    }
    const blender = findBlender();
    if (!blender) return respond(res, 503, "Blender was not found. You can export GLB and import it in Blender.");
    const temp = await fsp.mkdtemp(path.join(process.env.RUNE_STUDIO_TEMP || os.tmpdir(), "RuneAssetStudio-"));
    try {
        const model = path.join(temp, "asset.glb");
        const output = path.join(temp, "asset.blend");
        let bytesRead = 0;
        const counter = new Transform({
            transform(chunk, encoding, callback) {
                bytesRead += chunk.length;
                callback(bytesRead > length ? Error("Invalid GLB size.") : null, chunk);
            }
        });
        await pipeline(req, counter, fs.createWriteStream(model, { flags: "wx" }));
        const file = await fsp.open(model, "r");
        const header = Buffer.alloc(12);
        try { await file.read(header); }
        finally { await file.close(); }
        if (header.toString("ascii", 0, 4) !== "glTF" || header.readUInt32LE(4) !== 2 ||
            header.readUInt32LE(8) !== length || bytesRead !== length) {
            return respond(res, 400, "The model is not a valid GLB 2.0 file.");
        }

        try {
            await run(blender, [
                "--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
                "--python", path.join(__dirname, "source", "save_blend.py"), "--", model, output
            ], { windowsHide: true, cwd: temp, timeout: 300_000, maxBuffer: 1024 * 1024 });
        } catch (error) {
            console.error(error.stdout || error.message);
            return respond(res, 502, "Blender could not save this project. Try exporting GLB.");
        }
        const stat = await fsp.stat(output);
        if (!stat.isFile() || stat.size === 0) {
            return respond(res, 502, "Blender did not create a project. Try exporting GLB.");
        }
        const launcher = path.join(__dirname, "RuneScape 3 Asset Studio by TigerFang.exe");
        if (suggestedName && fs.existsSync(launcher)) {
            return await saveProject(res, launcher, output, projectFileName(suggestedName));
        }
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": stat.size });
        await pipeline(fs.createReadStream(output), res);
    } finally {
        await Promise.all(["asset.glb", "asset.blend"].map(name =>
            fsp.unlink(path.join(temp, name)).catch(error => {
                if (error.code !== "ENOENT") console.error(error.message);
            })
        ));
        await fsp.rmdir(temp).catch(error => console.error(error.message));
    }
}

async function reportStudioUpdate(res) {
    try {
        const response = await fetch("https://api.github.com/repos/ScTigerFang/runescape-3-asset-studio/releases/latest", {
            signal: AbortSignal.timeout(6000),
            headers: { Accept: "application/vnd.github+json", "User-Agent": "RuneScape-3-Asset-Studio" }
        });
        if (!response.ok) throw new Error("Release request failed");
        const release = await response.json();
        const tag = release.tag_name;
        if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag)) {
            throw new Error("No stable Windows release found");
        }
        if (!release.assets?.some(asset => asset.state === "uploaded" &&
            asset.name === "RuneScape-3-Asset-Studio-" + tag + "-Windows-x64.zip")) {
            throw new Error("No Windows download found");
        }
        return respond(res, 200, JSON.stringify({ version: tag.slice(1) }), "application/json; charset=utf-8");
    } catch {
        return respond(res, 503, "Could not check for Studio updates.");
    }
}

const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    res.setHeader("Content-Security-Policy", [
        "default-src 'self'", "script-src 'self' blob: 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
        "connect-src 'self' https://archive.openrs2.org https://cdn.jsdelivr.net https://raw.githubusercontent.com", "img-src 'self' data: blob: https://raw.githubusercontent.com",
        "worker-src 'self' blob:", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'"
    ].join("; "));
    if (req.headers.host !== host + ":" + port || req.headers["sec-fetch-site"] === "cross-site") {
        return respond(res, 403, "This app accepts local requests only.");
    }

    try {
        const url = new URL(req.url, origin);
        if (url.pathname === "/health" && req.method === "GET") {
            return respond(res, 200, "rune-asset-studio-desktop/18");
        }
        if (url.pathname === "/api/studio-update" && req.method === "GET") {
            return await reportStudioUpdate(res);
        }
        if (url.pathname === "/api/appearance" && req.method === "GET") {
            const name = url.searchParams.get("name")?.trim();
            if (!name || !/^[a-z0-9 _-]{1,12}$/i.test(name)) return respond(res, 400, "Enter a valid RS3 name.");
            const endpoint = "https://secure.runescape.com/m=avatar-rs/" + encodeURIComponent(name) + "/appearance.dat";
            let response;
            try { response = await fetch(endpoint, { signal: AbortSignal.timeout(15_000) }); }
            catch { return respond(res, 502, "Could not reach Jagex's appearance service. Try again or use a saved outfit."); }
            const result = response.ok ? (await response.text()).trim() : "";
            if (!/^[A-Za-z0-9*+/_=-]{25,2000}$/.test(result)) {
                return respond(res, 404, "No public appearance was found. Try a saved appearance code or outfit file.");
            }
            return respond(res, 200, result);
        }
        if (url.pathname === "/api/blend" && req.method === "POST") {
            return await convert(req, res, url.searchParams.get("name"));
        }
        if (req.method !== "GET") return respond(res, 405, "Method not allowed.");

        const route = url.pathname === "/" ? "/index.html" : url.pathname;
        if (!/^\/(?:runtime\/)?[\w.-]+$/.test(route)) return respond(res, 404, "Not found.");
        const file = path.join(web, route.slice(1));
        const type = contentTypes[path.extname(file)];
        if (!type) return respond(res, 404, "Not found.");
        const stat = await fsp.stat(file).catch(() => null);
        if (!stat?.isFile()) return respond(res, 404, "Not found.");
        res.writeHead(200, {
            "Content-Type": type, "Content-Length": stat.size,
            "Cache-Control": "no-cache"
        });
        await pipeline(fs.createReadStream(file), res);
    } catch (error) {
        console.error(error.message);
        if (!res.headersSent && !res.destroyed) respond(res, 500, "Rune Asset Studio could not complete that request.");
        else if (!res.destroyed) res.destroy();
    }
});

server.listen(port, host, () => console.log("Rune Asset Studio " + origin));
server.on("error", error => { console.error(error.message); process.exitCode = 1; });
