import { startTransparentRecorder } from "./showcase-mov.js";

const sizes = {
    landscape: [16, 9],
    square: [1, 1],
    vertical: [9, 16]
};
const colors = { studio: "#19211b", green: "#00ff00" };
const videoTypes = [
    "video/mp4;codecs=avc1.420028", "video/mp4",
    "video/webm;codecs=vp8", "video/webm"
];

function exportSize(frame, format, edge) {
    const [width, height] = sizes[format] ?? [Math.max(1, frame.clientWidth), Math.max(1, frame.clientHeight)];
    const scale = edge / Math.max(width, height);
    return [Math.max(2, Math.round(width * scale / 2) * 2), Math.max(2, Math.round(height * scale / 2) * 2)];
}

function turnFrames(turntable, seconds, signal) {
    return new Promise((resolve, reject) => {
        let start;
        let frame;
        let last = -Infinity;
        const abort = () => finish();
        function finish(error) {
            cancelAnimationFrame(frame);
            signal.removeEventListener("abort", abort);
            if (error) reject(error);
            else resolve();
        }
        function tick(now) {
            start ??= now;
            const revolutions = (now - start) / (seconds * 1000);
            try {
                if (now - last >= 28) {
                    turntable.render((revolutions % 1) * 2 * Math.PI);
                    last = now;
                }
            } catch (error) {
                finish(error);
                return;
            }
            frame = requestAnimationFrame(tick);
        }
        if (signal.aborted) return abort();
        signal.addEventListener("abort", abort, { once: true });
        frame = requestAnimationFrame(tick);
    });
}

function startRecorder(stream) {
    for (const type of videoTypes) {
        if (!MediaRecorder.isTypeSupported(type)) continue;
        try {
            const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
            const chunks = [];
            const finished = new Promise((resolve, reject) => {
                recorder.addEventListener("dataavailable", event => {
                    if (event.data.size) chunks.push(event.data);
                });
                recorder.addEventListener("error", event => {
                    reject(event.error ?? new Error("The browser could not encode the video."));
                }, { once: true });
                recorder.addEventListener("stop", () => {
                    resolve(new Blob(chunks, { type: recorder.mimeType || type }));
                }, { once: true });
            });
            recorder.start();
            return { recorder, finished };
        } catch { /* Try the next codec if the browser cannot start this encoder. */ }
    }
    throw new Error("This browser could not start MP4 or WebM recording.");
}

