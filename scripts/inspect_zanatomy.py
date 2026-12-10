"""Inspect every mesh, bounding box, and orientation inside assets/raw/zanatomy_ear.glb."""

from __future__ import annotations

import json
from pathlib import Path

import bpy
from mathutils import Vector

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_GLB = ROOT_DIR / "assets" / "raw" / "zanatomy_ear.glb"
OUT_IMG = ROOT_DIR / "assets" / "renders" / "zanatomy_raw_inspect.png"


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(RAW_GLB))
    bpy.context.view_layer.update()

    report = []
    all_pts = []
    for ob in sorted(bpy.context.scene.objects, key=lambda o: o.name):
        if ob.type != "MESH":
            report.append({"name": ob.name, "type": ob.type, "parent": ob.parent.name if ob.parent else None})
            continue
        pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        all_pts.extend(pts)
        lo = [round(min(p[i] for p in pts), 5) for i in range(3)]
        hi = [round(max(p[i] for p in pts), 5) for i in range(3)]
        cen = [round((lo[i] + hi[i]) * 0.5, 5) for i in range(3)]
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        report.append({
            "name": ob.name,
            "verts": len(ob.data.vertices),
            "tris": tris,
            "min": lo,
            "max": hi,
            "center": cen,
            "parent": ob.parent.name if ob.parent else None,
        })

    if all_pts:
        glo = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
        ghi = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
        gcen = (glo + ghi) * 0.5
        gsize = ghi - glo
    else:
        glo = ghi = gcen = gsize = Vector((0, 0, 0))

    print("@@ZANATOMY_GLOBAL@@", json.dumps({
        "min": [round(v, 5) for v in glo],
        "max": [round(v, 5) for v in ghi],
        "center": [round(v, 5) for v in gcen],
        "size": [round(v, 5) for v in gsize],
    }))
    print("@@ZANATOMY_PARTS@@", json.dumps(report, indent=2))

    # Render quick Workbench 4-angle sheet via review_shots logic
    import sys
    sys.path.insert(0, r"C:\Users\surat\.gemini\config\skills\blender-asset-qa\scripts")
    import review_shots
    OUT_IMG.parent.mkdir(parents=True, exist_ok=True)
    res = review_shots.run(
        objects=[o.name for o in bpy.context.scene.objects if o.type == "MESH"],
        out=str(OUT_IMG),
        views=["front", "right", "top", "three_quarter"],
        mode="random",
        res=512,
    )
    print("@@ZANATOMY_SHOT@@", json.dumps(res))


if __name__ == "__main__":
    main()
