extends CanvasLayer
## Minimal HUD overlay for the slice: wind card (top-left), speed card
## (bottom-left) and class chip (top-right). Drawn with CanvasItem primitives.

class Board extends Control:
	func _draw() -> void:
		var font: Font = ThemeDB.fallback_font
		var vp := size
		var ink := Color(0.93, 0.97, 0.99, 0.95)
		var dim := Color(0.72, 0.84, 0.90, 0.80)
		var cyan := Color(0.42, 0.85, 1.0, 0.95)

		# ---------- wind card (top-left)
		var card := StyleBoxFlat.new()
		card.bg_color = Color(0.02, 0.07, 0.10, 0.50)
		card.set_corner_radius_all(16)
		card.set_border_width_all(1)
		card.border_color = Color(1, 1, 1, 0.10)
		draw_style_box(card, Rect2(28, 26, 178, 206))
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
		# Wind from 42 deg: arrow flowing from the upwind rim toward the centre.
		var wa := deg_to_rad(42.0)
		var wd := Vector2(sin(wa), -cos(wa))
		var tail := c + wd * (r - 15.0)
		var head := c - wd * 10.0
		draw_line(tail, head, cyan, 4.0, true)
		var perp := Vector2(-wd.y, wd.x)
		draw_colored_polygon(PackedVector2Array([head + wd * 14.0, head + perp * 8.0, head - perp * 8.0]), cyan)
		draw_circle(c, 4.0, Color(1, 1, 1, 0.92))
		draw_string(font, Vector2(48, 214), "TWS 6.8 m/s  ·  from 042", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, dim)

		# ---------- class chip (top-right)
		var chip_w := 236.0
		var chip := StyleBoxFlat.new()
		chip.bg_color = Color(0.02, 0.07, 0.10, 0.42)
		chip.set_corner_radius_all(15)
		chip.set_border_width_all(1)
		chip.border_color = Color(1, 1, 1, 0.08)
		draw_style_box(chip, Rect2(vp.x - chip_w - 28, 26, chip_w, 46))
		draw_string(font, Vector2(vp.x - chip_w - 4, 55), "OPTIMIST  ·  3.5 m²", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, ink)

		# ---------- speed card (bottom-left)
		var sp_y := vp.y - 122.0
		draw_style_box(card, Rect2(28, sp_y, 212, 94))
		draw_string(font, Vector2(48, sp_y + 30), "BOAT SPEED", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, dim)
		draw_string(font, Vector2(46, sp_y + 80), "3.6", HORIZONTAL_ALIGNMENT_LEFT, -1, 46, ink)
		draw_string(font, Vector2(142, sp_y + 80), "kn", HORIZONTAL_ALIGNMENT_LEFT, -1, 18, dim)
		draw_string(font, Vector2(140, sp_y + 54), "HDG 040°", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, dim)

		# ---------- footer note (bottom-right)
		draw_string(font, Vector2(vp.x - 286, vp.y - 34), "GODOT 4.5 · VULKAN · P1 SLICE", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Color(0.82, 0.92, 0.96, 0.55))

func _ready() -> void:
	var board := Board.new()
	board.set_anchors_preset(Control.PRESET_FULL_RECT)
	board.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(board)
	board.queue_redraw()
