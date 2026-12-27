extends Node3D
## Godot P1 slice v2: the Optimist is now driven by the ported SailingSim
## (wind field + sail aerodynamics + hull/heel + wave buoyancy + tack assist).
## Interactive: A/D steer, W/S trim, F auto-trim, G auto-crew, Space tack, C camera.
## Verification: run with `-- --capture` to autopilot a scripted sail and save stills.

const SHOT_DIR := "D:/WorkBuddy/2026-12-21-20-35-42/shots/"
const FIXED_DT := 1.0 / 120.0

# Default sea preset "奥帆好风 4 级": wind 6.8 m/s from 42°, swell 0.5 m, sea state 0.55.
const WIND_SPEED := 6.8
const SWELL_M := 0.5
const SEA_STATE := 0.55

const TARGET_YAW_STBD := 0.803      # 46° -> close reach on starboard tack (AWA ~78°)
const TARGET_YAW_PORT := -2.27      # mirrored close reach on port tack

const SimScript = preload("res://sailing_sim.gd")
var sim = SimScript.new()
var _waves: Array = []
var _wind_speed := WIND_SPEED
var _swell_m := SWELL_M
var _sea_state := SEA_STATE

# Film mode (cinematic capture): --film=<take> [--film-secs=8.5] [--film-still=3.0] [--film-tack=1.5]
# Under `--write-movie out.avi --fixed-fps 60` each frame advances the sim by 1/60 s.
var _film := ""
var _film_secs := 8.0
var _film_t := 0.0
var _film_tack_at := -1.0
var _film_tack_done := false
var _film_still := -1.0
var _film_still_time := 0.0
var _film_cam: Camera3D
var _film_attrs: CameraAttributesPractical
var _film_frame := 0
var _film_anchor_pos := Vector3.ZERO
var _film_anchor_fwd := Vector3(0, 0, 1)
var _film_anchor_right := Vector3(1, 0, 0)
var _t := 0.0
var _frame := 0
var _ocean_mat: ShaderMaterial
var _ocean: MeshInstance3D
var _env: Environment
var _sun: DirectionalLight3D
var _quality := 0
var _quality_names := ["HIGH", "MEDIUM", "LOW"]
var _boat: OpModel
var _cam: Camera3D
var _top_cam: Camera3D
var _helm_cam: Camera3D
var _cine_cam: Camera3D
var _cam_pos := Vector3.ZERO
var _cam_look := Vector3.ZERO
var _cam_mode := 0
var _hud

var _auto_trim := true
var _auto_crew := true
var _tack_latch := false
var _target_yaw := TARGET_YAW_STBD
var _autopilot := true
var _player_idle := 0.0
var _capture := false
var _stage := 0
var _capture_top := false
var _result: Array = []

# Perf benchmark / quality switches: --bench [--scale=0.8] [--no-glow] [--no-shadow] [--no-ocean] [--no-hud]
var _bench := false
var _bench_scale := 1.0
var _opt_no_glow := false
var _opt_no_shadow := false
var _opt_no_ocean := false
var _opt_no_hud := false
var _bench_frame := 0
var _bench_record := false
var _bench_last := 0
var _bench_times: Array[float] = []

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a == "--capture":
			_capture = true
		elif a == "--bench":
			_bench = true
		elif a.begins_with("--scale="):
			_bench_scale = clampf(float(a.split("=")[1]), 0.3, 1.0)
		elif a == "--no-glow":
			_opt_no_glow = true
		elif a == "--no-shadow":
			_opt_no_shadow = true
		elif a == "--no-ocean":
			_opt_no_ocean = true
		elif a == "--no-hud":
			_opt_no_hud = true
		elif a.begins_with("--film="):
			_film = a.split("=")[1]
		elif a.begins_with("--film-secs="):
			_film_secs = float(a.split("=")[1])
		elif a.begins_with("--film-still="):
			_film_still = float(a.split("=")[1])
			_film_still_time = _film_still
		elif a.begins_with("--film-tack="):
			_film_tack_at = float(a.split("=")[1])
		elif a.begins_with("--quality="):
			match a.split("=")[1]:
				"high": _quality = 0
				"medium": _quality = 1
				"low": _quality = 2
	if OS.has_feature("mobile") and _quality == 0:
		_quality = 1
	if _film != "":
		ProjectSettings.set_setting("editor/movie_writer/mjpeg_quality", 0.93)
		_wind_speed = 9.2
		_swell_m = 0.82
		_sea_state = 0.68
		sim.wind_scale = 1.32
		_quality = 0
	if _bench:
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
		Engine.max_fps = 0
		if _bench_scale < 1.0:
			get_viewport().scaling_3d_scale = _bench_scale
	_waves = _build_waves()
	_build_environment()
	_build_ocean()
	_boat = OpModel.new()
	_boat.name = "Optimist"
	add_child(_boat)
	sim.reset_at(1.2, -1.0, TARGET_YAW_STBD, 0.0)
	_build_cameras()
	if _film != "":
		_film_setup()
	if not _opt_no_hud and _film == "":
		_hud = preload("res://hud.gd").new()
		add_child(_hud)
		_hud.set_sim(sim)
	_apply_quality(_quality)
	_sync_boat()

