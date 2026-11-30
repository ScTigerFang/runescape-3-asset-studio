import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
    BlobSource, BufferTarget, EncodedPacket, EncodedPacketSink, EncodedVideoPacketSource,
    Input, MP4, Mp4OutputFormat, Output
} from "mediabunny";
import { finalizeMp4 } from "../src/showcase-mp4.js";

function boxes(bytes, parent = { data: 0, end: bytes.length }) {
    const result = [];
    for (let offset = parent.data; offset < parent.end;) {
        const size = bytes.readUInt32BE(offset);
        const type = bytes.toString("ascii", offset + 4, offset + 8);
        assert.ok(size >= 8 && offset + size <= parent.end, "Invalid " + type + " box");
        result.push({ type, data: offset + 8, end: offset + size });
        offset += size;
    }
    return result;
}

function box(bytes, type, parent) {
    const result = boxes(bytes, parent).find(entry => entry.type === type);
    assert.ok(result, "Missing " + type);
    return result;
}

function timeHeader(bytes, header) {
    const large = bytes[header.data] === 1;
    const scaleOffset = header.data + (large ? 20 : 12);
    const durationOffset = header.type === "tkhd"
        ? header.data + (large ? 28 : 20)
        : scaleOffset + 4;
    return {
        timescale: header.type === "tkhd" ? undefined : bytes.readUInt32BE(scaleOffset),
        duration: large ? Number(bytes.readBigUInt64BE(durationOffset)) : bytes.readUInt32BE(durationOffset)
    };
}

function assertIndexedMp4(bytes, expected) {
    const movie = box(bytes, "moov");
    assert.ok(!boxes(bytes).some(entry => ["moof", "mfra"].includes(entry.type)));
    assert.ok(!boxes(bytes, movie).some(entry => entry.type === "mvex"));
    const mediaData = box(bytes, "mdat");
    const track = box(bytes, "trak", movie);
    const media = box(bytes, "mdia", track);
    const table = box(bytes, "stbl", box(bytes, "minf", media));
    const movieTime = timeHeader(bytes, box(bytes, "mvhd", movie));
    const trackHeader = box(bytes, "tkhd", track);
    const trackTime = timeHeader(bytes, trackHeader);
    const mediaTime = timeHeader(bytes, box(bytes, "mdhd", media));
    const sampleSizes = box(bytes, "stsz", table).data;
    const sampleCount = bytes.readUInt32BE(sampleSizes + 8);
    const timing = box(bytes, "stts", table).data;
    const offsets = boxes(bytes, table).find(entry => ["co64", "stco"].includes(entry.type));
    assert.ok(offsets);
    const chunkCount = bytes.readUInt32BE(offsets.data + 4);
    const chunkMap = box(bytes, "stsc", table).data;
    const chunkMapEntries = bytes.readUInt32BE(chunkMap + 4);
    assert.equal(bytes.readUInt32BE(box(bytes, "stsd", table).data + 4), 1);
    assert.ok(chunkCount > 0 && chunkMapEntries > 0 && sampleCount > 0);
    assert.equal(bytes.readUInt32BE(chunkMap + 8), 1);

    let indexedSamples = 0;
    for (let entry = 0; entry < chunkMapEntries; entry++) {
        const offset = chunkMap + 8 + entry * 12;
        const firstChunk = bytes.readUInt32BE(offset);
        const nextChunk = entry + 1 < chunkMapEntries ? bytes.readUInt32BE(offset + 12) : chunkCount + 1;
        assert.ok(nextChunk > firstChunk);
        indexedSamples += (nextChunk - firstChunk) * bytes.readUInt32BE(offset + 4);
    }
    assert.equal(indexedSamples, sampleCount);
    for (let chunk = 0; chunk < chunkCount; chunk++) {
        const offset = offsets.type === "co64"
            ? Number(bytes.readBigUInt64BE(offsets.data + 8 + chunk * 8))
            : bytes.readUInt32BE(offsets.data + 8 + chunk * 4);
        assert.ok(offset >= mediaData.data && offset < mediaData.end);
    }

    let timedSamples = 0;
    let durationTicks = 0;
    for (let entry = 0; entry < bytes.readUInt32BE(timing + 4); entry++) {
        const count = bytes.readUInt32BE(timing + 8 + entry * 8);
        const ticks = bytes.readUInt32BE(timing + 12 + entry * 8);
        assert.ok(count > 0 && ticks > 0);
        timedSamples += count;
        durationTicks += count * ticks;
    }
    assert.equal(timedSamples, sampleCount);
    assert.equal(mediaTime.duration, durationTicks);
    const duration = expected?.duration ?? mediaTime.duration / mediaTime.timescale;
    assert.ok(Math.abs(movieTime.duration - duration * movieTime.timescale) <= 1);
    assert.ok(Math.abs(trackTime.duration - duration * movieTime.timescale) <= 1);
    assert.ok(Math.abs(mediaTime.duration - duration * mediaTime.timescale) <= 1);
    if (expected) {
        assert.equal(sampleCount, expected.frames);
        assert.equal(bytes.readUInt32BE(trackHeader.end - 8) / 65536, expected.width);
        assert.equal(bytes.readUInt32BE(trackHeader.end - 4) / 65536, expected.height);
    }
    return { sampleCount, duration: mediaTime.duration / mediaTime.timescale };
}

