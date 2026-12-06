"""Run with Blender's Python: blender -b --python-exit-code 1 -P this file."""

import runpy
from pathlib import Path
from types import SimpleNamespace

scene = runpy.run_path(str(Path(__file__).with_name("floating-panel.py")))
frames = scene["FRAMES"]
fps = scene["FPS"]
pose = scene["pose"]


def transform(index):
    panel = SimpleNamespace(location=SimpleNamespace(), rotation_euler=SimpleNamespace())
    pose(panel, index)
    return panel.location.z, panel.rotation_euler.x, panel.rotation_euler.z


def close(a, b):
    return all(abs(left - right) < 1e-9 for left, right in zip(a, b))


def delta(a, b):
    return tuple(left - right for left, right in zip(a, b))


assert frames / fps == 5
assert close(transform(0), transform(frames)), "The motion must close at 5 seconds"
assert not close(transform(0), transform(frames - 1)), "Do not encode the closing sample twice"
assert not close(transform(0), transform(frames // 4)), "The panel must move during the loop"
assert close(
    delta(transform(0), transform(-1)),
    delta(transform(frames), transform(frames - 1)),
), "The wrap must preserve the normal inter-frame motion"
print("Floating panel loop checks passed")
