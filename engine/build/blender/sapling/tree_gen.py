"""Sinh cây theo công thức bằng add-on Sapling Tree Gen (T-0034; MOD-WLD-10 tree_gen.py, PSC-WLD-11, FR-WLD-21).

Chạy trong Blender 5.2 (Python nhúng 3.13, chỉ thư viện chuẩn + bpy, ADR-034):
    blender -b --factory-startup --python-exit-code 1 --python tree_gen.py -- --recipe r.json --out <thư mục> --seed N
Ghi lod0.glb, lod1.glb (thân + thẻ lá có texture alpha), leaf.png và meta.json; in một dòng `GSTREE <json>`.
recipe.params: tham số Sapling (khoá trùng tên thuộc tính của bpy.ops.curve.tree_add) + của GameStudio:
heightM (cao đích), barkColor, leafColor [r, g, b] 0..1, lod0Tris (trần LOD0, mặc định 8000), leafLod1Keep (0..1).
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path

import addon_utils  # type: ignore[import-not-found]
import bmesh  # type: ignore[import-not-found]
import bpy  # type: ignore[import-not-found]

SAPLING = "bl_ext.blender_org.sapling_tree_gen"
OURS = {"heightM", "barkColor", "leafColor", "lod0Tris", "leafLod1Keep"}
FORBIDDEN = {"do_update", "seed", "showLeaves", "useArm", "armAnim", "leafAnim", "windAnim", "makeMesh", "presetName"}


def leaf_texture(path: Path, seed: int, size: int = 128) -> None:
    """Cụm lá (elip có gân) RGBA tất định theo seed; alpha 0 ngoài lá. Màu xám để vật liệu nhân màu lá."""
    rng = random.Random(seed)  # noqa: S311 (texture, không phải bảo mật)
    leaves = []
    for _ in range(7):
        cx, cy = rng.uniform(0.25, 0.75), rng.uniform(0.2, 0.8)
        ang = rng.uniform(0, math.pi)
        leaves.append(
            (
                cx,
                cy,
                math.cos(ang),
                math.sin(ang),
                rng.uniform(0.16, 0.24),
                rng.uniform(0.06, 0.09),
                rng.uniform(0.75, 1.0),
            )
        )
    px = [0.0] * (size * size * 4)
    for y in range(size):
        for x in range(size):
            u, v = (x + 0.5) / size, (y + 0.5) / size
            for cx, cy, ca, sa, a, b, tone in leaves:
                du, dv = u - cx, v - cy
                p, q = du * ca + dv * sa, -du * sa + dv * ca
                if (p / a) ** 2 + (q / b) ** 2 <= 1.0:
                    vein = 0.85 if abs(q) < 0.006 else 1.0
                    g = tone * vein * (0.85 + 0.15 * (1 - abs(p) / a))
                    i = (y * size + x) * 4
                    px[i : i + 4] = [g, g, g, 1.0]
    img = bpy.data.images.new("leaf", size, size, alpha=True)
    img.pixels.foreach_set(px)
    img.filepath_raw = str(path)
    img.file_format = "PNG"
    img.save()


def material(name: str, color: list[float], image: bpy.types.Image | None) -> bpy.types.Material:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)
    bsdf.inputs["Roughness"].default_value = 0.9
    if image is not None:
        tex = m.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        mix = m.node_tree.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["A"].default_value = (*color[:3], 1.0)
        m.node_tree.links.new(tex.outputs["Color"], mix.inputs["B"])
        m.node_tree.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        # glTF exporter: alpha qua nút Math "Round" → alphaMode MASK, alphaCutoff 0,5.
        rnd = m.node_tree.nodes.new("ShaderNodeMath")
        rnd.operation = "ROUND"
        m.node_tree.links.new(tex.outputs["Alpha"], rnd.inputs[0])
        m.node_tree.links.new(rnd.outputs["Value"], bsdf.inputs["Alpha"])
    return m


def tris(obj: bpy.types.Object) -> int:
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def decimate(obj: bpy.types.Object, ratio: float) -> None:
    if ratio >= 1.0:
        return
    mod = obj.modifiers.new("dec", "DECIMATE")
    mod.ratio = max(0.02, ratio)
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def thin_leaves(obj: bpy.types.Object, keep: float) -> None:
    """Giữ khoảng `keep` số thẻ lá (bỏ đều theo chỉ số, tất định)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    step = max(1, round(1 / max(keep, 0.01)))
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index % step != 0], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


