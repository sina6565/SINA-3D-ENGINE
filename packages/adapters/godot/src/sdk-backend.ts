/**
 * Godot backend for the unified @sina/engine SDK (ADR-0002). Translates a SceneDef into a complete,
 * editor-openable Godot 4.8 project: scene.json (the SceneDef itself) + one generic, original GDScript
 * runtime (sina_runtime.gd) that builds nodes from it. Scenes are validated against the godot capability
 * manifest first; any error diagnostic aborts generation (honest rejection).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { planSceneFromPrompt, planSceneWithLlm, validateScene, type Diagnostic, type PromptPlan, type SceneDef, type SceneLlm } from "@sina/engine";
import { renderArena3dProjectGodot } from "./arena3d.js";
import { runGodotHeadless, type GodotRunOptions, type GodotRunResult } from "./index.js";

export class SdkSceneRejected extends Error {
  constructor(readonly diagnostics: Diagnostic[]) {
    super("scene rejected by godot backend: " + diagnostics.filter((d) => d.severity === "error").map((d) => d.message).join("; "));
  }
}

export const SDK_PASS_MARKER = "SINA_AUTOTEST_PASS genre=sdk";
export const SDK_FAIL_MARKER = "SINA_AUTOTEST_FAIL genre=sdk";

export const SDK_RUNTIME_SCRIPT = String.raw`extends Node3D
# SINA generic runtime for @sina/engine SceneDef (scene.json). Original code, Godot 4.7+.
const GRAVITY := 22.0
var scene: Dictionary = {}
var autotest := false
var shot_path := ""
var frames := 0
var score := 0
var total := 0
var hp := 3
var time_left := -1.0
var ai_jump := false
var kill_y := -1e9
var win_score := 0
var invuln := 0.0
var state := "play"
var hits_taken := 0
var nodes: Dictionary = {}
var player: CharacterBody3D
var player_speed := 6.0
var player_jump := 0.0
var player_prefix := "move"
var vehicle: Dictionary = {}
var veh_speed := 0.0
var cam: Camera3D
var cam_target: Node3D
var cam_offset := Vector3(0, 5.5, 8)
var collects: Array = []
var anims: Array = []
var sfx: Dictionary = {}
var damagers: Array = []
var enemies: Array = []
var solids: Array = []
var wall_boxes: Array = []
var ai_path: Array = []
var ai_path_frame := -999
var ai_target := -1
var huds: Array = []
var hud_msg: Label
var targets: Array = []
var weapon: Dictionary = {}
var fire_cd := 0.0
var ai_dir := Vector3.ZERO
var ai_last_score := 0
var ai_progress_frame := 0

func _v3(a, d := Vector3.ZERO) -> Vector3:
	return Vector3(a[0], a[1], a[2]) if a is Array and a.size() == 3 else d

func _col(a) -> Color:
	return Color(a[0], a[1], a[2])

func _ready() -> void:
	var f := FileAccess.open("res://scene.json", FileAccess.READ)
	scene = JSON.parse_string(f.get_as_text())
	autotest = OS.get_cmdline_user_args().has("--sina-autotest")
	shot_path = OS.get_environment("SINA_SHOT")
	var rules: Dictionary = scene.get("rules", {})
	hp = int(rules.get("startHealth", 3))
	time_left = float(rules.get("timeLimit", -1.0))
	kill_y = float(rules.get("killY", -1e9))
	_setup_input()
	_setup_environment()
	for e in scene["entities"]:
		_build_entity(e)
	win_score = int(rules.get("winScore", collects.size() + targets.size()))
	total = win_score
	_build_sfx()
	_build_hud()
	print("SINA_SDK_READY scene=%s entities=%d collectibles=%d enemies=%d" % [scene["name"], scene["entities"].size(), collects.size(), enemies.size()])

func _setup_input() -> void:
	for a in scene.get("actions", []):
		var n: String = a["name"]
		if not InputMap.has_action(n):
			InputMap.add_action(n)
		for k in a["keys"]:
			var code := OS.find_keycode_from_string(k)
			if code == KEY_NONE:
				push_warning("unknown key " + k)
				continue
			var ev := InputEventKey.new()
			ev.physical_keycode = code
			InputMap.action_add_event(n, ev)

func _setup_environment() -> void:
	var env := Environment.new()
	var sky := Sky.new()
	var psm := ProceduralSkyMaterial.new()
	psm.sky_top_color = Color(0.25, 0.45, 0.85)
	psm.sky_horizon_color = Color(0.75, 0.85, 0.95)
	psm.ground_horizon_color = Color(0.75, 0.85, 0.95)
	sky.sky_material = psm
	env.sky = sky
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIT_PLACEHOLDER
	env.ambient_light_energy = 0.4
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.fog_enabled = true
	env.fog_light_color = Color(0.75, 0.85, 0.95)
	env.fog_density = 0.004
	env.glow_enabled = true
	env.glow_intensity = 0.6
	env.glow_bloom = 0.1
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

func _mat(m: Dictionary) -> StandardMaterial3D:
	var s := StandardMaterial3D.new()
	s.albedo_color = _col(m["color"])
	s.metallic = float(m.get("metallic", 0.0))
	s.roughness = float(m.get("roughness", 0.7))
	var nz := FastNoiseLite.new()
	nz.frequency = 0.04
	var tex := NoiseTexture2D.new()
	tex.noise = nz
	tex.width = 256
	tex.height = 256
	tex.seamless = true
	s.detail_enabled = true
	s.detail_albedo = tex
	s.detail_blend_mode = BaseMaterial3D.BLEND_MODE_MUL
	s.uv1_triplanar = true
	s.uv1_scale = Vector3(0.5, 0.5, 0.5)
	if float(m.get("roughness", 0.7)) < 0.3:
		s.emission_enabled = true
		s.emission = _col(m["color"])
		s.emission_energy_multiplier = 0.6
	return s

func _mesh_and_shape(c: Dictionary) -> Array:
	var sz := _v3(c["size"], Vector3.ONE)
	var mesh: Mesh
	var shape: Shape3D
	match c["shape"]:
		"box":
			var b := BoxMesh.new(); b.size = sz; mesh = b
			var bs := BoxShape3D.new(); bs.size = sz; shape = bs
		"sphere":
			var s := SphereMesh.new(); s.radius = sz.x / 2.0; s.height = sz.x; mesh = s
			var ss := SphereShape3D.new(); ss.radius = sz.x / 2.0; shape = ss
		"capsule":
			var cm := CapsuleMesh.new(); cm.radius = sz.x / 2.0; cm.height = maxf(sz.y, sz.x); mesh = cm
			var cs := CapsuleShape3D.new(); cs.radius = sz.x / 2.0; cs.height = maxf(sz.y, sz.x); shape = cs
		"cylinder":
			var cy := CylinderMesh.new(); cy.top_radius = sz.x / 2.0; cy.bottom_radius = sz.x / 2.0; cy.height = sz.y; mesh = cy
			var cys := CylinderShape3D.new(); cys.radius = sz.x / 2.0; cys.height = sz.y; shape = cys
		_:
			var p := PlaneMesh.new(); p.size = Vector2(sz.x, sz.z); mesh = p
			var ps := BoxShape3D.new(); ps.size = Vector3(sz.x, 0.2, sz.z); shape = ps
	return [mesh, shape]

func _find(e: Dictionary, kind: String):
	for c in e["components"]:
		if c["kind"] == kind:
			return c
	return null

func _build_entity(e: Dictionary) -> void:
	var mc: Variant = _find(e, "mesh")
	var ch: Variant = _find(e, "character")
	var en: Variant = _find(e, "enemyChase")
	var tr: Variant = _find(e, "trigger")
	var sb: Variant = _find(e, "staticBody")
	var lt: Variant = _find(e, "light")
	var cm: Variant = _find(e, "camera")
	var hl: Variant = _find(e, "hudLabel")
	var pt: Variant = _find(e, "particles")
	var an: Variant = _find(e, "animate")
	var wp: Variant = _find(e, "weapon")
	var ds: Variant = _find(e, "destructible")
	var node: Node3D
	var visual: Node3D = null
	if ch != null:
		node = CharacterBody3D.new()
	elif en != null:
		node = CharacterBody3D.new()
	elif tr != null:
		node = Area3D.new()
	elif sb != null:
		node = StaticBody3D.new()
	elif lt != null:
		var d := DirectionalLight3D.new()
		d.light_energy = float(lt["energy"])
		d.shadow_enabled = bool(lt["shadows"])
		d.directional_shadow_max_distance = 80.0
		node = d
	elif cm != null:
		var c3 := Camera3D.new()
		c3.fov = float(cm.get("fov", 70.0))
		node = c3
	else:
		node = Node3D.new()
	node.name = e["id"]
	node.position = _v3(e["position"])
	node.rotation_degrees = _v3(e.get("rotation", null))
	node.scale = _v3(e.get("scale", null), Vector3.ONE)
	add_child(node)
	nodes[e["id"]] = node
	if lt != null and not (node is DirectionalLight3D):
		pass
	if lt != null and e.get("rotation", null) == null:
		node.rotation_degrees = Vector3(-52, -38, 0)
	if mc != null:
		var ms := _mesh_and_shape(mc)
		var mi := MeshInstance3D.new()
		mi.mesh = ms[0]
		mi.material_override = _mat(mc["material"])
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		node.add_child(mi)
		visual = mi
		if ch != null or en != null or sb != null or tr != null:
			var cs := CollisionShape3D.new()
			cs.shape = ms[1]
			if tr != null:
				var sph := SphereShape3D.new(); sph.radius = float(tr["radius"]); cs.shape = sph
			node.add_child(cs)
	elif tr != null:
		var cs2 := CollisionShape3D.new()
		var sp := SphereShape3D.new(); sp.radius = float(tr["radius"]); cs2.shape = sp
		node.add_child(cs2)
	if ch != null:
		player = node as CharacterBody3D
		player_speed = float(ch["speed"])
		player_jump = float(ch.get("jump", 0.0))
		player_prefix = ch["inputPrefix"]
	var vh: Variant = _find(e, "vehicle")
	if vh != null and ch != null:
		vehicle = vh
	if wp != null:
		weapon = wp
	if ds != null:
		targets.append({"node": node, "hp": int(ds["hp"]), "alive": true})
	if en != null:
		enemies.append({"node": node, "target": en["target"], "speed": float(en["speed"])})
	if tr != null:
		var rec := {"node": node, "radius": float(tr["radius"]), "alive": true}
		if tr["onEnter"] == "collect":
			collects.append(rec)
		else:
			damagers.append(rec)
	if sb != null:
		solids.append(node)
		if mc != null and mc["shape"] == "box":
			var wsz := _v3(mc["size"], Vector3.ONE)
			var wpos := _v3(e["position"])
			if wpos.y + wsz.y / 2.0 > 1.5 and wsz.y > 1.5:
				wall_boxes.append([wpos, wsz / 2.0])
	if cm != null:
		cam = node as Camera3D
		cam.current = true
		cam_target = null
		cam_offset = _v3(cm.get("offset", null), cam_offset)
		if cm.has("follow"):
			cam.set_meta("follow", cm["follow"])
	if pt != null:
		var p := CPUParticles3D.new()
		p.emitting = true
		p.amount = 24
		p.lifetime = 1.4
		p.gravity = Vector3(0, 1.5 if pt["preset"] == "sparkle" else -1.0, 0)
		p.initial_velocity_min = 0.5
		p.initial_velocity_max = 1.5
		p.mesh = SphereMesh.new()
		(p.mesh as SphereMesh).radius = 0.05
		(p.mesh as SphereMesh).height = 0.1
		node.add_child(p)
	if an != null:
		var tgt: Node3D = visual if visual != null else node
		anims.append({"node": tgt, "spin": float(an.get("spin", 0.0)), "amp": float(an.get("bobAmplitude", 0.0)), "speed": float(an.get("bobSpeed", 2.0)), "base_y": tgt.position.y, "phase": float(anims.size()) * 0.7})
	if hl != null:
		huds.append(hl)

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var box := VBoxContainer.new()
	box.position = Vector2(16, 12)
	layer.add_child(box)
	for i in huds.size():
		var l := Label.new()
		l.add_theme_font_size_override("font_size", 26)
		l.add_theme_color_override("font_outline_color", Color(0, 0, 0))
		l.add_theme_constant_override("outline_size", 6)
		box.add_child(l)
		huds[i]["label"] = l
	hud_msg = Label.new()
	hud_msg.add_theme_font_size_override("font_size", 44)
	hud_msg.add_theme_color_override("font_outline_color", Color(0, 0, 0))
	hud_msg.add_theme_constant_override("outline_size", 8)
	hud_msg.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud_msg.size = Vector2(900, 80)
	hud_msg.position = Vector2(190, 300)
	layer.add_child(hud_msg)
	_refresh_hud()

func _refresh_hud() -> void:
	for h in huds:
		var text: String = h["text"]
		match h.get("bind", ""):
			"score": text = "%s %d / %d" % [text, score, total]
			"health": text = "%s %d" % [text, hp]
			"timer": text = "%s %d" % [text, int(ceil(maxf(time_left, 0.0)))]
		(h["label"] as Label).text = text
	hud_msg.text = "YOU WIN!" if state == "win" else ("GAME OVER" if state == "lose" else "")

func _blocked(p: Vector3, infl: float) -> bool:
	for w in wall_boxes:
		var c: Vector3 = w[0]
		var h: Vector3 = w[1]
		if absf(p.x - c.x) <= h.x + infl and absf(p.z - c.z) <= h.z + infl:
			return true
	return false

func _line_clear(a: Vector3, b: Vector3) -> bool:
	var steps := int(a.distance_to(b) / 0.4) + 1
	for i in range(steps + 1):
		if _blocked(a.lerp(b, float(i) / float(steps)), 0.7):
			return false
	return true

# grid BFS (0.5 unit cells) around inflated wall boxes; returns world waypoints (may be empty)
func _bfs(from: Vector3, to: Vector3) -> Array:
	var mn := Vector2(1e9, 1e9)
	var mx := Vector2(-1e9, -1e9)
	for w in wall_boxes:
		var c: Vector3 = w[0]
		var h: Vector3 = w[1]
		mn = Vector2(minf(mn.x, c.x - h.x), minf(mn.y, c.z - h.z))
		mx = Vector2(maxf(mx.x, c.x + h.x), maxf(mx.y, c.z + h.z))
	var cs := 0.5
	var s := Vector2i(int(floor((from.x - mn.x) / cs)), int(floor((from.z - mn.y) / cs)))
	var g := Vector2i(int(floor((to.x - mn.x) / cs)), int(floor((to.z - mn.y) / cs)))
	var w_n := int(ceil((mx.x - mn.x) / cs))
	var h_n := int(ceil((mx.y - mn.y) / cs))
	var prev := {s: s}
	var queue: Array = [s]
	var qi := 0
	var found := false
	while qi < queue.size():
		var cur: Vector2i = queue[qi]
		qi += 1
		if cur == g:
			found = true
			break
		for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var nx: Vector2i = cur + d
			if nx.x < 0 or nx.y < 0 or nx.x >= w_n or nx.y >= h_n or prev.has(nx):
				continue
			var wp := Vector3(mn.x + (nx.x + 0.5) * cs, 1.0, mn.y + (nx.y + 0.5) * cs)
			if nx != g and _blocked(wp, 0.7):
				continue
			prev[nx] = cur
			queue.append(nx)
	if not found:
		return []
	var out: Array = []
	var k: Vector2i = g
	while k != s:
		out.push_front(Vector3(mn.x + (k.x + 0.5) * cs, 1.0, mn.y + (k.y + 0.5) * cs))
		k = prev[k]
	return out

func _autopilot() -> void:
	var best := 1e9
	var target := player.position
	for c in collects:
		if c["alive"]:
			var d := player.position.distance_to((c["node"] as Node3D).position)
			if d < best:
				best = d
				target = (c["node"] as Node3D).position
	if not weapon.is_empty():
		var tb := 1e9
		for t in targets:
			if t["alive"]:
				var dt := player.position.distance_to((t["node"] as Node3D).position)
				if dt < tb:
					tb = dt
					target = (t["node"] as Node3D).position
		best = tb
	var routed := false
	if wall_boxes.size() >= 16 and weapon.is_empty() and enemies.is_empty():
		if ai_target < 0 or ai_target >= collects.size() or not collects[ai_target]["alive"]:
			ai_target = -1
			var bd := 1e9
			for i in range(collects.size()):
				if collects[i]["alive"]:
					var dd := player.position.distance_to((collects[i]["node"] as Node3D).position)
					if dd < bd:
						bd = dd
						ai_target = i
			ai_path = []
		if ai_target >= 0:
			target = (collects[ai_target]["node"] as Node3D).position
			if not _line_clear(player.position, target):
				if ai_path.is_empty() or frames - ai_path_frame > 90:
					ai_path = _bfs(player.position, target)
					ai_path_frame = frames
				while ai_path.size() > 1 and player.position.distance_to(ai_path[0]) < 0.9:
					ai_path.pop_front()
				var far := 0
				for i in range(mini(ai_path.size(), 12)):
					if _line_clear(player.position, ai_path[i]):
						far = i
				if not ai_path.is_empty():
					target = ai_path[far]
					routed = true
	var dir := target - player.position
	dir.y = 0.0
	if not weapon.is_empty() and best < float(weapon["range"]) * 0.5:
		dir = Vector3.ZERO
	dir = dir.normalized()
	if score != ai_last_score:
		ai_last_score = score
		ai_progress_frame = frames
	var stuck := frames - ai_progress_frame > 240
	if stuck and not routed:
		dir = dir.rotated(Vector3.UP, sin(float(frames) / 45.0) * 1.1)
	for en in enemies:
		var off: Vector3 = player.position - (en["node"] as Node3D).position
		off.y = 0.0
		var dist := off.length()
		if dist < 6.0 and dist > 0.01:
			dir += off.normalized() * (6.0 - dist) * 0.6
	for s in (solids if (kill_y < -1e8 and wall_boxes.size() < 16) else []):
		var off2: Vector3 = player.position - (s as Node3D).position
		off2.y = 0.0
		var d2 := off2.length()
		if d2 < 3.6 and d2 > 0.01 and (s as Node3D).position.y > 0.5:
			dir += off2.normalized() * (3.6 - d2) * 1.2
			dir += Vector3(-off2.z, 0, off2.x).normalized() * (3.6 - d2) * 0.9
	ai_dir = dir.normalized() if dir.length() > 0.01 else Vector3.ZERO
	ai_jump = target.y - player.position.y > 0.5

func _physics_process(delta: float) -> void:
	frames += 1
	if state == "play" and player != null:
		if autotest:
			_autopilot()
		_move_player(delta)
		_move_enemies(delta)
		_check_collect()
		_check_fire(delta)
		_check_damage(delta)
		_tick_timer(delta)
		_check_fall()
	if state != "play" and InputMap.has_action("restart") and Input.is_action_just_pressed("restart"):
		get_tree().reload_current_scene()
	_update_camera(delta)
	_animate(delta)
	_check_shot_and_autotest()

func _move_player(delta: float) -> void:
	var dir := Vector3.ZERO
	var want_jump := false
	if autotest:
		dir = ai_dir
		want_jump = ai_jump
	else:
		var l := player_prefix + "_left"
		var r := player_prefix + "_right"
		var f := player_prefix + "_forward"
		var b := player_prefix + "_back"
		if InputMap.has_action(l) and InputMap.has_action(r) and InputMap.has_action(f) and InputMap.has_action(b):
			var inp := Input.get_vector(l, r, f, b)
			dir = Vector3(inp.x, 0, inp.y)
		want_jump = InputMap.has_action("jump") and Input.is_action_just_pressed("jump")
	if not vehicle.is_empty():
		_drive_vehicle(dir, want_jump, delta)
		return
	var v := player.velocity
	v.x = dir.x * player_speed
	v.z = dir.z * player_speed
	if player.is_on_floor():
		v.y = player_jump if (want_jump and player_jump > 0.0) else -0.1
	else:
		v.y -= GRAVITY * delta
	player.velocity = v
	if dir.length() > 0.1:
		player.rotation.y = lerp_angle(player.rotation.y, atan2(-dir.x, -dir.z), 12.0 * delta)
	player.move_and_slide()

func _drive_vehicle(dir: Vector3, want_jump: bool, delta: float) -> void:
	var max_speed := float(vehicle["maxSpeed"])
	var accel := float(vehicle["acceleration"])
	var steer := deg_to_rad(float(vehicle["steerRate"]))
	if dir.length() > 0.1:
		var want := atan2(-dir.x, -dir.z)
		var diff := wrapf(want - player.rotation.y, -PI, PI)
		player.rotation.y += clampf(diff, -steer * delta, steer * delta)
		var align := clampf(cos(diff), 0.15, 1.0)
		veh_speed = move_toward(veh_speed, max_speed * align, accel * delta)
	else:
		veh_speed = move_toward(veh_speed, 0.0, accel * 1.5 * delta)
	var fwd := -player.global_transform.basis.z
	var v := player.velocity
	v.x = fwd.x * veh_speed
	v.z = fwd.z * veh_speed
	if player.is_on_floor():
		v.y = player_jump if (want_jump and player_jump > 0.0) else -0.1
	else:
		v.y -= GRAVITY * delta
	player.velocity = v
	player.move_and_slide()

func _move_enemies(delta: float) -> void:
	for en in enemies:
		var body := en["node"] as CharacterBody3D
		var tgt: Node3D = nodes.get(en["target"])
		if tgt == null:
			continue
		var to := tgt.position - body.position
		to.y = 0.0
		var spd: float = en["speed"] if to.length() < 12.0 else en["speed"] * 0.4
		body.velocity = to.normalized() * spd + Vector3(0, -GRAVITY * delta, 0)
		body.move_and_slide()

func _check_collect() -> void:
	for c in collects:
		if c["alive"] and (c["node"] as Node3D).position.distance_to(player.position) < c["radius"] + 0.6:
			c["alive"] = false
			(c["node"] as Node).queue_free()
			score += 1
			print("SINA_EVENT collect score=%d" % score)
			_play_sfx("collect")
			if score >= win_score:
				state = "win"
				_play_sfx("win")
			_refresh_hud()

func _check_fire(delta: float) -> void:
	if weapon.is_empty():
		return
	fire_cd = maxf(0.0, fire_cd - delta)
	var best_t: Variant = null
	var best_d := 1e9
	for t in targets:
		if t["alive"]:
			var d := player.position.distance_to((t["node"] as Node3D).position)
			if d < best_d:
				best_d = d
				best_t = t
	var want := false
	if autotest:
		if best_t != null and best_d <= float(weapon["range"]):
			var to: Vector3 = (best_t["node"] as Node3D).position - player.position
			player.rotation.y = atan2(-to.x, -to.z)
			want = true
	else:
		want = InputMap.has_action(weapon["action"]) and Input.is_action_pressed(weapon["action"])
	if not want or fire_cd > 0.0:
		return
	fire_cd = float(weapon["cooldown"])
	var fwd := -player.global_transform.basis.z
	fwd.y = 0.0
	fwd = fwd.normalized()
	var hit: Variant = null
	var hit_d := float(weapon["range"])
	for t in targets:
		if not t["alive"]:
			continue
		var off: Vector3 = (t["node"] as Node3D).position - player.position
		off.y = 0.0
		var along := off.dot(fwd)
		if along <= 0.0 or along > hit_d:
			continue
		if (off - fwd * along).length() < 1.1:
			hit = t
			hit_d = along
	_tracer(player.position + Vector3(0, 0.9, 0) + fwd * 0.8, player.position + Vector3(0, 0.9, 0) + fwd * hit_d)
	if hit != null:
		hit["hp"] -= int(weapon["damage"])
		print("SINA_EVENT hit hp=%d" % hit["hp"])
		_play_sfx("hit")
		if hit["hp"] <= 0:
			hit["alive"] = false
			(hit["node"] as Node).queue_free()
			score += 1
			print("SINA_EVENT destroyed score=%d" % score)
			_play_sfx("collect")
			if score >= win_score:
				state = "win"
				_play_sfx("win")
			_refresh_hud()

func _tracer(a: Vector3, b: Vector3) -> void:
	var mi := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.03
	cyl.bottom_radius = 0.03
	cyl.height = a.distance_to(b)
	mi.mesh = cyl
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(1, 0.9, 0.4)
	m.emission_enabled = true
	m.emission = Color(1, 0.8, 0.2)
	m.emission_energy_multiplier = 3.0
	mi.material_override = m
	add_child(mi)
	mi.position = (a + b) / 2.0
	if a.distance_to(b) > 0.01:
		mi.look_at_from_position((a + b) / 2.0, b, Vector3.UP)
		mi.rotate_object_local(Vector3.RIGHT, PI / 2.0)
	get_tree().create_timer(0.08).timeout.connect(mi.queue_free)

func _check_fall() -> void:
	if player.position.y < kill_y:
		state = "lose"
		print("SINA_EVENT fell")
		_refresh_hud()

func _tick_timer(delta: float) -> void:
	if time_left < 0.0 or state != "play":
		return
	time_left = maxf(0.0, time_left - delta)
	if time_left <= 0.0:
		state = "lose"
		print("SINA_EVENT timeout")
	_refresh_hud()

func _check_damage(delta: float) -> void:
	invuln = maxf(0.0, invuln - delta)
	if invuln > 0.0:
		return
	var hazards: Array = []
	for en in enemies:
		hazards.append([en["node"], 1.4])
	for d in damagers:
		hazards.append([d["node"], d["radius"] + 0.6])
	for hz in hazards:
		if (hz[0] as Node3D).position.distance_to(player.position) < hz[1]:
			hp -= 1
			hits_taken += 1
			invuln = 1.2
			player.velocity = (player.position - (hz[0] as Node3D).position).normalized() * 6.0
			print("SINA_EVENT damage hp=%d" % hp)
			_play_sfx("hit")
			if hp <= 0:
				state = "lose"
				_play_sfx("lose")
			_refresh_hud()
			break

func _update_camera(delta: float) -> void:
	if cam == null:
		return
	if cam.has_meta("follow") and nodes.has(cam.get_meta("follow")):
		var t: Node3D = nodes[cam.get_meta("follow")]
		cam.position = cam.position.lerp(t.position + cam_offset, clampf(delta * 6.0, 0.0, 1.0))
		cam.look_at(t.position + Vector3(0, 1.0, 0), Vector3.UP)

func _animate(delta: float) -> void:
	var t := Time.get_ticks_msec() / 1000.0
	for c in collects:
		if c["alive"]:
			(c["node"] as Node3D).rotation.y += delta * 2.0
	for a in anims:
		if not is_instance_valid(a["node"]):
			continue
		var an_node := a["node"] as Node3D
		if a["spin"] != 0.0:
			an_node.rotation.y += deg_to_rad(a["spin"]) * delta
		if a["amp"] != 0.0:
			an_node.position.y = a["base_y"] + sin(t * a["speed"] + a["phase"]) * a["amp"]

func _tone(freq: float, dur: float, slide: float) -> AudioStreamWAV:
	var rate := 22050
	var n := int(rate * dur)
	var data := PackedByteArray()
	data.resize(n * 2)
	var ph := 0.0
	for i in n:
		var t := float(i) / n
		ph += TAU * (freq + slide * t) / rate
		var v := int(sin(ph) * 9000.0 * (1.0 - t))
		data.encode_s16(i * 2, v)
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = rate
	w.data = data
	return w

func _build_sfx() -> void:
	var presets := {"collect": [880.0, 0.12, 600.0], "hit": [160.0, 0.2, -80.0], "win": [523.0, 0.5, 500.0], "lose": [300.0, 0.6, -220.0]}
	for e in scene["entities"]:
		var sc: Variant = _find(e, "sfx")
		if sc != null and presets.has(sc["event"]) and not sfx.has(sc["event"]):
			var pr: Array = presets[sc["event"]]
			var p := AudioStreamPlayer.new()
			p.stream = _tone(pr[0], pr[1], pr[2])
			add_child(p)
			sfx[sc["event"]] = p

func _play_sfx(ev: String) -> void:
	if sfx.has(ev):
		(sfx[ev] as AudioStreamPlayer).play()
		print("SINA_SFX ", ev)

func _check_shot_and_autotest() -> void:
	if shot_path != "" and frames == 150:
		var img := get_viewport().get_texture().get_image()
		print("SINA_SHOT_SAVED ", img.save_png(shot_path))
		get_tree().quit(0)
		return
	if autotest:
		if state == "win":
			print("SINA_AUTOTEST_PASS genre=sdk scene=%s collected=%d total=%d hits=%d frames=%d" % [scene["name"], score, total, hits_taken, frames])
			get_tree().quit(0)
		elif state == "lose":
			print("SINA_AUTOTEST_FAIL genre=sdk reason=died collected=%d total=%d frames=%d" % [score, total, frames])
			get_tree().quit(1)
		elif frames > 3600:
			print("SINA_AUTOTEST_FAIL genre=sdk reason=timeout collected=%d total=%d frames=%d" % [score, total, frames])
			get_tree().quit(1)
`.replace("Environment.AMBIT_PLACEHOLDER", "Environment.AMBIENT_SOURCE_SKY");

export const SDK_MAIN_TSCN = `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://sina_runtime.gd" id="1"]

[node name="World" type="Node3D"]
script = ExtResource("1")
`;

/** Validates against the godot manifest, then writes the project. Returns relative paths and warnings. */
export async function writeSdkGodotProject(scene: SceneDef, dir: string): Promise<{ files: string[]; diagnostics: Diagnostic[] }> {
  const diagnostics = validateScene(scene, "godot");
  if (diagnostics.some((d) => d.severity === "error")) throw new SdkSceneRejected(diagnostics);
  await mkdir(dir, { recursive: true });
  const files: Record<string, string> = {
    "project.godot": renderArena3dProjectGodot(scene.name),
    "main.tscn": SDK_MAIN_TSCN,
    "sina_runtime.gd": SDK_RUNTIME_SCRIPT,
    "scene.json": JSON.stringify(scene, null, 2) + "\n",
  };
  for (const [n, b] of Object.entries(files)) await writeFile(join(dir, n), b);
  return { files: Object.keys(files), diagnostics };
}