func _apply_quality(level: int) -> void:
	_quality = clampi(level, 0, 2)
	if _env != null:
		_env.glow_enabled = _quality == 0 and not _opt_no_glow
	if _sun != null:
		_sun.shadow_enabled = _quality <= 1 and not _opt_no_shadow
	if _ocean_mat != null:
		_ocean_mat.set_shader_parameter("quality", _quality)
	var scale := 1.0
	if _quality == 2:
		scale = 0.75
	elif _quality == 1 and OS.has_feature("mobile"):
		scale = 0.88
	if _bench and _bench_scale < 1.0:
		scale = _bench_scale
	get_viewport().scaling_3d_scale = scale
	if _hud != null:
		_hud.set_quality(_quality_names[_quality])

func _process(delta: float) -> void:
	if _film != "":
		if _film_still < 0.0:
			_film_step(1.0 / 60.0)
		return
	if _capture:
		_update_capture()
		return
	if _bench:
		_bench_step()
		return
	var steer := 0.0
	var trim := 0.0
	var crew_in := 0.0
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT):
		steer -= 1.0
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT):
		steer += 1.0
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP):
		trim += 1.0
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN):
		trim -= 1.0
	if Input.is_key_pressed(KEY_Q):
		crew_in += 1.0
	if Input.is_key_pressed(KEY_E):
		crew_in -= 1.0
	# Heading-hold autopilot when the player is not steering.
	if absf(steer) > 0.01:
		_autopilot = false
		_player_idle = 0.0
	else:
		_player_idle += delta
		if not _autopilot and _player_idle > 1.2:
			_target_yaw = sim.yaw
			_autopilot = true
	if _autopilot:
		var err := wrapf(_target_yaw - sim.yaw, -PI, PI)
		steer = clampf(-(err * 2.4 + sim.yaw_rate * 1.0), -1.0, 1.0)
	_run_sim(steer, trim, crew_in, _auto_crew)
	_sync_all(delta)

func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		match (event as InputEventKey).keycode:
			KEY_F: _auto_trim = not _auto_trim
			KEY_G: _auto_crew = not _auto_crew
			KEY_C: _cam_mode = (_cam_mode + 1) % 4
			KEY_1: _apply_quality(0)
			KEY_2: _apply_quality(1)
			KEY_3: _apply_quality(2)
			KEY_SPACE:
				if not sim.assist_active:
					_trigger_tack()

func _trigger_tack() -> void:
	# Next step gets tack_req = true; autopilot aims for the mirrored close reach.
	_tack_latch = true
	_target_yaw = TARGET_YAW_PORT if absf(wrapf(sim.yaw - TARGET_YAW_STBD, -PI, PI)) < 1.2 else TARGET_YAW_STBD

func _run_sim(steer: float, trim: float, crew_in: float, manual_crew_hint: float) -> void:
	for i in range(2):
		var tack_req := _tack_latch
		_tack_latch = false
		sim.step(FIXED_DT, steer, trim, crew_in, _auto_trim, _auto_crew, tack_req, _t, _waves)
		_t += FIXED_DT

