import assert from "node:assert/strict";
import test from "node:test";
import { archiveSnapshots, compareSnapshots, defaultSnapshot, previousSnapshot } from "../src/cache-picker.js";

function entry(overrides) {
    return {
        scope: "runescape", game: "runescape", environment: "live", language: "en",
        id: defaultSnapshot.id, timestamp: defaultSnapshot.timestamp,
        builds: [{ major: defaultSnapshot.major, minor: defaultSnapshot.minor }],
        sources: ["Jagex"], indexes: 68, valid_indexes: 68, groups: 575803, valid_groups: 575803,
        ...overrides
    };
}

test("lists only complete, official English live RS3 snapshots with a known recent build", () => {
    const rows = [
        entry(), entry({ id: 2780, valid_groups: 575802 }), entry({ id: 2781, valid_indexes: 67 }),
        entry({ id: 2782, language: "de" }), entry({ id: 2783, game: "oldschool" }),
        entry({ id: 2784, environment: "beta" }), entry({ id: 2785, sources: ["Contributor"] }),
        entry({ id: 2786, builds: [{ major: 950, minor: 1 }] }),
        entry({ id: 2787, builds: [] }), entry({ id: 2788, timestamp: null })
    ];
    assert.deepEqual(archiveSnapshots(rows), [defaultSnapshot]);
});

test("discovers a later snapshot even when its RS3 build number stays the same", () => {
    const newer = { ...defaultSnapshot, id: 2799, timestamp: "2026-12-09T12:00:00Z" };
    const oldBuild = { major: previousSnapshot.major, minor: previousSnapshot.minor };
    assert.deepEqual(archiveSnapshots([
        entry(), entry({ id: previousSnapshot.id, timestamp: previousSnapshot.timestamp, builds: [oldBuild] }),
        entry({ id: newer.id, timestamp: newer.timestamp })
    ]), [newer, defaultSnapshot, previousSnapshot]);
    assert.ok(compareSnapshots(newer, defaultSnapshot) < 0);
});
