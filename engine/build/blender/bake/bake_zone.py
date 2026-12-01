"""T-0050 (MOD-WLD-12, PSC-WLD-13, FR-WLD-28, 30; EP-WLD-09; CFG-WLD-05). Nướng lightmap địa hình một zone cho từng
mốc thời điểm `baked` bằng Blender 5.2 headless, Cycles CPU: lưới địa hình dựng thẳng từ heightfield (bước terrain.erode),
cây (LOD1, theo instance của bước vegetation) và đồ bố trí làm vật che; nắng theo độ cao/phương vị của mốc, bầu trời màu
theo mốc; bake DIFFUSE (trực tiếp + gián tiếp, không màu bề mặt) vào ảnh atlas atlasPx² phủ hình chữ nhật zone
(u = (x − x0)/W, v = (z − z0)/D, cùng công thức với shader player). Mã RGBM (M = 8) → PNG RGBA8 lm-<mốc>.png.

Chạy: blender -b --factory-startup --python-exit-code 1 --python bake_zone.py -- --ctx ctx.json
ctx: {hf: {r32, meta}, rect: [x0, z0, x1, z1], atlasPx, samples, gridStepM, stops: [{id, elevation, azimuth}],
      occluders: [{glb, instances: [[x, y, z, yawRad, scale], …]}], out}
In một dòng `GSBAKE <json>`. Chỉ thư viện chuẩn + bpy (ADR-034).
"""

from __future__ import annotations

import array
import json
import math
import struct
import sys
import time
from pathlib import Path

import bpy  # type: ignore[import-not-found]
from mathutils import Vector  # type: ignore[import-not-found]

M = 8.0


