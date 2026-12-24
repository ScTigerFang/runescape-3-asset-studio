const atlasUrl = "https://mejrs.github.io/rs3.html";
const tileRoot = "https://raw.githubusercontent.com/mejrs/layers_rs3/master/map_squares/-1/";
const labelsRoot = "https://raw.githubusercontent.com/mejrs/data_rs3/master/";
const maxX = 8191;
const maxY = 12799;

// Roster: https://runescape.wiki/w/Bosses and https://runescape.wiki/w/Soul_Reaper
// Cache tiles are taken from encounter and access maps, applying Wiki map offsets where needed.
// https://runescape.wiki/w/Module:Map_coordinates/transform-data.json
export const bossArenas = [
    ["Amascut, the Devourer", 3153, 2726, 0, "Golden Palace entrance"],
    ["The Ambassador", 5411, 9186, 0],
    ["Araxxi", 4591, 6265, 1],
    ["Arch-Glacor", 1751, 1102, 0, "Aqueduct Portal"],
    ["Astellarn", 4972, 9138, 0],
    ["The Barrows Brothers", 3565, 3288, 0, "Barrows mounds"],
    ["The Barrows: Rise of the Six", 3542, 3311, 0, "Well entrance"],
    ["Beastmaster Durzag", 4315, 828, 0],
    ["Black Stone Dragon", 4912, 9033, 0],
    ["Chaos Elemental", 3261, 3927, 0],
    ["Commander Zilyana", 2922, 5249, 0],
    ["Corporeal Beast", 2993, 4382, 2],
    ["Crassian Leviathan", 5471, 9118, 0],
    ["Croesus", 1956, 1248, 0],
    ["Dagannoth Kings", 2913, 4445, 0],
    ["Flesh-hatcher Mhekarnahz cave", 2591, 6150, 0],
    ["The Gate of Elidinis"],
    ["General Graardor", 2872, 5358, 0],
    ["The Ghrazi Blood Knights", 4076, 1610, 0, "Crimson Gate entrance"],
    ["Giant Mole", 1757, 5228, 0],
    ["Gregorovic", 3300, 7076, 0],
    ["Har-Aken", 4743, 5173, 0, "Fight Kiln entrance"],
    ["Helwyr", 3292, 6885, 0],
    ["Hermod, the Spirit of War", 861, 1745, 1, "Citadel chamber doorway"],
    ["Ivar, King of Bones", 3644, 1635, 0, "Hollow Hill entrance"],
    ["Kalphite King", 3235, 2858, 0, "Exiled Kalphite Hive entrance"],
    ["Kalphite Queen", 3474, 9496, 0],
    ["Kerapac, the bound", 352, 160, 0],
    ["Kezalam, the Wanderer", 1083, 1820, 1, "Sanctum entrance"],
    ["King Black Dragon's Lair", 2272, 4700, 0],
    ["Kree'arra", 2832, 5302, 0],
    ["K'ril Tsutsaroth", 2921, 5322, 0],
    ["Legiones: Primus", 1016, 641, 1],
    ["Legiones: Secundus", 1107, 682, 1],
    ["Legiones: Tertius", 1108, 649, 1],
    ["Legiones: Quartus", 1163, 626, 1],
    ["Legiones: Quintus", 1203, 630, 1],
    ["Legiones: Sextus", 1183, 606, 1],
    ["The Magister", 2203, 6848, 0, "Cave-side First Gate"],
    ["Masuta the Ascended", 4080, 1691, 0, "Temple of Aminishi entrance"],
    ["Nakatra, Devourer Eternal", 1083, 1820, 1, "Sanctum entrance"],
    ["Nex", 2910, 5201, 0, "Prison Barrier"],
    ["Nex, Angel of Death", 2904, 5198, 0, "Hidden Door entrance"],
    ["Osseous", 3931, 9866, 0, "Matriarch lair entrance"],
    ["Queen Black Dragon", 1195, 6496, 0],
    ["Raksha, the Shadow Colossus", 5787, 2847, 1],
    ["Rasial, the First Necromancer", 861, 1745, 1, "Citadel chamber doorway"],
    ["Rex Matriarchs", 4022, 9792, 0, "Rex Matriarch Lair"],
    ["The Sanctum Guardian", 4739, 9135, 1],
    ["Seiryu the Azure Serpent", 4743, 8997, 0],
    ["Silverquill, the Dreadhog", 3406, 7920, 0],
    ["Solak, Guardian of the Grove", 1949, 3149, 0, "Merethiel at the entrance"],
    ["Taraket the Necromancer", 5284, 9134, 0],
    ["Telos, the Warden", 3813, 7053, 0, "Roots entrance"],
    ["The Twin Furies", 3113, 7060, 0, "Barrier entrance"],
    ["TzKal-Zuk", 992, 436, 0],
    ["TzTok-Jad", 4448, 5152, 0, "Fight Cave"],
    ["Verak Lith", 3368, 3890, 0, "Dragonkin Laboratory entrance"],
    ["Vermyx, Brood Mother", 1083, 1820, 1, "Sanctum entrance"],
    ["Vindicta & Gorvek", 3111, 6895, 0, "Barrier entrance"],
    ["Vorago", 3038, 6128, 0, "Borehole lobby"],
    ["Yakamaru", 4365, 853, 0, "Liberation of Mazcab"],
    ["Zamorak, Lord of Chaos", 1662, 1648, 0, "Undercity entrance"],
    ["Zemouregal & Vorkath", 3310, 3564, 0, "Fort Forinthry statue"]
].map(([boss, x, y, level, detail]) => ({
    boss, x, y, level,
    name: detail ? boss + " (" + detail + ")" : boss,
    type: detail ? "Boss location" : "Boss arena"
}));

