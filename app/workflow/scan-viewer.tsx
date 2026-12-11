"use client";

import { useEffect, useRef, useState } from "react";
import { scanSize, type ScanSize } from "@/lib/scan-size";

// A 3D view of one LiDAR surface scan (OBJ), loaded only when someone opens it.
// Drag to turn, scroll or pinch to zoom, right-drag or two fingers to move.
// The parent keys it by file URL, so a new link starts a fresh viewer.
export default function ScanViewer({ url, refTapeMm, refScanMm, onClose }: { url: string; refTapeMm: number | null; refScanMm: number | null; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const reset = useRef<() => void>(() => {});
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [problem, setProblem] = useState("");
  const [size, setSize] = useState<ScanSize | null>(null);

  useEffect(() => {
    let stopped = false;
    let cleanup = () => {};
    const fail = (message: string) => {
      if (stopped) return;
      setProblem(message);
      setState("error");
    };
    (async () => {
      let text: string;
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`File storage answered ${res.status}.`);
        text = await res.text();
      } catch (error) {
        // A request the storage blocks (no CORS rule) shows up as a TypeError with no status.
        fail(error instanceof TypeError
          ? "The browser could not fetch the scan. File storage needs to allow this site (see README: file storage, CORS)."
          : (error as Error).message);
        return;
      }
      try {
      const THREE = await import("three");
      const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
      const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
      if (stopped || !box.current) return;

      const object = new OBJLoader().parse(text);
      const material = new THREE.MeshStandardMaterial({ color: 0xc9c2b8, roughness: 0.9, side: THREE.DoubleSide });
      const positions: number[] = [];
      object.traverse((child) => {
        const mesh = child as import("three").Mesh;
        if (!mesh.isMesh) return;
        mesh.material = material;
        if (!mesh.geometry.getAttribute("normal")) mesh.geometry.computeVertexNormals();
        const p = mesh.geometry.getAttribute("position");
        for (let i = 0; i < p.count; i++) positions.push(p.getX(i), p.getY(i), p.getZ(i));
      });
      setSize(scanSize(positions, refTapeMm, refScanMm));

      const el = box.current;
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(el.clientWidth, el.clientHeight);
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xf4f4f5);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 2.2));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.position.set(2, 4, 3);
      scene.add(sun, object);

      const bounds = new THREE.Box3().setFromObject(object);
      const centre = bounds.getCenter(new THREE.Vector3());
      const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.01);
      const camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, radius / 100, radius * 100);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      reset.current = () => {
        camera.position.copy(centre).add(new THREE.Vector3(0.6, 0.4, 1).normalize().multiplyScalar(radius * 2.6));
        controls.target.copy(centre);
        controls.update();
      };
      reset.current();

      let frame = 0;
      const draw = () => {
        frame = requestAnimationFrame(draw);
        controls.update();
        renderer.render(scene, camera);
      };
      draw();
      const resize = new ResizeObserver(() => {
        camera.aspect = el.clientWidth / el.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(el.clientWidth, el.clientHeight);
      });
      resize.observe(el);
      setState("ready");
      cleanup = () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        controls.dispose();
        object.traverse((child) => (child as import("three").Mesh).geometry?.dispose());
        material.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      } catch {
        fail("This scan could not be shown (the file may be damaged, or this browser can't show 3D). The download link still works.");
      }
    })();
    return () => {
      stopped = true;
      cleanup();
    };
  }, [url, refTapeMm, refScanMm]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return <section className="scan-viewer" aria-label="3D scan">
    <div className="scan-viewer-bar">
      <strong>3D scan</strong>
      {size && <span>{size.widthMm} × {size.heightMm} × {size.depthMm} mm (W × H × D){size.corrected ? ", approx., scale-checked" : ", approx."}</span>}
      <span className="scan-viewer-actions">
        <button className="text-button" disabled={state !== "ready"} onClick={() => reset.current()}>Reset view</button>
        <button className="text-button" onClick={onClose}>Close</button>
      </span>
    </div>
    <div ref={box} className="scan-viewer-canvas">
      {state === "loading" && <p className="hint">Loading scan…</p>}
      {state === "error" && <p className="hint">{problem}</p>}
    </div>
    {state === "ready" && <p className="hint">Drag to turn · scroll to zoom · right-drag to move · Esc to close. Size is a rough overall box around everything scanned, along the axes of the scan; measure on the phone for exact distances.</p>}
  </section>;
}
