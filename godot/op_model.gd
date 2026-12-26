class_name OpModel
extends Node3D
## Parametric Optimist dinghy, ported from the web build's BoatModel.ts:
## pram hull loft (beam keys / freeboard / 2.6-power round section), full open
## cockpit, red buoyancy bags, blue hiking straps, wooden foils and the IODA
## sprit rig (mast 0.385 m aft of the bow, boom 0.265 m above deck, luff 1.73,
## foot 2.08, peak 2.554 m above the boom and 0.93 m aft of the mast).

const L := 2.36
const B := 1.13
const BEAM_KEYS := [[0.0, 0.62], [0.04, 0.68], [0.14, 0.82], [0.36, 0.95], [0.62, 1.0], [0.84, 0.975], [1.0, 0.91]]
const FREE_BOW := 0.35
const FREE_MID := 0.265
const FREE_STERN := 0.24
const DRAFT := 0.11
const SEC_POW := 2.6
const S0 := 0.205
const S1 := 0.972
const SIDE_DECK := 0.085
const SOLE_Y := 0.105
const MAST_Z := -0.795
const MAST_H := 2.0
const BOOM_H := 0.265
const LUFF := 1.73
const FOOT := 2.08
const PEAK_Y := 2.554
const PEAK_Z := 0.93

var boom_pivot := Node3D.new()
var rudder_pivot := Node3D.new()

var _hull_mat: StandardMaterial3D
var _deck_mat: StandardMaterial3D
var _alu: StandardMaterial3D
var _wood: StandardMaterial3D
var _dark: StandardMaterial3D
var _red: StandardMaterial3D
var _blue: StandardMaterial3D
var _steel: StandardMaterial3D

func _ready() -> void:
	_hull_mat = _mat(Color(0.945, 0.952, 0.938), 0.30)
	_deck_mat = _mat(Color(0.900, 0.912, 0.892), 0.55)
	_alu = _mat(Color(0.78, 0.81, 0.83), 0.30, 0.80)
	_wood = _mat(Color(0.78, 0.64, 0.43), 0.50, 0.0)
	_dark = _mat(Color(0.10, 0.12, 0.14), 0.60, 0.05)
	_red = _mat(Color(0.84, 0.19, 0.15), 0.42, 0.0)
	_blue = _mat(Color(0.12, 0.31, 0.62), 0.70, 0.0)
	_steel = _mat(Color(0.54, 0.58, 0.61), 0.32, 0.80)
	_build_hull()
	_build_deck()
	_build_fittings()
	_build_rig()
	_build_rudder()
	_build_sailor()

# ---------------------------------------------------------------- helpers

func _mat(c: Color, rough: float, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	m.metallic = metal
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	return m

func _sample_keys(keys: Array, s: float) -> float:
	s = clampf(s, 0.0, 1.0)
	if s <= float(keys[0][0]):
		return float(keys[0][1])
	var last: Array = keys[keys.size() - 1]
	if s >= float(last[0]):
		return float(last[1])
	var i := 0
	while i < keys.size() - 2 and s > float(keys[i + 1][0]):
		i += 1
	var p0: Array = keys[maxi(0, i - 1)]
	var p1: Array = keys[i]
	var p2: Array = keys[i + 1]
	var p3: Array = keys[mini(keys.size() - 1, i + 2)]
	var t: float = (s - float(p1[0])) / maxf(0.000001, float(p2[0]) - float(p1[0]))
	var t2 := t * t
	var t3 := t2 * t
	var m1: float = ((float(p2[1]) - float(p0[1])) / maxf(0.000001, float(p2[0]) - float(p0[0]))) * (float(p2[0]) - float(p1[0]))
	var m2: float = ((float(p3[1]) - float(p1[1])) / maxf(0.000001, float(p3[0]) - float(p1[0]))) * (float(p2[0]) - float(p1[0]))
	return (2.0 * t3 - 3.0 * t2 + 1.0) * float(p1[1]) + (t3 - 2.0 * t2 + t) * m1 + (-2.0 * t3 + 3.0 * t2) * float(p2[1]) + (t3 - t2) * m2

func _half_beam(s: float) -> float:
	return B * 0.5 * _sample_keys(BEAM_KEYS, s) + 0.0001

func y_deck(s: float) -> float:
	return FREE_MID + (FREE_BOW - FREE_MID) * pow(1.0 - s, 2.0) + (FREE_STERN - FREE_MID) * pow(s, 2.4)

func _keel_y(s: float) -> float:
	var wave: float = sin(PI * clampf(s, 0.0, 1.0))
	return -DRAFT * (0.5 + 0.5 * pow(maxf(wave, 0.0), 0.55))

func _z_at(s: float) -> float:
	return -L * 0.5 + s * L

func _section_point(s: float, t: float) -> Vector3:
	var at: float = absf(t)
	var b := _half_beam(s)
	var yt := y_deck(s)
	var yb := _keel_y(s)
	var yf: float = 1.0 - pow(1.0 - at, SEC_POW)
	return Vector3(b * t, yb + (yt - yb) * yf, _z_at(s))

func _cockpit_inner(s: float) -> float:
	var b := _half_beam(s)
	return maxf(b * 0.34, b - SIDE_DECK)

func _add_tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, hint: Vector3, uv_a := Vector2.ZERO, uv_b := Vector2.ZERO, uv_c := Vector2.ZERO) -> void:
	var n := (b - a).cross(c - a)
	if n.length() < 1e-9:
		return
	n = n.normalized()
	if n.dot(hint) < 0.0:
		var tmp := b
		b = c
		c = tmp
		n = -n
		var uv_tmp := uv_b
		uv_b = uv_c
		uv_c = uv_tmp
	st.set_normal(n)
	st.set_uv(uv_a)
	st.add_vertex(a)
	st.set_normal(n)
	st.set_uv(uv_b)
	st.add_vertex(b)
	st.set_normal(n)
	st.set_uv(uv_c)
	st.add_vertex(c)

