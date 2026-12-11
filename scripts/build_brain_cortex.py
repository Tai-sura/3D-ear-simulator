import json
import math
import os
import bmesh
import bpy
import mathutils
import numpy as np


RAW_GLB = os.path.abspath("assets/raw/brainproject_brain.glb")
WORK_DIR = os.path.abspath("assets/work")
OUT_BLEND = os.path.join(WORK_DIR, "brain_cortex.blend")
OUT_RAW_GLB = os.path.join(WORK_DIR, "brain_cortex_raw.glb")
OUT_META = os.path.join(WORK_DIR, "brain_cortex_meta.json")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_cycles_gpu(samples: int = 32):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for dev_type in ("OPTIX", "CUDA", "HIP", "METAL"):
        try:
            prefs.compute_device_type = dev_type
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == dev_type]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == dev_type
                scene.cycles.device = "GPU"
                print(f"Using Cycles GPU ({dev_type})")
                return
        except Exception:
            continue
    scene.cycles.device = "CPU"
    print("Using Cycles CPU fallback")


def ensure_single_mesh_from_objects(
    objs,
    target_name: str,
    voxel_size: float = 0.0014,
    smooth_iterations: int = 5,
    target_tris: int | None = None,
):
    if not objs:
        raise RuntimeError(f"No objects provided for {target_name}")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = target_name
    obj.data.name = f"{target_name}_Mesh"

    # Clear imported materials & custom properties that clutter export
    obj.data.materials.clear()
    for k in list(obj.keys()):
        if k.startswith("bx_"):
            del obj[k]

    # Solidify fragmented cortical/brainstem pieces into one watertight smooth manifold via OpenVDB Voxel Remesh
    # (Eliminates intersecting ribbon facets while preserving authentic gyri, sulci, Sylvian fissure, and folia)
    raw_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # First thicken tiny open sheet edges subtly via voxel remesh directly (raw coords are ~0.16m tall)
    rem = obj.modifiers.new(name="Voxel_Manifold", type="REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)

    if smooth_iterations > 0:
        sm = obj.modifiers.new(name="Smooth_Organic", type="SMOOTH")
        sm.factor = 0.5
        sm.iterations = smooth_iterations
        bpy.ops.object.modifier_apply(modifier=sm.name)

    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
    finally:
        bm.free()

    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.validate(clean_customdata=False)

    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if target_tris and cur_tris > target_tris:
        ratio = max(0.05, min(1.0, float(target_tris) / float(cur_tris)))
        mod = obj.modifiers.new(name="Decimate_Clean", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.validate(clean_customdata=False)

    final_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"Prepared {target_name}: raw {raw_tris} -> voxel {cur_tris} -> final {final_tris} tris")
    return obj


def smart_uv_unwrap(obj, margin: float = 0.018):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_ao_and_build_material(
    obj,
    mat_name: str,
    tex_size: int,
    gyrus_rgb: tuple[float, float, float],
    sulcus_rgb: tuple[float, float, float],
    rough_gyrus: float,
    rough_sulcus: float,
    coat_weight: float = 0.25,
    subsurf_weight: float = 0.05,
    ao_distance: float = 0.14,
):
    ao_img = bpy.data.images.new(f"{obj.name}_AO", width=tex_size, height=tex_size, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"

    # Temporary bake material
    bake_mat = bpy.data.materials.new(f"{obj.name}_BakeMat")
    bake_mat.use_nodes = True
    nt = bake_mat.node_tree
    nt.nodes.clear()
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = ao_img
    nt.nodes.active = tex_node
    obj.data.materials.clear()
    obj.data.materials.append(bake_mat)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # Bake Ambient Occlusion with all brain parts active for genuine inter-part sulci shadowing
    world = bpy.context.scene.world
    if not world:
        world = bpy.data.worlds.new("BakeWorld")
        bpy.context.scene.world = world
    world.light_settings.distance = ao_distance

    bpy.context.scene.cycles.bake_type = "AO"
    bpy.ops.object.bake(type="AO", margin=6, use_clear=True)

    # Composite crisp anatomical Albedo + Roughness from AO buffer
    px = np.array(ao_img.pixels[:], dtype=np.float32).reshape((tex_size, tex_size, 4))
    ao = np.clip(px[:, :, 0], 0.0, 1.0)
    # Contrast curve so folded cortical sulci stay rich and gyral crowns pop cleanly
    t = np.clip((ao - 0.18) / 0.78, 0.0, 1.0)
    t = t * t * (3.0 - 2.0 * t)

    col_img = bpy.data.images.new(f"{obj.name}_Albedo", width=tex_size, height=tex_size, alpha=False)
    col_buf = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    for c in range(3):
        col_buf[:, :, c] = sulcus_rgb[c] + (gyrus_rgb[c] - sulcus_rgb[c]) * t
    col_img.pixels.foreach_set(col_buf.ravel().tolist())
    col_img.pack()

    rough_img = bpy.data.images.new(f"{obj.name}_Rough", width=tex_size, height=tex_size, alpha=False)
    rough_img.colorspace_settings.name = "Non-Color"
    rough_buf = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    r_val = rough_sulcus + (rough_gyrus - rough_sulcus) * t
    rough_buf[:, :, 0] = r_val
    rough_buf[:, :, 1] = r_val
    rough_buf[:, :, 2] = r_val
    rough_img.pixels.foreach_set(rough_buf.ravel().tolist())
    rough_img.pack()

    bpy.data.images.remove(ao_img)
    bpy.data.materials.remove(bake_mat)

    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.image = col_img
    tex_rough = nt.nodes.new("ShaderNodeTexImage")
    tex_rough.image = rough_img

    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_rough.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Coat Weight"].default_value = coat_weight
    bsdf.inputs["Coat Roughness"].default_value = 0.28
    bsdf.inputs["Subsurface Weight"].default_value = subsurf_weight
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.25)

    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return mat


def world_bounds(objs):
    pts = [o.matrix_world @ mathutils.Vector(c) for o in objs for c in o.bound_box]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    return (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))


