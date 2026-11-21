"""Render the goblin guard and export a standalone armed GLB and .blend.

Usage in the dev container:
    blender -b --python tooling/blender/preview_goblin.py -- OUT [--video]

The GLB contains only the character and sword, no preview stage. The blend
keeps the lit stage and camera. Video frames are 24 fps, without the
duplicate closing frame. All distances below are Blender model units.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goblin

args = sys.argv[sys.argv.index("--") + 1:]
out = os.path.abspath(args[0])
os.makedirs(out, exist_ok=True)
arm, action = goblin.build("assets-src/models/goblin.glb")
clip = os.environ.get("GOBLIN_PREVIEW_CLIP", goblin.CLIP)
action = bpy.data.actions[clip]
arm.animation_data.action = action
scene = bpy.context.scene
scene.frame_end = int(action.frame_range[1])
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath="assets-src/models/sword.glb")
weapons = [o for o in bpy.data.objects if o not in before]
root = next(o for o in weapons if o.parent is None)
socket = arm.data.bones["Socket_Grip_R"]
root.parent = arm
root.parent_type = "BONE"
root.parent_bone = socket.name
# Bone parenting uses the tail, while weapon sockets use the head.
grip = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0))).transposed().to_4x4()
grip.translation = Vector((0, 0, 0.855))
root.matrix_basis = Matrix.Translation((0, -socket.length, 0)) @ Matrix.Scale(0.6, 4) @ grip.inverted()
scene = bpy.context.scene
scene.frame_set(int(os.environ.get("GOBLIN_PREVIEW_FRAME", "1")))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(out, "goblin-combat.glb"), export_format="GLB",
    export_yup=True, export_animations=True, export_animation_mode="ACTIONS",
    export_force_sampling=True, export_def_bones=False,
    export_anim_slide_to_zero=True,
)

scene.render.engine = "CYCLES"
scene.cycles.samples = 12
scene.cycles.device = "CPU"
scene.render.resolution_x = 720
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
if "--video" in args:
    scene.render.resolution_x = 480
    scene.render.resolution_y = 480
    scene.cycles.samples = 8
scene.world = bpy.data.worlds.new("Preview world")
scene.world.color = (0.32, 0.32, 0.32)
scene.view_settings.view_transform = "AgX"
bpy.ops.mesh.primitive_plane_add(size=200)
floor = bpy.context.object
mat = bpy.data.materials.new("Slate stage")
mat.diffuse_color = (0.12, 0.15, 0.18, 1)
floor.data.materials.append(mat)
for name, location, energy, size in (
    ("Key", (-2, -3, 4), 260, 3),
    ("Fill", (3, -1, 2), 140, 2),
    ("Rim", (1, 2, 3), 300, 2),
):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.shape, data.size = energy, "DISK", size
    light = bpy.data.objects.new(name, data)
    scene.collection.objects.link(light)
    light.location = location
    light.rotation_euler = (Vector((0, 0, 0.5)) - light.location).to_track_quat('-Z', 'Y').to_euler()
camera = bpy.data.objects.new("Preview camera", bpy.data.cameras.new("Preview camera"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = "ORTHO"
camera.data.ortho_scale = 1.45

def view(angle):
    a = math.radians(angle)
    camera.location = (3 * math.sin(a), -3 * math.cos(a), 1.45)
    camera.rotation_euler = (Vector((0, -0.06, 0.49)) - camera.location).to_track_quat('-Z', 'Y').to_euler()


view(-30)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "goblin-combat.blend"))
if "--video" in args:
    prefix = "idle" if clip == goblin.CLIP else clip
    for f in range(1, scene.frame_end):
        scene.frame_set(f)
        scene.render.filepath = os.path.join(out, f"{prefix}-{f:03d}.png")
        bpy.ops.render.render(write_still=True)
else:
    for angle in (-30, 0, 90, 180):
        view(angle)
        scene.render.filepath = os.path.join(out, f"guard-{angle}.png")
        bpy.ops.render.render(write_still=True)
