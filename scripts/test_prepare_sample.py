"""Run with: python3 -m pytest scripts"""
import numpy as np
import pytest

from prepare_sample import main

XYZ = [("x", "<f8"), ("y", "<f8"), ("z", "<f8")]
RGB = [("red", "u1"), ("green", "u1"), ("blue", "u1")]
PLY_NAMES = {"<f8": "double", "<f4": "float", "u1": "uchar", "<u2": "ushort"}


def cloud(n, fields):
    points = np.zeros(n, dtype=fields)
    points["x"] = 600000.001 + np.arange(n)
    points["y"] = 5100000.002
    points["z"] = 300.003
    if "red" in points.dtype.names:
        points["red"] = np.arange(n) % 256
        points["green"] = 7
        points["blue"] = 9
    return points


def write_ply(path, points, fields, fmt="binary_little_endian", tail=b"", extra_header=()):
    header = ["ply", f"format {fmt} 1.0", "comment test", f"element vertex {len(points)}"]
    header += [f"property {PLY_NAMES[t]} {name}" for name, t in fields]
    header += [*extra_header, "end_header"]
    body = (
        points.tobytes()
        if fmt != "ascii"
        else "".join(" ".join(str(v) for v in p.tolist()) + "\n" for p in points).encode()
    )
    path.write_bytes("\n".join(header).encode() + b"\n" + body + tail)


def read_ply(path):
    head, body = path.read_bytes().split(b"end_header\n", 1)
    lines = head.decode().splitlines()
    assert lines[:2] == ["ply", "format binary_little_endian 1.0"]
    types = {v: k for k, v in PLY_NAMES.items()}
    fields = [(l.split()[2], types[l.split()[1]]) for l in lines if l.startswith("property")]
    count = next(int(l.split()[2]) for l in lines if l.startswith("element vertex"))
    points = np.frombuffer(body, dtype=fields)
    assert len(points) == count
    return points


def run(src, dst, *args):
    main([str(src), str(dst), *args])
    return read_ply(dst)


@pytest.mark.parametrize("fmt", ["ascii", "binary_little_endian"])
def test_small_scan_keeps_every_point_double_precision_and_colour(tmp_path, fmt):
    src = tmp_path / "in.ply"
    points = cloud(50, XYZ + RGB)
    write_ply(src, points, XYZ + RGB, fmt)
    out = run(src, tmp_path / "out.ply")
    assert out.dtype == points.dtype
    assert np.array_equal(out, points)


def test_extra_properties_are_dropped(tmp_path):
    fields = [("intensity", "<f4"), *XYZ]
    src = tmp_path / "in.ply"
    points = cloud(5, fields)
    write_ply(src, points, fields)
    out = run(src, tmp_path / "out.ply")
    assert out.dtype.names == ("x", "y", "z")
    assert np.array_equal(out["x"], points["x"])


def test_ascii_declared_float_keeps_the_written_digits(tmp_path):
    src = tmp_path / "in.ply"
    fields = [(n, "<f4") for n in "xyz"]
    write_ply(src, cloud(3, XYZ), fields, "ascii")
    assert run(src, tmp_path / "out.ply")["x"][0] == 600000.001


def test_faces_after_the_points_are_ignored(tmp_path):
    src = tmp_path / "in.ply"
    faces = ("element face 1", "property list uchar int vertex_indices")
    write_ply(src, cloud(4, XYZ), XYZ, "ascii", b"3 0 1 2\n", faces)
    assert len(run(src, tmp_path / "out.ply")) == 4


def test_max_points_thins_evenly(tmp_path):
    src = tmp_path / "in.ply"
    write_ply(src, cloud(1000, XYZ), XYZ)
    out = run(src, tmp_path / "out.ply", "--max-points", "300")
    assert len(out) == 300
    gaps = np.diff(out["x"])
    assert gaps.min() >= 2.99 and gaps.max() <= 4.01


def test_max_mb_limits_the_whole_file(tmp_path):
    src, dst = tmp_path / "in.ply", tmp_path / "out.ply"
    write_ply(src, cloud(5000, XYZ), XYZ)
    out = run(src, dst, "--max-mb", "0.05")
    assert dst.stat().st_size <= 50_000
    assert len(out) > 2000


@pytest.mark.parametrize("fmt", ["ascii", "binary_little_endian"])
def test_points_with_bad_coordinates_are_dropped(tmp_path, fmt):
    src = tmp_path / "in.ply"
    points = cloud(10, XYZ + RGB)
    points["x"][0], points["y"][4], points["z"][9] = np.nan, np.inf, -np.inf
    write_ply(src, points, XYZ + RGB, fmt)
    out = run(src, tmp_path / "out.ply")
    assert np.array_equal(out, points[[1, 2, 3, 5, 6, 7, 8]])
    assert len(run(src, tmp_path / "few.ply", "--max-points", "5")) == 5


def test_only_bad_points_is_refused(tmp_path):
    src = tmp_path / "in.ply"
    points = cloud(2, XYZ)
    points["x"] = np.nan
    write_ply(src, points, XYZ)
    with pytest.raises(SystemExit, match="no usable points"):
        main([str(src), str(tmp_path / "out.ply")])


def test_big_endian_is_refused(tmp_path):
    src = tmp_path / "in.ply"
    write_ply(src, cloud(3, XYZ), XYZ, "binary_big_endian")
    with pytest.raises(SystemExit, match="binary_big_endian"):
        main([str(src), str(tmp_path / "out.ply")])


@pytest.mark.parametrize("fmt", ["ascii", "binary_little_endian"])
def test_truncated_file_is_refused(tmp_path, fmt):
    src = tmp_path / "in.ply"
    write_ply(src, cloud(10, XYZ), XYZ, fmt)
    body = src.read_bytes()
    src.write_bytes(body[:-60])
    with pytest.raises(SystemExit, match="ends early|unreadable"):
        main([str(src), str(tmp_path / "out.ply")])
    assert not (tmp_path / "out.ply").exists()


@pytest.mark.parametrize("fmt", ["ascii", "binary_little_endian"])
@pytest.mark.parametrize(
    ("kind", "values", "expected"),
    [
        ("<u2", [0, 32896, 65535], [0, 128, 255]),
        ("<u2", [0, 100, 255], [0, 100, 255]),  # 8-bit values in a 16-bit field
        ("<f4", [0, 0.5, 1], [0, 128, 255]),
    ],
)
def test_other_colour_types_become_bytes(tmp_path, fmt, kind, values, expected):
    src = tmp_path / "in.ply"
    fields = XYZ + [(name, kind) for name in ("red", "green", "blue")]
    points = np.zeros(3, dtype=fields)
    points["x"], points["red"] = [1, 2, 3], values
    write_ply(src, points, fields, fmt)
    out = run(src, tmp_path / "out.ply")
    assert out.dtype["red"] == "u1"
    assert out["red"].tolist() == expected


@pytest.mark.parametrize("line", ["format", "element", "element vertex", "element vertex many", "property", "property double"])
def test_damaged_header_line_is_refused(tmp_path, line):
    src = tmp_path / "in.ply"
    src.write_bytes(f"ply\nformat ascii 1.0\nelement vertex 1\n{line}\nend_header\n1 2 3\n".encode())
    with pytest.raises(SystemExit, match="header"):
        main([str(src), str(tmp_path / "out.ply")])
