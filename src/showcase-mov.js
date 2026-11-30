const encoder = new TextEncoder();
const timescale = 1000;

function numbers(values, size) {
    const output = new Uint8Array(values.length * size);
    const view = new DataView(output.buffer);
    for (let i = 0; i < values.length; i++) {
        if (size === 2) view.setUint16(i * size, values[i]);
        else view.setUint32(i * size, values[i]);
    }
    return output;
}

const u32 = (...values) => numbers(values, 4);
const u16 = (...values) => numbers(values, 2);
const zero = size => new Uint8Array(size);
const tag = value => encoder.encode(value);

function box(type, ...parts) {
    const size = 8 + parts.reduce((sum, part) => sum + part.byteLength, 0);
    const output = new Uint8Array(size);
    output.set(u32(size), 0);
    output.set(tag(type), 4);
    let offset = 8;
    for (const part of parts) {
        output.set(part, offset);
        offset += part.byteLength;
    }
    return output;
}

const unityMatrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

export function makeTransparentMovie(width, height, frames, duration) {
    if (!frames.length || frames.some(({ png }) => !png?.size)) {
        throw new Error("The browser did not produce transparent video frames.");
    }
    const fileType = box("ftyp", tag("qt  "), u32(0), tag("qt  "));
    const mediaSize = frames.reduce((size, { png }) => size + png.size, 8);
    if (mediaSize > 0xffffffff) throw new Error("This transparent recording is too large. Try a shorter clip.");

    const timing = [];
    let ticks = 0;
    for (let i = 0; i < frames.length; i++) {
        const next = frames[i + 1]?.timestamp ?? duration;
        const length = Math.max(1, Math.round(next) - Math.round(frames[i].timestamp));
        ticks += length;
        if (timing.at(-1)?.[1] === length) timing.at(-1)[0]++;
        else timing.push([1, length]);
    }

    const movieHeader = box("mvhd", u32(0, 0, 0, timescale, ticks, 0x10000), u16(0),
        zero(10), unityMatrix, zero(24), u32(2));
    const trackHeader = box("tkhd", u32(7, 0, 0, 1, 0, ticks), zero(16), unityMatrix,
        u32(width * 65536, height * 65536));
    const mediaHeader = box("mdhd", u32(0, 0, 0, timescale, ticks), u16(0, 0));
    const handler = box("hdlr", u32(0), tag("mhlr"), tag("vide"), zero(12), Uint8Array.of(5), tag("Video"));
    const dataHandler = box("hdlr", u32(0), tag("dhlr"), tag("alis"), zero(12), Uint8Array.of(0));
    const dataInfo = box("dinf", box("dref", u32(0, 1), box("alis", u32(1))));

    // QuickTime visual sample entry: a self-contained PNG at 32-bit RGBA depth.
    const png = box("png ", zero(6), u16(1), zero(16), u16(width, height),
        u32(0x480000, 0x480000, 0), u16(1), Uint8Array.of(3), tag("PNG"), zero(28), u16(32, 0xffff));
    const sampleTable = box("stbl",
        box("stsd", u32(0, 1), png),
        box("stts", u32(0, timing.length), numbers(timing.flat(), 4)),
        box("stsc", u32(0, 1, 1, frames.length, 1)),
        box("stsz", u32(0, 0, frames.length), numbers(frames.map(({ png }) => png.size), 4)),
        box("stco", u32(0, 1, fileType.byteLength + 8))
    );
    const media = box("mdia", mediaHeader, handler,
        box("minf", box("vmhd", u32(1), zero(8)), dataHandler, dataInfo, sampleTable));
    const movie = box("moov", movieHeader, box("trak", trackHeader, media));
    return new Blob([fileType, u32(mediaSize), tag("mdat"), ...frames.map(({ png }) => png), movie],
        { type: "video/quicktime" });
}

export function startTransparentRecorder(canvas) {
    const frames = [];
    let state = "recording";
    let pending = 0;
    let firstFrame;
    let endRecording;
    const stopped = new Promise(resolve => { endRecording = resolve; });
    const finished = stopped.then(async duration => {
        const samples = await Promise.all(frames.map(async ({ timestamp, png }) => ({ timestamp, png: await png })));
        return makeTransparentMovie(canvas.width, canvas.height, samples, duration);
    });

    return {
        recorder: {
            get state() { return state; },
            stop() {
                state = "inactive";
                endRecording(performance.now() - (firstFrame ?? performance.now()));
            }
        },
        sample(now) {
            if (pending >= 3) return;
            firstFrame ??= now;
            pending++;
            const png = new Promise(resolve => canvas.toBlob(frame => {
                pending--;
                resolve(frame);
            }, "image/png"));
            frames.push({ timestamp: now - firstFrame, png });
        },
        finished
    };
}
