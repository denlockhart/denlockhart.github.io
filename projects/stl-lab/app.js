import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";

const canvas = document.getElementById("viewer");
const statusEl = document.getElementById("viewer-status");
const btnReset = document.getElementById("btn-reset");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c0a08);

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2000);
camera.position.set(55, 40, 70);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 16, 0);

scene.add(new THREE.AmbientLight(0xfff2d6, 0.65));
const key = new THREE.DirectionalLight(0xffe0a8, 1.15);
key.position.set(40, 60, 30);
scene.add(key);
const fill = new THREE.DirectionalLight(0x88aaff, 0.35);
fill.position.set(-30, 20, -40);
scene.add(fill);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(28, 48),
  new THREE.MeshStandardMaterial({ color: 0x2a2219, roughness: 0.95, metalness: 0.05 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
scene.add(ground);

let mesh = null;

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(320, rect.width);
  const h = Math.max(360, rect.height);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function frameObject(object) {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  controls.target.copy(center);
  const maxDim = Math.max(size.x, size.y, size.z);
  const dist = maxDim * 2.2;
  camera.position.set(center.x + dist * 0.7, center.y + dist * 0.45, center.z + dist * 0.85);
  controls.update();
}

function resetView() {
  if (mesh) frameObject(mesh);
  else {
    camera.position.set(55, 40, 70);
    controls.target.set(0, 16, 0);
    controls.update();
  }
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

statusEl.textContent = "Loading dwarf-warrior.stl…";
const loader = new STLLoader();
loader.load(
  "models/dwarf-warrior.stl",
  (geometry) => {
    geometry.computeVertexNormals();
    // STL is Z-up; Three.js default is Y-up — rotate into view space.
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({
      color: 0xb08968,
      metalness: 0.25,
      roughness: 0.45,
    });
    mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    frameObject(mesh);
    statusEl.textContent = "Drag to orbit · scroll to zoom";
  },
  undefined,
  () => {
    statusEl.textContent = "Could not load STL preview. You can still download the file.";
  }
);

btnReset.addEventListener("click", resetView);
window.addEventListener("resize", resize);
resize();
animate();
