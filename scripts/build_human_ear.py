"""Build a high-fidelity 18-part anatomical 3D Human Ear in Blender 5.3.

Scale: 50x real meters (1.0 Blender unit = 20 mm, 0.05 units = 1 mm).
Coordinate system (Blender Z-up, -Y coronal cutaway facing viewer):
  -X : Lateral (Outer Ear / Pinna)
  +X : Medial (Inner Ear / Cochlea / Auditory Nerve)
  +Z : Superior (Semicircular Canals)
  -Z : Inferior (Earlobe / Eustachian Tube)
  -Y : Anterior cutaway side (exports as +Z toward viewer in glTF Y-up)

Run headless:
  blender -b --factory-startup --python-exit-code 1 -P scripts/build_human_ear.py
"""

from __future__ import annotations

import math
import os
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT_DIR = Path(__file__).resolve().parent.parent
BUILD_DIR = ROOT_DIR / "assets" / "build"
TEX_DIR = BUILD_DIR / "textures"
BLEND_OUT = BUILD_DIR / "human_ear.blend"
GLB_OUT = BUILD_DIR / "human_ear_uncompressed.glb"


# ---------------------------------------------------------------------------
# Scene & Mesh Utilities (Blender 5.3 API safe)
# ---------------------------------------------------------------------------

