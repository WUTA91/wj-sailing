extends SceneTree

func _initialize() -> void:
	var Sim = load("res://sailing_sim.gd")
	var sim = Sim.new()
	sim.reset_at(1.2, -1.0, 0.803, 0.0)
	var dt := 1.0 / 120.0
	var t := 0.0
	var n := int(round(4.1667 / dt))
	for i in range(n):
		sim.step(dt, 0.0, 0.0, 0.0, true, true, false, t, [])
		t += dt
	print("godot t=4.167 kn=%.2f hdg=%.1f awa=%.1f boom=%.1f roll=%.1f tws=%.2f twd=%.1f" % [sim.speed_kn(), sim.heading_deg(), sim.awa_deg, sim.boom_deg, rad_to_deg(sim.roll), sim.tws, sim.twd])
	quit()
