"""Blender headless script to build the 3BHK living room preview model.

Run with:
    blender -b -P tools/make_room.py

Requires Blender to be installed. If Blender is unavailable, use
tools/generate_room_glb.py (zero-dependency Python stdlib GLB generator).
"""

import os
import bpy

# Clear default scene
bpy.ops.wm.read_factory_settings(use_empty=True)

# Metric units: 1 Blender unit = 1 meter
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0


def hex_to_linear_rgba(hex_color):
    h = hex_color.lstrip('#')
    rgb = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        rgb.append(lin)
    return (rgb[0], rgb[1], rgb[2], 1.0)


def make_material(name, hex_color, roughness=0.75):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = hex_to_linear_rgba(hex_color)
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = 0.0
    return mat


def add_box(name, min_corner, max_corner, mat):
    """Add an axis-aligned box in Blender Z-up coordinates (X wide, Y deep, Z high)."""
    x0, y0, z0 = min_corner
    x1, y1, z1 = max_corner
    cx, cy, cz = (x0 + x1) / 2.0, (y0 + y1) / 2.0, (z0 + z1) / 2.0
    sx, sy, sz = (x1 - x0), (y1 - y0), (z1 - z0)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(cx, cy, cz))
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = f"{name}_MESH"
    obj.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    return obj


# Dimensions (interior clear space: 5.0 m wide x 4.0 m deep x 2.8 m high, open top)
W, D, H = 5.0, 4.0, 2.8
T = 0.12  # wall/floor slab thickness

# Essential default colours
floor_mat = make_material('FLOOR_MAT', '#C9B79C', roughness=0.45)
wall_back_mat = make_material('WALL_BACK_MAT', '#F2EFE9', roughness=0.90)
wall_left_mat = make_material('WALL_LEFT_MAT', '#F2EFE9', roughness=0.90)
wall_right_mat = make_material('WALL_RIGHT_MAT', '#F2EFE9', roughness=0.90)
sofa_mat = make_material('SOFA_MAT', '#7A8B99', roughness=0.92)
tv_mat = make_material('TV_UNIT_MAT', '#3B3B3B', roughness=0.55)

# Note: Blender +Y maps to glTF -Z (back wall), Blender +Z maps to glTF +Y (up)
add_box('FLOOR', (-W / 2 - T, -D / 2, -T), (W / 2 + T, D / 2 + T, 0.0), floor_mat)
add_box('WALL_BACK', (-W / 2 - T, D / 2, 0.0), (W / 2 + T, D / 2 + T, H), wall_back_mat)
add_box('WALL_LEFT', (-W / 2 - T, -D / 2, 0.0), (-W / 2, D / 2, H), wall_left_mat)
add_box('WALL_RIGHT', (W / 2, -D / 2, 0.0), (W / 2 + T, D / 2, H), wall_right_mat)

# SOFA: 2.2 m wide x 0.9 m deep x 0.8 m high against WALL_BACK
add_box('SOFA', (-1.1, D / 2 - 0.95, 0.0), (1.1, D / 2 - 0.05, 0.8), sofa_mat)

# TV_UNIT: against WALL_LEFT
add_box('TV_UNIT', (-W / 2 + 0.02, -0.85, 0.0), (-W / 2 + 0.42, 0.85, 0.50), tv_mat)

out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'assets')
os.makedirs(out_dir, exist_ok=True)
out_path = os.path.join(out_dir, 'room.glb')

bpy.ops.export_scene.gltf(
    filepath=out_path,
    export_format='GLB',
    export_apply=True,
    export_yup=True,
)
print(f"Exported {out_path} ({os.path.getsize(out_path)} bytes)")