def b(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Toạ độ dữ liệu (x đông, y lên, z bắc) → Blender (x, −z, y) như bộ nhập glTF."""
    return (x, -z, y)


def read_hf(r32: str, meta: dict):
    w, h = meta["width"], meta["height"]
    data = Path(r32).read_bytes()
    vals = struct.unpack(f"<{w * h}f", data)
    return vals, w, h, meta["cellM"], meta["originLocal"]


def height_at(hf, x: float, z: float) -> float:
    vals, w, h, cell, (ox, oz) = hf
    fx = min(max((x - ox) / cell, 0), w - 1.001)
    fz = min(max((z - oz) / cell, 0), h - 1.001)
    c, r = int(fx), int(fz)
    tx, tz = fx - c, fz - r
    v00, v10 = vals[r * w + c], vals[r * w + c + 1]
    v01, v11 = vals[(r + 1) * w + c], vals[(r + 1) * w + c + 1]
    return (v00 * (1 - tx) + v10 * tx) * (1 - tz) + (v01 * (1 - tx) + v11 * tx) * tz


def build_terrain(hf, rect, step: float) -> bpy.types.Object:
    x0, z0, x1, z1 = rect
    nx = max(2, round((x1 - x0) / step) + 1)
    nz = max(2, round((z1 - z0) / step) + 1)
    verts, faces, uvs = [], [], []
    for j in range(nz):
        z = z0 + (z1 - z0) * j / (nz - 1)
        for i in range(nx):
            x = x0 + (x1 - x0) * i / (nx - 1)
            verts.append(b(x, height_at(hf, x, z), z))
    for j in range(nz - 1):
        for i in range(nx - 1):
            a = j * nx + i
            # z dữ liệu → −y Blender lật chiều quay: thứ tự này cho pháp tuyến hướng lên (+Z).
            faces.append((a, a + nx, a + nx + 1, a + 1))
    mesh = bpy.data.meshes.new("terrain")
    mesh.from_pydata(verts, [], faces)
    uv = mesh.uv_layers.new(name="lm")
    for f in mesh.polygons:
        for li in f.loop_indices:
            vx, vy, _ = mesh.vertices[mesh.loops[li].vertex_index].co
            uvs.append(((vx - x0) / (x1 - x0), (-vy - z0) / (z1 - z0)))
            uv.data[li].uv = uvs[-1]
    obj = bpy.data.objects.new("terrain", mesh)
    bpy.context.scene.collection.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def add_occluders(occ: list) -> int:
    n = 0
    for o in occ:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=o["glb"])
        new = [x for x in bpy.data.objects if x not in before]
        col = bpy.data.collections.new(Path(o["glb"]).stem + str(n))
        for x in new:
            for c in x.users_collection:
                c.objects.unlink(x)
            col.objects.link(x)
        for x, y, z, yaw, s in o["instances"]:
            inst = bpy.data.objects.new("i", None)
            inst.instance_type = "COLLECTION"
            inst.instance_collection = col
            inst.location = b(x, y, z)
            inst.rotation_euler = (0, 0, -yaw)
            inst.scale = (s, s, s)
            bpy.context.scene.collection.objects.link(inst)
            n += 1
    return n


def sun_color(e: float) -> tuple[float, float, float]:
    k = max(0.0, min(1.0, e / 40.0))
    lo, hi = (1.0, 0.62, 0.38), (1.0, 0.96, 0.9)
    return tuple(lo[i] + (hi[i] - lo[i]) * k for i in range(3))  # type: ignore[return-value]


def setup_light(stop: dict) -> None:
    for o in [o for o in bpy.data.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o)
    e, a = math.radians(stop["elevation"]), math.radians(stop["azimuth"])
    s = Vector(b(math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)))
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5 * (0.6 + 0.65 * max(0.0, min(1.0, stop["elevation"] / 50.0)))
    sun.data.color = sun_color(stop["elevation"])
    sun.data.angle = math.radians(1.0)
    sun.rotation_euler = (-s).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(sun)
    w = bpy.context.scene.world or bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    k = max(0.0, min(1.0, stop["elevation"] / 40.0))
    # Trời sáng hơn (×2,2) để ánh sáng gián tiếp dưới tán rừng khớp mức môi trường SH của player (so ảnh T-0051).
    sky = (0.32 + 0.18 * (1 - k), 0.38 + 0.04 * k, 0.5 + 0.12 * k)
    # Nền trời qua nút Background (Cycles bỏ qua world.color khi bake; mốc nắng thấp từng ra đen).
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (*sky, 1.0)
    bg.inputs["Strength"].default_value = 2.2


def encode_rgbm(px) -> array.array:
    out = array.array("f", bytes(len(px) * 4))
    for i in range(0, len(px), 4):
        r, g, bb = px[i], px[i + 1], px[i + 2]
        m = min(max(max(r, g, bb) / M, 1e-6), 1.0)
        m = math.ceil(m * 255.0) / 255.0
        d = m * M
        out[i], out[i + 1], out[i + 2], out[i + 3] = min(r / d, 1.0), min(g / d, 1.0), min(bb / d, 1.0), m
    return out


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ctx = json.loads(Path(argv[argv.index("--ctx") + 1]).read_text(encoding="utf-8"))
    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        sc.cycles.device = "CPU"
        sc.cycles.samples = int(ctx.get("samples", 64))
        sc.cycles.seed = 0  # tất định theo đầu vào
        hf = read_hf(ctx["hf"]["r32"], ctx["hf"]["meta"])
        terrain = build_terrain(hf, ctx["rect"], float(ctx.get("gridStepM", 2.0)))
        n_occ = add_occluders(ctx.get("occluders", []))
        px = int(ctx["atlasPx"])
        mat = bpy.data.materials.new("lm")
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        bsdf = nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1.0)
        bsdf.inputs["Roughness"].default_value = 1.0
        img = bpy.data.images.new("lm", px, px, alpha=True, float_buffer=True)
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = img
        nodes.active = tex
        terrain.data.materials.append(mat)
        bpy.ops.object.select_all(action="DESELECT")
        terrain.select_set(True)
        bpy.context.view_layer.objects.active = terrain
        out = Path(ctx["out"])
        out.mkdir(parents=True, exist_ok=True)
        timings = {}
        for stop in ctx["stops"]:
            t0 = time.time()
            setup_light(stop)
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=4, use_clear=True)
            buf = array.array("f", bytes(px * px * 16))
            img.pixels.foreach_get(buf)
            rgbm = encode_rgbm(buf)
            out_img = bpy.data.images.new(f"rgbm-{stop['id']}", px, px, alpha=True)
            out_img.colorspace_settings.name = "Non-Color"
            out_img.pixels.foreach_set(rgbm)
            out_img.filepath_raw = str(out / f"lm-{stop['id']}.png")
            out_img.file_format = "PNG"
            out_img.save()
            bpy.data.images.remove(out_img)
            timings[stop["id"]] = round(time.time() - t0, 2)
        print("GSBAKE " + json.dumps({"ok": True, "atlasPx": px, "occluders": n_occ, "seconds": timings}))
        return 0
    except Exception as e:  # noqa: BLE001
        print("GSBAKE " + json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
