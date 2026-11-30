import assert from "node:assert/strict";
import test from "node:test";
import { makeTransparentMovie } from "../src/showcase-mov.js";

function children(buffer, start, end) {
    const result = new Map();
    for (let offset = start; offset < end;) {
        const size = buffer.readUInt32BE(offset);
        assert.ok(size >= 8 && offset + size <= end);
        result.set(buffer.toString("ascii", offset + 4, offset + 8), [offset + 8, offset + size]);
        offset += size;
    }
    return result;
}

test("transparent MOV indexes the original PNG samples and actual frame durations", async () => {
    const samples = [
        Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10, 1]),
        Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10, 2, 3]),
        Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10, 4])
    ];
    const timestamps = [0, 30.5, 81.4];
    const movie = makeTransparentMovie(1280, 492,
        samples.map((sample, i) => ({ png: new Blob([sample]), timestamp: timestamps[i] })), 108.8);
    assert.equal(movie.type, "video/quicktime");
    const bytes = Buffer.from(await movie.arrayBuffer());
    const top = children(bytes, 0, bytes.length);
    assert.deepEqual([...top.keys()], ["ftyp", "mdat", "moov"]);
    assert.deepEqual(bytes.subarray(...top.get("mdat")), Buffer.concat(samples));
    const movieBoxes = children(bytes, ...top.get("moov"));
    const track = children(bytes, ...movieBoxes.get("trak"));
    const media = children(bytes, ...track.get("mdia"));
    const sampleTable = children(bytes, ...children(bytes, ...media.get("minf")).get("stbl"));
    const [description, descriptionEnd] = sampleTable.get("stsd");
    assert.equal(bytes.toString("ascii", description + 12, description + 16), "png ");
    assert.equal(bytes.readUInt16BE(descriptionEnd - 4), 32);
    const [offset] = sampleTable.get("stco");
    assert.equal(bytes.readUInt32BE(offset + 8), top.get("mdat")[0]);
    const [sizes] = sampleTable.get("stsz");
    assert.equal(bytes.readUInt32BE(sizes + 8), 3);
    assert.deepEqual(samples.map((_, i) => bytes.readUInt32BE(sizes + 12 + i * 4)), samples.map(sample => sample.length));
    const [timing] = sampleTable.get("stts");
    assert.equal(bytes.readUInt32BE(timing + 4), 3);
    assert.deepEqual(samples.map((_, i) => bytes.readUInt32BE(timing + 12 + i * 8)), [31, 50, 28]);
    assert.equal(bytes.readUInt32BE(movieBoxes.get("mvhd")[0] + 16), 109);
    assert.equal(bytes.readUInt32BE(track.get("tkhd")[0] + 20), 109);
    assert.equal(bytes.readUInt32BE(media.get("mdhd")[0] + 16), 109);
});


const regressionPath = process.env.STUDIO_TRANSPARENT_RECORDING;
const coreDirectory = process.env.STUDIO_FFMPEG_CORE;

test("re-encodes the Masterwork sword regression clip with alpha and the original frame count", {
    skip: !regressionPath || !coreDirectory
}, async () => {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const { transcodeTransparentMovie } = await import("../src/showcase-prores.js");
    const loader = pathToFileURL(join(coreDirectory, "ffmpeg-core.js"));
    const { default: createCore } = await import(loader);
    const wasmBinary = await readFile(join(coreDirectory, "ffmpeg-core.wasm"));
    // The official core targets workers. Provide its location when running the fixture in Node.
    globalThis.self = { location: { href: loader.href } };
    const core = await createCore({ wasmBinary });
    const input = await readFile(regressionPath);
    const output = transcodeTransparentMovie(core, input);

    function videoTrack(bytes) {
        const top = children(bytes, 0, bytes.length);
        assert.ok(!top.has("moof"));
        const movie = children(bytes, ...top.get("moov"));
        const track = children(bytes, ...movie.get("trak"));
        const media = children(bytes, ...track.get("mdia"));
        const table = children(bytes, ...children(bytes, ...media.get("minf")).get("stbl"));
        const [description] = table.get("stsd");
        const [sampleSizes] = table.get("stsz");
        const [header] = media.get("mdhd");
        return {
            codec: bytes.toString("ascii", description + 12, description + 16),
            width: bytes.readUInt16BE(description + 40),
            height: bytes.readUInt16BE(description + 42),
            frames: bytes.readUInt32BE(sampleSizes + 8),
            duration: bytes.readUInt32BE(header + 16) / bytes.readUInt32BE(header + 12)
        };
    }

    const source = videoTrack(input);
    const converted = videoTrack(Buffer.from(output));
    assert.equal(source.codec, "png ");
    assert.equal(converted.codec, "ap4h");
    assert.deepEqual([converted.width, converted.height, converted.frames], [source.width, source.height, source.frames]);
    assert.ok(Math.abs(converted.duration - source.duration) < 0.02);
    core.reset();
    assert.equal(core.exec("-loglevel", "error", "-i", "transparent.mov", "-vf", "alphaextract,format=gray",
        "-frames:v", "1", "-f", "rawvideo", "alpha.raw"), 0);
    const alpha = core.FS.readFile("alpha.raw");
    assert.ok(alpha.some(value => value < 5), "expected transparent background pixels");
    assert.ok(alpha.some(value => value > 200), "expected visible sword pixels");
});
