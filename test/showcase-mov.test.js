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