def reset_scene() -> bpy.types.Scene:
    """Clear default objects and configure metric scale + AgX color management."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 0.02  # 1 BU = 20 mm (50x real)
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    return scene


def set_smooth(ob: bpy.types.Object, auto_angle_deg: float | None = None) -> None:
    """Apply smooth shading cleanly in Blender 5.3 without deprecated auto_smooth props."""
    if ob.type != "MESH":
        return
    me = ob.data
    n_poly = len(me.polygons)
    if n_poly:
        me.polygons.foreach_set("use_smooth", [True] * n_poly)
    if auto_angle_deg is not None and hasattr(me, "set_sharp_from_angle"):
        me.set_sharp_from_angle(angle=math.radians(auto_angle_deg))
    me.update()


def new_mesh_object(name: str, bm: bmesh.types.BMesh, collection: bpy.types.Collection,
                    origin: Vector | None = None) -> bpy.types.Object:
    """Finalize bmesh into a clean Mesh Object, verifying outward normals on closed islands."""
    try:
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        # Verify signed volume is positive; flip if closed mesh ended up inside-out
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
    collection.objects.link(ob)
    set_smooth(ob)
    return ob


def add_subsurf_apply(ob: bpy.types.Object, levels: int = 2) -> None:
    """Add Catmull-Clark Subdivision Surface and apply it cleanly."""
    mod = ob.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    with bpy.context.temp_override(object=ob, active_object=ob,
                                   selected_objects=[ob], selected_editable_objects=[ob]):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth(ob)


def add_voxel_remesh_decimate(ob: bpy.types.Object, voxel_size: float, decimate_ratio: float = 0.45,
                              smooth_iters: int = 2) -> None:
    """Remesh watertight organic volumes cleanly and decimate to crisp poly budget."""
    rem = ob.modifiers.new("VoxelRemesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True

    sm = ob.modifiers.new("CorrectiveSmooth", "SMOOTH")
    sm.factor = 0.45
    sm.iterations = smooth_iters

    dec = ob.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = decimate_ratio

    with bpy.context.temp_override(object=ob, active_object=ob,
                                   selected_objects=[ob], selected_editable_objects=[ob]):
        for mname in ("VoxelRemesh", "CorrectiveSmooth", "Decimate"):
            bpy.ops.object.modifier_apply(modifier=mname)

    bm = bmesh.new()
    try:
        bm.from_mesh(ob.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges[:])
        loose = [v for v in bm.verts if not v.link_edges]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context="VERTS")
        ngons = [f for f in bm.faces if len(f.verts) > 4]
        if ngons:
            bmesh.ops.triangulate(bm, faces=ngons)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(ob.data)
    finally:
        bm.free()
    set_smooth(ob)


def add_swept_tube_to_bm(bm: bmesh.types.BMesh, points: list[Vector], radii: list[float],
                         sides: int = 20, cap_start: bool = True, cap_end: bool = True,
                         elliptical_aspect: float = 1.0,
                         cutaway_y_clip: float | None = None,
                         wall_thickness: float = 0.0) -> None:
    """Sweep a smooth parallel-transport tube (optionally hollow cutaway) into an existing bmesh."""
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

    # Initial frame
    up_ref = Vector((0.0, 1.0, 0.0)) if abs(tangents[0].y) < 0.9 else Vector((0.0, 0.0, 1.0))
    n0 = tangents[0].cross(up_ref).normalized()
    b0 = tangents[0].cross(n0).normalized()

    frames = [(n0, b0)]
    for i in range(1, n_pts):
        prev_t = tangents[i - 1]
        cur_t = tangents[i]
        rot = prev_t.rotation_difference(cur_t)
        ni = (rot @ frames[-1][0]).normalized()
        bi = cur_t.cross(ni).normalized()
        frames.append((ni, bi))

    if cutaway_y_clip is None:
        rings = []
        for i in range(n_pts):
            p = points[i]
            r = radii[i]
            ni, bi = frames[i]
            ring = []
            for j in range(sides):
                ang = 2.0 * math.pi * j / sides
                offset = ni * (math.cos(ang) * r) + bi * (math.sin(ang) * r * elliptical_aspect)
                ring.append(bm.verts.new(p + offset))
            rings.append(ring)

        for i in range(n_pts - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(sides):
                jn = (j + 1) % sides
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

        if cap_start:
            c_start = bm.verts.new(points[0] - tangents[0] * (radii[0] * 0.25))
            for j in range(sides):
                jn = (j + 1) % sides
                bm.faces.new((c_start, rings[0][jn], rings[0][j]))
        if cap_end:
            c_end = bm.verts.new(points[-1] + tangents[-1] * (radii[-1] * 0.25))
            for j in range(sides):
                jn = (j + 1) % sides
                bm.faces.new((c_end, rings[-1][j], rings[-1][jn]))
    else:
        # Solid half-shell cutaway tube: keep arc where local Y >= cutaway_y_clip (or <= for front)
        pass


def boolean_op(target: bpy.types.Object, cutter: bpy.types.Object, operation: str = "DIFFERENCE",
               solver: str = "FLOAT") -> None:
    """Apply a boolean modifier safely in Blender 5.3."""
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


def _select_only(objs: list[bpy.types.Object], active: bpy.types.Object | None = None) -> None:
    """Explicitly set selection and view_layer active object for headless Blender operators."""
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def _select_all_mesh_elements(me: bpy.types.Mesh) -> None:
    """Select all verts, edges, polygons in OBJECT mode without needing bpy.ops.mesh.select_all."""
    if len(me.vertices):
        me.vertices.foreach_set("select", [True] * len(me.vertices))
    if len(me.edges):
        me.edges.foreach_set("select", [True] * len(me.edges))
    if len(me.polygons):
        me.polygons.foreach_set("select", [True] * len(me.polygons))


def clean_unwrap_smart(ob: bpy.types.Object, angle_limit_deg: float = 48.0, margin: float = 0.02) -> None:
    """Generate clean non-overlapping UV map using Smart UV Project."""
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


# ---------------------------------------------------------------------------
# 1. Outer Ear: Pinna (Sculpted Organic Human Auricle)
# ---------------------------------------------------------------------------

def build_pinna(col: bpy.types.Collection) -> bpy.types.Object:
    """Build a richly sculpted organic human auricle with helix, antihelix, concha, tragus & lobule."""
    bm = bmesh.new()
    nu = 84   # angular around ear profile
    nr = 28   # radial from meatus rim (0) to outer helix edge (1)

    # Ear center around X=-2.28, Y=0.0, Z=0.05; tilted slightly laterally (-X) & posteriorly (+Y)
    meatus_center = Vector((-2.02, 0.0, -0.05))

    def ear_outline_radius(theta: float) -> tuple[float, float]:
        """Return (ry, rz) radial distance from meatus center to outer helix contour at angle theta.
        theta=0 -> anterior (-Y), pi/2 -> superior (+Z), pi -> posterior (+Y), 3pi/2 -> inferior (-Z).
        Asymmetric tilted human auricle: wider superior-posterior helix, indented anterior border, soft narrow lobule.
        """
        c = math.cos(theta)
        base_y = 0.54
        base_z = 1.18
        # Broad upper-posterior helix sweep
        upper_post = math.exp(-((theta - 2.05) ** 2) / 0.80) * 0.24
        # Soft tapered fleshy earlobe (narrower than upper ear)
        lobe_taper = math.exp(-(angle_diff(theta, 4.72) ** 2) / 0.42) * 0.14
        # Natural anterior indentation above tragus
        anterior_tuck = math.exp(-(angle_diff(theta, 0.35) ** 2) / 0.32) * 0.16

        ry = base_y + upper_post * 0.90 - anterior_tuck * 0.70 - lobe_taper * 0.75
        rz = base_z + upper_post * 0.75 + lobe_taper * 0.35 - anterior_tuck * 0.20
        if c > 0:  # posterior (+Y)
            ry *= 1.18
        else:      # anterior (-Y, hugs temple smoothly)
            ry *= 0.56
        return ry, rz

    def smooth_gauss(val: float, center: float, width: float) -> float:
        d = (val - center) / width
        return math.exp(-d * d)

    def angle_diff(a: float, b: float) -> float:
        return (a - b + math.pi) % (2.0 * math.pi) - math.pi

    def eval_pinna_point(theta: float, r_norm: float, is_back: bool) -> Vector:
        """Evaluate front or back surface vertex in world coordinates."""
        ry_out, rz_out = ear_outline_radius(theta)
        ry_in, rz_in = 0.175, 0.215

        r_ease = r_norm ** 0.92
        ry = ry_in + (ry_out - ry_in) * r_ease
        rz = rz_in + (rz_out - rz_in) * r_ease

        y_raw = -math.cos(theta) * ry
        z_raw = math.sin(theta) * rz + 0.04 * r_ease
        # Tilt ear naturally ~13 deg posteriorly at top (authentic anatomical ear inclination)
        tilt = math.radians(13.0)
        y = y_raw * math.cos(tilt) + z_raw * math.sin(tilt)
        z = -y_raw * math.sin(tilt) + z_raw * math.cos(tilt)

        # Gentle natural auricle flare off the skull (-0.34 max posteriorly, flush anteriorly)
        posterior_factor = max(0.0, 0.5 * (1.0 - math.cos(theta)))
        base_x = -2.02 - 0.33 * (r_ease ** 1.05) * (0.12 + 0.88 * posterior_factor)
        base_x += 0.04 * math.sin(theta) * r_ease

        # --- Anatomical Surface Relief (Front Surface, -X outward) ---
        # 1. Rolled Helix Rim ONLY along superior -> posterior -> tail (fades completely at anterior cheek & lower lobe!)
        lobe_fade = 1.0 - 0.92 * math.exp(-(angle_diff(theta, 4.72) ** 2) / 0.42)
        ant_fade = 1.0 - 0.96 * math.exp(-(angle_diff(theta, 5.95) ** 2) / 0.35)
        helix_mask = smooth_gauss(r_norm, 0.90, 0.095) * lobe_fade * ant_fade
        # Crus of helix curving horizontally out of concha at theta ~ 0.45
        crus_helix = smooth_gauss(r_norm, 0.42, 0.14) * math.exp(-(angle_diff(theta, 0.42) ** 2) / 0.22)

        # 2. Scaphoid Fossa (deep trough inside the rolled helix)
        scapha_mask = smooth_gauss(r_norm, 0.74, 0.10) * lobe_fade * (0.15 + 0.85 * posterior_factor)

        # 3. Antihelix Y-ridge + Superior & Inferior Crura + Triangular Fossa
        antihelix_arc = math.exp(-(angle_diff(theta, 2.75) ** 2) / 1.35)
        antihelix_mask = smooth_gauss(r_norm, 0.56, 0.105) * antihelix_arc * lobe_fade
        sup_crus = smooth_gauss(r_norm, 0.65, 0.09) * math.exp(-(angle_diff(theta, 1.72) ** 2) / 0.14)
        inf_crus = smooth_gauss(r_norm, 0.48, 0.08) * math.exp(-(angle_diff(theta, 1.15) ** 2) / 0.16)
        tri_fossa = smooth_gauss(r_norm, 0.64, 0.10) * math.exp(-(angle_diff(theta, 1.35) ** 2) / 0.08)

        # 4. Deep Concha Bowl funneling into external acoustic meatus
        concha_mask = smooth_gauss(r_norm, 0.22, 0.16) * (0.25 + 0.75 * posterior_factor)

        # 5. Tragus (distinct anterior cartilaginous flap overhanging meatus) & Antitragus & Intertragic Notch
        tragus_mask = smooth_gauss(r_norm, 0.34, 0.13) * math.exp(-(angle_diff(theta, -0.18) ** 2) / 0.14)
        antitragus_mask = smooth_gauss(r_norm, 0.38, 0.12) * math.exp(-(angle_diff(theta, 4.02) ** 2) / 0.14)
        intertragic_notch = smooth_gauss(r_norm, 0.32, 0.12) * math.exp(-(angle_diff(theta, 4.92) ** 2) / 0.09)

        # 6. Soft rounded fleshy Lobule
        lobule_mask = smooth_gauss(r_norm, 0.60, 0.26) * math.exp(-(angle_diff(theta, 4.72) ** 2) / 0.34)

        relief_front = (
            -0.155 * helix_mask
            -0.080 * crus_helix
            +0.085 * scapha_mask
            -0.135 * antihelix_mask
            -0.085 * sup_crus
            -0.110 * inf_crus
            +0.075 * tri_fossa
            +0.125 * concha_mask
            -0.165 * tragus_mask
            -0.090 * antitragus_mask
            +0.070 * intertragic_notch
            -0.055 * lobule_mask
        )

        thickness = 0.068 + 0.068 * lobule_mask + 0.042 * (1.0 - r_norm) + 0.036 * helix_mask
        edge_taper = math.sqrt(max(0.0, 1.0 - max(0.0, (r_norm - 0.94) / 0.06) ** 2))
        if r_norm > 0.94:
            thickness *= edge_taper

        if not is_back:
            x = base_x + relief_front
            if r_norm > 0.92:
                curl = (r_norm - 0.92) / 0.08
                x += 0.032 * curl * lobe_fade
            if r_norm < 0.08:
                t_in = 1.0 - r_norm / 0.08
                x += 0.055 * t_in
        else:
            relief_back = +0.060 * concha_mask - 0.035 * antihelix_mask + 0.048 * lobule_mask
            x = base_x + thickness + relief_back

        return Vector((x, y, z + meatus_center.z))

    front_grid = []
    back_grid = []
    for ir in range(nr):
        r_norm = ir / (nr - 1)
        ring_f = []
        ring_b = []
        for iu in range(nu):
            theta = 2.0 * math.pi * iu / nu
            pf = eval_pinna_point(theta, r_norm, is_back=False)
            pb = eval_pinna_point(theta, r_norm, is_back=True)
            ring_f.append(bm.verts.new(pf))
            if ir < nr - 1 and ir > 0:
                ring_b.append(bm.verts.new(pb))
            elif ir == 0:
                ring_b.append(bm.verts.new(pf + Vector((0.06, 0.0, 0.0))))
        front_grid.append(ring_f)
        if ir < nr - 1:
            back_grid.append(ring_b)

    # Front faces
    for ir in range(nr - 1):
        for iu in range(nu):
            iun = (iu + 1) % nu
            bm.faces.new((front_grid[ir][iu], front_grid[ir + 1][iu],
                          front_grid[ir + 1][iun], front_grid[ir][iun]))

    # Back faces (reversed winding, joining outer rim front_grid[-1])
    for ir in range(nr - 1):
        r0 = back_grid[ir]
        r1 = front_grid[-1] if ir == nr - 2 else back_grid[ir + 1]
        for iu in range(nu):
            iun = (iu + 1) % nu
            bm.faces.new((r0[iu], r0[iun], r1[iun], r1[iu]))

    # Inner meatus collar connecting front_grid[0] and back_grid[0] cleanly (watertight!)
    for iu in range(nu):
        iun = (iu + 1) % nu
        bm.faces.new((front_grid[0][iu], front_grid[0][iun], back_grid[0][iun], back_grid[0][iu]))

    ob = new_mesh_object("Pinna", bm, col)
    add_subsurf_apply(ob, levels=1)
    return ob


# ---------------------------------------------------------------------------
# 2. Auditory Canal (Posterior Cutaway + Anterior Removable Half)
# ---------------------------------------------------------------------------

def _canal_centerline(t: float) -> tuple[Vector, float, float]:
    """Return (center, radius_y, radius_z) along gently S-curved external auditory canal (t in [0,1])."""
    # Lateral (-X=-2.02) -> Medial (-X=-0.72)
    x = -2.02 + 1.30 * t
    # Subtle physiological S-curve in Z and Y
    z = -0.05 + 0.055 * math.sin(math.pi * t) - 0.035 * t
    y = 0.015 * math.sin(2.0 * math.pi * t)
    # Narrow slightly at bony-cartilaginous isthmus (t ~ 0.55) then flare slightly near eardrum
    isthmus = 1.0 - 0.14 * math.exp(-((t - 0.55) ** 2) / 0.08)
    ry = 0.165 * isthmus
    rz = 0.210 * isthmus
    return Vector((x, y, z)), ry, rz


def _build_canal_half(name: str, col: bpy.types.Collection, is_front: bool) -> bpy.types.Object:
    """Build a thick-walled half-cylinder canal cutaway (posterior Y>=0.02 or anterior Y<=0.015)."""
    bm = bmesh.new()
    nt = 28
    na = 20
    wall = 0.048
    y_split = 0.015 if is_front else 0.022

    # Angular span: posterior covers [-pi/2, +pi/2] around +Y; anterior covers [+pi/2, 3pi/2] around -Y
    ang_start = math.pi * 0.5 if is_front else -math.pi * 0.5
    ang_end = math.pi * 1.5 if is_front else math.pi * 0.5

    inner_rings = []
    outer_rings = []
    for it in range(nt):
        t = it / (nt - 1)
        c, ry, rz = _canal_centerline(t)
        # Bevel medial end obliquely (matching eardrum 55-deg tilt: superior-lateral to inferior-medial)
        in_ring = []
        out_ring = []
        for ia in range(na):
            u = ia / (na - 1)
            ang = ang_start + (ang_end - ang_start) * u
            dy = math.cos(ang)
            dz = math.sin(ang)

            # Oblique medial termination for realistic tympanic sulcus
            bevel_dx = 0.0
            if t > 0.70:
                blend = (t - 0.70) / 0.30
                bevel_dx = -0.10 * dz * blend

            p_in = Vector((c.x + bevel_dx, c.y + dy * ry, c.z + dz * rz))
            p_out = Vector((c.x + bevel_dx, c.y + dy * (ry + wall), c.z + dz * (rz + wall)))
            if ia in (0, na - 1):
                p_in.y = y_split
                p_out.y = y_split
            in_ring.append(bm.verts.new(p_in))
            out_ring.append(bm.verts.new(p_out))
        inner_rings.append(in_ring)
        outer_rings.append(out_ring)

    # Connect inner, outer, and two coronal cut walls (ia=0 and ia=na-1)
    for it in range(nt - 1):
        for ia in range(na - 1):
            # Inner lumen
            bm.faces.new((inner_rings[it][ia], inner_rings[it + 1][ia],
                          inner_rings[it + 1][ia + 1], inner_rings[it][ia + 1]))
            # Outer wall
            bm.faces.new((outer_rings[it][ia], outer_rings[it][ia + 1],
                          outer_rings[it + 1][ia + 1], outer_rings[it + 1][ia]))
        # Coronal cut rims along Y split
        bm.faces.new((inner_rings[it][0], outer_rings[it][0],
                      outer_rings[it + 1][0], inner_rings[it + 1][0]))
        bm.faces.new((inner_rings[it][-1], inner_rings[it + 1][-1],
                      outer_rings[it + 1][-1], outer_rings[it][-1]))

    # Cap lateral & medial end thickness rings
    for ia in range(na - 1):
        bm.faces.new((inner_rings[0][ia], inner_rings[0][ia + 1],
                      outer_rings[0][ia + 1], outer_rings[0][ia]))
        bm.faces.new((inner_rings[-1][ia], outer_rings[-1][ia],
                      outer_rings[-1][ia + 1], inner_rings[-1][ia + 1]))

    ob = new_mesh_object(name, bm, col)
    add_subsurf_apply(ob, levels=1)
    return ob


# ---------------------------------------------------------------------------
# 3. Eardrum (Tympanic Membrane)
# ---------------------------------------------------------------------------

def build_eardrum(col: bpy.types.Collection) -> bpy.types.Object:
    """Build an obliquely tilted concave oval tympanic membrane with thickened fibrous annulus."""
    bm = bmesh.new()
    nu = 48
    nr = 14
    origin = Vector((-0.68, 0.0, -0.07))

    # Tilt plane: normal points laterally (-X), inferiorly (-Z), and slightly anteriorly (-Y)
    normal = Vector((-0.82, -0.18, -0.54)).normalized()
    u_axis = Vector((0.0, 1.0, 0.0)).cross(normal).normalized()
    v_axis = normal.cross(u_axis).normalized()

    ry = 0.215
    rz = 0.245

    front_rings = []
    back_rings = []
    center_f = bm.verts.new(origin + (-normal) * 0.055)  # inward concave apex (umbo)
    center_b = bm.verts.new(origin + (-normal) * 0.072)

    for ir in range(1, nr + 1):
        rn = ir / nr
        # Conical slope peaking inward at umbo + thickened outer annulus rim
        cone_depth = 0.055 * (1.0 - rn ** 1.25)
        thickness = 0.015 + 0.018 * max(0.0, (rn - 0.80) / 0.20)
        rf = []
        rb = []
        for iu in range(nu):
            ang = 2.0 * math.pi * iu / nu
            p_plane = origin + u_axis * (math.cos(ang) * rz * rn) + v_axis * (math.sin(ang) * ry * rn)
            pf = p_plane + (-normal) * cone_depth
            pb = pf + (-normal) * thickness
            rf.append(bm.verts.new(pf))
            rb.append(bm.verts.new(pb))
        front_rings.append(rf)
        back_rings.append(rb)

    # Center triangle fans
    for iu in range(nu):
        iun = (iu + 1) % nu
        bm.faces.new((center_f, front_rings[0][iu], front_rings[0][iun]))
        bm.faces.new((center_b, back_rings[0][iun], back_rings[0][iu]))

    # Concentric quads
    for ir in range(nr - 1):
        for iu in range(nu):
            iun = (iu + 1) % nu
            bm.faces.new((front_rings[ir][iu], front_rings[ir + 1][iu],
                          front_rings[ir + 1][iun], front_rings[ir][iun]))
            bm.faces.new((back_rings[ir][iu], back_rings[ir][iun],
                          back_rings[ir + 1][iun], back_rings[ir + 1][iu]))

    # Outer annulus rim
    for iu in range(nu):
        iun = (iu + 1) % nu
        bm.faces.new((front_rings[-1][iu], back_rings[-1][iu],
                      back_rings[-1][iun], front_rings[-1][iun]))

    return new_mesh_object("Eardrum", bm, col, origin=origin)


# ---------------------------------------------------------------------------
# 4. Ossicles: Malleus, Incus, Hollow-Arch Stapes
# ---------------------------------------------------------------------------

def _build_lobe_skeleton(bm: bmesh.types.BMesh, chains: list[tuple[list[Vector], list[float], float]]) -> None:
    """Build smooth elliptical organic bone shafts into bm."""
    for pts, rads, aspect in chains:
        add_swept_tube_to_bm(bm, pts, rads, sides=18, cap_start=True, cap_end=True, elliptical_aspect=aspect)


def build_malleus(col: bpy.types.Collection) -> bpy.types.Object:
    """Sculpt the Malleus (hammer) with rounded head, neck, lateral process, and manubrium against eardrum."""
    bm = bmesh.new()
    pivot = Vector((-0.54, 0.02, 0.22))

    # Main head -> neck -> manubrium shaft down to umbo
    main_pts = [
        Vector((-0.51, 0.03, 0.42)),   # top of head
        Vector((-0.52, 0.03, 0.34)),   # head center
        Vector((-0.54, 0.02, 0.24)),   # constricted neck
        Vector((-0.57, 0.015, 0.14)),  # upper handle
        Vector((-0.60, 0.01, 0.03)),   # mid handle
        Vector((-0.635, 0.005, -0.09)) # umbo tip touching eardrum medial face
    ]
    main_rads = [0.055, 0.088, 0.044, 0.038, 0.030, 0.022]

    # Lateral process (short bony spur pressing upper eardrum)
    lat_pts = [
        Vector((-0.54, 0.02, 0.21)),
        Vector((-0.61, 0.01, 0.17)),
        Vector((-0.65, 0.005, 0.14)),
    ]
    lat_rads = [0.038, 0.028, 0.018]

    # Anterior ligament process
    ant_pts = [
        Vector((-0.54, 0.02, 0.23)),
        Vector((-0.52, -0.05, 0.21)),
        Vector((-0.50, -0.10, 0.19)),
    ]
    ant_rads = [0.030, 0.022, 0.014]

    _build_lobe_skeleton(bm, [
        (main_pts, main_rads, 0.85),
        (lat_pts, lat_rads, 0.9),
        (ant_pts, ant_rads, 0.85),
    ])

    ob = new_mesh_object("Malleus", bm, col, origin=pivot)
    add_voxel_remesh_decimate(ob, voxel_size=0.011, decimate_ratio=0.45, smooth_iters=2)
    return ob


def build_incus(col: bpy.types.Collection) -> bpy.types.Object:
    """Sculpt the Incus (anvil) articulating cleanly with Malleus head and Stapes head."""
    bm = bmesh.new()
    pivot = Vector((-0.42, 0.04, 0.28))

    # Body -> descending long crus -> medial lenticular process
    long_pts = [
        Vector((-0.47, 0.035, 0.36)),  # articular saddle meeting malleus head
        Vector((-0.41, 0.045, 0.33)),  # thick molar-like body
        Vector((-0.37, 0.045, 0.23)),  # upper long crus
        Vector((-0.34, 0.035, 0.13)),  # mid long crus
        Vector((-0.30, 0.020, 0.05)),  # distal curve
        Vector((-0.24, 0.012, 0.04)),  # curving medially
        Vector((-0.20, 0.010, 0.04)),  # lenticular process meeting stapes head
    ]
    long_rads = [0.072, 0.082, 0.042, 0.032, 0.026, 0.024, 0.030]

    # Short crus extending posteriorly toward fossa incudis
    short_pts = [
        Vector((-0.40, 0.045, 0.33)),
        Vector((-0.31, 0.10, 0.35)),
        Vector((-0.22, 0.16, 0.36)),
    ]
    short_rads = [0.055, 0.038, 0.022]

    _build_lobe_skeleton(bm, [
        (long_pts, long_rads, 0.88),
        (short_pts, short_rads, 0.85),
    ])

    ob = new_mesh_object("Incus", bm, col, origin=pivot)
    add_voxel_remesh_decimate(ob, voxel_size=0.011, decimate_ratio=0.45, smooth_iters=2)
    return ob


def build_stapes(col: bpy.types.Collection) -> bpy.types.Object:
    """Sculpt a true hollow-arch Stapes stirrup tilted obliquely so its open arch is clearly visible."""
    bm = bmesh.new()
    foot_center = Vector((-0.01, 0.01, 0.04))

    # Head + neck
    head_pts = [
        Vector((-0.205, 0.01, 0.04)),
        Vector((-0.168, 0.01, 0.04)),
        Vector((-0.140, 0.01, 0.04)),
    ]
    head_rads = [0.028, 0.020, 0.018]

    # Tilt crura separation ~48 deg in Y-Z so the hollow obturator foramen is unmistakably visible from front cutaway!
    ang_tilt = math.radians(48.0)
    dy_s, dz_s = math.cos(ang_tilt), math.sin(ang_tilt)

    # Anterior-inferior crus
    ant_crus = [
        Vector((-0.145, 0.01 - 0.008 * dy_s, 0.04 - 0.008 * dz_s)),
        Vector((-0.105, 0.01 - 0.048 * dy_s, 0.04 - 0.048 * dz_s)),
        Vector((-0.058, 0.01 - 0.062 * dy_s, 0.04 - 0.062 * dz_s)),
        Vector((-0.016, 0.01 - 0.048 * dy_s, 0.04 - 0.048 * dz_s)),
    ]
    crus_rads = [0.014, 0.012, 0.012, 0.014]

    # Posterior-superior crus
    post_crus = [
        Vector((-0.145, 0.01 + 0.008 * dy_s, 0.04 + 0.008 * dz_s)),
        Vector((-0.105, 0.01 + 0.048 * dy_s, 0.04 + 0.048 * dz_s)),
        Vector((-0.058, 0.01 + 0.062 * dy_s, 0.04 + 0.062 * dz_s)),
        Vector((-0.016, 0.01 + 0.048 * dy_s, 0.04 + 0.048 * dz_s)),
    ]

    _build_lobe_skeleton(bm, [
        (head_pts, head_rads, 1.0),
        (ant_crus, crus_rads, 1.0),
        (post_crus, crus_rads, 1.0),
    ])

    # Oval footplate aligned with tilted crura in YZ plane at X = -0.01
    nu = 24
    plate_thick = 0.020
    rx_major = 0.072
    rx_minor = 0.044
    u_ax = Vector((0.0, dy_s, dz_s)).normalized()
    v_ax = Vector((0.0, -dz_s, dy_s)).normalized()
    ring_l, ring_r = [], []
    for i in range(nu):
        a = 2.0 * math.pi * i / nu
        off = u_ax * (math.cos(a) * rx_major) + v_ax * (math.sin(a) * rx_minor)
        ring_l.append(bm.verts.new(Vector((-0.020, 0.01, 0.04)) + off))
        ring_r.append(bm.verts.new(Vector((-0.020 + plate_thick, 0.01, 0.04)) + off))
    c_l = bm.verts.new(Vector((-0.020, 0.01, 0.04)))
    c_r = bm.verts.new(Vector((-0.020 + plate_thick, 0.01, 0.04)))
    for i in range(nu):
        inext = (i + 1) % nu
        bm.faces.new((c_l, ring_l[inext], ring_l[i]))
        bm.faces.new((c_r, ring_r[i], ring_r[inext]))
        bm.faces.new((ring_l[i], ring_l[inext], ring_r[inext], ring_r[i]))

    ob = new_mesh_object("Stapes", bm, col, origin=foot_center)
    add_voxel_remesh_decimate(ob, voxel_size=0.005, decimate_ratio=0.48, smooth_iters=2)
    return ob


# ---------------------------------------------------------------------------
# 5. Oval Window, Round Window, Eustachian Tube
# ---------------------------------------------------------------------------

def build_window_membrane(name: str, col: bpy.types.Collection, center: Vector,
                          normal: Vector, ry: float, rz: float, bulge: float = 0.015) -> bpy.types.Object:
    """Build an oval/round window annular membrane with subtle convex pillow."""
    bm = bmesh.new()
    nu = 36
    nr = 6
    n = normal.normalized()
    u = Vector((0.0, 0.0, 1.0)).cross(n)
    if u.length < 1e-3:
        u = Vector((0.0, 1.0, 0.0)).cross(n)
    u.normalize()
    v = n.cross(u).normalized()

    c_f = bm.verts.new(center + n * bulge)
    c_b = bm.verts.new(center - n * 0.015)
    f_rings, b_rings = [], []
    for ir in range(1, nr + 1):
        rn = ir / nr
        b_h = bulge * (1.0 - rn * rn)
        rf, rb = [], []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / nu
            p = center + u * (math.cos(a) * ry * rn) + v * (math.sin(a) * rz * rn)
            rf.append(bm.verts.new(p + n * b_h))
            rb.append(bm.verts.new(p - n * 0.015))
        f_rings.append(rf)
        b_rings.append(rb)

    for iu in range(nu):
        iun = (iu + 1) % nu
        bm.faces.new((c_f, f_rings[0][iu], f_rings[0][iun]))
        bm.faces.new((c_b, b_rings[0][iun], b_rings[0][iu]))
        bm.faces.new((f_rings[-1][iu], b_rings[-1][iu], b_rings[-1][iun], f_rings[-1][iun]))
    for ir in range(nr - 1):
        for iu in range(nu):
            iun = (iu + 1) % nu
            bm.faces.new((f_rings[ir][iu], f_rings[ir + 1][iu], f_rings[ir + 1][iun], f_rings[ir][iun]))
            bm.faces.new((b_rings[ir][iu], b_rings[ir][iun], b_rings[ir + 1][iun], b_rings[ir + 1][iu]))

    return new_mesh_object(name, bm, col, origin=center)


def build_eustachian_tube(col: bpy.types.Collection) -> bpy.types.Object:
    """Build a curved cutaway Eustachian tube descending anteroinferiorly from middle ear."""
    bm = bmesh.new()
    nt = 26
    na = 20
    wall = 0.042

    pts = []
    rads = []
    for i in range(nt):
        t = i / (nt - 1)
        x = -0.35 + 1.18 * (t ** 1.05)
        y = -0.02 - 0.14 * math.sin(math.pi * 0.5 * t)
        z = -0.24 - 1.14 * t + 0.08 * math.sin(math.pi * t)
        # Narrow bony isthmus near t=0.2, flaring smoothly at pharyngeal end t=1.0
        r = 0.068 - 0.018 * math.exp(-((t - 0.22) ** 2) / 0.05) + 0.075 * (t ** 1.6)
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

    inner_rings, outer_rings = [], []
    for i in range(nt):
        tvec = tangents[i]
        # Half-tube open toward -Y cutaway viewer (arc around +Y back wall)
        n_lat = tvec.cross(Vector((0.0, 1.0, 0.0))).normalized()
        n_back = n_lat.cross(tvec).normalized()
        if n_back.y < 0:
            n_back.negate()
        in_r, out_r = [], []
        for ia in range(na):
            ang = math.pi * (ia / (na - 1) - 0.5)  # [-pi/2, +pi/2]
            dir_v = n_back * math.cos(ang) + n_lat * math.sin(ang)
            in_r.append(bm.verts.new(pts[i] + dir_v * rads[i]))
            out_r.append(bm.verts.new(pts[i] + dir_v * (rads[i] + wall)))
        inner_rings.append(in_r)
        outer_rings.append(out_r)

    for i in range(nt - 1):
        for ia in range(na - 1):
            bm.faces.new((inner_rings[i][ia], inner_rings[i + 1][ia],
                          inner_rings[i + 1][ia + 1], inner_rings[i][ia + 1]))
            bm.faces.new((outer_rings[i][ia], outer_rings[i][ia + 1],
                          outer_rings[i + 1][ia + 1], outer_rings[i + 1][ia]))
        bm.faces.new((inner_rings[i][0], outer_rings[i][0],
                      outer_rings[i + 1][0], inner_rings[i + 1][0]))
        bm.faces.new((inner_rings[i][-1], inner_rings[i + 1][-1],
                      outer_rings[i + 1][-1], outer_rings[i][-1]))
    for ia in range(na - 1):
        bm.faces.new((inner_rings[0][ia], inner_rings[0][ia + 1],
                      outer_rings[0][ia + 1], outer_rings[0][ia]))
        bm.faces.new((inner_rings[-1][ia], outer_rings[-1][ia],
                      outer_rings[-1][ia + 1], inner_rings[-1][ia + 1]))

    ob = new_mesh_object("Eustachian_Tube", bm, col)
    add_subsurf_apply(ob, levels=1)
    return ob


# ---------------------------------------------------------------------------
# 6. Inner Ear: Vestibule & Three Orthogonal Semicircular Canals
# ---------------------------------------------------------------------------

def build_vestibule(col: bpy.types.Collection) -> bpy.types.Object:
    """Build the smooth ovoid central Vestibule bridging oval window, canals, and cochlea."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.17)
    for v in bm.verts:
        x, y, z = v.co.x * 1.18, v.co.y * 0.85, v.co.z * 1.06
        if x > 0:
            z -= 0.03 * (x / 0.20)
        v.co = Vector((x + 0.19, y + 0.03, z + 0.07))
    return new_mesh_object("Vestibule", bm, col)