func _add_quad(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, hint: Vector3) -> void:
	# a-b-c-d in order around the quad.
	_add_tri(st, a, b, c, hint)
	_add_tri(st, a, c, d, hint)

func _cylinder_between(a: Vector3, b: Vector3, radius: float, mat: Material, parent: Node3D, segs := 14) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = radius
	cyl.bottom_radius = radius
	cyl.height = a.distance_to(b)
	cyl.radial_segments = segs
	mi.mesh = cyl
	mi.material_override = mat
	var mid := (a + b) * 0.5
	var up := (b - a).normalized()
	var side := up.cross(Vector3.FORWARD)
	if side.length() < 0.001:
		side = Vector3.RIGHT
	side = side.normalized()
	var fwd := side.cross(up).normalized()
	mi.transform = Transform3D(Basis(side, up, fwd), mid)
	parent.add_child(mi)
	return mi

func _box(size: Vector3, pos: Vector3, mat: Material, parent: Node3D) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi

# ---------------------------------------------------------------- hull

func _build_hull() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var seg := 30
	var across := 13
	for i in range(seg + 1):
		var s := float(i) / float(seg)
		for j in range(across):
			var t := -1.0 + 2.0 * float(j) / float(across - 1)
			st.set_uv(Vector2(float(j) / float(across - 1), s))
			st.add_vertex(_section_point(s, t))
	for i in range(seg):
		for j in range(across - 1):
			var a := i * across + j
			var b := a + 1
			var c := a + across
			var d := c + 1
			st.add_index(a); st.add_index(c); st.add_index(b)
			st.add_index(b); st.add_index(c); st.add_index(d)
	# Bow (pram) and transom caps.
	for front in [true, false]:
		var s := 0.0 if front else 1.0
		var rim := []
		var cen := Vector3.ZERO
		for j in range(across):
			var p := _section_point(s, -1.0 + 2.0 * float(j) / float(across - 1))
			rim.append(p)
			cen += p
		cen /= float(across)
		st.set_uv(Vector2(0.5, 0.5))
		st.add_vertex(cen)
		var cen_idx := (seg + 1) * across + (0 if front else 1)
		for j in range(across - 1):
			if front:
				st.add_index(cen_idx); st.add_index(rim_vert_index(seg, across, j + 1)); st.add_index(rim_vert_index(seg, across, j))
			else:
				st.add_index(cen_idx); st.add_index(rim_vert_index(seg, across, j)); st.add_index(rim_vert_index(seg, across, j + 1))
	st.generate_normals()
	var mi := MeshInstance3D.new()
	mi.name = "Hull"
	mi.mesh = st.commit()
	mi.material_override = _hull_mat
	add_child(mi)

func rim_vert_index(seg: int, across: int, j: int, front := true) -> int:
	return (0 if front else seg) * across + j

# ---------------------------------------------------------------- deck & cockpit

