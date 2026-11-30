"""T-0046 (FR-CHR-41, MOD-CHR-03, DTO-CHR-07; SRS-05 §2.2): 6 họ khung xương dùng chung và bộ clip tối thiểu.

Toạ độ Blender (Z lên, −Y phía trước). Mỗi xương: (tên chuẩn, cha, đầu, đuôi, (rộng, sâu) của khối thân gắn xương,
phần màu).
Kích thước theo đơn vị chiều cao 1 (generator nhân theo heightM và tỉ lệ loài). Chân tay dựng thẳng xuống (−Z) để trục X
cục bộ của xương trùng trục X thế giới: xoay quanh X là vung trước/sau, quanh Z là dang sang bên (xem creature_gen.py).
"""

from __future__ import annotations

import math

Bone = tuple[str, str | None, tuple[float, float, float], tuple[float, float, float], tuple[float, float], str]


def _sym(name: str, parent: str, head, tail, size, part) -> list[Bone]:  # noqa: PLR0913, PLR0917
    out: list[Bone] = []
    for side, s in (("L", 1.0), ("R", -1.0)):
        p = parent.replace("{s}", side)
        out.append((f"{name}.{side}", p, (head[0] * s, head[1], head[2]), (tail[0] * s, tail[1], tail[2]), size, part))
    return out


def nguoi() -> list[Bone]:
    b: list[Bone] = [
        ("hips", None, (0, 0, 0.50), (0, 0, 0.58), (0.30, 0.18), "than"),
        ("spine", "hips", (0, 0, 0.58), (0, 0, 0.70), (0.30, 0.17), "than"),
        ("chest", "spine", (0, 0, 0.70), (0, 0, 0.82), (0.34, 0.19), "than"),
        ("neck", "chest", (0, 0, 0.82), (0, 0, 0.87), (0.08, 0.08), "da"),
        ("head", "neck", (0, 0, 0.87), (0, 0, 1.0), (0.14, 0.16), "da"),
    ]
    b += _sym("upperArm", "chest", (0.21, 0, 0.81), (0.21, 0, 0.66), (0.08, 0.08), "than")
    b += _sym("lowerArm", "upperArm.{s}", (0.21, 0, 0.66), (0.21, 0, 0.53), (0.07, 0.07), "da")
    b += _sym("hand", "lowerArm.{s}", (0.21, 0, 0.53), (0.21, 0, 0.47), (0.06, 0.04), "da")
    b += _sym("upperLeg", "hips", (0.09, 0, 0.50), (0.09, 0, 0.27), (0.12, 0.12), "quan")
    b += _sym("lowerLeg", "upperLeg.{s}", (0.09, 0, 0.27), (0.09, 0, 0.05), (0.10, 0.10), "quan")
    b += _sym("foot", "lowerLeg.{s}", (0.09, 0, 0.05), (0.09, -0.10, 0.0), (0.08, 0.05), "chan")
    return b


def thu4(long_neck: float = 0.0) -> list[Bone]:
    """Thú bốn chân: thân nằm ngang dọc −Y (đầu phía trước), chiều cao vai = 1."""
    b: list[Bone] = [
        ("hips", None, (0, 0.30, 0.68), (0, 0.10, 0.70), (0.30, 0.32), "than"),
        ("spine", "hips", (0, 0.10, 0.70), (0, -0.15, 0.72), (0.32, 0.34), "than"),
        ("chest", "spine", (0, -0.15, 0.72), (0, -0.35, 0.74), (0.32, 0.36), "than"),
        (
            "neck",
            "chest",
            (0, -0.35, 0.78),
            (0, -0.48 - 0.1 * long_neck, 0.92 + 0.15 * long_neck),
            (0.14, 0.14),
            "than",
        ),
        (
            "head",
            "neck",
            (0, -0.48 - 0.1 * long_neck, 0.92 + 0.15 * long_neck),
            (0, -0.68 - 0.1 * long_neck, 0.88 + 0.15 * long_neck),
            (0.16, 0.18),
            "dau",
        ),
        ("tail1", "hips", (0, 0.30, 0.70), (0, 0.42, 0.62), (0.05, 0.05), "duoi"),
        ("tail2", "tail1", (0, 0.42, 0.62), (0, 0.50, 0.48), (0.04, 0.04), "duoi"),
    ]
    b += _sym("frontUpper", "chest", (0.12, -0.30, 0.66), (0.12, -0.30, 0.36), (0.09, 0.10), "chan")
    b += _sym("frontLower", "frontUpper.{s}", (0.12, -0.30, 0.36), (0.12, -0.30, 0.0), (0.07, 0.07), "chan")
    b += _sym("backUpper", "hips", (0.12, 0.24, 0.62), (0.12, 0.24, 0.34), (0.10, 0.12), "chan")
    b += _sym("backLower", "backUpper.{s}", (0.12, 0.24, 0.34), (0.12, 0.24, 0.0), (0.07, 0.07), "chan")
    return b