async function readVideo(blob) {
    const input = new Input({ formats: [MP4], source: new BlobSource(blob) });
    try {
        const track = await input.getPrimaryVideoTrack();
        assert.equal(await track.getCodec(), "avc");
        const packets = [];
        for await (const packet of new EncodedPacketSink(track).packets()) packets.push(packet);
        return { packets, timescale: await track.getTimeResolution() };
    } finally {
        input.dispose();
    }
}

async function assertRemux(original, expected, boundary, overlap) {
    const final = await finalizeMp4(original);
    assertIndexedMp4(Buffer.from(await final.arrayBuffer()), expected);
    const before = await readVideo(original);
    const after = await readVideo(final);
    assert.equal(before.packets.length, expected.frames);
    assert.equal(after.packets.length, expected.frames);
    const lastInFragment = before.packets[boundary - 1];
    const firstInFragment = before.packets[boundary];
    const boundaryDelta = firstInFragment.timestamp - lastInFragment.timestamp - lastInFragment.duration;
    assert.equal(Math.round(boundaryDelta * before.timescale), -overlap);

    for (let i = 0; i < expected.frames; i++) {
        const old = before.packets[i];
        const current = after.packets[i];
        assert.deepEqual(current.data, old.data, "Encoded bytes changed at frame " + i);
        assert.equal(current.type, old.type);
        assert.ok(Math.abs(current.timestamp - old.timestamp) <= 1 / after.timescale);
        if (i === 0) continue;
        const previous = after.packets[i - 1];
        assert.ok(Math.abs(current.timestamp - previous.timestamp - previous.duration) * after.timescale < 0.5);
    }
}

async function makeFragmentedFixture() {
    const target = new BufferTarget();
    const output = new Output({
        target, format: new Mp4OutputFormat({ fastStart: "fragmented", minimumFragmentDuration: 0.05 })
    });
    const source = new EncodedVideoPacketSource("avc");
    output.addVideoTrack(source);
    await output.start();
    // Decoder configuration and stand-in video payloads. This fixture checks the container without decoding video.
    const description = Uint8Array.of(1, 66, 0, 31, 255, 225, 0, 11, 103, 66, 0, 31, 139, 110, 5, 0,
        67, 249, 144, 1, 0, 4, 104, 206, 60, 128);
    const metadata = { decoderConfig: { codec: "avc1.42001f", codedWidth: 1280, codedHeight: 518, description } };
    const starts = [0, 0.04, 0.07, 0.11, 0.14, 0.18];
    for (const [i, timestamp] of starts.entries()) {
        const key = i === 0 || i === 3;
        const data = Uint8Array.of(0, 0, 0, 2, key ? 0x65 : 0x41, i);
        await source.add(new EncodedPacket(data, key ? "key" : "delta", timestamp,
            (starts[i + 1] ?? 0.22) - timestamp), i === 0 ? metadata : undefined);
    }
    await output.finalize();
    const bytes = Buffer.from(target.buffer);
    const fragments = boxes(bytes).filter(entry => entry.type === "moof");
    assert.equal(fragments.length, 2);
    const movie = box(bytes, "moov");
    const media = box(bytes, "mdia", box(bytes, "trak", movie));
    const mdhd = box(bytes, "mdhd", media);
    const { timescale } = timeHeader(bytes, mdhd);
    const overlap = Math.round(timescale * 0.0025);
    const secondFragmentTime = box(bytes, "tfdt", box(bytes, "traf", fragments[1])).data + 4;
    bytes.writeBigUInt64BE(bytes.readBigUInt64BE(secondFragmentTime) - BigInt(overlap), secondFragmentTime);
    // Simulate a MediaRecorder that writes the movie's duration ticks into the media header.
    if (bytes[mdhd.data] === 1) bytes.writeBigUInt64BE(220n, mdhd.data + 24);
    else bytes.writeUInt32BE(220, mdhd.data + 16);
    return { blob: new Blob([bytes]), duration: Math.round(timescale * 0.22) / timescale - overlap / timescale, overlap };
}

test("flattens fragments and indexes every sample on a continuous timeline", async () => {
    const { blob, duration, overlap } = await makeFragmentedFixture();
    await assertRemux(blob, { frames: 6, duration, width: 1280, height: 518 }, 3, overlap);
});

test("remuxes Pogo stick with all 179 original frames", { skip: !process.env.STUDIO_POGO_MP4 }, async () => {
    const original = new Blob([await readFile(process.env.STUDIO_POGO_MP4)]);
    await assertRemux(original, { frames: 179, duration: 179461 / 30000, width: 1280, height: 518 }, 101, 76);
});

test("validates a downloaded Showcase MP4", { skip: !process.env.STUDIO_EXPORTED_MP4 }, async t => {
    const bytes = await readFile(process.env.STUDIO_EXPORTED_MP4);
    const stats = assertIndexedMp4(bytes);
    const { packets } = await readVideo(new Blob([bytes]));
    assert.equal(packets.length, stats.sampleCount);
    assert.ok(stats.duration > 0);
    t.diagnostic(JSON.stringify(stats));
});
