"""Remaster real Z-Anatomy / BodyParts3D (CC BY-SA 4.0) 3D ear geometry in Blender 5.3
with multi-layer anatomical cutaway tissues (skin dermis/cartilage, golden-ochre subcutaneous fat,
striated inferior muscle, cortical rim + high-contrast trabecular temporal bone, dark maroon tympanic
cavity lining & ossicular ligaments), frosted pearly eardrum with annulus rim, clipped golden-yellow
auditory nerve, flush oval/round windows, and 2K/1K Cycles baked PBR textures.

Source attribution:
  Curated right-ear meshes from organui/ear-3d -> Z-Anatomy (CC BY-SA 4.0) /
  BodyParts3D (DBCLS, CC BY-SA 2.1 Japan).

Run headless:
  blender -b --factory-startup --python-exit-code 1 -P scripts/build_human_ear_pro.py
"""

from __future__ import annotations

import json
import math
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_GLB = ROOT_DIR / "assets" / "raw" / "zanatomy_ear.glb"
BUILD_DIR = ROOT_DIR / "assets" / "build"
TEX_DIR = BUILD_DIR / "textures"
BLEND_OUT = BUILD_DIR / "human_ear.blend"
GLB_OUT = BUILD_DIR / "human_ear_uncompressed.glb"

SCALE_FACTOR = 1.12
INNER_SCALE = 1.18


# ---------------------------------------------------------------------------
# Blender 5.3 Helpers
# ---------------------------------------------------------------------------

def reset_scene() -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    return scene


def _select_only(objs: list[bpy.types.Object], active: bpy.types.Object | None = None) -> None:
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def _select_all_mesh_elements(me: bpy.types.Mesh) -> None:
    if len(me.vertices):
        me.vertices.foreach_set("select", [True] * len(me.vertices))
    if len(me.edges):
        me.edges.foreach_set("select", [True] * len(me.edges))
    if len(me.polygons):
        me.polygons.foreach_set("select", [True] * len(me.polygons))


def set_smooth(ob: bpy.types.Object) -> None:
    if ob.type != "MESH":
        return
    me = ob.data
    n_poly = len(me.polygons)
    if n_poly:
        me.polygons.foreach_set("use_smooth", [True] * n_poly)
    me.update()


def cleanup_bmesh_object(ob: bpy.types.Object, merge_dist: float = 1e-4) -> None:
    """Clean duplicate verts, loose verts, degenerate faces, n-gons, and verify outward normals."""
    bm = bmesh.new()
    try:
        bm.from_mesh(ob.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=merge_dist)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
        loose = [v for v in bm.verts if not v.link_edges]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context="VERTS")
        ngons = [f for f in bm.faces if len(f.verts) > 4]
        if ngons:
            bmesh.ops.triangulate(bm, faces=ngons)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        if bm.faces and all(len(e.link_faces) == 2 for e in bm.edges):
            ref = bm.verts[0].co.copy()
            vol = 0.0
            for f in bm.faces:
                if len(f.verts) >= 3:
                    a, b, c = (f.verts[0].co - ref, f.verts[1].co - ref, f.verts[2].co - ref)
                    vol += a.dot(b.cross(c)) / 6.0
            if vol < 0.0:
                bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        bm.to_mesh(ob.data)
    finally:
        bm.free()
    set_smooth(ob)


def keep_largest_islands(ob: bpy.types.Object, min_ratio: float = 0.12) -> None:
    """Drop tiny disconnected speckle/twig islands smaller than `min_ratio` of largest island."""
    bm = bmesh.new()
    try:
        bm.from_mesh(ob.data)
        bm.verts.ensure_lookup_table()
        n = len(bm.verts)
        if n == 0:
            return
        parent = list(range(n))

        def find(i: int) -> int:
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        for e in bm.edges:
            a, b = find(e.verts[0].index), find(e.verts[1].index)
            if a != b:
                parent[a] = b

        counts: dict[int, int] = {}
        for i in range(n):
            r = find(i)
            counts[r] = counts.get(r, 0) + 1
        max_sz = max(counts.values())
        drop_verts = [bm.verts[i] for i in range(n) if counts[find(i)] < max_sz * min_ratio]
        if drop_verts:
            bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            bm.to_mesh(ob.data)
    finally:
        bm.free()
    set_smooth(ob)


def new_mesh_object(name: str, bm: bmesh.types.BMesh, col: bpy.types.Collection,
                    origin: Vector | None = None) -> bpy.types.Object:
    try:
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        if bm.faces and all(len(e.link_faces) == 2 for e in bm.edges):
            ref = bm.verts[0].co.copy()
            vol = 0.0
            for f in bm.faces:
                if len(f.verts) >= 3:
                    a, b, c = (f.verts[0].co - ref, f.verts[1].co - ref, f.verts[2].co - ref)
                    vol += a.dot(b.cross(c)) / 6.0
            if vol < 0.0:
                bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        if origin is not None:
            for v in bm.verts:
                v.co -= origin
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
    finally:
        bm.free()

    ob = bpy.data.objects.new(name, me)
    if origin is not None:
        ob.location = origin
    col.objects.link(ob)
    set_smooth(ob)
    return ob


def set_origin_world(ob: bpy.types.Object, pivot_world: Vector) -> None:
    """Bake object transform to identity, then shift mesh vertices so origin sits at pivot_world."""
    bpy.context.view_layer.update()
    mw = ob.matrix_world.copy()
    bm = bmesh.new()
    try:
        bm.from_mesh(ob.data)
        bm.transform(mw)
        for v in bm.verts:
            v.co -= pivot_world
        bm.to_mesh(ob.data)
    finally:
        bm.free()
    ob.matrix_world = Matrix.Translation(pivot_world)
    ob.data.update()


def transform_mesh_verts(ob: bpy.types.Object, mat: Matrix) -> None:
    bm = bmesh.new()
    try:
        bm.from_mesh(ob.data)
        bm.transform(mat)
        bm.to_mesh(ob.data)
    finally:
        bm.free()
    ob.data.update()


def world_bbox(ob: bpy.types.Object) -> tuple[Vector, Vector, Vector]:
    bpy.context.view_layer.update()
    pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi, (lo + hi) * 0.5