def gia_cam() -> list[Bone]:
    b: list[Bone] = [
        ("hips", None, (0, 0.08, 0.45), (0, -0.05, 0.50), (0.30, 0.40), "than"),
        ("body", "hips", (0, -0.05, 0.50), (0, -0.15, 0.58), (0.28, 0.30), "than"),
        ("neck", "body", (0, -0.15, 0.58), (0, -0.20, 0.80), (0.08, 0.08), "than"),
        ("head", "neck", (0, -0.20, 0.80), (0, -0.30, 0.86), (0.10, 0.12), "dau"),
        (
            "tail",
            "hips",
            (0, 0.08, 0.50),
            (0, 0.20, 0.62),
            (0.18, 0.04),
            "canh",
        ),  # lông đuôi cùng vật liệu cánh (≤ 4 vật liệu)
    ]
    b += _sym("wing", "body", (0.15, -0.05, 0.58), (0.17, 0.15, 0.50), (0.04, 0.16), "canh")
    b += _sym("leg", "hips", (0.07, 0.0, 0.40), (0.07, 0.0, 0.08), (0.03, 0.03), "chan")
    b += _sym("foot", "leg.{s}", (0.07, 0.0, 0.08), (0.07, -0.08, 0.0), (0.06, 0.02), "chan")
    return b


def chim() -> list[Bone]:
    b: list[Bone] = [
        ("body", None, (0, 0.10, 0.45), (0, -0.15, 0.50), (0.18, 0.18), "than"),
        ("neck", "body", (0, -0.15, 0.50), (0, -0.22, 0.58), (0.07, 0.07), "than"),
        ("head", "neck", (0, -0.22, 0.58), (0, -0.34, 0.60), (0.08, 0.09), "dau"),
        ("tail", "body", (0, 0.10, 0.46), (0, 0.32, 0.44), (0.10, 0.02), "canh"),
    ]
    b += _sym("wing", "body", (0.08, -0.05, 0.52), (0.38, -0.02, 0.52), (0.02, 0.14), "canh")
    b += _sym("wingTip", "wing.{s}", (0.38, -0.02, 0.52), (0.62, 0.04, 0.52), (0.015, 0.10), "canh")
    b += _sym("leg", "body", (0.05, 0.02, 0.40), (0.05, 0.02, 0.0), (0.02, 0.02), "chan")
    return b


def ca() -> list[Bone]:
    b: list[Bone] = [
        ("root", None, (0, -0.30, 0.5), (0, -0.10, 0.5), (0.12, 0.28), "dau"),
        ("body1", "root", (0, -0.10, 0.5), (0, 0.12, 0.5), (0.12, 0.30), "than"),
        ("body2", "body1", (0, 0.12, 0.5), (0, 0.30, 0.5), (0.08, 0.20), "than"),
        ("tail", "body2", (0, 0.30, 0.5), (0, 0.48, 0.5), (0.02, 0.26), "duoi"),
    ]
    b += _sym("fin", "root", (0.06, -0.05, 0.46), (0.14, 0.02, 0.42), (0.01, 0.06), "canh")
    return b


FAMILIES = {
    "nguoi": {
        "bones": nguoi,
        "walk": 1.4,
        "run": 4.0,
        "clips": ["idle", "walk", "run", "turn", "bend", "sit", "wave", "talk", "work"],
    },
    "thu4_nho": {
        "bones": thu4,
        "walk": 1.2,
        "run": 4.5,
        "clips": ["idle", "walk", "run", "lie", "sit", "sniff", "eat"],
    },
    "thu4_lon": {
        "bones": lambda: thu4(0.6),
        "walk": 1.1,
        "run": 3.0,
        "clips": ["idle", "walk_slow", "graze", "lie", "tail", "walk"],
    },
    "gia_cam": {"bones": gia_cam, "walk": 0.6, "run": 2.2, "clips": ["idle", "walk", "peck", "flap", "run"]},
    "chim": {"bones": chim, "walk": 0.5, "run": 8.0, "clips": ["fly", "glide", "land", "perch", "takeoff"]},
    "ca": {"bones": ca, "walk": 0.6, "run": 2.0, "clips": ["swim", "flick", "surface"]},
}