# ---------------------------------------------------------------- bench mode

func _bench_step() -> void:
	var now := Time.get_ticks_usec()
	if _bench_record:
		_bench_times.append(float(now - _bench_last) / 1000.0)
	_bench_last = now
	_bench_frame += 1
	var err := wrapf(_target_yaw - sim.yaw, -PI, PI)
	var steer := clampf(-(err * 2.4 + sim.yaw_rate * 1.0), -1.0, 1.0)
	_run_sim(steer, 0.0, 0.0, 0.0)
	_sync_all(1.0 / 60.0)
	if _bench_frame == 61:
		_bench_times.clear()
		_bench_record = true
		_bench_last = Time.get_ticks_usec()
	if _bench_frame >= 361:
		_bench_report()
		get_tree().quit()

func _bench_report() -> void:
	var n := _bench_times.size()
	if n == 0:
		return
	var sorted := _bench_times.duplicate()
	sorted.sort()
	var sum := 0.0
	for t in _bench_times:
		sum += t
	var avg := sum / float(n)
	var p50: float = sorted[n / 2]
	var p95: float = sorted[mini(n - 1, int(n * 0.95))]
	var mx: float = sorted[n - 1]
	print("BENCH frames=%d avg=%.2fms fps=%.1f p50=%.2f p95=%.2f max=%.2f cpu_proc=%.2fms scale=%.2f" % [n, avg, 1000.0 / avg, p50, p95, mx, Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0, _bench_scale])

# ---------------------------------------------------------------- capture mode

func _update_capture() -> void:
	_frame += 1
	# Autopilot steers toward the current target heading for the whole run.
	var err := wrapf(_target_yaw - sim.yaw, -PI, PI)
	var steer := clampf(-(err * 2.4 + sim.yaw_rate * 1.0), -1.0, 1.0)
	_run_sim(steer, 0.0, 0.0, 0.0)
	_sync_boat()
	_sync_camera(1.0 / 60.0)
	_update_ocean_uniforms()
	if _hud != null:
		_hud.redraw()
	if _frame >= 268 and _frame % 48 == 0:
		print("dbg f=%d yaw=%.0f hdg=%.0f awa=%.0f boat=%.1f luf=%.2f assist=%s flip=%s bear=%s yr=%.2f roll=%.0f" % [_frame, rad_to_deg(sim.yaw), sim.heading_deg(), sim.awa_deg, sim.speed_kn(), sim.luffing, sim.assist_active, sim.assist_flipped, sim.assist_bearing, sim.yaw_rate, rad_to_deg(sim.roll)])
	if _frame == 250:
		_save("godot_p2_reach_chase.png")
	elif _frame == 256:
		_cam_mode = 1
	elif _frame == 262:
		_save("godot_p2_reach_top.png")
	elif _frame == 268:
		_cam_mode = 0
		_trigger_tack()
	elif _frame == 700:
		_save("godot_p2_tack_chase.png")
		_result.append([_frame, sim.speed_kn(), sim.heading_deg(), sim.awa_deg, sim.boom_deg, sim.assist_active, sim.luffing, sim.roll])
	elif _frame == 706:
		_cam_mode = 1
	elif _frame == 712:
		_save("godot_p2_tack_top.png")
		_result.append([_frame, sim.speed_kn(), sim.heading_deg(), sim.awa_deg, sim.boom_deg, sim.assist_active, sim.luffing, sim.roll])
		_cam_mode = 2
	elif _frame == 720:
		_save("godot_p2_tack_helm.png")
		_cam_mode = 3
	elif _frame == 732:
		_save("godot_p2_cinema.png")
		for r in _result:
			print("sim ", r)
		get_tree().quit()

func _save(file: String) -> void:
	var img := get_viewport().get_texture().get_image()
	img.save_png(SHOT_DIR + file)
	print("captured ", file, " ", img.get_size())

# ---------------------------------------------------------------- sim / visual sync