def apply_voxel_smooth_decimate(ob: bpy.types.Object, voxel_size: float,
                                smooth_iters: int = 4, decimate_ratio: float = 0.45) -> None:
    rem = ob.modifiers.new("VoxelRemesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True

    sm = ob.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.50
    sm.iterations = smooth_iters

    dec = ob.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = decimate_ratio

    _select_only([ob], active=ob)
    for mname in ("VoxelRemesh", "Smooth", "Decimate"):
        bpy.ops.object.modifier_apply(modifier=mname)
    ob.select_set(False)
    cleanup_bmesh_object(ob)


def apply_subsurf(ob: bpy.types.Object, levels: int = 1) -> None:
    mod = ob.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    _select_only([ob], active=ob)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.select_set(False)
    cleanup_bmesh_object(ob)


def boolean_op(target: bpy.types.Object, cutter: bpy.types.Object,
               operation: str = "DIFFERENCE", solver: str = "FLOAT") -> None:
    mod = target.modifiers.new("BoolOp", "BOOLEAN")
    mod.operation = operation
    mod.object = cutter
    try:
        mod.solver = solver
    except TypeError:
        mod.solver = "FLOAT"
    _select_only([target], active=target)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    target.select_set(False)
    assert len(target.data.polygons) > 10, f"Boolean {operation} on {target.name} collapsed geometry!"


def clean_unwrap_smart(ob: bpy.types.Object, angle_limit_deg: float = 50.0, margin: float = 0.02) -> None:
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    _select_only([ob], active=ob)
    _select_all_mesh_elements(me)
    bpy.ops.object.mode_set(mode="EDIT")
    try:
        bpy.ops.uv.smart_project(angle_limit=math.radians(angle_limit_deg), island_margin=margin)
    finally:
        bpy.ops.object.mode_set(mode="OBJECT")
    ob.select_set(False)


def set_float_attribute(ob: bpy.types.Object, attr_name: str, values: list[float]) -> None:
    me = ob.data
    if attr_name in me.attributes:
        me.attributes.remove(me.attributes[attr_name])
    attr = me.attributes.new(name=attr_name, type="FLOAT", domain="POINT")
    attr.data.foreach_set("value", values)


def add_swept_tube_to_bm(bm: bmesh.types.BMesh, points: list[Vector], radii: list[float],
                         sides: int = 20, cap_start: bool = True, cap_end: bool = True,
                         elliptical_aspect: float = 1.0) -> None:
    n_pts = len(points)
    if n_pts < 2:
        return
    tangents = []
    for i in range(n_pts):
        if i == 0:
            t = (points[1] - points[0]).normalized()
        elif i == n_pts - 1:
            t = (points[-1] - points[-2]).normalized()
        else:
            t = (points[i + 1] - points[i - 1]).normalized()
        tangents.append(t)

    up_ref = Vector((0.0, 0.0, 1.0)) if abs(tangents[0].z) < 0.9 else Vector((0.0, 1.0, 0.0))
    n0 = tangents[0].cross(up_ref).normalized()
    b0 = tangents[0].cross(n0).normalized()
    frames = [(n0, b0)]
    for i in range(1, n_pts):
        rot = tangents[i - 1].rotation_difference(tangents[i])
        ni = (rot @ frames[-1][0]).normalized()
        bi = tangents[i].cross(ni).normalized()
        frames.append((ni, bi))

    rings = []
    for i in range(n_pts):
        ni, bi = frames[i]
        ring = []
        for j in range(sides):
            ang = 2.0 * math.pi * j / sides
            off = ni * (math.cos(ang) * radii[i]) + bi * (math.sin(ang) * radii[i] * elliptical_aspect)
            ring.append(bm.verts.new(points[i] + off))
        rings.append(ring)

    for i in range(n_pts - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(sides):
            jn = (j + 1) % sides
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    if cap_start:
        c0 = bm.verts.new(points[0] - tangents[0] * (radii[0] * 0.25))
        for j in range(sides):
            jn = (j + 1) % sides
            bm.faces.new((c0, rings[0][jn], rings[0][j]))
    if cap_end:
        c1 = bm.verts.new(points[-1] + tangents[-1] * (radii[-1] * 0.25))
        for j in range(sides):
            jn = (j + 1) % sides
            bm.faces.new((c1, rings[-1][j], rings[-1][jn]))


# ---------------------------------------------------------------------------
# Import & Remaster Z-Anatomy Structures
# ---------------------------------------------------------------------------

def import_and_normalize_zanatomy(col: bpy.types.Collection) -> dict[str, bpy.types.Object]:
    """Import Z-Anatomy GLB, move meshes into collection, apply base uniform scale."""
    bpy.ops.import_scene.gltf(filepath=str(RAW_GLB))
    raw_objs: dict[str, bpy.types.Object] = {}
    for ob in list(bpy.context.scene.objects):
        if ob.type != "MESH":
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        for c in list(ob.users_collection):
            c.objects.unlink(ob)
        col.objects.link(ob)

        bpy.context.view_layer.update()
        mat = Matrix.Scale(SCALE_FACTOR, 4) @ ob.matrix_world
        bm = bmesh.new()
        try:
            bm.from_mesh(ob.data)
            bm.transform(mat)
            bm.to_mesh(ob.data)
        finally:
            bm.free()
        ob.matrix_world = Matrix.Identity(4)
        ob.data.materials.clear()
        set_smooth(ob)
        raw_objs[ob.name] = ob

    return raw_objs


def remaster_pinna(raw_objs: dict[str, bpy.types.Object], col: bpy.types.Collection,
                   concha_meatus: Vector, pinna_shift: Vector) -> bpy.types.Object:
    """Compact & angle real Z-Anatomy auricle (~0.82x, +20 deg), carve open concha meatus, and seal watertight."""
    auricle_names = [
        "helix", "antihelix", "scapha-and-fossa",
        "concha", "tragus", "lobule", "back-of-auricle",
    ]
    parts = [raw_objs[n] for n in auricle_names]

    _select_only(parts, active=parts[0])
    bpy.ops.object.join()
    pinna = parts[0]
    pinna.name = "Pinna"
    pinna.data.name = "Pinna"

    # Scale 0.82x and rotate +20 deg about Z at concha_meatus so auricle reliefs catch key light
    m_to_origin = Matrix.Translation(-concha_meatus)
    m_scale = Matrix.Scale(0.82, 4)
    m_rot = Matrix.Rotation(math.radians(20.0), 4, "Z")
    m_back = Matrix.Translation(concha_meatus + pinna_shift)
    full_xform = m_back @ m_rot @ m_scale @ m_to_origin

    bm = bmesh.new()
    try:
        bm.from_mesh(pinna.data)
        bm.transform(full_xform)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.003)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges[:])
        # Gently relax & feather the medial auricle attachment root so no razor-flat slice border remains
        pinna_meatus_tmp = concha_meatus + pinna_shift
        root_verts = [v for v in bm.verts if v.co.x > pinna_meatus_tmp.x - 0.04]
        if root_verts:
            for _ in range(3):
                bmesh.ops.smooth_vert(
                    bm, verts=root_verts, factor=0.45,
                    use_axis_x=True, use_axis_y=True, use_axis_z=True
                )
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(pinna.data)
    finally:
        bm.free()

    sub = pinna.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    sol = pinna.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.072
    sol.offset = 0.0
    sol.use_rim = True

    _select_only([pinna], active=pinna)
    bpy.ops.object.modifier_apply(modifier=sub.name)
    bpy.ops.object.modifier_apply(modifier=sol.name)

    # Shift true meatus center +0.035 posterior behind tragus and wrap 360 deg fleshy concha sleeve
    # so zero black background gap appears behind tragus or canal junction in any view.
    pinna_meatus = concha_meatus + pinna_shift
    meatus_cen = pinna_meatus + Vector((0.0, 0.035, 0.0))

    bm_sleeve = bmesh.new()
    sleeve_pts = [
        meatus_cen + Vector((-0.065, 0.01, 0.0)),
        meatus_cen + Vector((-0.02, 0.005, 0.0)),
        meatus_cen + Vector((0.025, 0.0, 0.0)),
        meatus_cen + Vector((0.065, 0.0, 0.0)),
    ]
    sleeve_rads = [0.205, 0.212, 0.208, 0.195]
    add_swept_tube_to_bm(
        bm_sleeve, sleeve_pts, sleeve_rads, sides=48,
        cap_start=True, cap_end=True, elliptical_aspect=1.24
    )
    sleeve_ob = new_mesh_object("_Pinna_Concha_Sleeve", bm_sleeve, col)
    boolean_op(pinna, sleeve_ob, operation="UNION", solver="FLOAT")
    bpy.data.objects.remove(sleeve_ob, do_unlink=True)

    # Seal the 0.045-unit posterior concha-to-sleeve seam (X=-0.69..-0.645, Y=+0.32..+0.36)
    bm_pbridge = bmesh.new()
    bmesh.ops.create_icosphere(bm_pbridge, subdivisions=3, radius=1.0)
    pbridge_c = meatus_cen + Vector((-0.095, 0.165, 0.0))
    for v in bm_pbridge.verts:
        v.co = Vector((v.co.x * 0.075, v.co.y * 0.065, v.co.z * 0.165)) + pbridge_c
    pbridge_ob = new_mesh_object("_Pinna_Posterior_Bridge", bm_pbridge, col)
    boolean_op(pinna, pbridge_ob, operation="UNION", solver="FLOAT")
    bpy.data.objects.remove(pbridge_ob, do_unlink=True)

    # Carve realistic smaller trumpet-flared external acoustic meatus (~36% tighter than prior bore)
    bm_bore = bmesh.new()
    bore_pts = [
        meatus_cen + Vector((-0.095, 0.0, 0.0)),
        meatus_cen + Vector((-0.055, 0.0, 0.0)),
        meatus_cen + Vector((-0.015, 0.0, 0.0)),
        meatus_cen + Vector((0.04, 0.0, 0.0)),
        meatus_cen + Vector((0.12, 0.0, 0.0)),
        meatus_cen + Vector((0.34, 0.0, 0.0)),
    ]
    bore_rads = [0.130, 0.127, 0.125, 0.124, 0.124, 0.126]
    add_swept_tube_to_bm(
        bm_bore, bore_pts, bore_rads, sides=64,
        cap_start=True, cap_end=True, elliptical_aspect=1.24
    )
    bore_ob = new_mesh_object("_Cut_Pinna_Meatus", bm_bore, col)
    try:
        boolean_op(pinna, bore_ob, operation="DIFFERENCE", solver="EXACT")
    except (AssertionError, RuntimeError):
        boolean_op(pinna, bore_ob, operation="DIFFERENCE", solver="FLOAT")
    bpy.data.objects.remove(bore_ob, do_unlink=True)

    # Apply VoxelRemesh FIRST so CorrectiveSmooth operates on exact final topology (zero mismatch!)
    _select_only([pinna], active=pinna)
    vox = pinna.modifiers.new("VoxelRemesh", "REMESH")
    vox.mode = "VOXEL"
    vox.voxel_size = 0.0090
    vox.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=vox.name)

    csmooth = pinna.modifiers.new("CorrectiveSmooth", "CORRECTIVE_SMOOTH")
    csmooth.smooth_type = "LENGTH_WEIGHTED"
    csmooth.factor = 0.65
    csmooth.iterations = 14
    bpy.ops.object.modifier_apply(modifier=csmooth.name)

    smt = pinna.modifiers.new("Smooth", "SMOOTH")
    smt.factor = 0.50
    smt.iterations = 4
    bpy.ops.object.modifier_apply(modifier=smt.name)

    # Protect meatus lip, concha bowl & tragus at full ultra-high density via Pinna_Decimate_Mask
    vg = pinna.vertex_groups.new(name="Pinna_Decimate_Mask")
    for v in pinna.data.vertices:
        d = (v.co - meatus_cen).length
        if d <= 0.28:
            w = 0.0
        elif d >= 0.42:
            w = 1.0
        else:
            t = (d - 0.28) / (0.42 - 0.28)
            w = t * t * (3.0 - 2.0 * t)
        vg.add([v.index], w, "REPLACE")

    dec = pinna.modifiers.new("Decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = 0.12
    dec.use_collapse_triangulate = True
    dec.vertex_group = vg.name
    dec.vertex_group_factor = 1.0
    bpy.ops.object.modifier_apply(modifier=dec.name)
    if "Pinna_Decimate_Mask" in pinna.vertex_groups:
        pinna.vertex_groups.remove(pinna.vertex_groups["Pinna_Decimate_Mask"])

    # Local post-decimate relax on meatus entry lip + unfold any 172+ deg decimate flap creases
    bm_rim = bmesh.new()
    try:
        bm_rim.from_mesh(pinna.data)
        rim_verts = [v for v in bm_rim.verts if (v.co - meatus_cen).length < 0.28]
        if rim_verts:
            for _ in range(8):
                bmesh.ops.smooth_vert(
                    bm_rim, verts=rim_verts, factor=0.45,
                    use_axis_x=True, use_axis_y=True, use_axis_z=True
                )
        for _ in range(3):
            bm_rim.normal_update()
            fold_verts = list({
                v
                for e in bm_rim.edges
                if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(168.0)
                for v in e.verts
            })
            if not fold_verts:
                break
            bmesh.ops.smooth_vert(
                bm_rim, verts=fold_verts, factor=0.45,
                use_axis_x=True, use_axis_y=True, use_axis_z=True
            )
        bmesh.ops.recalc_face_normals(bm_rim, faces=bm_rim.faces[:])
        bm_rim.to_mesh(pinna.data)
    finally:
        bm_rim.free()

    cleanup_bmesh_object(pinna)
    keep_largest_islands(pinna, min_ratio=0.15)
    set_smooth(pinna)
    return pinna


def build_bridging_auditory_canal(col: bpy.types.Collection, pinna_meatus: Vector,
                                  eardrum_center: Vector, is_front: bool,
                                  y_split_plane: float) -> bpy.types.Object:
    """Build smooth S-curved Auditory Canal bridging Pinna concha to tympanic sulcus.

    Auditory_Canal (is_front=False) uses a seamless hybrid topology: a full 360-deg closed tube
    across the lateral entrance (it=0..t_split_idx) transitioning cleanly into a posterior half-channel
    (it=t_split_idx..nt-1) so oblique cutaway views behind the tragus never leak dark background.
    """
    name = "Auditory_Canal_Front" if is_front else "Auditory_Canal"
    bm = bmesh.new()
    nt = 36
    t_split_idx = 11
    na_half = 24
    na_full = na_half * 2
    wall = 0.034

    canal_y_mid = (pinna_meatus.y + eardrum_center.y) * 0.5
    y_split = canal_y_mid - 0.012 if is_front else canal_y_mid + 0.012

    def canal_section(t: float) -> tuple[Vector, float, float, float, float]:
        c = pinna_meatus.lerp(eardrum_center, t)
        c.z += 0.050 * math.sin(math.pi * t)
        c.y += 0.022 * math.sin(math.pi * t)
        isthmus = 1.0 - 0.14 * math.exp(-((t - 0.52) ** 2) / 0.09)
        ry = (0.110 + 0.036 * t) * isthmus
        rz = (0.136 + 0.046 * t) * isthmus
        u_w = min(1.0, max(0.0, (t - 0.10) / 0.22))
        w_t = 0.034 + 0.004 * (u_w * u_w * (3.0 - 2.0 * u_w))
        bevel_dx = -0.10 * max(0.0, (t - 0.65) / 0.35)
        return c, ry, rz, bevel_dx, w_t

    if is_front:
        # Seamless 360-deg closed exterior tube cleanly enveloping Auditory_Canal
        # Inner offset blends from +0.008 laterally (clearing Pinna bore) to -0.006 medially (clearing Auditory_Canal)
        full_in, full_out = [], []
        for it in range(nt):
            t = 0.005 + 0.990 * (it / (nt - 1))
            c, ry, rz, bevel_scale, w_t = canal_section(t)
            u_pin = min(1.0, max(0.0, (t - 0.22) / 0.08))
            s_pin = u_pin * u_pin * (3.0 - 2.0 * u_pin)
            r_in_off = 0.008 * (1.0 - s_pin) + (-0.006) * s_pin
            ry_in, rz_in = ry + r_in_off, rz + r_in_off
            ry_out, rz_out = ry + w_t + 0.006, rz + w_t + 0.006
            in_r, out_r = [], []
            for j in range(na_full):
                ang = 2.0 * math.pi * (j / na_full)
                dy, dz = math.cos(ang), math.sin(ang)
                bdx = bevel_scale * dz
                p_in = Vector((c.x + bdx, c.y + dy * ry_in, c.z + dz * rz_in))
                p_out = Vector((c.x + bdx, c.y + dy * ry_out, c.z + dz * rz_out))
                in_r.append(bm.verts.new(p_in))
                out_r.append(bm.verts.new(p_out))
            full_in.append(in_r)
            full_out.append(out_r)

        for it in range(nt - 1):
            for j in range(na_full):
                jn = (j + 1) % na_full
                bm.faces.new((full_in[it][j], full_in[it + 1][j],
                              full_in[it + 1][jn], full_in[it][jn]))
                bm.faces.new((full_out[it][j], full_out[it][jn],
                              full_out[it + 1][jn], full_out[it + 1][j]))
        # Closed annular caps at lateral (it=0) and medial (it=nt-1) ends
        for j in range(na_full):
            jn = (j + 1) % na_full
            bm.faces.new((full_in[0][j], full_in[0][jn], full_out[0][jn], full_out[0][j]))
            bm.faces.new((full_in[-1][j], full_out[-1][j], full_out[-1][jn], full_in[-1][jn]))
    else:
        # Lateral full 360-deg rings (it = 0 .. t_split_idx)
        full_in, full_out = [], []
        for it in range(t_split_idx + 1):
            t = it / (nt - 1)
            c, ry, rz, bevel_scale, w_t = canal_section(t)
            in_r, out_r = [], []
            for j in range(na_full):
                ang = -math.pi * 0.5 + 2.0 * math.pi * (j / na_full)
                dy, dz = math.cos(ang), math.sin(ang)
                bdx = bevel_scale * dz
                p_in = Vector((c.x + bdx, c.y + dy * ry, c.z + dz * rz))
                p_out = Vector((c.x + bdx, c.y + dy * (ry + w_t), c.z + dz * (rz + w_t)))
                if it == t_split_idx and j in (0, na_half):
                    p_in.y = y_split
                    p_out.y = y_split
                in_r.append(bm.verts.new(p_in))
                out_r.append(bm.verts.new(p_out))
            full_in.append(in_r)
            full_out.append(out_r)

        for it in range(t_split_idx):
            for j in range(na_full):
                jn = (j + 1) % na_full
                bm.faces.new((full_in[it][j], full_in[it + 1][j],
                              full_in[it + 1][jn], full_in[it][jn]))
                bm.faces.new((full_out[it][j], full_out[it][jn],
                              full_out[it + 1][jn], full_out[it + 1][j]))
        # Lateral end-cap annulus (it = 0) & anterior shoulder cap at t_split_idx (j = na_half .. na_full-1)
        for j in range(na_full):
            jn = (j + 1) % na_full
            bm.faces.new((full_in[0][j], full_in[0][jn], full_out[0][jn], full_out[0][j]))
        for j in range(na_half, na_full):
            jn = (j + 1) % na_full
            bm.faces.new((full_in[t_split_idx][j], full_out[t_split_idx][j],
                          full_out[t_split_idx][jn], full_in[t_split_idx][jn]))

        # Continue posterior half-channel from exact shared vertices of full_in/full_out[t_split_idx][0..na_half]
        post_in = [full_in[t_split_idx][:na_half + 1]]
        post_out = [full_out[t_split_idx][:na_half + 1]]
        for it in range(t_split_idx + 1, nt):
            t = it / (nt - 1)
            c, ry, rz, bevel_scale, w_t = canal_section(t)
            in_r, out_r = [], []
            for j in range(na_half + 1):
                ang = -math.pi * 0.5 + math.pi * (j / na_half)
                dy, dz = math.cos(ang), math.sin(ang)
                bdx = bevel_scale * dz
                p_in = Vector((c.x + bdx, c.y + dy * ry, c.z + dz * rz))
                p_out = Vector((c.x + bdx, c.y + dy * (ry + w_t), c.z + dz * (rz + w_t)))
                if j in (0, na_half):
                    p_in.y = y_split
                    p_out.y = y_split
                in_r.append(bm.verts.new(p_in))
                out_r.append(bm.verts.new(p_out))
            post_in.append(in_r)
            post_out.append(out_r)

        for k in range(len(post_in) - 1):
            for j in range(na_half):
                bm.faces.new((post_in[k][j], post_in[k + 1][j],
                              post_in[k + 1][j + 1], post_in[k][j + 1]))
                bm.faces.new((post_out[k][j], post_out[k][j + 1],
                              post_out[k + 1][j + 1], post_out[k + 1][j]))
            bm.faces.new((post_in[k][0], post_out[k][0],
                          post_out[k + 1][0], post_in[k + 1][0]))
            bm.faces.new((post_in[k][-1], post_in[k + 1][-1],
                          post_out[k + 1][-1], post_out[k][-1]))
        for j in range(na_half):
            bm.faces.new((post_in[-1][j], post_out[-1][j],
                          post_out[-1][j + 1], post_in[-1][j + 1]))

    ob = new_mesh_object(name, bm, col)
    cleanup_bmesh_object(ob)
    apply_subsurf(ob, levels=1)
    return ob


def build_window_membrane(name: str, col: bpy.types.Collection, center: Vector,
                          normal: Vector, ry: float, rz: float, bulge: float = 0.012) -> bpy.types.Object:
    bm = bmesh.new()
    nu, nr = 32, 5
    n = normal.normalized()
    u = Vector((0.0, 0.0, 1.0)).cross(n)
    if u.length < 1e-3:
        u = Vector((0.0, 1.0, 0.0)).cross(n)
    u.normalize()
    v = n.cross(u).normalized()

    cf = bm.verts.new(center + n * bulge)
    cb = bm.verts.new(center - n * 0.014)
    fr, br = [], []
    for ir in range(1, nr + 1):
        rn = ir / nr
        bh = bulge * (1.0 - rn * rn)
        r_f, r_b = [], []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / nu
            p = center + u * (math.cos(a) * ry * rn) + v * (math.sin(a) * rz * rn)
            r_f.append(bm.verts.new(p + n * bh))
            r_b.append(bm.verts.new(p - n * 0.014))
        fr.append(r_f)
        br.append(r_b)
    for iu in range(nu):
        iun = (iu + 1) % nu
        bm.faces.new((cf, fr[0][iu], fr[0][iun]))
        bm.faces.new((cb, br[0][iun], br[0][iu]))
        bm.faces.new((fr[-1][iu], br[-1][iu], br[-1][iun], fr[-1][iun]))
    for ir in range(nr - 1):
        for iu in range(nu):
            iun = (iu + 1) % nu
            bm.faces.new((fr[ir][iu], fr[ir + 1][iu], fr[ir + 1][iun], fr[ir][iun]))
            bm.faces.new((br[ir][iu], br[ir][iun], br[ir + 1][iun], br[ir + 1][iu]))
    return new_mesh_object(name, bm, col, origin=center)


def build_eustachian_tube(col: bpy.types.Collection, start_pt: Vector,
                          y_cut_bone: float) -> bpy.types.Object:
    """Build sleek cutaway Eustachian tube descending anteroinferiorly into the nasopharynx."""
    bm = bmesh.new()
    nt, na, wall = 26, 20, 0.038
    pts, rads = [], []
    for i in range(nt):
        t = i / (nt - 1)
        x = start_pt.x + 0.92 * (t ** 1.04)
        y = start_pt.y - 0.10 * math.sin(math.pi * 0.5 * t)
        z = start_pt.z - 1.04 * t + 0.06 * math.sin(math.pi * t)
        r = 0.054 - 0.012 * math.exp(-((t - 0.24) ** 2) / 0.05) + 0.058 * (t ** 1.55)
        pts.append(Vector((x, y, z)))
        rads.append(r)

    tangents = []
    for i in range(nt):
        if i == 0:
            tangents.append((pts[1] - pts[0]).normalized())
        elif i == nt - 1:
            tangents.append((pts[-1] - pts[-2]).normalized())
        else:
            tangents.append((pts[i + 1] - pts[i - 1]).normalized())

    in_rings, out_rings = [], []
    for i in range(nt):
        tvec = tangents[i]
        n_lat = tvec.cross(Vector((0.0, 1.0, 0.0))).normalized()
        n_back = n_lat.cross(tvec).normalized()
        if n_back.y < 0:
            n_back.negate()
        ir_list, or_list = [], []
        for ia in range(na):
            ang = math.pi * (ia / (na - 1) - 0.5)
            dv = n_back * math.cos(ang) + n_lat * math.sin(ang)
            p_in = pts[i] + dv * rads[i]
            p_out = pts[i] + dv * (rads[i] + wall)
            if p_in.y < y_cut_bone - 0.05:
                p_in.y = y_cut_bone - 0.05
            if p_out.y < y_cut_bone - 0.05:
                p_out.y = y_cut_bone - 0.05
            ir_list.append(bm.verts.new(p_in))
            or_list.append(bm.verts.new(p_out))
        in_rings.append(ir_list)
        out_rings.append(or_list)

    for i in range(nt - 1):
        for ia in range(na - 1):
            bm.faces.new((in_rings[i][ia], in_rings[i + 1][ia],
                          in_rings[i + 1][ia + 1], in_rings[i][ia + 1]))
            bm.faces.new((out_rings[i][ia], out_rings[i][ia + 1],
                          out_rings[i + 1][ia + 1], out_rings[i + 1][ia]))
        bm.faces.new((in_rings[i][0], out_rings[i][0], out_rings[i + 1][0], in_rings[i + 1][0]))
        bm.faces.new((in_rings[i][-1], in_rings[i + 1][-1], out_rings[i + 1][-1], out_rings[i][-1]))
    for ia in range(na - 1):
        bm.faces.new((in_rings[0][ia], in_rings[0][ia + 1], out_rings[0][ia + 1], out_rings[0][ia]))
        bm.faces.new((in_rings[-1][ia], out_rings[-1][ia], out_rings[-1][ia + 1], in_rings[-1][ia + 1]))

    ob = new_mesh_object("Eustachian_Tube", bm, col)
    apply_subsurf(ob, levels=1)
    return ob


def build_eustachian_tube_full(col: bpy.types.Collection, start_pt: Vector) -> bpy.types.Object:
    """Build full 360-deg closed Eustachian Tube exterior shell (no cutaway slit)."""
    bm = bmesh.new()
    nt, na_full, wall, r_off = 26, 32, 0.038, 0.006
    pts, rads = [], []
    for i in range(nt):
        t = 0.008 + 0.984 * (i / (nt - 1))
        x = start_pt.x + 0.92 * (t ** 1.04)
        y = start_pt.y - 0.10 * math.sin(math.pi * 0.5 * t)
        z = start_pt.z - 1.04 * t + 0.06 * math.sin(math.pi * t)
        r = 0.054 - 0.012 * math.exp(-((t - 0.24) ** 2) / 0.05) + 0.058 * (t ** 1.55)
        pts.append(Vector((x, y, z)))
        rads.append(r)

    tangents = []
    for i in range(nt):
        if i == 0:
            tangents.append((pts[1] - pts[0]).normalized())
        elif i == nt - 1:
            tangents.append((pts[-1] - pts[-2]).normalized())
        else:
            tangents.append((pts[i + 1] - pts[i - 1]).normalized())

    in_rings, out_rings = [], []
    for i in range(nt):
        tvec = tangents[i]
        n_lat = tvec.cross(Vector((0.0, 1.0, 0.0))).normalized()
        n_back = n_lat.cross(tvec).normalized()
        if n_back.y < 0:
            n_back.negate()
        ir_list, or_list = [], []
        r_in = rads[i] + r_off
        r_out = r_in + wall
        for ia in range(na_full):
            ang = 2.0 * math.pi * (ia / na_full)
            dv = n_back * math.cos(ang) + n_lat * math.sin(ang)
            ir_list.append(bm.verts.new(pts[i] + dv * r_in))
            or_list.append(bm.verts.new(pts[i] + dv * r_out))
        in_rings.append(ir_list)
        out_rings.append(or_list)

    for i in range(nt - 1):
        for ia in range(na_full):
            inext = (ia + 1) % na_full
            bm.faces.new((in_rings[i][ia], in_rings[i + 1][ia],
                          in_rings[i + 1][inext], in_rings[i][inext]))
            bm.faces.new((out_rings[i][ia], out_rings[i][inext],
                          out_rings[i + 1][inext], out_rings[i + 1][ia]))
    for ia in range(na_full):
        inext = (ia + 1) % na_full
        bm.faces.new((in_rings[0][ia], in_rings[0][inext], out_rings[0][inext], out_rings[0][ia]))
        bm.faces.new((in_rings[-1][ia], out_rings[-1][ia], out_rings[-1][inext], in_rings[-1][inext]))

    ob = new_mesh_object("Eustachian_Tube_Front", bm, col)
    cleanup_bmesh_object(ob)
    apply_subsurf(ob, levels=1)
    return ob


# ---------------------------------------------------------------------------
# Cutaway Cochlea Interior Fitted to 1.18x-Scaled Real Z-Anatomy Cochlea
# ---------------------------------------------------------------------------

def _cochlea_spine(u: float, coch_center: Vector) -> tuple[Vector, Vector, Vector, Vector, float, float]:
    """2.65-turn compact conical human cochlea spiral (real H/D ~0.57 proportions)."""
    turns = 2.65
    theta = u * turns * 2.0 * math.pi + 0.30
    mod_origin = coch_center + Vector((0.02, 0.06, -0.02)) * INNER_SCALE
    axis = Vector((0.68, -0.66, 0.28)).normalized()
    ref_up = Vector((0.0, 0.0, 1.0))
    e1 = ref_up.cross(axis).normalized()
    e2 = axis.cross(e1).normalized()

    major_r = 0.162 * INNER_SCALE * ((1.0 - 0.72 * u) ** 0.85)
    tube_r = 0.056 * INNER_SCALE * (1.0 - 0.42 * u)
    axial_h = 0.260 * INNER_SCALE * (u ** 0.96)

    radial = (e1 * math.cos(theta) + e2 * math.sin(theta)).normalized()
    pt = mod_origin + axis * axial_h + radial * major_r

    du = 1e-4
    u2 = min(1.0, u + du) if u < 1.0 - du else u - du
    th2 = u2 * turns * 2.0 * math.pi + 0.30
    r2 = 0.162 * INNER_SCALE * ((1.0 - 0.72 * u2) ** 0.85)
    h2 = 0.260 * INNER_SCALE * (u2 ** 0.96)
    pt2 = mod_origin + axis * h2 + (e1 * math.cos(th2) + e2 * math.sin(th2)).normalized() * r2
    tangent = (pt2 - pt).normalized() if u < 1.0 - du else (pt - pt2).normalized()

    return pt, tangent, radial, axis, major_r, tube_r


def _cochlea_bm_radial_bounds(u: float) -> tuple[float, float]:
    """Fraction of tube_r for (inner_edge, outer_edge) giving ~4.3x widening from base to apex."""
    inner_k = 0.66 - 1.12 * u   # +0.66*tr (narrow high-freq base) -> -0.46*tr (wide low-freq apex)
    outer_k = 0.84 + 0.02 * u   # stays strictly inside outer bony wall (+0.86*tr < 1.0*tr)
    return inner_k, outer_k


def build_cochlea_cutaway_back(col: bpy.types.Collection, coch_center: Vector) -> bpy.types.Object:
    """True fused 2.65-turn conical cochlea cutaway with interscalar bony septa, porous modiolus & OSL."""
    ax = Vector((0.68, -0.66, 0.28)).normalized()
    e1 = Vector((0.0, 0.0, 1.0)).cross(ax).normalized()
    e2 = ax.cross(e1).normalized()
    mod_origin = coch_center + Vector((0.02, 0.06, -0.02)) * INNER_SCALE

    # 1. Fused outer bony shell + basal vestibule hook
    bm_out = bmesh.new()
    nu_out, na_out, wall_ext = 128, 24, 0.026
    p0, t0, _, _, _, r0_base = _cochlea_spine(0.0, coch_center)
    p1, t1, _, _, _, r1_base = _cochlea_spine(1.0, coch_center)
    rings_out = []
    for iu in range(nu_out):
        u = iu / (nu_out - 1)
        pt, tangent, radial, _, _, tr = _cochlea_spine(u, coch_center)
        cut_n = radial - tangent * radial.dot(tangent)
        if cut_n.length < 1e-4:
            cut_n = Vector((0.0, -1.0, 0.0)) - tangent * (-tangent.y)
        cut_n.normalize()
        binorm = tangent.cross(cut_n).normalized()
        r_out = tr + wall_ext
        ring = []
        for ia in range(na_out):
            ang = 2.0 * math.pi * (ia / na_out)
            od = (cut_n * math.cos(ang) + binorm * math.sin(ang)).normalized()
            ring.append(bm_out.verts.new(pt + od * r_out))
        rings_out.append(ring)

    for iu in range(nu_out - 1):
        for ia in range(na_out):
            inext = (ia + 1) % na_out
            bm_out.faces.new((rings_out[iu][ia], rings_out[iu][inext], rings_out[iu + 1][inext], rings_out[iu + 1][ia]))
    cap0 = bm_out.verts.new(p0 - t0 * ((r0_base + wall_ext) * 0.45))
    cap1 = bm_out.verts.new(p1 + t1 * ((r1_base + wall_ext) * 0.45))
    for ia in range(na_out):
        inext = (ia + 1) % na_out
        bm_out.faces.new((cap0, rings_out[0][inext], rings_out[0][ia]))
        bm_out.faces.new((cap1, rings_out[-1][ia], rings_out[-1][inext]))

    add_swept_tube_to_bm(
        bm_out,
        [p0, p0.lerp(Vector((0.68, 0.02, 0.09)), 0.5), Vector((0.68, 0.02, 0.09))],
        [r0_base + wall_ext, 0.074, 0.076],
        sides=18,
        cap_start=True,
        cap_end=True,
    )
    outer_ob = new_mesh_object("_Tmp_Coch_Outer", bm_out, col)
    apply_voxel_smooth_decimate(outer_ob, voxel_size=0.009, smooth_iters=2, decimate_ratio=0.72)

    # 2. Continuous hollow cochlear lumen (rounded helicotrema at apex, open entry at basal hook)
    bm_lum = bmesh.new()
    nu_lum, na_lum = 136, 20
    lum_pts, lum_rads = [], []
    p_entry = p0 - t0 * 0.055
    lum_pts.append(p_entry)
    lum_rads.append(r0_base * 0.92)
    for iu in range(nu_lum):
        u = iu / (nu_lum - 1)
        pt, _, _, _, _, tr = _cochlea_spine(u, coch_center)
        lum_pts.append(pt)
        lum_rads.append(tr * 0.96)
    add_swept_tube_to_bm(bm_lum, lum_pts, lum_rads, sides=na_lum, cap_start=True, cap_end=True)
    lum_ob = new_mesh_object("_Tmp_Coch_Lumen", bm_lum, col)
    boolean_op(outer_ob, lum_ob, operation="DIFFERENCE", solver="FLOAT")
    bpy.data.objects.remove(lum_ob, do_unlink=True)

    # 3. Tilted mid-modiolar cutaway slice exposing stacked chambers & interscalar septa toward front camera
    clip_n = Vector((-0.24, -0.95, 0.18)).normalized()
    clip_origin = mod_origin + ax * (0.12 * INNER_SCALE) - clip_n * 0.018
    c_e1 = Vector((1.0, 0.0, 0.0))
    c_e1 = (c_e1 - clip_n * c_e1.dot(clip_n)).normalized()
    c_e2 = clip_n.cross(c_e1).normalized()
    bm_clip = bmesh.new()
    bmesh.ops.create_cube(bm_clip, size=2.4)
    for v in bm_clip.verts:
        d = (v.co.y + 1.2) * 0.5
        v.co = clip_origin + c_e1 * v.co.x + c_e2 * v.co.z + clip_n * d
    clip_ob = new_mesh_object("_Tmp_Coch_Clip", bm_clip, col)
    boolean_op(outer_ob, clip_ob, operation="DIFFERENCE", solver="FLOAT")
    bpy.data.objects.remove(clip_ob, do_unlink=True)

    # 4. Sculpted central Modiolus pillar + Osseous Spiral Lamina (OSL) spiraling shelf up to u=0.95
    bm_mod = bmesh.new()
    m_rings = []
    mod_len = 0.270 * INNER_SCALE
    for k in range(16):
        uk = k / 15.0
        center = mod_origin - ax * 0.014 + ax * (mod_len * uk)
        r_mod = (0.068 - 0.044 * uk) * INNER_SCALE * (1.0 + 0.05 * math.sin(uk * math.pi * 10.0))
        ring = [
            bm_mod.verts.new(
                center + (e1 * math.cos(2 * math.pi * j / 24) + e2 * math.sin(2 * math.pi * j / 24)) * r_mod
            )
            for j in range(24)
        ]
        m_rings.append(ring)
    for k in range(15):
        for j in range(24):
            jn = (j + 1) % 24
            bm_mod.faces.new((m_rings[k][j], m_rings[k][jn], m_rings[k + 1][jn], m_rings[k + 1][j]))
    mc0 = bm_mod.verts.new(mod_origin - ax * 0.016)
    mc1 = bm_mod.verts.new(mod_origin - ax * 0.014 + ax * mod_len)
    for j in range(24):
        jn = (j + 1) % 24
        bm_mod.faces.new((mc0, m_rings[0][jn], m_rings[0][j]))
        bm_mod.faces.new((mc1, m_rings[-1][j], m_rings[-1][jn]))

    nu_osl = 124
    osl_half_h = 0.0042 * INNER_SCALE
    t_grid_o, b_grid_o = [], []
    for iu in range(nu_osl):
        u = 0.95 * (iu / (nu_osl - 1))
        pt, _, radial, axis, _, tr = _cochlea_spine(u, coch_center)
        inner_k, _ = _cochlea_bm_radial_bounds(u)
        p_root = pt - radial * (tr * 1.15)
        p_tip = pt + radial * ((inner_k + 0.025) * tr)
        t_grid_o.append([
            bm_mod.verts.new(p_root + axis * osl_half_h),
            bm_mod.verts.new(p_tip + axis * (osl_half_h * 0.65)),
        ])
        b_grid_o.append([
            bm_mod.verts.new(p_root - axis * osl_half_h),
            bm_mod.verts.new(p_tip - axis * (osl_half_h * 0.65)),
        ])
    for iu in range(nu_osl - 1):
        bm_mod.faces.new((t_grid_o[iu][0], t_grid_o[iu + 1][0], t_grid_o[iu + 1][1], t_grid_o[iu][1]))
        bm_mod.faces.new((b_grid_o[iu][0], b_grid_o[iu][1], b_grid_o[iu + 1][1], b_grid_o[iu + 1][0]))
        bm_mod.faces.new((t_grid_o[iu][0], b_grid_o[iu][0], b_grid_o[iu + 1][0], t_grid_o[iu + 1][0]))
        bm_mod.faces.new((t_grid_o[iu][1], t_grid_o[iu + 1][1], b_grid_o[iu + 1][1], b_grid_o[iu][1]))
    bm_mod.faces.new((t_grid_o[0][0], t_grid_o[0][1], b_grid_o[0][1], b_grid_o[0][0]))
    bm_mod.faces.new((t_grid_o[-1][0], b_grid_o[-1][0], b_grid_o[-1][1], t_grid_o[-1][1]))

    mod_ob = new_mesh_object("_Tmp_Coch_Modiolus", bm_mod, col)
    boolean_op(outer_ob, mod_ob, operation="UNION", solver="FLOAT")
    bpy.data.objects.remove(mod_ob, do_unlink=True)

    outer_ob.name = "Cochlea_Shell_Back"
    outer_ob.data.name = "Cochlea_Shell_Back"
    apply_voxel_smooth_decimate(outer_ob, voxel_size=0.0085, smooth_iters=2, decimate_ratio=0.34)
    keep_largest_islands(outer_ob, min_ratio=0.10)
    cleanup_bmesh_object(outer_ob)
    _seal_mesh_watertight(outer_ob, voxel_fallback=0.008)

    bm_mk = bmesh.new()
    try:
        bm_mk.from_mesh(outer_ob.data)
        mask_vals = []
        for v in bm_mk.verts:
            rel = v.co - mod_origin
            h = rel.dot(ax)
            rad_dist = (rel - ax * h).length
            uk = max(0.0, min(1.0, h / max(1e-4, 0.270 * INNER_SCALE)))
            r_mod_lim = (0.088 - 0.046 * uk) * INNER_SCALE
            m_val = 1.0 - max(0.0, min(1.0, (rad_dist - r_mod_lim * 0.72) / (0.048 * INNER_SCALE)))
            mask_vals.append(max(0.0, min(1.0, m_val)))
    finally:
        bm_mk.free()
    set_float_attribute(outer_ob, "modiolus_mask", mask_vals)
    return outer_ob


def build_cochlea_full_shell(col: bpy.types.Collection, coch_center: Vector) -> bpy.types.Object:
    """Build watertight 360-deg closed 2.65-turn conical snail shell for Exterior & X-Ray modes."""
    bm = bmesh.new()
    nu, na_full, wall_ext = 128, 24, 0.038
    rings = []
    p0, t0, _, _, _, r0_base = _cochlea_spine(0.0, coch_center)
    p1, t1, _, _, _, r1_base = _cochlea_spine(1.0, coch_center)

    for iu in range(nu):
        u = iu / (nu - 1)
        pt, tangent, radial, _, _, tr = _cochlea_spine(u, coch_center)
        cut_n = radial - tangent * radial.dot(tangent)
        if cut_n.length < 1e-4:
            cut_n = Vector((0.0, -1.0, 0.0)) - tangent * (-tangent.y)
        cut_n.normalize()
        binorm = tangent.cross(cut_n).normalized()
        r_out = tr + wall_ext
        ring = []
        for ia in range(na_full):
            ang = 2.0 * math.pi * (ia / na_full)
            od = (cut_n * math.cos(ang) + binorm * math.sin(ang)).normalized()
            ring.append(bm.verts.new(pt + od * r_out))
        rings.append(ring)

    for iu in range(nu - 1):
        for ia in range(na_full):
            inext = (ia + 1) % na_full
            bm.faces.new((rings[iu][ia], rings[iu][inext], rings[iu + 1][inext], rings[iu + 1][ia]))

    cap0 = bm.verts.new(p0 - t0 * ((r0_base + wall_ext) * 0.45))
    cap1 = bm.verts.new(p1 + t1 * ((r1_base + wall_ext) * 0.45))
    for ia in range(na_full):
        inext = (ia + 1) % na_full
        bm.faces.new((cap0, rings[0][inext], rings[0][ia]))
        bm.faces.new((cap1, rings[-1][ia], rings[-1][inext]))

    ax = Vector((0.68, -0.66, 0.28)).normalized()
    e1 = Vector((0.0, 0.0, 1.0)).cross(ax).normalized()
    e2 = ax.cross(e1).normalized()
    mod_origin = coch_center + Vector((0.02, 0.06, -0.02)) * INNER_SCALE
    mod_base = mod_origin - ax * 0.028
    mod_len = 0.282 * INNER_SCALE + 0.028
    m_rings = []
    for k in range(14):
        uk = k / 13.0
        center = mod_base + ax * (mod_len * uk)
        r_mod = 0.096 * INNER_SCALE * (1.0 - 0.56 * uk)
        ring = [bm.verts.new(center + (e1 * math.cos(2 * math.pi * j / 24) + e2 * math.sin(2 * math.pi * j / 24)) * r_mod)
                for j in range(24)]
        m_rings.append(ring)
    for k in range(13):
        for j in range(24):
            jn = (j + 1) % 24
            bm.faces.new((m_rings[k][j], m_rings[k][jn], m_rings[k + 1][jn], m_rings[k + 1][j]))
    c0 = bm.verts.new(mod_base - ax * 0.004)
    c1 = bm.verts.new(mod_origin + ax * (0.285 * INNER_SCALE))
    for j in range(24):
        jn = (j + 1) % 24
        bm.faces.new((c0, m_rings[0][jn], m_rings[0][j]))
        bm.faces.new((c1, m_rings[-1][j], m_rings[-1][jn]))

    add_swept_tube_to_bm(
        bm,
        [p0, p0.lerp(Vector((0.68, 0.02, 0.09)), 0.5), Vector((0.68, 0.02, 0.09))],
        [r0_base + wall_ext, 0.086, 0.088],
        sides=20,
        cap_start=True,
        cap_end=True,
    )

    ob = new_mesh_object("Cochlea_Shell_Front", bm, col)
    apply_voxel_smooth_decimate(ob, voxel_size=0.0095, smooth_iters=2, decimate_ratio=0.35)
    keep_largest_islands(ob, min_ratio=0.10)
    cleanup_bmesh_object(ob)
    set_origin_world(ob, coch_center)
    return ob


def build_basilar_membrane(col: bpy.types.Collection, coch_center: Vector) -> bpy.types.Object:
    """4.3x widening tonotopic basilar ribbon stopping cleanly at u=0.96 before the apical helicotrema."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    nu, nw, thick = 150, 6, 0.0055

    top_grid, bot_grid = [], []
    for iu in range(nu):
        u_raw = iu / (nu - 1)
        u = 0.96 * u_raw
        pt, _, radial, axis, _, tr = _cochlea_spine(u, coch_center)
        inner_k, outer_k = _cochlea_bm_radial_bounds(u)
        inner_edge = pt + radial * (inner_k * tr)
        outer_edge = pt + radial * (outer_k * tr)
        row_t, row_b = [], []
        for iw in range(nw):
            p = inner_edge.lerp(outer_edge, iw / (nw - 1))
            row_t.append(bm.verts.new(p + axis * (thick * 0.5)))
            row_b.append(bm.verts.new(p - axis * (thick * 0.5)))
        top_grid.append(row_t)
        bot_grid.append(row_b)

    for iu in range(nu - 1):
        u0 = 0.005 + 0.990 * (iu / (nu - 1))
        u1 = 0.005 + 0.990 * ((iu + 1) / (nu - 1))
        for iw in range(nw - 1):
            v0t, v1t = 0.04 + 0.42 * (iw / (nw - 1)), 0.04 + 0.42 * ((iw + 1) / (nw - 1))
            ft = bm.faces.new((top_grid[iu][iw], top_grid[iu + 1][iw],
                               top_grid[iu + 1][iw + 1], top_grid[iu][iw + 1]))
            for lp, uv in zip(ft.loops, [(u0, v0t), (u1, v0t), (u1, v1t), (u0, v1t)]):
                lp[uv_layer].uv = uv

            v0b, v1b = 0.54 + 0.42 * (iw / (nw - 1)), 0.54 + 0.42 * ((iw + 1) / (nw - 1))
            fb = bm.faces.new((bot_grid[iu][iw], bot_grid[iu][iw + 1],
                               bot_grid[iu + 1][iw + 1], bot_grid[iu + 1][iw]))
            for lp, uv in zip(fb.loops, [(u0, v0b), (u0, v1b), (u1, v1b), (u1, v0b)]):
                lp[uv_layer].uv = uv

        fi = bm.faces.new((top_grid[iu][0], bot_grid[iu][0], bot_grid[iu + 1][0], top_grid[iu + 1][0]))
        for lp, uv in zip(fi.loops, [(u0, 0.005), (u0, 0.035), (u1, 0.035), (u1, 0.005)]):
            lp[uv_layer].uv = uv
        fo = bm.faces.new((top_grid[iu][-1], top_grid[iu + 1][-1], bot_grid[iu + 1][-1], bot_grid[iu][-1]))
        for lp, uv in zip(fo.loops, [(u0, 0.465), (u1, 0.465), (u1, 0.535), (u0, 0.535)]):
            lp[uv_layer].uv = uv

    for iw in range(nw - 1):
        vt0, vt1 = 0.04 + 0.42 * (iw / (nw - 1)), 0.04 + 0.42 * ((iw + 1) / (nw - 1))
        f0 = bm.faces.new((top_grid[0][iw], top_grid[0][iw + 1], bot_grid[0][iw + 1], bot_grid[0][iw]))
        for lp, uv in zip(f0.loops, [(0.001, vt0), (0.001, vt1), (0.004, vt1), (0.004, vt0)]):
            lp[uv_layer].uv = uv
        f1 = bm.faces.new((top_grid[-1][iw], bot_grid[-1][iw], bot_grid[-1][iw + 1], top_grid[-1][iw + 1]))
        for lp, uv in zip(f1.loops, [(0.996, vt0), (0.999, vt0), (0.999, vt1), (0.996, vt1)]):
            lp[uv_layer].uv = uv

    return new_mesh_object("Basilar_Membrane", bm, col)


def build_hair_cells_organ(col: bpy.types.Collection, coch_center: Vector) -> bpy.types.Object:
    """Sleek golden-cream Organ of Corti sensory crest seated cleanly atop Basilar_Membrane."""
    bm = bmesh.new()
    nu = 136
    pts, rads = [], []
    for iu in range(nu):
        u = 0.95 * (iu / (nu - 1))
        pt, _, radial, axis, _, tr = _cochlea_spine(u, coch_center)
        inner_k, outer_k = _cochlea_bm_radial_bounds(u)
        mid_k = inner_k + (outer_k - inner_k) * 0.46
        ridge = pt + radial * (mid_k * tr) + axis * (0.0068 * INNER_SCALE)
        pts.append(ridge)
        pulse = 1.0 + 0.14 * math.sin(u * 85.0 * math.pi)
        rads.append((0.0052 + 0.0024 * u) * pulse)
    add_swept_tube_to_bm(bm, pts, rads, sides=10, cap_start=True, cap_end=True, elliptical_aspect=0.72)
    return new_mesh_object("Hair_Cells_Organ", bm, col)


def _seal_mesh_watertight(ob: bpy.types.Object, voxel_fallback: float = 0.008) -> None:
    """Seal open boundaries cleanly with holes_fill; fallback to fine voxel remesh if non-manifold."""
    bm = bmesh.new()
    try:
        bm.from_mesh(ob.data)
        boundary = [e for e in bm.edges if e.is_boundary]
        if boundary:
            bmesh.ops.holes_fill(bm, edges=boundary, sides=96)
            ngons = [f for f in bm.faces if len(f.verts) > 4]
            if ngons:
                bmesh.ops.triangulate(bm, faces=ngons)
            bm.to_mesh(ob.data)
    finally:
        bm.free()
    cleanup_bmesh_object(ob, merge_dist=2e-4)

    bm_chk = bmesh.new()
    try:
        bm_chk.from_mesh(ob.data)
        non_m = sum(1 for e in bm_chk.edges if not e.is_manifold)
    finally:
        bm_chk.free()
    if non_m > 0:
        apply_voxel_smooth_decimate(ob, voxel_size=voxel_fallback, smooth_iters=1, decimate_ratio=0.72)


def _split_connected_islands(ob: bpy.types.Object, col: bpy.types.Collection,
                             min_verts: int = 100) -> list[tuple[bpy.types.Object, Vector]]:
    """Split disconnected mesh islands into separate objects filtered by minimum vertex count."""
    bm = bmesh.new()
    islands: list[tuple[bpy.types.Object, Vector]] = []
    try:
        bm.from_mesh(ob.data)
        bm.verts.ensure_lookup_table()
        seen: set[int] = set()
        groups: list[set[int]] = []
        for v in bm.verts:
            if v.index in seen:
                continue
            stack = [v]
            grp: set[int] = set()
            seen.add(v.index)
            while stack:
                cur = stack.pop()
                grp.add(cur.index)
                for e in cur.link_edges:
                    nb = e.other_vert(cur)
                    if nb.index not in seen:
                        seen.add(nb.index)
                        stack.append(nb)
            if len(grp) >= min_verts:
                groups.append(grp)

        for idx, grp in enumerate(groups):
            bm_sub = bm.copy()
            bm_sub.verts.ensure_lookup_table()
            del_verts = [v for v in bm_sub.verts if v.index not in grp]
            if del_verts:
                bmesh.ops.delete(bm_sub, geom=del_verts, context="VERTS")
            sub_ob = new_mesh_object(f"_Canal_Part_{idx}", bm_sub, col)
            cleanup_bmesh_object(sub_ob)
            _seal_mesh_watertight(sub_ob)
            _, _, cen = world_bbox(sub_ob)
            set_origin_world(sub_ob, cen)
            islands.append((sub_ob, cen))
    finally:
        bm.free()
    return islands


def split_semicircular_canals_and_vestibule(
    raw_vestibule: bpy.types.Object, col: bpy.types.Collection, stapes_foot: Vector
) -> tuple[bpy.types.Object, bpy.types.Object, bpy.types.Object, bpy.types.Object]:
    """Split Z-Anatomy vestibule+canals into genuine Vestibule + 3 independent watertight Semicircular Canals."""
    raw_vestibule.data.transform(raw_vestibule.matrix_world)
    raw_vestibule.matrix_world.identity()

    # Build vestibule mask: sphere around bony vestibule union anterior-inferior vestibule box
    bm_e = bmesh.new()
    bmesh.ops.create_icosphere(bm_e, subdivisions=3, radius=0.308)
    for v in bm_e.verts:
        v.co += Vector((0.70, 0.30, 0.25))
    mask = new_mesh_object("_VesMask", bm_e, col)

    bm_b = bmesh.new()
    bmesh.ops.create_cube(bm_b, size=1.0)
    for v in bm_b.verts:
        v.co = Vector((0.68 + v.co.x * 0.50, 0.00 + v.co.y * 0.32, 0.15 + v.co.z * 0.40))
    box = new_mesh_object("_VesBox", bm_b, col)
    boolean_op(mask, box, operation="UNION", solver="EXACT")
    bpy.data.objects.remove(box, do_unlink=True)

    # Subtract mask -> isolates 3 clean semicircular canal arches (0 non-manifold edges)
    can_tmp = raw_vestibule.copy()
    can_tmp.data = raw_vestibule.data.copy()
    col.objects.link(can_tmp)
    boolean_op(can_tmp, mask, operation="DIFFERENCE", solver="EXACT")
    islands = _split_connected_islands(can_tmp, col, min_verts=100)
    bpy.data.objects.remove(can_tmp, do_unlink=True)

    if len(islands) != 3:
        raise RuntimeError(f"Expected 3 Semicircular Canals after split, got {len(islands)}")

    # Classify the 3 canals uniquely by anatomical centroid:
    # Anterior/Superior has max Z (~0.58), Posterior has max Y (~0.58), Lateral has min X (~0.43)
    ant_ob, _ = max(islands, key=lambda pair: pair[1].z)
    rem = [pair for pair in islands if pair[0] != ant_ob]
    post_ob, _ = max(rem, key=lambda pair: pair[1].y)
    lat_ob, _ = next(pair for pair in rem if pair[0] != post_ob)

    for ob, nm in (
        (ant_ob, "Anterior_Semicircular_Canal"),
        (post_ob, "Posterior_Semicircular_Canal"),
        (lat_ob, "Lateral_Semicircular_Canal"),
    ):
        ob.name = nm
        ob.data.name = nm

    # Intersect shrunk mask (0.988 scale -> ~0.003 gap, prevents z-fighting) -> genuine Z-Anatomy Vestibule
    ves_c = Vector((0.70, 0.25, 0.22))
    bm_m = bmesh.new()
    try:
        bm_m.from_mesh(mask.data)
        for v in bm_m.verts:
            v.co = ves_c + (v.co - ves_c) * 0.988
        bm_m.to_mesh(mask.data)
    finally:
        bm_m.free()

    vestibule = raw_vestibule.copy()
    vestibule.data = raw_vestibule.data.copy()
    vestibule.name = "Vestibule"
    vestibule.data.name = "Vestibule"
    col.objects.link(vestibule)
    boolean_op(vestibule, mask, operation="INTERSECT", solver="EXACT")
    bpy.data.objects.remove(mask, do_unlink=True)

    # Smoothly recess lateral stapes-footplate socket (~0.008 medial) without breaking manifold topology
    bm_clr = bmesh.new()
    try:
        bm_clr.from_mesh(vestibule.data)
        for v in bm_clr.verts:
            d_yz = math.hypot(v.co.y - stapes_foot.y, v.co.z - stapes_foot.z)
            if d_yz < 0.085 and v.co.x < stapes_foot.x + 0.025:
                w = max(0.0, 1.0 - (d_yz / 0.085) ** 2)
                v.co.x += 0.010 * w
        bm_clr.to_mesh(vestibule.data)
    finally:
        bm_clr.free()

    keep_largest_islands(vestibule, min_ratio=0.18)
    _seal_mesh_watertight(vestibule, voxel_fallback=0.009)
    _, _, v_center = world_bbox(vestibule)
    set_origin_world(vestibule, v_center)
    return vestibule, ant_ob, post_ob, lat_ob


def split_vestibulocochlear_nerve(
    nerve: bpy.types.Object, col: bpy.types.Collection
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Split CN VIII along oblique cleft between Cochlear (Auditory) and Vestibular branches."""
    nerve.data.transform(nerve.matrix_world)
    nerve.matrix_world.identity()

    n_dir = Vector((0.0, 1.0, 0.25)).normalized()
    p0 = Vector((1.0, -0.045, 0.14))
    e1 = Vector((1.0, 0.0, 0.0))
    e2 = n_dir.cross(e1).normalized()

    def _make_branch(name: str, sign: float) -> bpy.types.Object:
        bm_h = bmesh.new()
        bmesh.ops.create_cube(bm_h, size=4.0)
        origin = p0 + n_dir * (sign * 0.002)
        for v in bm_h.verts:
            u = v.co.x
            w = v.co.z
            d = (v.co.y + 2.0) * sign
            v.co = origin + e1 * u + e2 * w + n_dir * d
        half_box = new_mesh_object(f"_Half_{name}", bm_h, col)

        out = nerve.copy()
        out.data = nerve.data.copy()
        out.name = name
        out.data.name = name
        col.objects.link(out)
        boolean_op(out, half_box, operation="INTERSECT", solver="EXACT")
        bpy.data.objects.remove(half_box, do_unlink=True)
        keep_largest_islands(out, min_ratio=0.15)
        cleanup_bmesh_object(out)
        _seal_mesh_watertight(out, voxel_fallback=0.009)
        if name == "Auditory_Nerve":
            # Keep cochlear nerve emerging cleanly into posterior Modiolus base without crossing the open front turn
            bm_trim = bmesh.new()
            bmesh.ops.create_cube(bm_trim, size=2.0)
            for v in bm_trim.verts:
                v.co = Vector((
                    0.50 + (v.co.x + 1.0) * 0.185,   # x: 0.50 .. 0.87
                    -0.48 + (v.co.y + 1.0) * 0.165,  # y: -0.48 .. -0.15
                    -0.30 + (v.co.z + 1.0) * 0.35,
                ))
            trim_ob = new_mesh_object("_Tmp_Trim_ANerve", bm_trim, col)
            boolean_op(out, trim_ob, operation="DIFFERENCE", solver="FLOAT")
            bpy.data.objects.remove(trim_ob, do_unlink=True)
            keep_largest_islands(out, min_ratio=0.15)
            cleanup_bmesh_object(out)
            _seal_mesh_watertight(out, voxel_fallback=0.009)
        _, _, cen = world_bbox(out)
        set_origin_world(out, cen)
        return out

    aud_nerve = _make_branch("Auditory_Nerve", -1.0)
    vest_nerve = _make_branch("Vestibular_Nerve", +1.0)
    bpy.data.objects.remove(nerve, do_unlink=True)
    return aud_nerve, vest_nerve


def build_vestibule_core(col: bpy.types.Collection, center: Vector) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.125)
    for v in bm.verts:
        v.co = Vector((v.co.x * 1.15, v.co.y * 0.90, v.co.z * 1.05)) + center
    return new_mesh_object("Vestibule", bm, col)