def export(path: Path, objs: list[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_extras=False,
        export_image_format="AUTO",
    )


def main() -> int:  # noqa: PLR0915 (một luồng sinh cây)
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--recipe", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--seed", type=int, required=True)
    a = ap.parse_args(argv)
    recipe = json.loads(Path(a.recipe).read_text(encoding="utf-8"))
    params = dict(recipe.get("params") or {})
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    addon_utils.enable(SAPLING, default_set=False, persistent=False)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    known = {p.identifier for p in bpy.ops.curve.tree_add.get_rna_type().properties}
    sap = {k: (tuple(v) if isinstance(v, list) else v) for k, v in params.items() if k in known and k not in FORBIDDEN}
    unknown = sorted(k for k in params if k not in known and k not in OURS)
    if unknown:
        print("GSTREE " + json.dumps({"ok": False, "error": f"tham số Sapling lạ: {unknown}"}), flush=True)
        return 4
    bpy.ops.curve.tree_add(do_update=True, seed=a.seed % 2147483647, showLeaves=True, bevel=True, **sap)

    dg = bpy.context.evaluated_depsgraph_get()
    src = bpy.data.objects["tree"]
    trunk = bpy.data.objects.new("trunk", bpy.data.meshes.new_from_object(src.evaluated_get(dg)))
    bpy.context.scene.collection.objects.link(trunk)
    leaves = bpy.data.objects["leaves"]
    leaves.parent = None
    for o in list(bpy.data.objects):
        if o not in (trunk, leaves):
            bpy.data.objects.remove(o)

    height = max(v.co.z for v in trunk.data.vertices)
    target = float(params.get("heightM", height))
    s = target / height if height > 0 else 1.0
    for o in (trunk, leaves):
        o.scale = (s, s, s)
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    leaf_png = out / "leaf.png"
    leaf_texture(leaf_png, a.seed)
    img = bpy.data.images.load(str(leaf_png))
    trunk.data.materials.append(material("bark", params.get("barkColor", [0.32, 0.24, 0.17]), None))
    leaves.data.materials.append(material("leaf", params.get("leafColor", [0.30, 0.48, 0.18]), img))

    cap = int(params.get("lod0Tris", 8000))
    if tris(leaves) > cap * 0.6:  # lá chiếm tối đa 60 % trần LOD0 (CFG-AST-02 cây 8k)
        thin_leaves(leaves, cap * 0.6 / tris(leaves))
    leaf_t = tris(leaves)
    budget = max(500, cap - leaf_t)
    if tris(trunk) > budget:
        decimate(trunk, budget / tris(trunk))
    export(out / "lod0.glb", [trunk, leaves])
    lod0 = {"trunk": tris(trunk), "leaves": tris(leaves)}

    decimate(trunk, 0.4)
    thin_leaves(leaves, float(params.get("leafLod1Keep", 0.5)))
    export(out / "lod1.glb", [trunk, leaves])
    lod1 = {"trunk": tris(trunk), "leaves": tris(leaves)}

    xs = [abs(v.co.x) for v in leaves.data.vertices] + [abs(v.co.y) for v in leaves.data.vertices]
    meta = {
        "schema": "tree/1",
        "id": recipe.get("id"),
        "seed": a.seed,
        "heightM": round(target, 3),
        "crownRadiusM": round(max(xs) if xs else 1.0, 3),
        "lod0Tris": lod0["trunk"] + lod0["leaves"],
        "lod1Tris": lod1["trunk"] + lod1["leaves"],
        "leafTris": lod0["leaves"],
        "files": {"lod0": "lod0.glb", "lod1": "lod1.glb", "leaf": "leaf.png"},
    }
    (out / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n"
    )
    print("GSTREE " + json.dumps({"ok": True, **meta}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
