extends RefCounted
class_name SailingSim
## Optimist sailing physics, ported 1:1 from the web build's physics.ts +
## environment.ts (WindField). World convention is the web one: forward is
## (sin yaw, cos yaw) in XZ, +Z = south, -Z = north. The Godot boat visual
## rotates by yaw + PI because the model's bow points down -Z locally.

const RHO_AIR := 1.225
const G := 9.81

# ---- Optimist spec (specs.ts)
const MASS := 84.0
const DRAG_LIN := 8.0
const DRAG_QUAD := 27.0
const LAT_LIN := 210.0
const LAT_QUAD := 140.0
const RUDDER_DRAG := 0.3
const TURN_POWER := 2.0
const YAW_DAMP := 2.8
const ROLL_INERTIA := 32.0
const ROLL_DAMP := 30.0
const RIGHTING := 62.0
const CREW_RIGHTING := 520.0
const SAIL_CE := 1.95
const WINDAGE := 0.36
const MAX_BOOM := 1.4
const HEEL_LIMIT := 0.6
const SAIL_AREA := 3.5
const LENGTH := 2.36
const BEAM := 1.13

# ---- default sea preset "奥帆好风 4 级"
const WIND_SPEED := 6.8
const WIND_FROM := 42.0
const SWELL_M := 0.5
const SEA_STATE := 0.55
const GUSTINESS := 0.78
const SHIFTINESS := 0.72

var wind_scale := 1.0  # scene wind multiplier (film mode uses a fresher breeze)

var x := 0.0
var z := 0.0
var yaw := 0.0
var vx := 0.0
var vz := 0.0
var yaw_rate := 0.0
var roll := 0.0
var roll_rate := 0.0
var wave_roll := 0.0
var wave_pitch := 0.0
var heave := 0.0
var rudder_angle := 0.0
var steer_smoothed := 0.0
var boom_signed := 0.0
var boom_mag := 0.0
var sail_side := 1.0
var luffing := 0.0
var crew_pos := 1.0
var crew_side := 1.0
var crew_effort := 0.5
var assist_active := false
var assist_timer := 0.0
var assist_dir := 1.0
var assist_start_side := 1.0
var assist_flipped := false
var assist_bearing := false

# diagnostics
var tws := 0.0
var twd := WIND_FROM
var aws := 0.0
var awa_deg := 0.0
var apparent_rel_deg := 0.0
var alpha_deg := 0.0
var boom_deg := 0.0
var target_boom_deg := 0.0
var lift := 0.0
var drag_f := 0.0
var forward_force := 0.0
var lateral_force := 0.0
var leeway := 0.0
var stw := 0.0
var sog := 0.0
var in_irons := false
var in_gust := false

var _manual_boom := 0.6
var _manual_crew := 0.6
var _was_auto_trim := true
var _was_auto_crew := true
var _last_fs := -0.1

func _init() -> void:
	reset_at(0.0, 0.0, 1.5, 0.0)

func reset_at(px: float, pz: float, pyaw: float, speed_fwd := 0.0) -> void:
	x = px
	z = pz
	yaw = wrapf(pyaw, -PI, PI)
	var fx := sin(yaw)
	var fz := cos(yaw)
	vx = fx * speed_fwd
	vz = fz * speed_fwd
	yaw_rate = 0.0
	roll = 0.0
	roll_rate = 0.0
	wave_roll = 0.0
	wave_pitch = 0.0
	heave = 0.0
	rudder_angle = 0.0
	steer_smoothed = 0.0
	sail_side = 1.0
	boom_mag = MAX_BOOM * 0.62
	boom_signed = sail_side * boom_mag
	luffing = 0.0
	crew_side = sail_side
	crew_pos = crew_side
	crew_effort = 0.65
	assist_active = false
	assist_timer = 0.0
	assist_dir = 1.0
	assist_start_side = 1.0
	assist_flipped = false
	assist_bearing = false
	_manual_boom = boom_mag
	_manual_crew = 0.65
	_was_auto_trim = true
	_was_auto_crew = true
	_last_fs = -0.1

func heading_deg() -> float:
	return fposmod(180.0 - rad_to_deg(yaw), 360.0)

func speed_kn() -> float:
	return sog * 1.943844

