/**
 * Detailed dwarf warrior STL (procedural mesh, mm units, Z-up).
 * Output: projects/stl-lab/models/dwarf-warrior.stl
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, "..", "projects", "stl-lab", "models", "dwarf-warrior.stl");

const tris = [];
const TMP = { a: [0, 0, 0], b: [0, 0, 0], c: [0, 0, 0] };

function v(x, y, z) {
  return [x, y, z];
}

function addTri(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  tris.push({
    n: [nx / len, ny / len, nz / len],
    a: [a[0], a[1], a[2]],
    b: [b[0], b[1], b[2]],
    c: [c[0], c[1], c[2]],
  });
}

function addQuad(a, b, c, d) {
  addTri(a, b, c);
  addTri(a, c, d);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerp3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function rotateY([x, y, z], ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [x * c + z * s, y, -x * s + z * c];
}

function rotateX([x, y, z], ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [x, y * c - z * s, y * s + z * c];
}

function rotateZ([x, y, z], ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [x * c - y * s, x * s + y * c, z];
}

function translate(p, dx, dy, dz) {
  return [p[0] + dx, p[1] + dy, p[2] + dz];
}

function scale3(p, s) {
  return [p[0] * s, p[1] * s, p[2] * s];
}

/** Ellipsoid centered at c, radii rx,ry,rz */
function ellipsoid(cx, cy, cz, rx, ry, rz, segU = 24, segV = 16) {
  const grid = [];
  for (let j = 0; j <= segV; j++) {
    const vang = (j / segV) * Math.PI;
    const row = [];
    for (let i = 0; i <= segU; i++) {
      const uang = (i / segU) * Math.PI * 2;
      row.push([
        cx + rx * Math.sin(vang) * Math.cos(uang),
        cy + ry * Math.sin(vang) * Math.sin(uang),
        cz + rz * Math.cos(vang),
      ]);
    }
    grid.push(row);
  }
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      addQuad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
    }
  }
}

function cylinder(x0, y0, z0, x1, y1, z1, r0, r1, segs = 20) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ax = dx / len, ay = dy / len, az = dz / len;
  // Build orthonormal basis
  let bx, by, bz;
  if (Math.abs(ax) < 0.9) {
    bx = 0; by = az; bz = -ay;
  } else {
    bx = -az; by = 0; bz = ax;
  }
  const bl = Math.hypot(bx, by, bz) || 1;
  bx /= bl; by /= bl; bz /= bl;
  let cx = ay * bz - az * by;
  let cy = az * bx - ax * bz;
  let cz = ax * by - ay * bx;

  const ring0 = [];
  const ring1 = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    ring0.push([
      x0 + (bx * c + cx * s) * r0,
      y0 + (by * c + cy * s) * r0,
      z0 + (bz * c + cz * s) * r0,
    ]);
    ring1.push([
      x1 + (bx * c + cx * s) * r1,
      y1 + (by * c + cy * s) * r1,
      z1 + (bz * c + cz * s) * r1,
    ]);
  }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    addQuad(ring0[i], ring0[j], ring1[j], ring1[i]);
  }
  // caps
  const c0 = [x0, y0, z0];
  const c1 = [x1, y1, z1];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    addTri(c0, ring0[j], ring0[i]);
    addTri(c1, ring1[i], ring1[j]);
  }
}

function torus(cx, cy, cz, R, r, segU = 28, segV = 14, axis = "z") {
  for (let i = 0; i < segU; i++) {
    const u0 = (i / segU) * Math.PI * 2;
    const u1 = ((i + 1) / segU) * Math.PI * 2;
    for (let j = 0; j < segV; j++) {
      const v0 = (j / segV) * Math.PI * 2;
      const v1 = ((j + 1) / segV) * Math.PI * 2;
      const p = (u, vv) => {
        const rr = R + r * Math.cos(vv);
        const x = rr * Math.cos(u);
        const y = rr * Math.sin(u);
        const z = r * Math.sin(vv);
        if (axis === "z") return [cx + x, cy + y, cz + z];
        if (axis === "x") return [cx + z, cy + x, cz + y];
        return [cx + x, cy + z, cz + y];
      };
      addQuad(p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1));
    }
  }
}

