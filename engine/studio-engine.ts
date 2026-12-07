import { EngineCache, ThreejsSceneCache } from "./src/3d/modeltothree";
import { Openrs2CacheSource, Openrs2CacheMeta } from "./src/cache/openrs2loader";
import {
    avatarToModel, avatarStringToBytes, bytesToAvatarString, writeAvatar,
    slotToKitMale, slotToKitFemale
} from "./src/3d/scene/avatar";
import { itemToModel, npcBodyToModel, locToModel, serializeAnimset } from "./src/3d/scene";
import { RSModel } from "./src/3d/scene/model";
import { parseMapsquare, renderMapSquare, rs2ChunkSize, tiledimensions, WorldLocation } from "./src/3d/mapsquare";
import { ThreeJsRenderer, exportThreeJsGltf } from "./src/viewer/threejsrender";
import { cacheFileJsonModes, parse } from "./src/parser/jsondecoders";
import { cacheMajors, cacheConfigPages, internalNameFiles } from "./src/constants";
import { packedHSL2HSL, HSL2RGB, packMapsquare } from "./src/utils";
import {
    AmbientLight, Box3, BufferAttribute, CanvasTexture, Color, Group, Mesh, MeshStandardMaterial,
    Object3D, OrthographicCamera, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer
} from "three";

type StudioSnapshot = { id: number; major: number; minor: number | null; timestamp: string };
const snapshot = (globalThis as typeof globalThis & { RuneStudioCache: StudioSnapshot }).RuneStudioCache;
const archiveId = snapshot.id;
let cachePromise: Promise<ThreejsSceneCache> | undefined;

class StudioCacheSource extends Openrs2CacheSource {
    private activeDownloads = 0;
    private waiting: (() => void)[] = [];
    private reads = new Map<string, Promise<Buffer>>();

    constructor(meta: Openrs2CacheMeta) {
        super(meta);
        const disk = this.fscache;
        if (disk) {
            const addFile = disk.addFile.bind(disk);
            disk.addFile = async (...args) => {
                try { await addFile(...args); }
                catch (error) {
                    // Another window may have stored the same group while this one was downloading it.
                    if (!/SQLITE_CONSTRAINT_UNIQUE/.test(String(error))) console.warn("Could not cache an archive group", error);
                }
            };
        }
    }

    getFile(major: number, minor: number, crc?: number) {
        const key = major + ":" + minor + ":" + (crc ?? 0);
        const current = this.reads.get(key);
        if (current) return current;
        const pending = super.getFile(major, minor, crc).finally(() => this.reads.delete(key));
        this.reads.set(key, pending);
        return pending;
    }

    async downloadFile(major: number, minor: number) {
        // Resolve the index before taking a download slot. An index can itself need a download.
        if (major !== 255 || minor !== 255) await this.getIndexEntryById(major, minor);
        if (this.activeDownloads >= 8) await new Promise<void>(resolve => this.waiting.push(resolve));
        else this.activeDownloads += 1;
        try {
            for (let attempt = 0; ; attempt++) {
                try { return await super.downloadFile(major, minor); }
                catch (error) {
                    if (attempt >= 2 || /http code: 4(?!08|29)/.test(String(error))) throw error;
                    await new Promise(resolve => setTimeout(resolve, 350 * 2 ** attempt));
                }
            }
        } finally {
            const next = this.waiting.shift();
            if (next) next();
            else this.activeDownloads -= 1;
        }
    }
}

function openCache() {
    cachePromise ??= (async () => {
        // Keep one archive active for the entire reader session.
        const source = new StudioCacheSource({
            id: archiveId, scope: "runescape", game: "runescape", environment: "live",
            language: "en", builds: [{ major: snapshot.major, minor: snapshot.minor }], timestamp: snapshot.timestamp,
            sources: [], valid_indexes: 0, indexes: 0, valid_groups: 0, groups: 0,
            valid_keys: 0, keys: 0, size: 0, blocks: 0, disk_store_valid: false
        });
        return await ThreejsSceneCache.create(await EngineCache.create(source));
    })().catch(error => {
        cachePromise = undefined;
        throw error;
    });
    return cachePromise;
}

const starterKits: ReadonlyArray<Readonly<Partial<Record<number, number>>>> = [
    { 4: 466, 6: 600, 7: 632, 8: 261, 9: 84, 10: 437, 11: 14 },
    { 4: 56, 6: 61, 7: 70, 8: 46, 9: 67, 10: 79 }
];

