shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_opaque;

// Six-component Gerstner field, ported 1:1 from the web prototype (waves.ts).
// waves_a[i] = (dirX, dirZ, amplitude, chop)
// waves_b[i] = (k, omega, phase, unused)
uniform vec4 waves_a[6];
uniform vec4 waves_b[6];

uniform vec3 deep_color : source_color = vec3(0.010, 0.080, 0.102);
uniform vec3 shallow_color : source_color = vec3(0.040, 0.225, 0.255);
uniform vec3 scatter_color : source_color = vec3(0.040, 0.300, 0.270);
uniform vec3 zenith_color : source_color = vec3(0.070, 0.240, 0.500);
uniform vec3 sky_mid_color : source_color = vec3(0.22, 0.40, 0.58);
uniform vec3 horizon_color : source_color = vec3(0.690, 0.800, 0.870);
uniform vec3 sun_dir = vec3(-0.45, 0.45, -0.60);
uniform vec3 sun_color : source_color = vec3(1.0, 0.93, 0.80);
uniform vec3 fog_color : source_color = vec3(0.67, 0.776, 0.844);
uniform float fog_start = 120.0;
uniform float fog_end = 320.0;
uniform float foam_gain = 1.0;
uniform float ripple_gain = 1.0;
uniform vec3 boat_pos = vec3(0.0);
uniform float boat_yaw = 0.0;
uniform float time_scale = 1.0;
uniform float sim_time = 0.0;
uniform int quality = 0;  // 0 = high (two noise ripple layers), 1+ = cheap analytic ripples

varying vec3 wpos;
varying vec3 wnrm;
varying float vheight;

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash12(i);
	float b = hash12(i + vec2(1.0, 0.0));
	float c = hash12(i + vec2(0.0, 1.0));
	float d = hash12(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Analytic micro-ripple gradient: four directional waves with wavelengths
// 0.65-2.4 m. Gives the crisp small-scale sun sparkle without hashing.
vec2 micro_ripples(vec2 p, float t) {
	vec2 g = vec2(0.0);
	vec2 d0 = vec2(0.82, 0.57);
	g += d0 * (0.170 * cos(2.60 * dot(d0, p) + 3.1 * t));
	vec2 d1 = vec2(-0.48, 0.88);
	g += d1 * (0.150 * cos(3.93 * dot(d1, p) - 4.3 * t));
	vec2 d2 = vec2(0.31, -0.95);
	g += d2 * (0.120 * cos(6.61 * dot(d2, p) + 5.2 * t));
	vec2 d3 = vec2(-0.90, -0.43);
	g += d3 * (0.120 * cos(9.70 * dot(d3, p) - 6.0 * t));
	return g;
}

float fbm3(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 3; i++) {
		v += a * vnoise(p);
		p = p * 2.07 + vec2(13.7, 7.3);
		a *= 0.5;
	}
	return v;
}

void vertex() {
	// The mesh is a radial LOD grid that follows the boat, so wave phases are
	// evaluated in world space (MODEL_MATRIX is a pure translation).
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 disp = vec3(0.0);
	float sx = 0.0;
	float sz = 0.0;
	float hsum = 0.0;
	float t = sim_time * time_scale;
	for (int i = 0; i < 6; i++) {
		vec2 d = waves_a[i].xy;
		float amp = waves_a[i].z;
		float chop = waves_a[i].w;
		float k = waves_b[i].x;
		float omega = waves_b[i].y;
		float phase = waves_b[i].z;
		float theta = k * dot(d, wp.xz) - omega * t + phase;
		float s = sin(theta);
		float c = cos(theta);
		hsum += amp * c;
		if (i < 4) {
			// Short waves (<9 m) are added as fragment ripples instead of
			// vertex displacement/normals to avoid aliasing on the outer rings.
			disp.xz += d * chop * amp * s;
			disp.y += amp * c;
			sx += d.x * k * amp * s;
			sz += d.y * k * amp * s;
		}
	}
	VERTEX += disp;
	wpos = wp + disp;
	wnrm = normalize(vec3(-sx, 1.0, -sz));
	vheight = hsum;
}