# Thời lượng (s) và lặp của clip; clip không lặp giữ khung cuối (bend, sit, lie, land, takeoff).
CLIP_SPEC = {
    "idle": (2.0, True),
    "walk": (1.0, True),
    "run": (0.6, True),
    "turn": (1.0, True),
    "bend": (1.0, False),
    "sit": (1.0, False),
    "wave": (1.2, True),
    "talk": (1.6, True),
    "work": (1.2, True),
    "lie": (1.0, False),
    "sniff": (1.4, True),
    "eat": (1.6, True),
    "walk_slow": (1.4, True),
    "graze": (2.0, True),
    "tail": (1.0, True),
    "peck": (0.8, True),
    "flap": (0.6, True),
    "fly": (0.5, True),
    "glide": (2.0, True),
    "land": (0.8, False),
    "perch": (2.0, True),
    "takeoff": (0.8, False),
    "swim": (1.0, True),
    "flick": (0.4, True),
    "surface": (1.5, True),
}


Pose = dict[str, tuple[float, float, float]]


def _wave(t: float) -> tuple[float, float, float]:
    p = 2 * math.pi * t
    return p, math.sin(p), math.cos(p)


def _nguoi(clip: str, t: float, r: Pose) -> None:
    p, s, c = _wave(t)
    if clip in ("walk", "run", "turn"):
        a = {"walk": 25, "run": 45, "turn": 10}[clip]
        k = {"walk": 35, "run": 70, "turn": 15}[clip]
        r["upperLeg.L"] = (a * s, 0, 0)
        r["upperLeg.R"] = (-a * s, 0, 0)
        r["lowerLeg.L"] = (-k * max(0.0, -s), 0, 0)
        r["lowerLeg.R"] = (-k * max(0.0, s), 0, 0)
        r["upperArm.L"] = (-0.7 * a * s, 0, 0)
        r["upperArm.R"] = (0.7 * a * s, 0, 0)
        r["spine"] = (8 if clip == "run" else 2, 0, 0)
        if clip == "turn":
            r["hips"] = (0, 0, 20 * s)
    elif clip == "idle":
        r["chest"] = (2 * s, 0, 0)
        r["head"] = (0, 0, 6 * math.sin(p / 2))
    elif clip == "bend":
        r["spine"] = (45 * t, 0, 0)
        r["chest"] = (25 * t, 0, 0)
    elif clip == "sit":
        r["upperLeg.L"] = r["upperLeg.R"] = (-85 * t, 0, 0)
        r["lowerLeg.L"] = r["lowerLeg.R"] = (85 * t, 0, 0)
        r["loc:hips"] = (0, 0, -0.22 * t)
    elif clip == "wave":
        r["upperArm.R"] = (0, 0, -150)
        r["lowerArm.R"] = (0, 0, -20 + 25 * s)
    elif clip == "talk":
        r["head"] = (6 * s, 0, 0)
        r["upperArm.L"] = (-15 + 10 * s, 0, 10)
        r["lowerArm.L"] = (-30 - 10 * c, 0, 0)
    elif clip == "work":
        r["spine"] = (25 + 15 * s, 0, 0)
        r["upperArm.L"] = r["upperArm.R"] = (-60 - 50 * s, 0, 0)


def _legs4(r: Pose, s: float, c: float, a: float, knee: float) -> None:
    r["frontUpper.L"] = r["backUpper.R"] = (a * s, 0, 0)
    r["frontUpper.R"] = r["backUpper.L"] = (-a * s, 0, 0)
    r["frontLower.L"] = (-knee * max(0.0, c), 0, 0)
    r["frontLower.R"] = (-knee * max(0.0, -c), 0, 0)
    r["backLower.L"] = (knee * max(0.0, -c), 0, 0)
    r["backLower.R"] = (knee * max(0.0, c), 0, 0)