function starterCode(gender = 0) {
    const bodyType = gender & 1;
    const options = starterKits[bodyType];
    const bytes = [bodyType];
    for (let slot = 0; slot < 16; slot += 1) {
        const kit = options[slot];
        if (kit == null) bytes.push(0);
        else bytes.push((256 + kit) >>> 8, kit & 255);
    }
    const colors = Buffer.from([5, 218, 218, 3, 9, 9, 0, ...Array(13).fill(0), 255, 255]);
    return bytesToAvatarString(Buffer.concat([Buffer.from([...bytes, 0, 0]), colors]));
}

function convertPublicAppearance(code: string) {
    const input = avatarStringToBytes(code);
    const bytes = [input[0]];
    let cursor = 1;
    for (let slot = 0; slot < 16; slot += 1) {
        let value = 0;
        let byte = 0;
        for (let shift = 0; shift <= 21; shift += 7) {
            if (cursor >= input.length - 24) throw new Error("Incomplete public appearance.");
            byte = input[cursor++];
            value += (byte & 127) * 2 ** shift;
            if (byte < 128) break;
        }
        if (byte >= 128 || value > 0x1ffff) throw new Error("Unsupported equipment encoding.");
        if (value === 0) bytes.push(0);
        else bytes.push((value >>> 8) & 255, value & 255);
    }
    return Buffer.concat([Buffer.from(bytes), input.subarray(cursor)]);
}

function occupiedSlots(item: { equipId?: number | null; unknown_1B?: number | null }) {
    // Item opcodes 14 and 27 identify the extra avatar slots occupied by the gear.
    return [item.equipId, item.unknown_1B].filter((slot): slot is number => slot != null);
}

type HairFit = "auto" | "keep" | "hide";
type BaseKits = Partial<Record<number, number | null>>;
type BodyProfile = { appearance: string; baseKits?: BaseKits };

const headgearSlot = 0;
const hairSlot = 8;
const appearancePattern = /^[A-Za-z0-9*+/_=-]{25,2000}$/;

async function player(code: string, format: "saved" | "public", name: string, fit: HairFit = "auto") {
    if (!appearancePattern.test(code)) throw new Error("Enter a valid appearance code.");
    const cache = await openCache();
    const data = format === "public" ? convertPublicAppearance(code) : avatarStringToBytes(code);
    const result = await avatarToModel(cache.engine, data, false);
    if (!result.info.avatar || !result.models?.length) {
        throw new Error("This appearance has no player outfit in the selected cache.");
    }
    const avatar = result.info.avatar;
    const definitions = await Promise.all(avatar.slots.map(({ slot }) =>
        slot?.type === "item" ? cache.engine.getObject("items", slot.id) : null));
    const coveredSlots = new Map<number, string>();
    definitions.forEach((definition, index) => {
        if (!definition) return;
        for (const slot of occupiedSlots(definition)) {
            if (slot !== index && avatar.slots[slot]?.slot && !coveredSlots.has(slot)) {
                coveredSlots.set(slot, avatar.slots[index].slot.name);
            }
        }
    });

    const hairFit = fit === "keep" || fit === "hide" ? fit : "auto";
    const headgear = avatar.slots[headgearSlot];
    const head = avatar.slots[hairSlot];
    const female = Boolean(result.info.gender & 1);
    const headgearDefinition = definitions[headgearSlot];
    const hatModel = (female ? headgearDefinition?.femaleModels_0 : headgearDefinition?.maleModels_0)?.id;
    const bodypart = (female ? slotToKitFemale : slotToKitMale)[hairSlot];
    let canAdjustHair = false;
    let fittedKit: number | undefined;
    if (hatModel != null && !coveredSlots.has(headgearSlot) && !coveredSlots.has(hairSlot) &&
        head.slot?.type === "kit" && head.slot.models.length > 2 && !head.cust) {
        const face = head.slot.models.at(-1);
        const baldKit = female ? 45 : 0;
        const bald = await cache.engine.getObject("identitykit", baldKit);
        canAdjustHair = bald?.bodypart === bodypart && bald.models?.length === 1 && bald.models[0] === face;
        if (canAdjustHair && hairFit === "hide") fittedKit = baldKit;
        // This wizard-hat mesh has no hair-coverage flag. Kit 203 is the fitted version of kit 50.
        if (hairFit === "auto" && female && hatModel === 377 && !headgear.cust?.model &&
            head.slot.id === 50 && head.slot.models[0] === 140773) {
            const fitted = await cache.engine.getObject("identitykit", 203);
            if (fitted?.bodypart === bodypart && fitted.models?.[0] === 140777 && fitted.models.at(-1) === face) {
                fittedKit = 203;
            }
        }
    }

    let visible = result;
    if (coveredSlots.size || fittedKit !== undefined) {
        // Keep the original slots and overrides for editing, saving, and restoring covered parts.
        const slots = avatar.slots.map((slot, index) =>
            coveredSlots.has(index) ? { slot: null, cust: null } : slot) as typeof avatar.slots;
        if (fittedKit !== undefined) slots[hairSlot] = { slot: { type: "kit", id: fittedKit }, cust: null };
        visible = await avatarToModel(cache.engine, writeAvatar({ ...avatar, slots }, result.info.gender, null), false);
    }
    const hairFitNote = fittedKit === undefined ? undefined :
        (hairFit === "hide" ? "Hair hidden under " : "Hair fitted under ") + headgear.slot.name;
    return { ...result, models: visible.models, anims: visible.anims, coveredSlots, hairFit, canAdjustHair,
        hairFitNote, name, code: bytesToAvatarString(data) };
}