func _build_deck() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var up := Vector3.UP
	var nj := 10
	# Full foredeck (0..S0) and narrow aft deck (S1..1).
	for span in [[0.0, S0, 8], [S1, 1.0, 3]]:
		var sa: float = span[0]
		var sb: float = span[1]
		var steps: int = span[2]
		for i in range(steps):
			var s_a: float = lerpf(sa, sb, float(i) / steps)
			var s_b: float = lerpf(sa, sb, float(i + 1) / steps)
			for j in range(nj):
				var f_a := -1.0 + 2.0 * float(j) / nj
				var f_b := -1.0 + 2.0 * float(j + 1) / nj
				var a := _deck_pt(s_a, f_a)
				var b := _deck_pt(s_a, f_b)
				var c := _deck_pt(s_b, f_a)
				var d := _deck_pt(s_b, f_b)
				_add_quad(st, a, b, c, d, up)
	# Side decks along the cockpit.
	var side_steps := 12
	for side in [-1.0, 1.0]:
		for i in range(side_steps):
			var s_a: float = lerpf(S0, S1, float(i) / side_steps)
			var s_b: float = lerpf(S0, S1, float(i + 1) / side_steps)
			var oa := Vector3(side * (_half_beam(s_a) - 0.004), y_deck(s_a) + 0.008, _z_at(s_a))
			var ia := Vector3(side * _cockpit_inner(s_a), y_deck(s_a) - 0.002, _z_at(s_a))
			var ob := Vector3(side * (_half_beam(s_b) - 0.004), y_deck(s_b) + 0.008, _z_at(s_b))
			var ib := Vector3(side * _cockpit_inner(s_b), y_deck(s_b) - 0.002, _z_at(s_b))
			_add_quad(st, ia, oa, ib, ob, up)
	# Cockpit side walls.
	for side in [-1.0, 1.0]:
		for i in range(side_steps):
			var s_a: float = lerpf(S0, S1, float(i) / side_steps)
			var s_b: float = lerpf(S0, S1, float(i + 1) / side_steps)
			var ta := Vector3(side * _cockpit_inner(s_a), y_deck(s_a) - 0.01, _z_at(s_a))
			var tb := Vector3(side * _cockpit_inner(s_b), y_deck(s_b) - 0.01, _z_at(s_b))
			var ba := Vector3(side * _cockpit_inner(s_a) * 0.84, SOLE_Y, _z_at(s_a))
			var bb := Vector3(side * _cockpit_inner(s_b) * 0.84, SOLE_Y, _z_at(s_b))
			_add_quad(st, ta, ba, tb, bb, Vector3(-side, 0.2, 0.0))
	# Forward and aft bulkheads.
	for pair in [[S0, 1.0, Vector3(0, 0, 1)], [S1, -1.0, Vector3(0, 0, -1)]]:
		var s: float = pair[0]
		var dir: float = pair[1]
		var hint: Vector3 = pair[2]
		var wt := _cockpit_inner(s) * 0.96
		var wb := _cockpit_inner(s) * 0.84
		var z := _z_at(s)
		var yt := y_deck(s) - 0.01
		_add_quad(st, Vector3(-wt, yt, z), Vector3(wt, yt, z), Vector3(wb, SOLE_Y, z), Vector3(-wb, SOLE_Y, z), hint)
	# Cockpit sole.
	for i in range(side_steps):
		var s_a: float = lerpf(S0, S1, float(i) / side_steps)
		var s_b: float = lerpf(S0, S1, float(i + 1) / side_steps)
		var wa := _cockpit_inner(s_a) * 0.84
		var wb2 := _cockpit_inner(s_b) * 0.84
		_add_quad(st, Vector3(-wa, SOLE_Y, _z_at(s_a)), Vector3(wa, SOLE_Y, _z_at(s_a)), Vector3(wb2, SOLE_Y, _z_at(s_b)), Vector3(-wb2, SOLE_Y, _z_at(s_b)), up)
	var mi := MeshInstance3D.new()
	mi.name = "Deck"
	mi.mesh = st.commit()
	var inner := _mat(Color(0.86, 0.875, 0.86), 0.62)
	mi.material_override = inner
	add_child(mi)
	# Moulded white mast thwart on the foredeck.
	var sm: float = (MAST_Z + L * 0.5) / L
	_box(Vector3(0.34, 0.085, 0.2), Vector3(0.0, y_deck(sm) + 0.018, MAST_Z), _deck_mat, self)

