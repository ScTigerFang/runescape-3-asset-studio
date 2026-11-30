import {
    BlobSource, BufferTarget, EncodedPacketSink, EncodedVideoPacketSource,
    Input, MP4, Mp4OutputFormat, Output
} from "mediabunny";

export async function finalizeMp4(video) {
    const input = new Input({ formats: [MP4], source: new BlobSource(video) });
    try {
        const track = await input.getPrimaryVideoTrack();
        const codec = await track?.getCodec();
        const decoderConfig = await track?.getDecoderConfig();
        if (!codec || !decoderConfig) throw new Error("The recording has no supported MP4 video track.");

        const target = new BufferTarget();
        const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
        const source = new EncodedVideoPacketSource(codec);
        output.addVideoTrack(source);
        await output.start();

        // Use the samples' timestamps, including each fragment's actual start.
        // The muxer writes one continuous index and computes durations in the output timescales.
        let metadata = { decoderConfig };
        for await (const packet of new EncodedPacketSink(track).packets()) {
            await source.add(packet, metadata);
            metadata = undefined;
        }
        if (metadata) throw new Error("The recording has no video frames.");
        await output.finalize();
        return new Blob([target.buffer], { type: "video/mp4" });
    } finally {
        input.dispose();
    }
}