async function changeBodyType(current: Awaited<ReturnType<typeof player>> & {
    baseKits?: BaseKits;
    otherBody?: BodyProfile;
}, bodyType: number) {
    const gender = current.info.gender;
    if ((bodyType !== 0 && bodyType !== 1) || (gender & 1) === bodyType) return current;

    const { engine } = await openCache();
    const profile = current.otherBody;
    const previous = profile && appearancePattern.test(profile.appearance)
        ? await avatarToModel(engine, avatarStringToBytes(profile.appearance), false)
        : null;
    const previousBody = previous && (previous.info.gender & 1) === bodyType ? previous.info.avatar : null;
    const previousBaseKits = profile?.baseKits ?? {};
    const defaults = starterKits[bodyType];
    const kitSlots = bodyType === 1 ? slotToKitFemale : slotToKitMale;
    const avatar = current.info.avatar;
    const baseKits: BaseKits = {};
    const slots = avatar.slots.map((entry, index) => {
        const previousEntry = previousBody?.slots[index];
        const kitId = previousEntry?.slot?.type === "item" && Object.hasOwn(previousBaseKits, index)
            ? previousBaseKits[index]
            : defaults[index];
        const kit = previousEntry && previousEntry.slot?.type !== "item"
            ? previousEntry
            : { slot: kitId == null ? null : { type: "kit", id: kitId }, cust: null };

        if (entry.slot?.type !== "item") return kit;
        if (kitSlots[index] !== undefined) baseKits[index] = kit.slot?.id ?? null;
        return entry;
    }) as typeof avatar.slots;

    const name = ["Casual avatar", "Female avatar"].includes(current.name)
        ? (bodyType === 1 ? "Female avatar" : "Casual avatar")
        : current.name;
    const code = bytesToAvatarString(writeAvatar({ ...avatar, slots }, (gender & ~1) | bodyType, null));
    const updated = await player(code, "saved", name, current.hairFit);
    return { ...updated, baseKits, otherBody: { appearance: current.code, baseKits: current.baseKits } };
}

async function editPlayer(current, change) {
    if (change.hairFit !== undefined) {
        return { ...await player(current.code, "saved", current.name, change.hairFit),
            baseKits: current.baseKits, otherBody: current.otherBody };
    }
    const avatar = current.info.avatar;
    const slots = avatar.slots.slice();
    const baseKits = { ...current.baseKits };
    const defaults = starterKits[current.info.gender & 1];
    if (change.slot !== undefined) {
        const index = change.slot;
        const previous = slots[index].slot;
        let item = change.item;
        if (Object.hasOwn(defaults, index)) {
            if (item?.type === "item" && previous?.type !== "item") {
                baseKits[index] = previous?.type === "kit" ? previous.id : null;
            } else if (item?.type !== "item") {
                if (!item && previous?.type === "item") {
                    const id = Object.hasOwn(baseKits, index) ? baseKits[index] : defaults[index];
                    if (id != null) item = { type: "kit", id };
                }
                delete baseKits[index];
            }
        }
        slots[index] = { slot: item, cust: null };
        const mainHand = 3;
        const offHand = 5;
        if (change.item?.type === "item" && (change.slot === mainHand || change.slot === offHand) &&
            slots[mainHand].slot?.type === "item" && slots[offHand].slot?.type === "item") {
            const { engine } = await openCache();
            const weapon = await engine.getObject("items", slots[mainHand].slot.id);
            if (occupiedSlots(weapon).includes(offHand)) {
                const otherHand = change.slot === mainHand ? offHand : mainHand;
                slots[otherHand] = { slot: null, cust: null };
            }
        }
    }
    const updated = { ...avatar, ...change.colors, slots };
    const code = bytesToAvatarString(writeAvatar(updated, current.info.gender, null));
    return { ...await player(code, "saved", current.name, current.hairFit), baseKits, otherBody: current.otherBody };
}

