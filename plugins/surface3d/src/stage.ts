/**
 * The stage mechanics (salt fork, 2026-11-28; interaction round 0.7.9).
 *
 * Everything a scene needs and a teacher should never have to say: renderer,
 * camera, orbit, lights, ground grid, axes, the surface mesh, resize and
 * disposal. The LOOK comes from look.ts; this file only reads it.
 *
 * Interaction contract (see interaction.ts for the decisions): the stage is
 * INERT until the learner clicks it — a rotatable surface sits inside the
 * lesson column, and nothing in that column may eat the session's scroll.
 *
 * three.js is vendored (src/vendor/three.cjs, 651 KB, MIT) for the same reason
 * JSXGraph is: the app is offline-first.
 */
import THREE from "./vendor/three.cjs";
import { compileSurface, type SurfaceSpec } from "./spec.ts";
import { stageLook, type StageLook, type StageTheme } from "./look.ts";
import { nextOrbit, nextRadius, shouldActivate, shouldZoom, isRotationButton, type OrbitState } from "./interaction.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const T: any = THREE as any;

const IDLE_HINT = "点击图面开始旋转 · 滚轮正常滚动页面";
const ACTIVE_HINT = "拖动旋转 · 滚轮缩放 · Esc 退出";
const HEIGHT_SPAN = 0.7;

/** Resolve a CSS variable to a concrete rgb/rgba string three can parse. */
function resolveToken(name: string): string | null {
	const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
	if (!raw) return null;
	const probe = document.createElement("span");
	probe.style.color = raw;
	probe.style.position = "absolute";
	probe.style.opacity = "0";
	document.body.append(probe);
	const resolved = getComputedStyle(probe).color;
	probe.remove();
	return resolved && resolved !== "rgba(0, 0, 0, 0)" ? resolved : null;
}

function themeOf(): StageTheme {
	const dark = document.documentElement.classList.contains("dark") ||
		getComputedStyle(document.documentElement).colorScheme === "dark";
	return { dark, token: resolveToken };
}

/** A two-stop vertical gradient as a texture — the only "art" the mechanics own. */
function backgroundTexture(look: StageLook): any {
	const canvas = document.createElement("canvas");
	canvas.width = 4;
	canvas.height = 256;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		const gradient = ctx.createLinearGradient(0, 0, 0, 256);
		gradient.addColorStop(0, look.background.top);
		gradient.addColorStop(1, look.background.bottom);
		ctx.fillStyle = gradient;
		ctx.fillRect(0, 0, 4, 256);
	}
	const texture = new T.CanvasTexture(canvas);
	texture.colorSpace = T.SRGBColorSpace;
	return texture;
}

function toneMapping(mode: StageLook["tone"]["mode"]): any {
	if (mode === "aces") return T.ACESFilmicToneMapping;
	if (mode === "neutral") return T.NeutralToneMapping ?? T.ACESFilmicToneMapping;
	return T.LinearToneMapping;
}

function format(value: number): string {
	if (!Number.isFinite(value)) return "—";
	const magnitude = Math.abs(value);
	if (magnitude !== 0 && (magnitude >= 1000 || magnitude < 0.01)) return value.toExponential(1);
	return String(Math.round(value * 1000) / 1000);
}