def _arc_points(center: Vector, u_dir: Vector, v_dir: Vector, rx: float, rz: float,
                ang0: float, ang1: float, n: int) -> list[Vector]:
    u = u_dir.normalized()
    v = v_dir.normalized()
    return [
        center + u * (math.cos(ang0 + (ang1 - ang0) * i / (n - 1)) * rx)
        + v * (math.sin(ang0 + (ang1 - ang0) * i / (n - 1)) * rz)
        for i in range(n)
    ]


def build_semicircular_canals(col: bpy.types.Collection) -> bpy.types.Object:
    """Build three mutually orthogonal Semicircular Canals with distinct open loops, ampullae & crus commune."""
    bm = bmesh.new()

    # 1. Superior (Anterior) Canal: tall vertical arch cleanly facing viewer-oblique
    sup_pts = _arc_points(
        center=Vector((0.18, 0.05, 0.44)),
        u_dir=Vector((-0.90, -0.42, 0.0)),
        v_dir=Vector((0.0, 0.0, 1.0)),
        rx=0.26, rz=0.42,
        ang0=math.radians(-42), ang1=math.radians(225),
        n=36,
    )
    sup_rads = [
        0.042 + 0.038 * math.exp(-((i - 6) ** 2) / 10.0)
        for i in range(len(sup_pts))
    ]

    # 2. Posterior Canal: sweeping orthogonal arch rising posteriorly-medially, meeting Crus Commune
    post_pts = _arc_points(
        center=Vector((0.40, 0.22, 0.26)),
        u_dir=Vector((0.76, 0.64, 0.0)),
        v_dir=Vector((-0.06, 0.06, 1.0)),
        rx=0.25, rz=0.33,
        ang0=math.radians(-62), ang1=math.radians(172),
        n=34,
    )
    post_rads = [
        0.042 + 0.036 * math.exp(-((i - 5) ** 2) / 9.0)
        for i in range(len(post_pts))
    ]

    # 3. Lateral (Horizontal) Canal: distinct horizontal arch bowing laterally & posteriorly
    lat_pts = _arc_points(
        center=Vector((0.18, 0.26, 0.19)),
        u_dir=Vector((-0.88, 0.22, 0.14)),
        v_dir=Vector((0.22, 0.96, -0.10)),
        rx=0.23, rz=0.26,
        ang0=math.radians(-28), ang1=math.radians(208),
        n=32,
    )
    lat_rads = [
        0.040 + 0.034 * math.exp(-((i - 5) ** 2) / 9.0)
        for i in range(len(lat_pts))
    ]

    # Crus Commune smooth shared vertical limb bridging Superior & Posterior arches into Vestibule
    crus_pts = [
        Vector((0.33, 0.13, 0.54)),
        Vector((0.28, 0.10, 0.35)),
        Vector((0.23, 0.06, 0.15)),
    ]
    crus_rads = [0.052, 0.056, 0.060]

    add_swept_tube_to_bm(bm, sup_pts, sup_rads, sides=18, cap_start=True, cap_end=True)
    add_swept_tube_to_bm(bm, post_pts, post_rads, sides=18, cap_start=True, cap_end=True)
    add_swept_tube_to_bm(bm, lat_pts, lat_rads, sides=18, cap_start=True, cap_end=True)
    add_swept_tube_to_bm(bm, crus_pts, crus_rads, sides=18, cap_start=True, cap_end=True)

    ob = new_mesh_object("Semicircular_Canals", bm, col)
    add_voxel_remesh_decimate(ob, voxel_size=0.010, decimate_ratio=0.48, smooth_iters=2)
    return ob