async function kitsFor(slot: number, gender: number) {
    const map = gender & 1 ? slotToKitFemale : slotToKitMale;
    if (map[slot] === undefined) return [];
    const { engine } = await openCache();
    const files = await engine.getArchiveById(cacheMajors.config, cacheConfigPages.identityKit);
    return files.flatMap(file => {
        const kit = parse.identitykit.read(file.buffer, engine.rawsource);
        return kit.bodypart === map[slot] && kit.models?.length
            ? [{ id: file.fileid, name: "Body kit " + file.fileid, slot }]
            : [];
    });
}

async function asset(kind: string, id: number) {
    const cache = await openCache();
    if (kind === "items") return itemToModel(cache, id);
    if (kind === "npcs") return npcBodyToModel(cache, id);
    if (kind === "locs") {
        const result = await locToModel(cache, id);
        return { ...result, name: result.info?.name || result.assetName || "Object " + id };
    }
    return { models: [{ modelid: id, mods: {} }], name: "Model " + id, anims: {} };
}

function countClips(ids: number[]) {
    return new Set(ids.filter(id => Number.isInteger(id) && id >= 0 && id !== 32767 && id !== 65535)).size;
}

async function catalog(kind: "items" | "npcs" | "locs", progress: (done: number, total: number) => void) {
    const { engine } = await openCache();
    const mode = cacheFileJsonModes[kind];
    const archives = await engine.getCacheIndex(cacheMajors[kind]);
    const groups = archives.filter(Boolean);
    const names = kind === "locs" ? await engine.getInternalNameList(internalNameFiles.loc) : null;
    const animationCounts = new Map<number, number>();
    if (kind === "npcs") {
        for (const file of await engine.getArchiveById(cacheMajors.config, cacheConfigPages.animgroups)) {
            try {
                const group = parse.animgroupConfigs.read(file.buffer, engine.rawsource);
                animationCounts.set(file.fileid, countClips(Object.values(serializeAnimset(group))));
            } catch { /* The NPC can still be listed when its animation group is unreadable. */ }
        }
    }
    const entries = [];
    let cursor = 0;
    let done = 0;
    let missed = 0;
    let unreadable = 0;
    progress(0, groups.length);
    await Promise.all(Array.from({ length: 6 }, async () => {
        while (cursor < groups.length) {
            const group = groups[cursor++];
            let files;
            for (let attempt = 0; attempt < 2; attempt += 1) {
                try { files = await engine.getFileArchive(group); break; }
                catch (error) { if (attempt === 1) console.warn(error); }
            }
            if (!files) missed += 1;
            for (const file of files ?? []) {
                try {
                    const def: any = mode.parser.read(file.buffer, engine.rawsource);
                    const [id] = mode.lookup.fileToLogical(engine, group.major, group.minor, file.fileid);
                    const name = (def.name !== "null" && def.name) || names?.get(id);
                    if (!name || name.toLowerCase() === "null") continue;
                    if (kind === "items" && (def.baseModel || def.baseModelList?.length || def.maleModels_0 || def.femaleModels_0)) {
                        entries.push([id, def.name, def.equipSlotId ?? -1,
                            (def.maleModels_0 || def.maleModels_1 || def.maleModels_2 ? 1 : 0) |
                            (def.femaleModels_0 || def.femaleModels_1 || def.femaleModels_2 ? 2 : 0),
                            Number(Boolean(def.baseModel || def.baseModelList?.length))]);
                    }
                    if (kind === "npcs" && def.models?.length) entries.push([id, name, animationCounts.get(def.animation_group) ?? 0]);
                    if (kind === "locs" && (def.models?.length || def.models_05?.models?.length ||
                        def.morphs_1 || def.morphs_2 || def.morphs_1_v2 || def.morphs_2_v2)) {
                        entries.push([id, name, countClips([def.animation, ...(def.animVariations ?? []).map(entry => entry.animid)])]);
                    }
                } catch { unreadable += 1; }
            }
            progress(++done, groups.length);
        }
    }));
    if (!entries.length || missed) {
        throw new Error("The archive did not return the complete " + kind + " index. Search by numeric ID or retry.");
    }
    return { entries: entries.sort((a, b) => a[0] - b[0]), unreadable };
}

