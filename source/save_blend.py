import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

source, output = map(Path, sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if not meshes:
    raise RuntimeError("The GLB did not contain a mesh.")

bpy.ops.file.pack_all()
scene = bpy.context.scene
is_map = any(obj.name.startswith("mapsquare ") for obj in scene.objects)
view_rotation = (
    Quaternion((0, 0, 1), 0.45) @ Quaternion((1, 0, 0), 0.85)
    if is_map else Quaternion((1, 0, 0), 1.38)
)
corners = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
minimum = Vector(tuple(min(corner[axis] for corner in corners) for axis in range(3)))
maximum = Vector(tuple(max(corner[axis] for corner in corners) for axis in range(3)))
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            view = area.spaces.active
            view.shading.type = "MATERIAL"
            view.region_3d.view_location = (minimum + maximum) / 2
            view.region_3d.view_rotation = view_rotation
            view.region_3d.view_distance = max((maximum - minimum).length * 1.35, 0.25)

scene.frame_end = max(24, round(max((action.frame_range[1] for action in bpy.data.actions), default=24)))
scene.frame_set(scene.frame_start)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=is_map)