# ---------------------------------------------------------------------------
# 7. Cochlea: 2.5-Turn Cutaway Spiral, Basilar Membrane & Hair Cells Organ
# ---------------------------------------------------------------------------

def _cochlea_spine(u: float) -> tuple[Vector, Vector, Vector, Vector, float, float]:
    """Parametric 2.45-turn spiral cochlea (u=0 base -> u=1 apex) with clean non-overlapping turns."""
    turns = 2.45
    theta = u * turns * 2.0 * math.pi + 0.35
    modiolus_origin = Vector((0.52, 0.02, -0.10))
    axis = Vector((0.90, -0.36, 0.20)).normalized()
    ref_up = Vector((0.0, 0.0, 1.0))
    e1 = ref_up.cross(axis).normalized()
    e2 = axis.cross(e1).normalized()

    # Generous axial climb & taper so consecutive turns never self-intersect
    major_r = 0.35 * ((1.0 - 0.66 * u) ** 0.88)
    tube_r = 0.102 * (1.0 - 0.44 * u)
    axial_h = 0.72 * (u ** 0.94)

    radial = (e1 * math.cos(theta) + e2 * math.sin(theta)).normalized()
    pt = modiolus_origin + axis * axial_h + radial * major_r

    du = 1e-4
    u2 = min(1.0, u + du) if u < 1.0 - du else u - du
    th2 = u2 * turns * 2.0 * math.pi + 0.35
    r2 = 0.35 * ((1.0 - 0.66 * u2) ** 0.88)
    h2 = 0.72 * (u2 ** 0.94)
    pt2 = modiolus_origin + axis * h2 + (e1 * math.cos(th2) + e2 * math.sin(th2)).normalized() * r2
    tangent = (pt2 - pt).normalized() if u < 1.0 - du else (pt - pt2).normalized()

    return pt, tangent, radial, axis, major_r, tube_r