function searchText(value: string) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

async function findAnimations(data, kind: string, query: string, relatedOnly: boolean) {
    const { engine } = await openCache();
    const cacheNames = await engine.getInternalNameList(internalNameFiles.seq);
    const linked = new Set(Object.values(data.anims).filter(id => Number(id) >= 0));
    const families = [...linked].flatMap(id => {
        const label = searchText(cacheNames.get(Number(id)) ?? "");
        const base = label.replace(/ (idle|ready|walk|run|stand)( .*|$)/, "");
        return base !== label && base.length >= 7 ? [base] : [];
    });
    const name = searchText(data.name);
    const tokens = name.split(" ");
    const tags = kind === "character" ? ["human", "player"] : [
        name, data.assetName && searchText(data.assetName), tokens.at(-1)?.length >= 5 && tokens.at(-1)
    ].filter(tag => tag && !/^\d+$/.test(tag));
    const words = searchText(query).split(" ").filter(Boolean);
    const results = [];
    for (const [id, rawName] of cacheNames) {
        const text = searchText(rawName);
        if (!words.every(word => text.includes(word))) continue;
        const family = families.some(prefix => text.startsWith(prefix + " "));
        const match = family || tags.some(tag => (" " + text + " ").includes(" " + tag + " "));
        const effect = /\b(spotanim|projectile|proj|impact|gfx)\b/.test(text);
        if (!relatedOnly || match || linked.has(id)) results.push({ id, name: rawName, linked: linked.has(id), match, family, effect });
    }
    return results.sort((a, b) => Number(b.linked) - Number(a.linked) || Number(a.effect) - Number(b.effect) ||
        Number(b.family) - Number(a.family) || Number(b.match) - Number(a.match) || a.id - b.id);
}

type MapOptions = { x: number, z: number, size: number, level: number, scenery: boolean, name: string };
type MapSquare = { data: Awaited<ReturnType<typeof renderMapSquare>>, locations: Iterable<WorldLocation> };

async function mapTiles(x: number, z: number) {
    const { engine } = await openCache();
    const index = await engine.getCacheIndex(cacheMajors.mapsquares);
    const cells = [];
    for (let north = z + 2; north >= z - 2; north--) {
        for (let east = x - 2; east <= x + 2; east++) {
            const valid = east >= 0 && east < 128 && north >= 0 && north < 200;
            cells.push({ x: east, z: north, present: valid && Boolean(index[packMapsquare(east, north)]) });
        }
    }
    return cells;
}

class StudioMap {
    rootnode = new Group();
    renderer: ThreeJsRenderer | null = null;
    objects: { id: number, name: string, count: number }[];
    meshCount = 0;
    chunkCount: number;
    name: string;

    constructor(options: MapOptions, loaded: MapSquare[], names: Map<number, string>) {
        this.name = options.name;
        this.chunkCount = loaded.length;
        const byId = new Map<number, { id: number, name: string, count: number }>();
        const west = Math.floor(options.x / rs2ChunkSize);
        const south = Math.floor(options.z / rs2ChunkSize);
        this.rootnode.name = options.name;
        this.rootnode.position.set(
            -(west + options.size / 2) * rs2ChunkSize * tiledimensions, 0,
            -(south + options.size / 2) * rs2ChunkSize * tiledimensions
        );
        for (const { data, locations } of loaded) {
            data.chunkroot.traverse(node => {
                if (!(node instanceof Mesh)) return;
                const group = /^(floor|objects)(\d+)$/.exec(node.userData.modelgroup);
                node.visible = Boolean(group && +group[2] <= options.level && (group[1] === "floor" || options.scenery));
                if (node.visible) this.meshCount += 1;
            });
            this.rootnode.add(data.chunkroot);
            for (const location of locations) {
                if (location.visualLevel > options.level) continue;
                let entry = byId.get(location.locid);
                if (!entry) {
                    const name = location.location.name;
                    entry = {
                        id: location.locid, count: 0,
                        name: name && name !== "null" ? name : names.get(location.locid) || "Object " + location.locid
                    };
                    byId.set(location.locid, entry);
                }
                entry.count += 1;
            }
        }
        this.objects = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    }