func _sync_boat() -> void:
	var b := Basis.from_euler(Vector3(sim.wave_pitch, sim.yaw + PI, sim.roll + sim.wave_roll), EULER_ORDER_YXZ)
	_boat.transform = Transform3D(b, Vector3(sim.x, sim.heave + 0.02, sim.z))
	if _ocean != null:
		_ocean.position = Vector3(sim.x, 0.0, sim.z)
	_boat.boom_pivot.rotation.y = sim.boom_signed
	_boat.rudder_pivot.rotation.y = sim.steer_smoothed * 0.46
	_update_ocean_uniforms()

func _sync_all(delta: float) -> void:
	_sync_boat()
	_sync_camera(delta)
	_update_ocean_uniforms()
	if _hud != null:
		_hud.redraw()

func _update_ocean_uniforms() -> void:
	_ocean_mat.set_shader_parameter("sim_time", _t)
	_ocean_mat.set_shader_parameter("boat_pos", Vector3(sim.x, 0.0, sim.z))
	_ocean_mat.set_shader_parameter("boat_yaw", sim.yaw + PI)

# ---------------------------------------------------------------- waves

func _rot(d: Vector2, a: float) -> Vector2:
	return Vector2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a))

func _build_waves() -> Array:
	var swell_prop := Vector2(0.62, 0.78).normalized()
	var wind_flow := Vector2(0.74, -0.67).normalized()
	var swell_amp: float = clampf(_swell_m, 0.05, 2.2) * 0.48
	var wf: float = pow(clampf((_wind_speed - 2.0) / 10.0, 0.02, 1.2), 1.45)
	var wind_amp: float = clampf((0.04 + 0.5 * wf) * (0.52 + _sea_state * 0.55), 0.035, 0.72)
	var raw := [
		[swell_prop, swell_amp, 48.0, 0.0, 0.55],
		[_rot(swell_prop, 0.42), swell_amp * 0.56, 28.5, 1.73, 0.5],
		[wind_flow, wind_amp, 14.5, 0.7, 0.62],
		[_rot(wind_flow, -0.47), wind_amp * 0.55, 8.6, 2.6, 0.62],
		[_rot(wind_flow, 0.9), (0.024 + wind_amp * 0.18) * (0.55 + _sea_state * 0.45), 4.9, 4.1, 0.6],
		[_rot(wind_flow, -1.05), (0.012 + wind_amp * 0.09) * (0.55 + _sea_state * 0.45), 2.7, 5.4, 0.55],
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

# ---------------------------------------------------------------- scene

func _build_environment() -> void:
	var film := _film != ""
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.075, 0.185, 0.345) if film else Color(0.070, 0.240, 0.500)
	sky_mat.sky_horizon_color = Color(0.90, 0.63, 0.41) if film else Color(0.690, 0.800, 0.870)
	sky_mat.sky_curve = 0.055 if film else 0.10
	sky_mat.sky_energy_multiplier = 1.0
	sky_mat.ground_bottom_color = Color(0.015, 0.045, 0.060) if film else Color(0.02, 0.06, 0.08)
	sky_mat.ground_horizon_color = Color(0.82, 0.58, 0.39) if film else Color(0.60, 0.72, 0.81)
	sky_mat.ground_curve = 0.09 if film else 0.08
	sky_mat.sun_angle_max = 6.0 if film else 4.5
	sky_mat.sun_curve = 0.07
	var sky := Sky.new()
	sky.sky_material = sky_mat

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.66 if film else 1.0
	env.ambient_light_sky_contribution = 0.50 if film else 0.62
	env.ambient_light_color = Color(0.62, 0.70, 0.84) if film else Color(0.82, 0.88, 0.95)
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_exposure = 1.14 if film else 1.10
	env.tonemap_white = 4.0
	env.glow_enabled = true
	env.glow_intensity = 0.55 if film else 0.30
	env.glow_strength = 0.95 if film else 0.85
	env.glow_bloom = 0.08 if film else 0.05
	env.glow_hdr_threshold = 0.95 if film else 1.1
	_env = env
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

	var sun := DirectionalLight3D.new()
	sun.name = "Sun"
	if film:
		sun.light_color = Color(1.0, 0.69, 0.41)
		sun.light_energy = 2.15
		sun.rotation_degrees = Vector3(-7.0, 63.5, 0.0)
	else:
		sun.light_color = Color(1.0, 0.94, 0.83)
		sun.light_energy = 1.75
		sun.rotation_degrees = Vector3(-26.0, 104.0, 0.0)
	sun.shadow_enabled = true
	sun.shadow_bias = 0.08
	sun.shadow_normal_bias = 2.6
	sun.directional_shadow_max_distance = 22.0
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	_sun = sun
	add_child(sun)