export interface SdkAutotestResult { passed: boolean; marker?: string | undefined; stats: Record<string, number>; run: GodotRunResult }

export async function runSdkAutotest(dir: string, options: GodotRunOptions = {}): Promise<SdkAutotestResult> {
  const run = await runGodotHeadless(dir, { timeoutMs: 120_000, ...options, quitAfterFrames: 0, extraArgs: ["--fixed-fps", "60", "--", "--sina-autotest"] });
  const marker = run.stdout.split("\n").find((l) => l.startsWith("SINA_AUTOTEST_PASS") || l.startsWith("SINA_AUTOTEST_FAIL"));
  const stats: Record<string, number> = {};
  for (const m of (marker ?? "").matchAll(/(\w+)=(\d+)/g)) stats[m[1]!] = Number(m[2]);
  return { passed: !!marker && marker.startsWith(SDK_PASS_MARKER) && run.ok, marker, stats, run };
}

export interface PromptGameResult { plan: Pick<PromptPlan, "scene"> & Partial<PromptPlan>; source: "llm" | "heuristic"; fallbackReason?: string | undefined; dir: string; autotest: SdkAutotestResult; diagnostics: Diagnostic[] }

/** End to end: natural-language prompt (EN/FA) -> SceneDef (SDK only) -> Godot project -> headless autotest. */
export async function buildGameFromPrompt(prompt: string, dir: string, options: GodotRunOptions & { llm?: SceneLlm } = {}): Promise<PromptGameResult> {
  let plan: PromptGameResult["plan"]; let source: "llm" | "heuristic" = "heuristic"; let fallbackReason: string | undefined;
  if (options.llm) {
    const r = await planSceneWithLlm(prompt, options.llm, "godot");
    source = r.source; fallbackReason = r.fallbackReason;
    plan = r.source === "heuristic" ? planSceneFromPrompt(prompt) : { scene: r.scene };
  } else plan = planSceneFromPrompt(prompt);
  const { diagnostics } = await writeSdkGodotProject(plan.scene, dir);
  const autotest = await runSdkAutotest(dir, options);
  return { plan, source, fallbackReason, dir, autotest, diagnostics };
}