/** Build the whole thing. Returns a cleanup the host runs on unmount. */
export function renderSurface(container: HTMLElement, spec: SurfaceSpec): () => void {
	const look = stageLook(themeOf());
	const fn = compileSurface(spec.fn);
	if (typeof fn === "string") throw new Error(fn);

	const width = Math.max(320, container.clientWidth || 640);
	const height = Math.round(width * 0.62);
	const renderer = new T.WebGLRenderer({ antialias: true });
	const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
	renderer.setPixelRatio(dpr());
	renderer.setSize(width, height, false);
	renderer.toneMapping = toneMapping(look.tone.mode);
	renderer.toneMappingExposure = look.tone.exposure;
	if ("outputColorSpace" in renderer && T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;
	const canvas = renderer.domElement as HTMLCanvasElement;
	canvas.className = "lh-surface3d__canvas";
	canvas.tabIndex = 0;
	canvas.style.width = "100%";
	canvas.style.height = "auto";
	canvas.style.display = "block";

	// The bar sits above the canvas: the hint explains how to take control, the
	// readout answers "what is this point", the button puts the camera back.
	const bar = document.createElement("div");
	bar.className = "lh-surface3d__bar";
	const hint = document.createElement("span");
	hint.className = "lh-surface3d__hint";
	const readout = document.createElement("span");
	readout.className = "lh-surface3d__readout";
	const reset = document.createElement("button");
	reset.type = "button";
	reset.className = "lh-surface3d__reset";
	reset.textContent = "重置视角";
	bar.append(hint, readout, reset);
	container.append(bar, canvas);

	const scene = new T.Scene();
	const background = backgroundTexture(look);
	scene.background = background;

	for (const light of look.lights) {
		if (light.kind === "ambient") scene.add(new T.AmbientLight(light.color, light.intensity));
		else if (light.kind === "hemisphere") scene.add(new T.HemisphereLight(light.sky, light.ground, light.intensity));
		else if (light.kind === "point") {
			const node = new T.PointLight(light.color, light.intensity, light.distance ?? 0, light.decay ?? 2);
			node.position.set(...light.position);
			scene.add(node);
		} else {
			const node = new T.DirectionalLight(light.color, light.intensity);
			node.position.set(...light.position);
			scene.add(node);
		}
	}

	const grid = new T.GridHelper(2.4, look.grid.divisions, look.grid.color, look.grid.color);
	const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
	for (const material of gridMaterials) {
		material.transparent = true;
		material.opacity = look.grid.opacity;
	}
	grid.position.y = -0.001;
	scene.add(grid);

	const axesGeometry = new T.BufferGeometry().setFromPoints([
		new T.Vector3(-look.axes.length, 0, 0), new T.Vector3(look.axes.length, 0, 0),
		new T.Vector3(0, 0, -look.axes.length), new T.Vector3(0, 0, look.axes.length),
		new T.Vector3(0, 0, 0), new T.Vector3(0, look.axes.length * 0.75, 0),
	]);
	const axes = new T.LineSegments(axesGeometry, new T.LineBasicMaterial({ color: look.axes.color, transparent: true, opacity: 0.55 }));
	scene.add(axes);

	// ── the surface itself ────────────────────────────────────────────────
	const steps = spec.resolution;
	const positions: number[] = [];
	const colors: number[] = [];
	let minValue = Infinity;
	let maxValue = -Infinity;
	const sample = (i: number, j: number): [number, number, number] => {
		const px = spec.x[0] + ((spec.x[1] - spec.x[0]) * i) / steps;
		const py = spec.y[0] + ((spec.y[1] - spec.y[0]) * j) / steps;
		return [px, py, fn(px, py)];
	};
	for (let j = 0; j <= steps; j += 1) {
		for (let i = 0; i <= steps; i += 1) {
			const [, , value] = sample(i, j);
			if (Number.isFinite(value)) {
				minValue = Math.min(minValue, value);
				maxValue = Math.max(maxValue, value);
			}
		}
	}
	if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
		minValue = -1;
		maxValue = 1;
	}
	if (maxValue - minValue < 1e-9) maxValue = minValue + 1e-9;
	const low = new T.Color(look.ramp.low);
	const high = new T.Color(look.ramp.high);
	for (let j = 0; j <= steps; j += 1) {
		for (let i = 0; i <= steps; i += 1) {
			const [, , value] = sample(i, j);
			const u = (i / steps) * 2 - 1;
			const v = (j / steps) * 2 - 1;
			const safe = Number.isFinite(value) ? value : minValue;
			const normalised = (safe - minValue) / (maxValue - minValue);
			positions.push(u, (normalised - 0.5) * HEIGHT_SPAN, v);
			const mixed = low.clone().lerp(high, Math.max(0, Math.min(1, normalised)));
			colors.push(mixed.r, mixed.g, mixed.b);
		}
	}
	const indices: number[] = [];
	for (let j = 0; j < steps; j += 1) {
		for (let i = 0; i < steps; i += 1) {
			const a = j * (steps + 1) + i;
			const b = a + 1;
			const c = a + (steps + 1);
			const d = c + 1;
			indices.push(a, c, b, b, c, d);
		}
	}
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
	if (spec.colorBy === "height") geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	const translucent = look.surface.opacity < 1;
	const material = new T.MeshStandardMaterial({
		roughness: look.surface.roughness,
		metalness: look.surface.metalness,
		flatShading: look.surface.flatShading,
		transparent: translucent,
		opacity: look.surface.opacity,
		// A translucent sheet that still writes depth fights itself: the far
		// wall of a ripple can hide the near one. Only disable it when the look
		// actually asks for transparency.
		depthWrite: !translucent,
		side: translucent ? T.DoubleSide : T.FrontSide,
		...(spec.colorBy === "height" ? { vertexColors: true } : { color: new T.Color(look.ramp.high) }),
	});
	const mesh = new T.Mesh(geometry, material);
	scene.add(mesh);

	// ── camera, fog and orbit ─────────────────────────────────────────────
	const camera = new T.PerspectiveCamera(look.camera.fov, width / height, 0.05, 200);
	const start = spec.view?.from ?? look.camera.position;
	const startDirection = new T.Vector3(start[0], start[1], start[2]).normalize();

	// FRAMING IS MECHANICS: the look says which DIRECTION to look from, this
	// works out how far so the whole surface fits — at any container width and
	// any fov. A bounding SPHERE would fit the diagonal and leave the picture
	// floating small, so the fit is computed from the eight corners of the
	// actual box, projected for the current direction.
	const halfHeight = HEIGHT_SPAN / 2;
	const corners: Array<[number, number, number]> = [];
	for (const x of [-1, 1]) for (const y of [-halfHeight, halfHeight]) for (const z of [-1, 1]) corners.push([x, y, z]);
	const fitRadiusFor = (aspect: number, orbitState: OrbitState) => {
		const vFov = (look.camera.fov * Math.PI) / 180;
		const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
		const polar = Math.max(look.camera.minPolar, Math.min(look.camera.maxPolar, orbitState.polar));
		const forward = new T.Vector3(
			Math.sin(polar) * Math.sin(orbitState.azimuth),
			Math.cos(polar),
			Math.sin(polar) * Math.cos(orbitState.azimuth),
		).normalize();
		const right = new T.Vector3(0, 1, 0).cross(forward).normalize();
		if (!Number.isFinite(right.x) || right.lengthSq() < 1e-6) right.set(0, 0, 1);
		const up = new T.Vector3().crossVectors(forward, right).normalize();
		let needed = 0;
		for (const [x, y, z] of corners) {
			const corner = new T.Vector3(x, y, z);
			const along = corner.dot(forward);
			const horizontal = Math.abs(corner.dot(right));
			const vertical = Math.abs(corner.dot(up));
			needed = Math.max(needed, along + horizontal / Math.tan(hFov / 2), along + vertical / Math.tan(vFov / 2));
		}
		return needed * 1.04;
	};
	const startOrbitEarly: OrbitState = {
		azimuth: Math.atan2(startDirection.x, startDirection.z),
		polar: Math.acos(Math.max(-1, Math.min(1, startDirection.y))),
	};
	const fitRadius = fitRadiusFor(width / height, startOrbitEarly);
	const minRadius = () => fitRadiusFor(camera.aspect, orbit) * 0.45;
	const maxRadius = () => fitRadiusFor(camera.aspect, orbit) * 1.9;
	const startRadius = fitRadius;
	const startOrbit: OrbitState = startOrbitEarly;
	let radius = startRadius;
	let orbit: OrbitState = { ...startOrbit };

	// The fog is authored for the DEFAULT camera distance; scaling it with the
	// zoom keeps "pulled back" from turning the whole surface into background.
	if (look.fog) scene.fog = new T.Fog(look.fog.color, look.fog.near, look.fog.far);
	const applyFog = () => {
		if (!look.fog || !scene.fog) return;
		const scale = radius / startRadius;
		scene.fog.near = look.fog.near * scale;
		scene.fog.far = look.fog.far * scale;
	};

	const placeCamera = () => {
		const polar = Math.max(look.camera.minPolar, Math.min(look.camera.maxPolar, orbit.polar));
		camera.position.set(
			radius * Math.sin(polar) * Math.sin(orbit.azimuth),
			radius * Math.cos(polar),
			radius * Math.sin(polar) * Math.cos(orbit.azimuth),
		);
		camera.lookAt(0, 0, 0);
	};
	placeCamera();
	applyFog();

	// ── interaction ──────────────────────────────────────────────────────
	let active = false;
	let drawing = false;
	let lastX = 0;
	let lastY = 0;
	let frame = 0;
	const schedule = () => {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			renderer.render(scene, camera);
		});
	};
	const setActive = (next: boolean) => {
		if (active === next) return;
		active = next;
		hint.textContent = active ? ACTIVE_HINT : IDLE_HINT;
		canvas.classList.toggle("is-active", active);
		canvas.style.touchAction = active ? "none" : "pan-y";
	};
	hint.textContent = IDLE_HINT;
	canvas.style.touchAction = "pan-y";

	const raycaster = new T.Raycaster();
	const pointer = new T.Vector2();
	const readPointer = (event: PointerEvent) => {
		const rect = canvas.getBoundingClientRect();
		pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		raycaster.setFromCamera(pointer, camera);
		const hit = raycaster.intersectObject(mesh, false)[0];
		if (!hit) {
			readout.textContent = "";
			return;
		}
		const world = hit.point;
		const px = spec.x[0] + ((world.x + 1) / 2) * (spec.x[1] - spec.x[0]);
		const py = spec.y[0] + ((world.z + 1) / 2) * (spec.y[1] - spec.y[0]);
		const value = minValue + (world.y / HEIGHT_SPAN + 0.5) * (maxValue - minValue);
		readout.textContent = `x = ${format(px)}   y = ${format(py)}   f = ${format(value)}`;
	};

	const onPointerDown = (event: PointerEvent) => {
		if (!isRotationButton(event.button)) return;
		if (!active) {
			canvas.focus({ preventScroll: true });
			setActive(true);
			lastX = event.clientX;
			lastY = event.clientY;
			return;
		}
		drawing = true;
		lastX = event.clientX;
		lastY = event.clientY;
		renderer.setPixelRatio(1); // a drag is judged by responsiveness, not pixels
		canvas.setPointerCapture?.(event.pointerId);
	};
	const onPointerMove = (event: PointerEvent) => {
		if (!drawing) {
			readPointer(event);
			return;
		}
		const next = nextOrbit(orbit, event.clientX - lastX, event.clientY - lastY, look.camera);
		lastX = event.clientX;
		lastY = event.clientY;
		if (next.azimuth === orbit.azimuth && next.polar === orbit.polar) return;
		orbit = next;
		placeCamera();
		schedule();
	};
	const endDrag = () => {
		if (!drawing) return;
		drawing = false;
		renderer.setPixelRatio(dpr());
		schedule();
	};
	const onWheel = (event: WheelEvent) => {
		if (!shouldZoom(event, active)) return;
		event.preventDefault();
		radius = nextRadius(radius, event.deltaY, minRadius(), maxRadius());
		placeCamera();
		applyFog();
		schedule();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Escape") {
			setActive(false);
			canvas.blur();
			return;
		}
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			setActive(shouldActivate("canvas", active));
			return;
		}
		if (!active) return;
		const pixels = event.shiftKey ? 96 : 36;
		if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			const dx = event.key === "ArrowLeft" ? -pixels : event.key === "ArrowRight" ? pixels : 0;
			const dy = event.key === "ArrowUp" ? -pixels : event.key === "ArrowDown" ? pixels : 0;
			orbit = nextOrbit(orbit, dx, dy, look.camera);
			placeCamera();
			schedule();
			return;
		}
		if (event.key === "+" || event.key === "=") {
			event.preventDefault();
			radius = nextRadius(radius, -120, minRadius(), maxRadius());
			placeCamera();
			applyFog();
			schedule();
		} else if (event.key === "-" || event.key === "_") {
			event.preventDefault();
			radius = nextRadius(radius, 120, minRadius(), maxRadius());
			placeCamera();
			applyFog();
			schedule();
		}
	};
	const onOutsidePointerDown = (event: PointerEvent) => {
		if (!active) return;
		if (event.target instanceof Node && container.contains(event.target)) return;
		if (!shouldActivate("outside", active)) setActive(false);
	};
	const resetView = () => {
		radius = startRadius;
		orbit = { ...startOrbit };
		placeCamera();
		applyFog();
		schedule();
	};

	canvas.addEventListener("pointerdown", onPointerDown);
	canvas.addEventListener("pointermove", onPointerMove);
	canvas.addEventListener("pointerup", endDrag);
	canvas.addEventListener("pointerleave", endDrag);
	canvas.addEventListener("pointercancel", endDrag);
	canvas.addEventListener("wheel", onWheel, { passive: false });
	canvas.addEventListener("keydown", onKeyDown);
	reset.addEventListener("click", resetView);
	document.addEventListener("pointerdown", onOutsidePointerDown, true);

	const observer = new ResizeObserver(() => {
		const nextWidth = Math.max(320, container.clientWidth || width);
		const nextHeight = Math.round(nextWidth * 0.62);
		renderer.setSize(nextWidth, nextHeight, false);
		camera.aspect = nextWidth / nextHeight;
		camera.updateProjectionMatrix();
		// The fit distance depends on the aspect: a narrower column needs the
		// camera further out, otherwise the crests leave the frame.
		radius = Math.max(minRadius(), Math.min(maxRadius(), radius));
		placeCamera();
		applyFog();
		schedule();
	});
	observer.observe(container);
	renderer.render(scene, camera);

	return () => {
		observer.disconnect();
		if (frame) cancelAnimationFrame(frame);
		canvas.removeEventListener("pointerdown", onPointerDown);
		canvas.removeEventListener("pointermove", onPointerMove);
		canvas.removeEventListener("pointerup", endDrag);
		canvas.removeEventListener("pointerleave", endDrag);
		canvas.removeEventListener("pointercancel", endDrag);
		canvas.removeEventListener("wheel", onWheel);
		canvas.removeEventListener("keydown", onKeyDown);
		reset.removeEventListener("click", resetView);
		document.removeEventListener("pointerdown", onOutsidePointerDown, true);
		geometry.dispose();
		material.dispose();
		background.dispose();
		axesGeometry.dispose();
		grid.geometry?.dispose?.();
		renderer.dispose();
		canvas.remove();
		bar.remove();
	};
}