# ---------------------------------------------------------------------------
# Contoured Multi-Layer Temporal Bone + Cutaway Tissue Stack
# ---------------------------------------------------------------------------

def _temporal_z_bounds(x: float, x_lat: float, x_med: float, v_cen_x: float, v_hi_z: float) -> tuple[float, float]:
    """Smoothly sculpted temporal bone silhouette following squamous crest -> semicircular dome -> petrous apex."""
    tx = max(0.0, min(1.0, (x - x_lat) / max(1e-4, x_med - x_lat)))
    # Lateral squamous wing (+1.02) -> dip above attic (+0.62) -> dome over superior canal -> slope medial (+0.42)
    canal_dome = 0.36 * math.exp(-((x - (v_cen_x - 0.04)) ** 2) / 0.14)
    z_top = (1.02 * (1.0 - tx) + 0.42 * tx - 0.24 * math.sin(math.pi * tx) ** 1.1 + canal_dome)
    z_top = max(z_top, 0.42)

    # Inferior border: mastoid/tympanic floor contour sloping medially toward Eustachian canal
    mastoid_drop = -0.18 * math.exp(-((x - (x_lat + 0.42)) ** 2) / 0.16)
    z_bot = -0.44 - 0.24 * (tx ** 1.15) + mastoid_drop
    return z_bot, z_top


