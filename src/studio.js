import { createShowcase } from "./showcase.js";
import { bossArenas, createMapLocator } from "./map-locator.js";
import { defaultSnapshot, previousSnapshot } from "./cache-picker.js";

(() => {
    "use strict";

    const engine = globalThis.RuneEngine;
    const el = id => document.getElementById(id);
    const legacyStorageKey = "rune-studio-outfit-v1";
    const storageKey = legacyStorageKey + ":" + engine.archiveId;
    const favoriteKey = "rune-studio-favorites-v1";
    const animationFavoritePrefix = "rune-studio-animation-favorite-v1:";
    const slotNames = [
        "Headgear", "Cape", "Necklace", "Main hand", "Torso", "Off hand", "Arms", "Legs",
        "Head & hair", "Hands", "Feet", "Facial hair", "Ring / effect", "Ammo", "Aura", "Wings / extra"
    ];
    const featured = [
        "White partyhat", "Blue partyhat", "Santa hat", "Abyssal whip",
        "Hooded completionist cape", "Replica GWD (Pernix) Body", "Ragefire boots"
    ];
    const colorFields = [
        ["Hair", "haircol0", "hair"], ["Skin", "skincol0", "skin"],
        ["Torso", "bodycol", "clothes"], ["Legs", "legscol", "clothes"], ["Feet", "bootscol", "feet"]
    ];
    const titles = { items: "Item preview", npcs: "NPC preview", locs: "Object preview", models: "Raw model preview", map: "Map preview" };
    const assetLabels = { items: "Item", npcs: "NPC", locs: "Object", models: "Raw model" };
    const rankedLibraries = ["npcs", "locs"];
    const places = {
        lumbridge: ["Lumbridge", 3222, 3218],
        draynor: ["Draynor Village", 3093, 3244],
        varrock: ["Varrock", 3210, 3424],
        exchange: ["Grand Exchange", 3164, 3487],
        falador: ["Falador", 2965, 3379]
    };
    const catalogs = new Map();
    const kitCache = new Map();
    const tabs = Array.from(document.querySelectorAll("[data-library]"));
    const numeric = /^\d{1,7}$/;
    const activeControls = ["export-glb", "export-blend", "view-front", "view-back", "frame-view"];
    const favorites = readFavorites();
    const animationFavorites = readAnimationFavorites();

    let viewport;
    let showcase;
    let outfit;
    let displayed;
    let shownKind = "character";
    let currentAnimation = -1;
    let animationPaused = false;
    let outfitAnimation = -1;
    let resetBackup;
    let library = "items";
    let slot = -1;
    let busy = false;
    let pageSize = 40;
    let kitRequest = 0;
    let sequenceRequest = 0;
    let sequenceSearchBeforeFavorites = "";
    let workingSequence = false;
    let pendingSequence;
    let gridRequest = 0;
    let lastMap;
    let mapLocationName = "";
    let mapLocationChosen = false;

    function showStatus(message, error = false) {
        el("status").textContent = message;
        el("status").classList.toggle("error", error);
    }

    function errorMessage(error) {
        const message = error instanceof Error ? error.message : String(error);
        return message.length <= 220 ? message : message.slice(0, 217) + "…";
    }

    function option(text, value) {
        const node = document.createElement("option");
        node.textContent = text;
        node.value = value;
        return node;
    }

    function button(text, className, action, label) {
        const node = document.createElement("button");
        node.type = "button";
        node.textContent = text;
        node.className = className;
        if (label) node.setAttribute("aria-label", label);
        node.addEventListener("click", action);
        return node;
    }

    function syncControls() {
        showcase?.sync(busy, Boolean(displayed));
        for (const id of activeControls) el(id).disabled = !displayed || busy;
        el("save-outfit").disabled = !outfit || busy;
        el("open-outfit").disabled = busy;
        el("back-to-outfit").hidden = shownKind === "character";
        el("back-to-outfit").disabled = !outfit || busy;
        el("back-to-map").hidden = shownKind !== "locs" || !lastMap;
        el("back-to-map").disabled = busy;
        el("load-map").disabled = busy;
        el("boss-arena").disabled = busy;
        el("animation-controls").hidden = shownKind === "map";
        el("find-animation").disabled = !displayed || busy || shownKind === "map";
        syncFavoriteControl();
        el("preset").disabled = busy;
        el("body-type-field").hidden = shownKind !== "character";
        el("body-type").disabled = busy || !outfit;
        if (outfit) el("body-type").value = outfit.info.gender & 1;
        el("hair-fit").disabled = busy || !outfit?.canAdjustHair;
        el("import-player").disabled = busy;
        el("reset-outfit").disabled = busy || !outfit ||
            (!outfit.otherBody && outfit.code === engine.starterCode(outfit.info.gender));
        el("undo-reset").hidden = !resetBackup;
        el("undo-reset").disabled = busy;
        el("animation").disabled = !displayed || busy || el("animation").options.length < 2;
        const canPlay = Boolean(displayed) && !busy && shownKind !== "map" && currentAnimation >= 0;
        el("animation-playback").disabled = !canPlay;
        el("animation-speed").disabled = !canPlay;
        el("animation-playback").textContent = animationPaused && currentAnimation >= 0 ? "Resume" : "Pause";
        document.querySelectorAll(".slot button, .result button[data-model-action], #colors select").forEach(control => {
            control.disabled = busy;
        });
    }

    async function run(message, action, onError, showOverlay = true) {
        if (busy) return;
        showcase?.stopPreview();
        busy = true;
        el("loading-text").textContent = message;
        el("loading").hidden = !showOverlay;
        showStatus(message);
        syncControls();
        try {
            return await action();
        } catch (error) {
            console.error(error);
            showStatus(errorMessage(error), true);
            onError?.(errorMessage(error));
        } finally {
            busy = false;
            el("loading").hidden = true;
            syncControls();
        }
    }

    function writeLocalOutfit() {
        try { localStorage.setItem(storageKey, JSON.stringify(outfitFile())); }
        catch (error) { console.warn(error); }
    }

    function outfitFile() {
        const sequence = outfit.sequences?.[outfitAnimation];
        return {
            version: 1,
            cache: engine.archiveId,
            name: outfit.name,
            appearance: outfit.code,
            animation: outfitAnimation,
            ...(sequence ? { sequence } : {}),
            ...(outfit.hairFit !== "auto" ? { hairFit: outfit.hairFit } : {}),
            ...(outfit.otherBody ? { otherBody: outfit.otherBody } : {}),
            ...(Object.keys(outfit.baseKits ?? {}).length ? { baseKits: outfit.baseKits } : {})
        };
    }

    function validOutfit(data) {
        if (!data || data.version !== 1 || !Number.isSafeInteger(data.cache) || data.cache <= 0 ||
            typeof data.name !== "string" || typeof data.appearance !== "string") {
            throw new Error("Choose an outfit file saved by RuneScape 3 Asset Studio by TigerFang.");
        }
        return data;
    }

    function animationLabel(name) {
        if (name === "default") return "Idle";
        return name.charAt(0).toUpperCase() + name.slice(1).replaceAll("_", " ");
    }

    function sequenceName(name) {
        return name.toLowerCase().replaceAll("_", " ").replace(/\b[a-z]/g, letter => letter.toUpperCase());
    }

    async function show(data, kind, requestedAnimation, reframe) {
        const choices = Object.entries(data.anims ?? {}).filter(([, id]) => id >= 0 && id !== 32767 && id !== 65535);
        const chosen = choices.some(([, id]) => id === requestedAnimation) ? requestedAnimation : -1;
        const model = await viewport.prepare(data, chosen);
        viewport.show(model, reframe || !displayed, kind);
        const pickerModelChanged = kind !== shownKind || data.code !== displayed?.code ||
            data.reference !== displayed?.reference;
        displayed = data;
        shownKind = kind;
        currentAnimation = chosen;
        if (kind === "character") {
            if (data.code !== outfit?.code || data.name !== outfit?.name) resetBackup = undefined;
            outfit = data;
            outfitAnimation = currentAnimation;
            writeLocalOutfit();
        }
        const assetId = data.reference?.id;
        const title = kind === "models" ? "Model" : data.name;
        el("current-title").textContent = assetId == null ? title : title + "(" + assetId + ")";
        el("view-kind").textContent = kind === "character" ? "Character preview" : titles[kind];
        const meshCount = kind === "map" ? data.meshCount : model.loaded.modeldata.meshes.length;
        el("mesh-count").textContent = (kind === "map" ? data.chunkCount + (data.chunkCount === 1 ? " map square · " : " map squares · ") : "") +
            meshCount + (meshCount === 1 ? " mesh" : " meshes");
        el("view-front").textContent = kind === "map" ? "Overhead" : "Front";
        el("view-back").textContent = kind === "map" ? "Opposite side" : "Back";
        el("animation").replaceChildren(option("Rest pose", -1),
            ...choices.map(([name, id]) => {
                const item = option(data.sequences?.[id] ?? animationLabel(name), id);
                item.title = "Sequence " + id;
                return item;
            }));
        el("animation").value = currentAnimation;
        const picker = el("animation-dialog");
        if (picker.open) {
            if (kind === "map") picker.close();
            else {
                refreshSequenceSelection();
                if (pickerModelChanged) renderSequences();
            }
        }
        if (kind === "character") renderOutfit();
        syncControls();
    }

    function showOutfit(data, requestedAnimation = -1, reframe = true) {
        return show(data, "character", requestedAnimation, reframe);
    }

    function loadPreset(preset) {
        const female = preset === "female";
        const starter = preset === "starter" || female;
        const name = starter ? (female ? "Female avatar" : "Casual avatar") : "TigerFang";
        return run("Loading " + name + "…", async () => {
            const data = starter
                ? await engine.player(engine.starterCode(Number(female)), "saved", name)
                : await fetchPlayerByName(name);
            await showOutfit(data);
            showStatus(name + " is ready to edit.");
            if (library === "kits") loadKits();
        });
    }

    function resetOutfit() {
        return run("Removing customizations…", async () => {
            const previous = { outfit, animation: outfitAnimation };
            const code = engine.starterCode(outfit.info.gender);
            const plain = await engine.player(code, "saved", outfit.name);
            await showOutfit(plain, outfitAnimation);
            resetBackup = previous;
            showStatus("Customizations removed. Default body kits and colors restored.");
        });
    }

    function switchBodyType(bodyType) {
        const label = bodyType === 1 ? "Female" : "Male";
        return run("Switching body type…", async () => {
            const sequence = outfit.sequences?.[outfitAnimation];
            let data = await engine.changeBodyType(outfit, bodyType);
            if (sequence) data = addSequence(data, outfitAnimation, sequence);
            await showOutfit(data, outfitAnimation, false);
            if (library === "kits") loadKits();
            showStatus(label + " body type applied.");
        });
    }

    function undoOutfitReset() {
        return run("Restoring the previous outfit…", async () => {
            await showOutfit(resetBackup.outfit, resetBackup.animation);
            showStatus("Previous outfit restored.");
        });
    }

    function setSlotFilter(index) {
        slot = index;
        updateFilter();
        pageSize = 40;
        if (library === "kits") loadKits();
        else renderResults();
        if (outfit) renderSlots();
    }

    function updateFilter() {
        const select = el("slot-filter");
        const isKits = library === "kits";
        const supported = isKits ? [4, 6, 7, 8, 9, 10, ...(outfit?.info.gender & 1 ? [] : [11])] : slotNames.map((_, index) => index);
        if (isKits && !supported.includes(slot)) slot = 8;
        select.replaceChildren(...[...(!isKits ? [option("All slots", -1)] : []),
            ...supported.map(index => option(slotNames[index], index))]);
        select.value = slot;
    }

    async function loadCatalog(kind) {
        if (catalogs.has(kind)) return;
        const state = { message: "Loading " + assetLabels[kind] + " index…", rows: null };
        catalogs.set(kind, state);
        try {
            const indexCache = await caches.open("rune-studio-catalog-" + engine.archiveId).catch(() => null);
            const entry = new URL("runtime/catalog/" + kind + ".json", location.href);
            const saved = await indexCache?.match(entry);
            if (saved) state.rows = await saved.json();
            else {
                const data = await engine.catalog(kind, (done, total) => {
                    state.message = "Indexing cache · " + done + " / " + total + " groups";
                    if (library === kind) el("library-status").textContent = state.message;
                });
                state.rows = data.entries;
                indexCache?.put(entry, Response.json(state.rows)).catch(() => {});
            }
            state.rows = state.rows.map(([id, rawName, value, wear, hasModel]) => {
                const name = kind === "locs" && rawName.includes("_") ? sequenceName(rawName) : rawName;
                return kind === "items"
                    ? { id, name, lower: name.toLowerCase(), slot: value === 18 ? 15 : value, wear, hasModel: Boolean(hasModel) }
                    : { id, name, lower: name.toLowerCase(), clips: value ?? 0, hasModel: true };
            });
        } catch (error) {
            catalogs.delete(kind);
            if (library === kind) el("library-status").textContent = errorMessage(error);
            return;
        }
        if (library === kind) renderResults();
    }

    async function loadKits() {
        const token = ++kitRequest;
        if (!outfit) return renderResults();
        updateFilter();
        const key = (outfit.info.gender & 1) + ":" + slot;
        if (kitCache.has(key)) return renderResults();
        el("library-status").textContent = "Loading body kits…";
        el("results").replaceChildren();
        try {
            const rows = await engine.kitsFor(slot, outfit.info.gender);
            kitCache.set(key, rows.map(row => ({ ...row, lower: row.name.toLowerCase() })));
            if (token === kitRequest && library === "kits") renderResults();
        } catch (error) {
            if (token === kitRequest && library === "kits") el("library-status").textContent = errorMessage(error);
        }
    }

    function setLibrary(next, requestedSlot = slot) {
        if (next !== library) el("search").value = "";
        library = next;
        slot = requestedSlot;
        pageSize = 40;
        for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.library === library));
        el("search").placeholder = {
            items: "Item name or ID", kits: "Body kit ID", npcs: "NPC name or ID", locs: "Object name or ID",
            models: "Raw model ID", favorites: "Search favorites", map: "Find objects in this area"
        }[library];
        el("filter-field").hidden = !["items", "kits"].includes(library);
        el("view-id").hidden = library !== "models";
        el("variant-tools").hidden = !rankedLibraries.includes(library);
        el("map-form").hidden = library !== "map";
        updateFilter();
        if (library === "kits") loadKits();
        if (["items", ...rankedLibraries].includes(library)) loadCatalog(library);
        renderResults();
        if (outfit) renderSlots();
    }

    function rank(row, query) {
        if (row.lower === query) return 0;
        return row.lower.startsWith(query) ? 1 : 2;
    }

    function canWear(row, target) {
        const genderMask = (outfit?.info.gender & 1) ? 2 : 1;
        // The public appearance can put an aura in the effect slot.
        const matchesSlot = row.slot === target || (row.slot === 14 && target === 12);
        return Boolean(slotNames[target] && matchesSlot && (row.wear & genderMask));
    }

    function readFavorites() {
        try {
            const saved = JSON.parse(localStorage.getItem(favoriteKey)) ?? [];
            return new Map(saved.filter(row => assetLabels[row.kind] && Number.isInteger(row.id) && typeof row.name === "string")
                .map(row => [row.kind + ":" + row.id, row]));
        } catch { return new Map(); }
    }

    function toggleFavorite(kind, row) {
        const key = kind + ":" + row.id;
        if (!favorites.delete(key)) favorites.set(key, { ...row, kind });
        try { localStorage.setItem(favoriteKey, JSON.stringify([...favorites.values()])); }
        catch (error) { console.warn(error); }
        renderResults();
        syncFavoriteControl();
        return favorites.has(key);
    }

    function syncFavoriteControl() {
        const ref = displayed?.reference;
        const control = el("favorite-model");
        const saved = Boolean(ref && favorites.has(ref.kind + ":" + ref.id));
        control.hidden = !ref;
        control.disabled = busy;
        control.textContent = saved ? "★ Favorited" : "☆ Favorite";
        control.setAttribute("aria-pressed", String(saved));
    }

    function compareAssets(kind, query) {
        const mostAnimations = el("sort-assets").value === "animations";
        return (a, b) => rank(a, query) - rank(b, query) ||
            Number(favorites.has(kind + ":" + b.id)) - Number(favorites.has(kind + ":" + a.id)) ||
            (mostAnimations ? b.clips - a.clips : 0) || a.name.localeCompare(b.name) || a.id - b.id;
    }

    function groupVariants(rows) {
        const distinct = new Map();
        for (const row of rows) {
            const existing = distinct.get(row.lower);
            if (existing) existing.variants += 1;
            else distinct.set(row.lower, { ...row, variants: 1 });
        }
        return [...distinct.values()];
    }

    function renderResults() {
        const container = el("results");
        el("search-form").hidden = library === "map" && !lastMap;
        if (library === "models") {
            container.replaceChildren();
            el("more").hidden = true;
            el("library-status").textContent = "Enter a raw cache model ID to preview it.";
            return;
        }
        const query = el("search").value.trim().toLowerCase().replaceAll("_", " ");
        const kitKey = outfit ? (outfit.info.gender & 1) + ":" + slot : "";
        const state = catalogs.get(library);
        const localRows = library === "favorites" ? [...favorites.values()] : lastMap?.objects;
        const rows = library === "kits" ? kitCache.get(kitKey)
            : ["favorites", "map"].includes(library) ? localRows : state?.rows;
        if (!rows) {
            container.replaceChildren();
            el("more").hidden = true;
            const messages = {
                kits: outfit ? "Loading body kits…" : "Load a character to browse compatible body kits.",
                map: "Load a map area to browse the scenery placed there."
            };
            el("library-status").textContent = messages[library] ?? state?.message ??
                "Type an ID or reselect this tab to retry the index.";
            return;
        }

        let matches = library === "items" && slot >= 0 ? rows.filter(row => canWear(row, slot)) : rows;
        if (query) {
            matches = numeric.test(query)
                ? matches.filter(row => row.id === Number(query))
                : matches.filter(row => query.split(/\s+/).every(word => row.lower.includes(word)));
            if (["items", "kits"].includes(library)) {
                matches.sort((a, b) => rank(a, query) - rank(b, query) || a.name.localeCompare(b.name) ||
                    Number(canWear(b, b.slot)) - Number(canWear(a, a.slot)));
            }
        } else if (library === "items" && slot === -1) {
            const suggestions = featured.flatMap(name => {
                const match = matches.find(row => row.name === name && row.wear && row.hasModel);
                return match ? [match] : [];
            });
            matches = [...suggestions, ...matches.filter(row => !suggestions.includes(row))];
        }
        if (rankedLibraries.includes(library)) {
            matches = matches.slice().sort(compareAssets(library, query));
            if (!numeric.test(query) && !el("all-variants").checked) matches = groupVariants(matches);
        }

        el("library-status").textContent = matches.length
            ? matches.length.toLocaleString() + (matches.length === 1 ? " result" : " results")
            : library === "favorites" && !query ? "Star an item, NPC or object to save its exact ID here."
                : "No matches in this view.";
        el("more").hidden = matches.length <= pageSize;
        container.replaceChildren(...matches.slice(0, pageSize).map(resultRow));
        syncControls();
    }

    function resultRow(row) {
        const kind = row.kind || library;
        const li = document.createElement("li");
        li.className = "result";
        const name = document.createElement("span");
        name.textContent = row.name;
        const details = document.createElement("small");
        const description = ["ID " + row.id];
        if (library === "favorites") description.push(assetLabels[kind]);
        if (row.slot >= 0) description.push(slotNames[row.slot] ?? "Equipment");
        if (row.clips != null) description.push(row.clips + (row.clips === 1 ? " linked clip" : " linked clips"));
        if (row.variants > 1) description.push(row.variants + " variants");
        if (row.count != null) description.push(row.count + (row.count === 1 ? " placement" : " placements"));
        details.textContent = description.join(" · ");
        const inspectable = kind !== "kits" && row.hasModel;
        if (inspectable) {
            const peek = button("", "result-name", () => previewAsset(kind, row.id, row), "Preview " + row.name + " (" + row.id + ")");
            peek.dataset.modelAction = "preview";
            peek.append(name, details);
            li.append(peek);
        } else {
            const label = document.createElement("div");
            label.className = "result-name";
            label.append(name, details);
            li.append(label);
        }
        const target = library === "items" && slot >= 0 ? slot : row.slot;
        if (outfit && (kind === "kits" || (kind === "items" && canWear(row, target)))) {
            const type = kind === "kits" ? "kit" : "item";
            const current = outfit.info.avatar.slots[target]?.slot;
            if (current?.type === type && current.id === row.id) {
                const equipped = document.createElement("small");
                equipped.textContent = "Equipped";
                li.append(equipped);
            } else {
                const action = current ? "Swap" : kind === "kits" ? "Apply" : "Equip";
                const equip = button(action, "equip", () => updateOutfit(target, { id: row.id, type }, row.name),
                    action + " " + row.name + " (" + row.id + ")");
                equip.dataset.modelAction = "equip";
                li.append(equip);
            }
        }
        if (inspectable) {
            const ref = kind + ":" + row.id;
            const saved = favorites.has(ref);
            const star = button(saved ? "★" : "☆", "favorite-star", () => {
                toggleFavorite(kind, row);
                (document.querySelector('[data-favorite-ref="' + ref + '"]') || el("search")).focus();
            }, (saved ? "Remove favorite " : "Favorite ") + row.name + " (" + row.id + ")");
            star.setAttribute("aria-pressed", String(saved));
            star.title = saved ? "Remove favorite" : "Save favorite";
            star.dataset.favoriteRef = ref;
            li.append(star);
        }
        return li;
    }

    function renderSlots() {
        const entries = outfit.info.avatar.slots;
        el("slots").replaceChildren(...entries.map((entry, index) => {
            const li = document.createElement("li");
            li.className = "slot";
            const isKit = entry.slot ? entry.slot.type === "kit" : [6, 8, 11].includes(index) ||
                (library === "kits" && [4, 7, 9, 10].includes(index));
            const name = entry.slot?.type === "kit" ? "Body kit " + entry.slot.id : entry.slot?.name;
            const browse = () => {
                el("search").value = "";
                setLibrary(isKit ? "kits" : "items", index);
                el("results").scrollTop = 0;
                el("search").focus();
            };
            const filter = button("", "slot-main", browse, "Browse " + slotNames[index]);
            filter.setAttribute("aria-pressed", String(index === slot && ["kits", "items"].includes(library)));
            const label = document.createElement("span");
            label.textContent = slotNames[index];
            const equipment = document.createElement("strong");
            equipment.textContent = name || "Empty";
            filter.append(label, equipment);
            const coveringItem = outfit.coveredSlots?.get(index);
            const fitNote = index === 8 ? outfit.hairFitNote : undefined;
            if (coveringItem || fitNote) {
                const note = document.createElement("span");
                note.textContent = coveringItem ? "Covered by " + coveringItem : fitNote;
                filter.append(note);
            }
            li.append(filter);
            if (entry.slot) {
                li.append(
                    button("Swap", "swap", browse, "Swap " + slotNames[index]),
                    button("×", "clear", () => updateOutfit(index, null, name), "Remove " + name)
                );
            }
            return li;
        }));
    }

    function renderOutfit() {
        renderSlots();
        el("hair-fit-field").hidden = !outfit.canAdjustHair;
        el("hair-fit").value = outfit.hairFit;
        el("palette").hidden = false;
        el("colors").replaceChildren(...colorFields.map(([name, key, group]) => {
            const palette = outfit.info.kitcolors[group];
            const current = outfit.info.avatar[key];
            const field = document.createElement("label");
            field.className = "field";
            field.append(name);
            const cell = document.createElement("span");
            cell.className = "color-cell";
            const swatch = document.createElement("span");
            swatch.className = "color-chip";
            if (palette[current] != null) swatch.style.backgroundColor = engine.colorCss(palette[current]);
            const input = document.createElement("select");
            input.setAttribute("aria-label", name + " color");
            if (palette[current] == null) input.append(option("Current", current));
            for (const id of Object.keys(palette).sort((a, b) => Number(a) - Number(b))) {
                const choice = option("Color " + id, id);
                choice.style.backgroundColor = engine.colorCss(palette[id]);
                const rgb = engine.colorCss(palette[id]).match(/\d+/g).map(Number);
                choice.style.color = (rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > 143) ? "#171a18" : "#fff";
                input.append(choice);
            }
            input.value = current;
            input.addEventListener("change", () => {
                const selection = Number(input.value);
                run("Updating " + name.toLowerCase() + " color…", async () => {
                    const data = await engine.editPlayer(outfit, { colors: { [key]: selection } });
                    await showOutfit(data, outfitAnimation, shownKind !== "character");
                    showStatus(name + " color updated.");
                }, () => { input.value = current; });
            });
            cell.append(swatch, input);
            field.append(cell);
            return field;
        }));
        renderResults();
    }

    function updateOutfit(index, item, name) {
        const previous = outfit.info.avatar.slots[index].slot;
        const replacing = item && previous;
        const verb = replacing ? "Swapping in " : item ? "Equipping " : "Removing ";
        return run(verb + name + "…", async () => {
            const updated = await engine.editPlayer(outfit, { slot: index, item });
            const next = updated.info.avatar.slots[index].slot;
            const kitRestored = !item && previous?.type === "item" && next?.type === "kit";
            if (item && (next?.id !== item.id || next.type !== item.type) || !item && next && !kitRestored) {
                throw new Error(name + " could not be applied to " + slotNames[index].toLowerCase() + ".");
            }
            await showOutfit(updated, outfitAnimation, shownKind !== "character");
            showStatus(name + (replacing ? " swapped in." : item ? " equipped." : " removed."));
        });
    }

    function previewAsset(kind, id, row) {
        return run("Loading asset " + id + "…", async () => {
            const data = await engine.asset(kind, id);
            if (row?.name && kind === "locs") data.name = row.name;
            const reference = row || { id, name: data.name, lower: data.name.toLowerCase(), hasModel: true };
            data.reference = { ...reference, kind };
            await show(data, kind, -1, true);
            showStatus(data.name + " is ready to export.");
        });
    }

    function mapOptions() {
        const x = Number(el("map-x").value);
        const z = Number(el("map-z").value);
        const place = places[el("map-preset").value];
        return {
            x, z, size: Number(el("map-size").value), level: Number(el("map-level").value),
            scenery: el("map-scenery").checked, name: place?.[0] ?? (mapLocationName || "Map " + x + ", " + z)
        };
    }

    function setMapLocation({ x, y, level, name }) {
        el("map-x").value = x;
        el("map-z").value = y;
        el("map-level").value = level;
        el("map-preset").value = "custom";
        mapLocationName = name;
        mapLocationChosen = true;
        mapGrid();
    }

    function loadMap(options) {
        return run("Loading terrain and scenery for " + options.name + "…", async () => {
            const map = await engine.loadMap(options);
            await show(map, "map", -1, true);
            lastMap = {
                options,
                objects: map.objects.map(row => {
                    const name = row.name.includes("_") ? sequenceName(row.name) : row.name;
                    return { ...row, name, lower: name.toLowerCase(), kind: "locs", hasModel: true };
                })
            };
            el("map-grid-details").open = false;
            if (library !== "map") setLibrary("map");
            else renderResults();
            showStatus(options.name + " is ready to export.");
        });
    }

    async function mapGrid() {
        if (!el("map-grid-details").open) return;
        const request = ++gridRequest;
        const { x, z } = mapOptions();
        const east = Math.floor(x / 64);
        const north = Math.floor(z / 64);
        try {
            const cells = await engine.mapTiles(east, north);
            if (request !== gridRequest) return;
            el("map-grid").replaceChildren(...cells.map(cell => {
                const label = "Map square " + cell.x + ", " + cell.z;
                const tile = button(cell.present ? "■" : "·", "map-square", () => {
                    el("map-x").value = cell.x * 64 + 32;
                    el("map-z").value = cell.z * 64 + 32;
                    el("map-preset").value = "custom";
                    mapLocationName = "";
                    mapLocationChosen = true;
                    el("map-grid-details").open = false;
                    el("load-map").focus();
                }, label);
                tile.title = label;
                tile.disabled = !cell.present;
                if (cell.x === east && cell.z === north) tile.setAttribute("aria-current", "true");
                return tile;
            }));
        } catch (error) {
            if (request === gridRequest) el("map-grid").textContent = errorMessage(error);
        }
    }

    function addSequence(data, id, name) {
        if (Object.values(data.anims).includes(id)) return data;
        return { ...data, anims: { ...data.anims, ["sequence_" + id]: id },
            sequences: { ...data.sequences, [id]: name || "Sequence " + id } };
    }

    function readBaseKits(kits) {
        if (!kits || typeof kits !== "object") return;
        return Object.fromEntries(Object.entries(kits).filter(([slot, id]) =>
            /^(?:[46789]|1[01])$/.test(slot) && (id === null || Number.isInteger(id) && id >= 0 && id < 0x3f00)));
    }

    async function showSavedOutfit(saved) {
        let data = await engine.player(saved.appearance, "saved", saved.name, saved.hairFit);
        data.baseKits = readBaseKits(saved.baseKits);
        if (typeof saved.otherBody?.appearance === "string" && saved.otherBody.appearance.length <= 2000) {
            data.otherBody = { appearance: saved.otherBody.appearance, baseKits: readBaseKits(saved.otherBody.baseKits) };
        }
        if (typeof saved.sequence === "string" && Number.isInteger(saved.animation) && saved.animation >= 0) {
            data = addSequence(data, saved.animation, saved.sequence.slice(0, 150));
        }
        await showOutfit(data, saved.animation);
    }

    function sequencePreviewStatus(message, error = false) {
        const status = el("sequence-preview");
        status.textContent = message;
        status.classList.toggle("error", error);
    }

    function readAnimationFavorites() {
        const saved = new Map();
        try {
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(animationFavoritePrefix)) continue;
                const id = key.slice(animationFavoritePrefix.length);
                const name = localStorage.getItem(key);
                if (numeric.test(id) && name) saved.set(Number(id), name);
            }
        } catch (error) { console.warn(error); }
        return saved;
    }

    function showingAnimationFavorites() {
        return el("favorite-sequences").getAttribute("aria-pressed") === "true";
    }

    function setAnimationFavoriteView(showFavorites) {
        const search = el("sequence-search");
        if (showFavorites) sequenceSearchBeforeFavorites = search.value;
        search.value = showFavorites ? "" : sequenceSearchBeforeFavorites;
        search.placeholder = showFavorites ? "Search saved animations" : "Attack, walk, or a sequence ID";
        el("favorite-sequences").setAttribute("aria-pressed", String(showFavorites));
        el("related-sequence-filter").hidden = showFavorites;
        renderSequences();
    }

    function refreshAnimationStars() {
        for (const star of el("animation-dialog").querySelectorAll("[data-animation-favorite-id]")) {
            const id = Number(star.dataset.animationFavoriteId);
            const name = star.dataset.animationFavoriteName;
            const saved = animationFavorites.has(id);
            const playing = star.id === "favorite-playing-sequence";
            const label = (saved ? "Remove favorite " : "Favorite ") + (playing ? "playing animation " : "animation ") +
                name + " (" + id + ")";
            star.textContent = saved ? "★" : "☆";
            star.title = label;
            star.setAttribute("aria-label", label);
            star.setAttribute("aria-pressed", String(saved));
        }
    }

    function toggleAnimationFavorite(star) {
        const id = Number(star.dataset.animationFavoriteId);
        const key = animationFavoritePrefix + id;
        const removed = animationFavorites.delete(id);
        if (!removed) animationFavorites.set(id, star.dataset.animationFavoriteName);
        try {
            if (removed) localStorage.removeItem(key);
            else localStorage.setItem(key, animationFavorites.get(id));
        } catch (error) { console.warn(error); }
        if (showingAnimationFavorites()) {
            const focusedRow = document.activeElement === star && el("sequence-results").contains(star);
            renderSequences();
            if (focusedRow) (el("sequence-results").querySelector(".favorite-star") || el("favorite-sequences")).focus();
        } else refreshAnimationStars();
    }

    function refreshSequenceSelection() {
        for (const row of el("sequence-results").querySelectorAll("[data-sequence-id]")) {
            row.setAttribute("aria-pressed", String(Number(row.dataset.sequenceId) === currentAnimation));
        }
        const selected = el("animation").selectedOptions[0];
        const star = el("favorite-playing-sequence");
        star.hidden = currentAnimation < 0;
        if (star.hidden) {
            delete star.dataset.animationFavoriteId;
            delete star.dataset.animationFavoriteName;
        } else {
            star.dataset.animationFavoriteId = currentAnimation;
            star.dataset.animationFavoriteName = animationFavorites.get(currentAnimation) ?? selected.textContent;
        }
        refreshAnimationStars();
        if (!workingSequence) {
            sequencePreviewStatus(currentAnimation < 0 ? "Rest pose" : "Playing " + selected.textContent);
        }
    }

    async function useSequence(id, name) {
        if (busy && !workingSequence) return;
        pendingSequence = { id, name };
        if (workingSequence) {
            sequencePreviewStatus("Queued " + (name || "sequence " + id) + "…");
            return;
        }
        workingSequence = true;
        try {
            await run("Preparing animation…", async () => {
                while (pendingSequence) {
                    const { id: sequence, name: label } = pendingSequence;
                    pendingSequence = undefined;
                    const description = label || "sequence " + sequence;
                    sequencePreviewStatus("Preparing " + description + "…");
                    try {
                        const next = addSequence(displayed, sequence, label);
                        await show(next, shownKind, sequence, false);
                        sequencePreviewStatus("Playing " + description);
                        showStatus("Previewing " + description + ".");
                    } catch (error) {
                        const message = errorMessage(error);
                        sequencePreviewStatus(message, true);
                        showStatus(message, true);
                    }
                }
            }, undefined, false);
        } finally {
            workingSequence = false;
        }
    }

    function renderSequenceList(rows) {
        el("sequence-results").replaceChildren(...rows.map(result => {
            const { id, name } = result;
            const item = document.createElement("li");
            item.className = "result";
            const preview = button("", "result-name", () => useSequence(id, name), "Preview " + name + " (" + id + ")");
            preview.dataset.sequenceId = id;
            preview.setAttribute("aria-pressed", String(id === currentAnimation));
            const title = document.createElement("span");
            title.textContent = name;
            const details = document.createElement("small");
            details.textContent = "Sequence " + id + (result.linked ? " · Linked to model" : result.effect
                ? " · Effects sequence" : result.family ? " · Same animation family" : result.match ? " · Name match" : "");
            preview.append(title, details);
            const star = button("☆", "favorite-star", () => toggleAnimationFavorite(star));
            star.dataset.animationFavoriteId = id;
            star.dataset.animationFavoriteName = name;
            item.append(preview, star);
            return item;
        }));
        refreshAnimationStars();
    }

    async function renderSequences() {
        const request = ++sequenceRequest;
        const query = el("sequence-search").value.trim();
        const list = el("sequence-results");
        const status = el("sequence-status");
        const byId = numeric.test(query);
        const favoritesOnly = showingAnimationFavorites();
        el("sequence-submit").disabled = !byId || (favoritesOnly && !animationFavorites.has(Number(query)));
        list.replaceChildren();
        if (favoritesOnly) {
            const words = query.toLowerCase().split(/\s+/).filter(Boolean);
            const rows = [...animationFavorites]
                .filter(([id, name]) => byId ? id === Number(query) : words.every(word => name.toLowerCase().includes(word)))
                .map(([id, name]) => ({ id, name }))
                .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
            status.textContent = rows.length ? rows.length + (rows.length === 1 ? " favorite" : " favorites")
                : query ? "No matching favorites." : "Star an animation to save it here.";
            renderSequenceList(rows);
            return;
        }
        if (byId) {
            status.textContent = "Preview sequence " + query + " on the current model.";
            return;
        }
        status.textContent = "Searching cache sequences…";
        try {
            const names = await engine.findAnimations(displayed, shownKind, query, el("related-sequences").checked);
            if (request !== sequenceRequest) return;
            status.textContent = names.length
                ? (names.length > 60 ? "Showing 60 of " : "") + names.length.toLocaleString() +
                    (names.length === 1 ? " match" : " matches")
                : "No matching sequences. Try a sequence ID or turn off the related filter.";
            renderSequenceList(names.slice(0, 60).map(result => ({ ...result, name: sequenceName(result.name) })));
        } catch (error) {
            if (request === sequenceRequest) status.textContent = errorMessage(error);
        }
    }

    function moveAnimationPicker(x, y) {
        const picker = el("animation-dialog");
        const bounds = picker.getBoundingClientRect();
        const margin = 8;
        const clamp = (value, limit) => Math.max(margin, Math.min(value, limit - margin));
        picker.style.left = clamp(x, window.innerWidth - bounds.width) + "px";
        picker.style.top = clamp(y, window.innerHeight - bounds.height) + "px";
    }

    function fitAnimationPicker() {
        const picker = el("animation-dialog");
        if (!picker.open) return;
        const bounds = picker.getBoundingClientRect();
        moveAnimationPicker(bounds.left, bounds.top);
    }

    function wireAnimationPicker() {
        const picker = el("animation-dialog");
        const trigger = el("find-animation");
        const titlebar = el("animation-titlebar");
        let drag;

        trigger.addEventListener("click", () => {
            if (!picker.open) {
                const firstOpen = !picker.style.left;
                if (firstOpen) el("related-sequences").checked = shownKind !== "models";
                picker.show();
                trigger.setAttribute("aria-expanded", "true");
                if (firstOpen) {
                    const stage = document.querySelector(".studio").getBoundingClientRect();
                    const desktop = window.innerWidth > 800;
                    const x = desktop ? window.innerWidth - picker.offsetWidth - 15 : 8;
                    const y = desktop ? stage.top : window.innerHeight - picker.offsetHeight - 8;
                    moveAnimationPicker(x, y);
                } else fitAnimationPicker();
                refreshSequenceSelection();
                renderSequences();
            }
            el("sequence-search").focus({ preventScroll: true });
        });
        el("close-animation").addEventListener("click", () => picker.close());
        picker.addEventListener("close", () => trigger.setAttribute("aria-expanded", "false"));
        el("favorite-sequences").addEventListener("click", () => setAnimationFavoriteView(!showingAnimationFavorites()));
        el("favorite-playing-sequence").addEventListener("click", event => toggleAnimationFavorite(event.currentTarget));
        window.addEventListener("storage", event => {
            if (!event.key?.startsWith(animationFavoritePrefix)) return;
            const id = Number(event.key.slice(animationFavoritePrefix.length));
            if (event.newValue) animationFavorites.set(id, event.newValue);
            else animationFavorites.delete(id);
            if (!picker.open) return;
            if (showingAnimationFavorites()) renderSequences();
            else refreshAnimationStars();
        });
        picker.addEventListener("keydown", event => {
            if (event.key === "Escape") picker.close();
        });

        titlebar.addEventListener("pointerdown", event => {
            if (drag || event.button !== 0 || event.target.closest("#close-animation")) return;
            const bounds = picker.getBoundingClientRect();
            drag = { id: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top };
            titlebar.setPointerCapture(event.pointerId);
            event.preventDefault();
        });
        titlebar.addEventListener("pointermove", event => {
            if (drag?.id === event.pointerId) moveAnimationPicker(event.clientX - drag.x, event.clientY - drag.y);
        });
        titlebar.addEventListener("lostpointercapture", () => { drag = undefined; });
        el("move-animation").addEventListener("keydown", event => {
            const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
            if (!direction) return;
            event.preventDefault();
            const bounds = picker.getBoundingClientRect();
            const step = event.shiftKey ? 48 : 16;
            moveAnimationPicker(bounds.left + direction[0] * step, bounds.top + direction[1] * step);
        });
        window.addEventListener("resize", fitAnimationPicker);
        new ResizeObserver(fitAnimationPicker).observe(picker);
    }

    function safeName(name) {
        return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/[ .]+$/g, "").slice(0, 90) || "Rune asset";
    }

    function download(blob, name) {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = name;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }

    function exportName(ext) {
        const sequence = displayed.sequences?.[currentAnimation];
        return safeName(displayed.name + (sequence ? " - " + sequence : "")) + "." + ext;
    }

    function exportGlb() {
        const name = exportName("glb");
        let handlePromise;
        if ("showSaveFilePicker" in window) {
            handlePromise = window.showSaveFilePicker({
                suggestedName: name, id: "rune-studio-export",
                types: [{ description: "glTF Binary", accept: { "application/octet-stream": [".glb"] } }]
            }).catch(error => {
                if (error.name === "AbortError") return null;
                if (error.name === "SecurityError" || error.name === "NotAllowedError") return undefined;
                throw error;
            });
        }
        const message = shownKind === "map" ? "Baking terrain textures…" : "Preparing the GLB…";
        return run(message, async () => {
            const handle = await handlePromise;
            if (handle === null) return showStatus("Export canceled.");
            const glb = await viewport.exportGlb(currentAnimation);
            const blob = new Blob([glb], { type: "model/gltf-binary" });
            if (handle) {
                const writer = await handle.createWritable();
                try { await writer.write(blob); await writer.close(); }
                catch (error) { await writer.abort().catch(() => {}); throw error; }
            } else download(blob, name);
            showStatus("Exported " + name + ".");
        });
    }

    function exportBlender() {
        const name = exportName("blend");
        const message = shownKind === "map" ? "Baking terrain textures…" : "Preparing the Blender project…";
        return run(message, async () => {
            const glb = await viewport.exportGlb(currentAnimation);
            el("loading-text").textContent = "Converting the model. Choose a save location when prompted.";
            showStatus("Converting the model. Choose a save location when prompted.");
            const response = await fetch("/api/blend?" + new URLSearchParams({ name }), {
                method: "POST", body: glb,
                headers: { "Content-Type": "application/octet-stream", "X-Rune-Studio": "1" }
            });
            if (!response.ok) throw new Error(await response.text());
            if (response.status === 204) return showStatus("Export canceled.");
            if (response.status === 201) return showStatus("Blender project saved.");
            const blob = await response.blob();
            download(blob, name);
            showStatus("Downloaded " + name + ".");
        });
    }

    async function fetchPlayerByName(name) {
        const response = await fetch("/api/appearance?name=" + encodeURIComponent(name));
        const result = await response.text();
        if (!response.ok) throw new Error(result);
        return engine.player(result, "public", name);
    }

    async function importPlayer(event) {
        event.preventDefault();
        const code = el("player-code").value.trim();
        const name = el("player-name").value.trim();
        const error = el("player-error");
        error.textContent = "";
        if (!name && !code) { error.textContent = "Enter a player name or paste an appearance code."; return; }
        const submit = event.target.querySelector("button[type=submit]");
        submit.disabled = true;
        try {
            await run("Loading appearance…", async () => {
                let data;
                if (code) {
                    try { data = await engine.player(code, "saved", name || "Imported outfit"); }
                    catch { data = await engine.player(code, "public", name || "Imported outfit"); }
                } else {
                    data = await fetchPlayerByName(name);
                }
                await showOutfit(data);
                el("preset").value = "";
                el("player-dialog").close();
                el("player-form").reset();
                if (library === "kits") loadKits();
                showStatus(data.name + " is ready to edit.");
            }, message => { error.textContent = message; });
        } finally { submit.disabled = false; }
    }

    function wire() {
        for (const tab of tabs) tab.addEventListener("click", () => setLibrary(tab.dataset.library));
        el("slot-filter").addEventListener("change", event => setSlotFilter(Number(event.target.value)));
        el("search").addEventListener("input", () => { pageSize = 40; renderResults(); });
        el("search-form").addEventListener("submit", event => {
            event.preventDefault();
            const query = el("search").value.trim();
            if (!numeric.test(query)) return;
            const id = Number(query);
            if (library === "map") {
                const object = lastMap?.objects.find(row => row.id === id);
                if (object) previewAsset("locs", id, object);
            } else if (["models", "npcs", "items", "locs"].includes(library)) {
                previewAsset(library, id, catalogs.get(library)?.rows?.find(row => row.id === id));
            }
        });
        el("more").addEventListener("click", () => { pageSize += 40; renderResults(); });
        for (const id of ["sort-assets", "all-variants"]) el(id).addEventListener("change", () => { pageSize = 40; renderResults(); });
        el("favorite-model").addEventListener("click", () => {
            const ref = displayed.reference;
            const saved = toggleFavorite(ref.kind, ref);
            showStatus(displayed.name + (saved ? " added to favorites." : " removed from favorites."));
        });
        const locator = createMapLocator({
            async available({ x, y }) {
                const east = Math.floor(x / 64);
                const north = Math.floor(y / 64);
                const cells = await engine.mapTiles(east, north);
                return cells.some(cell => cell.x === east && cell.z === north && cell.present);
            },
            useLocation(location) {
                setMapLocation(location);
                el("load-map").focus();
            }
        });
        const bossSelect = el("boss-arena");
        const arenasByName = new Map(bossArenas.map(arena => [arena.boss, arena]));
        for (const arena of arenasByName.values()) {
            const unavailable = arena.x === undefined || arena.type === "Boss location";
            const label = unavailable ? arena.boss + " (arena coordinates unavailable)" : arena.name;
            const option = new Option(label, arena.boss);
            option.disabled = unavailable;
            bossSelect.add(option);
        }
        bossSelect.addEventListener("change", () => {
            const arena = arenasByName.get(bossSelect.value);
            bossSelect.value = "";
            if (arena?.x === undefined || arena.type === "Boss location" || busy) return;
            if (arena.size) el("map-size").value = arena.size;
            setMapLocation(arena);
            loadMap(mapOptions());
        });
        el("find-map-location").addEventListener("click", () => {
            if (!el("map-x").reportValidity() || !el("map-z").reportValidity()) return;
            const { x, z, level, name } = mapOptions();
            locator.open({ x, y: z, level: mapLocationChosen ? level : 0, name });
        });
        el("map-form").addEventListener("submit", event => { event.preventDefault(); loadMap(mapOptions()); });
        el("map-grid-details").addEventListener("toggle", mapGrid);
        el("map-preset").addEventListener("change", event => {
            mapLocationName = "";
            const place = places[event.target.value];
            if (!place) return;
            el("map-x").value = place[1];
            el("map-z").value = place[2];
            mapGrid();
        });
        for (const id of ["map-x", "map-z"]) el(id).addEventListener("change", () => {
            el("map-preset").value = "custom";
            mapLocationName = "";
            mapLocationChosen = true;
            mapGrid();
        });
        el("map-level").addEventListener("change", () => { mapLocationChosen = true; });
        el("back-to-map").addEventListener("click", () => loadMap(lastMap.options));
        wireAnimationPicker();
        el("sequence-search").addEventListener("input", renderSequences);
        el("related-sequences").addEventListener("change", renderSequences);
        el("attack-sequences").addEventListener("click", () => {
            el("sequence-search").value = "attack";
            renderSequences();
        });
        el("animation-search-form").addEventListener("submit", event => {
            event.preventDefault();
            const query = el("sequence-search").value.trim();
            if (numeric.test(query) && !el("sequence-submit").disabled) {
                const id = Number(query);
                useSequence(id, showingAnimationFavorites() ? animationFavorites.get(id) : undefined);
            }
        });
        el("preset").addEventListener("change", event => {
            const selected = event.target.value;
            event.target.value = "";
            loadPreset(selected);
        });
        el("body-type").addEventListener("change", event => switchBodyType(Number(event.target.value)));
        el("hair-fit").addEventListener("change", event => {
            const hairFit = event.target.value;
            const previous = outfit.hairFit;
            run("Updating hair fit…", async () => {
                const sequence = outfit.sequences?.[outfitAnimation];
                let data = await engine.editPlayer(outfit, { hairFit });
                if (sequence) data = addSequence(data, outfitAnimation, sequence);
                await showOutfit(data, outfitAnimation, shownKind !== "character");
                showStatus("Hair fit updated.");
            }, () => { event.target.value = previous; });
        });
        el("reset-outfit").addEventListener("click", resetOutfit);
        el("undo-reset").addEventListener("click", undoOutfitReset);
        el("import-player").addEventListener("click", () => {
            el("copy-code").disabled = !outfit;
            el("player-error").textContent = "";
            el("player-dialog").showModal();
        });
        el("cancel-player").addEventListener("click", () => el("player-dialog").close());
        el("copy-code").addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(outfit.code); el("player-error").textContent = "Appearance code copied."; }
            catch { el("player-code").value = outfit.code; el("player-code").select(); }
        });
        el("player-form").addEventListener("submit", importPlayer);
        el("save-outfit").addEventListener("click", () => {
            const name = safeName(outfit.name) + ".rune-outfit.json";
            download(new Blob([JSON.stringify(outfitFile(), null, 2)], { type: "application/json" }), name);
            showStatus("Saved " + name + ".");
        });
        el("open-outfit").addEventListener("click", () => el("outfit-file").click());
        el("outfit-file").addEventListener("change", event => {
            const file = event.target.files[0];
            event.target.value = "";
            if (!file) return;
            run("Opening the outfit…", async () => {
                if (file.size > 32_768) throw new Error("Choose a RuneScape 3 Asset Studio by TigerFang outfit file.");
                const saved = validOutfit(JSON.parse(await file.text()));
                await showSavedOutfit(saved);
                if (library === "kits") loadKits();
                showStatus(saved.name + " outfit opened.");
            });
        });
        el("export-glb").addEventListener("click", exportGlb);
        el("export-blend").addEventListener("click", exportBlender);
        el("view-front").addEventListener("click", () => viewport.frame(0, shownKind === "map"));
        el("view-back").addEventListener("click", () => viewport.frame(Math.PI));
        el("frame-view").addEventListener("click", () => viewport.frame());
        el("back-to-outfit").addEventListener("click", () => run("Loading the outfit…", async () => {
            await showOutfit(outfit, outfitAnimation);
            showStatus(outfit.name + " is ready to edit.");
        }));
        el("animation-playback").addEventListener("click", () => {
            animationPaused = !animationPaused;
            viewport.setPlaybackRate(animationPaused ? 0 : Number(el("animation-speed").value));
            showStatus(animationPaused ? "Animation paused." : "Animation resumed.");
            syncControls();
        });
        el("animation-speed").addEventListener("change", event => {
            if (!animationPaused) viewport.setPlaybackRate(Number(event.target.value));
        });
        el("animation").addEventListener("change", event => {
            const selected = Number(event.target.value);
            run("Preparing the animation…", async () => {
                await show(displayed, shownKind, selected, false);
                showStatus(selected === -1 ? "Rest pose selected." : "Previewing " + el("animation").selectedOptions[0].textContent + ".");
            }, () => { el("animation").value = currentAnimation; });
        });
    }

    async function start() {
        try {
            if (!engine) throw new Error("The cache engine could not load. Reopen RuneScape 3 Asset Studio by TigerFang.");
            viewport = engine.makeViewport(el("preview"));
            showcase = createShowcase({
                viewport, run, showStatus, download,
                assetName: () => safeName(displayed.name)
            });
            wire();
            setLibrary("items");
            let saved;
            try {
                const stored = localStorage.getItem(storageKey);
                if (stored) saved = validOutfit(JSON.parse(stored));
                else {
                    const legacy = JSON.parse(localStorage.getItem(legacyStorageKey));
                    if (legacy?.cache === engine.archiveId ||
                        (engine.archiveId === defaultSnapshot.id && legacy?.cache === previousSnapshot.id)) {
                        saved = validOutfit(legacy);
                    }
                }
            } catch { saved = null; }
            if (saved) {
                await run("Restoring your outfit…", async () => {
                    await showSavedOutfit(saved);
                    showStatus(saved.name + " is ready to edit.");
                });
            } else await loadPreset("starter");
        } catch (error) {
            el("loading").hidden = true;
            showStatus(errorMessage(error), true);
        }
    }

    start();
})();