function boxRounded(x0, y0, z0, x1, y1, z1, pad = 0) {
  // Slightly expanded hard box (detail comes from overlays)
  box(x0 - pad, y0 - pad, z0 - pad, x1 + pad, y1 + pad, z1 + pad);
}

function box(x0, y0, z0, x1, y1, z1) {
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  addQuad(p[0], p[1], p[2], p[3]);
  addQuad(p[4], p[7], p[6], p[5]);
  addQuad(p[0], p[4], p[5], p[1]);
  addQuad(p[3], p[2], p[6], p[7]);
  addQuad(p[0], p[3], p[7], p[4]);
  addQuad(p[1], p[5], p[6], p[2]);
}

function latheProfile(profile, segs = 28, yaw = 0) {
  // profile: array of [r, z]
  const rings = profile.map(([r, z]) => {
    const ring = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + yaw;
      ring.push([r * Math.cos(a), r * Math.sin(a), z]);
    }
    return ring;
  });
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < segs; i++) {
      const k = (i + 1) % segs;
      addQuad(rings[j][i], rings[j][k], rings[j + 1][k], rings[j + 1][i]);
    }
  }
}

function strand(x0, y0, z0, x1, y1, z1, r0, r1, segs = 8) {
  cylinder(x0, y0, z0, x1, y1, z1, r0, r1, segs);
}

function rivet(x, y, z, r = 0.35) {
  ellipsoid(x, y, z, r, r, r * 0.7, 10, 8);
}

// ---------------- dwarf warrior ----------------
// Scale: ~40mm tall heroic miniature

// Base with beveled rim
latheProfile([
  [14.5, 0],
  [14.8, 0.4],
  [14.2, 1.0],
  [13.2, 1.4],
  [0, 1.4],
], 40);

// Boots
for (const side of [-1, 1]) {
  const ox = side * 4.2;
  // sole
  ellipsoid(ox, 1.2, 1.8, 3.2, 4.2, 1.3, 20, 12);
  // upper
  ellipsoid(ox, 0.2, 4.2, 2.6, 2.8, 2.6, 18, 12);
  // toe
  ellipsoid(ox, 3.6, 2.6, 2.2, 2.0, 1.4, 14, 10);
  // buckle
  box(ox - 1.2, -0.2, 4.8, ox + 1.2, 0.6, 5.6);
  rivet(ox, 0.55, 5.2, 0.28);
}

// Legs / greaves
for (const side of [-1, 1]) {
  const ox = side * 3.6;
  cylinder(ox, 0, 5.5, ox, 0, 13.5, 2.4, 2.7, 20);
  // knee armor
  ellipsoid(ox, 1.3, 10.2, 2.2, 1.6, 2.0, 14, 10);
  for (let i = 0; i < 5; i++) {
    const z = 6.5 + i * 1.2;
    torus(ox, 0, z, 2.55, 0.18, 16, 8, "z");
  }
}

// Belt / hips
ellipsoid(0, 0, 14.5, 7.8, 5.2, 2.8, 28, 14);
torus(0, 0, 14.8, 7.2, 0.55, 32, 12, "z");
// belt buckle
box(-1.8, 4.6, 13.8, 1.8, 5.6, 15.8);
rivet(0, 5.5, 14.8, 0.4);
for (const x of [-5, -2.5, 2.5, 5]) rivet(x, 4.9, 14.8, 0.25);

// Torso / chain hauberk body
ellipsoid(0, 0, 20.5, 8.2, 5.6, 6.8, 32, 20);
// chest plate
ellipsoid(0, 3.6, 20.8, 6.2, 1.4, 5.2, 24, 16);
// plate ridges
for (let i = 0; i < 6; i++) {
  const z = 17 + i * 1.35;
  box(-6.5, 3.8, z, 6.5, 4.5, z + 0.55);
}
// spaulders / pauldrons
for (const side of [-1, 1]) {
  ellipsoid(side * 8.2, 0.5, 24.5, 3.4, 3.0, 2.6, 18, 12);
  for (let k = 0; k < 3; k++) {
    const z = 23.2 + k * 0.9;
    box(side * 6.2, -2.5, z, side * 10.2, 2.8, z + 0.45);
  }
  for (const a of [-1, 0, 1]) rivet(side * 8.5, a * 1.4, 25.2, 0.28);
}

