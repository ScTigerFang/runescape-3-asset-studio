# RuneScape 3 Asset Studio by TigerFang

Build RuneScape 3 outfits, preview animations, explore cached maps, and export models and scenery for Blender. [Open the browser edition](https://studio.the-tigerfang.com/) · [Download for Windows](https://github.com/ScTigerFang/runescape-3-asset-studio/releases/latest)

[Watch the Asset Studio tutorial on YouTube](https://youtu.be/bYea8Y9igO4)

RuneScape 3 Asset Studio is an unofficial fan project by TigerFang, independently maintained without Jagex affiliation or endorsement. RuneScape and its game assets belong to Jagex.

## Download for Windows

1. Download the **Windows x64 ZIP** under Assets on the [latest GitHub release](https://github.com/ScTigerFang/runescape-3-asset-studio/releases/latest).
2. Right-click the ZIP and choose **Extract All**.
3. Open **RuneScape 3 Asset Studio by TigerFang.exe** in the extracted folder. Keep the files in that folder together.

The launcher supports 64-bit Windows 10 or 11 and opens a dedicated Edge or Chrome window when it finds either browser. An internet connection is required to fetch the cache reader and uncached assets. Blender is optional for GLB export and required for direct `.blend` export.

The version and build ID are shown beneath the Studio title. Studio checks for new releases on launch, and **Check for updates** runs a check on demand. To upgrade, extract the new ZIP into its own folder. If the earlier version's local service is still running and the updated app cannot start, restart Windows and open the new executable.

## Use the Studio

- Under **Character outfit → Starting outfit**, choose **Female avatar** or **Male avatar** to start with that body type.

- Choose **Load RS3 player or code** to look up a public photo-booth appearance by display name in the Windows app or paste a saved appearance code in either edition.
- Search equipment by name or ID. Use **Equip** or **Swap** to build an outfit. **Remove all customizations** restores the default body kits and colors. **Undo** restores the previous outfit.
- For the remastered metal armour, search for Rune platebody (45543), Rune full helm (45539), or Bronze platebody (1117). Name search puts wearable variants first when names match. Equipped gear covers the underlying body layers as defined in the cache. Removing armour restores the body kit it replaced.
- Search NPCs and objects. The library groups names and prioritizes variants with more linked animations. Star an exact ID to find it again under **Favorites**.
- Open **Find animation** to search by name or ID, use the **Attack** filter, or star a clip. Drag the picker by its title bar and select a result to preview it in place. Pause to hold a pose or choose a speed from 0.25× to 2×.
- Open **Showcase** to frame a thumbnail, use green screen, or save a transparent PNG. Choose **Record video**, optionally turn the model, then choose **Stop recording** to save. Opaque video uses MP4 or WebM depending on browser support. The Transparent background uses **Record transparent MOV** to save ProRes 4444 with alpha for editors such as DaVinci Resolve. For Windows Media Player playback, record an opaque MP4 with the Studio or Green screen background.
- **Export GLB** saves the current preview and any selected animation. In Blender, open **File → Import → glTF 2.0**. In the Windows app, **Export Blender** prepares a `.blend` file with packed textures and opens the Windows Save dialog. For a custom Blender installation, set `RUNE_STUDIO_BLENDER` to your `blender.exe` path before launching Studio.

Use **Save outfit** and **Open outfit** to transfer an editable outfit between browsers, computers, or cache snapshots. Studio keeps the last outfit for each snapshot. Favorites are kept in the browser profile.

## Choose a RuneScape cache

Studio checks OpenRS2 when it opens and marks the **Cache** button when a newer complete English live RS3 snapshot is available. Open **Cache**, choose a dated snapshot, then select **Use selected cache** to reload Studio. **Check for snapshots** refreshes the list on demand. Choose **Studio default** to return to the tested snapshot. Snapshots marked Preview may need a reader update.

## Community ID reference

Chryonic's community lists cover NPCs, objects, animations, emotes, graphics, and location coordinates. [Browse the ID lists](https://github.com/Chryonic/netty-rsps/tree/master/RuneScape%20Client/data/id%20list)

Enter an NPC or object ID in its matching library tab, or enter an animation ID in **Find animation**. The lists include older RuneScape data. Verify the result against Studio's RS3 cache before using it.

## Find and export a map location

1. Open **Map → Find a map location**. Search for a town, dungeon, or boss arena, or pick a tile on the atlas. Set the floor and check that the tile is available in Studio's cache.
2. Select **Use selected tile**, choose the area size and whether to include scenery, then select **Load map area**.
3. Export the whole area with **Export GLB**, or use the scenery list to select an individual object.

To bring in a location from the game, point the normal camera at the tile, open the desktop developer console with **Alt + grave** (the key left of **1** on most keyboards), and run `getcamerapos`. In Studio, expand **Paste coordinates from the map or game** and paste the `Look:` line. You can also paste `X,Y`, `floor,X,Y`, or a compatible link from the RS3 atlas. [RuneScape Wiki developer console reference](https://runescape.wiki/w/Developer_console#Developer_Coordinates)

Surface areas and static dungeons can be loaded when the map square is present in the archive. If you have an instance's cached source coordinates, paste them as `Source: floor,X,Y` to load the base map square. Exact layouts assembled for a live instance would require a game-client integration. [Jagex World API reference](https://developer.runescape.com/rs/game/world.html#getregionsourceforcoordgrid)

## Build from source

On x64 Windows, install Node.js 24 and run the package script in PowerShell from a checkout.

```powershell
.\scripts\package-windows.ps1
```

The script installs locked build dependencies, bundles the browser libraries, compiles the launcher with the Windows .NET Framework C# compiler, and writes the ZIP and SHA-256 checksum under `artifacts`. For frontend development, run `npm ci --ignore-scripts`, `npm run build`, and `npm start`, then open [the local Studio](http://127.0.0.1:47361/). Set `RUNE_STUDIO_PORT` to use another local port. Run `npm test` to run the standard test suite.

## Source and credits

- Studio's atlas, location search, and coordinate parser are in [`src/map-locator.js`](src/map-locator.js). The [map locator tests](test/map-locator.test.js) cover game console output, cached instance source coordinates, and compatible atlas links.
- The atlas displays Mejrs's RS3 map-square tiles and searches its map labels and label locations. Studio fetches the tiles and labels at runtime. [Mejrs's RS3 atlas](https://mejrs.github.io/rs3.html) · [Tile repository](https://github.com/mejrs/layers_rs3) · [Label repository](https://github.com/mejrs/data_rs3)
- The reader loads and verifies Skillbert's RSMV source at the commit recorded in the upstream manifest. Studio fetches map geometry, scenery, models, and animations from OpenRS2 archive 2779 (build 952.1, December 2, 2026). The Windows package includes Node.js and the bundled dependency notices. [RSMV](https://github.com/skillbert/rsmv) · [Pinned manifest](src/runtime/upstream-tree.json) · [OpenRS2 archive 2779](https://archive.openrs2.org/caches/runescape/2779)
- Transparent video encoding fetches a pinned FFmpeg WebAssembly core at runtime and processes frames locally in the browser. [FFmpeg.wasm source and license](https://github.com/ffmpegwasm/ffmpeg.wasm)