def build_cochlea_shell(name: str, col: bpy.types.Collection, is_front: bool) -> bpy.types.Object:
    """Build thick-walled 2.45-turn Cochlea spiral cutaway (camera-facing C-channel back or front cap)."""
    bm = bmesh.new()
    nu = 140
    na = 18
    wall = 0.028

    in_rings, out_rings = [], []
    for iu in range(nu):
        u = iu / (nu - 1)
        pt, tangent, radial, axis, _, tr = _cochlea_spine(u)
        # Orthonormal cross-section perpendicular to curve tangent, aligned with camera (-Y)
        cam_fwd = Vector((0.0, -1.0, 0.0))
        cut_n = cam_fwd - tangent * cam_fwd.dot(tangent)
        if cut_n.length < 0.12:
            cut_n = radial - tangent * radial.dot(tangent)
        cut_n.normalize()
        binorm = tangent.cross(cut_n).normalized()

        # Leave clean angular clearance between Back and Front so zero coplanar z-fighting
        if not is_front:
            a0, a1 = math.pi * 0.54, math.pi * 1.46
        else:
            a0, a1 = -math.pi * 0.43, math.pi * 0.43
        shift_y = Vector((0.0, -0.008, 0.0)) if is_front else Vector((0.0, 0.0, 0.0))

        in_r, out_r = [], []
        for ia in range(na):
            a = a0 + (a1 - a0) * (ia / (na - 1))
            offset_dir = (cut_n * math.cos(a) + binorm * math.sin(a)).normalized()
            in_r.append(bm.verts.new(pt + shift_y + offset_dir * tr))
            out_r.append(bm.verts.new(pt + shift_y + offset_dir * (tr + wall)))
        in_rings.append(in_r)
        out_rings.append(out_r)

    for iu in range(nu - 1):
        for ia in range(na - 1):
            bm.faces.new((in_rings[iu][ia], in_rings[iu + 1][ia],
                          in_rings[iu + 1][ia + 1], in_rings[iu][ia + 1]))
            bm.faces.new((out_rings[iu][ia], out_rings[iu][ia + 1],
                          out_rings[iu + 1][ia + 1], out_rings[iu + 1][ia]))
        bm.faces.new((in_rings[iu][0], out_rings[iu][0],
                      out_rings[iu + 1][0], in_rings[iu + 1][0]))
        bm.faces.new((in_rings[iu][-1], in_rings[iu + 1][-1],
                      out_rings[iu + 1][-1], out_rings[iu][-1]))

    for ia in range(na - 1):
        bm.faces.new((in_rings[0][ia], in_rings[0][ia + 1],
                      out_rings[0][ia + 1], out_rings[0][ia]))
        bm.faces.new((in_rings[-1][ia], out_rings[-1][ia],
                      out_rings[-1][ia + 1], in_rings[-1][ia + 1]))

    if not is_front:
        # Central conical modiolus core (kept slightly tighter so never touches inner turns)
        m_rings = []
        ax = Vector((0.90, -0.36, 0.20)).normalized()
        e1 = Vector((0.0, 0.0, 1.0)).cross(ax).normalized()
        e2 = ax.cross(e1).normalized()
        for k in range(14):
            uk = k / 13.0
            center = Vector((0.52, 0.02, -0.10)) + ax * (0.68 * uk)
            r_mod = 0.165 * (1.0 - 0.65 * uk)
            ring = []
            for j in range(24):
                ang = 2.0 * math.pi * j / 24
                ring.append(bm.verts.new(center + (e1 * math.cos(ang) + e2 * math.sin(ang)) * r_mod))
            m_rings.append(ring)
        for k in range(13):
            for j in range(24):
                jn = (j + 1) % 24
                bm.faces.new((m_rings[k][j], m_rings[k][jn], m_rings[k + 1][jn], m_rings[k + 1][j]))
        c0 = bm.verts.new(Vector((0.52, 0.02, -0.10)))
        c1 = bm.verts.new(Vector((0.52, 0.02, -0.10)) + ax * 0.69)
        for j in range(24):
            jn = (j + 1) % 24
            bm.faces.new((c0, m_rings[0][jn], m_rings[0][j]))
            bm.faces.new((c1, m_rings[-1][j], m_rings[-1][jn]))

    ob = new_mesh_object(name, bm, col)
    add_subsurf_apply(ob, levels=1)
    return ob