// Arms
for (const side of [-1, 1]) {
  const shoulder = [side * 8.5, 0, 23.5];
  const elbow = [side * 11.5, 1.5, 18.5];
  const wrist = [side * 12.2, 2.2, 14.2];
  cylinder(shoulder[0], shoulder[1], shoulder[2], elbow[0], elbow[1], elbow[2], 2.3, 2.0, 16);
  cylinder(elbow[0], elbow[1], elbow[2], wrist[0], wrist[1], wrist[2], 1.9, 1.6, 16);
  ellipsoid(elbow[0], elbow[1], elbow[2], 2.1, 2.1, 1.8, 12, 10);
  // bracer
  cylinder(
    lerp(elbow[0], wrist[0], 0.35),
    lerp(elbow[1], wrist[1], 0.35),
    lerp(elbow[2], wrist[2], 0.35),
    wrist[0],
    wrist[1],
    wrist[2],
    1.85,
    1.7,
    14
  );
}

// Left hand + axe
{
  const hx = -12.4, hy = 2.4, hz = 13.5;
  ellipsoid(hx, hy, hz, 1.8, 1.6, 1.5, 12, 10);
  // fingers curled
  for (let f = 0; f < 4; f++) {
    const fy = hy - 1.1 + f * 0.7;
    strand(hx - 0.2, fy, hz - 0.3, hx - 1.6, fy + 0.2, hz - 2.2, 0.35, 0.28, 8);
  }
  // thumb
  strand(hx + 0.6, hy + 1.2, hz, hx - 0.4, hy + 1.8, hz - 1.4, 0.38, 0.3, 8);

  // axe haft
  cylinder(hx - 0.3, hy, 6.5, hx - 0.3, hy, 30.5, 0.7, 0.65, 14);
  // wrap
  for (let i = 0; i < 8; i++) {
    torus(hx - 0.3, hy, 12 + i * 0.55, 0.78, 0.12, 12, 8, "z");
  }
  // axe head
  const bladeZ = 28.2;
  // cheek / poll
  ellipsoid(hx - 0.3, hy, bladeZ, 1.2, 1.2, 1.4, 12, 10);
  // curved blade (fan of tapered wedges)
  for (let i = 0; i < 18; i++) {
    const t0 = i / 18;
    const t1 = (i + 1) / 18;
    const a0 = lerp(-0.9, 0.9, t0);
    const a1 = lerp(-0.9, 0.9, t1);
    const rInner = 1.2;
    const rOuter = 5.8;
    const p0 = [hx - 0.3 + Math.sin(a0) * rInner, hy + Math.cos(a0) * 0.2, bladeZ + Math.cos(a0) * rInner * 0.15];
    const p1 = [hx - 0.3 + Math.sin(a1) * rInner, hy + Math.cos(a1) * 0.2, bladeZ + Math.cos(a1) * rInner * 0.15];
    const p2 = [hx - 0.3 + Math.sin(a1) * rOuter, hy - 0.15, bladeZ + Math.cos(a1) * 0.8];
    const p3 = [hx - 0.3 + Math.sin(a0) * rOuter, hy - 0.15, bladeZ + Math.cos(a0) * 0.8];
    // thicken blade
    const back = -0.55;
    const p0b = [p0[0], p0[1] + back, p0[2]];
    const p1b = [p1[0], p1[1] + back, p1[2]];
    const p2b = [p2[0], p2[1] + back, p2[2]];
    const p3b = [p3[0], p3[1] + back, p3[2]];
    addQuad(p0, p1, p2, p3);
    addQuad(p0b, p3b, p2b, p1b);
    addQuad(p0, p3, p3b, p0b);
    addQuad(p1, p1b, p2b, p2);
  }
  // spike top
  cylinder(hx - 0.3, hy, 29.8, hx - 0.3, hy, 33.2, 0.45, 0.08, 10);
}