func _build_ocean_mesh() -> ArrayMesh:
	# Radial LOD grid centred on the boat: ~1 m cells under the hull and
	# coarser rings towards the fogged horizon (24k tris vs 180k uniform).
	var rings := 96
	var segs := 128
	var rmax := 380.0
	var verts := PackedVector3Array()
	var idx := PackedInt32Array()
	verts.append(Vector3.ZERO)
	for i in range(1, rings + 1):
		var rr := rmax * pow(float(i) / float(rings), 2.2)
		for j in range(segs):
			var a := TAU * float(j) / float(segs)
			verts.append(Vector3(cos(a) * rr, 0.0, sin(a) * rr))
	for j in range(segs):
		idx.append(0)
		idx.append(1 + j)
		idx.append(1 + (j + 1) % segs)
	for i in range(1, rings):
		var inner := 1 + (i - 1) * segs
		var outer := 1 + i * segs
		for j in range(segs):
			var j2 := (j + 1) % segs
			idx.append(inner + j)
			idx.append(outer + j)
			idx.append(inner + j2)
			idx.append(inner + j2)
			idx.append(outer + j)
			idx.append(outer + j2)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return m

func _build_ocean() -> void:
	var ocean := MeshInstance3D.new()
	ocean.name = "Ocean"
	ocean.mesh = _build_ocean_mesh()
	ocean.extra_cull_margin = 8.0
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
	if _film != "":
		_ocean_mat.set_shader_parameter("deep_color", Color(0.008, 0.052, 0.076))
		_ocean_mat.set_shader_parameter("shallow_color", Color(0.065, 0.185, 0.205))
		_ocean_mat.set_shader_parameter("scatter_color", Color(0.20, 0.145, 0.065))
		_ocean_mat.set_shader_parameter("zenith_color", Color(0.05, 0.12, 0.25))
		_ocean_mat.set_shader_parameter("horizon_color", Color(0.86, 0.60, 0.40))
		_ocean_mat.set_shader_parameter("sky_mid_color", Color(0.32, 0.31, 0.36))
		_ocean_mat.set_shader_parameter("sun_color", Color(1.0, 0.70, 0.40))
		_ocean_mat.set_shader_parameter("fog_start", 22.0)
		_ocean_mat.set_shader_parameter("fog_end", 135.0)
		_ocean_mat.set_shader_parameter("fog_color", Color(1.0, 0.77, 0.545))
		_ocean_mat.set_shader_parameter("foam_gain", 0.42)
	ocean.material_override = _ocean_mat
	ocean.visible = not _opt_no_ocean
	_ocean = ocean
	add_child(ocean)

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
	_helm_cam = Camera3D.new()
	_helm_cam.name = "Helm"
	_helm_cam.fov = 64.0
	_helm_cam.near = 0.08
	_helm_cam.far = 3000.0
	add_child(_helm_cam)
	_cine_cam = Camera3D.new()
	_cine_cam.name = "Cinema"
	_cine_cam.fov = 34.0
	_cine_cam.near = 0.08
	_cine_cam.far = 3000.0
	add_child(_cine_cam)

