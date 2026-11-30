import assert from "node:assert/strict";
import test from "node:test";
import { studioUpdate } from "../src/studio-updates.js";

test("Windows compares release version components numerically", () => {
    const installed = { edition: "windows", version: "0.1.9" };
    assert.equal(studioUpdate(installed, { version: "0.1.10" }), true);
    assert.equal(studioUpdate(installed, { version: "0.1.9" }), false);
    assert.equal(studioUpdate(installed, { version: "0.1.8" }), false);
    assert.throws(() => studioUpdate(installed, { version: "0.1.10-beta" }));
});

test("Web recognizes a newly deployed build of the same version", () => {
    const installed = { edition: "web", version: "0.1.11", buildId: "1234abcd" };
    assert.equal(studioUpdate(installed, { version: "0.1.11", buildId: "1234abcd" }), false);
    assert.equal(studioUpdate(installed, { version: "0.1.11", buildId: "1234abce" }), true);
    assert.equal(studioUpdate(installed, { version: "0.1.10", buildId: "1234abce" }), false);
    assert.equal(studioUpdate(installed, { version: "0.1.12", buildId: "1234abcd" }), true);
});