void fragment() {
	float t = sim_time * time_scale;
	float camdist = length(CAMERA_POSITION_WORLD - wpos);
	float nearfade = 1.0 - smoothstep(22.0, 105.0, camdist);

	// Fine wind ripples. High quality: gradient of two scrolling value-noise
	// layers (6 noise taps). Lower quality tiers: one 3-tap layer plus four
	// analytic micro waves (no hashing), noticeably cheaper per pixel.
	vec2 rp1 = wpos.xz * 1.90 + vec2(t * 0.62, -t * 0.40);
	const float e = 0.50;
	float n1 = vnoise(rp1);
	vec2 g1 = vec2(vnoise(rp1 + vec2(e, 0.0)) - n1, vnoise(rp1 + vec2(0.0, e)) - n1);
	vec2 grad = g1 * 0.70;
	if (quality == 0) {
		vec2 rp2 = wpos.xz * 4.60 + vec2(-t * 0.95, t * 0.58);
		float n2 = vnoise(rp2);
		vec2 g2 = vec2(vnoise(rp2 + vec2(e, 0.0)) - n2, vnoise(rp2 + vec2(0.0, e)) - n2);
		grad += g2 * 0.55;
	} else {
		grad = g1 * 0.55 + micro_ripples(wpos.xz, t);
	}
	float rip = 0.35 + 0.65 * nearfade;
	vec3 N = normalize(wnrm + vec3(grad.x, 0.0, grad.y) * rip * ripple_gain);

	vec3 V = normalize(CAMERA_POSITION_WORLD - wpos);
	float ndv = max(dot(N, V), 0.0);
	float fresnel = mix(0.028, 0.52, pow(1.0 - ndv, 5.0));

	vec3 R = reflect(-V, N);
	vec3 L = normalize(sun_dir);
	float up = clamp(R.y, 0.0, 1.0);
	vec3 sky = mix(horizon_color * 0.66, sky_mid_color * 0.92, smoothstep(0.0, 0.17, up));
	sky = mix(sky, zenith_color * 0.95, smoothstep(0.22, 0.95, up) * 0.62);
	float sun_dot = max(dot(R, L), 0.0);
	float sparkle;
	if (quality == 0) {
		sparkle = 0.50 + 1.0 * vnoise(wpos.xz * 6.5 + vec2(t * 1.1, t * 0.7));
	} else {
		sparkle = 0.58 + 0.42 * sin(wpos.x * 5.3 + wpos.z * 2.9 + t * 2.3) * sin(wpos.z * 6.7 - wpos.x * 3.1 - t * 1.9);
	}
	float spec = (pow(sun_dot, 480.0) * 9.0 + pow(sun_dot, 40.0) * 0.45) * sparkle * (0.35 + 0.65 * nearfade)
		+ pow(sun_dot, 7.0) * 0.05;

	// Water body: dark troughs, translucent teal crests, warm scatter toward the sun.
	float lit = clamp(vheight * 2.2 + 0.48, 0.0, 1.0);
	vec3 body = mix(deep_color, shallow_color, lit);
	body = mix(body, scatter_color, pow(lit, 2.2) * 0.75);
	float sss = max(dot(V, -L), 0.0) * pow(lit, 2.0);
	body += scatter_color * sss * 0.50;

	vec3 col = mix(body, sky, fresnel) + sun_color * spec;

	// Whitecaps: sparse breaking crests with wispy streaks.
	float streak = fbm3(vec2(wpos.x * 2.1 + t * 0.22, wpos.z * 0.62 - t * 0.10));
	float cap = smoothstep(0.52, 0.82, vheight + (streak - 0.52) * 0.22);
	float lace = smoothstep(0.50, 0.82, vnoise(wpos.xz * 5.2 + vec2(t * 0.16, -t * 0.07)));
	float foam = cap * (0.25 + 0.75 * lace) * 0.58 * foam_gain * (0.25 + 0.75 * nearfade);

	// Boat-local coordinates for hull foam and the V-shaped wake.
	float c = cos(boat_yaw);
	float s = sin(boat_yaw);
	vec2 rel = wpos.xz - boat_pos.xz;
	vec2 lp = vec2(c * rel.x - s * rel.y, s * rel.x + c * rel.y);

	// Churn hugging the hull.
	float hd = length(lp / vec2(0.70, 1.30));
	float ring = smoothstep(1.16, 0.97, hd) * (0.25 + 0.75 * vnoise(lp * 15.0 + vec2(t * 1.2, 0.0)));

	// Broken V-wake trailing astern (boat local +Z is aft).
	float wake = 0.0;
	if (lp.y > 0.85) {
		float aft = lp.y - 0.85;
		float wob = (vnoise(vec2(aft * 0.55, 3.1)) - 0.5) * 0.14;
		float spread = 0.17 + aft * 0.27;
		float arm = abs(abs(lp.x + wob) - spread);
		float arms = smoothstep(0.20, 0.02, arm) * exp(-aft * 0.42) * smoothstep(9.0, 2.5, aft);
		float dash = 0.25 + 0.75 * smoothstep(0.32, 0.74, vnoise(vec2(lp.x * 3.4 + 4.0, lp.y * 1.7 - t * 0.8)) * 0.6 + 0.45 * vnoise(vec2(lp.x * 9.0, lp.y * 4.0)));
		float churn = smoothstep(0.80, 0.16, length(lp - vec2(0.0, 1.30))) * exp(-aft * 0.60);
		float tex = 0.40 + 0.60 * vnoise(vec2(lp.x * 6.0, lp.y * 2.6 - t * 1.1));
		wake = (arms * 0.30 * dash + churn * 0.50) * tex;
	}
	foam = clamp(foam + ring * 0.24 + wake * 0.85, 0.0, 1.0);

	vec3 foam_col = vec3(0.905, 0.950, 0.975);
	col = mix(col, foam_col, foam * 0.90);

	// Atmospheric fade into the horizon so the far edge of the mesh disappears.
	float fog = smoothstep(fog_start, fog_end, camdist);
	col = mix(col, fog_color, fog);

	ALBEDO = col;
}