func _sync_camera(delta: float) -> void:
	var basis := Basis.from_euler(Vector3(0.0, sim.yaw + PI, 0.0), EULER_ORDER_YXZ)
	var bp := Vector3(sim.x, sim.heave, sim.z)
	var desired := bp + basis * Vector3(2.55, 2.25, 5.55)
	var look := bp + basis * Vector3(0.05, 1.30, -0.55)
	if _cam_mode == 0:
		if _frame == 0:
			_cam_pos = desired
			_cam_look = look
		else:
			var k := 1.0 - exp(-delta * 3.5)
			_cam_pos = _cam_pos.lerp(desired, k)
			_cam_look = _cam_look.lerp(look, k)
		_cam.look_at_from_position(_cam_pos, _cam_look, Vector3.UP)
		_cam.current = true
	elif _cam_mode == 1:
		_top_cam.look_at_from_position(bp + Vector3(0.0, 16.5, 4.5), bp + Vector3(0.0, 0.7, 0.3), Vector3(0, 0, -1))
		_top_cam.current = true
	elif _cam_mode == 2:
		# Helm POV: seated on the windward rail looking forward past the mast.
		var ws: float = -sim.sail_side * 0.40
		var eye := bp + basis * Vector3(ws, 1.06, 0.42)
		var tgt := bp + basis * Vector3(ws * 0.72, 1.18, -7.0)
		_helm_cam.look_at_from_position(eye, tgt, Vector3.UP)
		_helm_cam.current = true
	else:
		# Cinema: low near the water on the leeward quarter for a hero shot.
		var ls: float = sim.sail_side * 3.1
		var ce := bp + basis * Vector3(ls, 0.62, 3.1)
		var ct := bp + basis * Vector3(0.10, 1.05, -0.15)
		_cine_cam.look_at_from_position(ce, ct, Vector3.UP)
		_cine_cam.current = true


# ---------------------------------------------------------------- film mode

func _film_setup() -> void:
	# Let the boat reach steady close-reach speed before recording starts.
	for i in range(8 * 60):
		var err := wrapf(TARGET_YAW_STBD - sim.yaw, -PI, PI)
		var steer := clampf(-(err * 2.4 + sim.yaw_rate * 1.0), -1.0, 1.0)
		_run_sim(steer, 0.0, 0.0, 0.0)
	_t = 0.0
	_update_ocean_uniforms()
	_film_anchor_pos = Vector3(sim.x, sim.heave, sim.z)
	_film_anchor_fwd = Vector3(sin(sim.yaw), 0.0, cos(sim.yaw))
	_film_anchor_right = Vector3(-cos(sim.yaw), 0.0, sin(sim.yaw))
	_film_cam = Camera3D.new()
	_film_cam.name = "FilmCam"
	_film_cam.near = 0.05
	_film_cam.far = 3000.0
	_film_cam.fov = 32.0
	_film_attrs = CameraAttributesPractical.new()
	_film_attrs.dof_blur_far_enabled = false
	_film_attrs.dof_blur_far_distance = 12.0
	_film_attrs.dof_blur_far_transition = 28.0
	_film_attrs.dof_blur_amount = 0.055
	_film_cam.attributes = _film_attrs
	add_child(_film_cam)
	_film_cam.current = true
	_film_apply_static()
	_film_place_camera()
	if _film_still >= 0.0:
		call_deferred("_film_preview")

func _film_apply_static() -> void:
	if _film == "top":
		_film_attrs.dof_blur_far_enabled = false
	elif _film == "helm":
		_film_attrs.dof_blur_far_enabled = false
	elif _film == "hero" or _film == "cinema" or _film == "tack":
		_film_attrs.dof_blur_far_enabled = true
		_film_attrs.dof_blur_far_distance = 11.0
		_film_attrs.dof_blur_far_transition = 26.0
	elif _film == "pass":
		_film_attrs.dof_blur_far_enabled = true
		_film_attrs.dof_blur_far_distance = 20.0
		_film_attrs.dof_blur_far_transition = 40.0

func _film_step(dt: float) -> void:
	_film_t += dt
	if _film_tack_at >= 0.0 and not _film_tack_done and _film_t >= _film_tack_at:
		_film_tack_done = true
		_trigger_tack()
	var err := wrapf(_target_yaw - sim.yaw, -PI, PI)
	var steer := clampf(-(err * 2.4 + sim.yaw_rate * 1.0), -1.0, 1.0)
	_run_sim(steer, 0.0, 0.0, 0.0)
	_sync_boat()
	_update_ocean_uniforms()
	_film_place_camera()
	_film_frame += 1
	if _film_frame >= int(round(_film_secs * 60.0)):
		print("film done ", _film, " frames=", _film_frame)
		get_tree().quit()