export function createShowcase({ viewport, run, showStatus, download, assetName }) {
    const el = id => document.getElementById(id);
    const frame = el("preview-frame");
    const panel = el("showcase-panel");
    const background = el("showcase-background");
    const format = el("showcase-format");
    const duration = el("showcase-duration");
    const play = el("showcase-play");
    const saveImage = el("showcase-png");
    const saveVideo = el("showcase-video");
    const heading = panel.querySelector("summary");
    const canRecord = typeof MediaRecorder !== "undefined" && !!HTMLCanvasElement.prototype.captureStream &&
        videoTypes.some(type => MediaRecorder.isTypeSupported(type));
    let preview;
    let recording;
    let busy = false;
    let ready = false;

    const videoNote = el("showcase-video-note");
    const transparentNote = el("showcase-transparent-note");

    function sync(isBusy = busy, isReady = ready) {
        busy = isBusy;
        ready = isReady;
        const captureLocked = busy || !ready || Boolean(recording);
        const isRecording = recording?.state === "recording";
        const isSaving = Boolean(recording) && !isRecording;
        for (const control of [background, format, saveImage]) control.disabled = captureLocked;
        for (const control of [duration, play]) control.disabled = busy || !ready;
        const transparent = background.value === "transparent";
        saveVideo.disabled = isSaving || (!isRecording && (busy || !ready || (!transparent && !canRecord)));
        saveVideo.textContent = isRecording ? "Stop recording" : isSaving ? "Saving video…" :
            transparent ? "Record transparent MOV" : "Record video";
        videoNote.hidden = transparent || canRecord;
        transparentNote.hidden = !transparent;
        saveVideo.classList.toggle("recording", isRecording);
        heading.setAttribute("aria-disabled", String(Boolean(recording)));
        frame.classList.toggle("turning", Boolean(preview));
        play.textContent = preview ? "Stop turntable" : "Play turntable";
        play.setAttribute("aria-pressed", String(!!preview));
    }

    function stopPreview() {
        preview?.controller.abort();
        preview?.turntable.restore();
        preview = undefined;
        sync();
    }

    background.addEventListener("change", () => {
        frame.dataset.background = background.value;
        sync();
    });
    format.addEventListener("change", () => { frame.dataset.format = format.value; });
    heading.addEventListener("click", event => {
        if (recording) event.preventDefault();
    });
    panel.addEventListener("toggle", () => { if (!panel.open) stopPreview(); });
    play.addEventListener("click", () => {
        if (preview) return stopPreview();
        try {
            const controller = new AbortController();
            const turntable = viewport.turntable();
            preview = { controller, turntable };
            sync();
            turnFrames(turntable, Number(duration.value), controller.signal).catch(error => {
                stopPreview();
                showStatus(error.message, true);
            });
        } catch (error) {
            showStatus(error.message, true);
        }
    });

    saveImage.addEventListener("click", () => {
        run("Rendering thumbnail…", async () => {
            const snapshot = viewport.capture(...exportSize(frame, format.value, 1920), colors[background.value]);
            try {
                snapshot.render();
                const png = await new Promise(resolve => snapshot.canvas.toBlob(resolve, "image/png"));
                if (!png?.size) throw new Error("The browser could not create the PNG.");
                download(png, assetName() + " - Thumbnail.png");
                showStatus("Thumbnail PNG downloaded.");
            } finally {
                snapshot.dispose();
            }
        }, undefined, false);
    });

    async function recordVideo() {
        const name = assetName();
        const transparent = background.value === "transparent";
        let capture;
        let stream;
        let recorder;
        let sample;
        let frameId;
        let lastFrame = -Infinity;
        let renderError;

        function draw(now) {
            if (recorder.state !== "recording") return;
            try {
                if (now - lastFrame >= 28) {
                    capture.render();
                    sample?.(now);
                    lastFrame = now;
                }
                frameId = requestAnimationFrame(draw);
            } catch (error) {
                renderError = error;
                recorder.stop();
                sync();
            }
        }

        try {
            capture = viewport.capture(...exportSize(frame, format.value, 1280), colors[background.value]);
            let started;
            if (transparent) {
                started = startTransparentRecorder(capture.canvas);
                sample = started.sample;
            } else {
                stream = capture.canvas.captureStream(30);
                started = startRecorder(stream);
            }
            recorder = started.recorder;
            recording = recorder;
            sync();
            showStatus("Recording video…");
            frameId = requestAnimationFrame(draw);

            const video = await started.finished;
            if (renderError) throw renderError;
            if (!video.size) throw new Error("The browser did not record any video.");
            let file = video;
            const extension = transparent ? "mov" : video.type.startsWith("video/mp4") ? "mp4" : "webm";
            if (transparent) {
                showStatus("Encoding transparent ProRes 4444 MOV…");
                try {
                    const { finalizeTransparentMovie } = await import("./showcase-prores.js");
                    file = await finalizeTransparentMovie(video);
                } catch (error) {
                    console.warn("ProRes encoding failed", error);
                    download(video, name + " - Transparent Recording (PNG codec).mov");
                    showStatus("ProRes encoding failed. Saved the original PNG-codec MOV with transparency.", true);
                    return;
                }
            } else if (extension === "mp4") {
                const { finalizeMp4 } = await import("./showcase-mp4.js");
                file = await finalizeMp4(video);
            }
            download(file, name + (transparent ? " - Transparent Recording." : " - Recording.") + extension);
            showStatus(transparent ? "Transparent ProRes 4444 MOV downloaded." : extension.toUpperCase() + " video downloaded.");
        } catch (error) {
            showStatus(error.message, true);
        } finally {
            cancelAnimationFrame(frameId);
            if (recorder && recorder.state !== "inactive") recorder.stop();
            stream?.getTracks().forEach(track => track.stop());
            capture?.dispose();
            recording = undefined;
            sync();
        }
    }

    saveVideo.addEventListener("click", () => {
        if (!recording) {
            void recordVideo();
        } else if (recording.state === "recording") {
            recording.stop();
            sync();
            showStatus("Saving video…");
        }
    });

    sync();
    return { sync, stopPreview };
}