const landmarks = [
    ["Lumbridge", 3222, 3218, "Surface"],
    ["Varrock", 3210, 3424, "Surface"],
    ["Grand Exchange", 3164, 3487, "Surface"],
    ["Falador", 2965, 3379, "Surface"],
    ["Draynor Village", 3093, 3244, "Surface"],
    ["Prifddinas", 2207, 3360, "Surface"],
    ["Taverley Dungeon", 2908, 9760, "Dungeon"],
    ["God Wars Dungeon", 2880, 5280, "Dungeon"],
    ["Lumbridge Catacombs", 3872, 5536, "Dungeon"],
    ["Chaos Tunnels", 3204, 5504, "Dungeon"],
    ["Flesh-hatcher Mhekarnahz surface entrance", 3354, 3757, "Surface"],
].map(([name, x, y, type]) => ({ name, x, y, level: 0, type }))
    .concat(bossArenas.filter(arena => arena.x !== undefined));

function point(x, y, level, name = "") {
    if (![x, y, level].every(Number.isInteger) || x < 0 || x > maxX ||
        y < 0 || y > maxY || level < 0 || level > 3) {
        throw new Error("Use tile X 0–8191, tile Y 0–12799, and floor 0–3.");
    }
    return { x, y, level, name };
}

export function parseMapLocation(text, defaultLevel = 0) {
    const value = text.trim();
    if (/^https?:\/\//i.test(value)) {
        const url = new URL(value);
        if (url.hostname !== "mejrs.github.io" || url.pathname !== "/rs3.html") {
            throw new Error("Paste an RS3 atlas link or the tile coordinates.");
        }
        const query = url.searchParams;
        const map = query.get("m") ?? query.get("mapId") ?? query.get("mapid") ?? "28";
        if (map !== "-1" && map !== "28") {
            throw new Error("This atlas layer may use shifted coordinates. Find the area by name here or paste in-game coordinates.");
        }
        const coordinates = [query.get("x"), query.get("y"), query.get("p") ?? query.get("plane") ?? "0"];
        if (!coordinates.every(part => /^\d+$/.test(part ?? ""))) {
            throw new Error("The atlas link must contain tile X and Y.");
        }
        return point(...coordinates.map(Number));
    }

    const tuple = /\b(Source|Look)(?:\s+coordinates)?\s*[:=]\s*[([]?\s*(\d+(?:\s*,\s*\d+){2,4})/gi;
    const named = [...value.matchAll(tuple)];
    const source = named.findLast(match => match[1].toLowerCase() === "source");
    const input = (source ?? named.at(-1))?.[2] ?? value;
    if (!/^\d+(?:\s*,\s*\d+){1,4}$/.test(input)) {
        throw new Error("Paste X,Y, floor,X,Y, or the five numbers from Look in the game console.");
    }
    const parts = input.split(",").map(Number);
    if (parts.length === 2) return point(parts[0], parts[1], defaultLevel);
    if (parts.length === 3) return point(parts[1], parts[2], parts[0], source ? "Instance source" : "");
    if (parts.length === 5) {
        const [level, squareX, squareY, offsetX, offsetY] = parts;
        if (offsetX > 63 || offsetY > 63) throw new Error("Map-square tile offsets must be between 0 and 63.");
        return point(squareX * 64 + offsetX, squareY * 64 + offsetY, level, source ? "Instance source" : "");
    }
    throw new Error("Use two, three, or five coordinate numbers.");
}

function atlasLink({ x, y, level }) {
    const url = new URL(atlasUrl);
    url.search = new URLSearchParams({ m: "-1", x, y, p: level, z: 1 });
    return url.href;
}

const fold = text => text.toLocaleLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
let catalog;

function loadAtlasLabels() {
    catalog ??= Promise.all(["map_labels.json", "map_label_locations.json"].map(async file => {
        const response = await fetch(labelsRoot + file, { signal: AbortSignal.timeout(12_000) });
        if (!response.ok) throw new Error("Could not load atlas labels");
        return response.json();
    })).then(([labels, locations]) => {
        const names = new Map(labels.filter(label => typeof label.text === "string")
            .map(label => [label.id, label.text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()]));
        return locations.flatMap(({ labelId, location }) => {
            const name = names.get(labelId);
            if (!name || !location) return [];
            try { return [point(location.x, location.y, location.plane, name)]; } catch { return []; }
        });
    }).catch(() => { catalog = undefined; return []; });
    return catalog;
}

export function createMapLocator({ available, useLocation }) {
    const get = id => document.getElementById(id);
    const dialog = get("map-locator");
    const canvas = get("atlas-canvas");
    const ctx = canvas.getContext("2d");
    const search = get("atlas-search");
    const results = get("atlas-results");
    const plane = get("atlas-plane");
    const source = get("atlas-source");
    const coordinates = get("atlas-coordinates");
    const availability = get("atlas-availability");
    const use = get("atlas-use");
    const tiles = new Map();
    let labels = [];
    let selected;
    let center;
    let zoom = 0;
    let redraw = 0;
    let pickRequest = 0;
    let gesture;

    function scheduleDraw() {
        if (!redraw && dialog.open) redraw = requestAnimationFrame(draw);
    }

    function tileImage(zoom, level, x, y) {
        const key = zoom + "/" + level + "_" + x + "_" + y + ".png";
        if (tiles.has(key)) return tiles.get(key);
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.addEventListener("load", scheduleDraw, { once: true });
        image.src = tileRoot + key;
        tiles.set(key, image);
        if (tiles.size > 220) tiles.delete(tiles.keys().next().value);
        return image;
    }

    function draw() {
        redraw = 0;
        if (!dialog.open || !selected) return;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (!width || !height) return;
        const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(width * pixelRatio) || canvas.height !== Math.round(height * pixelRatio)) {
            canvas.width = Math.round(width * pixelRatio);
            canvas.height = Math.round(height * pixelRatio);
        }
        const scale = 2 ** zoom;
        const span = 256 / scale;
        const west = center.x - width / 2 / scale;
        const north = center.y + height / 2 / scale;
        const screenX = x => (x - west) * scale;
        const screenY = y => (north - y) * scale;
        ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        ctx.fillStyle = "#18221e";
        ctx.fillRect(0, 0, width, height);
        for (let y = Math.max(0, Math.floor((north - height / scale) / span));
            y <= Math.min(Math.floor(maxY / span), Math.floor(north / span)); y++) {
            for (let x = Math.max(0, Math.floor(west / span));
                x <= Math.min(Math.floor(maxX / span), Math.floor((west + width / scale) / span)); x++) {
                const image = tileImage(zoom, selected.level, x, y);
                if (image.naturalWidth) ctx.drawImage(image, screenX(x * span), screenY((y + 1) * span), 256, 256);
            }
        }
        ctx.font = "600 12px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#131813";
        ctx.fillStyle = "#fff9e7";
        for (const place of landmarks) {
            const x = screenX(place.x);
            const y = screenY(place.y) - 9;
            if (place.x === selected.x && place.y === selected.y || x < 0 || x > width || y < 0 || y > height) continue;
            if (zoom < -1 && place.type === "Surface" && place.name !== "Varrock" && place.name !== "Falador") continue;
            ctx.strokeText(place.name, x, y);
            ctx.fillText(place.name, x, y);
        }
        const sx = screenX(selected.x + 0.5);
        const sy = screenY(selected.y + 0.5);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#f1c97d";
        ctx.strokeRect(screenX(Math.floor(selected.x / 64) * 64),
            screenY((Math.floor(selected.y / 64) + 1) * 64), 64 * scale, 64 * scale);
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffda8d";
        ctx.fill();
        ctx.strokeStyle = "#332510";
        ctx.stroke();
    }

    function select(location, recenter = false) {
        selected = location;
        if (recenter) center = { x: location.x, y: location.y };
        plane.value = location.level;
        coordinates.textContent = (location.name ? location.name + " · " : "") +
            "X " + location.x + " · Y " + location.y + " · Floor " + location.level;
        source.href = atlasLink(location);
        scheduleDraw();

        const request = ++pickRequest;
        availability.textContent = "Checking Studio’s cache…";
        use.disabled = true;
        available(location).then(present => {
            if (request !== pickRequest) return;
            availability.textContent = present ? "Available in Studio’s cache" : "No terrain in Studio’s cache at this square.";
            use.disabled = !present;
        }).catch(() => {
            if (request !== pickRequest) return;
            availability.textContent = "Cache check unavailable. You can still try these coordinates.";
            use.disabled = false;
        });
    }

    function suggest() {
        const query = fold(search.value);
        results.replaceChildren();
        if (!query) return;
        const seen = new Set();
        const matches = [...landmarks, ...labels].filter(place => fold(place.name).includes(query));
        matches.sort((a, b) => Number(fold(b.name).startsWith(query)) - Number(fold(a.name).startsWith(query)));
        for (const place of matches) {
            const key = fold(place.name) + ":" + place.level + ":" + Math.floor(place.x / 64) + ":" + Math.floor(place.y / 64);
            if (seen.has(key)) continue;
            seen.add(key);
            const row = document.createElement("li");
            const hit = document.createElement("button");
            hit.type = "button";
            hit.textContent = place.name + (place.type ? " · " + place.type : "") +
                " · " + place.x + ", " + place.y + " · F" + place.level;
            hit.addEventListener("click", () => {
                search.value = place.name;
                results.replaceChildren();
                zoom = 0;
                select(place, true);
                canvas.focus();
            });
            row.append(hit);
            results.append(row);
            if (seen.size === 10) break;
        }
        if (!results.children.length) {
            const row = document.createElement("li");
            row.textContent = "No matching locations. Try a nearby town or paste coordinates.";
            results.append(row);
        }
    }

    function setZoom(value) {
        zoom = Math.max(-3, Math.min(3, value));
        scheduleDraw();
    }

    function limit(value, max) {
        return Math.max(0, Math.min(max, value));
    }

    canvas.addEventListener("pointerdown", event => {
        if (event.button !== 0 || gesture) return;
        canvas.setPointerCapture(event.pointerId);
        gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, center, moved: false };
    });
    canvas.addEventListener("pointermove", event => {
        if (gesture?.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        gesture.moved ||= Math.hypot(dx, dy) > 4;
        if (!gesture.moved) return;
        center = { x: limit(gesture.center.x - dx / 2 ** zoom, maxX), y: limit(gesture.center.y + dy / 2 ** zoom, maxY) };
        scheduleDraw();
    });
    canvas.addEventListener("pointerup", event => {
        if (gesture?.id !== event.pointerId) return;
        if (!gesture.moved) {
            const rect = canvas.getBoundingClientRect();
            const x = Math.floor(center.x + (event.clientX - rect.left - rect.width / 2) / 2 ** zoom);
            const y = Math.floor(center.y - (event.clientY - rect.top - rect.height / 2) / 2 ** zoom);
            select(point(limit(x, maxX), limit(y, maxY), selected.level));
        }
        gesture = undefined;
    });
    canvas.addEventListener("pointercancel", () => { gesture = undefined; });
    canvas.addEventListener("wheel", event => {
        event.preventDefault();
        setZoom(zoom + (event.deltaY < 0 ? 1 : -1));
    }, { passive: false });
    canvas.addEventListener("keydown", event => {
        const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
        if (!arrows[event.key]) return;
        event.preventDefault();
        const [dx, dy] = arrows[event.key];
        const step = event.shiftKey ? 64 : 1;
        select(point(limit(selected.x + dx * step, maxX), limit(selected.y + dy * step, maxY), selected.level), true);
    });
    new ResizeObserver(scheduleDraw).observe(canvas);
    get("atlas-zoom-in").addEventListener("click", () => setZoom(zoom + 1));
    get("atlas-zoom-out").addEventListener("click", () => setZoom(zoom - 1));
    plane.addEventListener("change", () => select({ ...selected, level: Number(plane.value) }));
    search.addEventListener("input", suggest);
    search.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            results.firstElementChild?.querySelector("button")?.click();
        }
    });
    get("atlas-paste-use").addEventListener("click", () => {
        const feedback = get("atlas-paste-feedback");
        feedback.textContent = "";
        try {
            const location = parseMapLocation(get("atlas-paste").value, selected.level);
            select(location, true);
            feedback.textContent = "Location selected.";
        } catch (error) {
            feedback.textContent = error.message;
        }
    });
    get("atlas-copy").addEventListener("click", async () => {
        const copy = get("atlas-copy");
        try {
            await navigator.clipboard.writeText([selected.level, selected.x, selected.y].join(","));
            copy.textContent = "Copied";
        } catch {
            coordinates.textContent += " · Clipboard unavailable";
        }
    });
    use.addEventListener("click", () => {
        const location = selected;
        dialog.close();
        useLocation(location);
    });
    return {
        open(location) {
            search.value = "";
            results.replaceChildren();
            get("atlas-copy").textContent = "Copy coordinates";
            get("atlas-paste-feedback").textContent = "";
            zoom = 0;
            dialog.showModal();
            select(location, true);
            void loadAtlasLabels().then(loaded => { labels = loaded; if (search.value) suggest(); });
        }
    };
}