def _fold(r: Pose, t: float, angles: dict[str, float]) -> None:
    for prefix, deg in angles.items():
        r[f"{prefix}.L"] = r[f"{prefix}.R"] = (deg * t, 0, 0)


def _thu4(clip: str, t: float, r: Pose) -> None:
    p, s, c = _wave(t)
    if clip in ("walk", "run", "walk_slow"):
        a = {"walk": 25, "run": 40, "walk_slow": 15}[clip]
        _legs4(r, s, c, a, {"walk": 30, "run": 55, "walk_slow": 20}[clip])
        r["head"] = (4 * s, 0, 0)
        r["tail1"] = (0, 0, 10 * s)
    elif clip in ("idle", "tail"):
        r["tail1"] = (0, 0, (25 if clip == "tail" else 8) * s)
        r["head"] = (0, 0, 5 * math.sin(p / 2))
    elif clip in ("sniff", "eat", "graze"):
        r["neck"] = (40 if clip != "sniff" else 25, 0, 0)
        r["head"] = (20 + 6 * s, 0, 4 * c)
    elif clip == "lie":
        _fold(r, t, {"frontUpper": -80, "frontLower": 100, "backUpper": 70, "backLower": -110})
        r["loc:hips"] = (0, 0, -0.45 * t)
    elif clip == "sit":
        _fold(r, t, {"backUpper": 75, "backLower": -100})
        r["hips"] = (-30 * t, 0, 0)
        r["loc:hips"] = (0, 0, -0.25 * t)


def _gia_cam(clip: str, t: float, r: Pose) -> None:
    p, s, _ = _wave(t)
    if clip in ("walk", "run"):
        a = 30 if clip == "walk" else 45
        r["leg.L"] = (a * s, 0, 0)
        r["leg.R"] = (-a * s, 0, 0)
        r["neck"] = (8 * math.sin(2 * p), 0, 0)
    elif clip == "peck":
        r["neck"] = (55 * max(0.0, s), 0, 0)
        r["head"] = (25 * max(0.0, s), 0, 0)
    elif clip == "flap":
        r["wing.L"] = (0, -50 * max(0.0, s), 0)
        r["wing.R"] = (0, 50 * max(0.0, s), 0)
    else:
        r["head"] = (0, 0, 15 * math.sin(p / 2))


def _chim(clip: str, t: float, r: Pose) -> None:
    p, s, _ = _wave(t)
    if clip in ("fly", "takeoff", "land"):
        a = 55 if clip == "fly" else 70
        r["wing.L"] = (0, a * s, 0)
        r["wing.R"] = (0, -a * s, 0)
        r["wingTip.L"] = (0, 0.6 * a * math.sin(p - 0.6), 0)
        r["wingTip.R"] = (0, -0.6 * a * math.sin(p - 0.6), 0)
        if clip != "fly":
            r["leg.L"] = r["leg.R"] = (-30, 0, 0)
    elif clip == "glide":
        r["wing.L"] = (0, 4 * s, 0)
        r["wing.R"] = (0, -4 * s, 0)
    elif clip == "perch":
        r["wing.L"] = (0, 0, 80)
        r["wing.R"] = (0, 0, -80)
        r["head"] = (0, 0, 20 * math.sin(p / 2))


def _ca(clip: str, t: float, r: Pose) -> None:
    p, s, c = _wave(t)
    a = {"swim": 18, "flick": 35, "surface": 10}[clip]
    r["body1"] = (0, 0, a * 0.3 * s)
    r["body2"] = (0, 0, a * 0.7 * math.sin(p - 0.8))
    r["tail"] = (0, 0, a * math.sin(p - 1.6))
    r["fin.L"] = (0, 0, 15 * c)
    r["fin.R"] = (0, 0, -15 * c)
    if clip == "surface":
        r["root"] = (-15, 0, 0)


_POSE = {"nguoi": _nguoi, "thu4_nho": _thu4, "thu4_lon": _thu4, "gia_cam": _gia_cam, "chim": _chim, "ca": _ca}


def pose(family: str, clip: str, t: float) -> Pose:
    """Góc Euler XYZ (độ) theo xương ở thời điểm chuẩn hoá t ∈ [0, 1]; xương thiếu = 0.

    'loc:hips' = dịch Z (đơn vị chiều cao).
    """
    r: Pose = {}
    _POSE[family](clip, t, r)
    return r