def blender_to_threejs(vec: mathutils.Vector) -> list[float]:
    return [round(float(vec.x), 4), round(float(vec.z), 4), round(float(-vec.y), 4)]


def main():
    os.makedirs(WORK_DIR, exist_ok=True)
    os.makedirs(os.path.abspath("public/assets"), exist_ok=True)
    clear_scene()
    set_cycles_gpu(samples=32)

    bpy.ops.import_scene.gltf(filepath=RAW_GLB)

    aud_objs = []
    cereb_objs = []
    cortex_objs = []
    stem_objs = []
    remove_objs = []

    for o in list(bpy.data.objects):
        if o.type != "MESH":
            remove_objs.append(o)
            continue
        cat = o.get("bx_cat", "")
        lbl = str(o.get("bx_label", "")).lower()
        side = str(o.get("bx_side", "")).lower()

        if cat == "cortex":
            if side == "right" and (
                "superior temporal gyrus" in lbl
                or "transverse temporal gyri" in lbl
                or "temporal plane" in lbl
            ):
                aud_objs.append(o)
            else:
                cortex_objs.append(o)
        elif cat == "cerebellum":
            cereb_objs.append(o)
        elif cat == "brainstem":
            if any(k in lbl for k in ("nucleus", "nuclei", "aqueduct")):
                remove_objs.append(o)
            else:
                stem_objs.append(o)
        else:
            remove_objs.append(o)

    for o in remove_objs:
        bpy.data.objects.remove(o, do_unlink=True)

    # Clear leftover empties / cameras / lights
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    # Duplicate & mirror Medulla oblongata.l so right side of medulla is complete
    medulla_l = next((o for o in stem_objs if "Medulla oblongata.l" in o.name), None)
    if medulla_l is not None:
        medulla_r = medulla_l.copy()
        medulla_r.data = medulla_l.data.copy()
        medulla_r.name = "Medulla oblongata.r"
        bpy.context.collection.objects.link(medulla_r)
        # Apply mirror in bmesh across world X=0
        bm = bmesh.new()
        try:
            bm.from_mesh(medulla_r.data)
            for v in bm.verts:
                w = medulla_r.matrix_world @ v.co
                w.x = -w.x
                v.co = medulla_r.matrix_world.inverted() @ w
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(medulla_r.data)
        finally:
            bm.free()
        stem_objs.append(medulla_r)

    # Apply transforms on all kept parts before joining
    bpy.ops.object.select_all(action="DESELECT")
    for o in cortex_objs + aud_objs + cereb_objs + stem_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = (cortex_objs or aud_objs)[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Sample reference anatomical points from original Z-Anatomy coordinates BEFORE decimation
    pons_r = next((o for o in stem_objs if "Pons.r" in o.name), None)
    midbrain_r = next((o for o in stem_objs if "Midbrain.r" in o.name), None)
    if pons_r:
        pts_p = [pons_r.matrix_world @ mathutils.Vector(c) for c in pons_r.bound_box]
        # Ventrolateral right pontomedullary junction
        pons_entry_raw = mathutils.Vector((
            min(p.x for p in pts_p) - 0.002,
            min(p.y for p in pts_p) * 0.4 + max(p.y for p in pts_p) * 0.6,
            min(p.z for p in pts_p) * 0.72 + max(p.z for p in pts_p) * 0.28,
        ))
    else:
        pons_entry_raw = mathutils.Vector((-0.018, 0.008, 1.578))

    if midbrain_r:
        pts_m = [midbrain_r.matrix_world @ mathutils.Vector(c) for c in midbrain_r.bound_box]
        midbrain_raw = sum(pts_m, mathutils.Vector()) / len(pts_m)
    else:
        midbrain_raw = mathutils.Vector((-0.009, 0.008, 1.610))

    brain_cerebrum = ensure_single_mesh_from_objects(
        cortex_objs, "Brain_Cerebrum", voxel_size=0.00145, smooth_iterations=6, target_tris=32000
    )
    brain_aud = ensure_single_mesh_from_objects(
        aud_objs, "Brain_Auditory_Cortex", voxel_size=0.00125, smooth_iterations=5, target_tris=3200
    )
    # Slightly push auditory cortex vertices outward by 1.2mm so highlighted patch reads cleanly over cerebrum sulci
    bm_aud = bmesh.new()
    try:
        bm_aud.from_mesh(brain_aud.data)
        bm_aud.verts.ensure_lookup_table()
        for v in bm_aud.verts:
            v.co += v.normal * 0.0012
        bm_aud.to_mesh(brain_aud.data)
    finally:
        bm_aud.free()

    brain_cereb = ensure_single_mesh_from_objects(
        cereb_objs, "Brain_Cerebellum", voxel_size=0.00125, smooth_iterations=5, target_tris=8200
    )
    brain_stem = ensure_single_mesh_from_objects(
        stem_objs, "Brain_Brainstem", voxel_size=0.00120, smooth_iterations=5, target_tris=4600
    )
    parts = [brain_cerebrum, brain_aud, brain_cereb, brain_stem]

    # Uniform medical-atlas scale & 3/4 rotation so right temporal lobe + brainstem + cerebellum showcase clearly
    SCALE = 7.4
    YAW_RAD = math.radians(24.0)  # turns anterior (-Y) toward viewer's right (+X), swinging right hemisphere forward
    rot_m = mathutils.Matrix.Rotation(YAW_RAD, 4, "Z")

    for o in parts:
        o.scale = (SCALE, SCALE, SCALE)
        o.rotation_euler = (0.0, 0.0, YAW_RAD)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = brain_cerebrum
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Transform key pathway anchors identically
    xform_mat = rot_m @ mathutils.Matrix.Scale(SCALE, 4)
    pons_entry = xform_mat @ pons_entry_raw
    midbrain_pt = xform_mat @ midbrain_raw

    xb, yb, zb = world_bounds(parts)
    # Shift so:
    # - leftmost X sits cleanly at +0.16 medial to audNerveEndW (zero overlap with Temporal_Bone_Back / Cochlea!)
    # - Pons entry Z sits aligned slightly below cochlear height (Blender Z = -0.02 -> Three.js Y = -0.02)
    # - Pons entry Y sits aligned with Auditory_Nerve depth (Blender Y = 0.0 -> Three.js Z = 0.0)
    shift = mathutils.Vector((
        0.16 - xb[0],
        0.0 - pons_entry.y,
        -0.02 - pons_entry.z,
    ))
    for o in parts:
        o.location += shift
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = brain_cerebrum
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    pons_entry += shift
    midbrain_pt += shift

    # Compute exact lateral surface center of Brain_Auditory_Cortex after placement
    aud_verts = [brain_aud.matrix_world @ v.co for v in brain_aud.data.vertices]
    aud_center = sum(aud_verts, mathutils.Vector()) / max(1, len(aud_verts))
    # Outermost gyral crown point for crisp surface beacon ring
    aud_outer = min(aud_verts, key=lambda v: v.x)

    # Smart UV unwrap & Cycles AO bake into crisp PBR textures
    for o in parts:
        smart_uv_unwrap(o, margin=0.018)

    bake_ao_and_build_material(
        brain_cerebrum,
        "Mat_Brain_Cerebrum",
        tex_size=1024,
        gyrus_rgb=(0.91, 0.72, 0.67),
        sulcus_rgb=(0.36, 0.14, 0.14),
        rough_gyrus=0.38,
        rough_sulcus=0.68,
        coat_weight=0.28,
        subsurf_weight=0.05,
        ao_distance=0.14,
    )
    bake_ao_and_build_material(
        brain_aud,
        "Mat_Brain_AuditoryCortex",
        tex_size=512,
        gyrus_rgb=(0.98, 0.76, 0.34),
        sulcus_rgb=(0.54, 0.25, 0.06),
        rough_gyrus=0.28,
        rough_sulcus=0.52,
        coat_weight=0.40,
        subsurf_weight=0.04,
        ao_distance=0.14,
    )
    bake_ao_and_build_material(
        brain_cereb,
        "Mat_Brain_Cerebellum",
        tex_size=1024,
        gyrus_rgb=(0.86, 0.66, 0.60),
        sulcus_rgb=(0.34, 0.13, 0.13),
        rough_gyrus=0.42,
        rough_sulcus=0.72,
        coat_weight=0.20,
        subsurf_weight=0.04,
        ao_distance=0.10,
    )
    bake_ao_and_build_material(
        brain_stem,
        "Mat_Brain_Brainstem",
        tex_size=512,
        gyrus_rgb=(0.94, 0.85, 0.79),
        sulcus_rgb=(0.66, 0.50, 0.44),
        rough_gyrus=0.36,
        rough_sulcus=0.58,
        coat_weight=0.22,
        subsurf_weight=0.04,
        ao_distance=0.12,
    )

    xb2, yb2, zb2 = world_bounds(parts)
    meta = {
        "bounds_threejs": {
            "x": [round(xb2[0], 4), round(xb2[1], 4)],
            "y": [round(zb2[0], 4), round(zb2[1], 4)],
            "z": [round(-yb2[1], 4), round(-yb2[0], 4)],
        },
        "pons_entry_threejs": blender_to_threejs(pons_entry),
        "midbrain_relay_threejs": blender_to_threejs(midbrain_pt),
        "auditory_cortex_center_threejs": blender_to_threejs(aud_center),
        "auditory_cortex_outer_threejs": blender_to_threejs(aud_outer),
        "tris": {
            o.name: sum(max(1, len(p.vertices) - 2) for p in o.data.polygons)
            for o in parts
        },
    }
    with open(OUT_META, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print("BRAIN META:", json.dumps(meta))

    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    bpy.ops.export_scene.gltf(
        filepath=OUT_RAW_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    print(f"Exported {OUT_RAW_GLB}")


if __name__ == "__main__":
    main()
