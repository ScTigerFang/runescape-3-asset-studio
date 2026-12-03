const archive = "https://archive.openrs2.org";
const preferenceKey = "rune-studio-cache-choice-v1";

export const defaultSnapshot = Object.freeze({
    id: 2779, major: 952, minor: 1, timestamp: "2026-12-02T13:15:21.900817Z"
});
export const previousSnapshot = Object.freeze({
    id: 2773, major: 951, minor: 1, timestamp: "2026-11-23T11:45:22.020268Z"
});
const verified = [defaultSnapshot, previousSnapshot];
const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function validSnapshot(snapshot) {
    return snapshot && Number.isSafeInteger(snapshot.id) && snapshot.id > 0 &&
        Number.isSafeInteger(snapshot.major) && snapshot.major >= previousSnapshot.major &&
        (snapshot.minor === null || Number.isSafeInteger(snapshot.minor) && snapshot.minor >= 0) &&
        typeof snapshot.timestamp === "string" && Number.isFinite(Date.parse(snapshot.timestamp));
}

export function compareSnapshots(a, b) {
    return Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.major - a.major ||
        (b.minor ?? 0) - (a.minor ?? 0) || b.id - a.id;
}

export function archiveSnapshots(rows) {
    if (!Array.isArray(rows)) throw new Error("Unexpected OpenRS2 snapshot list");
    return rows.flatMap(row => {
        if (row?.scope !== "runescape" || row.game !== "runescape" || row.environment !== "live" ||
            row.language !== "en" || !Array.isArray(row.sources) || !row.sources.includes("Jagex") ||
            !Array.isArray(row.builds) || row.builds.length !== 1 ||
            !Number.isInteger(row.indexes) || row.indexes <= 0 || row.valid_indexes !== row.indexes ||
            !Number.isInteger(row.groups) || row.groups <= 0 || row.valid_groups !== row.groups) return [];
        const snapshot = {
            id: row.id, major: row.builds[0]?.major, minor: row.builds[0]?.minor, timestamp: row.timestamp
        };
        return validSnapshot(snapshot) ? [snapshot] : [];
    }).sort(compareSnapshots);
}

function savedSnapshot() {
    try {
        const saved = JSON.parse(localStorage.getItem(preferenceKey));
        if (validSnapshot(saved)) return verified.find(snapshot => snapshot.id === saved.id) ?? saved;
    } catch { /* Studio can open with its default when storage is unavailable. */ }
    return defaultSnapshot;
}

function buildName(snapshot) {
    return snapshot.major + (snapshot.minor === null ? "" : "." + snapshot.minor);
}

export function attachCachePicker() {
    const active = savedSnapshot();
    const get = id => document.getElementById(id);
    const trigger = get("cache-switch");
    const dialog = get("cache-picker");
    const select = get("cache-snapshot");
    const check = get("cache-check");
    const apply = get("cache-apply");
    const status = get("cache-picker-status");
    let choices = new Map();

    function render(list = []) {
        const selection = select.value;
        choices = new Map([...list.slice(0, 12), active, ...verified].map(snapshot => [snapshot.id, snapshot]));
        const ordered = [...choices.values()].sort(compareSnapshots);
        const newer = compareSnapshots(ordered[0], active) < 0;
        trigger.textContent = "Cache " + buildName(active) + (newer ? " · Newer available" : "");
        select.replaceChildren(...ordered.map(snapshot => {
            const suffix = snapshot.id === defaultSnapshot.id ? " · Studio default"
                : snapshot.id === previousSnapshot.id ? " · Tested"
                : " · Preview";
            return new Option(buildName(snapshot) + " · " + dateFormat.format(new Date(snapshot.timestamp)) +
                " · #" + snapshot.id + suffix, snapshot.id);
        }));
        select.value = choices.has(Number(selection)) ? selection : String(active.id);
        apply.disabled = Number(select.value) === active.id;
        return newer;
    }

    async function refresh() {
        check.disabled = true;
        status.textContent = "Checking OpenRS2…";
        try {
            const response = await fetch(archive + "/caches.json", {
                cache: "no-cache", signal: AbortSignal.timeout(12_000)
            });
            if (!response.ok) throw new Error("OpenRS2 returned " + response.status);
            const snapshots = archiveSnapshots(await response.json());
            if (!snapshots.length) throw new Error("No complete RS3 snapshots returned");
            status.textContent = render(snapshots)
                ? "A newer OpenRS2 snapshot is available."
                : "You’re using the latest available OpenRS2 snapshot.";
        } catch {
            status.textContent = "Couldn’t check OpenRS2. You can still select a listed snapshot.";
        } finally {
            check.disabled = false;
        }
    }

    get("cache-source").href = archive + "/caches/runescape/" + active.id;
    render();
    trigger.hidden = false;
    trigger.addEventListener("click", () => dialog.showModal());
    select.addEventListener("change", () => { apply.disabled = Number(select.value) === active.id; });
    check.addEventListener("click", () => void refresh());
    apply.addEventListener("click", () => {
        const snapshot = choices.get(Number(select.value));
        if (!snapshot || snapshot.id === active.id) return;
        try {
            if (snapshot.id === defaultSnapshot.id) localStorage.removeItem(preferenceKey);
            else localStorage.setItem(preferenceKey, JSON.stringify(snapshot));
            location.reload();
        } catch {
            status.textContent = "Couldn’t save the cache choice in this browser.";
        }
    });
    void refresh();
    return active;
}
