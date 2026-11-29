# RuneScape 3 Asset Studio by TigerFang

A portable Windows tool for building RuneScape 3 outfits, previewing characters and animations, and exporting models to Blender.

## Download for Windows

1. Open the [latest GitHub release](https://github.com/ScTigerFang/runescape-3-asset-studio/releases/latest) and download the **Windows x64 ZIP** under Assets.
2. Right-click the ZIP and choose **Extract All**.
3. Open **RuneScape 3 Asset Studio by TigerFang.exe** in the extracted folder. Keep the files in that folder together.

When upgrading from an earlier version, restart Windows before opening the new release so it can start its updated local service.

Use 64-bit Windows 10 or 11 with a WebGL-capable browser. The launcher opens a dedicated Edge or Chrome window when it finds either browser. Node.js is included. An internet connection is required to fetch the reader and uncached assets. Blender is optional for GLB export and required for direct `.blend` export.

## Use the Studio

- Choose **Load RS3 player or code** to load a public appearance by display name or paste a saved appearance code. A public appearance is the player's saved photo-booth snapshot. **Open outfit** and **Save outfit** let you share an editable Studio outfit file.
- Search items by name or ID. Use **Equip** or **Swap** to build an outfit. **Remove all customizations** restores the default body kits and colors. **Undo** restores the previous outfit.
- Search NPCs and objects. The library groups names and prioritizes variants with more linked animations. Star an exact ID to find it again under **Favorites**.
- Pause a playing clip to hold a pose or choose a speed from 0.25× to 2×. Turntable videos use the preview speed.
- Open **Find animation** to search by name or ID, use the **Attack** filter, or star a clip. Drag the picker by its title bar and select a result to preview it in place.
- Open **Map** to load a location or coordinates. Export the whole scene or select an individual object.
- Open **Showcase** to frame a thumbnail, choose green screen or transparent PNG, and record a turntable in MP4 or WebM.
- **Export GLB** saves the current preview and any selected animation for Blender or another glTF editor. **Export Blender** uses your local Blender installation to write a `.blend` file with packed textures. The Windows Save dialog appears after the project is ready. For a custom Blender install, set `RUNE_STUDIO_BLENDER` to your `blender.exe` path before launching the app.

Outfits and favorites are kept in the browser profile used by the Windows app. Use **Save outfit** to transfer an outfit between profiles or computers.

## Build from source

On x64 Windows, install Node.js 24 and use PowerShell. Run the package script from a checkout.

```powershell
.\scripts\package-windows.ps1
```

The script installs locked build dependencies, bundles the browser libraries, compiles the launcher with Windows' .NET Framework C# compiler, and writes the ZIP and its SHA-256 checksum under `artifacts`. For frontend development, run `npm ci --ignore-scripts`, `npm run build`, and `npm start`, then visit `http://127.0.0.1:47361/`. Set `RUNE_STUDIO_PORT` to use another local port.

## Credits

The Studio downloads [Skillbert’s RSMV](https://github.com/skillbert/rsmv) at the pinned commit in `src/runtime/upstream-tree.json` and verifies the source files before building the reader in the browser. Models, animations and catalog data are read from [OpenRS2 archive 2773](https://archive.openrs2.org/caches/runescape/2773). The download includes Node.js and npm runtime libraries with their notices. RuneScape content belongs to Jagex. This is an independent tool by TigerFang.
