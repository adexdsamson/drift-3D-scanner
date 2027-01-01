#!/usr/bin/env python3
"""Thin a PLY point cloud until it fits the sample limits.

    python3 scripts/prepare_sample.py in.ply out.ply --max-points 2000000 --max-mb 25

Reads ascii and binary_little_endian PLY. Writes binary_little_endian with x, y, z
and, when the input has them, red, green, blue as bytes. Needs numpy.
"""
import argparse
import os

import numpy as np

PLY_TYPES = {
    "char": "i1", "int8": "i1", "uchar": "u1", "uint8": "u1",
    "short": "<i2", "int16": "<i2", "ushort": "<u2", "uint16": "<u2",
    "int": "<i4", "int32": "<i4", "uint": "<u4", "uint32": "<u4",
    "float": "<f4", "float32": "<f4", "double": "<f8", "float64": "<f8",
}
COLOURS = ("red", "green", "blue")


def read_header(file):
    """Return (format, vertex count, [(name, numpy type)]), leaving file at the data."""
    if file.readline().strip() != b"ply":
        raise ValueError("not a PLY file")
    fmt, count, fields, element = None, None, [], None
    while True:
        line = file.readline()
        if not line:
            raise ValueError("the PLY header has no end_header")
        words = line.decode("ascii", "replace").split()
        if not words:
            continue
        if words[0] == "end_header":
            break
        needed = {"format": 2, "element": 3, "property": 3}.get(words[0], 1)
        if len(words) < needed or (words[0] == "element" and not words[2].isdigit()):
            raise ValueError(f"bad PLY header line: {' '.join(words)}")
        if words[0] == "format":
            fmt = words[1]
        elif words[0] == "element":
            if element is None and words[1] != "vertex":
                raise ValueError("the first PLY element must be vertex")
            element = words[1]
            if element == "vertex":
                count = int(words[2])
        elif words[0] == "property" and element == "vertex":
            if words[1] not in PLY_TYPES:
                raise ValueError(f"unsupported vertex property type: {words[1]}")
            fields.append((words[2], PLY_TYPES[words[1]]))
    if fmt not in ("ascii", "binary_little_endian"):
        raise ValueError(f"unsupported PLY format: {fmt}")
    names = [name for name, _ in fields]
    if not count or not {"x", "y", "z"} <= set(names):
        raise ValueError("the PLY file has no x, y, z points")
    return fmt, count, fields


def read_points(path):
    """Return a structured array of x, y, z and optional colour."""
    with open(path, "rb") as file:
        fmt, count, fields = read_header(file)
        types = dict(fields)
        has_colour = all(name in types for name in COLOURS)
        wanted = ["x", "y", "z", *(COLOURS if has_colour else ())]
        if fmt == "ascii":
            # The text may hold more digits than the declared type, so keep doubles.
            dtype = [(name, "u1" if name in COLOURS and types[name] == "u1" else "<f8") for name in wanted]
            columns = [list(types).index(name) for name in wanted]
            try:
                points = np.loadtxt(file, dtype=dtype, usecols=columns, max_rows=count, ndmin=1)
            except ValueError as error:
                raise ValueError(f"unreadable point data: {error}") from error
            if len(points) < count:
                raise ValueError("the PLY file ends early")
            return points
        start, size = file.tell(), np.dtype(fields).itemsize * count
        if os.path.getsize(path) < start + size:
            raise ValueError("the PLY file ends early")
        # Mapped, not loaded: full scans can be larger than memory.
        return np.memmap(path, dtype=fields, mode="r", offset=start, shape=count)[wanted]


def make_header(count, dtype):
    names = {"<f8": "double", "<f4": "float", "|u1": "uchar", "<i4": "int",
             "<u4": "uint", "<i2": "short", "<u2": "ushort", "|i1": "char"}
    lines = ["ply", "format binary_little_endian 1.0", f"element vertex {count}"]
    lines += [f"property {names[dtype[name].str]} {name}" for name in dtype.names]
    return ("\n".join([*lines, "end_header"]) + "\n").encode("ascii")


def to_bytes(colours):
    """Turn an (n, 3) array of colours of any type into 0 to 255.

    The type does not say the scale: some files have 8-bit values in a 16-bit field.
    """
    if colours.dtype == np.uint8:
        return colours
    colours = np.nan_to_num(colours.astype("<f8"), posinf=0, neginf=0)
    largest = colours.max()
    full = 65535 if largest > 255 else 255 if largest > 1 else 1
    return np.rint(np.clip(colours / full, 0, 1) * 255).astype("u1")


def thin(points, max_points, max_mb):
    """Keep evenly spaced usable points, in file order, so that both limits are met."""
    # Scanners write NaN for "no return".
    usable = np.flatnonzero(np.logical_and.reduce([np.isfinite(points[name]) for name in "xyz"]))
    total = len(usable)
    if not total:
        raise ValueError("no usable points")
    # Drops the gaps that unused properties leave in the record.
    names = points.dtype.names
    dtype = np.dtype([(name, "u1" if name in COLOURS else points.dtype[name]) for name in names])
    room = int(max_mb * 1_000_000) - len(make_header(total, dtype))
    keep = min(total, max_points, room // dtype.itemsize)
    if keep < 1:
        raise ValueError("the limits leave no points")
    picked = points[usable[np.arange(keep) * total // keep]]
    out = np.empty(keep, dtype=dtype)
    for name in "xyz":
        out[name] = picked[name]
    if "red" in names:
        colours = to_bytes(np.column_stack([picked[name] for name in COLOURS]))
        for i, name in enumerate(COLOURS):
            out[name] = colours[:, i]
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("input")
    parser.add_argument("output")
    parser.add_argument("--max-points", type=int, default=2_000_000)
    parser.add_argument("--max-mb", type=float, default=25, help="1 MB is 1,000,000 bytes")
    args = parser.parse_args(argv)
    try:
        points = read_points(args.input)
        total = len(points)
        sample = thin(points, args.max_points, args.max_mb)
    except (OSError, ValueError) as error:
        raise SystemExit(f"{args.input}: {error}") from error
    with open(args.output, "wb") as file:
        file.write(make_header(len(sample), sample.dtype))
        file.write(sample.tobytes())
    print(f"Kept {len(sample):,} of {total:,} points, {os.path.getsize(args.output) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