func _film_place_camera() -> void:
	var t := _film_t
	var u := clampf(t / maxf(_film_secs, 0.01), 0.0, 1.0)
	var us := u * u * (3.0 - 2.0 * u)
	var fwd := Vector3(sin(sim.yaw), 0.0, cos(sim.yaw))
	var right := Vector3(-cos(sim.yaw), 0.0, sin(sim.yaw))
	var bp := Vector3(sim.x, sim.heave, sim.z)
	var cam_pos := bp
	var look := bp + Vector3.UP * 0.9
	var fov := 32.0
	match _film:
		"hero":
			cam_pos = bp + right * lerpf(-1.2, 1.5, us) + fwd * lerpf(-6.5, -5.3, us) \
				+ Vector3.UP * (0.86 + 0.40 * us + 0.05 * sin(t * 1.7))
			cam_pos.y += sim.heave * 0.35
			look = bp + fwd * 1.15 + Vector3.UP * 0.94
			fov = lerpf(31.0, 27.5, us)
		"pass":
			var base := _film_anchor_pos + _film_anchor_fwd * 8.6 - _film_anchor_right * 3.7
			cam_pos = Vector3(base.x + 0.15 * sin(t * 0.5), 0.72 + 0.13 * sin(t * 0.9) + 0.08 * sin(t * 1.9), base.z)
			look = bp + Vector3.UP * 0.95 + fwd * 0.25
			fov = lerpf(35.0, 30.0, us)
		"tack":
			cam_pos = bp + right * lerpf(1.5, -1.9, us) + fwd * lerpf(-4.9, -4.3, us) \
				+ Vector3.UP * (0.96 + 0.22 * us + 0.04 * sin(t * 1.3))
			cam_pos.y += sim.heave * 0.25
			look = bp + fwd * 0.85 + Vector3.UP * 0.95
			fov = 33.0
		"top":
			var ang := lerpf(-0.32, 0.22, us)
			var elev := deg_to_rad(lerpf(44.0, 52.0, us))
			var dist := lerpf(15.5, 12.5, us)
			var hdir := fwd * (-cos(ang)) + right * sin(ang)
			cam_pos = bp + hdir * (dist * cos(elev)) + Vector3.UP * (0.5 + dist * sin(elev))
			look = bp + fwd * 1.3 + Vector3.UP * 0.30
			fov = 34.0
		"helm":
			var side: float = -sim.sail_side * 0.46
			var lee: float = sim.sail_side * 0.80
			cam_pos = bp - fwd * 0.32 + right * side + Vector3.UP * (1.02 + 0.025 * sin(t * 2.1))
			look = bp + fwd * 5.0 + right * lee * 0.9 + Vector3.UP * (1.05 + 0.08 * sin(t * 1.5 + 0.6))
			fov = 58.0
		"cinema":
			var th := deg_to_rad(lerpf(-56.0, 66.0, us))
			var R := lerpf(5.5, 6.7, us)
			cam_pos = bp + fwd * (-cos(th) * R) + right * (sin(th) * R) \
				+ Vector3.UP * (1.00 + 0.32 * sin(u * PI))
			cam_pos.y += sim.heave * 0.25
			look = bp + fwd * 0.30 + Vector3.UP * 0.92
			fov = lerpf(31.0, 28.0, us)
	_film_cam.fov = fov
	_film_cam.look_at_from_position(cam_pos, look, Vector3.UP)

func _film_preview() -> void:
	# Fast-forward to --film-still seconds, render a few frames, save a PNG.
	var n := int(round(_film_still * 60.0))
	for i in range(n):
		_film_step(1.0 / 60.0)
	_film_still = -2.0
	for i in range(3):
		await get_tree().process_frame
	var img := get_viewport().get_texture().get_image()
	var file: String = "film_%s_%.1f.png" % [_film, _film_still_time]
	img.save_png(SHOT_DIR + file)
	print("film still ", file, " ", img.get_size())
	get_tree().quit()
