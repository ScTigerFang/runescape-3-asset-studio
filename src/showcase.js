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

function turnFrames(turntable, seconds, signal, draw, loop = false) {
    return new Promise((resolve, reject) => {
        let start;
        let frame;
        let last = -Infinity;
        const abort = () => finish(signal.reason);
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
                if (now - last >= 28 || (!loop && revolutions >= 1)) {
                    turntable.render(Math.min(loop ? revolutions % 1 : revolutions, 1) * 2 * Math.PI);
                    draw?.();
                    last = now;
                }
            } catch (error) {
                finish(error);
                return;
            }
            if (!loop && revolutions >= 1) finish();
            else frame = requestAnimationFrame(tick);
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
    const cancel = el("showcase-cancel");
    const canRecord = typeof MediaRecorder !== "undefined" && !!HTMLCanvasElement.prototype.captureStream &&
        videoTypes.some(type => MediaRecorder.isTypeSupported(type));
    let preview;
    let recording;
    let busy = false;
    let ready = false;

    if (!canRecord) el("showcase-video-note").hidden = false;

    function sync(isBusy = busy, isReady = ready) {
        busy = isBusy;
        ready = isReady;
        for (const control of [background, format, duration, saveImage, play]) control.disabled = busy || !ready;
        saveVideo.disabled = busy || !ready || !canRecord;
        cancel.hidden = !recording;
        frame.classList.toggle("turning", Boolean(preview || recording));
        play.textContent = preview ? "Stop turntable" : "Play turntable";
        play.setAttribute("aria-pressed", String(!!preview));
    }

    function stopPreview() {
        preview?.controller.abort();
        preview?.turntable.restore();
        preview = undefined;
        sync();
    }

    background.addEventListener("change", () => { frame.dataset.background = background.value; });
    format.addEventListener("change", () => { frame.dataset.format = format.value; });
    panel.addEventListener("toggle", () => { if (!panel.open) stopPreview(); });
    play.addEventListener("click", () => {
        if (preview) return stopPreview();
        try {
            const controller = new AbortController();
            const turntable = viewport.turntable();
            preview = { controller, turntable };
            sync();
            turnFrames(turntable, Number(duration.value), controller.signal, undefined, true).catch(error => {
                if (!controller.signal.aborted) {
                    stopPreview();
                    showStatus(error.message, true);
                }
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

    cancel.addEventListener("click", () => recording?.abort());
    saveVideo.addEventListener("click", () => {
        run("Recording turntable…", async () => {
            const controller = new AbortController();
            const signal = controller.signal;
            const turntable = viewport.turntable();
            let capture;
            let stream;
            let recorder;
            const checkVisibility = () => {
                if (document.hidden) controller.abort(new Error("Keep the Studio visible while recording."));
            };
            recording = controller;
            sync();
            document.addEventListener("visibilitychange", checkVisibility);
            try {
                capture = viewport.capture(...exportSize(frame, format.value, 1280), colors[background.value] ?? colors.studio);
                turntable.render(0);
                capture.render();
                stream = capture.canvas.captureStream(30);
                const started = startRecorder(stream);
                recorder = started.recorder;
                let fullTurn = false;
                const turning = turnFrames(turntable, Number(duration.value), signal, capture.render).then(() => {
                    fullTurn = true;
                });
                await Promise.race([turning, started.finished]);
                if (!fullTurn) throw new Error("The recorder stopped before the turntable completed.");
                if (recorder.state !== "inactive") recorder.stop();
                const video = await started.finished;
                if (!video.size) throw new Error("The browser did not record any video.");
                const extension = video.type.startsWith("video/mp4") ? "mp4" : "webm";
                download(video, assetName() + " - Turntable." + extension);
                showStatus(extension.toUpperCase() + " turntable downloaded.");
            } catch (error) {
                if (signal.aborted && signal.reason.name === "AbortError") showStatus("Recording canceled.");
                else throw error;
            } finally {
                controller.abort();
                if (recorder?.state !== undefined && recorder.state !== "inactive") recorder.stop();
                stream?.getTracks().forEach(track => track.stop());
                capture?.dispose();
                turntable.restore();
                document.removeEventListener("visibilitychange", checkVisibility);
                recording = undefined;
                sync();
            }
        }, undefined, false);
    });

    sync();
    return { sync, stopPreview };
}
