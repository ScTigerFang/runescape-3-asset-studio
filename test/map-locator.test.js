
import assert from "node:assert/strict";
import test from "node:test";
import { parseMapLocation } from "../src/map-locator.js";

test("converts the game console Look tuple to absolute tiles", () => {
    const text = "Pos: 0,50,50,15,15\nLook: (2,50,50,22,18)";
    assert.deepEqual(parseMapLocation(text), { x: 3222, y: 3218, level: 2, name: "" });
});

test("uses source coordinates when an instance provides them", () => {
    const text = "Look: 0,107,1,22,18\nSource: 0,45,152,28,32";
    assert.deepEqual(parseMapLocation(text), { x: 2908, y: 9760, level: 0, name: "Instance source" });
});

test("accepts global atlas links and rejects remapped layers", () => {
    const url = "https://mejrs.github.io/rs3.html?m=-1&p=1&x=2908&y=9760&z=2";
    assert.deepEqual(parseMapLocation(url), { x: 2908, y: 9760, level: 1, name: "" });
    assert.throws(() => parseMapLocation(url.replace("m=-1", "m=24")), /shifted/);
    assert.throws(() => parseMapLocation(url.replace("x=2908&", "")), /contain tile X and Y/);
    assert.throws(() => parseMapLocation("0,50,50,64,0"), /offsets/);
    assert.throws(() => parseMapLocation("4,3222,3218"), /floor 0–3/);
    assert.deepEqual(parseMapLocation("3222, 3218", 3), { x: 3222, y: 3218, level: 3, name: "" });
});
