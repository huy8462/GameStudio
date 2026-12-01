"""T-0046 (FR-CHR-30, 41; FR-AST-06; MOD-CHR-03; PSC-CHR-01 phần khung xương họ). Sinh mô hình người/động vật bằng mã:
khung xương chuẩn của họ (families.py) → khối thân low-poly gắn cứng vào từng xương (nhóm đỉnh trọng số 1) →
clip thủ tục của họ (khoá Euler mỗi 2 khung, 24 fps) → glb (Y lên, mọi action) + meta.json.
Không dùng dịch vụ AI 3D (QĐ-08).

Chạy: blender -b --factory-startup --python creature_gen.py -- --recipe r.json --out <thư mục> --seed <n>
recipe.params: family, heightM, lengthM? (thú: chiều dài thân so chiều cao), proportions {legs, neck, head, tail},
colors {than, da, quan, chan, dau, duoi, canh: '#rrggbb'}. In một dòng `GSCREATURE <json>`.
Chỉ thư viện chuẩn + bpy (ADR-034).
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy  # type: ignore[import-not-found]
from mathutils import Vector  # type: ignore[import-not-found]

sys.path.insert(0, str(Path(__file__).parent))
from families import CLIP_SPEC, FAMILIES, pose  # noqa: E402

FPS = 24
DEFAULT_COLORS = {
    "than": "#8a6a4a",
    "da": "#d8b08c",
    "quan": "#3d4a5c",
    "chan": "#5a4632",
    "dau": "#8a6a4a",
    "duoi": "#6a4e34",
    "canh": "#7a6a5a",
}


def hex_rgb(h: str) -> tuple[float, float, float]:
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)  # type: ignore[return-value]


def hex_rgb_srgb(h: str) -> tuple[float, float, float]:
    """Màu sRGB 0..1 (ảnh bảng màu lưu sRGB; khác hex_rgb tuyến tính cho hệ số vật liệu)."""
    return tuple(int(h[i : i + 2], 16) / 255 for i in (1, 3, 5))  # type: ignore[return-value]


def clear() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS


def scaled(bones, params: dict) -> list:
    """Nhân kích thước theo chiều cao và tỉ lệ loài: chân, cổ, đầu, đuôi (proportions), dài thân (lengthM)."""
    h = float(params.get("heightM", 1.0))
    pr = params.get("proportions", {})
    length = float(params.get("lengthM", 1.0))
    out = []
    for name, parent, head, tail, size, part in bones:
        k = 1.0
        if name.startswith(("upperLeg", "lowerLeg", "frontUpper", "frontLower", "backUpper", "backLower", "leg")):
            k = float(pr.get("legs", 1.0))
        elif name.startswith("neck"):
            k = float(pr.get("neck", 1.0))
        elif name.startswith("head"):
            k = float(pr.get("head", 1.0))
        elif name.startswith("tail"):
            k = float(pr.get("tail", 1.0))
        hd = Vector((head[0], head[1] * length, head[2]))
        tl = Vector((tail[0], tail[1] * length, tail[2]))
        tl = hd + (tl - hd) * k
        out.append(
            (name, parent, hd * h, tl * h, (size[0] * h * (k if name.startswith("head") else 1), size[1] * h), part)
        )
    return out


def build_armature(bones) -> bpy.types.Object:
    arm = bpy.data.armatures.new("rig")
    obj = bpy.data.objects.new("rig", arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for name, parent, head, tail, _size, _part in bones:
        b = arm.edit_bones.new(name)
        b.head, b.tail = head, tail
        v = (tail - head).normalized()
        z = Vector((1, 0, 0)).cross(v)
        if z.length > 1e-4:
            b.align_roll(z.normalized())  # trục X cục bộ = X thế giới (xem families.py)
        if parent:
            b.parent = eb[parent]
        eb[name] = b
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj


def build_mesh(bones, colors: dict) -> bpy.types.Object:
    """Mỗi xương một hộp (8 đỉnh) dọc đoạn đầu–đuôi, gán nhóm đỉnh trọng số 1; vật liệu theo phần."""
    mesh = bpy.data.meshes.new("body")
    obj = bpy.data.objects.new("body", mesh)
    bpy.context.scene.collection.objects.link(obj)
    verts, faces, mats, groups = [], [], [], []
    parts = sorted({b[5] for b in bones})
    for name, _parent, head, tail, (w, d), part in bones:
        v = tail - head
        y = v.normalized()
        x = Vector((1, 0, 0)) if abs(y.x) < 0.9 else Vector((0, 1, 0))
        z = x.cross(y).normalized()
        x = y.cross(z).normalized()
        base = len(verts)
        for t in (0.0, 1.0):
            for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                verts.append(head + v * t + x * (sx * w / 2) + z * (sz * d / 2))
        q = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        for f in q:
            faces.append(tuple(base + i for i in f))
            mats.append(parts.index(part))
        groups.append((name, list(range(base, base + 8))))
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    # T-0047 (A56: 357 draw call): một vật liệu cho cả con — ảnh bảng màu N×1 (mỗi phần một điểm ảnh, lọc Closest),
    # UV mỗi mặt trỏ tâm điểm ảnh của phần; player đổi màu bằng cách dựng lại ảnh bảng màu (animal.colors).
    n = len(parts)
    w = max(4, 1 << (n - 1).bit_length())  # luỹ thừa 2, ≥ 4 (ảnh 1 hàng ra màu rác trên WebGL)
    img = bpy.data.images.new("palette", w, 4, alpha=False)
    row = []
    for i in range(w):
        part = parts[min(i, n - 1)]
        row += [*hex_rgb_srgb(colors.get(part, DEFAULT_COLORS.get(part, "#808080"))), 1.0]
    img.pixels.foreach_set(row * 4)
    img.pack()
    uv = mesh.uv_layers.new(name="UVMap")
    for f, m in zip(mesh.polygons, mats, strict=True):
        for li in f.loop_indices:
            uv.data[li].uv = ((m + 0.5) / w, 0.5)
    mat = bpy.data.materials.new("palette")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    mesh.materials.append(mat)
    obj["gs_parts"] = json.dumps(parts)
    for name, idx in groups:
        g = obj.vertex_groups.new(name=name)
        g.add(idx, 1.0, "REPLACE")
    # Mặt hộp tự dựng: tính lại pháp tuyến ra ngoài.
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj


def bake_clips(rig: bpy.types.Object, family: str, clips: list[str], height: float) -> dict:
    rig.animation_data_create()
    info = {}
    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
    for clip in clips:
        dur, loop = CLIP_SPEC[clip]
        act = bpy.data.actions.new(clip)
        act.use_fake_user = True
        rig.animation_data.action = act
        frames = max(2, round(dur * FPS))
        for fr in range(0, frames + 1, 2):
            t = fr / frames
            p = pose(family, clip, t)
            for pb in rig.pose.bones:
                e = p.get(pb.name, (0.0, 0.0, 0.0))
                pb.rotation_euler = tuple(math.radians(a) for a in e)
                pb.keyframe_insert("rotation_euler", frame=fr + 1)
                loc = p.get(f"loc:{pb.name}")
                if loc is not None or pb.parent is None:
                    # Dịch xương gốc theo trục Z thế giới (≈ trục Y cục bộ ngược dấu tuỳ xương): ghi qua location cục
                    # bộ.
                    dz = (loc[2] if loc else 0.0) * height
                    pb.location = pb.bone.matrix_local.inverted().to_3x3() @ Vector((0, 0, dz))
                    pb.keyframe_insert("location", frame=fr + 1)
        track = rig.animation_data.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 1, act)
        info[clip] = {"durationS": dur, "loop": loop}
    rig.animation_data.action = None
    return info


def preview(rig: bpy.types.Object, body: bpy.types.Object, clips: list[str], h: float, path: Path) -> None:
    clip = next((c for c in ("walk", "swim", "fly", "idle") if c in clips), clips[0])
    rig.animation_data.action = bpy.data.actions[clip]
    sc = bpy.context.scene
    sc.frame_set(int(CLIP_SPEC[clip][0] * FPS * 0.3) + 1)
    sc.render.engine = "CYCLES"  # Workbench/EEVEE lỗi khi headless (như tree_gen)
    sc.cycles.device = "CPU"
    sc.cycles.samples = 8
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new("w")
    sc.world.color = (0.5, 0.55, 0.6)
    sc.render.resolution_x = sc.render.resolution_y = 384
    sc.render.film_transparent = False
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = (h * 1.6, -h * 1.9, h * 1.0)
    cam.rotation_euler = (Vector((0, 0, h * 0.45)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--recipe", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--preview", default="", help="ảnh PNG xem nhanh (Cycles CPU), clip walk/swim/fly ở 30 %")
    a = ap.parse_args(argv)
    try:
        r = json.loads(Path(a.recipe).read_text(encoding="utf-8"))
        params = r["params"]
        family = params["family"]
        if family not in FAMILIES:
            raise ValueError(f"họ không có: {family}")
        fam = FAMILIES[family]
        clear()
        bones = scaled(fam["bones"](), params)
        rig = build_armature(bones)
        colors = {**DEFAULT_COLORS, **params.get("colors", {})}
        body = build_mesh(bones, colors)
        body.parent = rig
        mod = body.modifiers.new("rig", "ARMATURE")
        mod.object = rig
        h = float(params.get("heightM", 1.0))
        clips = bake_clips(rig, family, fam["clips"], h)
        out = Path(a.out)
        out.mkdir(parents=True, exist_ok=True)
        bpy.ops.object.select_all(action="SELECT")
        bpy.ops.export_scene.gltf(
            filepath=str(out / "model.glb"),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_skins=True,
            export_extras=False,
        )
        tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
        speed = float(params.get("speedScale", 1.0))  # tốc độ chuẩn của họ (m/s) × hệ số loài
        meta = {
            "family": family,
            "heightM": h,
            "bones": [b[0] for b in bones],
            "clips": clips,
            "baseSpeed": {"walk": round(fam["walk"] * speed, 3), "run": round(fam["run"] * speed, 3)},
            "tris": tris,
            # Thứ tự điểm ảnh của ảnh bảng màu (T-0047): player dựng lại ảnh khi animal.colors ghi đè.
            "parts": [{"name": p, "color": colors.get(p, "#808080")} for p in json.loads(body["gs_parts"])],
        }
        (out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        if a.preview:
            preview(rig, body, fam["clips"], h, Path(a.preview))
        print("GSCREATURE " + json.dumps({"ok": True, **meta}, ensure_ascii=False))
        return 0
    except Exception as e:  # noqa: BLE001
        print("GSCREATURE " + json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