    getSceneElements() { return { modelnode: this.rootnode }; }
    addToScene(renderer: ThreeJsRenderer) { this.renderer = renderer; renderer.addSceneElement(this); }
    cleanup() { this.renderer?.removeSceneElement(this); this.renderer = null; }
}

async function loadMap(options: MapOptions) {
    const cache = await openCache();
    const { engine } = cache;
    const west = Math.floor(options.x / rs2ChunkSize);
    const south = Math.floor(options.z / rs2ChunkSize);
    const index = await engine.getCacheIndex(cacheMajors.mapsquares);
    const opts = { padfloor: true, invisibleLayers: false, collision: false, map2d: false, skybox: false, minimap: false };
    const names = engine.getInternalNameList(internalNameFiles.loc).catch(() => new Map<number, string>());
    const jobs: Promise<MapSquare | null>[] = [];
    const readSquare = async (x: number, z: number) => {
        const parsed = await parseMapsquare(engine, x, z, opts);
        if (!parsed.chunk) return null;
        const terrain = options.scenery ? parsed : { ...parsed, chunk: { ...parsed.chunk, locs: [] } };
        const data = await renderMapSquare(cache, Promise.resolve(terrain), x, z, opts);
        const locations = options.scenery ? data.locRenders.keys()
            : parsed.chunk.locs.filter(loc => loc.location.models?.length || loc.location.models_05?.models?.length);
        return { data, locations };
    };
    for (let z = south; z < south + options.size; z++) {
        for (let x = west; x < west + options.size && x < 128; x++) {
            if (!index[packMapsquare(x, z)]) continue;
            jobs.push(readSquare(x, z));
        }
    }
    const chunks = (await Promise.all(jobs)).filter(chunk => chunk !== null);
    if (!chunks.length) throw new Error("No terrain was found at those map coordinates.");
    return new StudioMap(options, chunks, await names);
}

async function exportMap(root: Object3D) {
    const terrain: Mesh[] = [];
    root.traverseVisible(node => {
        if (node instanceof Mesh && /^floor\d+$/.test(node.userData.modelgroup)) terrain.push(node);
    });
    if (!terrain.length) return exportThreeJsGltf(root);

    // The terrain shader blends several atlas layers. Bake its output into an ordinary texture for Blender.
    const baker = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    const resolution = 1024;
    baker.setSize(resolution, resolution, false);
    const scene = new Scene();
    scene.add(new AmbientLight(0xffffff, 1.3));
    const cleanups: (() => void)[] = [];
    root.traverseVisible(node => {
        const data = node.userData;
        if (data.subobjects || data.subranges) {
            const { subobjects, subranges, ...metadata } = data;
            node.userData = metadata;
            cleanups.push(() => { node.userData = data; });
        }
    });

    try {
        for (const node of terrain) {
            const original = { geometry: node.geometry, material: node.material };
            original.geometry.computeBoundingBox();
            const box = original.geometry.boundingBox!;
            const size = box.getSize(new Vector3());
            if (!size.x || !size.z) continue;
            const center = box.getCenter(new Vector3());
            const camera = new OrthographicCamera(-size.x / 2, size.x / 2, size.z / 2, -size.z / 2, 1, size.y + 2048);
            camera.position.set(center.x, box.max.y + 1024, center.z);
            camera.up.set(0, 0, -1);
            camera.lookAt(center);

            const source = new Mesh(original.geometry, original.material);
            scene.add(source);
            baker.render(scene, camera);
            scene.remove(source);
            const image = document.createElement("canvas");
            image.width = image.height = resolution;
            image.getContext("2d")!.drawImage(baker.domElement, 0, 0);
            const texture = new CanvasTexture(image);
            texture.colorSpace = SRGBColorSpace;

            const geometry = original.geometry.clone();
            const position = geometry.getAttribute("position");
            const uv = new Float32Array(position.count * 2);
            for (let i = 0; i < position.count; i++) {
                uv[i * 2] = (position.getX(i) - box.min.x) / size.x;
                uv[i * 2 + 1] = 1 - (position.getZ(i) - box.min.z) / size.z;
            }
            for (const key of Object.keys(geometry.attributes)) {
                if (key !== "position" && key !== "normal") geometry.deleteAttribute(key);
            }
            geometry.setAttribute("uv", new BufferAttribute(uv, 2));
            const material = new MeshStandardMaterial({ map: texture, roughness: 1, alphaTest: 0.03 });
            material.name = node.name + " terrain";
            node.geometry = geometry;
            node.material = material;
            cleanups.push(() => {
                node.geometry = original.geometry;
                node.material = original.material;
                geometry.dispose();
                material.dispose();
                texture.dispose();
            });
        }
        return await exportThreeJsGltf(root);
    } finally {
        for (const cleanup of cleanups) cleanup();
        baker.dispose();
        baker.forceContextLoss();
    }
}