def build_basilar_membrane(col: bpy.types.Collection) -> bpy.types.Object:
    """Build the 2.45-turn Basilar Membrane ribbon (narrow at high-freq base, wide at low-freq apex)
    with non-overlapping UVs where U strictly encodes base(0)->apex(1)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    nu = 150
    nw = 5
    thick = 0.009

    top_grid = []
    bot_grid = []
    for iu in range(nu):
        u = iu / (nu - 1)
        pt, _, radial, axis, _, tr = _cochlea_spine(u)
        width = 0.042 + 0.056 * u
        inner_edge = pt - radial * (tr * 0.68)
        outer_edge = inner_edge + radial * width

        row_t, row_b = [], []
        for iw in range(nw):
            v = iw / (nw - 1)
            p = inner_edge.lerp(outer_edge, v)
            row_t.append(bm.verts.new(p + axis * (thick * 0.5)))
            row_b.append(bm.verts.new(p - axis * (thick * 0.5)))
        top_grid.append(row_t)
        bot_grid.append(row_b)

    for iu in range(nu - 1):
        u0 = 0.005 + 0.990 * (iu / (nu - 1))
        u1 = 0.005 + 0.990 * ((iu + 1) / (nu - 1))
        for iw in range(nw - 1):
            v0_t = 0.04 + 0.42 * (iw / (nw - 1))
            v1_t = 0.04 + 0.42 * ((iw + 1) / (nw - 1))
            f_top = bm.faces.new((top_grid[iu][iw], top_grid[iu + 1][iw],
                                  top_grid[iu + 1][iw + 1], top_grid[iu][iw + 1]))
            for lp, uv_val in zip(f_top.loops, [(u0, v0_t), (u1, v0_t), (u1, v1_t), (u0, v1_t)]):
                lp[uv_layer].uv = uv_val

            v0_b = 0.54 + 0.42 * (iw / (nw - 1))
            v1_b = 0.54 + 0.42 * ((iw + 1) / (nw - 1))
            f_bot = bm.faces.new((bot_grid[iu][iw], bot_grid[iu][iw + 1],
                                  bot_grid[iu + 1][iw + 1], bot_grid[iu + 1][iw]))
            for lp, uv_val in zip(f_bot.loops, [(u0, v0_b), (u0, v1_b), (u1, v1_b), (u1, v0_b)]):
                lp[uv_layer].uv = uv_val

        # Non-zero area side-edge UV strips
        f_in = bm.faces.new((top_grid[iu][0], bot_grid[iu][0], bot_grid[iu + 1][0], top_grid[iu + 1][0]))
        for lp, uv_val in zip(f_in.loops, [(u0, 0.005), (u0, 0.035), (u1, 0.035), (u1, 0.005)]):
            lp[uv_layer].uv = uv_val

        f_out = bm.faces.new((top_grid[iu][-1], top_grid[iu + 1][-1], bot_grid[iu + 1][-1], bot_grid[iu][-1]))
        for lp, uv_val in zip(f_out.loops, [(u0, 0.465), (u1, 0.465), (u1, 0.535), (u0, 0.535)]):
            lp[uv_layer].uv = uv_val

    # Non-zero area end caps
    for iw in range(nw - 1):
        vt0 = 0.04 + 0.42 * (iw / (nw - 1))
        vt1 = 0.04 + 0.42 * ((iw + 1) / (nw - 1))
        f0 = bm.faces.new((top_grid[0][iw], top_grid[0][iw + 1], bot_grid[0][iw + 1], bot_grid[0][iw]))
        for lp, uv_val in zip(f0.loops, [(0.001, vt0), (0.001, vt1), (0.004, vt1), (0.004, vt0)]):
            lp[uv_layer].uv = uv_val
        f1 = bm.faces.new((top_grid[-1][iw], bot_grid[-1][iw], bot_grid[-1][iw + 1], top_grid[-1][iw + 1]))
        for lp, uv_val in zip(f1.loops, [(0.996, vt0), (0.999, vt0), (0.999, vt1), (0.996, vt1)]):
            lp[uv_layer].uv = uv_val

    return new_mesh_object("Basilar_Membrane", bm, col)


def build_hair_cells_organ(col: bpy.types.Collection) -> bpy.types.Object:
    """Build a continuous sculpted Organ of Corti sensory ridge with micro-undulations (single clean island)."""
    bm = bmesh.new()
    nu = 140
    pts, rads = [], []
    for iu in range(nu):
        u = iu / (nu - 1)
        pt, _, radial, axis, _, tr = _cochlea_spine(u)
        width = 0.042 + 0.056 * u
        ridge_pos = pt - radial * (tr * 0.68) + radial * (width * 0.54) + axis * 0.015
        pts.append(ridge_pos)
        # Subtle rhythmic sensory bundle undulation along spiral (zero detached parts)
        pulse = 1.0 + 0.18 * math.sin(u * 90.0 * math.pi)
        rads.append((0.014 + 0.007 * u) * pulse)

    add_swept_tube_to_bm(bm, pts, rads, sides=12, cap_start=True, cap_end=True, elliptical_aspect=0.80)
    return new_mesh_object("Hair_Cells_Organ", bm, col)


# ---------------------------------------------------------------------------
# 8. Auditory Nerve (CN VIII: Cochlear + Vestibular Roots)
# ---------------------------------------------------------------------------

def build_auditory_nerve(col: bpy.types.Collection) -> bpy.types.Object:
    """Build the vestibulocochlear nerve (CN VIII) with braided cochlear & vestibular fascicles."""
    bm = bmesh.new()

    # Main trunk from modiolus exit to brainstem exit (+X = +2.10)
    trunk_pts = [
        Vector((0.88, -0.08, 0.02)),
        Vector((1.22, -0.09, 0.03)),
        Vector((1.58, -0.07, 0.04)),
        Vector((2.05, -0.04, 0.05)),
    ]
    trunk_rads = [0.105, 0.132, 0.140, 0.145]
    add_swept_tube_to_bm(bm, trunk_pts, trunk_rads, sides=20, cap_start=True, cap_end=True, elliptical_aspect=0.88)

    # Cochlear fascicles fanning out of the spiral modiolus turns
    for k, (u_val, dy, dz) in enumerate([(0.20, -0.03, -0.05), (0.45, -0.05, 0.02),
                                         (0.70, -0.08, 0.06), (0.90, -0.10, 0.01)]):
        pt, _, _, _, _, _ = _cochlea_spine(u_val)
        strand = [
            pt.lerp(Vector((0.72, -0.04, 0.0)), 0.55),
            Vector((0.95, -0.07 + dy * 0.5, 0.01 + dz)),
            Vector((1.30, -0.08 + dy * 0.25, 0.02 + dz * 0.4)),
            Vector((1.88, -0.05, 0.04)),
        ]
        add_swept_tube_to_bm(bm, strand, [0.028, 0.036, 0.040, 0.036], sides=10, cap_start=True, cap_end=True)

    # Vestibular nerve branch connecting vestibule/ampullae into main CN VIII trunk
    vest_branch = [
        Vector((0.36, 0.08, 0.20)),
        Vector((0.68, 0.03, 0.17)),
        Vector((1.05, -0.02, 0.12)),
        Vector((1.48, -0.05, 0.07)),
        Vector((1.95, -0.04, 0.05)),
    ]
    add_swept_tube_to_bm(bm, vest_branch, [0.046, 0.052, 0.054, 0.048, 0.040], sides=14, cap_start=True, cap_end=True)

    ob = new_mesh_object("Auditory_Nerve", bm, col)
    add_voxel_remesh_decimate(ob, voxel_size=0.014, decimate_ratio=0.45, smooth_iters=2)
    return ob


# ---------------------------------------------------------------------------
# 9. Temporal Bone Housing (Sculpted Back Cutaway + Removable Front Cap)
# ---------------------------------------------------------------------------

def _build_temporal_block(name: str, col: bpy.types.Collection, is_front: bool,
                          cutters: list[bpy.types.Object]) -> bpy.types.Object:
    """Create an organic anatomical cranial temporal bone (squamous dome + mastoid curve + petrous taper)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=8, use_grid_fill=True)

    y_min = -0.78 if is_front else 0.032
    y_max = 0.014 if is_front else 0.84

    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0  # [-1, 1]
        # Base anatomical silhouette: squamous temporal superior, mastoid inferior-lateral, petrous medial
        # Shift lateral start slightly medial for front cap so zero coplanar overlap with Pinna
        x_lat = -1.94 if is_front else -2.00
        x_med = 1.54
        x = x_lat + (nx * 0.5 + 0.5) * (x_med - x_lat)
        # Organic superoinferior arch: tallest around X=-0.5..+0.2, tapering medially & rounding laterally
        arch = 1.0 - 0.34 * max(0.0, (x + 0.10) / 1.60) ** 1.45
        lat_round = 1.0 - 0.18 * max(0.0, (-x - 1.25) / 0.80) ** 1.8
        # Organic rounding of the silhouette corners in X-Z plane
        corner_soft = math.sqrt(max(0.15, 1.0 - 0.22 * (nx ** 4) - 0.10 * (nz ** 4)))
        z = -0.04 + nz * 1.34 * arch * lat_round * corner_soft

        y = y_min + (ny * 0.5 + 0.5) * (y_max - y_min)
        is_cut_face = (ny < -0.85 and not is_front) or (ny > 0.85 and is_front)
        if not is_cut_face:
            edge_r = math.sqrt(max(0.0, (nx ** 2 * 0.55 + nz ** 2 * 0.45)))
            if edge_r > 0.58:
                pull = min(0.36, (edge_r - 0.58) * 0.72)
                if is_front:
                    y += pull * 0.62
                else:
                    y -= pull * 0.62
        v.co = Vector((x, y, z))

    ob = new_mesh_object(name, bm, col)
    for cutter in cutters:
        boolean_op(ob, cutter, operation="DIFFERENCE", solver="FLOAT")
    assert len(ob.data.polygons) > 10, f"{name} empty after boolean!"

    add_voxel_remesh_decimate(ob, voxel_size=0.026, decimate_ratio=0.38, smooth_iters=2)
    assert len(ob.data.polygons) > 10, f"{name} empty after remesh!"
    return ob


def build_cavity_cutters(col: bpy.types.Collection) -> list[bpy.types.Object]:
    """Create temporary solid cutter volumes representing the ear canal, tympanic cavity, labyrinth & nerve channel."""
    cutters = []

    # 1. Auditory canal bore cutter
    bm1 = bmesh.new()
    pts1, rads1 = [], []
    for i in range(24):
        t = i / 23.0
        c, ry, rz = _canal_centerline(t)
        pts1.append(c)
        rads1.append(max(ry, rz) + 0.058)
    add_swept_tube_to_bm(bm1, pts1, rads1, sides=18, cap_start=True, cap_end=True)
    cutters.append(new_mesh_object("_Cutter_Canal", bm1, col))

    # 2. Tympanic cavity (middle ear air chamber + epitympanic recess)
    bm2 = bmesh.new()
    bmesh.ops.create_icosphere(bm2, subdivisions=3, radius=0.46)
    for v in bm2.verts:
        v.co = Vector((v.co.x * 0.94 - 0.34, v.co.y * 0.72, v.co.z * 1.18 + 0.06))
    cutters.append(new_mesh_object("_Cutter_Tympanic", bm2, col))

    # 3. Inner ear bony labyrinth pocket (generous clearance around canals, vestibule, cochlea & front cap)
    bm3 = bmesh.new()
    bmesh.ops.create_icosphere(bm3, subdivisions=3, radius=0.62)
    for v in bm3.verts:
        v.co = Vector((v.co.x * 1.14 + 0.48, v.co.y * 1.15 + 0.08, v.co.z * 1.24 + 0.26))
    cutters.append(new_mesh_object("_Cutter_Labyrinth", bm3, col))

    # 4. Internal acoustic meatus (auditory nerve exit tunnel) + Eustachian channel
    bm4 = bmesh.new()
    add_swept_tube_to_bm(bm4, [Vector((0.75, -0.06, 0.02)), Vector((1.75, -0.05, 0.04))],
                         [0.24, 0.24], sides=16, cap_start=True, cap_end=True)
    eust_pts = [
        Vector((-0.35, -0.02, -0.24)),
        Vector((0.25, -0.09, -0.78)),
        Vector((0.90, -0.18, -1.42)),
    ]
    add_swept_tube_to_bm(bm4, eust_pts, [0.15, 0.175, 0.25], sides=16, cap_start=True, cap_end=True)
    cutters.append(new_mesh_object("_Cutter_Tunnels", bm4, col))

    return cutters


# ---------------------------------------------------------------------------
# Procedural Tissue Shaders + Cycles PBR Texture Baking
# ---------------------------------------------------------------------------

