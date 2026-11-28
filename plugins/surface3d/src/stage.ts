/**
 * The stage mechanics (salt fork, 2026-11-28).
 *
 * Everything a scene needs and a teacher should never have to say: renderer,
 * camera, orbit, lights, ground grid, axes, the surface mesh, resize and
 * disposal. The LOOK comes from look.ts; this file only reads it.
 *
 * three.js is vendored (src/vendor/three.cjs, 651 KB, MIT) for the same reason
 * JSXGraph is: the app is offline-first.
 */
import THREE from "./vendor/three.cjs";
import { compileSurface, type SurfaceSpec } from "./spec.ts";
import { stageLook, type StageLook, type StageTheme } from "./look.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const T: any = THREE as any;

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

export interface SurfaceHandles {
	cleanup: () => void;
	/** Exposed for tests: how many triangles the mesh ended up with. */
	triangles: number;
}

/** Build the whole thing. Returns a cleanup the host runs on unmount. */
export function renderSurface(container: HTMLElement, spec: SurfaceSpec): () => void {
	const look = stageLook(themeOf());
	const fn = compileSurface(spec.fn);
	if (typeof fn === "string") throw new Error(fn);

	const width = Math.max(320, container.clientWidth || 640);
	const height = Math.round(width * 0.62);
	const renderer = new T.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setSize(width, height, false);
	renderer.toneMapping = toneMapping(look.tone.mode);
	renderer.toneMappingExposure = look.tone.exposure;
	renderer.domElement.className = "lh-surface3d__canvas";
	renderer.domElement.style.width = "100%";
	renderer.domElement.style.height = "auto";
	renderer.domElement.style.display = "block";
	container.append(renderer.domElement);

	const scene = new T.Scene();
	const background = backgroundTexture(look);
	scene.background = background;
	if (look.fog) scene.fog = new T.Fog(look.fog.color, look.fog.near, look.fog.far);

	for (const light of look.lights) {
		if (light.kind === "ambient") scene.add(new T.AmbientLight(light.color, light.intensity));
		else if (light.kind === "hemisphere") scene.add(new T.HemisphereLight(light.sky, light.ground, light.intensity));
		else {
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
	const heights: number[] = [];
	let minValue = Infinity;
	let maxValue = -Infinity;
	const at = (i: number, j: number): [number, number, number] => {
		const px = spec.x[0] + ((spec.x[1] - spec.x[0]) * i) / steps;
		const py = spec.y[0] + ((spec.y[1] - spec.y[0]) * j) / steps;
		const value = fn(px, py);
		return [px, py, value];
	};
	for (let j = 0; j <= steps; j += 1) {
		for (let i = 0; i <= steps; i += 1) {
			const [, , value] = at(i, j);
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
	if (maxValue - minValue < 1e-9) {
		maxValue = minValue + 1e-9;
	}
	const low = new T.Color(look.ramp.low);
	const high = new T.Color(look.ramp.high);
	const colors: number[] = [];
	for (let j = 0; j <= steps; j += 1) {
		for (let i = 0; i <= steps; i += 1) {
			const [px, py, value] = at(i, j);
			const u = (i / steps) * 2 - 1;
			const v = (j / steps) * 2 - 1;
			const safe = Number.isFinite(value) ? value : minValue;
			const normalised = (safe - minValue) / (maxValue - minValue);
			const y = (normalised - 0.5) * 0.7;
			positions.push(u, y, v);
			heights.push(normalised);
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
	const material = new T.MeshStandardMaterial({
		roughness: look.surface.roughness,
		metalness: look.surface.metalness,
		flatShading: look.surface.flatShading,
		transparent: look.surface.opacity < 1,
		opacity: look.surface.opacity,
		side: T.DoubleSide,
		...(spec.colorBy === "height" ? { vertexColors: true } : { color: new T.Color(look.ramp.high) }),
	});
	const mesh = new T.Mesh(geometry, material);
	scene.add(mesh);

	// ── camera + orbit ────────────────────────────────────────────────────
	const camera = new T.PerspectiveCamera(look.camera.fov, width / height, 0.05, 200);
	const target = new T.Vector3(0, 0, 0);
	const start = spec.view?.from ?? look.camera.position;
	let radius = Math.hypot(start[0], start[1], start[2]);
	let azimuth = Math.atan2(start[0], start[2]);
	let polar = Math.acos(Math.max(-1, Math.min(1, start[1] / radius)));
	const placeCamera = () => {
		const polarClamped = Math.max(look.camera.minPolar, Math.min(look.camera.maxPolar, polar));
		camera.position.set(
			radius * Math.sin(polarClamped) * Math.sin(azimuth),
			radius * Math.cos(polarClamped),
			radius * Math.sin(polarClamped) * Math.cos(azimuth),
		);
		camera.lookAt(target);
	};
	placeCamera();

	let drawing = false;
	let lastX = 0;
	let lastY = 0;
	const onPointerDown = (event: PointerEvent) => {
		drawing = true;
		lastX = event.clientX;
		lastY = event.clientY;
		renderer.domElement.setPointerCapture?.(event.pointerId);
	};
	const onPointerMove = (event: PointerEvent) => {
		if (!drawing) return;
		azimuth -= (event.clientX - lastX) * 0.006;
		polar -= (event.clientY - lastY) * 0.006;
		lastX = event.clientX;
		lastY = event.clientY;
		placeCamera();
		renderer.render(scene, camera);
	};
	const onPointerUp = () => {
		drawing = false;
	};
	const onWheel = (event: WheelEvent) => {
		event.preventDefault();
		radius = Math.max(1.2, Math.min(6, radius * Math.exp(event.deltaY * 0.0012)));
		placeCamera();
		renderer.render(scene, camera);
	};
	renderer.domElement.addEventListener("pointerdown", onPointerDown);
	renderer.domElement.addEventListener("pointermove", onPointerMove);
	renderer.domElement.addEventListener("pointerup", onPointerUp);
	renderer.domElement.addEventListener("pointerleave", onPointerUp);
	renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

	const observer = new ResizeObserver(() => {
		const nextWidth = Math.max(320, container.clientWidth || width);
		const nextHeight = Math.round(nextWidth * 0.62);
		renderer.setSize(nextWidth, nextHeight, false);
		camera.aspect = nextWidth / nextHeight;
		camera.updateProjectionMatrix();
		renderer.render(scene, camera);
	});
	observer.observe(container);

	renderer.render(scene, camera);

	return () => {
		observer.disconnect();
		renderer.domElement.removeEventListener("pointerdown", onPointerDown);
		renderer.domElement.removeEventListener("pointermove", onPointerMove);
		renderer.domElement.removeEventListener("pointerup", onPointerUp);
		renderer.domElement.removeEventListener("pointerleave", onPointerUp);
		renderer.domElement.removeEventListener("wheel", onWheel);
		geometry.dispose();
		material.dispose();
		background.dispose();
		axesGeometry.dispose();
		(T.GridHelper && grid.geometry?.dispose?.()) || undefined;
		renderer.dispose();
		renderer.domElement.remove();
	};
}