def build_cavity_cutters(col: bpy.types.Collection, canal_start: Vector,
                         ed_center: Vector, oss_cen: Vector, coch_lo: Vector, coch_hi: Vector,
                         canals_lo: Vector, canals_hi: Vector, nerve_center: Vector,
                         eust_start: Vector, y_cut_bone: float) -> dict[str, bpy.types.Object]:
    """Create tightly contoured cutters for canal, tympanic cavity, labyrinth, IAM, and Eustachian groove."""
    cutters: dict[str, bpy.types.Object] = {}

    # 1. Auditory Canal bore (extends through concha opening & Soft_Tissue_Cutaway cleanly)
    bm1 = bmesh.new()
    pts1 = [canal_start.lerp(ed_center, i / 20.0) for i in range(21)]
    for i, p in enumerate(pts1):
        t = i / 20.0
        p.z += 0.050 * math.sin(math.pi * t)
        p.y += 0.022 * math.sin(math.pi * t)
    # Add lateral flare extension past Soft_Tissue_Cutaway lateral wall
    ext_pt = canal_start + Vector((-0.26, 0.0, 0.0))
    pts1 = [ext_pt] + pts1
    rads1 = [0.162] + [0.158 + 0.028 * (i / 20.0) for i in range(21)]
    add_swept_tube_to_bm(bm1, pts1, rads1, sides=28, cap_start=True, cap_end=True, elliptical_aspect=1.24)
    cutters["canal"] = new_mesh_object("_Cut_Canal", bm1, col)

    # 2. Compact Anatomical Tympanic Cavity + Epitympanic Attic around ossicles
    bm2 = bmesh.new()
    bmesh.ops.create_icosphere(bm2, subdivisions=3, radius=1.0)
    tymp_c = Vector((ed_center.x + 0.14, y_cut_bone + 0.05, ed_center.z + 0.10))
    for v in bm2.verts:
        p = Vector((v.co.x * 0.38, v.co.y * 0.34, v.co.z * 0.42)) + tymp_c
        p.y = min(p.y, 0.59)
        v.co = p
    # Add smaller epitympanic attic dome tightly around malleus/incus heads
    bm2_attic = bmesh.new()
    bmesh.ops.create_icosphere(bm2_attic, subdivisions=2, radius=0.28)
    for v in bm2_attic.verts:
        p = Vector((v.co.x * 0.95 + oss_cen.x + 0.02,
                    v.co.y * 1.10 + oss_cen.y + 0.06,
                    v.co.z * 0.95 + oss_cen.z + 0.14))
        p.y = min(p.y, 0.59)
        v.co = p
    attic_ob = new_mesh_object("_Tmp_Attic", bm2_attic, col)
    tymp_ob = new_mesh_object("_Cut_Tymp", bm2, col)
    boolean_op(tymp_ob, attic_ob, operation="UNION", solver="FLOAT")
    bpy.data.objects.remove(attic_ob, do_unlink=True)
    cutters["tymp"] = tymp_ob

    # 3. Tightly Contoured Labyrinth Pocket (prevent punching through thin superior-posterior bone wall!)
    bm3a = bmesh.new()
    bmesh.ops.create_icosphere(bm3a, subdivisions=3, radius=1.0)
    sc_cen = (canals_lo + canals_hi) * 0.5
    sc_rad = (canals_hi - canals_lo) * 0.5 + Vector((0.080, 0.115, 0.095))
    for v in bm3a.verts:
        p = Vector((v.co.x * sc_rad.x, v.co.y * sc_rad.y, v.co.z * sc_rad.z)) + sc_cen
        t_hi = max(0.0, min(1.0, (p.z - 0.32) / 0.12))
        p_y_z = 0.84 * (1.0 - t_hi) + 0.58 * t_hi
        t_lat = max(0.0, min(1.0, (0.62 - p.x) / 0.14))
        p_y_x = 0.84 * (1.0 - t_lat) + 0.66 * t_lat
        p.y = min(p.y, p_y_z, p_y_x)
        v.co = p
    lab_ob = new_mesh_object("_Cut_Lab", bm3a, col)

    bm3b = bmesh.new()
    bmesh.ops.create_icosphere(bm3b, subdivisions=3, radius=1.0)
    co_cen = (coch_lo + coch_hi) * 0.5
    co_rad = (coch_hi - coch_lo) * 0.5 + Vector((0.085, 0.11, 0.085))
    for v in bm3b.verts:
        p = Vector((v.co.x * co_rad.x, v.co.y * co_rad.y, v.co.z * co_rad.z)) + co_cen
        p.y = min(p.y, 0.72)
        v.co = p
    co_cut = new_mesh_object("_Tmp_CoCut", bm3b, col)
    boolean_op(lab_ob, co_cut, operation="UNION", solver="FLOAT")
    bpy.data.objects.remove(co_cut, do_unlink=True)
    cutters["lab"] = lab_ob

    # 4. Internal Acoustic Meatus (IAM) tunnel + Eustachian groove
    bm4 = bmesh.new()
    add_swept_tube_to_bm(bm4,
                         [Vector((co_cen.x + 0.06, nerve_center.y, nerve_center.z)),
                          Vector((2.10, nerve_center.y, nerve_center.z))],
                         [0.21, 0.21], sides=16, cap_start=True, cap_end=True)
    e_pts = [
        eust_start + Vector((-0.05, 0.0, 0.04)),
        eust_start + Vector((0.42, -0.04, -0.48)),
        eust_start + Vector((0.96, -0.10, -1.08)),
    ]
    add_swept_tube_to_bm(bm4, e_pts, [0.13, 0.15, 0.19], sides=16, cap_start=True, cap_end=True)
    cutters["tunnels"] = new_mesh_object("_Cut_Tunnels", bm4, col)

    return cutters


TEMPORAL_STL = ROOT_DIR / "assets" / "raw" / "bodyparts3d_temporal_bone.stl"


def _import_right_temporal_bone(col: bpy.types.Collection) -> bpy.types.Object:
    """Import real BodyParts3D temporal bone STL (CC-BY-SA-2.1-jp) and isolate FJ6478 (right)."""
    before = set(bpy.data.objects.keys())
    bpy.ops.wm.stl_import(filepath=str(TEMPORAL_STL))
    imported = [bpy.data.objects[k] for k in set(bpy.data.objects.keys()) - before if bpy.data.objects[k].type == "MESH"]
    if not imported:
        raise RuntimeError(f"No mesh imported from {TEMPORAL_STL}")

    for c in list(imported[0].users_collection):
        c.objects.unlink(imported[0])
    col.objects.link(imported[0])

    _select_only(imported, active=imported[0])
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.context.view_layer.update()

    islands = [
        o for o in col.objects
        if o.type == "MESH" and (o in imported or o.name.startswith(imported[0].name))
    ]
    # BodyParts3D FJ6478 (Right Temporal Bone) occupies negative X (-73.99..-12.70 mm)
    right_bone = min(islands, key=lambda o: min((o.matrix_world @ Vector(c)).x for c in o.bound_box))
    for ob in islands:
        if ob != right_bone:
            bpy.data.objects.remove(ob, do_unlink=True)
    right_bone.name = "_Raw_FJ6478_Temporal"
    right_bone.data.name = "_Raw_FJ6478_Temporal"
    right_bone.data.materials.clear()
    return right_bone


def build_temporal_housing(col: bpy.types.Collection, cutters: dict[str, bpy.types.Object],
                           x_lat: float, x_med: float, ed_center: Vector, oss_cen: Vector,
                           c_lo: Vector, c_hi: Vector, v_lo: Vector, v_hi: Vector,
                           y_cut_bone: float) -> bpy.types.Object:
    """Fit real BodyParts3D FJ6478 right temporal bone, reinforce petrous coverage, keep cutaway Back only."""
    master_bone = _import_right_temporal_bone(col)

    # Align BodyParts3D FJ6478 mm coordinates (X: -73.99..-12.70, Y_meatus: -84, Z_meatus: 1504)
    # cleanly onto the scene right ear (-X lateral, +X medial, -Y anterior, +Y posterior, +Z superior).
    x_start = x_lat + 0.016  # keep clean 0.03 BU gap from Soft_Tissue_Cutaway (x_right = x_lat - 0.014)
    sx = (x_med - x_start) / 61.29
    sy = 0.0235
    sz = 0.0235

    bm_fit = bmesh.new()
    try:
        bm_fit.from_mesh(master_bone.data)
        for v in bm_fit.verts:
            p = master_bone.matrix_world @ v.co
            wx = x_start + (p.x + 73.99) * sx
            wy = (y_cut_bone - 0.16) + (p.y + 84.0) * sy
            wz = (ed_center.z + 0.02) + (p.z - 1504.0) * sz
            # Softly bound extreme distal zygomatic & styloid tips to curated specimen proportions
            if wy < -0.78:
                wy = -0.78 - 0.07 * math.tanh((-0.78 - wy) / 0.14)
            if wz < -0.68:
                wz = -0.68 - 0.05 * math.tanh((-0.68 - wz) / 0.14)
            v.co = Vector((max(x_start, wx), wy, wz))
        bmesh.ops.recalc_face_normals(bm_fit, faces=bm_fit.faces[:])
        bm_fit.to_mesh(master_bone.data)
    finally:
        bm_fit.free()
    master_bone.matrix_world = Matrix.Identity(4)

    # Build ONE cohesive tapered cranial Petrous Pyramid + Tympanic Sheath (NO spherical blobs!)
    # enclosing enlarged 1.18x inner ear, eardrum rim, and medial auditory canal cleanly.
    coch_cen = (c_lo + c_hi) * 0.5
    bm_cradle = bmesh.new()
    bmesh.ops.create_cube(bm_cradle, size=1.0)
    bmesh.ops.subdivide_edges(bm_cradle, edges=bm_cradle.edges[:], cuts=10, use_grid_fill=True)

    # Key x stations: lateral tympanic sheath (x_start) -> tympanic/eardrum (+0.08) -> cochlea/vestibule (+0.72) -> petrous apex (x_med)
    for v in bm_cradle.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0  # -1..+1
        tx = nx * 0.5 + 0.5  # 0 (lateral) .. 1 (medial)
        x = x_start + tx * (x_med - 0.02 - x_start)

        # Piecewise-smooth anatomical bounds along petrous pyramid axis
        if tx < 0.34:
            # Lateral tympanic bone cuff wrapping Auditory_Canal_Front & Eardrum annulus cleanly
            u = tx / 0.34
            s = u * u * (3.0 - 2.0 * u)
            y_lo = -0.14 * (1.0 - s) + (-0.36) * s
            y_hi = 0.72 * (1.0 - s) + 0.88 * s
            z_lo = -0.42 * (1.0 - s) + (-0.46) * s
            z_hi = 0.30 * (1.0 - s) + 0.56 * s
        elif tx < 0.68:
            # Middle/inner ear petrous pyramid: thick posterior cortical wall behind Anterior Canal + full Cochlea floor
            u = (tx - 0.34) / 0.34
            s = u * u * (3.0 - 2.0 * u)
            y_lo = -0.36 * (1.0 - s) + (c_lo.y - 0.17) * s
            y_hi = 0.88 * (1.0 - s) + max(v_hi.y + 0.28, 1.04) * s
            z_lo = -0.46 * (1.0 - s) + min(c_lo.z - 0.14, -0.36) * s
            z_hi = 0.56 * (1.0 - s) + max(v_hi.z + 0.10, 0.82) * s
        else:
            # Taper inward smoothly toward blunt medial petrous apex enclosing IAM / CN VIII
            u = (tx - 0.68) / 0.32
            s = u * u * (3.0 - 2.0 * u)
            y_lo = (c_lo.y - 0.17) * (1.0 - s) + (-0.38) * s
            y_hi = max(v_hi.y + 0.28, 1.04) * (1.0 - s) + 0.44 * s
            z_lo = min(c_lo.z - 0.14, -0.36) * (1.0 - s) + (-0.22) * s
            z_hi = max(v_hi.z + 0.10, 0.82) * (1.0 - s) + 0.34 * s

        # Preserve thick solid superior-posterior cortical bone wall behind semicircular canals
        crest_taper = 1.0 - 0.06 * max(0.0, nz) * min(1.0, max(0.0, (tx - 0.28) / 0.52))
        y_scale = crest_taper if ny > 0.0 else 1.0
        if ny <= 0.0:
            round_env = math.sqrt(max(0.55, 1.0 - 0.10 * (nx ** 4) - 0.06 * (ny ** 4) - 0.08 * (nz ** 4)))
        else:
            round_env = math.sqrt(max(0.68, 1.0 - 0.10 * (nx ** 4) - 0.06 * (ny ** 4) - 0.08 * (nz ** 4)))
        y_mid = 0.5 * (y_lo + y_hi)
        z_mid = 0.5 * (z_lo + z_hi)
        y = y_mid + ny * 0.5 * (y_hi - y_lo) * y_scale * round_env
        z = z_mid + nz * 0.5 * (z_hi - z_lo) * round_env

        # Subtle osteological cranial ridge/fossa relief so union blends organically with FJ6478
        if abs(nx) < 0.96:
            relief = 0.022 * math.sin(x * 7.2 + y * 5.8) * math.cos(z * 6.5) + 0.012 * math.sin(x * 13.5 - y * 10.5)
            y += ny * relief
            z += nz * relief * 0.7
        v.co = Vector((max(x_start, x), y, z))

    cradle_ob = new_mesh_object("_Petrous_Cradle", bm_cradle, col)
    boolean_op(master_bone, cradle_ob, operation="UNION", solver="FLOAT")
    bpy.data.objects.remove(cradle_ob, do_unlink=True)

    _select_only([master_bone], active=master_bone)
    m_vox = master_bone.modifiers.new("VoxelMaster", "REMESH")
    m_vox.mode = "VOXEL"
    m_vox.voxel_size = 0.016
    m_vox.use_smooth_shade = True
    m_sm = master_bone.modifiers.new("GentleSmooth", "SMOOTH")
    m_sm.factor = 0.45
    m_sm.iterations = 2
    m_csm = master_bone.modifiers.new("CorrectiveMaster", "CORRECTIVE_SMOOTH")
    m_csm.factor = 0.44
    m_csm.iterations = 5
    m_csm.smooth_type = "LENGTH_WEIGHTED"
    for mod in (m_vox, m_sm, m_csm):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    cleanup_bmesh_object(master_bone)
    keep_largest_islands(master_bone, min_ratio=0.10)

    back = master_bone
    back.name = "Temporal_Bone_Back"
    back.data.name = "Temporal_Bone_Back"

    bm_clip = bmesh.new()
    bmesh.ops.create_cube(bm_clip, size=1.0)
    y_lo = -3.5
    y_hi = y_cut_bone
    for v in bm_clip.verts:
        v.co = Vector((
            v.co.x * 5.0 + 0.4,
            y_lo + (v.co.y + 0.5) * (y_hi - y_lo),
            v.co.z * 5.0,
        ))
    clip_ob = new_mesh_object("_Clip_Temporal_Bone_Back", bm_clip, col)
    boolean_op(back, clip_ob, operation="DIFFERENCE", solver="FLOAT")
    bpy.data.objects.remove(clip_ob, do_unlink=True)

    for c in cutters.values():
        boolean_op(back, c, operation="DIFFERENCE", solver="FLOAT")

    apply_voxel_smooth_decimate(back, voxel_size=0.015, smooth_iters=3, decimate_ratio=0.34)
    keep_largest_islands(back, min_ratio=0.10)

    bm_m = bmesh.new()
    try:
        bm_m.from_mesh(back.data)
        bm_m.verts.ensure_lookup_table()
        rim_pts = []
        for v in bm_m.verts:
            on_cut = v.co.y < y_cut_bone + 0.025
            if not on_cut:
                rim_pts.append(v.co.copy())
        if rim_pts:
            kd = KDTree(len(rim_pts))
            for idx, pt in enumerate(rim_pts):
                kd.insert(pt, idx)
            kd.balance()
            vals = []
            for v in bm_m.verts:
                on_cut = v.co.y < y_cut_bone + 0.025
                if not on_cut:
                    vals.append(1.0)
                else:
                    _, _, dist = kd.find(v.co)
                    t = max(0.0, min(1.0, (dist - 0.044) / 0.048))
                    vals.append(1.0 - (t * t * (3.0 - 2.0 * t)))
        else:
            vals = [1.0] * len(bm_m.verts)
    finally:
        bm_m.free()
    set_float_attribute(back, "cortical_mask", vals)

    return back


