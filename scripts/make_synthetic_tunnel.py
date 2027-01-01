#!/usr/bin/env python3
"""Write the placeholder scan that the viewer shows until the real one is added.

    python3 scripts/make_synthetic_tunnel.py web/public/sample.ply

SYNTHETIC: invented geometry, not survey data. An 80 m curved mine drift with a
flat floor, an arched roof, rough walls and one side heading, at mine-grid scale
coordinates. The same seed always gives the same file. Needs numpy.
"""
import sys

import numpy as np

ORIGIN = (600000.0, 5100000.0, 300.0)
MAIN_POINTS, SIDE_POINTS = 240_000, 60_000
HALF_WIDTH, WALL_HEIGHT = 2.5, 2.0


def profile(u):
    """Map u in 0..1 to (across, up) round the drift: floor, wall, arch, wall."""
    lengths = np.array([2 * HALF_WIDTH, WALL_HEIGHT, np.pi * HALF_WIDTH, WALL_HEIGHT])
    ends = np.cumsum(lengths)
    d = u * ends[-1]
    part = np.searchsorted(ends, d, side="right").clip(0, 3)
    t = d - (ends - lengths)[part]
    angle = t / HALF_WIDTH
    across = np.choose(part, [t - HALF_WIDTH, HALF_WIDTH + 0 * t, HALF_WIDTH * np.cos(angle), -HALF_WIDTH + 0 * t])
    up = np.choose(part, [0 * t, t, WALL_HEIGHT + HALF_WIDTH * np.sin(angle), WALL_HEIGHT - t])
    return across, up


def heading(rng, n, length):
    """Points on a straight heading along +x, with rough rock and scan noise."""
    along, u = rng.random(n) * length, rng.random(n)
    across, up = profile(u)
    rough = 1 + 0.05 * np.sin(1.9 * along + 9 * u) + 0.04 * np.sin(4.3 * along - 25 * u)
    noise = rng.normal(0, 0.01, (2, n))
    return along, across * rough + noise[0], up * rough + noise[1]


def main(path):
    rng = np.random.default_rng(1)
    x, across, z = heading(rng, MAIN_POINTS, 80.0)
    # Leave the wall open where the side heading joins.
    wall = ~((across > 2) & (np.abs(x - 50) < HALF_WIDTH) & (z > 0.3) & (z < 4))
    x, across, z = x[wall], across[wall], z[wall]
    side_y, side_x, side_z = heading(rng, SIDE_POINTS, 20.0)
    x = np.concatenate([x, 50 + side_x])
    y = np.concatenate([across, HALF_WIDTH + side_y])
    z = np.concatenate([z, side_z])
    y += 6 * np.sin(x / 25)  # the drift curves
    z += 0.03 * x  # and climbs
    points = np.column_stack([x, y, z]) + ORIGIN
    header = (
        "ply\nformat binary_little_endian 1.0\n"
        "comment SYNTHETIC tunnel from scripts/make_synthetic_tunnel.py, not survey data\n"
        f"element vertex {len(points)}\n"
        "property double x\nproperty double y\nproperty double z\nend_header\n"
    )
    with open(path, "wb") as file:
        file.write(header.encode("ascii"))
        file.write(points.astype("<f8").tobytes())


if __name__ == "__main__":
    main(sys.argv[1])
