"""Render a 4-panel dark medical Cycles showcase of assets/build/human_ear.blend."""

from __future__ import annotations

import math
import os
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT_DIR = Path(__file__).resolve().parent.parent
BLEND_IN = ROOT_DIR / "assets" / "build" / "human_ear.blend"
OUT_DIR = ROOT_DIR / "assets" / "renders"

CUTAWAY_CAPS = {"Auditory_Canal_Front", "Cochlea_Shell_Front", "Eustachian_Tube_Front"}


def setup_studio_lighting(scene: bpy.types.Scene) -> None:
    """Create dark medical instrument studio lighting + dark obsidian world."""
    world = scene.world or bpy.data.worlds.new("MedicalStudio")
    scene.world = world
    nt = world.node_tree
    bg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs["Color"].default_value = (0.015, 0.024, 0.042, 1.0)
        bg.inputs["Strength"].default_value = 0.65

    def add_area(name: str, loc: tuple[float, float, float], target: tuple[float, float, float],
                 energy: float, size: float, color: tuple[float, float, float]) -> None:
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = Vector(loc)
        d = Vector(target) - lo.location
        lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    add_area("KeyLight", (-3.5, -5.0, 3.8), (-0.2, 0.0, 0.0), energy=220.0, size=3.5, color=(1.0, 0.98, 0.95))
    add_area("FillLight", (4.0, -4.2, -1.2), (0.0, 0.0, 0.0), energy=110.0, size=4.0, color=(0.75, 0.88, 1.0))
    add_area("RimLightCyan", (0.5, 4.5, 3.0), (0.0, 0.0, 0.0), energy=160.0, size=3.5, color=(0.45, 0.88, 1.0))


def configure_render(scene: bpy.types.Scene, w: int = 960, h: int = 540, samples: int = 40) -> None:
    cache_dir = ROOT_DIR / ".cache" / "optix"
    cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ["OPTIX_CACHE_PATH"] = str(cache_dir)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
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

    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = "IMAGE"
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass


def render_4panel() -> None:
    bpy.ops.wm.open_mainfile(filepath=str(BLEND_IN))
    scene = bpy.context.scene

    for ob in scene.objects:
        if ob.name in CUTAWAY_CAPS:
            ob.hide_render = True
            ob.hide_viewport = True

    setup_studio_lighting(scene)
    configure_render(scene, w=960, h=540, samples=40)

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 50.0
    cam_data.clip_start = 0.01
    cam_data.clip_end = 100.0
    cam = bpy.data.objects.new("StudioCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    views = [
        ("coronal", (0.05, -6.4, 0.04), (0.05, 0.15, 0.0), 46.0),
        ("hero34", (-4.8, -3.5, 0.85), (-0.75, 0.15, -0.02), 45.0),
        ("ossicles_macro", (0.32, -1.25, 0.18), (0.32, 0.14, 0.14), 60.0),
        ("cochlea_macro", (0.68, -1.75, 0.24), (0.68, 0.08, 0.14), 58.0),
    ]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    panel_paths = []
    for name, loc, tgt, lens in views:
        cam_data.lens = lens
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat("-Z", "Y").to_euler()
        p = OUT_DIR / f"_panel_{name}.png"
        scene.render.filepath = str(p)
        bpy.ops.render.render(write_still=True)
        panel_paths.append(p)

    # Composite 2x2 sheet (1920x1080)
    w, h = 960, 540
    sheet = np.zeros((h * 2, w * 2, 4), dtype=np.float32)
    coords = [(1, 0), (1, 1), (0, 0), (0, 1)]  # Blender image buffer rows are bottom-up
    for idx, p in enumerate(panel_paths):
        im = bpy.data.images.load(str(p), check_existing=False)
        arr = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(arr)
        bpy.data.images.remove(im)
        r_idx, c_idx = coords[idx]
        sheet[r_idx * h:(r_idx + 1) * h, c_idx * w:(c_idx + 1) * w] = arr.reshape(h, w, 4)

    out_sheet = OUT_DIR / "ear_studio_4panel.png"
    out_im = bpy.data.images.new("Studio4Panel", w * 2, h * 2, alpha=True)
    out_im.pixels.foreach_set(sheet.ravel())
    out_im.filepath_raw = str(out_sheet)
    out_im.file_format = "PNG"
    out_im.save()
    bpy.data.images.remove(out_im)
    print(f"[render_ear_preview] Saved {out_sheet}")


if __name__ == "__main__":
    render_4panel()