def build_soft_tissue_cutaway(col: bpy.types.Collection, canal_cutter: bpy.types.Object,
                              pinna_meatus: Vector, x_lat: float, x_med: float,
                              v_cen_x: float, v_hi_z: float, y_cut_bone: float) -> bpy.types.Object:
    """Build organic sculpted scalp/skin/cartilage head cutaway framing Pinna and abutting Temporal Bone."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=10, use_grid_fill=True)

    x_left = pinna_meatus.x - 0.05
    x_right = x_lat + 0.004
    y_cut_skin = y_cut_bone - 0.024
    y_back = 0.92

    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        tx = nx * 0.5 + 0.5
        _, bone_top = _temporal_z_bounds(x_lat, x_lat, x_med, v_cen_x, v_hi_z)
        # Feathered scalp crown rising smoothly above pinna; extended lower neck base sealing beneath fat pad
        z_top = 0.96 * (1.0 - 0.14 * (1.0 - tx) ** 2) + 0.04 * math.sin(math.pi * tx)
        z_bot = -1.06 + 0.08 * ((1.0 - tx) ** 2) + 0.04 * tx
        if abs(nz) > 0.45:
            z_top = min(z_top, bone_top + 0.06 if tx > 0.55 else z_top)

        # Round anterior/posterior and outer silhouette organically while sealing bottom void
        corner = math.sqrt(max(0.45, 1.0 - 0.12 * (nx ** 4) - 0.08 * (nz ** 4)))
        z_mid = 0.5 * (z_top + z_bot)
        z = z_mid + nz * 0.5 * (z_top - z_bot) * corner

        x_l = x_left
        if abs(z - pinna_meatus.z) < 0.36:
            recess_x = pinna_meatus.x + 0.02 * math.cos(((z - pinna_meatus.z) / 0.36) * math.pi * 0.5)
            x_l = max(x_l, recess_x)
        x = x_l + tx * (x_right - x_l)

        y = y_cut_skin + (ny * 0.5 + 0.5) * (y_back - y_cut_skin)
        # Taper superior scalp crown backward subtly & bevel non-cut boundaries
        if ny > -0.88:
            taper = max(0.0, (abs(nz) - 0.55) / 0.45) * 0.14
            y -= taper
        v.co = Vector((x, y, z))

    ob = new_mesh_object("Soft_Tissue_Cutaway", bm, col)
    try:
        boolean_op(ob, canal_cutter, operation="DIFFERENCE", solver="EXACT")
    except (AssertionError, RuntimeError):
        boolean_op(ob, canal_cutter, operation="DIFFERENCE", solver="FLOAT")
    apply_voxel_smooth_decimate(ob, voxel_size=0.024, smooth_iters=3, decimate_ratio=0.24)

    # Mark epidermis skin rind & lateral fibrocartilage cuff for multi-tissue baking
    bm_m = bmesh.new()
    try:
        bm_m.from_mesh(ob.data)
        bm_m.verts.ensure_lookup_table()
        non_cut_pts = [v.co.copy() for v in bm_m.verts if v.co.y > y_cut_skin + 0.028]
        kd = KDTree(len(non_cut_pts)) if non_cut_pts else None
        if kd:
            for idx, pt in enumerate(non_cut_pts):
                kd.insert(pt, idx)
            kd.balance()

        skin_vals, cart_vals = [], []
        for v in bm_m.verts:
            on_cut = v.co.y <= y_cut_skin + 0.028
            if not on_cut or kd is None:
                skin_vals.append(1.0)
            else:
                _, _, dist = kd.find(v.co)
                t = max(0.0, min(1.0, (dist - 0.025) / 0.032))
                skin_vals.append(1.0 - t)

            # Fibrocartilage band encircling outer third of auditory canal cut face
            rad_canal = math.hypot(v.co.y - pinna_meatus.y, v.co.z - pinna_meatus.z)
            in_cart_x = (pinna_meatus.x - 0.08 <= v.co.x <= x_lat + 0.05)
            if on_cut and in_cart_x and 0.14 <= rad_canal <= 0.28:
                c = 1.0 - abs(rad_canal - 0.21) / 0.07
                cart_vals.append(max(0.0, min(1.0, c)))
            else:
                cart_vals.append(0.0)
    finally:
        bm_m.free()
    set_float_attribute(ob, "skin_rim", skin_vals)
    set_float_attribute(ob, "cartilage_zone", cart_vals)
    return ob


def build_subcutaneous_fat(col: bpy.types.Collection, canal_cutter: bpy.types.Object,
                           x_lat: float, pinna_meatus: Vector, y_cut_bone: float) -> bpy.types.Object:
    """Build superior & inferior lobulated adipose pads embedded proud of Soft_Tissue_Cutaway."""
    bm = bmesh.new()
    y_front = y_cut_bone - 0.036  # proud of Soft_Tissue_Cutaway (y_cut_bone - 0.024) by 0.012 BU
    y_back = y_cut_bone + 0.14

    def add_pad(cx: float, cz: float, rx: float, rz: float) -> None:
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=3, radius=1.0)
        for v in tmp.verts:
            vx, vy, vz = v.co.x, v.co.y, v.co.z
            # Flatten anterior surface cleanly into a beveled surgical cut pad
            y = y_front + (vy * 0.5 + 0.5) * (y_back - y_front)
            if vy < -0.15:
                y = y_front + 0.004 * (vx ** 2 + vz ** 2)
            lobe = 1.0 + 0.08 * math.sin(vx * 5.0 + vz * 4.0)
            v.co = Vector((cx + vx * rx * lobe, y, cz + vz * rz * lobe))
        for f in tmp.faces:
            vs = [bm.verts.new(v.co) for v in f.verts]
            bm.faces.new(vs)
        tmp.free()

    # Superior adipose pad & inferior parotid/subcutaneous adipose pad abutting lateral canal & temporal bone
    add_pad(x_lat - 0.04, pinna_meatus.z + 0.54, rx=0.20, rz=0.28)
    add_pad(x_lat - 0.02, pinna_meatus.z - 0.50, rx=0.22, rz=0.30)

    ob = new_mesh_object("Subcutaneous_Fat", bm, col)
    boolean_op(ob, canal_cutter, operation="DIFFERENCE", solver="FLOAT")
    apply_voxel_smooth_decimate(ob, voxel_size=0.018, smooth_iters=2, decimate_ratio=0.28)
    return ob


def build_inferior_muscle(col: bpy.types.Collection,
                          x_lat: float, x_med: float, v_cen_x: float, v_hi_z: float,
                          eust_start: Vector, y_cut_bone: float) -> bpy.types.Object:
    """Build solid sculpted striated neck/pharyngeal muscle wedge cradling behind/below Eustachian tube."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=8, use_grid_fill=True)

    y_front = y_cut_bone + 0.008  # cleanly behind Eustachian_Tube & offset from bone/skin
    y_back = 0.86
    x0 = x_lat + 0.02
    x1 = eust_start.x + 0.86

    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        tx = nx * 0.5 + 0.5
        tz = nz * 0.5 + 0.5
        x = x0 + tx * (x1 - x0)
        z_bone_bot, _ = _temporal_z_bounds(min(x, x_med), x_lat, x_med, v_cen_x, v_hi_z)
        # Upper edge tucks cleanly into the temporal bone floor & follows Eustachian slope
        z_top = max(z_bone_bot + 0.05, eust_start.z - 0.05 - 0.92 * max(0.0, (x - eust_start.x) / 0.88))
        z_bot = -0.76 - 0.30 * (tx ** 1.15)
        corner = math.sqrt(max(0.28, 1.0 - 0.18 * (nx ** 4) - 0.12 * (nz ** 4)))
        z_mid = 0.5 * (z_top + z_bot)
        z = z_mid + (tz - 0.5) * (z_top - z_bot) * corner

        y = y_front + (ny * 0.5 + 0.5) * (y_back - y_front)
        if ny < -0.85:
            # Subtle organic striated muscle bundle ridges on cut face
            y += 0.014 * math.sin((x + z * 0.85) * 18.0)
        v.co = Vector((x, y, z))

    ob = new_mesh_object("Inferior_Muscle", bm, col)
    apply_subsurf(ob, levels=1)
    return ob


def build_tympanic_cavity_lining(col: bpy.types.Collection, ed_center: Vector,
                                 m_hi: Vector, i_hi: Vector, oss_cen: Vector,
                                 y_cut_bone: float,
                                 labyrinth_avoid: list[bpy.types.Object],
                                 middle_avoid: list[bpy.types.Object]) -> bpy.types.Object:
    """Silky-smooth dark-maroon mucosal cushion behind ossicles (BVH soft-repulsion + Subsurf, 0 holes/serration)."""
    from mathutils.bvhtree import BVHTree

    def _merged_bvh(objs: list[bpy.types.Object]) -> BVHTree:
        bm_c = bmesh.new()
        for src in objs:
            if src is None or src.type != "MESH":
                continue
            bm_p = bmesh.new()
            bm_p.from_mesh(src.data)
            bm_p.transform(src.matrix_world)
            tmp_m = bpy.data.meshes.new("_tmp_bvh_m")
            bm_p.to_mesh(tmp_m)
            bm_p.free()
            bm_c.from_mesh(tmp_m)
            bpy.data.meshes.remove(tmp_m)
        bmesh.ops.triangulate(bm_c, faces=bm_c.faces)
        tree = BVHTree.FromBMesh(bm_c)
        bm_c.free()
        return tree

    lab_bvh = _merged_bvh(labyrinth_avoid)
    mid_bvh = _merged_bvh(middle_avoid)

    u_steps, v_steps = 22, 18
    rx, rz = 0.175, 0.27
    cx, cz = ed_center.x + 0.175, ed_center.z + 0.025
    y_rim = y_cut_bone + 0.045
    y_deep = y_cut_bone + 0.31

    f_pts: list[list[Vector]] = []
    dome_grid: list[list[float]] = []
    for iv in range(v_steps):
        tv = iv / (v_steps - 1)
        phi = (tv - 0.5) * math.pi * 0.88
        row_p, row_d = [], []
        for iu in range(u_steps):
            tu = iu / (u_steps - 1)
            th = (tu - 0.5) * math.pi * 0.88
            px = cx + math.sin(th) * math.cos(phi) * rx
            pz = cz + math.sin(phi) * rz
            dome = math.cos(th) * math.cos(phi)
            py = y_rim + dome * (y_deep - y_rim)
            row_p.append(Vector((px, py, pz)))
            row_d.append(dome)
        f_pts.append(row_p)
        dome_grid.append(row_d)

    def _is_inside(bvh: BVHTree, p: Vector) -> bool:
        hit = bvh.ray_cast(p, Vector((0.37, 0.61, 0.70)).normalized(), 2.0)
        if hit[0] is not None and hit[1].dot(Vector((0.37, 0.61, 0.70))) > 0.0:
            return True
        return False

    for it_rep in range(10):
        for iv in range(v_steps):
            for iu in range(u_steps):
                p = f_pts[iv][iu]
                loc_l, _, _, dist_l = lab_bvh.find_nearest(p)
                if loc_l is not None and (dist_l < 0.038 or _is_inside(lab_bvh, p)):
                    out_dir = Vector((-1.0, 0.15, -0.08)).normalized()
                    if dist_l > 1e-5 and not _is_inside(lab_bvh, p):
                        cand = (p - loc_l).normalized()
                        if cand.x <= -0.15:
                            out_dir = (cand * 0.6 + Vector((-1.0, 0.1, 0.0)) * 0.4).normalized()
                    push = max(0.004, 0.042 - dist_l) if not _is_inside(lab_bvh, p) else dist_l + 0.042
                    p = p + out_dir * push
                    f_pts[iv][iu] = p

                loc_m, _, _, dist_m = mid_bvh.find_nearest(p)
                if loc_m is not None and (dist_m < 0.018 or _is_inside(mid_bvh, p)):
                    if p.x < 0.28:
                        esc = Vector((0.86, 0.50, 0.06)).normalized()
                    elif p.z < ed_center.z - 0.18 and loc_m.z < p.z + 0.04:
                        esc = Vector((-0.10, 0.65, 0.75)).normalized()
                    else:
                        esc = Vector((0.20, 0.96, 0.06)).normalized()
                    if dist_m > 1e-5 and not _is_inside(mid_bvh, p) and p.x >= 0.28:
                        cand = (p - loc_m).normalized()
                        esc = (cand * 0.65 + esc * 0.35).normalized()
                    push = max(0.004, 0.020 - dist_m) if not _is_inside(mid_bvh, p) else dist_m + 0.022
                    p = p + esc * push
                    f_pts[iv][iu] = p

        if it_rep < 7:
            for _sm in range(2):
                next_pts = [[pt.copy() for pt in row] for row in f_pts]
                for iv in range(1, v_steps - 1):
                    for iu in range(1, u_steps - 1):
                        avg = (f_pts[iv - 1][iu] + f_pts[iv + 1][iu] + f_pts[iv][iu - 1] + f_pts[iv][iu + 1]) * 0.25
                        next_pts[iv][iu] = f_pts[iv][iu].lerp(avg, 0.35)
                f_pts = next_pts

    b_pts: list[list[Vector]] = []
    for iv in range(v_steps):
        row_b = []
        for iu in range(u_steps):
            thick_local = 0.044 * (0.55 + 0.45 * dome_grid[iv][iu])
            pb = f_pts[iv][iu] + Vector((0.0, thick_local, 0.0))
            loc_l, _, _, dist_l = lab_bvh.find_nearest(pb)
            if loc_l is not None and (dist_l < 0.032 or _is_inside(lab_bvh, pb)):
                push = max(0.004, 0.036 - dist_l) if not _is_inside(lab_bvh, pb) else dist_l + 0.036
                pb = pb + Vector((-1.0, 0.05, 0.0)).normalized() * push
            loc_m2, _, _, dist_m2 = mid_bvh.find_nearest(pb)
            if loc_m2 is not None and (dist_m2 < 0.016 or _is_inside(mid_bvh, pb)):
                esc2 = Vector((0.86, 0.50, 0.06)).normalized() if pb.x < 0.28 else Vector((0.15, 0.96, 0.05)).normalized()
                push = max(0.003, 0.018 - dist_m2) if not _is_inside(mid_bvh, pb) else dist_m2 + 0.020
                pb = pb + esc2 * push
            row_b.append(pb)
        b_pts.append(row_b)

    bm = bmesh.new()
    f_grid = [[bm.verts.new(p) for p in row] for row in f_pts]
    b_grid = [[bm.verts.new(p) for p in row] for row in b_pts]

    for iv in range(v_steps - 1):
        for iu in range(u_steps - 1):
            bm.faces.new((f_grid[iv][iu], f_grid[iv][iu + 1], f_grid[iv + 1][iu + 1], f_grid[iv + 1][iu]))
            bm.faces.new((b_grid[iv][iu], b_grid[iv + 1][iu], b_grid[iv + 1][iu + 1], b_grid[iv][iu + 1]))
    for iu in range(u_steps - 1):
        bm.faces.new((f_grid[0][iu], b_grid[0][iu], b_grid[0][iu + 1], f_grid[0][iu + 1]))
        bm.faces.new((f_grid[-1][iu], f_grid[-1][iu + 1], b_grid[-1][iu + 1], b_grid[-1][iu]))
    for iv in range(v_steps - 1):
        bm.faces.new((f_grid[iv][0], f_grid[iv + 1][0], b_grid[iv + 1][0], b_grid[iv][0]))
        bm.faces.new((f_grid[iv][-1], b_grid[iv][-1], b_grid[iv + 1][-1], f_grid[iv + 1][-1]))

    ob = new_mesh_object("Tympanic_Cavity_Lining", bm, col)
    cleanup_bmesh_object(ob)
    apply_subsurf(ob, levels=1)
    return ob


# ---------------------------------------------------------------------------
# Ultra-Refined Medical Shaders (Trabecular Bone, Fat, Muscle, Frosted Eardrum)
# ---------------------------------------------------------------------------