def _make_procedural_materials() -> dict[str, bpy.types.Material]:
    """Create 8 biologically accurate procedural materials ready for Cycles PBR texture baking."""
    mats: dict[str, bpy.types.Material] = {}

    def base_mat(name: str) -> tuple[bpy.types.Material, bpy.types.NodeTree, bpy.types.Node]:
        m = bpy.data.materials.new(name)
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        mats[name] = m
        return m, nt, bsdf

    # 1. Mat_Skin_Pinna (Warm organic skin with baked AO crevice shading inside ear folds)
    _, nt, bsdf = base_mat("Mat_Skin_Pinna")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 45.0
    noise.inputs["Detail"].default_value = 6.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.76, 0.50, 0.40, 1.0)
    ramp.color_ramp.elements[1].color = (0.87, 0.63, 0.52, 1.0)
    ao_pinna = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_pinna.samples = 8
    ao_pinna.inputs["Distance"].default_value = 0.28
    ao_tint = nt.nodes.new("ShaderNodeValToRGB")
    ao_tint.color_ramp.elements[0].color = (0.58, 0.30, 0.24, 1.0)
    ao_tint.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.72
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.07
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ao_pinna.outputs["AO"], ao_tint.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], mix_ao.inputs["A"])
    nt.links.new(ao_tint.outputs["Color"], mix_ao.inputs["B"])
    nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.50
    bsdf.inputs["Specular IOR Level"].default_value = 0.42

    # 2. Mat_Temporal_Bone (Cortical ivory outer + finer organic trabecular bone marrow on coronal cut face)
    _, nt, bsdf = base_mat("Mat_Temporal_Bone")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 36.0
    vor.feature = "DISTANCE_TO_EDGE"
    noise_m = nt.nodes.new("ShaderNodeTexNoise")
    noise_m.inputs["Scale"].default_value = 22.0
    noise_m.inputs["Detail"].default_value = 7.0
    noise_b = nt.nodes.new("ShaderNodeTexNoise")
    noise_b.inputs["Scale"].default_value = 16.0
    noise_b.inputs["Detail"].default_value = 5.0

    # Combine Noise + Voronoi so diploe marrow pores look organic rather than uniform dots
    mix_pore = nt.nodes.new("ShaderNodeMix")
    mix_pore.data_type = "FLOAT"
    mix_pore.inputs["Factor"].default_value = 0.55

    abs_y = nt.nodes.new("ShaderNodeMath")
    abs_y.operation = "ABSOLUTE"
    cut_mask = nt.nodes.new("ShaderNodeMapRange")
    cut_mask.inputs["From Min"].default_value = 0.72
    cut_mask.inputs["From Max"].default_value = 0.88

    marrow_ramp = nt.nodes.new("ShaderNodeValToRGB")
    marrow_ramp.color_ramp.elements[0].color = (0.52, 0.25, 0.20, 1.0)
    marrow_ramp.color_ramp.elements[0].position = 0.26
    marrow_ramp.color_ramp.elements[1].color = (0.88, 0.78, 0.65, 1.0)
    marrow_ramp.color_ramp.elements[1].position = 0.62

    cort_ramp = nt.nodes.new("ShaderNodeValToRGB")
    cort_ramp.color_ramp.elements[0].color = (0.78, 0.71, 0.60, 1.0)
    cort_ramp.color_ramp.elements[1].color = (0.91, 0.85, 0.74, 1.0)

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    bump_b = nt.nodes.new("ShaderNodeBump")
    bump_b.inputs["Strength"].default_value = 0.16
    bump_b.inputs["Distance"].default_value = 0.012

    nt.links.new(geom.outputs["Normal"], sep_n.inputs["Vector"])
    nt.links.new(sep_n.outputs["Y"], abs_y.inputs[0])
    nt.links.new(abs_y.outputs["Value"], cut_mask.inputs["Value"])
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], noise_m.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], noise_b.inputs["Vector"])
    nt.links.new(vor.outputs["Distance"], mix_pore.inputs["A"])
    nt.links.new(noise_m.outputs["Fac"], mix_pore.inputs["B"])
    nt.links.new(mix_pore.outputs["Result"], marrow_ramp.inputs["Fac"])
    nt.links.new(noise_b.outputs["Fac"], cort_ramp.inputs["Fac"])
    nt.links.new(cut_mask.outputs["Result"], mix_col.inputs["Factor"])
    nt.links.new(cort_ramp.outputs["Color"], mix_col.inputs["A"])
    nt.links.new(marrow_ramp.outputs["Color"], mix_col.inputs["B"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(mix_pore.outputs["Result"], bump_b.inputs["Height"])
    nt.links.new(bump_b.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.64
    bsdf.inputs["Specular IOR Level"].default_value = 0.35

    # 3. Mat_Canal_Mucosa (Moist pink-coral epithelium)
    _, nt, bsdf = base_mat("Mat_Canal_Mucosa")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n3 = nt.nodes.new("ShaderNodeTexNoise")
    n3.inputs["Scale"].default_value = 26.0
    r3 = nt.nodes.new("ShaderNodeValToRGB")
    r3.color_ramp.elements[0].color = (0.68, 0.32, 0.30, 1.0)
    r3.color_ramp.elements[1].color = (0.85, 0.50, 0.46, 1.0)
    b3 = nt.nodes.new("ShaderNodeBump")
    b3.inputs["Strength"].default_value = 0.09
    b3.inputs["Distance"].default_value = 0.01
    nt.links.new(tc.outputs["Object"], n3.inputs["Vector"])
    nt.links.new(n3.outputs["Fac"], r3.inputs["Fac"])
    nt.links.new(r3.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(n3.outputs["Fac"], b3.inputs["Height"])
    nt.links.new(b3.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.32
    bsdf.inputs["Coat Weight"].default_value = 0.45

    # 4. Mat_Tympanic_Membrane (Pearlescent grey-rose translucent delicate fibrous membrane)
    _, nt, bsdf = base_mat("Mat_Tympanic_Membrane")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n4 = nt.nodes.new("ShaderNodeTexNoise")
    n4.inputs["Scale"].default_value = 28.0
    n4.inputs["Detail"].default_value = 5.0
    r4 = nt.nodes.new("ShaderNodeValToRGB")
    r4.color_ramp.elements[0].color = (0.80, 0.73, 0.76, 1.0)
    r4.color_ramp.elements[1].color = (0.94, 0.89, 0.91, 1.0)
    b4 = nt.nodes.new("ShaderNodeBump")
    b4.inputs["Strength"].default_value = 0.05
    b4.inputs["Distance"].default_value = 0.005
    nt.links.new(tc.outputs["Object"], n4.inputs["Vector"])
    nt.links.new(n4.outputs["Fac"], r4.inputs["Fac"])
    nt.links.new(r4.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(n4.outputs["Fac"], b4.inputs["Height"])
    nt.links.new(b4.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Alpha"].default_value = 0.80
    bsdf.inputs["Specular IOR Level"].default_value = 0.65

    # 5. Mat_Ossicles_Bone (Polished warm cortical ivory)
    _, nt, bsdf = base_mat("Mat_Ossicles_Bone")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n5 = nt.nodes.new("ShaderNodeTexNoise")
    n5.inputs["Scale"].default_value = 30.0
    r5 = nt.nodes.new("ShaderNodeValToRGB")
    r5.color_ramp.elements[0].color = (0.86, 0.82, 0.72, 1.0)
    r5.color_ramp.elements[1].color = (0.97, 0.94, 0.86, 1.0)
    b5 = nt.nodes.new("ShaderNodeBump")
    b5.inputs["Strength"].default_value = 0.05
    b5.inputs["Distance"].default_value = 0.006
    nt.links.new(tc.outputs["Object"], n5.inputs["Vector"])
    nt.links.new(n5.outputs["Fac"], r5.inputs["Fac"])
    nt.links.new(r5.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(n5.outputs["Fac"], b5.inputs["Height"])
    nt.links.new(b5.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.30
    bsdf.inputs["Coat Weight"].default_value = 0.25

    # 6. Mat_Labyrinth_Bone (Opalescent pearly warm-peach wet labyrinth)
    _, nt, bsdf = base_mat("Mat_Labyrinth_Bone")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n6 = nt.nodes.new("ShaderNodeTexNoise")
    n6.inputs["Scale"].default_value = 24.0
    r6 = nt.nodes.new("ShaderNodeValToRGB")
    r6.color_ramp.elements[0].color = (0.80, 0.72, 0.67, 1.0)
    r6.color_ramp.elements[1].color = (0.93, 0.86, 0.81, 1.0)
    b6 = nt.nodes.new("ShaderNodeBump")
    b6.inputs["Strength"].default_value = 0.06
    b6.inputs["Distance"].default_value = 0.008
    nt.links.new(tc.outputs["Object"], n6.inputs["Vector"])
    nt.links.new(n6.outputs["Fac"], r6.inputs["Fac"])
    nt.links.new(r6.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(n6.outputs["Fac"], b6.inputs["Height"])
    nt.links.new(b6.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.28
    bsdf.inputs["Coat Weight"].default_value = 0.35

    # 7a. Mat_Basilar_Membrane (Tonotopic cyan-to-emerald spiral ribbon)
    _, nt, bsdf = base_mat("Mat_Basilar_Membrane")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep7 = nt.nodes.new("ShaderNodeSeparateXYZ")
    r7 = nt.nodes.new("ShaderNodeValToRGB")
    r7.color_ramp.elements[0].color = (0.12, 0.74, 0.78, 1.0)   # high-freq base cyan
    r7.color_ramp.elements[1].color = (0.34, 0.88, 0.56, 1.0)   # low-freq apex emerald
    nt.links.new(tc.outputs["UV"], sep7.inputs["Vector"])
    nt.links.new(sep7.outputs["X"], r7.inputs["Fac"])
    nt.links.new(r7.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.24
    bsdf.inputs["Emission Color"].default_value = (0.06, 0.38, 0.40, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.20

    # 7b. Mat_Hair_Cells (Golden-cyan Organ of Corti sensory ridge & stereocilia)
    _, nt, bsdf = base_mat("Mat_Hair_Cells")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n7b = nt.nodes.new("ShaderNodeTexNoise")
    n7b.inputs["Scale"].default_value = 42.0
    r7b = nt.nodes.new("ShaderNodeValToRGB")
    r7b.color_ramp.elements[0].color = (0.28, 0.82, 0.74, 1.0)
    r7b.color_ramp.elements[1].color = (0.94, 0.84, 0.42, 1.0)
    nt.links.new(tc.outputs["Object"], n7b.inputs["Vector"])
    nt.links.new(n7b.outputs["Fac"], r7b.inputs["Fac"])
    nt.links.new(r7b.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.28
    bsdf.inputs["Emission Color"].default_value = (0.14, 0.40, 0.30, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.16

    # 8. Mat_Auditory_Nerve (Striated golden-cream myelinated nerve bundle)
    _, nt, bsdf = base_mat("Mat_Auditory_Nerve")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    w8 = nt.nodes.new("ShaderNodeTexWave")
    w8.wave_type = "BANDS"
    w8.bands_direction = "Y"
    w8.inputs["Scale"].default_value = 16.0
    w8.inputs["Distortion"].default_value = 2.5
    r8 = nt.nodes.new("ShaderNodeValToRGB")
    r8.color_ramp.elements[0].color = (0.85, 0.72, 0.36, 1.0)
    r8.color_ramp.elements[1].color = (0.96, 0.88, 0.56, 1.0)
    b8 = nt.nodes.new("ShaderNodeBump")
    b8.inputs["Strength"].default_value = 0.16
    b8.inputs["Distance"].default_value = 0.01
    nt.links.new(tc.outputs["Object"], w8.inputs["Vector"])
    nt.links.new(w8.outputs["Fac"], r8.inputs["Fac"])
    nt.links.new(r8.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(w8.outputs["Fac"], b8.inputs["Height"])
    nt.links.new(b8.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.38
    bsdf.inputs["Specular IOR Level"].default_value = 0.45

    return mats


def configure_cycles(scene: bpy.types.Scene, samples: int = 16, prefer_cpu_bake: bool = False) -> None:
    """Configure Cycles (CPU for zero-overhead surface baking, or CUDA/OPTIX with writable cache)."""
    cache_dir = ROOT_DIR / ".cache" / "optix"
    cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ["OPTIX_CACHE_PATH"] = str(cache_dir)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = samples > 4
    if prefer_cpu_bake:
        scene.cycles.device = "CPU"
        return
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


def bake_pbr_maps_for_objects(scene: bpy.types.Scene, mat_groups: dict[str, list[bpy.types.Object]],
                              tex_size: int = 1024) -> None:
    """Bake albedo, roughness, and normal maps per material group so glTF carries full PBR detail."""
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    # Surface-only bakes (albedo color, roughness, tangent normal) need 1-2 samples and run fastest on CPU
    configure_cycles(scene, samples=2, prefer_cpu_bake=True)
    scene.cycles.bake_type = "DIFFUSE"

    for mat_name, objs in mat_groups.items():
        if not objs:
            continue
        mat = bpy.data.materials[mat_name]
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

        # Keep base scalar properties for final rewire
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

        # Keep explicit Basilar_Membrane spiral UV intact; pack multi-object shared atlases cleanly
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
        # 1. Albedo (Color only)
        bake_node.image = albedo_img
        scene.render.bake.use_pass_direct = False
        scene.render.bake.use_pass_indirect = False
        scene.render.bake.use_pass_color = True
        scene.render.bake.margin = 4
        bpy.ops.object.bake(type="DIFFUSE")

        # 2. Roughness
        bake_node.image = rough_img
        bpy.ops.object.bake(type="ROUGHNESS")

        # 3. Normal (Tangent space)
        bake_node.image = norm_img
        bpy.ops.object.bake(type="NORMAL")

        # Save baked PNGs to disk (needed for glTF export & QA)
        for img, suffix in ((albedo_img, "albedo"), (rough_img, "roughness"), (norm_img, "normal")):
            fpath = TEX_DIR / f"{mat_name}_{suffix}.png"
            img.filepath_raw = str(fpath)
            img.file_format = "PNG"
            img.save()

        # Rewire clean glTF-compliant Principled BSDF with baked Image Textures
        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputMaterial")
        new_bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(new_bsdf.outputs["BSDF"], out_node.inputs["Surface"])

        tex_a = nt.nodes.new("ShaderNodeTexImage")
        tex_a.image = albedo_img
        nt.links.new(tex_a.outputs["Color"], new_bsdf.inputs["Base Color"])

        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = rough_img
        nt.links.new(tex_r.outputs["Color"], new_bsdf.inputs["Roughness"])

        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = norm_img
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], new_bsdf.inputs["Normal"])

        new_bsdf.inputs["Alpha"].default_value = alpha_val
        new_bsdf.inputs["Specular IOR Level"].default_value = spec_val
        new_bsdf.inputs["Coat Weight"].default_value = coat_val
        new_bsdf.inputs["Emission Color"].default_value = em_col
        new_bsdf.inputs["Emission Strength"].default_value = em_str
        if alpha_val < 0.99:
            mat.surface_render_method = "BLENDED"


# ---------------------------------------------------------------------------
# Main Assembly
# ---------------------------------------------------------------------------

def build_all() -> None:
    scene = reset_scene()
    col = bpy.data.collections.new("HumanEar")
    scene.collection.children.link(col)

    print("[build_human_ear] Sculpting Outer Ear...")
    pinna = build_pinna(col)
    canal_back = _build_canal_half("Auditory_Canal", col, is_front=False)
    canal_front = _build_canal_half("Auditory_Canal_Front", col, is_front=True)

    print("[build_human_ear] Sculpting Middle Ear & Ossicles...")
    eardrum = build_eardrum(col)
    malleus = build_malleus(col)
    incus = build_incus(col)
    stapes = build_stapes(col)
    oval_win = build_window_membrane(
        "Oval_Window", col,
        center=Vector((0.015, 0.01, 0.04)),
        normal=Vector((-1.0, 0.0, 0.0)),
        ry=0.072, rz=0.048, bulge=0.008,
    )
    round_win = build_window_membrane(
        "Round_Window", col,
        center=Vector((0.15, -0.04, -0.13)),
        normal=Vector((-0.88, -0.38, -0.28)),
        ry=0.056, rz=0.056, bulge=0.016,
    )
    eustachian = build_eustachian_tube(col)

    print("[build_human_ear] Sculpting Inner Ear Labyrinth & Cochlea...")
    vestibule = build_vestibule(col)
    canals = build_semicircular_canals(col)
    cochlea_back = build_cochlea_shell("Cochlea_Shell_Back", col, is_front=False)
    cochlea_front = build_cochlea_shell("Cochlea_Shell_Front", col, is_front=True)
    basilar = build_basilar_membrane(col)
    hair_cells = build_hair_cells_organ(col)
    nerve = build_auditory_nerve(col)

    print("[build_human_ear] Carving Organic Temporal Bone Housing...")
    cutters = build_cavity_cutters(col)
    temporal_back = _build_temporal_block("Temporal_Bone_Back", col, is_front=False, cutters=cutters)
    temporal_front = _build_temporal_block("Temporal_Bone_Front", col, is_front=True, cutters=cutters)
    for c in cutters:
        bpy.data.objects.remove(c, do_unlink=True)

    all_parts = [
        pinna, temporal_back, temporal_front, canal_back, canal_front,
        eardrum, malleus, incus, stapes, oval_win, round_win, eustachian,
        vestibule, canals, cochlea_back, cochlea_front, basilar, hair_cells, nerve,
    ]

    # Unwrap all meshes cleanly (Basilar_Membrane already has explicit spiral UVMap)
    print("[build_human_ear] Unwrapping UVs...")
    for ob in all_parts:
        if ob.name != "Basilar_Membrane":
            clean_unwrap_smart(ob)

    # Assign procedural materials
    mats = _make_procedural_materials()
    mat_groups: dict[str, list[bpy.types.Object]] = {
        "Mat_Skin_Pinna": [pinna],
        "Mat_Temporal_Bone": [temporal_back, temporal_front],
        "Mat_Canal_Mucosa": [canal_back, canal_front, eustachian],
        "Mat_Tympanic_Membrane": [eardrum, oval_win, round_win],
        "Mat_Ossicles_Bone": [malleus, incus, stapes],
        "Mat_Labyrinth_Bone": [vestibule, canals, cochlea_back, cochlea_front],
        "Mat_Basilar_Membrane": [basilar],
        "Mat_Hair_Cells": [hair_cells],
        "Mat_Auditory_Nerve": [nerve],
    }
    for mname, objs in mat_groups.items():
        mat = mats[mname]
        for ob in objs:
            ob.data.materials.clear()
            ob.data.materials.append(mat)

    print("[build_human_ear] Baking Cycles PBR textures (albedo / roughness / normal)...")
    bake_pbr_maps_for_objects(scene, mat_groups, tex_size=1024)

    # Verify transforms: apply scale/rotation safely without breaking object pivot origins
    for ob in all_parts:
        ob.scale = (1.0, 1.0, 1.0)
        ob.rotation_euler = (0.0, 0.0, 0.0)
        ob.data.validate(verbose=False)
    _select_only(all_parts, active=pinna)

    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_OUT))
    print(f"[build_human_ear] Saved {BLEND_OUT}")

    # Export glTF binary (Y-up for Three.js, apply modifiers, keep all named objects separate)
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_OUT),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    print(f"[build_human_ear] Exported {GLB_OUT} ({GLB_OUT.stat().st_size / 1024:.1f} KB)")

    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in all_parts)
    print(f"[build_human_ear] Total parts: {len(all_parts)}, Total tris: {total_tris:,}")


if __name__ == "__main__":
    build_all()