// Right hand + shield
{
  const hx = 12.6, hy = 2.0, hz = 14.0;
  ellipsoid(hx, hy, hz, 1.7, 1.5, 1.4, 12, 10);
  for (let f = 0; f < 4; f++) {
    const fy = hy - 1.0 + f * 0.65;
    strand(hx + 0.2, fy, hz, hx + 1.4, fy, hz - 1.8, 0.32, 0.26, 8);
  }

  // Round shield
  const sx = 14.8, sy = 0.5, sz = 19.5;
  // shield dish
  for (let j = 0; j < 16; j++) {
    const v0 = (j / 16) * (Math.PI * 0.5);
    const v1 = ((j + 1) / 16) * (Math.PI * 0.5);
    for (let i = 0; i < 28; i++) {
      const u0 = (i / 28) * Math.PI * 2;
      const u1 = ((i + 1) / 28) * Math.PI * 2;
      const R = 7.2;
      const depth = 1.6;
      const pt = (u, vv) => [
        sx + Math.sin(vv) * depth,
        sy + Math.cos(u) * Math.cos(vv) * R,
        sz + Math.sin(u) * Math.cos(vv) * R,
      ];
      addQuad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1));
    }
  }
  // rim
  torus(sx + 0.3, sy, sz, 7.15, 0.45, 36, 12, "x");
  // boss
  ellipsoid(sx + 1.5, sy, sz, 1.6, 2.0, 2.0, 16, 12);
  // rivets around rim
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    rivet(sx + 0.6, sy + Math.cos(a) * 6.6, sz + Math.sin(a) * 6.6, 0.32);
  }
  // painted cross (raised)
  box(sx + 1.1, sy - 5.2, sz - 0.7, sx + 1.5, sy + 5.2, sz + 0.7);
  box(sx + 1.1, sy - 0.7, sz - 5.2, sx + 1.5, sy + 0.7, sz + 5.2);
}

// Neck
cylinder(0, 0.4, 26.5, 0, 0.8, 28.8, 2.6, 2.8, 18);

// Head
ellipsoid(0, 1.0, 32.2, 5.4, 5.0, 5.0, 28, 20);
// cheek bulk
ellipsoid(-3.2, 2.2, 31.2, 1.8, 2.0, 2.2, 12, 10);
ellipsoid(3.2, 2.2, 31.2, 1.8, 2.0, 2.2, 12, 10);

// Nose
ellipsoid(0, 5.0, 32.0, 1.1, 1.8, 1.5, 12, 10);
ellipsoid(0, 5.8, 31.4, 0.7, 0.9, 0.7, 10, 8);

// Brows
cylinder(-2.6, 4.3, 33.6, 2.6, 4.3, 33.6, 0.45, 0.45, 10);
// Eye sockets / eyes
ellipsoid(-1.9, 4.4, 32.6, 0.85, 0.55, 0.7, 10, 8);
ellipsoid(1.9, 4.4, 32.6, 0.85, 0.55, 0.7, 10, 8);
ellipsoid(-1.9, 4.7, 32.6, 0.4, 0.35, 0.4, 8, 6);
ellipsoid(1.9, 4.7, 32.6, 0.4, 0.35, 0.4, 8, 6);

// Mouth hint under mustache
box(-1.4, 4.2, 29.6, 1.4, 4.8, 30.2);

// Ears
ellipsoid(-5.2, 0.5, 32.0, 0.7, 1.4, 1.6, 10, 8);
ellipsoid(5.2, 0.5, 32.0, 0.7, 1.4, 1.6, 10, 8);

// Full beard — layered strands
function beardLayer(zTop, zBot, yFront, spread, count, r0, r1, curl = 0.4) {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const ang = lerp(-spread, spread, t);
    const x0 = Math.sin(ang) * 3.2;
    const y0 = 3.2 + Math.cos(ang) * 1.2;
    const x1 = Math.sin(ang) * (4.5 + curl);
    const y1 = yFront + Math.cos(ang) * 0.8;
    const midX = (x0 + x1) * 0.5 + Math.sin(ang * 2) * 0.4;
    const midY = (y0 + y1) * 0.5 + 0.8;
    const midZ = (zTop + zBot) * 0.55;
    strand(x0, y0, zTop, midX, midY, midZ, r0, (r0 + r1) * 0.5, 7);
    strand(midX, midY, midZ, x1, y1, zBot, (r0 + r1) * 0.5, r1, 7);
  }
}