def _make_pro_materials() -> dict[str, bpy.types.Material]:
    mats: dict[str, bpy.types.Material] = {}

    def base_mat(name: str) -> tuple[bpy.types.Material, bpy.types.NodeTree, bpy.types.Node]:
        m = bpy.data.materials.new(name)
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        mats[name] = m
        return m, nt, bsdf

    # 1. Mat_Skin_Pinna: warm rosy skin + concha AO crevices + delicate capillary veins + crisp pore bump
    _, nt, bsdf = base_mat("Mat_Skin_Pinna")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    noise_macro = nt.nodes.new("ShaderNodeTexNoise")
    noise_macro.inputs["Scale"].default_value = 18.0
    noise_macro.inputs["Detail"].default_value = 6.0
    noise_pore = nt.nodes.new("ShaderNodeTexNoise")
    noise_pore.inputs["Scale"].default_value = 75.0
    noise_pore.inputs["Detail"].default_value = 10.0
    mix_skin_bump = nt.nodes.new("ShaderNodeMix")
    mix_skin_bump.data_type = "FLOAT"
    mix_skin_bump.inputs["Factor"].default_value = 0.35

    # Faint subdermal capillary venules via warped Voronoi border
    n_vwarp = nt.nodes.new("ShaderNodeTexNoise")
    n_vwarp.inputs["Scale"].default_value = 14.0
    mix_vvec = nt.nodes.new("ShaderNodeMix")
    mix_vvec.data_type = "VECTOR"
    mix_vvec.inputs["Factor"].default_value = 0.08
    vor_vein = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_vein.inputs["Scale"].default_value = 24.0
    vor_vein.feature = "DISTANCE_TO_EDGE"
    vein_ramp = nt.nodes.new("ShaderNodeValToRGB")
    vein_ramp.color_ramp.elements[0].color = (0.58, 0.20, 0.22, 1.0)
    vein_ramp.color_ramp.elements[0].position = 0.00
    vein_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    vein_ramp.color_ramp.elements[1].position = 0.045

    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 12
    ao.inputs["Distance"].default_value = 0.36
    ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ao_ramp.color_ramp.elements[0].color = (0.36, 0.14, 0.12, 1.0)
    ao_ramp.color_ramp.elements[0].position = 0.22
    ao_ramp.color_ramp.elements[1].color = (1.0, 0.98, 0.96, 1.0)
    ao_ramp.color_ramp.elements[1].position = 0.85

    skin_ramp = nt.nodes.new("ShaderNodeValToRGB")
    skin_ramp.color_ramp.elements[0].color = (0.70, 0.43, 0.34, 1.0)
    skin_ramp.color_ramp.elements[1].color = (0.84, 0.59, 0.48, 1.0)

    pt_ramp = nt.nodes.new("ShaderNodeValToRGB")
    pt_ramp.color_ramp.elements[0].color = (0.86, 0.68, 0.64, 1.0)
    pt_ramp.color_ramp.elements[0].position = 0.42
    pt_ramp.color_ramp.elements[1].color = (1.05, 1.01, 0.99, 1.0)
    pt_ramp.color_ramp.elements[1].position = 0.60

    mix_vein = nt.nodes.new("ShaderNodeMix")
    mix_vein.data_type = "RGBA"
    mix_vein.blend_type = "MULTIPLY"
    mix_vein.inputs["Factor"].default_value = 0.30

    mix1 = nt.nodes.new("ShaderNodeMix")
    mix1.data_type = "RGBA"
    mix1.blend_type = "MULTIPLY"
    mix1.inputs["Factor"].default_value = 0.92
    mix2 = nt.nodes.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    mix2.blend_type = "MULTIPLY"
    mix2.inputs["Factor"].default_value = 0.48

    rough_ramp = nt.nodes.new("ShaderNodeValToRGB")
    rough_ramp.color_ramp.elements[0].color = (0.42, 0.42, 0.42, 1.0)
    rough_ramp.color_ramp.elements[1].color = (0.62, 0.62, 0.62, 1.0)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.19
    bump.inputs["Distance"].default_value = 0.008

    nt.links.new(tc.outputs["Object"], noise_macro.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], noise_pore.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], n_vwarp.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], mix_vvec.inputs["A"])
    nt.links.new(n_vwarp.outputs["Color"], mix_vvec.inputs["B"])
    nt.links.new(mix_vvec.outputs["Result"], vor_vein.inputs["Vector"])
    nt.links.new(vor_vein.outputs["Distance"], vein_ramp.inputs["Fac"])

    nt.links.new(noise_macro.outputs["Fac"], skin_ramp.inputs["Fac"])
    nt.links.new(skin_ramp.outputs["Color"], mix_vein.inputs["A"])
    nt.links.new(vein_ramp.outputs["Color"], mix_vein.inputs["B"])
    nt.links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])
    nt.links.new(geom.outputs["Pointiness"], pt_ramp.inputs["Fac"])
    nt.links.new(mix_vein.outputs["Result"], mix1.inputs["A"])
    nt.links.new(ao_ramp.outputs["Color"], mix1.inputs["B"])
    nt.links.new(mix1.outputs["Result"], mix2.inputs["A"])
    nt.links.new(pt_ramp.outputs["Color"], mix2.inputs["B"])
    nt.links.new(mix2.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(noise_macro.outputs["Fac"], rough_ramp.inputs["Fac"])
    nt.links.new(rough_ramp.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(noise_pore.outputs["Fac"], mix_skin_bump.inputs["A"])
    nt.links.new(noise_macro.outputs["Fac"], mix_skin_bump.inputs["B"])
    nt.links.new(mix_skin_bump.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.44

    # 2. Mat_Temporal_Bone: osteological aged ivory cortical bone + Haversian grain + trabecular marrow cut
    _, nt, bsdf = base_mat("Mat_Temporal_Bone")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom_b = nt.nodes.new("ShaderNodeNewGeometry")
    attr_cort = nt.nodes.new("ShaderNodeAttribute")
    attr_cort.attribute_name = "cortical_mask"
    ao_b = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_b.samples = 12
    ao_b.inputs["Distance"].default_value = 0.40

    noise_warp = nt.nodes.new("ShaderNodeTexNoise")
    noise_warp.inputs["Scale"].default_value = 12.0
    noise_warp.inputs["Detail"].default_value = 5.0
    mix_vec = nt.nodes.new("ShaderNodeMix")
    mix_vec.data_type = "VECTOR"
    mix_vec.inputs["Factor"].default_value = 0.18

    vor1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor1.inputs["Scale"].default_value = 18.0
    vor1.feature = "DISTANCE_TO_EDGE"
    vor2 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor2.inputs["Scale"].default_value = 36.0
    vor2.feature = "DISTANCE_TO_EDGE"

    mix_trab = nt.nodes.new("ShaderNodeMix")
    mix_trab.data_type = "FLOAT"
    mix_trab.inputs["Factor"].default_value = 0.36

    # CORRECT POLARITY: 0.00-0.11 = ivory trabecular bone struts; 0.15-0.32 = recessed dark marrow hollows
    marrow_ramp = nt.nodes.new("ShaderNodeValToRGB")
    marrow_ramp.color_ramp.elements[0].color = (0.86, 0.78, 0.64, 1.0)
    marrow_ramp.color_ramp.elements[0].position = 0.08
    e_wall = marrow_ramp.color_ramp.elements.new(0.14)
    e_wall.color = (0.40, 0.28, 0.19, 1.0)
    marrow_ramp.color_ramp.elements[2].color = (0.10, 0.068, 0.050, 1.0)
    marrow_ramp.color_ramp.elements[2].position = 0.26

    # Osteological cortical bone: macro aged ivory blotches + anisotropic Haversian canal striations + periosteal pores
    noise_c = nt.nodes.new("ShaderNodeTexNoise")
    noise_c.inputs["Scale"].default_value = 6.5
    noise_c.inputs["Detail"].default_value = 6.0
    map_hav = nt.nodes.new("ShaderNodeMapping")
    map_hav.inputs["Scale"].default_value = (3.0, 1.0, 1.0)
    noise_hav = nt.nodes.new("ShaderNodeTexNoise")
    noise_hav.inputs["Scale"].default_value = 14.0
    noise_hav.inputs["Detail"].default_value = 8.0
    mix_cbone = nt.nodes.new("ShaderNodeMix")
    mix_cbone.data_type = "FLOAT"
    mix_cbone.inputs["Factor"].default_value = 0.34

    cort_ramp = nt.nodes.new("ShaderNodeValToRGB")
    cort_ramp.color_ramp.elements[0].color = (0.58, 0.47, 0.34, 1.0)
    cort_ramp.color_ramp.elements[0].position = 0.28
    e_mid = cort_ramp.color_ramp.elements.new(0.54)
    e_mid.color = (0.76, 0.67, 0.53, 1.0)
    cort_ramp.color_ramp.elements[2].color = (0.85, 0.78, 0.66, 1.0)
    cort_ramp.color_ramp.elements[2].position = 0.80

    pt_b_ramp = nt.nodes.new("ShaderNodeValToRGB")
    pt_b_ramp.color_ramp.elements[0].color = (0.90, 0.86, 0.80, 1.0)
    pt_b_ramp.color_ramp.elements[0].position = 0.42
    pt_b_ramp.color_ramp.elements[1].color = (1.06, 1.04, 1.01, 1.0)
    pt_b_ramp.color_ramp.elements[1].position = 0.60

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_ao_b = nt.nodes.new("ShaderNodeMix")
    mix_ao_b.data_type = "RGBA"
    mix_ao_b.blend_type = "MULTIPLY"
    mix_ao_b.inputs["Factor"].default_value = 0.78
    mix_pt_b = nt.nodes.new("ShaderNodeMix")
    mix_pt_b.data_type = "RGBA"
    mix_pt_b.blend_type = "MULTIPLY"
    mix_pt_b.inputs["Factor"].default_value = 0.38

    # Cut face trabecular roughness (0.42..0.90) vs dry outer cortical roughness (0.58..0.74)
    rough_trab = nt.nodes.new("ShaderNodeValToRGB")
    rough_trab.color_ramp.elements[0].color = (0.42, 0.42, 0.42, 1.0)
    rough_trab.color_ramp.elements[0].position = 0.08
    rough_trab.color_ramp.elements[1].color = (0.90, 0.90, 0.90, 1.0)
    rough_trab.color_ramp.elements[1].position = 0.24
    rough_cort = nt.nodes.new("ShaderNodeValToRGB")
    rough_cort.color_ramp.elements[0].color = (0.58, 0.58, 0.58, 1.0)
    rough_cort.color_ramp.elements[1].color = (0.74, 0.74, 0.74, 1.0)
    mix_rough = nt.nodes.new("ShaderNodeMix")
    mix_rough.data_type = "FLOAT"

    # Outer cortical micro-pitting + Haversian grain blended with cut-face trabecular relief
    noise_peri = nt.nodes.new("ShaderNodeTexNoise")
    noise_peri.inputs["Scale"].default_value = 48.0
    noise_peri.inputs["Detail"].default_value = 10.0
    mix_peri = nt.nodes.new("ShaderNodeMix")
    mix_peri.data_type = "FLOAT"
    mix_peri.inputs["Factor"].default_value = 0.45
    cort_bump_scale = nt.nodes.new("ShaderNodeMath")
    cort_bump_scale.operation = "MULTIPLY"
    cort_bump_scale.inputs[1].default_value = 0.32

    bump_trab = nt.nodes.new("ShaderNodeMapRange")
    bump_trab.inputs["From Min"].default_value = 0.08
    bump_trab.inputs["From Max"].default_value = 0.24
    bump_trab.inputs["To Min"].default_value = 1.0
    bump_trab.inputs["To Max"].default_value = 0.0
    mix_bump_all = nt.nodes.new("ShaderNodeMix")
    mix_bump_all.data_type = "FLOAT"
    bump_b = nt.nodes.new("ShaderNodeBump")
    bump_b.inputs["Strength"].default_value = 0.85
    bump_b.inputs["Distance"].default_value = 0.018

    nt.links.new(tc.outputs["Object"], noise_warp.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], mix_vec.inputs["A"])
    nt.links.new(noise_warp.outputs["Color"], mix_vec.inputs["B"])
    nt.links.new(mix_vec.outputs["Result"], vor1.inputs["Vector"])
    nt.links.new(mix_vec.outputs["Result"], vor2.inputs["Vector"])
    nt.links.new(vor1.outputs["Distance"], mix_trab.inputs["A"])
    nt.links.new(vor2.outputs["Distance"], mix_trab.inputs["B"])
    nt.links.new(mix_trab.outputs["Result"], marrow_ramp.inputs["Fac"])

    nt.links.new(tc.outputs["Object"], noise_c.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], map_hav.inputs["Vector"])
    nt.links.new(map_hav.outputs["Vector"], noise_hav.inputs["Vector"])
    nt.links.new(noise_c.outputs["Fac"], mix_cbone.inputs["A"])
    nt.links.new(noise_hav.outputs["Fac"], mix_cbone.inputs["B"])
    nt.links.new(mix_cbone.outputs["Result"], cort_ramp.inputs["Fac"])

    nt.links.new(attr_cort.outputs["Fac"], mix_col.inputs["Factor"])
    nt.links.new(marrow_ramp.outputs["Color"], mix_col.inputs["A"])
    nt.links.new(cort_ramp.outputs["Color"], mix_col.inputs["B"])
    nt.links.new(mix_col.outputs["Result"], mix_ao_b.inputs["A"])
    nt.links.new(ao_b.outputs["AO"], mix_ao_b.inputs["B"])
    nt.links.new(geom_b.outputs["Pointiness"], pt_b_ramp.inputs["Fac"])
    nt.links.new(mix_ao_b.outputs["Result"], mix_pt_b.inputs["A"])
    nt.links.new(pt_b_ramp.outputs["Color"], mix_pt_b.inputs["B"])
    nt.links.new(mix_pt_b.outputs["Result"], bsdf.inputs["Base Color"])

    nt.links.new(mix_trab.outputs["Result"], rough_trab.inputs["Fac"])
    nt.links.new(tc.outputs["Object"], noise_peri.inputs["Vector"])
    nt.links.new(noise_peri.outputs["Fac"], rough_cort.inputs["Fac"])
    nt.links.new(attr_cort.outputs["Fac"], mix_rough.inputs["Factor"])
    nt.links.new(rough_trab.outputs["Color"], mix_rough.inputs["A"])
    nt.links.new(rough_cort.outputs["Color"], mix_rough.inputs["B"])
    nt.links.new(mix_rough.outputs["Result"], bsdf.inputs["Roughness"])

    nt.links.new(mix_trab.outputs["Result"], bump_trab.inputs["Value"])
    nt.links.new(noise_peri.outputs["Fac"], mix_peri.inputs["A"])
    nt.links.new(noise_hav.outputs["Fac"], mix_peri.inputs["B"])
    nt.links.new(mix_peri.outputs["Result"], cort_bump_scale.inputs[0])
    nt.links.new(attr_cort.outputs["Fac"], mix_bump_all.inputs["Factor"])
    nt.links.new(bump_trab.outputs["Result"], mix_bump_all.inputs["A"])
    nt.links.new(cort_bump_scale.outputs["Value"], mix_bump_all.inputs["B"])
    nt.links.new(mix_bump_all.outputs["Result"], bump_b.inputs["Height"])
    nt.links.new(bump_b.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.38

    # 3. Mat_Soft_Tissue_Skin: epidermis skin rind + rosy dermis + lateral ear canal cartilage cuff
    _, nt, bsdf = base_mat("Mat_Soft_Tissue_Skin")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    a_rim = nt.nodes.new("ShaderNodeAttribute")
    a_rim.attribute_name = "skin_rim"
    a_cart = nt.nodes.new("ShaderNodeAttribute")
    a_cart.attribute_name = "cartilage_zone"
    ao_st = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_st.samples = 6
    ao_st.inputs["Distance"].default_value = 0.28
    n_st = nt.nodes.new("ShaderNodeTexNoise")
    n_st.inputs["Scale"].default_value = 28.0
    n_st.inputs["Detail"].default_value = 6.0

    derm_ramp = nt.nodes.new("ShaderNodeValToRGB")
    derm_ramp.color_ramp.elements[0].color = (0.58, 0.30, 0.26, 1.0)
    derm_ramp.color_ramp.elements[1].color = (0.76, 0.45, 0.39, 1.0)
    ep_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ep_ramp.color_ramp.elements[0].color = (0.78, 0.54, 0.44, 1.0)
    ep_ramp.color_ramp.elements[1].color = (0.90, 0.69, 0.58, 1.0)

    mix_st1 = nt.nodes.new("ShaderNodeMix")
    mix_st1.data_type = "RGBA"
    mix_cart = nt.nodes.new("ShaderNodeMix")
    mix_cart.data_type = "RGBA"
    mix_cart.inputs["B"].default_value = (0.82, 0.72, 0.60, 1.0)
    mix_st_ao = nt.nodes.new("ShaderNodeMix")
    mix_st_ao.data_type = "RGBA"
    mix_st_ao.blend_type = "MULTIPLY"
    mix_st_ao.inputs["Factor"].default_value = 0.65
    b_st = nt.nodes.new("ShaderNodeBump")
    b_st.inputs["Strength"].default_value = 0.12
    b_st.inputs["Distance"].default_value = 0.008

    nt.links.new(tc.outputs["Object"], n_st.inputs["Vector"])
    nt.links.new(n_st.outputs["Fac"], derm_ramp.inputs["Fac"])
    nt.links.new(n_st.outputs["Fac"], ep_ramp.inputs["Fac"])
    nt.links.new(a_rim.outputs["Fac"], mix_st1.inputs["Factor"])
    nt.links.new(derm_ramp.outputs["Color"], mix_st1.inputs["A"])
    nt.links.new(ep_ramp.outputs["Color"], mix_st1.inputs["B"])
    nt.links.new(a_cart.outputs["Fac"], mix_cart.inputs["Factor"])
    nt.links.new(mix_st1.outputs["Result"], mix_cart.inputs["A"])
    nt.links.new(mix_cart.outputs["Result"], mix_st_ao.inputs["A"])
    nt.links.new(ao_st.outputs["AO"], mix_st_ao.inputs["B"])
    nt.links.new(mix_st_ao.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(n_st.outputs["Fac"], b_st.inputs["Height"])
    nt.links.new(b_st.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.44
    bsdf.inputs["Specular IOR Level"].default_value = 0.44

    # 4. Mat_Subcutaneous_Fat: organic warped golden-ochre adipose globules + reddish-brown septa
    _, nt, bsdf = base_mat("Mat_Subcutaneous_Fat")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ao_f = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_f.samples = 12
    ao_f.inputs["Distance"].default_value = 0.18
    nf = nt.nodes.new("ShaderNodeTexNoise")
    nf.inputs["Scale"].default_value = 11.0
    nf.inputs["Detail"].default_value = 5.0
    mix_fv = nt.nodes.new("ShaderNodeMix")
    mix_fv.data_type = "VECTOR"
    mix_fv.inputs["Factor"].default_value = 0.20
    vf = nt.nodes.new("ShaderNodeTexVoronoi")
    vf.inputs["Scale"].default_value = 22.0
    vf.feature = "DISTANCE_TO_EDGE"
    rf = nt.nodes.new("ShaderNodeValToRGB")
    rf.color_ramp.elements[0].color = (0.42, 0.19, 0.12, 1.0)
    rf.color_ramp.elements[0].position = 0.02
    e_f1 = rf.color_ramp.elements.new(0.11)
    e_f1.color = (0.82, 0.66, 0.27, 1.0)
    rf.color_ramp.elements[2].color = (0.95, 0.83, 0.46, 1.0)
    rf.color_ramp.elements[2].position = 0.38
    mix_fa = nt.nodes.new("ShaderNodeMix")
    mix_fa.data_type = "RGBA"
    mix_fa.blend_type = "MULTIPLY"
    mix_fa.inputs["Factor"].default_value = 0.55
    bf = nt.nodes.new("ShaderNodeBump")
    bf.inputs["Strength"].default_value = 0.34
    bf.inputs["Distance"].default_value = 0.012
    nt.links.new(tc.outputs["Object"], nf.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], mix_fv.inputs["A"])
    nt.links.new(nf.outputs["Color"], mix_fv.inputs["B"])
    nt.links.new(mix_fv.outputs["Result"], vf.inputs["Vector"])
    nt.links.new(vf.outputs["Distance"], rf.inputs["Fac"])
    nt.links.new(rf.outputs["Color"], mix_fa.inputs["A"])
    nt.links.new(ao_f.outputs["AO"], mix_fa.inputs["B"])
    nt.links.new(mix_fa.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(vf.outputs["Distance"], bf.inputs["Height"])
    nt.links.new(bf.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.34
    bsdf.inputs["Coat Weight"].default_value = 0.25

    # 5. Mat_Striated_Muscle: organically stretched 3D noise muscle fibers + fascia (zero synthetic stripes)
    _, nt, bsdf = base_mat("Mat_Striated_Muscle")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ao_m = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_m.samples = 12
    ao_m.inputs["Distance"].default_value = 0.22
    map_m = nt.nodes.new("ShaderNodeMapping")
    map_m.inputs["Rotation"].default_value = (0.0, math.radians(-38.0), 0.0)
    map_m.inputs["Scale"].default_value = (1.6, 1.6, 8.5)
    nm = nt.nodes.new("ShaderNodeTexNoise")
    nm.inputs["Scale"].default_value = 14.0
    nm.inputs["Detail"].default_value = 8.0
    nm.inputs["Roughness"].default_value = 0.68
    nm.inputs["Distortion"].default_value = 0.45
    rm = nt.nodes.new("ShaderNodeValToRGB")
    rm.color_ramp.elements[0].color = (0.42, 0.13, 0.13, 1.0)
    rm.color_ramp.elements[0].position = 0.28
    e_m1 = rm.color_ramp.elements.new(0.62)
    e_m1.color = (0.68, 0.25, 0.23, 1.0)
    rm.color_ramp.elements[2].color = (0.84, 0.60, 0.56, 1.0)
    rm.color_ramp.elements[2].position = 0.84
    mix_ma = nt.nodes.new("ShaderNodeMix")
    mix_ma.data_type = "RGBA"
    mix_ma.blend_type = "MULTIPLY"
    mix_ma.inputs["Factor"].default_value = 0.62
    bm_node = nt.nodes.new("ShaderNodeBump")
    bm_node.inputs["Strength"].default_value = 0.28
    bm_node.inputs["Distance"].default_value = 0.010
    nt.links.new(tc.outputs["Object"], map_m.inputs["Vector"])
    nt.links.new(map_m.outputs["Vector"], nm.inputs["Vector"])
    nt.links.new(nm.outputs["Fac"], rm.inputs["Fac"])
    nt.links.new(rm.outputs["Color"], mix_ma.inputs["A"])
    nt.links.new(ao_m.outputs["AO"], mix_ma.inputs["B"])
    nt.links.new(mix_ma.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(nm.outputs["Fac"], bm_node.inputs["Height"])
    nt.links.new(bm_node.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.28
    bsdf.inputs["Coat Weight"].default_value = 0.52

    # 6. Mat_Tympanic_Mucosa: deep dark maroon-crimson cavity lining behind ossicles for strong contrast
    _, nt, bsdf = base_mat("Mat_Tympanic_Mucosa")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ao_tm = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_tm.samples = 12
    ao_tm.inputs["Distance"].default_value = 0.25
    ntm = nt.nodes.new("ShaderNodeTexNoise")
    ntm.inputs["Scale"].default_value = 24.0
    rtm = nt.nodes.new("ShaderNodeValToRGB")
    rtm.color_ramp.elements[0].color = (0.12, 0.038, 0.042, 1.0)
    rtm.color_ramp.elements[1].color = (0.28, 0.095, 0.095, 1.0)
    mix_tm = nt.nodes.new("ShaderNodeMix")
    mix_tm.data_type = "RGBA"
    mix_tm.blend_type = "MULTIPLY"
    mix_tm.inputs["Factor"].default_value = 0.72
    btm = nt.nodes.new("ShaderNodeBump")
    btm.inputs["Strength"].default_value = 0.08
    btm.inputs["Distance"].default_value = 0.008
    nt.links.new(tc.outputs["Object"], ntm.inputs["Vector"])
    nt.links.new(ntm.outputs["Fac"], rtm.inputs["Fac"])
    nt.links.new(rtm.outputs["Color"], mix_tm.inputs["A"])
    nt.links.new(ao_tm.outputs["AO"], mix_tm.inputs["B"])
    nt.links.new(mix_tm.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(ntm.outputs["Fac"], btm.inputs["Height"])
    nt.links.new(btm.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.24
    bsdf.inputs["Coat Weight"].default_value = 0.65

    # 7. Mat_Canal_Mucosa: organic longitudinal mucosal folds (zero synthetic Wave bands)
    _, nt, bsdf = base_mat("Mat_Canal_Mucosa")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ao3 = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao3.samples = 12
    ao3.inputs["Distance"].default_value = 0.24
    map3 = nt.nodes.new("ShaderNodeMapping")
    map3.inputs["Scale"].default_value = (1.4, 5.2, 5.2)
    n3 = nt.nodes.new("ShaderNodeTexNoise")
    n3.inputs["Scale"].default_value = 10.0
    n3.inputs["Detail"].default_value = 6.0
    n3.inputs["Distortion"].default_value = 0.35
    r3 = nt.nodes.new("ShaderNodeValToRGB")
    r3.color_ramp.elements[0].color = (0.54, 0.22, 0.21, 1.0)
    r3.color_ramp.elements[1].color = (0.80, 0.43, 0.40, 1.0)
    mix3 = nt.nodes.new("ShaderNodeMix")
    mix3.data_type = "RGBA"
    mix3.blend_type = "MULTIPLY"
    mix3.inputs["Factor"].default_value = 0.60
    b3 = nt.nodes.new("ShaderNodeBump")
    b3.inputs["Strength"].default_value = 0.11
    b3.inputs["Distance"].default_value = 0.008
    nt.links.new(tc.outputs["Object"], map3.inputs["Vector"])
    nt.links.new(map3.outputs["Vector"], n3.inputs["Vector"])
    nt.links.new(n3.outputs["Fac"], r3.inputs["Fac"])
    nt.links.new(r3.outputs["Color"], mix3.inputs["A"])
    nt.links.new(ao3.outputs["AO"], mix3.inputs["B"])
    nt.links.new(mix3.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(n3.outputs["Fac"], b3.inputs["Height"])
    nt.links.new(b3.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.25
    bsdf.inputs["Coat Weight"].default_value = 0.60

    # 8. Mat_Tympanic_Membrane: frosted pearly ice-blue + crisp 64-spoke radial collagen fibers + umbo depth + annulus rim
    _, nt, bsdf = base_mat("Mat_Tympanic_Membrane")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    attr_ann = nt.nodes.new("ShaderNodeAttribute")
    attr_ann.attribute_name = "annulus_mask"
    attr_rad = nt.nodes.new("ShaderNodeAttribute")
    attr_rad.attribute_name = "radial_fiber"
    attr_vasc = nt.nodes.new("ShaderNodeAttribute")
    attr_vasc.attribute_name = "vascular_strip"
    attr_umbo = nt.nodes.new("ShaderNodeAttribute")
    attr_umbo.attribute_name = "umbo_shadow"

    n4 = nt.nodes.new("ShaderNodeTexNoise")
    n4.inputs["Scale"].default_value = 38.0
    n4.inputs["Detail"].default_value = 6.0
    mix_rad_n = nt.nodes.new("ShaderNodeMix")
    mix_rad_n.data_type = "FLOAT"
    mix_rad_n.inputs["Factor"].default_value = 0.78

    r4 = nt.nodes.new("ShaderNodeValToRGB")
    r4.color_ramp.elements[0].color = (0.68, 0.78, 0.86, 1.0)
    r4.color_ramp.elements[1].color = (0.95, 0.98, 1.00, 1.0)

    mix_umbo = nt.nodes.new("ShaderNodeMix")
    mix_umbo.data_type = "RGBA"
    mix_umbo.inputs["B"].default_value = (0.66, 0.72, 0.78, 1.0)
    scale_umbo = nt.nodes.new("ShaderNodeMath")
    scale_umbo.operation = "MULTIPLY"
    scale_umbo.inputs[1].default_value = 0.38

    mix_vasc = nt.nodes.new("ShaderNodeMix")
    mix_vasc.data_type = "RGBA"
    mix_vasc.inputs["B"].default_value = (0.85, 0.52, 0.52, 1.0)
    scale_vasc = nt.nodes.new("ShaderNodeMath")
    scale_vasc.operation = "MULTIPLY"
    scale_vasc.inputs[1].default_value = 0.34

    mix_ann = nt.nodes.new("ShaderNodeMix")
    mix_ann.data_type = "RGBA"
    mix_ann.inputs["B"].default_value = (0.98, 0.98, 1.00, 1.0)

    b4 = nt.nodes.new("ShaderNodeBump")
    b4.inputs["Strength"].default_value = 0.24
    b4.inputs["Distance"].default_value = 0.008

    nt.links.new(tc.outputs["Object"], n4.inputs["Vector"])
    nt.links.new(n4.outputs["Fac"], mix_rad_n.inputs["A"])
    nt.links.new(attr_rad.outputs["Fac"], mix_rad_n.inputs["B"])
    nt.links.new(mix_rad_n.outputs["Result"], r4.inputs["Fac"])
    nt.links.new(attr_umbo.outputs["Fac"], scale_umbo.inputs[0])
    nt.links.new(scale_umbo.outputs["Value"], mix_umbo.inputs["Factor"])
    nt.links.new(r4.outputs["Color"], mix_umbo.inputs["A"])
    nt.links.new(attr_vasc.outputs["Fac"], scale_vasc.inputs[0])
    nt.links.new(scale_vasc.outputs["Value"], mix_vasc.inputs["Factor"])
    nt.links.new(mix_umbo.outputs["Result"], mix_vasc.inputs["A"])
    nt.links.new(attr_ann.outputs["Fac"], mix_ann.inputs["Factor"])
    nt.links.new(mix_vasc.outputs["Result"], mix_ann.inputs["A"])
    nt.links.new(mix_ann.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(mix_rad_n.outputs["Result"], b4.inputs["Height"])
    nt.links.new(b4.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.14
    bsdf.inputs["Alpha"].default_value = 0.76
    bsdf.inputs["Coat Weight"].default_value = 0.88
    bsdf.inputs["Specular IOR Level"].default_value = 0.80

    # 9. Mat_Ossicles_Bone: luminous satin warm-ivory bone with crisp joint AO
    _, nt, bsdf = base_mat("Mat_Ossicles_Bone")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ao5 = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao5.samples = 6
    ao5.inputs["Distance"].default_value = 0.16
    n5 = nt.nodes.new("ShaderNodeTexNoise")
    n5.inputs["Scale"].default_value = 38.0
    r5 = nt.nodes.new("ShaderNodeValToRGB")
    r5.color_ramp.elements[0].color = (0.88, 0.82, 0.71, 1.0)
    r5.color_ramp.elements[1].color = (0.98, 0.95, 0.89, 1.0)
    ao5_r = nt.nodes.new("ShaderNodeValToRGB")
    ao5_r.color_ramp.elements[0].color = (0.60, 0.48, 0.38, 1.0)
    ao5_r.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    mix5 = nt.nodes.new("ShaderNodeMix")
    mix5.data_type = "RGBA"
    mix5.blend_type = "MULTIPLY"
    mix5.inputs["Factor"].default_value = 0.70
    b5 = nt.nodes.new("ShaderNodeBump")
    b5.inputs["Strength"].default_value = 0.05
    b5.inputs["Distance"].default_value = 0.005
    nt.links.new(tc.outputs["Object"], n5.inputs["Vector"])
    nt.links.new(n5.outputs["Fac"], r5.inputs["Fac"])
    nt.links.new(ao5.outputs["AO"], ao5_r.inputs["Fac"])
    nt.links.new(r5.outputs["Color"], mix5.inputs["A"])
    nt.links.new(ao5_r.outputs["Color"], mix5.inputs["B"])
    nt.links.new(mix5.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(n5.outputs["Fac"], b5.inputs["Height"])
    nt.links.new(b5.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.24
    bsdf.inputs["Coat Weight"].default_value = 0.42

    # 10. Mat_Labyrinth_Bone: satin pearl-ivory labyrinth shell + creamy porous Modiolus & OSL shading
    _, nt, bsdf = base_mat("Mat_Labyrinth_Bone")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    attr_mod = nt.nodes.new("ShaderNodeAttribute")
    attr_mod.attribute_name = "modiolus_mask"
    ao6 = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao6.samples = 6
    ao6.inputs["Distance"].default_value = 0.18
    n6 = nt.nodes.new("ShaderNodeTexNoise")
    n6.inputs["Scale"].default_value = 30.0
    vor_mod = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_mod.feature = "F1"
    vor_mod.inputs["Scale"].default_value = 54.0
    r6 = nt.nodes.new("ShaderNodeValToRGB")
    r6.color_ramp.elements[0].color = (0.85, 0.79, 0.73, 1.0)
    r6.color_ramp.elements[1].color = (0.96, 0.92, 0.87, 1.0)
    r_mod = nt.nodes.new("ShaderNodeValToRGB")
    r_mod.color_ramp.elements[0].color = (0.78, 0.67, 0.38, 1.0)
    r_mod.color_ramp.elements[1].color = (0.95, 0.88, 0.62, 1.0)
    mix_mod_col = nt.nodes.new("ShaderNodeMix")
    mix_mod_col.data_type = "RGBA"
    ao6_r = nt.nodes.new("ShaderNodeValToRGB")
    ao6_r.color_ramp.elements[0].color = (0.56, 0.42, 0.36, 1.0)
    ao6_r.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    mix6 = nt.nodes.new("ShaderNodeMix")
    mix6.data_type = "RGBA"
    mix6.blend_type = "MULTIPLY"
    mix6.inputs["Factor"].default_value = 0.72
    mix_bump_h = nt.nodes.new("ShaderNodeMix")
    mix_bump_h.data_type = "FLOAT"
    b6 = nt.nodes.new("ShaderNodeBump")
    b6.inputs["Strength"].default_value = 0.09
    b6.inputs["Distance"].default_value = 0.008
    nt.links.new(tc.outputs["Object"], n6.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], vor_mod.inputs["Vector"])
    nt.links.new(n6.outputs["Fac"], r6.inputs["Fac"])
    nt.links.new(vor_mod.outputs["Distance"], r_mod.inputs["Fac"])
    nt.links.new(attr_mod.outputs["Fac"], mix_mod_col.inputs["Factor"])
    nt.links.new(r6.outputs["Color"], mix_mod_col.inputs["A"])
    nt.links.new(r_mod.outputs["Color"], mix_mod_col.inputs["B"])
    nt.links.new(ao6.outputs["AO"], ao6_r.inputs["Fac"])
    nt.links.new(mix_mod_col.outputs["Result"], mix6.inputs["A"])
    nt.links.new(ao6_r.outputs["Color"], mix6.inputs["B"])
    nt.links.new(mix6.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(attr_mod.outputs["Fac"], mix_bump_h.inputs["Factor"])
    nt.links.new(n6.outputs["Fac"], mix_bump_h.inputs["A"])
    nt.links.new(vor_mod.outputs["Distance"], mix_bump_h.inputs["B"])
    nt.links.new(mix_bump_h.outputs["Result"], b6.inputs["Height"])
    nt.links.new(b6.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Coat Weight"].default_value = 0.55

    # 11. Mat_Basilar_Membrane (rich indigo-violet base -> cyan -> emerald -> amber -> coral-red apex tonotopic map)
    _, nt, bsdf = base_mat("Mat_Basilar_Membrane")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep7 = nt.nodes.new("ShaderNodeSeparateXYZ")
    r7 = nt.nodes.new("ShaderNodeValToRGB")
    r7.color_ramp.elements[0].position = 0.0
    r7.color_ramp.elements[0].color = (0.26, 0.22, 0.82, 1.0)
    el_c = r7.color_ramp.elements.new(0.28)
    el_c.color = (0.12, 0.56, 0.92, 1.0)
    el_g = r7.color_ramp.elements.new(0.55)
    el_g.color = (0.14, 0.82, 0.42, 1.0)
    el_a = r7.color_ramp.elements.new(0.80)
    el_a.color = (0.96, 0.76, 0.14, 1.0)
    r7.color_ramp.elements[-1].position = 1.0
    r7.color_ramp.elements[-1].color = (0.94, 0.26, 0.16, 1.0)
    nt.links.new(tc.outputs["UV"], sep7.inputs["Vector"])
    nt.links.new(sep7.outputs["X"], r7.inputs["Fac"])
    nt.links.new(r7.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Emission Color"].default_value = (0.04, 0.14, 0.18, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.10

    # 12. Mat_Hair_Cells
    _, nt, bsdf = base_mat("Mat_Hair_Cells")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n7b = nt.nodes.new("ShaderNodeTexNoise")
    n7b.inputs["Scale"].default_value = 46.0
    r7b = nt.nodes.new("ShaderNodeValToRGB")
    r7b.color_ramp.elements[0].color = (0.28, 0.80, 0.72, 1.0)
    r7b.color_ramp.elements[1].color = (0.94, 0.84, 0.42, 1.0)
    nt.links.new(tc.outputs["Object"], n7b.inputs["Vector"])
    nt.links.new(n7b.outputs["Fac"], r7b.inputs["Fac"])
    nt.links.new(r7b.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.26
    bsdf.inputs["Emission Color"].default_value = (0.12, 0.36, 0.28, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.14

    # 13. Mat_Auditory_Nerve: rich golden-yellow striated nerve fascicles (#E4BE54 -> #F4DA7A)
    _, nt, bsdf = base_mat("Mat_Auditory_Nerve")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ao8 = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao8.samples = 6
    ao8.inputs["Distance"].default_value = 0.16
    w8 = nt.nodes.new("ShaderNodeTexWave")
    w8.wave_type = "BANDS"
    w8.bands_direction = "Y"
    w8.inputs["Scale"].default_value = 22.0
    w8.inputs["Distortion"].default_value = 2.4
    r8 = nt.nodes.new("ShaderNodeValToRGB")
    r8.color_ramp.elements[0].color = (0.80, 0.58, 0.14, 1.0)
    r8.color_ramp.elements[1].color = (0.98, 0.84, 0.36, 1.0)
    mix8 = nt.nodes.new("ShaderNodeMix")
    mix8.data_type = "RGBA"
    mix8.blend_type = "MULTIPLY"
    mix8.inputs["Factor"].default_value = 0.55
    b8 = nt.nodes.new("ShaderNodeBump")
    b8.inputs["Strength"].default_value = 0.24
    b8.inputs["Distance"].default_value = 0.010
    nt.links.new(tc.outputs["Object"], w8.inputs["Vector"])
    nt.links.new(w8.outputs["Fac"], r8.inputs["Fac"])
    nt.links.new(r8.outputs["Color"], mix8.inputs["A"])
    nt.links.new(ao8.outputs["AO"], mix8.inputs["B"])
    nt.links.new(mix8.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(w8.outputs["Fac"], b8.inputs["Height"])
    nt.links.new(b8.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.32
    bsdf.inputs["Specular IOR Level"].default_value = 0.48

    # 14. Mat_Vestibular_Nerve: distinct paler champagne-gold nerve fascicles for balance branch (#EAD796 -> #F7EBC0)
    _, nt, bsdf = base_mat("Mat_Vestibular_Nerve")
    tc9 = nt.nodes.new("ShaderNodeTexCoord")
    ao9 = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao9.samples = 6
    ao9.inputs["Distance"].default_value = 0.16
    w9 = nt.nodes.new("ShaderNodeTexWave")
    w9.wave_type = "BANDS"
    w9.bands_direction = "Y"
    w9.inputs["Scale"].default_value = 22.0
    w9.inputs["Distortion"].default_value = 2.4
    r9 = nt.nodes.new("ShaderNodeValToRGB")
    r9.color_ramp.elements[0].color = (0.86, 0.72, 0.34, 1.0)
    r9.color_ramp.elements[1].color = (0.98, 0.91, 0.62, 1.0)
    mix9 = nt.nodes.new("ShaderNodeMix")
    mix9.data_type = "RGBA"
    mix9.blend_type = "MULTIPLY"
    mix9.inputs["Factor"].default_value = 0.50
    b9 = nt.nodes.new("ShaderNodeBump")
    b9.inputs["Strength"].default_value = 0.24
    b9.inputs["Distance"].default_value = 0.010
    nt.links.new(tc9.outputs["Object"], w9.inputs["Vector"])
    nt.links.new(w9.outputs["Fac"], r9.inputs["Fac"])
    nt.links.new(r9.outputs["Color"], mix9.inputs["A"])
    nt.links.new(ao9.outputs["AO"], mix9.inputs["B"])
    nt.links.new(mix9.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(w9.outputs["Fac"], b9.inputs["Height"])
    nt.links.new(b9.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.32
    bsdf.inputs["Specular IOR Level"].default_value = 0.48

    return mats


def bake_pinna_thickness(scene: bpy.types.Scene, pinna: bpy.types.Object) -> None:
    """Bake 1024x1024 inverted-normal AO thickness map for Three.js backlit cartilage SSS."""
    out_dir = ROOT_DIR / "public" / "assets"
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_dir = ROOT_DIR / ".cache" / "optix"
    cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ["OPTIX_CACHE_PATH"] = str(cache_dir)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 4
    scene.cycles.use_denoising = False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "CUDA"
        prefs.get_devices()
        has_gpu = any(d.type in ("CUDA", "OPTIX") for d in prefs.devices)
        if has_gpu:
            for d in prefs.devices:
                d.use = d.type in ("CUDA", "OPTIX")
            scene.cycles.device = "GPU"
        else:
            scene.cycles.device = "CPU"
    except Exception:
        scene.cycles.device = "CPU"

    print(f"[bake_pinna_thickness] Baking 1024px inverted-AO thickness on {scene.cycles.device}...", flush=True)
    tmp_mat = bpy.data.materials.new("_Tmp_Pinna_Thick")
    nt = tmp_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    emit_n = nt.nodes.new("ShaderNodeEmission")
    ao_in = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_in.samples = 12
    ao_in.inside = True
    ao_in.inputs["Distance"].default_value = 0.09
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (1.0, 1.0, 1.0, 1.0)
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[1].color = (0.08, 0.08, 0.08, 1.0)
    ramp.color_ramp.elements[1].position = 0.92

    thick_img = bpy.data.images.new("Pinna_Thickness", width=1024, height=1024)
    thick_img.colorspace_settings.name = "Non-Color"
    bake_n = nt.nodes.new("ShaderNodeTexImage")
    bake_n.image = thick_img
    bake_n.select = True
    nt.nodes.active = bake_n

    nt.links.new(ao_in.outputs["AO"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], emit_n.inputs["Color"])
    nt.links.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])

    prev_mats = list(pinna.data.materials)
    pinna.data.materials.clear()
    pinna.data.materials.append(tmp_mat)

    _select_only([pinna], active=pinna)
    scene.render.bake.margin = 4
    bpy.ops.object.bake(type="EMIT")

    fpath = out_dir / "pinna_thickness.png"
    thick_img.filepath_raw = str(fpath)
    thick_img.file_format = "PNG"
    thick_img.save()
    print(f"[bake_pinna_thickness] Saved {fpath}", flush=True)

    pinna.data.materials.clear()
    for m in prev_mats:
        pinna.data.materials.append(m)
    bpy.data.materials.remove(tmp_mat)
    bpy.data.images.remove(thick_img)


def bake_pbr_maps(scene: bpy.types.Scene, mat_groups: dict[str, tuple[list[bpy.types.Object], int]]) -> None:
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    cache_dir = ROOT_DIR / ".cache" / "optix"
    cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ["OPTIX_CACHE_PATH"] = str(cache_dir)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 4
    scene.cycles.use_denoising = False
    scene.cycles.bake_type = "DIFFUSE"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "CUDA"
        prefs.get_devices()
        has_gpu = any(d.type in ("CUDA", "OPTIX") for d in prefs.devices)
        if has_gpu:
            for d in prefs.devices:
                d.use = d.type in ("CUDA", "OPTIX")
            scene.cycles.device = "GPU"
        else:
            scene.cycles.device = "CPU"
    except Exception:
        scene.cycles.device = "CPU"

    for mat_name, (objs, tex_size) in mat_groups.items():
        if not objs:
            continue
        print(f"[bake_pbr_maps] Baking {mat_name} ({tex_size}px) on {scene.cycles.device}...", flush=True)
        mat = bpy.data.materials[mat_name]
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        alpha_val = bsdf.inputs["Alpha"].default_value
        spec_val = bsdf.inputs["Specular IOR Level"].default_value
        coat_val = bsdf.inputs["Coat Weight"].default_value
        em_col = tuple(bsdf.inputs["Emission Color"].default_value)
        em_str = bsdf.inputs["Emission Strength"].default_value

        albedo_img = bpy.data.images.new(f"{mat_name}_Albedo", width=tex_size, height=tex_size)
        rough_img = bpy.data.images.new(f"{mat_name}_Roughness", width=tex_size, height=tex_size)
        rough_img.colorspace_settings.name = "Non-Color"
        norm_img = bpy.data.images.new(f"{mat_name}_Normal", width=tex_size, height=tex_size)
        norm_img.colorspace_settings.name = "Non-Color"

        bake_node = nt.nodes.new("ShaderNodeTexImage")
        bake_node.select = True
        nt.nodes.active = bake_node

        if len(objs) > 1:
            _select_only(objs, active=objs[0])
            for o in objs:
                _select_all_mesh_elements(o.data)
            bpy.ops.object.mode_set(mode="EDIT")
            try:
                try:
                    bpy.ops.uv.select_all(action="SELECT")
                except Exception:
                    pass
                bpy.ops.uv.pack_islands(margin=0.015)
            finally:
                bpy.ops.object.mode_set(mode="OBJECT")

        _select_only(objs, active=objs[0])
        scene.render.bake.use_pass_direct = False
        scene.render.bake.use_pass_indirect = False
        scene.render.bake.use_pass_color = True
        scene.render.bake.margin = 4

        bake_node.image = albedo_img
        bpy.ops.object.bake(type="DIFFUSE")

        bake_node.image = rough_img
        bpy.ops.object.bake(type="ROUGHNESS")

        bake_node.image = norm_img
        bpy.ops.object.bake(type="NORMAL")

        for img, suffix in ((albedo_img, "albedo"), (rough_img, "roughness"), (norm_img, "normal")):
            fpath = TEX_DIR / f"{mat_name}_{suffix}.png"
            img.filepath_raw = str(fpath)
            img.file_format = "PNG"
            img.save()

        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputMaterial")
        new_bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(new_bsdf.outputs["BSDF"], out_node.inputs["Surface"])

        ta = nt.nodes.new("ShaderNodeTexImage")
        ta.image = albedo_img
        nt.links.new(ta.outputs["Color"], new_bsdf.inputs["Base Color"])

        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = rough_img
        nt.links.new(tr.outputs["Color"], new_bsdf.inputs["Roughness"])

        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = norm_img
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], new_bsdf.inputs["Normal"])

        new_bsdf.inputs["Alpha"].default_value = alpha_val
        new_bsdf.inputs["Specular IOR Level"].default_value = spec_val
        new_bsdf.inputs["Coat Weight"].default_value = coat_val
        new_bsdf.inputs["Emission Color"].default_value = em_col
        new_bsdf.inputs["Emission Strength"].default_value = em_str
        if alpha_val < 0.99:
            mat.surface_render_method = "BLENDED"


# ---------------------------------------------------------------------------
# Main Remaster Pipeline
# ---------------------------------------------------------------------------

def build_pro() -> None:
    scene = reset_scene()
    col = bpy.data.collections.new("HumanEarPro")
    scene.collection.children.link(col)

    print("[build_human_ear_pro] Importing real Z-Anatomy ear GLB...", flush=True)
    raw_objs = import_and_normalize_zanatomy(col)

    for drop_name in ("chorda-tympani", "auditory-tube"):
        if drop_name in raw_objs:
            bpy.data.objects.remove(raw_objs.pop(drop_name), do_unlink=True)

    # Uniformly scale middle + inner ear 1.18x about tympanic-membrane center (preserves all joint contacts!)
    eardrum = raw_objs["tympanic-membrane"]
    _, _, ed_center_raw = world_bbox(eardrum)
    scale_about_ed = (
        Matrix.Translation(ed_center_raw)
        @ Matrix.Scale(INNER_SCALE, 4)
        @ Matrix.Translation(-ed_center_raw)
    )
    for k in ("tympanic-membrane", "malleus", "incus", "stapes", "vestibule", "cochlea", "vestibulocochlear-nerve"):
        transform_mesh_verts(raw_objs[k], scale_about_ed)

    # Record raw eardrum outer boundary perimeter before solidifying for exact fibrocartilage annulus mask
    bm_ed_rim = bmesh.new()
    try:
        bm_ed_rim.from_mesh(eardrum.data)
        ed_rim_pts = [v.co.copy() for v in bm_ed_rim.verts if v.is_boundary]
        if not ed_rim_pts:
            # Fallback if already closed
            ed_rim_pts = [v.co.copy() for v in bm_ed_rim.verts]
    finally:
        bm_ed_rim.free()

    eardrum.name = "Eardrum"
    eardrum.data.name = "Eardrum"
    sol_ed = eardrum.modifiers.new("Solidify", "SOLIDIFY")
    sol_ed.thickness = 0.010
    sol_ed.offset = 0.0
    _select_only([eardrum], active=eardrum)
    bpy.ops.object.modifier_apply(modifier=sol_ed.name)
    cleanup_bmesh_object(eardrum)
    _, _, ed_center = world_bbox(eardrum)
    set_origin_world(eardrum, ed_center)

    # Compute annulus_mask, radial_fiber, vascular_strip, and umbo_shadow on Eardrum
    kd_ed = KDTree(len(ed_rim_pts))
    for i, pt in enumerate(ed_rim_pts):
        kd_ed.insert(pt, i)
    kd_ed.balance()
    umbo = ed_center + Vector((0.02, 0.01, 0.02))
    bm_ann = bmesh.new()
    try:
        bm_ann.from_mesh(eardrum.data)
        ann_vals, rad_vals, vasc_vals, umbo_vals = [], [], [], []
        for v in bm_ann.verts:
            v_world = v.co + ed_center
            _, _, dist = kd_ed.find(v_world)
            t = max(0.0, min(1.0, (dist - 0.014) / 0.042))
            ann_vals.append(1.0 - t)

            rel = v_world - umbo
            u_p, w_p = rel.y, rel.z
            rad = math.hypot(u_p, w_p)
            rn = min(1.0, rad / 0.28)
            ang = math.atan2(w_p, u_p)
            raw_fib = 0.5 + 0.5 * (0.72 * math.sin(ang * 64.0 + rn * 5.0) + 0.28 * math.sin(rn * 36.0))
            s_in = max(0.0, min(1.0, (rn - 0.08) / 0.14))
            s_out = 1.0 - max(0.0, min(1.0, (rn - 0.84) / 0.12))
            env = s_in * s_out
            rad_vals.append(0.5 + (raw_fib - 0.5) * env)
            umbo_vals.append(math.exp(-((rn / 0.17) ** 2)))

            # Narrow rosy vascular handle line descending from superior rim (12 o'clock) to umbo
            lateral_dist = abs(u_p - 0.012)
            vert_fall = 1.0 if w_p > -0.02 else math.exp(-((w_p + 0.02) / 0.03) ** 2)
            vasc_vals.append(math.exp(-(lateral_dist / 0.022) ** 2) * vert_fall * s_out)
    finally:
        bm_ann.free()
    set_float_attribute(eardrum, "annulus_mask", ann_vals)
    set_float_attribute(eardrum, "radial_fiber", rad_vals)
    set_float_attribute(eardrum, "vascular_strip", vasc_vals)
    set_float_attribute(eardrum, "umbo_shadow", umbo_vals)

    # Ossicles
    malleus = raw_objs["malleus"]
    malleus.name = "Malleus"
    malleus.data.name = "Malleus"
    cleanup_bmesh_object(malleus)
    m_lo, m_hi, m_cen = world_bbox(malleus)
    m_pivot = Vector(((m_lo.x + m_hi.x) * 0.5, (m_lo.y + m_hi.y) * 0.5, m_lo.z + (m_hi.z - m_lo.z) * 0.62))
    set_origin_world(malleus, m_pivot)

    incus = raw_objs["incus"]
    incus.name = "Incus"
    incus.data.name = "Incus"
    cleanup_bmesh_object(incus)
    i_lo, i_hi, i_cen = world_bbox(incus)
    i_pivot = Vector((i_lo.x + (i_hi.x - i_lo.x) * 0.35, (i_lo.y + i_hi.y) * 0.5, i_lo.z + (i_hi.z - i_lo.z) * 0.65))
    set_origin_world(incus, i_pivot)

    stapes = raw_objs["stapes"]
    stapes.name = "Stapes"
    stapes.data.name = "Stapes"
    cleanup_bmesh_object(stapes)
    s_lo, s_hi, s_cen = world_bbox(stapes)
    stapes_foot = Vector((s_hi.x, s_cen.y, s_cen.z))
    set_origin_world(stapes, stapes_foot)

    # Canals, Genuine Z-Anatomy Vestibule & Split Nerve Branches
    canals_raw = raw_objs["vestibule"]
    cleanup_bmesh_object(canals_raw)
    v_lo, v_hi, v_cen = world_bbox(canals_raw)
    print("[build_human_ear_pro] Splitting Semicircular Canals into 3 independent arches + Z-Anatomy Vestibule...", flush=True)
    vestibule, ant_canal, post_canal, lat_canal = split_semicircular_canals_and_vestibule(
        canals_raw, col, stapes_foot
    )
    bpy.data.objects.remove(canals_raw, do_unlink=True)

    c_lo, c_hi, c_cen = world_bbox(raw_objs["cochlea"])
    bpy.data.objects.remove(raw_objs["cochlea"], do_unlink=True)

    # Vestibulocochlear Nerve: clip medial petrous face, voxel-seal, then split into Cochlear & Vestibular branches
    nerve_raw = raw_objs["vestibulocochlear-nerve"]
    nerve_raw.name = "_Raw_Nerve"
    nerve_raw.data.name = "_Raw_Nerve"
    x_clip = c_hi.x + 0.66  # ~1.56 BU
    bm_clip = bmesh.new()
    bmesh.ops.create_cube(bm_clip, size=1.0)
    for v in bm_clip.verts:
        v.co = Vector((x_clip + (v.co.x + 0.5) * 2.5, v.co.y * 4.0, v.co.z * 4.0))
    clip_box = new_mesh_object("_Clip_Nerve", bm_clip, col)
    boolean_op(nerve_raw, clip_box, operation="DIFFERENCE", solver="FLOAT")
    bpy.data.objects.remove(clip_box, do_unlink=True)
    apply_voxel_smooth_decimate(nerve_raw, voxel_size=0.011, smooth_iters=2, decimate_ratio=0.32)
    keep_largest_islands(nerve_raw, min_ratio=0.12)
    _, _, n_cen = world_bbox(nerve_raw)
    print("[build_human_ear_pro] Splitting CN VIII into Auditory_Nerve + Vestibular_Nerve...", flush=True)
    aud_nerve, vest_nerve = split_vestibulocochlear_nerve(nerve_raw, col)

    # Compact & angled Pinna
    concha_lo, concha_hi, concha_cen = world_bbox(raw_objs["concha"])
    concha_meatus = Vector((concha_hi.x - 0.06, concha_cen.y - 0.02, concha_cen.z - 0.02))
    pinna_shift = Vector((0.28, -0.04, -0.02))
    pinna_meatus = concha_meatus + pinna_shift
    print("[build_human_ear_pro] Remastering compact angled watertight Pinna...", flush=True)
    pinna = remaster_pinna(raw_objs, col, concha_meatus, pinna_shift)

    # Cutaway plane & boundaries
    y_cut_bone = max(ed_center.y, c_cen.y) + 0.12  # ~0.24
    x_lat = pinna_meatus.x + 0.12  # ~ -0.52
    x_med = c_hi.x + 0.50          # ~ +1.40

    print("[build_human_ear_pro] Building bridging canal, windows, Eustachian & cochlea interior...", flush=True)
    meatus_cen = pinna_meatus + Vector((0.0, 0.035, 0.0))
    canal_start = meatus_cen + Vector((-0.035, 0.0, 0.0))
    canal_back = build_bridging_auditory_canal(col, canal_start, ed_center, is_front=False, y_split_plane=y_cut_bone)
    canal_front = build_bridging_auditory_canal(col, canal_start, ed_center, is_front=True, y_split_plane=y_cut_bone)

    oval_win = build_window_membrane(
        "Oval_Window", col,
        center=stapes_foot + Vector((0.012, 0.0, 0.0)),
        normal=Vector((-1.0, 0.0, 0.0)),
        ry=0.062, rz=0.044, bulge=0.008,
    )

    # Round Window anchored flush into the inferior-lateral basal scala tympani wall recess
    basal_samples = [_cochlea_spine(0.01 * k, c_cen) for k in range(2, 10)]
    pt_rw, _, rad_rw, ax_rw, _, tr_rw = min(basal_samples, key=lambda s: s[0].z)
    rw_center = pt_rw - ax_rw * (tr_rw * 0.75) - Vector((0.010, 0.014, 0.010))
    round_win = build_window_membrane(
        "Round_Window", col,
        center=rw_center,
        normal=Vector((-0.78, -0.42, -0.46)),
        ry=0.044, rz=0.044, bulge=0.010,
    )

    eust_start = Vector((ed_center.x + 0.25, y_cut_bone - 0.03, ed_center.z - 0.26))
    eustachian = build_eustachian_tube(col, eust_start, y_cut_bone)
    eustachian_front = build_eustachian_tube_full(col, eust_start)

    cochlea_back = build_cochlea_cutaway_back(col, c_cen)
    cochlea_front = build_cochlea_full_shell(col, c_cen)
    basilar = build_basilar_membrane(col, c_cen)
    hair_cells = build_hair_cells_organ(col, c_cen)

    # Multi-layer anatomical cutaway shells
    print("[build_human_ear_pro] Carving Contoured Temporal Bone & Multi-Layer Tissues...", flush=True)
    oss_cen = (m_cen + i_cen + s_cen) / 3.0
    cutters = build_cavity_cutters(
        col, canal_start, ed_center, oss_cen, c_lo, c_hi, v_lo, v_hi, n_cen, eust_start, y_cut_bone
    )

    temporal_back = build_temporal_housing(
        col, cutters, x_lat, x_med, ed_center, oss_cen, c_lo, c_hi, v_lo, v_hi, y_cut_bone
    )
    soft_tissue = build_soft_tissue_cutaway(
        col, cutters["canal"], pinna_meatus, x_lat, x_med, v_cen.x, v_hi.z, y_cut_bone
    )
    subcut_fat = build_subcutaneous_fat(
        col, cutters["canal"], x_lat, pinna_meatus, y_cut_bone
    )
    inf_muscle = build_inferior_muscle(
        col, x_lat, x_med, v_cen.x, v_hi.z, eust_start, y_cut_bone
    )
    tymp_lining = build_tympanic_cavity_lining(
        col, ed_center, m_hi, i_hi, oss_cen, y_cut_bone,
        labyrinth_avoid=[vestibule, lat_canal, ant_canal, post_canal, stapes, oval_win, round_win],
        middle_avoid=[incus, eardrum, canal_back, eustachian, eustachian_front],
    )

    for c in cutters.values():
        bpy.data.objects.remove(c, do_unlink=True)

    all_parts = [
        pinna, temporal_back, soft_tissue, subcut_fat, inf_muscle, tymp_lining,
        canal_back, canal_front, eardrum, malleus, incus, stapes, oval_win, round_win,
        eustachian, eustachian_front, vestibule, ant_canal, post_canal, lat_canal,
        cochlea_back, cochlea_front, basilar, hair_cells, aud_nerve, vest_nerve,
    ]

    print("[build_human_ear_pro] Unwrapping UVs...", flush=True)
    for ob in all_parts:
        if ob.name == "Pinna":
            clean_unwrap_smart(ob, angle_limit_deg=66.0, margin=0.008)
        elif ob.name != "Basilar_Membrane":
            clean_unwrap_smart(ob)

    mats = _make_pro_materials()
    mat_groups: dict[str, tuple[list[bpy.types.Object], int]] = {
        "Mat_Skin_Pinna": ([pinna], 2048),
        "Mat_Temporal_Bone": ([temporal_back], 2048),
        "Mat_Soft_Tissue_Skin": ([soft_tissue], 2048),
        "Mat_Subcutaneous_Fat": ([subcut_fat], 1024),
        "Mat_Striated_Muscle": ([inf_muscle], 1024),
        "Mat_Tympanic_Mucosa": ([tymp_lining], 1024),
        "Mat_Canal_Mucosa": ([canal_back, canal_front, eustachian, eustachian_front], 1024),
        "Mat_Tympanic_Membrane": ([eardrum, oval_win, round_win], 1024),
        "Mat_Ossicles_Bone": ([malleus, incus, stapes], 1024),
        "Mat_Labyrinth_Bone": ([vestibule, ant_canal, post_canal, lat_canal, cochlea_back, cochlea_front], 2048),
        "Mat_Basilar_Membrane": ([basilar], 1024),
        "Mat_Hair_Cells": ([hair_cells], 1024),
        "Mat_Auditory_Nerve": ([aud_nerve], 1024),
        "Mat_Vestibular_Nerve": ([vest_nerve], 1024),
    }
    for mname, (objs, _) in mat_groups.items():
        mat = mats[mname]
        for ob in objs:
            ob.data.materials.clear()
            ob.data.materials.append(mat)

    print("[build_human_ear_pro] Baking Pinna inverted-AO thickness + 2K/1K Cycles PBR maps...", flush=True)
    bake_pinna_thickness(scene, pinna)
    bake_pbr_maps(scene, mat_groups)

    coords_summary = {}
    for ob in all_parts:
        ob.scale = (1.0, 1.0, 1.0)
        ob.rotation_euler = (0.0, 0.0, 0.0)
        ob.data.validate(verbose=False)
        lo, hi, cen = world_bbox(ob)
        coords_summary[ob.name] = {
            "center": [round(v, 3) for v in cen],
            "min": [round(v, 3) for v in lo],
            "max": [round(v, 3) for v in hi],
        }
    print("@@EAR_COORDS@@", json.dumps(coords_summary))

    _select_only(all_parts, active=pinna)
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_OUT))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_OUT),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in all_parts)
    print(f"[build_human_ear_pro] Exported {GLB_OUT} ({GLB_OUT.stat().st_size / 1024:.1f} KB), {len(all_parts)} parts, {total_tris:,} tris")


if __name__ == "__main__":
    build_pro()
