const coreRoot = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/";
const integrity = {
    "ffmpeg-core.js": "sha256-Z6SPEWRfhUOfP95PIRkELBazdLkQIGt6eiTzQuKNyuM=",
    "ffmpeg-core.wasm": "sha256-n1eUelvVMNjwDFs/LLKjSS+qfl2CMxU0LWqGVtCmt7c="
};

async function downloadCore(file) {
    const response = await fetch(coreRoot + file, {
        integrity: integrity[file],
        signal: AbortSignal.timeout(60_000)
    });
    if (!response.ok) throw new Error("Could not download the transparent video encoder.");
    return response;
}

async function loadCore() {
    const [script, wasmBinary] = await Promise.all([
        downloadCore("ffmpeg-core.js").then(response => response.blob()),
        downloadCore("ffmpeg-core.wasm").then(response => response.arrayBuffer())
    ]);
    const scriptUrl = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
    try {
        const { default: createCore } = await import(scriptUrl);
        return await createCore({ wasmBinary: new Uint8Array(wasmBinary) });
    } finally {
        URL.revokeObjectURL(scriptUrl);
    }
}

export function transcodeTransparentMovie(core, frames) {
    const source = "frames.mov";
    const target = "transparent.mov";
    core.FS.writeFile(source, frames, { canOwn: true });
    const result = core.exec(
        "-hide_banner", "-loglevel", "error", "-i", source, "-map", "0:v:0",
        "-fps_mode", "passthrough", "-enc_time_base", "-1",
        "-c:v", "prores_ks", "-profile:v", "4444", "-alpha_bits", "8", "-pix_fmt", "yuva444p10le",
        "-vendor", "apl0", "-movflags", "+faststart", "-video_track_timescale", "30000", target
    );
    if (result !== 0) throw new Error("Could not encode the ProRes 4444 video.");
    return core.FS.readFile(target);
}

export function finalizeTransparentMovie(frames) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { type: "module" });
        function finish(error, video) {
            worker.terminate();
            if (error) reject(new Error(error));
            else resolve(new Blob([video], { type: "video/quicktime" }));
        }
        worker.onmessage = ({ data }) => finish(data.error, data.video);
        worker.onerror = event => finish(event.message || "The transparent video encoder did not start.");
        worker.onmessageerror = () => finish("Could not read the transparent video from the encoder.");
        worker.postMessage(frames);
    });
}

if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
    self.onmessage = async ({ data }) => {
        try {
            const core = await loadCore();
            const video = transcodeTransparentMovie(core, new Uint8Array(await data.arrayBuffer()));
            self.postMessage({ video }, [video.buffer]);
        } catch (error) {
            self.postMessage({ error: error.message || "The transparent video encoder stopped." });
        }
    };
}
