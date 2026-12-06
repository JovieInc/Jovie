"""Offline floating-panel scene. Run through Blender, not system Python."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

FRAMES = 120
FPS = 24


def point_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def matte(name, color, roughness, metallic=0.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material


def area_light(name, location, size, watts, target):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = watts
    data.shape = "DISK"
    data.size = size
    light = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(light)
    light.location = location
    point_at(light, target)


def screen_material(image):
    material = bpy.data.materials.new("Jovie screenshot")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    # Treat the screenshot as a display with a little surface reflection.
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.42
    shader.inputs["Specular IOR Level"].default_value = 0.12
    shader.inputs["Emission Strength"].default_value = 1
    links.new(texture.outputs["Color"], shader.inputs["Emission Color"])
    transparent = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    links.new(texture.outputs["Alpha"], mix.inputs[0])
    links.new(transparent.outputs[0], mix.inputs[1])
    links.new(shader.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes.get("Material Output").inputs["Surface"])
    shader.inputs["Base Color"].default_value = (0, 0, 0, 1)
    return material


def pose(panel, index):
    # Sample [0, 2π) so playback never repeats the first frame at the seam.
    angle = math.tau * index / FRAMES
    panel.location.z = 1.67 + 0.08 * math.sin(angle)
    panel.rotation_euler.x = math.radians(-5 + 2 * math.sin(angle))
    panel.rotation_euler.z = math.radians(-17 + 6 * math.cos(angle))


def render(source, out, still_only):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.seed = 0
    scene.cycles.use_animated_seed = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 8
    scene.render.fps = FPS
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "Standard"

    scene.world = bpy.data.worlds.new("Studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.14

    image = bpy.data.images.load(str(source))
    height = 2.55
    width = height * image.size[0] / image.size[1]

    bpy.ops.object.empty_add()
    panel = bpy.context.object
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.05, 0))
    body = bpy.context.object
    body.parent = panel
    body.dimensions = (width + 0.048, 0.10, height + 0.048)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = body.modifiers.new("Rounded edge", "BEVEL")
    bevel.width = 0.039
    bevel.segments = 5
    body.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    body.data.materials.append(matte("Graphite housing", (0.018, 0.020, 0.026), 0.34, 0.42))

    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, -0.003, 0))
    face = bpy.context.object
    face.parent = panel
    face.rotation_euler.x = math.pi / 2
    face.scale = (width, height, 1)
    face.data.materials.append(screen_material(image))

    bpy.ops.mesh.primitive_plane_add(size=200)
    bpy.context.object.data.materials.append(matte("Studio sweep", (0.028, 0.031, 0.039), 0.44))
    target = (0, 0, 1.54)
    area_light("Overhead softbox", (-3.1, -2.4, 5.1), 4.5, 470, target)
    area_light("Rim softbox", (2.7, 2.2, 3.8), 3.0, 520, target)
    area_light("Floor falloff", (0, 3.4, 2.1), 3.3, 180, (0, 2.5, 0))

    bpy.ops.object.camera_add(location=(0, -10.0, 3.55))
    scene.camera = bpy.context.object
    scene.camera.data.lens = 49
    point_at(scene.camera, target)

    scene.render.resolution_x = 1920
    scene.render.resolution_y = 800
    scene.cycles.samples = 32
    pose(panel, 0)
    scene.render.filepath = str(out / "still.png")
    bpy.ops.render.render(write_still=True)

    if still_only:
        return
    scene.render.resolution_percentage = 50
    scene.cycles.samples = 8
    for index in range(FRAMES):
        pose(panel, index)
        scene.render.filepath = str(out / f"frame-{index:03d}.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    source, out, mode = sys.argv[sys.argv.index("--") + 1 :]
    render(Path(source), Path(out), mode == "still")
