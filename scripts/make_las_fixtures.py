#!/usr/bin/env python3
"""Write the small files that the tests of "Open file" read.

    python3 scripts/make_las_fixtures.py web/src/lib/scan/fixtures

SYNTHETIC: points along a line with invented noise, at mine-grid scale
coordinates. The same arguments always give the same files. Pass --points for a
big file to try by hand. Needs numpy, laspy and lazrs.
"""
import argparse
from datetime import date
from pathlib import Path

import laspy
import numpy as np

FIRST_POINT = (600000.123, 5100000.457, 300.789)


def write(path, version, point_format, count):
    rng = np.random.default_rng(1)
    along = np.linspace(0, 80, count)
    xyz = np.stack([along, 3 * np.sin(along / 11), rng.random(count) * 4], axis=1)
    xyz += np.array(FIRST_POINT) - xyz[0]

    header = laspy.LasHeader(version=version, point_format=point_format)
    header.creation_date = date(2026, 1, 1)
    header.scales = np.full(3, 0.001)
    header.offsets = np.array([600000.0, 5100000.0, 0.0])
    las = laspy.LasData(header)
    las.xyz = xyz
    las.write(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--points", type=int, default=300)
    args = parser.parse_args()
    args.folder.mkdir(parents=True, exist_ok=True)

    write(args.folder / "las-1.2.las", "1.2", 3, args.points)
    write(args.folder / "laz-1.4.laz", "1.4", 7, args.points)
    (args.folder / "noise.las").write_bytes(np.random.default_rng(1).bytes(100))


if __name__ == "__main__":
    main()