// Mustache
for (const side of [-1, 1]) {
  strand(side * 0.6, 4.6, 30.6, side * 3.8, 5.4, 29.2, 0.55, 0.35, 8);
  strand(side * 0.8, 4.5, 30.3, side * 3.2, 6.0, 28.4, 0.45, 0.28, 8);
}

beardLayer(30.8, 22.5, 8.5, 1.15, 22, 0.55, 0.35, 0.9);
beardLayer(29.5, 20.0, 9.2, 1.05, 18, 0.5, 0.3, 1.1);
beardLayer(28.0, 18.0, 9.6, 0.9, 14, 0.45, 0.25, 1.2);
// beard tip braid rings
torus(0, 9.0, 19.2, 1.3, 0.25, 14, 8, "z");
torus(0, 9.1, 18.2, 1.1, 0.22, 14, 8, "z");

// Sideburns / cheek beard
for (const side of [-1, 1]) {
  for (let i = 0; i < 8; i++) {
    const z0 = 33 - i * 0.7;
    strand(side * 4.6, 2.5, z0, side * 5.5, 4.5 + i * 0.15, z0 - 3.5, 0.4, 0.25, 7);
  }
}

// Helmet
latheProfile([
  [0, 35.8],
  [2.2, 36.8],
  [4.8, 36.2],
  [5.8, 34.8],
  [6.0, 33.0],
  [5.9, 31.6],
], 32);
// rim
torus(0, 0.6, 31.4, 5.95, 0.42, 32, 12, "z");
// nose guard
box(-0.55, 4.2, 30.0, 0.55, 5.5, 34.2);
// cheek guards
for (const side of [-1, 1]) {
  ellipsoid(side * 4.8, 2.8, 31.0, 1.3, 2.2, 2.8, 12, 10);
}
// helmet crest / ridge
box(-0.4, -0.2, 35.5, 0.4, 1.0, 38.2);
ellipsoid(0, 0.4, 38.5, 0.7, 0.7, 1.0, 10, 8);
// horns
for (const side of [-1, 1]) {
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push([
      side * (5.5 + t * 3.2),
      0.2 + Math.sin(t * Math.PI) * 0.8,
      34.5 + t * 5.5 + t * t * 1.2,
    ]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const t = i / (pts.length - 1);
    const r0 = lerp(1.1, 0.2, t);
    const r1 = lerp(1.1, 0.2, (i + 1) / (pts.length - 1));
    cylinder(pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2], r0, r1, 12);
  }
}
// helmet rivets
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * Math.PI * 2;
  rivet(Math.cos(a) * 5.7, Math.sin(a) * 5.7 * 0.3 + 0.6, 32.0, 0.22);
}

// Cloak / cape behind
for (let i = 0; i < 12; i++) {
  const t = i / 11;
  const x0 = lerp(-6.5, 6.5, t);
  const x1 = lerp(-7.5, 7.5, t);
  strand(x0, -4.2, 25.5, x1, -6.5 - Math.sin(t * Math.PI) * 0.8, 12.5, 0.9, 0.7, 8);
}

function writeBinaryStl(filePath, name) {
  const header = Buffer.alloc(80, 0);
  header.write(name.slice(0, 79));
  const count = Buffer.alloc(4);
  count.writeUInt32LE(tris.length, 0);
  const body = Buffer.alloc(tris.length * 50);
  let o = 0;
  for (const t of tris) {
    const writeF = (n) => {
      body.writeFloatLE(n, o);
      o += 4;
    };
    writeF(t.n[0]); writeF(t.n[1]); writeF(t.n[2]);
    writeF(t.a[0]); writeF(t.a[1]); writeF(t.a[2]);
    writeF(t.b[0]); writeF(t.b[1]); writeF(t.b[2]);
    writeF(t.c[0]); writeF(t.c[1]); writeF(t.c[2]);
    body.writeUInt16LE(0, o);
    o += 2;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.concat([header, count, body]));
}

writeBinaryStl(OUT, "dwarf_warrior");
console.log(`Wrote ${tris.length.toLocaleString()} triangles → ${OUT}`);
console.log(`File size ${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
