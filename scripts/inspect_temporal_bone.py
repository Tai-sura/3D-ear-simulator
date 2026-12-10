"""Inspect BodyParts3D temporal bone STL islands, bounds, and 4-view orientation."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT_DIR = Path(__file__).resolve().parent.parent
STL_PATH = ROOT_DIR / "assets" / "raw" / "bodyparts3d_temporal_bone.stl"
OUT_IMG = ROOT_DIR / "assets" / "renders" / "temporal_raw_inspect.png"


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.stl_import(filepath=str(STL_PATH))
    bpy.context.view_layer.update()

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh imported from {STL_PATH}")

    # Separate loose islands so FJ6478 (right) and FJ6391 (left) become individual objects
    for o in bpy.context.scene.objects:
        o.select_set(False)
    meshes[0].select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.context.view_layer.update()

    islands = sorted([o for o in bpy.context.scene.objects if o.type == "MESH"], key=lambda o: o.name)
    report = []
    for idx, ob in enumerate(islands):
        ob.name = f"Temporal_Island_{idx}"
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        verts = len(bm.verts)
        tris = sum(len(f.verts) - 2 for f in bm.faces)
        bm.free()

        pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        lo = [round(min(p[i] for p in pts), 4) for i in range(3)]
        hi = [round(max(p[i] for p in pts), 4) for i in range(3)]
        cen = [round((lo[i] + hi[i]) * 0.5, 4) for i in range(3)]
        size = [round(hi[i] - lo[i], 4) for i in range(3)]
        report.append({
            "name": ob.name,
            "verts": verts,
            "tris": tris,
            "min": lo,
            "max": hi,
            "center": cen,
            "size": size,
        })

    print("@@TEMPORAL_ISLANDS@@", json.dumps(report, indent=2))

    # Pick likely right-side island (negative X in BodyParts3D/Z-Anatomy LPS/RAS, let's render island 0 & all)
    sys.path.insert(0, r"C:\Users\surat\.gemini\config\skills\blender-asset-qa\scripts")
    import review_shots

    OUT_IMG.parent.mkdir(parents=True, exist_ok=True)
    # Render right-looking island isolated so we can inspect landmarks clearly
    right_cand = min(islands, key=lambda o: min((o.matrix_world @ Vector(c)).x for c in o.bound_box))
    for ob in islands:
        ob.hide_render = (ob != right_cand)
        ob.hide_viewport = (ob != right_cand)

    res = review_shots.run(
        objects=[right_cand.name],
        out=str(OUT_IMG),
        views=["front", "right", "top", "three_quarter"],
        mode="clay",
        res=512,
    )
    print("@@TEMPORAL_SHOT@@", json.dumps({"isolated": right_cand.name, "res": res}))


if __name__ == "__main__":
    main()
