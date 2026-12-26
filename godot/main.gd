extends Node3D
## Godot P1 slice: ocean + sky + parametric Optimist, ported wave field & boat
## from the web prototype. Captures chase + tactical (top-down) screenshots
## after a fixed warm-up so the look can be reviewed from a terminal run.

const SHOT_DIR := "D:/WorkBuddy/2026-12-21-20-35-42/shots/"
const WARMUP_FRAMES := 88
const CAPTURE_GAP := 8

# Default "奥帆好风 4 级": wind 6.8 m/s, swell 0.5 m, sea state 0.55 (environment.ts).
const WIND_SPEED := 6.8
const SWELL_M := 0.5
const SEA_STATE := 0.55

const HEADING := 0.70
const SPEED := 2.6

var _frame := 0
var _t := 0.0
var _waves: Array = []
var _ocean_mat: ShaderMaterial
var _boat: OpModel
var _cam: Camera3D
var _cam_pos := Vector3.ZERO
var _cam_look := Vector3.ZERO
var _stage := 0
var _top_cam: Camera3D

func _ready() -> void:
	_waves = _build_waves()
	_build_environment()
	_build_ocean()
	_boat = OpModel.new()
	_boat.name = "Optimist"
	add_child(_boat)
	_build_cameras()
	add_child(preload("res://hud.gd").new())

func _process(delta: float) -> void:
	var dt := 1.0 / 60.0
	_t += dt
	_update_boat()
	_ocean_mat.set_shader_parameter("sim_time", _t)
	_ocean_mat.set_shader_parameter("boat_pos", _boat.position)
	_ocean_mat.set_shader_parameter("boat_yaw", HEADING)
	_update_chase_camera(delta)
	_frame += 1
	if _frame == WARMUP_FRAMES:
		_capture("godot_p1_chase.png")
	elif _frame == WARMUP_FRAMES + CAPTURE_GAP:
		_top_cam.current = true
	elif _frame == WARMUP_FRAMES + CAPTURE_GAP + 3:
		_capture("godot_p1_top.png")
		get_tree().quit()

func _capture(file: String) -> void:
	var img := get_viewport().get_texture().get_image()
	img.save_png(SHOT_DIR + file)
	print("captured ", file, " ", img.get_size())

# ---------------------------------------------------------------- waves

func _rot(d: Vector2, a: float) -> Vector2:
	return Vector2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a))

func _build_waves() -> Array:
	var swell_prop := Vector2(0.62, 0.78).normalized()
	var wind_flow := Vector2(0.74, -0.67).normalized()
	var swell_amp: float = clampf(SWELL_M, 0.05, 2.2) * 0.48
	var wf: float = pow(clampf((WIND_SPEED - 2.0) / 10.0, 0.02, 1.2), 1.45)
	var wind_amp: float = clampf((0.04 + 0.5 * wf) * (0.52 + SEA_STATE * 0.55), 0.035, 0.72)
	# [dir, amplitude, length, phase, chop]
	var raw := [
		[swell_prop, swell_amp, 48.0, 0.0, 0.55],
		[_rot(swell_prop, 0.42), swell_amp * 0.56, 28.5, 1.73, 0.5],
		[wind_flow, wind_amp, 14.5, 0.7, 0.62],
		[_rot(wind_flow, -0.47), wind_amp * 0.55, 8.6, 2.6, 0.62],
		[_rot(wind_flow, 0.9), (0.024 + wind_amp * 0.18) * (0.55 + SEA_STATE * 0.45), 4.9, 4.1, 0.6],
		[_rot(wind_flow, -1.05), (0.012 + wind_amp * 0.09) * (0.55 + SEA_STATE * 0.45), 2.7, 5.4, 0.55],
	]
	var out: Array = []
	for w in raw:
		var k: float = TAU / float(w[2])
		out.append({
			"dir": w[0],
			"amp": w[1],
			"k": k,
			"omega": sqrt(9.81 * k) * 0.92,
			"phase": w[3],
			"chop": w[4],
		})
	return out

func _height_at(x: float, z: float, t: float) -> float:
	var h := 0.0
	for w in _waves:
		var d: Vector2 = w.dir
		var theta: float = w.k * (d.x * x + d.y * z) - w.omega * t + w.phase
		h += w.amp * cos(theta)
	return h

# ---------------------------------------------------------------- scene