func _deck_pt(s: float, f: float) -> Vector3:
	return Vector3(_half_beam(s) * f, y_deck(s) + 0.004 + 0.02 * (1.0 - f * f), _z_at(s))

# ---------------------------------------------------------------- fittings

func _build_fittings() -> void:
	var bag_y := SOLE_Y + 0.088
	# Red buoyancy bags: two side bags in the forward half + stern bag.
	for sx in [-0.335, 0.335]:
		_bag(Vector3(0.19, 0.15, 0.56), Vector3(sx, bag_y, -0.28), Vector3.ZERO)
		for dz in [-0.15, 0.15]:
			_box(Vector3(0.196, 0.162, 0.036), Vector3(sx, bag_y, -0.28 + dz), _dark, self)
	_bag(Vector3(0.56, 0.155, 0.22), Vector3(0.0, bag_y, 0.85), Vector3.ZERO)
	for dx in [-0.165, 0.165]:
		_box(Vector3(0.036, 0.167, 0.232), Vector3(dx, bag_y, 0.85), _dark, self)
	# Small white GRP box forward of the stern bag.
	_box(Vector3(0.24, 0.115, 0.16), Vector3(-0.19, SOLE_Y + 0.062, 0.655), _deck_mat, self)
	# Blue hiking straps.
	for sx in [-0.155, 0.155]:
		_box(Vector3(0.026, 0.012, 0.70), Vector3(sx, SOLE_Y + 0.045, 0.49), _blue, self)
		for zz in [0.14, 0.84]:
			_box(Vector3(0.055, 0.014, 0.05), Vector3(sx, SOLE_Y + 0.008, zz), _dark, self)
	# Daggerboard case, head and blade.
	var trunk_z := -0.12
	_box(Vector3(0.16, 0.21, 0.46), Vector3(0.0, SOLE_Y + 0.1, trunk_z), _hull_mat, self)
	_box(Vector3(0.032, 0.012, 0.34), Vector3(0.0, SOLE_Y + 0.211, trunk_z + 0.01), _dark, self)
	_box(Vector3(0.026, 0.115, 0.30), Vector3(0.0, SOLE_Y + 0.263, trunk_z + 0.012), _wood, self)
	_box(Vector3(0.14, 0.022, 0.022), Vector3(0.0, SOLE_Y + 0.332, trunk_z + 0.012), _wood, self)
	_box(Vector3(0.03, 0.72, 0.36), Vector3(0.0, -0.26, trunk_z + 0.03), _wood, self)
	# Mainsheet ratchet block on the floor.
	var bz := 0.42
	_box(Vector3(0.1, 0.012, 0.16), Vector3(0.0, SOLE_Y + 0.006, bz), _dark, self)
	var blk := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.05
	cyl.bottom_radius = 0.056
	cyl.height = 0.05
	cyl.radial_segments = 18
	blk.mesh = cyl
	blk.material_override = _steel
	blk.position = Vector3(0.0, SOLE_Y + 0.05, bz)
	add_child(blk)

func _bag(size: Vector3, pos: Vector3, rot: Vector3) -> void:
	var mi := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.5
	sm.height = 1.0
	sm.radial_segments = 20
	sm.rings = 10
	mi.mesh = sm
	mi.material_override = _red
	mi.scale = size * 1.08
	mi.position = pos
	mi.rotation = rot
	# Soften the sphere into a pillow by squaring it off slightly via scale only.
	add_child(mi)

# ---------------------------------------------------------------- rig