class StudioModel extends RSModel {
    playbackRate = 1;
    private elapsed = 0;
    private advance = (delta: number) => {
        if (this.playbackRate === 0) return;
        const step = delta * this.playbackRate;
        this.elapsed += step;
        this.updateAnimation(step, this.elapsed);
    };

    getSceneElements() {
        return { ...super.getSceneElements(), updateAnimation: this.advance };
    }
}

function fitItemCamera(size: Vector3, aspect: number, fov: number, angle?: number) {
    const flat = size.y < Math.max(size.x, size.z) * 0.35;
    const front = size.x < size.z * 0.5 ? -Math.PI / 2 : 0;
    const yaw = front + (angle ?? -0.38);
    const direction = new Vector3(Math.sin(yaw), flat ? 0.85 : 0.2, Math.cos(yaw)).normalize();
    const right = new Vector3(direction.z, 0, -direction.x).normalize();
    const up = new Vector3().crossVectors(direction, right);
    const half = size.clone().multiplyScalar(0.5);
    const near = Math.min(0.1, Math.max(0.0005, size.length() * 0.025));
    const verticalLimit = Math.tan(fov * Math.PI / 360) * 0.8;
    const horizontalLimit = verticalLimit * aspect;
    const corner = new Vector3();
    let distance = near * 2;

    // Fit the nearest corners as well as the silhouette so deep items stay inside the frame.
    for (const x of [-half.x, half.x]) {
        for (const y of [-half.y, half.y]) {
            for (const z of [-half.z, half.z]) {
                corner.set(x, y, z);
                const depth = corner.dot(direction);
                distance = Math.max(distance, depth + near * 2,
                    depth + Math.abs(corner.dot(right)) / horizontalLimit,
                    depth + Math.abs(corner.dot(up)) / verticalLimit);
            }
        }
    }
    return { offset: direction.multiplyScalar(distance), near };
}