## Flat-plate sail aerodynamics: [cl, cd].
func _sail_coefficients(alpha_rad: float) -> Array:
	var a := rad_to_deg(alpha_rad)
	var aa := absf(a)
	var sgn := 1.0 if a >= 0.0 else -1.0
	var rad := clampf(aa, 0.0, 180.0) * PI / 180.0
	var sin2 := pow(sin(rad), 2.0)
	var cl := 0.0
	var cd := 0.06 + 0.12 * sin2
	if aa <= 20.0:
		cl = (0.06 + (aa / 20.0) * (1.12 - 0.06)) * sgn
	elif aa <= 55.0:
		var t := (aa - 20.0) / 35.0
		cl = (1.12 - 0.58 * t) * sgn
	elif aa <= 92.0:
		var t := (aa - 55.0) / 37.0
		cl = 0.54 * cos((t * PI) / 2.0) * sgn
	else:
		var t := clampf((aa - 92.0) / 60.0, 0.0, 1.0)
		cl = -0.16 * sin(t * PI) * sgn
	cd += 0.085 * cl * cl
	if aa > 24.0:
		cd += 0.68 * pow(clampf((aa - 24.0) / 58.0, 0.0, 1.32), 1.2) * sin2
	return [cl, cd]

## WindField.sample from environment.ts (temporal + travelling gust cells).
func _wind_at(px: float, pz: float, t: float) -> Dictionary:
	var shift := SHIFTINESS * (6.4 * sin(t * 0.113 + 1.7) + 3.1 * sin(t * 0.307 + 0.4) + 1.7 * sin(t * 0.773 + 2.2))
	var base_r := deg_to_rad(WIND_FROM)
	var mean_fx := -sin(base_r)
	var mean_fz := cos(base_r)
	var along := px * mean_fx + pz * mean_fz
	var across := -px * mean_fz + pz * mean_fx
	var local_shift := 1.5 * sin(across * 0.006 + t * 0.05) + 0.7 * sin(along * 0.013 - across * 0.008 - t * 0.13)
	var from_deg := fposmod(WIND_FROM + shift + local_shift, 360.0)
	var fr := deg_to_rad(from_deg)
	var flow_x := -sin(fr)
	var flow_z := cos(fr)

	var g1 := sin(t * 0.191 + 0.8)
	var g2 := sin(t * 0.433 + 2.1)
	var g3 := sin(t * 0.971 + 0.37)
	var g4 := sin(t * 0.071 - 0.4)
	var temporal := 0.62 * (0.55 * g1 + 0.28 * g2 + 0.17 * g3) + 0.46 * g4
	var ws_base: float = WIND_SPEED * wind_scale
	var cell_speed: float = minf(8.5, maxf(1.6, 0.62 * ws_base))
	var k1 := 0.055
	var k2 := 0.118
	var cell_a := sin(k1 * along - k1 * cell_speed * t + 0.9 + 0.35 * sin(across * 0.021 + t * 0.07))
	var cell_b := sin(k2 * along - k2 * cell_speed * 1.12 * t + 2.4 + 0.3 * sin(across * 0.043 - t * 0.11))
	var cells := 0.62 * cell_a + 0.38 * cell_b
	var raw_g := 0.62 * temporal + 0.55 * cells
	var g := tanh(raw_g * 1.22)
	var ratio: float = minf(1.48, maxf(0.5, 1.0 + GUSTINESS * (0.25 * g + 0.105 * maxf(0.0, g) * g)))
	return {
		"speed": maxf(0.2, ws_base * ratio),
		"from_deg": from_deg,
		"flow_x": flow_x,
		"flow_z": flow_z,
		"gust": ratio,
	}

func _wave_height(waves: Array, wx: float, wz: float, t: float) -> float:
	var h := 0.0
	for w in waves:
		var d: Vector2 = w.dir
		var theta: float = w.k * (d.x * wx + d.y * wz) - w.omega * t + w.phase
		h += w.amp * cos(theta)
	return h

static func _move_toward(cur: float, target: float, max_delta: float) -> float:
	if absf(target - cur) <= max_delta:
		return target
	return cur + sign(target - cur) * max_delta

