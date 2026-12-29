"""Zero-dependency Python 3 glTF 2.0 binary (.glb) generator for the 3BHK living room.

Used as a fast prototyping alternative when Blender is not installed.
Produces public/assets/room.glb in right-handed Y-up meters (1 unit = 1 m) with:
- Room interior: 5.0 m wide (X), 4.0 m deep (Z), 2.8 m high (Y), open top
- Exact named nodes/meshes: FLOOR, WALL_BACK, WALL_LEFT, WALL_RIGHT, SOFA, TV_UNIT
- Exact named PBR materials: <OBJECT>_MAT

Run with:
    python tools/generate_room_glb.py
"""

import json
import os
import struct


def srgb_hex_to_linear_rgba(hex_color):
    h = hex_color.lstrip('#')
    vals = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        vals.append(round(lin, 6))
    vals.append(1.0)
    return vals


def cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


class MeshBuilder:
    """Collects outward-facing axis-aligned boxes into a single glTF mesh."""

    def __init__(self, name):
        self.name = name
        self.positions = []
        self.normals = []
        self.indices = []

    def add_quad(self, v0, v1, v2, v3, normal):
        # Verify counter-clockwise winding matches outward normal
        n = cross(sub(v1, v0), sub(v2, v0))
        if dot(n, normal) <= 0:
            raise ValueError(f"Bad winding on {self.name}: got {n}, expected {normal}")
        base = len(self.positions)
        self.positions.extend([v0, v1, v2, v3])
        self.normals.extend([normal, normal, normal, normal])
        self.indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])

    def add_box(self, x0, y0, z0, x1, y1, z1):
        if not (x0 < x1 and y0 < y1 and z0 < z1):
            raise ValueError(f"Invalid box bounds on {self.name}")
        # +Z front
        self.add_quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (0.0, 0.0, 1.0))
        # -Z back
        self.add_quad((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (0.0, 0.0, -1.0))
        # +X right
        self.add_quad((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (1.0, 0.0, 0.0))
        # -X left
        self.add_quad((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), (-1.0, 0.0, 0.0))
        # +Y top
        self.add_quad((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), (0.0, 1.0, 0.0))
        # -Y bottom
        self.add_quad((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (0.0, -1.0, 0.0))

    def bounds(self):
        xs = [p[0] for p in self.positions]
        ys = [p[1] for p in self.positions]
        zs = [p[2] for p in self.positions]
        return [min(xs), min(ys), min(zs)], [max(xs), max(ys), max(zs)]


def build_room_parts():
    W, D, H = 5.0, 4.0, 2.8
    T = 0.12  # wall/floor slab thickness

    # FLOOR (top surface at Y = 0.0)
    floor = MeshBuilder('FLOOR')
    floor.add_box(-W / 2 - T, -T, -D / 2 - T, W / 2 + T, 0.0, D / 2)

    # WALL_BACK (-Z side)
    wall_back = MeshBuilder('WALL_BACK')
    wall_back.add_box(-W / 2 - T, 0.0, -D / 2 - T, W / 2 + T, H, -D / 2)

    # WALL_LEFT (-X side)
    wall_left = MeshBuilder('WALL_LEFT')
    wall_left.add_box(-W / 2 - T, 0.0, -D / 2, -W / 2, H, D / 2)

    # WALL_RIGHT (+X side)
    wall_right = MeshBuilder('WALL_RIGHT')
    wall_right.add_box(W / 2, 0.0, -D / 2, W / 2 + T, H, D / 2)

    # SOFA: overall footprint 2.2 m wide (X: -1.1..1.1) x 0.9 m deep (Z: -1.95..-1.05) x 0.8 m high (Y: 0..0.8)
    sofa = MeshBuilder('SOFA')
    # Base plinth
    sofa.add_box(-1.08, 0.0, -1.93, 1.08, 0.14, -1.07)
    # Backrest frame
    sofa.add_box(-1.10, 0.14, -1.95, 1.10, 0.72, -1.72)
    # Left and right armrests
    sofa.add_box(-1.10, 0.14, -1.95, -0.92, 0.60, -1.05)
    sofa.add_box(0.92, 0.14, -1.95, 1.10, 0.60, -1.05)
    # Three seat cushions
    cw = 1.80 / 3.0
    for i in range(3):
        cx0 = -0.90 + i * cw + 0.015
        cx1 = -0.90 + (i + 1) * cw - 0.015
        sofa.add_box(cx0, 0.14, -1.71, cx1, 0.42, -1.06)
        # Back cushion leaning slightly forward at upper edge
        sofa.add_box(cx0, 0.42, -1.72, cx1, 0.80, -1.56)

    # TV_UNIT: against WALL_LEFT (-X side), media console + wall-mounted panel frame
    tv = MeshBuilder('TV_UNIT')
    # Recessed plinth base
    tv.add_box(-2.46, 0.0, -0.78, -2.14, 0.08, 0.78)
    # Main low console cabinet
    tv.add_box(-2.48, 0.08, -0.85, -2.06, 0.48, 0.85)
    # Subtle drawer/shelf dividers along front face
    tv.add_box(-2.06, 0.12, -0.82, -2.04, 0.44, -0.30)
    tv.add_box(-2.06, 0.12, -0.27, -2.04, 0.44, 0.27)
    tv.add_box(-2.06, 0.12, 0.30, -2.04, 0.44, 0.82)
    # Wall-mounted TV frame above console
    tv.add_box(-2.48, 0.82, -0.68, -2.41, 1.58, 0.68)

    # Default style: Essential
    specs = [
        (floor, 'FLOOR_MAT', '#C9B79C', 0.45, 0.0),
        (wall_back, 'WALL_BACK_MAT', '#F2EFE9', 0.90, 0.0),
        (wall_left, 'WALL_LEFT_MAT', '#F2EFE9', 0.90, 0.0),
        (wall_right, 'WALL_RIGHT_MAT', '#F2EFE9', 0.90, 0.0),
        (sofa, 'SOFA_MAT', '#7A8B99', 0.92, 0.0),
        (tv, 'TV_UNIT_MAT', '#3B3B3B', 0.55, 0.05),
    ]
    return specs


def export_glb(specs, out_path):
    bin_data = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    meshes = []
    nodes = []

    def append_bytes(raw, target):
        # Pad start to 4-byte boundary
        while len(bin_data) % 4 != 0:
            bin_data.append(0)
        offset = len(bin_data)
        bin_data.extend(raw)
        bv_idx = len(buffer_views)
        buffer_views.append({
            'buffer': 0,
            'byteOffset': offset,
            'byteLength': len(raw),
            'target': target,
        })
        return bv_idx

    for idx, (builder, mat_name, hex_color, roughness, metallic) in enumerate(specs):
        # Pack positions (float32 vec3)
        pos_raw = bytearray()
        for p in builder.positions:
            pos_raw.extend(struct.pack('<3f', *p))
        pos_bv = append_bytes(pos_raw, 34962)  # ARRAY_BUFFER
        pmin, pmax = builder.bounds()
        pos_acc = len(accessors)
        accessors.append({
            'bufferView': pos_bv,
            'componentType': 5126,  # FLOAT
            'count': len(builder.positions),
            'type': 'VEC3',
            'min': pmin,
            'max': pmax,
        })

        # Pack normals (float32 vec3)
        norm_raw = bytearray()
        for n in builder.normals:
            norm_raw.extend(struct.pack('<3f', *n))
        norm_bv = append_bytes(norm_raw, 34962)  # ARRAY_BUFFER
        norm_acc = len(accessors)
        accessors.append({
            'bufferView': norm_bv,
            'componentType': 5126,  # FLOAT
            'count': len(builder.normals),
            'type': 'VEC3',
        })

        # Pack indices (uint16 scalar)
        idx_raw = bytearray()
        for i in builder.indices:
            idx_raw.extend(struct.pack('<H', i))
        idx_bv = append_bytes(idx_raw, 34963)  # ELEMENT_ARRAY_BUFFER
        idx_acc = len(accessors)
        accessors.append({
            'bufferView': idx_bv,
            'componentType': 5123,  # UNSIGNED_SHORT
            'count': len(builder.indices),
            'type': 'SCALAR',
            'min': [min(builder.indices)],
            'max': [max(builder.indices)],
        })

        # Material
        materials.append({
            'name': mat_name,
            'pbrMetallicRoughness': {
                'baseColorFactor': srgb_hex_to_linear_rgba(hex_color),
                'metallicFactor': metallic,
                'roughnessFactor': roughness,
            },
        })

        # Mesh
        meshes.append({
            'name': builder.name,
            'primitives': [{
                'attributes': {
                    'POSITION': pos_acc,
                    'NORMAL': norm_acc,
                },
                'indices': idx_acc,
                'material': idx,
            }],
        })

        # Node
        nodes.append({
            'name': builder.name,
            'mesh': idx,
        })

    # Pad BIN chunk to 4-byte alignment
    while len(bin_data) % 4 != 0:
        bin_data.append(0)

    gltf = {
        'asset': {
            'version': '2.0',
            'generator': 'room-preview-mvp/tools/generate_room_glb.py',
        },
        'scene': 0,
        'scenes': [{
            'name': 'LivingRoom3BHK',
            'nodes': list(range(len(nodes))),
        }],
        'nodes': nodes,
        'meshes': meshes,
        'materials': materials,
        'accessors': accessors,
        'bufferViews': buffer_views,
        'buffers': [{
            'byteLength': len(bin_data),
        }],
    }

    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '

    total_length = 12 + 8 + len(json_bytes) + 8 + len(bin_data)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'wb') as f:
        # GLB Header: magic, version, total length
        f.write(struct.pack('<4sII', b'glTF', 2, total_length))
        # JSON chunk
        f.write(struct.pack('<I4s', len(json_bytes), b'JSON'))
        f.write(json_bytes)
        # BIN chunk
        f.write(struct.pack('<I4s', len(bin_data), b'BIN\x00'))
        f.write(bin_data)

    return total_length


if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_file = os.path.join(root, 'public', 'assets', 'room.glb')
    specs = build_room_parts()
    size = export_glb(specs, out_file)
    print(f"Generated {out_file} ({size} bytes / {size / 1024:.1f} KB)")
    for builder, mat_name, *_ in specs:
        pmin, pmax = builder.bounds()
        dims = [round(pmax[i] - pmin[i], 3) for i in range(3)]
        print(f"  - {builder.name} ({mat_name}): size X={dims[0]}m Y={dims[1]}m Z={dims[2]}m, tris={len(builder.indices)//3}")
