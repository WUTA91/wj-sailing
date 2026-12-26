extends CanvasLayer
## HUD for the Godot slice: wind card (top-left), speed card (bottom-left),
## class chip (top-right) and a small status chip (tacking / manual trim).

var _sim
var _board
var _quality := "HIGH"

class Board extends Control:
	var sim
	var quality := "HIGH"
	func _draw() -> void:
		if sim == null:
			return
		var font: Font = ThemeDB.fallback_font
		var vp := size
		var ink := Color(0.93, 0.97, 0.99, 0.95)
		var dim := Color(0.72, 0.84, 0.90, 0.80)
		var cyan := Color(0.42, 0.85, 1.0, 0.95)

		var card := StyleBoxFlat.new()
		card.bg_color = Color(0.02, 0.07, 0.10, 0.50)
		card.set_corner_radius_all(16)
		card.set_border_width_all(1)
		card.border_color = Color(1, 1, 1, 0.10)

		# ---------- wind card (top-left)
		draw_style_box(card, Rect2(28, 26, 178, 212))
		draw_string(font, Vector2(48, 58), "WIND", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, dim)
		var c := Vector2(117, 138)
		var r := 56.0
		draw_arc(c, r, 0.0, TAU, 72, Color(1, 1, 1, 0.26), 2.0, true)
		draw_arc(c, r - 9.0, 0.0, TAU, 72, Color(1, 1, 1, 0.09), 1.0, true)
		for i in 12:
			var a := TAU * float(i) / 12.0
			var l := 9.0 if i % 3 == 0 else 4.0
			var d := Vector2(sin(a), -cos(a))
			draw_line(c + d * (r - l), c + d * r, Color(1, 1, 1, 0.55), 2.0, true)
		draw_string(font, Vector2(c.x - 4, c.y - r + 24), "N", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, dim)
		var wa := deg_to_rad(sim.twd)
		var wd := Vector2(sin(wa), -cos(wa))
		var tail := c + wd * (r - 15.0)
		var head := c - wd * 10.0
		draw_line(tail, head, cyan, 4.0, true)
		var perp := Vector2(-wd.y, wd.x)
		draw_colored_polygon(PackedVector2Array([head + wd * 14.0, head + perp * 8.0, head - perp * 8.0]), cyan)
		draw_circle(c, 4.0, Color(1, 1, 1, 0.92))
		# boom / sail marker: little white tick along the boom azimuth
		var bl := deg_to_rad(sim.yaw + sim.boom_signed)
		var bd := Vector2(sin(bl), cos(bl))
		draw_line(c, c + bd * (r - 16.0), Color(1, 0.86, 0.55, 0.95), 3.0, true)
		draw_string(font, Vector2(46, 218), "TWS %.1f m/s  ·  from %03d" % [sim.tws, int(round(sim.twd))], HORIZONTAL_ALIGNMENT_LEFT, -1, 11, dim)

		# ---------- class chip (top-right)
		var chip_w := 240.0
		var chip := StyleBoxFlat.new()
		chip.bg_color = Color(0.02, 0.07, 0.10, 0.42)
		chip.set_corner_radius_all(15)
		chip.set_border_width_all(1)
		chip.border_color = Color(1, 1, 1, 0.08)
		draw_style_box(chip, Rect2(vp.x - chip_w - 28, 26, chip_w, 46))
		draw_string(font, Vector2(vp.x - chip_w - 4, 55), "OPTIMIST  ·  3.5 m²", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, ink)

		# ---------- speed card (bottom-left)
		var sp_y := vp.y - 126.0
		draw_style_box(card, Rect2(28, sp_y, 240, 98))
		draw_string(font, Vector2(48, sp_y + 30), "BOAT SPEED", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, dim)
		var spd := "%.1f" % sim.speed_kn()
		draw_string(font, Vector2(46, sp_y + 82), spd, HORIZONTAL_ALIGNMENT_LEFT, -1, 46, ink)
		draw_string(font, Vector2(50 + font.get_string_size(spd, HORIZONTAL_ALIGNMENT_LEFT, -1, 46).x, sp_y + 82), "kn", HORIZONTAL_ALIGNMENT_LEFT, -1, 18, dim)
		draw_string(font, Vector2(150, sp_y + 56), "HDG %03d°" % int(round(sim.heading_deg())), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, dim)
		draw_string(font, Vector2(150, sp_y + 80), "AWA %d°  BOOM %d°" % [int(round(sim.awa_deg)), int(round(sim.boom_deg))], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, dim)

		# ---------- status pill (bottom-centre)
		var status := ""
		var status_col := Color(0.42, 0.85, 1.0, 0.95)
		if sim.assist_active:
			status = "TACKING"
			status_col = Color(1.0, 0.80, 0.35, 0.98)
		elif sim.in_irons:
			status = "IN IRONS"
			status_col = Color(1.0, 0.45, 0.40, 0.98)
		elif sim.luffing > 0.55:
			status = "LUFFING"
			status_col = Color(1.0, 0.80, 0.35, 0.98)
		elif sim.in_gust:
			status = "GUST"
			status_col = Color(0.55, 1.0, 0.75, 0.95)
		if status != "":
			var tw := font.get_string_size(status, HORIZONTAL_ALIGNMENT_LEFT, -1, 15).x
			var pw := tw + 44.0
			var pill := StyleBoxFlat.new()
			pill.bg_color = Color(0.02, 0.07, 0.10, 0.58)
			pill.set_corner_radius_all(18)
			pill.set_border_width_all(1)
			pill.border_color = Color(status_col.r, status_col.g, status_col.b, 0.55)
			draw_style_box(pill, Rect2(vp.x * 0.5 - pw * 0.5, vp.y - 68, pw, 34))
			draw_string(font, Vector2(vp.x * 0.5 - tw * 0.5, vp.y - 45), status, HORIZONTAL_ALIGNMENT_LEFT, -1, 15, status_col)

		# ---------- key hints + footer note
		draw_string(font, Vector2(vp.x - 520, vp.y - 30), "A/D STEER · W/S TRIM · SPACE TACK · C CAM · F/G AUTO · 1/2/3 QUALITY [%s]" % quality, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Color(0.88, 0.95, 0.99, 0.72))

func set_sim(sim) -> void:
	_sim = sim
	if _board != null:
		_board.sim = sim
		_board.queue_redraw()

func set_quality(label: String) -> void:
	_quality = label
	if _board != null:
		_board.quality = label
		_board.queue_redraw()

func _ready() -> void:
	_board = Board.new()
	_board.sim = _sim
	_board.quality = _quality
	_board.set_anchors_preset(Control.PRESET_FULL_RECT)
	_board.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_board.sim = _sim
	add_child(_board)

func redraw() -> void:
	if _board != null:
		_board.queue_redraw()