static func _smoothstep(a: float, b: float, v: float) -> float:
	var t := clampf((v - a) / (b - a), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

## Advance one physics step. steering: -1 port .. +1 starboard.
func step(dt: float, steer: float, trim: float, crew_in: float, auto_trim: bool, auto_crew: bool, tack_req: bool, t: float, waves: Array) -> void:
	var wind := _wind_at(x, z, t)
	var true_speed: float = wind.speed
	tws = true_speed
	twd = wind.from_deg
	in_gust = float(wind.gust) > 1.07
	var flow_x: float = float(wind.flow_x) * true_speed
	var flow_z: float = float(wind.flow_z) * true_speed

	var fx := sin(yaw)
	var fz := cos(yaw)
	var sx := -fz
	var sz := fx
	var u := vx * fx + vz * fz
	var v := vx * sx + vz * sz

	var awx := flow_x - vx
	var awz := flow_z - vz
	var aws_v := sqrt(awx * awx + awz * awz) + 0.0001
	aws = aws_v
	var ff := (awx * fx + awz * fz) / aws_v
	var fs := (awx * sx + awz * sz) / aws_v
	var q := 0.5 * RHO_AIR * SAIL_AREA * aws_v * aws_v
	var awa_abs := atan2(absf(fs), -ff)
	awa_deg = rad_to_deg(awa_abs)

	# ---- tack / gybe assist
	if tack_req and not assist_active:
		var side0: float = sign(fs) if absf(fs) > 0.06 else sign(_last_fs if _last_fs != 0.0 else 1.0)
		assist_active = true
		assist_timer = 0.0
		assist_start_side = side0
		assist_dir = -side0
		assist_flipped = false
		assist_bearing = false
	var steer_cmd := clampf(steer, -1.0, 1.0)
	var assist_authority := 1.0
	var assist_damp := 1.0
	if assist_active:
		assist_timer += dt
		var side_now: float = sign(fs) if absf(fs) > 0.045 else assist_start_side
		if side_now != assist_start_side:
			assist_flipped = true
		if not assist_flipped:
			steer_cmd = assist_dir * 0.95
			assist_authority = 1.85
			assist_damp = 0.55
		elif not assist_bearing:
			steer_cmd = -assist_dir * 0.95
			assist_authority = 1.5
			assist_damp = 0.9
			if assist_timer > 0.4 and absf(yaw_rate) < 0.12:
				assist_bearing = true
		else:
			# Phase 3: bear away onto a healthy reach; near the eye of the wind
			# put the helm hard over and scull so a slow boat cannot park in irons.
			if awa_abs < 0.6:
				steer_cmd = assist_dir * 1.0
				assist_authority = 1.9
				assist_damp = 0.72
			else:
				steer_cmd = assist_dir * 0.55
				assist_authority = 1.0
				assist_damp = 1.0
			if assist_timer > 0.6 and awa_abs > 0.78:
				assist_active = false
		if assist_timer > 8.4:
			assist_active = false
	if absf(fs) > 0.04:
		_last_fs = fs

	steer_smoothed = _move_toward(steer_smoothed, steer_cmd, dt * (3.2 if absf(steer_cmd) > absf(steer_smoothed) else 4.2))
	rudder_angle = -steer_smoothed * 0.56

	# ---- sheet & sail side
	if auto_trim and not _was_auto_trim:
		_manual_boom = boom_mag
	if not auto_trim and _was_auto_trim:
		_manual_boom = boom_mag
	if auto_crew and not _was_auto_crew:
		_manual_crew = crew_effort
	if not auto_crew and _was_auto_crew:
		_manual_crew = crew_effort
	_was_auto_trim = auto_trim
	_was_auto_crew = auto_crew

	var side_wanted := sail_side
	if fs > 0.08:
		side_wanted = 1.0
	elif fs < -0.08:
		side_wanted = -1.0
	if assist_active and sign(fs) != assist_start_side and absf(fs) > 0.03:
		side_wanted = sign(fs)
	sail_side = side_wanted

	var alpha_opt := deg_to_rad(20.0 + 5.0 * _smoothstep(0.7, 1.9, awa_abs))
	var raw_opt := awa_abs - alpha_opt
	var auto_boom := clampf(raw_opt, 0.06, MAX_BOOM)
	if awa_abs < 0.64:
		var t_ease := _smoothstep(0.26, 0.64, awa_abs)
		auto_boom = lerpf(MAX_BOOM * 0.92, maxf(auto_boom, 0.06), t_ease)
	var target_boom_mag := 0.0
	if auto_trim:
		target_boom_mag = auto_boom
		_manual_boom = target_boom_mag
	else:
		_manual_boom = clampf(_manual_boom - clampf(trim, -1.0, 1.0) * 0.95 * dt, 0.035, MAX_BOOM)
		target_boom_mag = _manual_boom
	var target_signed := sail_side * target_boom_mag
	var boom_rate := 0.0
	if sign(target_signed) != sign(boom_signed) and absf(boom_signed) > 0.02:
		boom_rate = 2.15
	elif absf(target_signed) > absf(boom_signed):
		boom_rate = 1.45
	else:
		boom_rate = 0.95
	boom_signed = _move_toward(boom_signed, target_signed, boom_rate * dt)
	boom_mag = absf(boom_signed)
	boom_deg = rad_to_deg(boom_signed)
	target_boom_deg = rad_to_deg(target_signed)

	# ---- sail aerodynamics
	var side_correct: bool = sign(boom_signed) == sign(fs) or absf(fs) < 0.045
	var alpha := awa_abs - absf(boom_signed)
	alpha_deg = rad_to_deg(alpha)
	var coeff := _sail_coefficients(alpha)
	var cl: float = coeff[0]
	var cd: float = coeff[1]
	var heel_abs := absf(roll)
	var heel_loss := pow(maxf(0.22, cos(minf(heel_abs, 1.2))), 1.25)
	var spill := maxf(0.3, 1.0 - 0.62 * _smoothstep(0.16, 0.62, heel_abs))
	var side_quality := 1.0 if side_correct else 0.13
	lift = q * cl * heel_loss * spill * side_quality
	drag_f = q * maxf(0.03, cd) * (0.82 + 0.18 * heel_loss) * side_quality * (1.0 if side_correct else 1.6)

	var flow_dir_x := awx / aws_v
	var flow_dir_z := awz / aws_v
	var lift_f := absf(fs)
	var lift_s: float = -sign(fs if fs != 0.0 else 1.0) * ff
	if not side_correct:
		lift_f = 0.25 * ff
		lift_s = 0.25 * fs
	var force_f: float = lift * lift_f + drag_f * ff
	var force_s: float = lift * lift_s + drag_f * fs
	var windage_q: float = 0.5 * RHO_AIR * WINDAGE * aws_v * aws_v
	force_f += windage_q * flow_dir_x * fx + windage_q * flow_dir_z * fz
	force_s += windage_q * flow_dir_x * sx + windage_q * flow_dir_z * sz
	forward_force = force_f

	# ---- heel dynamics
	var lateral: float = lift * lift_s + drag_f * fs
	lateral_force = lateral
	var heel_moment: float = -lateral * SAIL_CE * cos(clampf(roll, -1.1, 1.1))
	var crew_side_wanted: float = -sign(lateral) if absf(lateral) > 4.0 else crew_side
	crew_side = crew_side_wanted
	crew_pos = _move_toward(crew_pos, crew_side_wanted, dt * 2.35)
	if auto_crew:
		var raw_heel := q * 0.86 * SAIL_CE
		var hike_power := clampf((raw_heel / maxf(15.0, RIGHTING + CREW_RIGHTING * 0.35) - 0.12) / 0.68, 0.0, 1.0)
		crew_effort = lerpf(crew_effort, clampf(0.24 + 0.76 * hike_power, 0.24, 1.0), 1.0 - exp(-dt * 2.8))
		_manual_crew = crew_effort
	else:
		_manual_crew = clampf(_manual_crew + clampf(crew_in, -1.0, 1.0) * 1.15 * dt, 0.0, 1.0)
		crew_effort = lerpf(crew_effort, _manual_crew, 1.0 - exp(-dt * 5.0))
	var high_side: float = sign(roll) if roll != 0.0 else 1.0
	var crew_alignment: float = 0.42 + 0.58 * clampf((crew_pos * high_side + 1.0) * 0.5, 0.0, 1.0)
	var righting_moment: float = (RIGHTING + CREW_RIGHTING * crew_effort * crew_alignment) * sin(roll) + RIGHTING * 0.55 * sin(roll) * absf(sin(roll))
	var extra_roll_accel := 0.0
	var wave_surge_f := 0.0
	var wave_sway_s := 0.0

	# ---- waves: four-point buoyancy sampling
	if waves.size() > 0:
		var half_l := LENGTH * 0.42
		var half_b := BEAM * 0.42
		var h_fl := _wave_height(waves, x + fx * half_l - sx * half_b, z + fz * half_l - sz * half_b, t)
		var h_fr := _wave_height(waves, x + fx * half_l + sx * half_b, z + fz * half_l + sz * half_b, t)
		var h_bl := _wave_height(waves, x - fx * half_l - sx * half_b, z - fz * half_l - sz * half_b, t)
		var h_br := _wave_height(waves, x - fx * half_l + sx * half_b, z - fz * half_l + sz * half_b, t)
		var front := (h_fl + h_fr) * 0.5
		var back := (h_bl + h_br) * 0.5
		var star := (h_fr + h_br) * 0.5
		var port := (h_fl + h_bl) * 0.5
		var mean_heave := (h_fl + h_fr + h_bl + h_br) * 0.25
		var crest_heave := maxf(maxf(h_fl, h_fr), maxf(h_bl, h_br))
		var target_heave := mean_heave * 0.86 + crest_heave * 0.14
		var target_pitch := atan2(front - back, LENGTH * 0.84)
		var target_wroll := atan2(star - port, BEAM * 0.84)
		var kh := 1.0 - exp(-dt * (10.5 if target_heave > heave else 5.6))
		heave = lerpf(heave, target_heave, kh)
		var ka := 1.0 - exp(-dt * 6.6)
		wave_pitch = lerpf(wave_pitch, target_pitch, ka)
		wave_roll = lerpf(wave_roll, target_wroll, ka)
		var slope_along := (front - back) / (LENGTH * 0.84)
		var slope_across := (star - port) / (BEAM * 0.84)
		wave_surge_f = slope_along * MASS * G * 0.085
		wave_sway_s = slope_across * MASS * G * 0.10
		extra_roll_accel = slope_across * 0.55
	else:
		var kw := 1.0 - exp(-dt * 4.0)
		heave = lerpf(heave, 0.0, kw)
		wave_pitch = lerpf(wave_pitch, 0.0, kw)
		wave_roll = lerpf(wave_roll, 0.0, kw)

	var over_heel := maxf(0.0, absf(roll) - HEEL_LIMIT)
	var soft_cap: float = -sign(roll if roll != 0.0 else 1.0) * over_heel * 42.0
	var roll_accel: float = (heel_moment - righting_moment + soft_cap) / ROLL_INERTIA - (ROLL_DAMP / ROLL_INERTIA) * roll_rate + extra_roll_accel
	roll_rate += roll_accel * dt
	roll += roll_rate * dt
	var max_roll := HEEL_LIMIT + 0.18
	if absf(roll) > max_roll:
		roll = sign(roll) * max_roll
		roll_rate *= 0.35

	# ---- hull hydrodynamics
	var rudder_drag: float = RUDDER_DRAG * absf(rudder_angle) * u * absf(u) * 6.5
	var hull_fwd := -(DRAG_LIN * u + DRAG_QUAD * u * absf(u)) - rudder_drag + wave_surge_f
	var board_flow := clampf(absf(u) / 1.15, 0.16, 1.0)
	var hull_lat: float = -((LAT_LIN * board_flow + 10.0) * v + LAT_QUAD * v * absf(v)) + wave_sway_s
	hull_fwd -= absf(v) * 4.5 * clampf(absf(u) * 0.3, 0.0, 1.0)

	var total_f := force_f + hull_fwd
	var total_s: float = force_s + hull_lat
	var accel_f := total_f / MASS
	var accel_s: float = total_s / MASS
	vx += (accel_f * fx + accel_s * sx) * dt
	vz += (accel_f * fz + accel_s * sz) * dt
	var sp2 := vx * vx + vz * vz
	if sp2 > 625.0:
		var ratio := 25.0 / sqrt(sp2)
		vx *= ratio
		vz *= ratio

	# ---- yaw dynamics
	var speed_auth: float = clampf(0.38 + 0.62 * clampf(absf(u) / 2.2, 0.0, 1.1), 0.38, 1.08) * assist_authority
	var yaw_accel: float = (rudder_angle / 0.56) * TURN_POWER * speed_auth - YAW_DAMP * assist_damp * yaw_rate
	yaw_rate += yaw_accel * dt
	yaw_rate *= 1.0 - 0.18 * dt
	yaw += yaw_rate * dt
	yaw = wrapf(yaw, -PI, PI)

	x += vx * dt
	z += vz * dt

	# ---- diagnostics
	var luf := clampf(maxf(0.85 if not side_correct else 0.0, maxf(clampf(1.0 - alpha / 0.13, 0.0, 1.0) * (1.0 if awa_abs > 0.55 else 0.7), (0.55 - awa_abs) * 1.3 if awa_abs < 0.55 else 0.0)), 0.0, 1.0)
	luffing = lerpf(luffing, luf, 1.0 - exp(-dt * 10.0))
	apparent_rel_deg = rad_to_deg(atan2(-fs, ff))
	leeway = v
	stw = sqrt(vx * vx + vz * vz)
	sog = stw
	in_irons = awa_abs < 0.5 or (u < 0.25 and aws_v > 2.0 and awa_abs < 0.7)