func _build_rig() -> void:
	var sm: float = (MAST_Z + L * 0.5) / L
	var deck_at_mast := y_deck(sm)
	var mast_base := 0.02
	var mast_top := deck_at_mast + MAST_H
	# Uniform 45 mm aluminium mast.
	_cylinder_between(Vector3(0, mast_base, MAST_Z), Vector3(0, mast_top, MAST_Z), 0.0225, _alu, self, 18)
	# White mast collar on deck.
	var collar := MeshInstance3D.new()
	var cc := CylinderMesh.new()
	cc.top_radius = 0.05
	cc.bottom_radius = 0.058
	cc.height = 0.06
	cc.radial_segments = 18
	collar.mesh = cc
	collar.material_override = _deck_mat
	collar.position = Vector3(0.0, deck_at_mast + 0.035, MAST_Z)
	add_child(collar)
	# Masthead wind indicator (orange arrow on a short stalk).
	_cylinder_between(Vector3(0, mast_top, MAST_Z), Vector3(0, mast_top + 0.12, MAST_Z), 0.003, _alu, self, 6)
	var vane_mat := _mat(Color(1.0, 0.42, 0.12), 0.45)
	_box(Vector3(0.005, 0.032, 0.075), Vector3(0.0, mast_top + 0.125, MAST_Z + 0.05), vane_mat, self)
	var vane_tip := MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 0.013
	cone.height = 0.085
	cone.radial_segments = 8
	vane_tip.mesh = cone
	vane_tip.material_override = vane_mat
	vane_tip.rotation_degrees = Vector3(-90, 0, 0)
	vane_tip.position = Vector3(0.0, mast_top + 0.125, MAST_Z - 0.045)
	add_child(vane_tip)
	# Blue mast measurement bands near the head.
	var band_mat := _mat(Color(0.11, 0.31, 0.62), 0.5)
	for off in [0.61, 0.645]:
		var band := MeshInstance3D.new()
		var bc := CylinderMesh.new()
		bc.top_radius = 0.0234
		bc.bottom_radius = 0.0234
		bc.height = 0.012
		bc.radial_segments = 18
		band.mesh = bc
		band.material_override = band_mat
		band.position = Vector3(0.0, mast_top - off, MAST_Z)
		add_child(band)

	# Boom pivot at the gooseneck.
	boom_pivot.name = "BoomPivot"
	boom_pivot.position = Vector3(0.0, deck_at_mast + BOOM_H, MAST_Z)
	add_child(boom_pivot)
	var boom_len := FOOT + 0.02
	_cylinder_between(Vector3(0, -0.028, 0.015), Vector3(0, -0.028, boom_len + 0.015), 0.019, _alu, boom_pivot, 16)
	_box(Vector3(0.08, 0.095, 0.078), Vector3(0.0, -0.012, 0.0), _dark, boom_pivot)  # jaws
	_box(Vector3(0.03, 0.06, 0.03), Vector3(0.0, -0.075, FOOT * 0.54), _dark, boom_pivot)  # block hanger
	# Sprit: heel on the mast 0.665 m above the boom, through the peak loop.
	var base := Vector3(0.03, 0.665, -0.045)
	var peak_local := Vector3(0.0, 0.008 + PEAK_Y, PEAK_Z)
	var dir := (peak_local - base).normalized()
	var tip := peak_local + dir * 0.17
	_cylinder_between(base, tip, 0.0138, _alu, boom_pivot, 14)
	# Black rubber sleeve near the mast.
	var sleeve_a := base + dir * 0.11
	var sleeve_b := base + dir * 0.28
	_cylinder_between(sleeve_a, sleeve_b, 0.0168, _dark, boom_pivot, 14)
	# Sprit eye on the mast.
	var eye := MeshInstance3D.new()
	var tor := TorusMesh.new()
	tor.inner_radius = 0.021
	tor.outer_radius = 0.032
	eye.mesh = tor
	eye.material_override = _steel
	eye.position = Vector3(0.0, deck_at_mast + BOOM_H + 0.665, MAST_Z - 0.052)
	eye.rotation_degrees = Vector3(90, 0, 0)
	add_child(eye)
	_build_sail()

func _build_sail() -> void:
	var nu := 16
	var nv := 10
	# Boom-local sail corners (tack, throat at the masthead, peak, clew).
	var tack := Vector3(0.04, 0.008, 0.045)
	var throat := Vector3(0.04, 0.008 + LUFF, 0.045)
	var clew := Vector3(0.04, 0.008, FOOT)
	var peak := Vector3(0.0, 0.008 + PEAK_Y, PEAK_Z)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for iu in range(nu + 1):
		var u := float(iu) / float(nu)
		var l := tack.lerp(throat, u)
		var r := clew.lerp(peak, u)
		var chord := (r - l).length()
		for iv in range(nv + 1):
			var v := float(iv) / float(nv)
			var p := l.lerp(r, v)
			p.x += 0.10 * chord * sin(PI * pow(v, 0.92)) * (1.0 - 0.14 * u)
			st.set_uv(Vector2(v, 1.0 - u))
			st.add_vertex(p)
	for iu in range(nu):
		for iv in range(nv):
			var a := iu * (nv + 1) + iv
			var b := a + 1
			var c := a + nv + 1
			var d := c + 1
			st.add_index(a); st.add_index(c); st.add_index(b)
			st.add_index(b); st.add_index(c); st.add_index(d)
	st.generate_normals()
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = load("res://textures/sail_optimist.png")
	mat.albedo_color = Color(1, 1, 1)
	mat.roughness = 0.88
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mat.emission_enabled = true
	mat.emission = Color(1.0, 1.0, 1.0)
	mat.emission_texture = mat.albedo_texture
	mat.emission_energy_multiplier = 0.22
	var mi := MeshInstance3D.new()
	mi.name = "Sail"
	mi.mesh = st.commit()
	mi.material_override = mat
	boom_pivot.add_child(mi)