function makeViewport(canvas: HTMLCanvasElement) {
    const renderer = new ThreeJsRenderer(canvas);
    let shown: StudioModel | StudioMap | null = null;
    let playbackRate = 1;
    let shownKind = "character";
    renderer.addSceneElement({ getSceneElements: () => ({ options: { hideFloor: true } }) });
    new ResizeObserver(() => renderer.forceFrame()).observe(canvas);

    function frame(angle?: number, overhead = false) {
        const sceneModel = renderer.getModelNode();
        // Refresh attached skinned meshes before reading their world-space vertices.
        sceneModel.updateMatrixWorld(true);
        const box = new Box3().setFromObject(sceneModel, true);
        if (box.isEmpty()) return;
        const center = box.getCenter(new Vector3());
        const size = box.getSize(new Vector3());
        const aspect = Math.max(0.25, Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight));
        const camera = renderer.getStandardCamera();
        let offset: Vector3;
        if (shownKind === "items") {
            const fit = fitItemCamera(size, aspect, camera.fov, angle);
            camera.near = fit.near;
            offset = fit.offset;
        } else {
            const mapping = shown instanceof StudioMap;
            const direction = angle ?? (mapping ? -0.48 : -0.14);
            const padding = shownKind === "character" ? 1.62 : 1.47;
            const distance = Math.max(size.y, size.x / aspect, size.z * (mapping ? 1 : 0.85), 0.2) * padding;
            const lift = mapping ? (overhead ? 1.25 : 0.82) : 0.08;
            const horizontal = mapping ? (overhead ? 0.001 : 0.8) : 1;
            camera.near = 0.1;
            offset = new Vector3(Math.sin(direction) * distance * horizontal, distance * lift,
                Math.cos(direction) * distance * horizontal);
        }
        camera.updateProjectionMatrix();
        renderer.setCameraPosition(center.clone().add(offset));
        renderer.setCameraLimits(center);
        renderer.forceFrame();
    }

    function capture(width: number, height: number, background?: string) {
        const scene = renderer.getModelNode().parent;
        if (!(scene instanceof Scene)) throw new Error("Load a model before capturing.");
        const camera = renderer.getStandardCamera();
        const captureCamera = camera.clone();
        captureCamera.aspect = width / height;
        captureCamera.updateProjectionMatrix();
        const output = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
        output.setSize(width, height, false);
        output.outputColorSpace = SRGBColorSpace;
        output.setClearColor(0, 0);
        const backdrop = background ? new Color(background) : null;
        return {
            canvas: output.domElement,
            render() {
                captureCamera.position.copy(camera.position);
                captureCamera.quaternion.copy(camera.quaternion);
                const previous = scene.background;
                try {
                    scene.background = backdrop;
                    output.render(scene, captureCamera);
                } finally {
                    scene.background = previous;
                }
            },
            dispose() {
                output.dispose();
                output.forceContextLoss();
            }
        };
    }

    function turntable() {
        const bounds = new Box3().setFromObject(renderer.getModelNode(), true);
        if (bounds.isEmpty()) throw new Error("Load a model before starting a turntable.");
        const center = bounds.getCenter(new Vector3());
        const camera = renderer.getStandardCamera();
        const position = camera.position.clone();
        const orientation = camera.quaternion.clone();
        const offset = position.clone().sub(center);
        const up = new Vector3(0, 1, 0);
        const rotation = new Quaternion();
        return {
            render(angle: number) {
                camera.position.copy(offset).applyAxisAngle(up, angle).add(center);
                camera.quaternion.copy(orientation).premultiply(rotation.setFromAxisAngle(up, angle));
                renderer.render();
            },
            restore() {
                camera.position.copy(position);
                camera.quaternion.copy(orientation);
                renderer.forceFrame();
            }
        };
    }

    return {
        frame, capture, turntable,
        setPlaybackRate(rate: number) {
            playbackRate = rate;
            if (shown instanceof StudioModel) shown.playbackRate = rate;
        },
        async prepare(data, animation: number) {
            if (data instanceof StudioMap) return data;
            if (!data.models?.length) throw new Error("No meshes are available for this selection.");
            const model = new StudioModel(await openCache(), data.models, data.name);
            await model.model;
            const rigSeed = data.anims.default ?? data.anims.walk ?? Object.values(data.anims).find(id => Number(id) >= 0);
            if (animation >= 0) {
                const { bonecount, skincount } = model.loaded.modeldata;
                if (!(bonecount || skincount)) throw new Error("This model has no rig for sequence " + animation + ".");
                await model.setAnimation(animation);
                if (!model.mountedanim?.tracks.length) throw new Error("Sequence " + animation + " has no motion for this model.");
            }
            else if (rigSeed != null) {
                await model.setAnimation(Number(rigSeed));
                await model.setAnimation(-1);
            } else {
                // Standalone meshes can carry weights without a valid skeleton. Export them as static geometry.
                model.loaded.mesh.traverse(node => {
                    if ((node as any).isSkinnedMesh) (node as any).isSkinnedMesh = false;
                });
            }
            return model;
        },
        show(model: StudioModel | StudioMap, reframe: boolean, kind: string) {
            const oldModel = shown;
            oldModel?.cleanup();
            oldModel?.rootnode.traverse(node => (node as any).geometry?.dispose());
            shown = model;
            shownKind = kind;
            if (model instanceof StudioModel) {
                model.playbackRate = playbackRate;
                if (playbackRate === 0) model.updateAnimation(0, 0);
            }
            // Add the model after it has loaded so an outfit change preserves the camera.
            model.addToScene(renderer);
            if (reframe) frame();
            renderer.forceFrame();
        },
        async exportGlb(animation: number) {
            if (shown instanceof StudioMap) return exportMap(renderer.getModelNode());
            if (!shown?.loaded) throw new Error("Load a model before exporting.");
            const mesh = shown.loaded.mesh;
            const animations = mesh.animations;
            try {
                const clip = shown.anims[animation]?.clip;
                mesh.animations = animation >= 0 && clip ? [clip] : [];
                return await exportThreeJsGltf(renderer.getModelNode());
            } finally {
                mesh.animations = animations;
            }
        }
    };
}

function colorCss(value: number) {
    const [r, g, b] = HSL2RGB(packedHSL2HSL(value));
    return "rgb(" + [r, g, b].map(Math.round).join(",") + ")";
}

Object.assign(globalThis, { RuneEngine: {
    archiveId, starterCode, openCache, player, editPlayer, changeBodyType, kitsFor, asset, catalog,
    findAnimations, mapTiles, loadMap, makeViewport, colorCss
} });