func _build_environment() -> void:
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.070, 0.240, 0.500)
	sky_mat.sky_horizon_color = Color(0.690, 0.800, 0.870)
	sky_mat.sky_curve = 0.10
	sky_mat.sky_energy_multiplier = 1.0
	sky_mat.ground_bottom_color = Color(0.02, 0.06, 0.08)
	sky_mat.ground_horizon_color = Color(0.60, 0.72, 0.81)
	sky_mat.ground_curve = 0.08
	sky_mat.sun_angle_max = 4.5
	sky_mat.sun_curve = 0.07
	var sky := Sky.new()
	sky.sky_material = sky_mat

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 1.0
	env.ambient_light_sky_contribution = 0.62
	env.ambient_light_color = Color(0.82, 0.88, 0.95)
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_exposure = 1.10
	env.tonemap_white = 4.0
	env.glow_enabled = true
	env.glow_intensity = 0.30
	env.glow_strength = 0.85
	env.glow_bloom = 0.05
	env.glow_hdr_threshold = 1.1
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

	var sun := DirectionalLight3D.new()
	sun.name = "Sun"
	sun.light_color = Color(1.0, 0.94, 0.83)
	sun.light_energy = 1.75
	sun.rotation_degrees = Vector3(-26.0, 104.0, 0.0)
	sun.shadow_enabled = true
	sun.shadow_bias = 0.04
	sun.directional_shadow_max_distance = 22.0
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	add_child(sun)

func _build_ocean() -> void:
	var plane := PlaneMesh.new()
	plane.size = Vector2(760.0, 760.0)
	plane.subdivide_width = 300
	plane.subdivide_depth = 300
	var ocean := MeshInstance3D.new()
	ocean.name = "Ocean"
	ocean.mesh = plane
	_ocean_mat = ShaderMaterial.new()
	_ocean_mat.shader = load("res://ocean.gdshader")
	var wa := PackedVector4Array()
	var wb := PackedVector4Array()
	for w in _waves:
		wa.append(Vector4(w.dir.x, w.dir.y, w.amp, w.chop))
		wb.append(Vector4(w.k, w.omega, w.phase, 0.0))
	_ocean_mat.set_shader_parameter("waves_a", wa)
	_ocean_mat.set_shader_parameter("waves_b", wb)
	var sun: DirectionalLight3D = get_node("Sun")
	_ocean_mat.set_shader_parameter("sun_dir", sun.global_transform.basis.z.normalized())
	_ocean_mat.set_shader_parameter("sim_time", 0.0)
	ocean.material_override = _ocean_mat
	add_child(ocean)

func _fwd() -> Vector3:
	return Vector3(-sin(HEADING), 0.0, -cos(HEADING))

func _update_boat() -> void:
	var pos := _fwd() * (SPEED * _t)
	var right := Vector3(cos(HEADING), 0.0, -sin(HEADING))
	var bow := _height_at(pos.x + _fwd().x * 1.05, pos.z + _fwd().z * 1.05, _t)
	var stern := _height_at(pos.x - _fwd().x * 1.05, pos.z - _fwd().z * 1.05, _t)
	var star := _height_at(pos.x + right.x * 0.5, pos.z + right.z * 0.5, _t)
	var port := _height_at(pos.x - right.x * 0.5, pos.z - right.z * 0.5, _t)
	var y := (bow + stern + star + port) * 0.25
	var pitch := atan2(bow - stern, 2.1) * 0.85
	var roll := atan2(star - port, 1.0) * 0.75 - 0.06  # crew to windward
	_boat.transform = Transform3D(Basis.from_euler(Vector3(pitch, HEADING, roll), EULER_ORDER_YXZ), Vector3(pos.x, y + 0.02, pos.z))

func _build_cameras() -> void:
	_cam = Camera3D.new()
	_cam.name = "Chase"
	_cam.fov = 42.0
	_cam.near = 0.08
	_cam.far = 3000.0
	add_child(_cam)
	_cam.current = true
	_top_cam = Camera3D.new()
	_top_cam.name = "Tactical"
	_top_cam.fov = 40.0
	_top_cam.near = 0.1
	_top_cam.far = 3000.0
	add_child(_top_cam)
	_top_cam.look_at_from_position(Vector3(0.0, 17.0, 4.2), Vector3(0.0, 0.6, 0.6), Vector3(0, 0, -1))

func _update_chase_camera(delta: float) -> void:
	var b := _boat.position
	var basis := Basis(Vector3.UP, HEADING)
	var desired := b + basis * Vector3(2.55, 2.25, 5.55)
	var look := b + basis * Vector3(0.05, 1.30, -0.55)
	if _frame == 0:
		_cam_pos = desired
		_cam_look = look
	else:
		var k := 1.0 - exp(-delta * 3.5)
		_cam_pos = _cam_pos.lerp(desired, k)
		_cam_look = _cam_look.lerp(look, k)
	_cam.look_at_from_position(_cam_pos, _cam_look, Vector3.UP)
	# Keep the tactical camera riding above the boat.
	_top_cam.look_at_from_position(b + Vector3(0.0, 16.5, 4.5), b + Vector3(0.0, 0.7, 0.3), Vector3(0, 0, -1))