# ---------------------------------------------------------------- rudder & sailor

func _build_rudder() -> void:
	var stern_y := y_deck(1.0)
	var pivot := rudder_pivot
	pivot.name = "Rudder"
	pivot.position = Vector3(0.0, stern_y + 0.025, L * 0.5 - 0.008)
	add_child(pivot)
	_box(Vector3(0.024, 0.62, 0.21), Vector3(0.0, -0.265, 0.085), _wood, pivot)
	_box(Vector3(0.066, 0.27, 0.1), Vector3(0.0, 0.005, 0.012), _deck_mat, pivot)
	# Aluminium tiller reaching forward over the stern bag.
	_cylinder_between(Vector3(0, 0.10, 0.0), Vector3(0, 0.22, -0.62), 0.016, _alu, pivot, 10)
	_cylinder_between(Vector3(0, 0.22, -0.62), Vector3(0, 0.255, -0.98), 0.016, _alu, pivot, 10)
	_cylinder_between(Vector3(0, 0.25, -0.93), Vector3(0, 0.255, -0.98), 0.022, _dark, pivot, 10)

func _build_sailor() -> void:
	# Minimal seated sailor on the port rail, hiking out slightly.
	var sailor := Node3D.new()
	sailor.name = "Sailor"
	var sx := -0.26
	var sz := 0.26
	var sy := y_deck((sz + L * 0.5) / L) + 0.03
	sailor.position = Vector3(sx, sy, sz)
	sailor.rotation_degrees = Vector3(0, 0, -10)
	add_child(sailor)
	var wetsuit := _mat(Color(0.055, 0.08, 0.10), 0.75)
	var skin := _mat(Color(0.80, 0.58, 0.42), 0.7)
	var pfd := _mat(Color(1.0, 0.36, 0.12), 0.6)
	var cap := _mat(Color(0.92, 0.89, 0.84), 0.8)
	# Torso (leaning back a little), pelvis, legs.
	var torso := MeshInstance3D.new()
	var tc := CapsuleMesh.new()
	tc.radius = 0.155
	tc.height = 0.62
	torso.mesh = tc
	torso.material_override = wetsuit
	torso.position = Vector3(0.0, 0.34, 0.0)
	torso.rotation_degrees = Vector3(12, 0, 0)
	sailor.add_child(torso)
	var vest := MeshInstance3D.new()
	var vc := CapsuleMesh.new()
	vc.radius = 0.168
	vc.height = 0.30
	vest.mesh = vc
	vest.material_override = pfd
	vest.position = Vector3(0.0, 0.40, -0.01)
	sailor.add_child(vest)
	for side in [-1.0, 1.0]:
		_cylinder_between(Vector3(side * 0.09, 0.12, 0.05), Vector3(side * 0.10, 0.02, -0.42), 0.075, wetsuit, sailor, 10)
		_cylinder_between(Vector3(side * 0.16, 0.50, -0.02), Vector3(side * 0.145, 0.37, -0.30), 0.052, wetsuit, sailor, 10)
		_cylinder_between(Vector3(side * 0.145, 0.37, -0.30), Vector3(side * 0.12, 0.33, -0.52), 0.045, skin, sailor, 10)
	var head := MeshInstance3D.new()
	var hs := SphereMesh.new()
	hs.radius = 0.108
	hs.height = 0.22
	hs.radial_segments = 18
	hs.rings = 10
	head.mesh = hs
	head.material_override = skin
	head.position = Vector3(0.0, 0.74, -0.03)
	sailor.add_child(head)
	var hat := MeshInstance3D.new()
	var hc := SphereMesh.new()
	hc.radius = 0.116
	hc.height = 0.16
	hc.radial_segments = 18
	hc.rings = 8
	hat.mesh = hc
	hat.material_override = cap
	hat.position = Vector3(0.0, 0.80, -0.02)
	sailor.add_child(hat)
