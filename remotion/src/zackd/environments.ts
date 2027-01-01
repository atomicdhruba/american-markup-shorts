import * as THREE from "three";
import { createCanvasTex, getRadialGlowTexture, mulberry32 } from "./studioCore";
import type { CameraBeat, EnvironmentId } from "./types";

export interface EnvironmentRig {
  readonly id: EnvironmentId;
  readonly group: THREE.Group;
  readonly update: (time: number, beat: CameraBeat) => void;
  readonly setVisible: (visible: boolean) => void;
}

const ALL_ENV_IDS: readonly EnvironmentId[] = [
  "retail_checkout",
  "grocery_aisle",
  "bank_vault_desk",
  "datacenter_aisle",
  "subscription_office",
  "warehouse_scale_bay",
  "trading_floor_wall",
  "airport_gate_desk",
  "clinic_pharmacy_counter",
  "port_customs_dock",
  "treasury_audit_room",
  "suburban_street_plot",
];

// ---------- Shared 512x512 procedural PBR maps (MeshStandardMaterial only — zero clearcoat/sheen!) ----------

function makeWoodTex(
  baseHex: string,
  grainHex: string,
  seed: number,
  repeat: readonly [number, number] = [2, 1]
): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 3) {
        const wave = Math.sin(y * 0.045) * 8;
        ctx.strokeStyle = grainHex;
        ctx.globalAlpha = 0.09 + rng() * 0.14;
        ctx.lineWidth = 1 + rng() * 2.2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave, w, y + (rng() - 0.5) * 4);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < 1600; i++) {
        ctx.fillStyle = rng() < 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,235,210,0.04)";
        ctx.fillRect(rng() * w, rng() * h, 10 + rng() * 28, 1.2);
      }
    },
    true,
    repeat
  );
}

function makeConcreteOrStoneTex(
  baseHex: string,
  veinHex: string,
  seed: number,
  repeat: readonly [number, number] = [2, 2],
  withVeins = true
): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 280; i++) {
        ctx.fillStyle =
          rng() < 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.035)";
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, 14 + rng() * 58, 0, Math.PI * 2);
        ctx.fill();
      }
      if (withVeins) {
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 26; i++) {
          let x = rng() * w;
          let y = rng() * h;
          ctx.strokeStyle = veinHex;
          ctx.globalAlpha = 0.14 + rng() * 0.16;
          ctx.beginPath();
          ctx.moveTo(x, y);
          for (let s = 0; s < 6; s++) {
            x += (rng() - 0.35) * 60;
            y += (rng() - 0.5) * 32;
            ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      for (let i = 0; i < 3600; i++) {
        ctx.fillStyle = rng() < 0.5 ? "rgba(0,0,0,0.09)" : "rgba(220,230,245,0.05)";
        ctx.fillRect(rng() * w, rng() * h, 1.5, 1.5);
      }
    },
    true,
    repeat
  );
}

function makeTileGridTex(
  baseHex: string,
  groutHex: string,
  cells: number,
  seed: number,
  repeat: readonly [number, number] = [3, 3]
): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, w, h);
      const step = w / cells;
      for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
          const shade = Math.round((rng() - 0.5) * 14);
          ctx.fillStyle =
            shade >= 0
              ? `rgba(255,255,255,${shade / 260})`
              : `rgba(0,0,0,${-shade / 220})`;
          ctx.fillRect(c * step + 2, r * step + 2, step - 4, step - 4);
        }
      }
      ctx.strokeStyle = groutHex;
      ctx.lineWidth = 4;
      for (let i = 0; i <= cells; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }
    },
    true,
    repeat
  );
}

function makePegboardTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#3c3630";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle =
          rng() < 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,235,210,0.03)";
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, 18 + rng() * 44, 0, Math.PI * 2);
        ctx.fill();
      }
      const step = 32;
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          ctx.fillStyle = "#1a1714";
          ctx.beginPath();
          ctx.arc(x, y, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(210,200,185,0.16)";
          ctx.beginPath();
          ctx.arc(x + 1, y + 1.4, 3.4, 0.2, Math.PI - 0.2);
          ctx.fill();
        }
      }
    },
    true,
    [8, 4]
  );
}

function makeDeskMatTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#1c222e";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = rng() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.08)";
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }
    ctx.strokeStyle = "rgba(148,163,184,0.28)";
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.setLineDash([]);
  });
}

function makeBillingMonitorTex(): THREE.CanvasTexture {
  return createCanvasTex(512, 288, (ctx, w, h) => {
    ctx.fillStyle = "#0c1424";
    ctx.fillRect(0, 0, w, h);
    // Sidebar
    ctx.fillStyle = "#111c33";
    ctx.fillRect(0, 0, 86, h);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i === 1 ? "#ff5e3a" : "#334155";
      ctx.fillRect(16, 26 + i * 32, 54, 12);
    }
    // Abstract billing curve bars (no fake readable text clutter!)
    for (let i = 0; i < 8; i++) {
      const bh = 38 + ((i * 29) % 110);
      ctx.fillStyle = i === 7 ? "#ffe14d" : "#2563eb";
      ctx.globalAlpha = i === 7 ? 0.92 : 0.65;
      ctx.fillRect(116 + i * 44, h - 54 - bh, 28, bh);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(116, 30, 180, 16);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(116, 58, 118, 10);
  });
}

function buildInstancedCounter(
  topMat: THREE.Material,
  edgeMat: THREE.Material,
  skirtMat: THREE.Material,
  width = 8.4,
  depth = 3.2,
  thickness = 0.14,
  centerZ = 0.25
): THREE.Group {
  // Extend front apron slightly forward (+0.60u) while preserving exact back edge (-0.58) so rich tabletop fills lower portrait frames
  const frontExt = depth < 2.2 && centerZ > 0.1 ? 0.6 : 0;
  const effDepth = depth + frontExt;
  const effCenterZ = centerZ + frontExt * 0.5;
  const g = new THREE.Group();
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(width, thickness, effDepth),
    topMat
  );
  top.position.set(0, -thickness / 2, effCenterZ);
  top.receiveShadow = true;
  g.add(top);

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.04, 0.06, 0.05),
    edgeMat
  );
  trim.position.set(0, -0.04, effCenterZ + effDepth / 2 + 0.01);
  g.add(trim);

  const rearTrim = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.04, 0.055, 0.045),
    edgeMat
  );
  rearTrim.position.set(0, -0.04, effCenterZ - effDepth / 2 - 0.01);
  g.add(rearTrim);

  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.12, 1.8, Math.max(0.4, effDepth - 0.26)),
    skirtMat
  );
  skirt.position.set(0, -thickness - 0.9, effCenterZ);
  g.add(skirt);

  return g;
}

// ---------- Shared zero-light practical halo & desk bounce helpers ----------

function addLightHaloSprite(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  scale: number,
  colorHex: number,
  opacity = 0.42
): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: getRadialGlowTexture(),
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(x, y, z);
  sprite.scale.set(scale, scale, 1);
  parent.add(sprite);
  return sprite;
}

function addSurfaceGlowPool(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  colorHex: number,
  opacity = 0.16
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: getRadialGlowTexture(),
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 20), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// ---------- Shared room landmark helper (analog wall clock, zero texture cost) ----------

function buildWallClock(radius = 0.34): THREE.Group {
  const clock = new THREE.Group();
  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.032, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.78 })
  );
  clock.add(bezel);
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(radius - 0.015, 24),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72, metalness: 0.04 })
  );
  face.position.z = 0.005;
  clock.add(face);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
  const tickGeo = new THREE.BoxGeometry(0.022, 0.06, 0.01);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tick = new THREE.Mesh(tickGeo, tickMat);
    tick.position.set(Math.sin(a) * (radius * 0.74), Math.cos(a) * (radius * 0.74), 0.014);
    tick.rotation.z = -a;
    clock.add(tick);
  }
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.024, radius * 0.48, 0.012), tickMat);
  hourHand.position.set(radius * 0.08, radius * 0.14, 0.022);
  hourHand.rotation.z = -0.6;
  clock.add(hourHand);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.018, radius * 0.66, 0.012), tickMat);
  minHand.position.set(-radius * 0.12, radius * 0.18, 0.026);
  minHand.rotation.z = 0.55;
  clock.add(minHand);
  return clock;
}

// ---------- Environment 1: retail_checkout ----------

function buildRetailCheckout(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const walnut = makeWoodTex("#5a4132", "#2d1f16", seed + 1, [3, 1.4]);
  const wallTex = makeTileGridTex("#36465c", "#222f40", 6, seed + 2, [4, 2]);

  const counterTopMat = new THREE.MeshStandardMaterial({
    map: walnut,
    roughness: 0.54,
    metalness: 0.06,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x7c8ca1,
    roughness: 0.34,
    metalness: 0.78,
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x2a3447,
    roughness: 0.76,
    metalness: 0.12,
  });
  const backWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.82,
    metalness: 0.05,
  });

  // Realistic checkout counter depth (z: -0.58 .. +1.20) leaving authentic aisle behind for cashier/shopper
  group.add(buildInstancedCounter(counterTopMat, metalMat, skirtMat, 8.6, 1.78, 0.14, 0.31));

  // Brushed stainless checkout lane divider bar positioned cleanly left on counter
  const divider = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 1.25), metalMat);
  divider.position.set(-1.38, 0.038, 0.22);
  divider.receiveShadow = true;
  group.add(divider);

  // Subtle conveyor belt strip behind far-left edge (stays inside counter slab)
  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.02, 1.56),
    new THREE.MeshStandardMaterial({ color: 0x151920, roughness: 0.9, metalness: 0.05 })
  );
  belt.position.set(-2.05, 0.01, 0.28);
  belt.receiveShadow = true;
  group.add(belt);

  // Rear dark tiled store wall
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), backWallMat);
  backWall.position.set(0, 2.5, -4.6);
  group.add(backWall);

  // Wainscot rail + analog wall clock shifted neatly left clear of top HUD bar
  const rail = new THREE.Mesh(new THREE.BoxGeometry(16, 0.1, 0.08), metalMat);
  rail.position.set(0, 1.05, -4.55);
  group.add(rail);
  const storeClock = buildWallClock(0.26);
  storeClock.position.set(1.62, 1.38, -4.52);
  group.add(storeClock);

  // Flanking impulse-buy gondola shelves + InstancedMesh unbranded retail snack boxes
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x364359, roughness: 0.62, metalness: 0.35 });
  const boxGeo = new THREE.BoxGeometry(0.24, 0.32, 0.18);
  const boxMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.05 });

  const shelfCoords: { x: number; y: number; z: number }[] = [];
  const rng = mulberry32(seed + 19);
  for (const side of [-1, 1] as const) {
    const rackX = side * 2.15;
    const post = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.4, 0.42), rackMat);
    post.position.set(rackX, 1.0, -3.25);
    group.add(post);

    for (let row = 0; row < 4; row++) {
      const sy = 0.24 + row * 0.52;
      const lip = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.045, 0.48), metalMat);
      lip.position.set(rackX, sy, -3.12);
      group.add(lip);

      for (let col = 0; col < 5; col++) {
        shelfCoords.push({
          x: rackX - 0.64 + col * 0.32 + (rng() - 0.5) * 0.03,
          y: sy + 0.19,
          z: -3.08 + (rng() - 0.5) * 0.06,
        });
      }
    }
  }

  const palette = [0x9e3b33, 0xc78f3c, 0x2c5282, 0x3b6e58, 0xb8b2a6, 0x4b5563];
  const boxes = new THREE.InstancedMesh(boxGeo, boxMat, shelfCoords.length);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  shelfCoords.forEach((pt, idx) => {
    dummy.position.set(pt.x, pt.y, pt.z);
    dummy.scale.set(0.85 + rng() * 0.3, 0.78 + rng() * 0.35, 0.9);
    dummy.rotation.set(0, (rng() - 0.5) * 0.09, 0);
    dummy.updateMatrix();
    boxes.setMatrixAt(idx, dummy.matrix);
    color.setHex(palette[idx % palette.length]);
    boxes.setColorAt(idx, color);
  });
  boxes.instanceMatrix.needsUpdate = true;
  if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
  group.add(boxes);

  // Subtle checkout lane backlit number cube (left background)
  const lanePole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 10), metalMat);
  lanePole.position.set(-1.95, 1.25, -1.65);
  group.add(lanePole);
  const laneGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd79e });
  const laneSign = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.22), laneGlowMat);
  laneSign.position.set(-1.95, 2.52, -1.65);
  group.add(laneSign);
  addLightHaloSprite(group, -1.95, 2.52, -1.65, 1.05, 0xffd79e, 0.34);

  // Overhead warm pendant track strip (visual depth cue, zero extra PointLight)
  const trackBar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.08, 0.14), rackMat);
  trackBar.position.set(0, 3.05, -0.8);
  group.add(trackBar);
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xffe4c4 });
  for (let i = -1; i <= 1; i++) {
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 0.18, 12), rackMat);
    shade.position.set(i * 1.45, 2.9, -0.8);
    group.add(shade);
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), stripMat);
    bulb.rotation.x = Math.PI / 2;
    bulb.position.set(i * 1.45, 2.8, -0.8);
    group.add(bulb);
    addLightHaloSprite(group, i * 1.45, 2.74, -0.8, 0.92, 0xffdfad, 0.32);
  }
  addSurfaceGlowPool(group, 0, 0.004, 0.16, 1.25, 0xffe4b8, 0.14);

  return {
    id: "retail_checkout",
    group,
    update: (time, beat) => {
      laneGlowMat.color.setHex(
        beat === "xray" ? 0x62d2f5 : time % 3 > 2.85 ? 0xffe7b8 : 0xffd79e
      );
    },
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 2: grocery_aisle ----------

function buildGroceryAisle(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const floorTex = makeTileGridTex("#3b4b5f", "#243140", 8, seed + 10, [6, 6]);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x6b7c91, roughness: 0.4, metalness: 0.72 });
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x324156, roughness: 0.6, metalness: 0.28 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.46, metalness: 0.1 });

  // Grounded display counter / shelf plinth at y = 0 (rear edge z = -0.58 clears standing shopper)
  const displayMat = new THREE.MeshStandardMaterial({ color: 0x3f4e63, roughness: 0.54, metalness: 0.22 });
  group.add(buildInstancedCounter(displayMat, steelMat, shelfMat, 8.2, 1.78, 0.14, 0.31));

  // Linoleum aisle floor extending deep behind plinth
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 20),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.46, metalness: 0.14 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -1.05, -6.5);
  group.add(floor);

  const rng = mulberry32(seed + 25);
  const boxData: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
  const canData: { x: number; y: number; z: number }[] = [];
  const tagData: { x: number; y: number; z: number; ry: number }[] = [];

  // Rear center gondola shelving bay + non-overlapping left/right corridor bays (gap >= 0.55u)
  const bays = [
    { x: 0, z: -3.2, ry: 0, w: 3.4 },
    { x: -3.15, z: -2.1, ry: 0.72, w: 2.35 },
    { x: 3.15, z: -2.1, ry: -0.72, w: 2.35 },
  ];

  for (const bay of bays) {
    const bayGroup = new THREE.Group();
    bayGroup.position.set(bay.x, -0.35, bay.z);
    bayGroup.rotation.y = bay.ry;
    const back = new THREE.Mesh(new THREE.BoxGeometry(bay.w, 3.0, 0.1), shelfMat);
    back.position.set(0, 1.45, -0.22);
    bayGroup.add(back);

    for (let tier = 0; tier < 4; tier++) {
      const ty = 0.25 + tier * 0.64;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(bay.w, 0.055, 0.46), railMat);
      deck.position.set(0, ty, 0);
      bayGroup.add(deck);

      // Compute world positions for instanced products + price tags
      const cols = Math.floor(bay.w / 0.36);
      for (let c = 0; c < cols; c++) {
        const lx = -bay.w * 0.42 + c * 0.36;
        const localPos = new THREE.Vector3(lx, ty + 0.21, 0.04);
        const worldPos = localPos.applyAxisAngle(new THREE.Vector3(0, 1, 0), bay.ry).add(bayGroup.position);

        if (tier % 2 === 0) {
          boxData.push({
            x: worldPos.x,
            y: worldPos.y,
            z: worldPos.z,
            sx: 0.8 + rng() * 0.34,
            sy: 0.8 + rng() * 0.44,
            sz: 0.88,
            ry: bay.ry + (rng() - 0.5) * 0.06,
          });
        } else {
          canData.push({ x: worldPos.x, y: worldPos.y - 0.04, z: worldPos.z });
        }

        if (c % 2 === 0) {
          const tagPos = new THREE.Vector3(lx, ty - 0.005, 0.24)
            .applyAxisAngle(new THREE.Vector3(0, 1, 0), bay.ry)
            .add(bayGroup.position);
          tagData.push({ x: tagPos.x, y: tagPos.y, z: tagPos.z, ry: bay.ry });
        }
      }
    }
    group.add(bayGroup);
  }

  const productPalette = [0xc2410c, 0xca8a04, 0x1d4ed8, 0x0f766e, 0xe5e0d5, 0x475569];
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();

  const boxes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.24, 0.34, 0.16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.04 }),
    boxData.length
  );
  boxData.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.ry, 0);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    boxes.setMatrixAt(i, dummy.matrix);
    color.setHex(productPalette[i % productPalette.length]);
    boxes.setColorAt(i, color);
  });
  boxes.instanceMatrix.needsUpdate = true;
  if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
  group.add(boxes);

  const cans = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.26, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.45 }),
    Math.max(1, canData.length)
  );
  canData.forEach((c, i) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.85 + rng() * 0.3, 1);
    dummy.updateMatrix();
    cans.setMatrixAt(i, dummy.matrix);
    color.setHex(productPalette[(i + 2) % productPalette.length]);
    cans.setColorAt(i, color);
  });
  cans.instanceMatrix.needsUpdate = true;
  if (cans.instanceColor) cans.instanceColor.needsUpdate = true;
  group.add(cans);

  const tags = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 0.05, 0.015),
    new THREE.MeshBasicMaterial({ color: 0xffe14d }),
    Math.max(1, tagData.length)
  );
  tagData.forEach((t, i) => {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tags.setMatrixAt(i, dummy.matrix);
  });
  tags.instanceMatrix.needsUpdate = true;
  group.add(tags);

  // Overhead fluorescent aisle strip fixtures + bright rear aisle header bar
  const aisleHeader = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.28, 0.1),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  aisleHeader.position.set(0, 2.75, -3.12);
  group.add(aisleHeader);
  const lightGeo = new THREE.BoxGeometry(1.9, 0.06, 0.24);
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xeef4fa });
  const fixtures = new THREE.InstancedMesh(lightGeo, lightMat, 3);
  for (let i = 0; i < 3; i++) {
    dummy.position.set(0, 3.2, -1.0 - i * 1.45);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fixtures.setMatrixAt(i, dummy.matrix);
  }
  fixtures.instanceMatrix.needsUpdate = true;
  group.add(fixtures);

  return {
    id: "grocery_aisle",
    group,
    update: () => {},
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 3: bank_vault_desk ----------

function buildBankVaultDesk(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const mahogany = makeWoodTex("#4a3026", "#25150f", seed + 30, [2.5, 1.4]);
  const marble = makeConcreteOrStoneTex("#2a425c", "#7c96b3", seed + 31, [3, 2], true);

  const deskTopMat = new THREE.MeshStandardMaterial({
    map: mahogany,
    roughness: 0.44,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a74a,
    roughness: 0.28,
    metalness: 0.88,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x526075,
    roughness: 0.38,
    metalness: 0.78,
  });

  // Teller desk rear edge at z = -0.58 clears standing shopper
  group.add(buildInstancedCounter(deskTopMat, brassMat, steelMat, 8.2, 1.78, 0.14, 0.31));

  // Brass inlay divider rail near rear desk edge
  const inlay = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.015, 0.03), brassMat);
  inlay.position.set(0, 0.008, -0.34);
  group.add(inlay);

  // Dark veined stone architectural wall
  const backWall = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 9),
    new THREE.MeshStandardMaterial({ map: marble, roughness: 0.68, metalness: 0.1 })
  );
  backWall.position.set(0, 2.5, -4.4);
  group.add(backWall);

  // Vertical bronze pilasters via InstancedMesh
  const pilaster = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.28, 6.2, 0.24),
    brassMat,
    4
  );
  const dummy = new THREE.Object3D();
  [-3.2, -1.65, 1.65, 3.2].forEach((px, i) => {
    dummy.position.set(px, 2.2, -4.25);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pilaster.setMatrixAt(i, dummy.matrix);
  });
  pilaster.instanceMatrix.needsUpdate = true;
  group.add(pilaster);

  // Teller glass side partition panes + wall clock on left bank wall
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.22,
    roughness: 0.22,
    metalness: 0.15,
    depthWrite: false,
  });
  for (const gx of [-2.45, 2.45] as const) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.45, 0.05), glassMat);
    frame.position.set(gx, 0.85, -1.95);
    group.add(frame);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.045, 0.075), brassMat);
    bar.position.set(gx, 1.58, -1.95);
    group.add(bar);
  }
  const bankClock = buildWallClock(0.26);
  bankClock.position.set(-1.72, 1.36, -4.32);
  group.add(bankClock);

  // Iconic circular steel bank vault door silhouette on back wall
  const vaultGroup = new THREE.Group();
  vaultGroup.position.set(0.35, 1.38, -4.05);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.16, 12, 36), steelMat);
  vaultGroup.add(collar);
  const innerDoor = new THREE.Mesh(new THREE.CylinderGeometry(1.26, 1.26, 0.18, 32), steelMat);
  innerDoor.rotation.x = Math.PI / 2;
  vaultGroup.add(innerDoor);

  const boltGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.36, 8);
  const bolts = new THREE.InstancedMesh(boltGeo, brassMat, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 1.12, Math.sin(a) * 1.12, 0.12);
    dummy.rotation.set(0, 0, a + Math.PI / 2);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  }
  bolts.instanceMatrix.needsUpdate = true;
  vaultGroup.add(bolts);

  const wheel = new THREE.Group();
  wheel.position.set(0, 0, 0.22);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 10, 28), brassMat));
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.82, 8), brassMat);
    sp.rotation.z = (i / 3) * Math.PI;
    wheel.add(sp);
  }
  vaultGroup.add(wheel);
  group.add(vaultGroup);

  // Subtle banker-lamp warm practical silhouettes seated flush on far back desk corners
  const shadeMat = new THREE.MeshBasicMaterial({ color: 0xf6c373 });
  for (const sx of [-1, 1] as const) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.06, 14), brassMat);
    base.position.set(sx * 2.15, 0.03, -0.32);
    group.add(base);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.56, 8), brassMat);
    stem.position.set(sx * 2.15, 0.32, -0.32);
    group.add(stem);
    const shade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.2), shadeMat);
    shade.position.set(sx * 2.15, 0.6, -0.32);
    group.add(shade);
    addLightHaloSprite(group, sx * 2.15, 0.56, -0.32, 0.96, 0xffd27a, 0.36);
    addSurfaceGlowPool(group, sx * 2.15, 0.004, -0.22, 0.68, 0xffd27a, 0.18);
  }

  return {
    id: "bank_vault_desk",
    group,
    update: (time, beat) => {
      wheel.rotation.z = beat === "xray" || beat === "result" ? time * 0.45 : Math.sin(time * 0.5) * 0.08;
    },
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 4: datacenter_aisle ----------

function buildDatacenterAisle(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const floorTex = makeTileGridTex("#243752", "#142236", 6, seed + 40, [4, 4]);
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x223045, roughness: 0.52, metalness: 0.62 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x526580, roughness: 0.36, metalness: 0.82 });

  // Grounded perforated cold-aisle deck at y = 0
  const deckMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.44,
    metalness: 0.42,
  });
  group.add(buildInstancedCounter(deckMat, trimMat, rackMat, 9.2, 8.6, 0.14));

  // Dual server rack rows framing the cold aisle behind the hero rig
  const rackPositions: { x: number; z: number }[] = [];
  for (let row = 0; row < 4; row++) {
    rackPositions.push({ x: -2.05, z: -1.45 - row * 1.48 });
    rackPositions.push({ x: 2.05, z: -1.45 - row * 1.48 });
  }
  const dummy = new THREE.Object3D();
  const racks = new THREE.InstancedMesh(new THREE.BoxGeometry(1.18, 3.3, 1.32), rackMat, rackPositions.length);
  rackPositions.forEach((p, i) => {
    dummy.position.set(p.x, 1.65, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    racks.setMatrixAt(i, dummy.matrix);
  });
  racks.instanceMatrix.needsUpdate = true;
  group.add(racks);

  // Instanced cyan & amber rack status LED bars (1 draw call!)
  const ledCount = rackPositions.length * 14;
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.045, 0.24), ledMat, ledCount);
  const color = new THREE.Color();
  const ledMeta: { x: number; y: number; z: number; isAmber: boolean }[] = [];
  let cursor = 0;
  for (let r = 0; r < rackPositions.length; r++) {
    const p = rackPositions[r];
    const side = p.x < 0 ? 1 : -1;
    for (let u = 0; u < 14; u++) {
      const y = 0.28 + u * 0.21;
      const z = p.z + ((u % 3) - 1) * 0.34;
      const x = p.x + side * 0.6;
      const isAmber = (r + u) % 5 === 0;
      ledMeta.push({ x, y, z, isAmber });
      dummy.position.set(x, y, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      leds.setMatrixAt(cursor, dummy.matrix);
      color.setHex(isAmber ? 0xf59e0b : 0x22d3ee);
      leds.setColorAt(cursor, color);
      cursor++;
    }
  }
  leds.instanceMatrix.needsUpdate = true;
  if (leds.instanceColor) leds.instanceColor.needsUpdate = true;
  group.add(leds);

  // Overhead cable tray crossbars + glowing cyan aisle guide strips
  const trays = new THREE.InstancedMesh(new THREE.BoxGeometry(4.4, 0.06, 0.16), trimMat, 7);
  for (let i = 0; i < 7; i++) {
    dummy.position.set(0, 3.25, -1.0 - i * 0.9);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trays.setMatrixAt(i, dummy.matrix);
  }
  trays.instanceMatrix.needsUpdate = true;
  group.add(trays);

  const aisleStripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (const sx of [-1.25, 1.25] as const) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 7.6), aisleStripMat);
    strip.position.set(sx, 0.008, -2.5);
    group.add(strip);
  }

  return {
    id: "datacenter_aisle",
    group,
    update: (time, beat) => {
      const pulse = 0.68 + 0.32 * Math.sin(time * (beat === "xray" ? 6.5 : 3.2));
      color.setRGB(0.22 * pulse, 0.74 * pulse, 0.98 * pulse);
      aisleStripMat.color.copy(color);
      for (let i = 0; i < ledMeta.length; i += 3) {
        const m = ledMeta[i];
        const on = Math.sin(time * 4.5 + i * 1.7) > -0.25 ? 1 : 0.25;
        if (m.isAmber) {
          color.setRGB(0.96 * on, 0.62 * on, 0.04 * on);
        } else {
          color.setRGB(0.13 * on, 0.83 * on, 0.93 * on);
        }
        leds.setColorAt(i, color);
      }
      if (leds.instanceColor) leds.instanceColor.needsUpdate = true;
    },
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 5: subscription_office ----------

function buildSubscriptionOffice(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const oakTex = makeWoodTex("#694c38", "#3a281c", seed + 50, [2.5, 1.2]);
  const matTex = makeDeskMatTex(seed + 51);
  const screenTex = makeBillingMonitorTex();

  const deskTopMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.54, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b465c, roughness: 0.46, metalness: 0.68 });
  const feltMat = new THREE.MeshStandardMaterial({ color: 0x2d3542, roughness: 0.88, metalness: 0.0 });

  // Office desk rear edge at z = -0.58 clears standing shopper
  group.add(buildInstancedCounter(deskTopMat, trimMat, feltMat, 8.2, 1.78, 0.14, 0.31));

  // Beveled dark leather desk mat resting flush on y = 0 inside desk slab
  const deskMat = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.014, 1.24),
    new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.82, metalness: 0.04 })
  );
  deskMat.position.set(0, 0.007, 0.16);
  deskMat.receiveShadow = true;
  group.add(deskMat);

  // Dark felt acoustic backing wall + InstancedMesh warm oak vertical slats
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), feltMat);
  backWall.position.set(0, 2.5, -3.4);
  group.add(backWall);

  const slatCount = 34;
  const slats = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.11, 6.2, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x7a573f, roughness: 0.64, metalness: 0.04 }),
    slatCount
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < slatCount; i++) {
    dummy.position.set(-4.6 + i * 0.28, 2.2, -3.32);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    slats.setMatrixAt(i, dummy.matrix);
  }
  slats.instanceMatrix.needsUpdate = true;
  group.add(slats);

  // Subtle background monitor silhouette seated flush on right rear desk corner
  const monStand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.56, 0.08), trimMat);
  monStand.position.set(1.75, 0.28, -0.34);
  group.add(monStand);
  const monFrame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.0, 0.07), trimMat);
  monFrame.position.set(1.75, 0.82, -0.28);
  monFrame.rotation.y = -0.32;
  group.add(monFrame);
  const monScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.58, 0.86),
    new THREE.MeshBasicMaterial({ map: screenTex })
  );
  monScreen.position.set(1.736, 0.82, -0.24);
  monScreen.rotation.y = -0.32;
  group.add(monScreen);

  // Stacked billing folders / organizer silhouette seated flush on left rear desk corner
  const folders = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.86, 0.08, 0.62),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.02 }),
    5
  );
  const folderPalette = [0x334155, 0x475569, 0xb91c1c, 0x1e3a5f, 0x9ca3af];
  const color = new THREE.Color();
  for (let i = 0; i < 5; i++) {
    dummy.position.set(-1.82 + (i % 2) * 0.03, 0.045 + i * 0.082, -0.24);
    dummy.rotation.set(0, 0.28 + (i % 3) * 0.04, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    folders.setMatrixAt(i, dummy.matrix);
    color.setHex(folderPalette[i % folderPalette.length]);
    folders.setColorAt(i, color);
  }
  folders.instanceMatrix.needsUpdate = true;
  if (folders.instanceColor) folders.instanceColor.needsUpdate = true;
  group.add(folders);

  // Warm linear wall accent + wall clock + apartment sofa edge + warm floor lamp
  const accentBar = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 0.045, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xff8a65 })
  );
  accentBar.position.set(0, 2.75, -3.26);
  group.add(accentBar);

  const officeClock = buildWallClock(0.26);
  officeClock.position.set(-1.42, 1.38, -3.26);
  group.add(officeClock);

  const sofaMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, metalness: 0.04 });
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.56, 0.82), sofaMat);
  sofaBase.position.set(-2.3, -0.32, -2.55);
  group.add(sofaBase);
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.68, 0.24), sofaMat);
  sofaBack.position.set(-2.3, 0.22, -2.86);
  group.add(sofaBack);

  const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 1.65, 8), trimMat);
  lampPost.position.set(2.48, 0.42, -2.42);
  group.add(lampPost);
  const lampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.28, 0.34, 14),
    new THREE.MeshBasicMaterial({ color: 0xffe4b5 })
  );
  lampShade.position.set(2.48, 1.32, -2.42);
  group.add(lampShade);
  addLightHaloSprite(group, 2.48, 1.32, -2.42, 1.28, 0xffdca3, 0.38);

  return {
    id: "subscription_office",
    group,
    update: () => {},
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 6: warehouse_scale_bay ----------

function buildWarehouseScaleBay(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const concrete = makeConcreteOrStoneTex("#524b44", "#36312c", seed + 60, [3, 1.5], false);
  const pegTex = makePegboardTex(seed + 61);

  const benchMat = new THREE.MeshStandardMaterial({
    map: concrete,
    roughness: 0.74,
    metalness: 0.08,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x3b424f,
    roughness: 0.42,
    metalness: 0.78,
  });
  const pegMat = new THREE.MeshStandardMaterial({
    map: pegTex,
    roughness: 0.82,
    metalness: 0.14,
  });

  // Workbench rear edge at z = -0.58 clears standing shopper
  group.add(buildInstancedCounter(benchMat, ironMat, ironMat, 8.6, 1.78, 0.16, 0.31));

  // Perforated pegboard backing wall + offset bay clock clear of top HUD
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), pegMat);
  backWall.position.set(0, 2.4, -3.6);
  group.add(backWall);
  const bayClock = buildWallClock(0.26);
  bayClock.position.set(-1.82, 1.38, -3.5);
  group.add(bayClock);

  // Heavy upright steel I-beam racking columns via InstancedMesh
  const beams = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 6.2, 0.24), ironMat, 4);
  const dummy = new THREE.Object3D();
  [-3.2, -1.65, 1.65, 3.2].forEach((bx, i) => {
    dummy.position.set(bx, 2.2, -3.38);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    beams.setMatrixAt(i, dummy.matrix);
  });
  beams.instanceMatrix.needsUpdate = true;
  group.add(beams);

  // Rear shelf plank + stacked muted kraft shipping cartons
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.08, 0.85), ironMat);
  shelf.position.set(0, 1.05, -3.05);
  group.add(shelf);

  const cartonPalette = [0x8b6b4c, 0x73563c, 0x4b5563, 0x6b5a45];
  const cartons = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.62, 0.46, 0.52),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 }),
    8
  );
  const color = new THREE.Color();
  const cCoords = [
    [-2.4, 1.32, -3.02], [-1.72, 1.32, -3.04], [-2.12, 1.78, -3.04],
    [1.82, 1.32, -3.02], [2.48, 1.32, -3.04], [2.15, 1.78, -3.02],
    [-2.55, 0.25, -2.5], [2.52, 0.25, -2.5],
  ];
  cCoords.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, (i % 2 === 0 ? 1 : -1) * 0.08, 0);
    dummy.scale.set(0.9 + (i % 3) * 0.1, 0.88 + (i % 2) * 0.14, 1);
    dummy.updateMatrix();
    cartons.setMatrixAt(i, dummy.matrix);
    color.setHex(cartonPalette[i % cartonPalette.length]);
    cartons.setColorAt(i, color);
  });
  cartons.instanceMatrix.needsUpdate = true;
  if (cartons.instanceColor) cartons.instanceColor.needsUpdate = true;
  group.add(cartons);

  // Overhead warm high-bay linear fixture bar
  const hood = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.34), ironMat);
  hood.position.set(0, 3.08, -0.5);
  group.add(hood);
  const lampStrip = new THREE.Mesh(
    new THREE.BoxGeometry(3.0, 0.03, 0.16),
    new THREE.MeshBasicMaterial({ color: 0xffdfa8 })
  );
  lampStrip.position.set(0, 3.02, -0.5);
  group.add(lampStrip);
  addLightHaloSprite(group, 0, 2.86, -0.5, 1.85, 0xffdfa8, 0.36);
  addSurfaceGlowPool(group, 0, 0.004, 0.08, 1.35, 0xffe4b5, 0.14);

  return {
    id: "warehouse_scale_bay",
    group,
    update: () => {},
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 7: trading_floor_wall ----------

function buildTradingFloorWall(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const slateTex = makeConcreteOrStoneTex("#263547", "#435975", seed + 70, [3, 1.5], true);
  const railWood = makeWoodTex("#573424", "#2e1a11", seed + 71, [3, 1]);

  const deskMat = new THREE.MeshStandardMaterial({
    map: slateTex,
    roughness: 0.46,
    metalness: 0.25,
  });
  const bevelMat = new THREE.MeshStandardMaterial({
    map: railWood,
    roughness: 0.46,
    metalness: 0.12,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x4b5c73,
    roughness: 0.36,
    metalness: 0.78,
  });

  // Dark slate ticker desk + mahogany bevel rail (rear edge z = -0.58 clears shopper)
  group.add(buildInstancedCounter(deskMat, bevelMat, trimMat, 8.6, 1.78, 0.14, 0.31));

  // Matte curved acoustic backdrop wall framing trading floor depth
  const arcWall = new THREE.Mesh(
    new THREE.CylinderGeometry(6.2, 6.2, 5.4, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76),
    new THREE.MeshStandardMaterial({
      color: 0x192b3a,
      roughness: 0.86,
      metalness: 0.1,
      side: THREE.BackSide,
    })
  );
  arcWall.position.set(0, 1.9, 1.2);
  group.add(arcWall);

  // Horizontal brushed aluminum ticker rails
  const dummy = new THREE.Object3D();
  const railBars = new THREE.InstancedMesh(new THREE.BoxGeometry(8.8, 0.04, 0.06), trimMat, 4);
  for (let r = 0; r < 4; r++) {
    dummy.position.set(0, 0.65 + r * 0.68, -4.3);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    railBars.setMatrixAt(r, dummy.matrix);
  }
  railBars.instanceMatrix.needsUpdate = true;
  group.add(railBars);

  // Instanced glass-bezel market ticker cabinets housing display strips cleanly
  const screenCabMat = new THREE.MeshStandardMaterial({
    color: 0x1b2d3f,
    roughness: 0.34,
    metalness: 0.45,
  });
  const screenBezelMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.32,
    metalness: 0.78,
  });
  const screenCabs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.52, 0.48, 0.05),
    screenCabMat,
    24
  );
  const screenTrim = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.56, 0.04, 0.07),
    screenBezelMat,
    24
  );
  let fIdx = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      if (fIdx >= 24) break;
      const a = ((c / 5) - 0.5) * 1.08;
      const rad = 5.96;
      const x = Math.sin(a) * rad;
      const z = 1.2 - Math.cos(a) * rad;
      const y = 0.86 + r * 0.76;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      screenCabs.setMatrixAt(fIdx, dummy.matrix);

      dummy.position.set(x, y - 0.24, z);
      dummy.updateMatrix();
      screenTrim.setMatrixAt(fIdx, dummy.matrix);
      fIdx++;
    }
  }
  screenCabs.count = fIdx;
  screenTrim.count = fIdx;
  screenCabs.instanceMatrix.needsUpdate = true;
  screenTrim.instanceMatrix.needsUpdate = true;
  group.add(screenCabs, screenTrim);

  // Instanced glowing cyan/emerald market ticker bars (1 draw call)
  const cols = 14;
  const rows = 4;
  const totalBars = cols * rows;
  const tickerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const tickerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.11, 0.04), tickerMat, totalBars);
  const color = new THREE.Color();
  const meta: { isUp: boolean; phase: number }[] = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = ((c / (cols - 1)) - 0.5) * 1.15;
      const rad = 5.9;
      const x = Math.sin(a) * rad;
      const z = 1.2 - Math.cos(a) * rad;
      dummy.position.set(x, 0.82 + r * 0.68, z);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(0.75 + ((c * 7 + r * 3) % 4) * 0.12, 1, 1);
      dummy.updateMatrix();
      tickerMesh.setMatrixAt(idx, dummy.matrix);
      const isUp = (c + r * 2) % 3 !== 0;
      meta.push({ isUp, phase: c * 0.55 + r * 1.1 });
      color.setHex(isUp ? 0x10b981 : 0x22d3ee);
      tickerMesh.setColorAt(idx, color);
      idx++;
    }
  }
  tickerMesh.instanceMatrix.needsUpdate = true;
  if (tickerMesh.instanceColor) tickerMesh.instanceColor.needsUpdate = true;
  group.add(tickerMesh);

  return {
    id: "trading_floor_wall",
    group,
    update: (time, beat) => {
      const speed = beat === "xray" ? 5.0 : 2.6;
      for (let i = 0; i < meta.length; i += 2) {
        const m = meta[i];
        const pulse = 0.55 + 0.45 * Math.sin(time * speed + m.phase);
        if (m.isUp) {
          color.setRGB(0.06 * pulse, 0.72 * pulse, 0.5 * pulse);
        } else {
          color.setRGB(0.13 * pulse, 0.83 * pulse, 0.93 * pulse);
        }
        tickerMesh.setColorAt(i, color);
      }
      if (tickerMesh.instanceColor) tickerMesh.instanceColor.needsUpdate = true;
    },
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 8: airport_gate_desk ----------

function buildAirportGateDesk(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const terrazzo = makeConcreteOrStoneTex("#526275", "#8ea0b8", seed + 80, [4, 4], false);
  const podiumMat = new THREE.MeshStandardMaterial({ color: 0x2b4b70, roughness: 0.46, metalness: 0.26 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xaabbd0, roughness: 0.32, metalness: 0.82 });
  const deskTopMat = new THREE.MeshStandardMaterial({ color: 0xe8eff5, roughness: 0.44, metalness: 0.08 });

  // Boarding podium counter (rear edge z = -0.58 clears shopper/agent)
  group.add(buildInstancedCounter(deskTopMat, trimMat, podiumMat, 8.2, 1.78, 0.14, 0.31));

  // Terrazzo terminal floor extending into gate lounge
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshStandardMaterial({ map: terrazzo, roughness: 0.42, metalness: 0.12 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -1.05, -6.2);
  group.add(floor);

  // Back terminal glass curtain wall + bright daylight sky band
  const glassPane = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 6.2),
    new THREE.MeshBasicMaterial({ color: 0x3b6ea5 })
  );
  glassPane.position.set(0, 2.2, -5.6);
  group.add(glassPane);

  const horizonBand = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 1.9),
    new THREE.MeshBasicMaterial({ color: 0x7cb0de })
  );
  horizonBand.position.set(0, 0.9, -5.56);
  group.add(horizonBand);

  // Compact hanging departure gate board silhouette
  const gateBoard = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.62, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.3 })
  );
  gateBoard.position.set(0, 2.25, -4.45);
  group.add(gateBoard);
  const gateStripe = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.12, 0.09),
    new THREE.MeshBasicMaterial({ color: 0xfde047 })
  );
  gateStripe.position.set(0, 2.4, -4.44);
  group.add(gateStripe);

  // Skylight mullion vertical & horizontal frame bars (InstancedMesh)
  const dummy = new THREE.Object3D();
  const vMullions = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 6.6, 0.18), trimMat, 7);
  for (let i = 0; i < 7; i++) {
    dummy.position.set(-4.8 + i * 1.6, 2.2, -5.45);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    vMullions.setMatrixAt(i, dummy.matrix);
  }
  vMullions.instanceMatrix.needsUpdate = true;
  group.add(vMullions);

  const hMullions = new THREE.InstancedMesh(new THREE.BoxGeometry(14, 0.12, 0.16), trimMat, 3);
  [0.2, 1.9, 3.6].forEach((hy, i) => {
    dummy.position.set(0, hy, -5.44);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    hMullions.setMatrixAt(i, dummy.matrix);
  });
  hMullions.instanceMatrix.needsUpdate = true;
  group.add(hMullions);

  // Sculpted two-piece blue gate terminal seats behind boarding zone (2 batched InstancedMesh draw calls)
  const mergeSimpleGeos = (parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const nonIndexed = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    let totalVerts = 0;
    for (const g of nonIndexed) {
      totalVerts += g.attributes.position.count;
    }
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    let offset = 0;
    for (const g of nonIndexed) {
      const pAttr = g.attributes.position;
      const nAttr = g.attributes.normal;
      pos.set(pAttr.array as Float32Array, offset * 3);
      if (nAttr) {
        norm.set(nAttr.array as Float32Array, offset * 3);
      }
      offset += pAttr.count;
    }
    for (const g of parts) {
      g.dispose();
    }
    for (const g of nonIndexed) {
      if (!parts.includes(g)) {
        g.dispose();
      }
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
    return merged;
  };

  // Piece 1: Dark steel pedestal base, angled legs, cross-beam support, and side arm loops
  const legL = new THREE.BoxGeometry(0.055, 0.37, 0.055);
  legL.translate(-0.18, -0.865, 0.02);
  const legR = new THREE.BoxGeometry(0.055, 0.37, 0.055);
  legR.translate(0.18, -0.865, 0.02);
  const footL = new THREE.BoxGeometry(0.075, 0.032, 0.44);
  footL.translate(-0.18, -1.034, 0.0);
  const footR = new THREE.BoxGeometry(0.075, 0.032, 0.44);
  footR.translate(0.18, -1.034, 0.0);
  const beam = new THREE.BoxGeometry(0.56, 0.06, 0.08);
  beam.translate(0, -0.68, 0.0);
  const seatPan = new THREE.BoxGeometry(0.54, 0.04, 0.42);
  seatPan.translate(0, -0.64, 0.02);
  const armL = new THREE.BoxGeometry(0.042, 0.16, 0.28);
  armL.translate(-0.275, -0.55, 0.0);
  const armR = new THREE.BoxGeometry(0.042, 0.16, 0.28);
  armR.translate(0.275, -0.55, 0.0);
  const backSpine = new THREE.BoxGeometry(0.42, 0.045, 0.04);
  backSpine.rotateX(-0.18);
  backSpine.translate(0, -0.44, -0.21);

  const seatBaseGeo = mergeSimpleGeos([
    legL,
    legR,
    footL,
    footR,
    beam,
    seatPan,
    armL,
    armR,
    backSpine,
  ]);
  const seatBaseMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.46,
    metalness: 0.72,
  });
  const seatFrames = new THREE.InstancedMesh(seatBaseGeo, seatBaseMat, 10);

  // Piece 2: Sculpted seat cushion + angled ergonomic backrest shell (matte navy upholstery)
  const cushion = new THREE.BoxGeometry(0.5, 0.085, 0.4);
  cushion.rotateX(-0.04);
  cushion.translate(0, -0.585, 0.03);
  const frontLip = new THREE.CylinderGeometry(0.042, 0.042, 0.5, 10);
  frontLip.rotateZ(Math.PI / 2);
  frontLip.translate(0, -0.59, 0.22);
  const backrest = new THREE.BoxGeometry(0.5, 0.44, 0.075);
  backrest.rotateX(-0.18);
  backrest.translate(0, -0.35, -0.185);
  const headrestLip = new THREE.CylinderGeometry(0.037, 0.037, 0.5, 10);
  headrestLip.rotateZ(Math.PI / 2);
  headrestLip.translate(0, -0.135, -0.225);

  const seatCushionGeo = mergeSimpleGeos([cushion, frontLip, backrest, headrestLip]);
  const seatCushionMat = new THREE.MeshStandardMaterial({
    color: 0x1e40af,
    roughness: 0.74,
    metalness: 0.06,
  });
  const seatCushions = new THREE.InstancedMesh(seatCushionGeo, seatCushionMat, 10);

  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 5; c++) {
      const idx = r * 5 + c;
      dummy.position.set(-2.6 + c * 1.3 + (r === 1 ? 0.3 : 0), 0, -3.2 - r * 1.05);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seatFrames.setMatrixAt(idx, dummy.matrix);
      seatCushions.setMatrixAt(idx, dummy.matrix);
    }
  }
  seatFrames.instanceMatrix.needsUpdate = true;
  seatCushions.instanceMatrix.needsUpdate = true;
  group.add(seatFrames, seatCushions);

  // Chrome queue stanchions + floor base discs moved outward clear of left background seat box
  const stanchions = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.032, 0.032, 0.92, 8), trimMat, 4);
  const stanchionBases = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.12, 0.04, 12), trimMat, 4);
  [
    [-3.2, -2.0],
    [-2.5, -2.0],
    [2.5, -2.0],
    [3.2, -2.0],
  ].forEach(([sx, sz], i) => {
    dummy.position.set(sx, -0.58, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stanchions.setMatrixAt(i, dummy.matrix);

    dummy.position.set(sx, -1.02, sz);
    dummy.updateMatrix();
    stanchionBases.setMatrixAt(i, dummy.matrix);
  });
  stanchions.instanceMatrix.needsUpdate = true;
  stanchionBases.instanceMatrix.needsUpdate = true;
  group.add(stanchions, stanchionBases);

  return {
    id: "airport_gate_desk",
    group,
    update: () => {},
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 9: clinic_pharmacy_counter ----------

function buildClinicPharmacyCounter(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const tileTex = makeTileGridTex("#9bb0ba", "#647a85", 6, seed + 90, [4, 2]);
  const counterMat = new THREE.MeshStandardMaterial({ color: 0xe8eff2, roughness: 0.38, metalness: 0.06 });
  const tealTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e7685, roughness: 0.42, metalness: 0.25 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x3b5863, roughness: 0.58, metalness: 0.12 });

  // Clean bright hospital-slate/white clinical counter (rear edge z = -0.58)
  group.add(buildInstancedCounter(counterMat, tealTrimMat, skirtMat, 8.2, 1.78, 0.14, 0.31));

  // Tiled medical backing wall + pharmacy cross emblem
  const backWall = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 8),
    new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.68, metalness: 0.04 })
  );
  backWall.position.set(0, 2.2, -3.7);
  group.add(backWall);

  const crossMat = new THREE.MeshBasicMaterial({ color: 0x0d9488 });
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.05), crossMat);
  crossV.position.set(0, 2.2, -3.6);
  group.add(crossV);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.05), crossMat);
  crossH.position.set(0, 2.2, -3.6);
  group.add(crossH);
  addLightHaloSprite(group, 0, 2.2, -3.55, 1.35, 0x2dd4bf, 0.34);

  // Subtle frosted partition divider panel on left side (no blur/clearcoat!)
  const frostedMat = new THREE.MeshStandardMaterial({
    color: 0xdff6fa,
    transparent: true,
    opacity: 0.24,
    roughness: 0.85,
    metalness: 0.05,
    depthWrite: false,
  });
  const divider = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.55, 0.04), frostedMat);
  divider.position.set(-2.15, 0.78, -0.55);
  group.add(divider);

  // Rear pharmacy shelving + instanced prescription vials & medical binders
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x9fb8bf, roughness: 0.48, metalness: 0.22 });
  const dummy = new THREE.Object3D();
  for (let row = 0; row < 3; row++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.05, 0.38), shelfMat);
    shelf.position.set(0, 0.55 + row * 0.72, -3.28);
    group.add(shelf);
  }

  const vialMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.1 });
  const vials = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.08, 0.24, 10), vialMat, 18);
  const vColors = [0xd97706, 0xe0f2fe, 0x0d9488, 0x94a3b8];
  const color = new THREE.Color();
  for (let i = 0; i < 18; i++) {
    const row = i % 2;
    const col = Math.floor(i / 2);
    dummy.position.set(-2.2 + col * 0.55, 0.7 + row * 0.72, -3.26);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.82 + (i % 3) * 0.16, 1);
    dummy.updateMatrix();
    vials.setMatrixAt(i, dummy.matrix);
    color.setHex(vColors[i % vColors.length]);
    vials.setColorAt(i, color);
  }
  vials.instanceMatrix.needsUpdate = true;
  if (vials.instanceColor) vials.instanceColor.needsUpdate = true;
  group.add(vials);

  const binders = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.16, 0.44, 0.3),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.05 }),
    8
  );
  const bColors = [0x0f766e, 0x334155, 0x1e3a5f, 0x475569];
  for (let i = 0; i < 8; i++) {
    dummy.position.set(-1.6 + i * 0.42, 2.24, -3.26);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    binders.setMatrixAt(i, dummy.matrix);
    color.setHex(bColors[i % bColors.length]);
    binders.setColorAt(i, color);
  }
  binders.instanceMatrix.needsUpdate = true;
  if (binders.instanceColor) binders.instanceColor.needsUpdate = true;
  group.add(binders);

  // Clean overhead linear cool-white fixture bar
  const lampBar = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 0.05, 0.2),
    new THREE.MeshBasicMaterial({ color: 0xecfeff })
  );
  lampBar.position.set(0, 3.05, -0.7);
  group.add(lampBar);

  return {
    id: "clinic_pharmacy_counter",
    group,
    update: () => {},
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 10: port_customs_dock ----------

function makeCorrugatedTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#2b3340";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 24) {
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(x, 0, 8, h);
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.fillRect(x + 8, 0, 6, h);
      }
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle = rng() < 0.5 ? "rgba(0,0,0,0.08)" : "rgba(180,150,120,0.04)";
        ctx.fillRect(rng() * w, rng() * h, 2, 4);
      }
    },
    true,
    [8, 4]
  );
}

function buildPortCustomsDock(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const steelTex = makeConcreteOrStoneTex("#4e5966", "#353e47", seed + 100, [3, 1.5], false);
  const corrTex = makeCorrugatedTex(seed + 101);

  const deckMat = new THREE.MeshStandardMaterial({ map: steelTex, roughness: 0.64, metalness: 0.38 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.44, metalness: 0.74 });
  const wallMat = new THREE.MeshStandardMaterial({ map: corrTex, roughness: 0.7, metalness: 0.38 });

  // Heavy steel inspection table (rear edge z = -0.58)
  group.add(buildInstancedCounter(deckMat, ironMat, ironMat, 8.6, 1.78, 0.16, 0.31));

  // Instanced yellow/black caution stripe blocks along front table lip
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const stripes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, 0.055, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    16
  );
  for (let i = 0; i < 16; i++) {
    dummy.position.set(-3.15 + i * 0.42, -0.045, 1.81);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stripes.setMatrixAt(i, dummy.matrix);
    color.setHex(i % 2 === 0 ? 0xf59e0b : 0x111827);
    stripes.setColorAt(i, color);
  }
  stripes.instanceMatrix.needsUpdate = true;
  if (stripes.instanceColor) stripes.instanceColor.needsUpdate = true;
  group.add(stripes);

  // Corrugated cargo bay wall
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), wallMat);
  backWall.position.set(0, 2.4, -5.2);
  group.add(backWall);

  // Instanced background shipping containers stacked across dock
  const containerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.35 });
  const containers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3, 1.15, 1.2), containerMat, 6);
  const cCoords: readonly [number, number, number, number][] = [
    [-2.5, 0.2, -3.7, 0x991b1b],
    [-2.5, 1.38, -3.7, 0x1e3a5f],
    [2.5, 0.2, -3.7, 0x0f766e],
    [2.5, 1.38, -3.7, 0xb45309],
    [0.0, 0.2, -4.3, 0x374151],
    [0.0, 1.38, -4.3, 0x7c2d12],
  ];
  cCoords.forEach(([x, y, z, hex], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    containers.setMatrixAt(i, dummy.matrix);
    color.setHex(hex);
    containers.setColorAt(i, color);
  });
  containers.instanceMatrix.needsUpdate = true;
  if (containers.instanceColor) containers.instanceColor.needsUpdate = true;
  group.add(containers);

  // Overhead gantry truss crossbeam + upright legs
  const truss = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.28, 0.28), ironMat);
  truss.position.set(0, 3.15, -2.5);
  group.add(truss);
  const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 5.2, 0.24), ironMat, 2);
  [-3.8, 3.8].forEach((lx, i) => {
    dummy.position.set(lx, 0.7, -2.5);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    legs.setMatrixAt(i, dummy.matrix);
  });
  legs.instanceMatrix.needsUpdate = true;
  group.add(legs);

  // Overhead amber high-bay floodlight strip
  const bayLight = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.04, 0.16),
    new THREE.MeshBasicMaterial({ color: 0xffd28c })
  );
  bayLight.position.set(0, 2.98, -0.6);
  group.add(bayLight);
  addLightHaloSprite(group, 0, 2.92, -0.6, 1.65, 0xffd28c, 0.32);

  return {
    id: "port_customs_dock",
    group,
    update: () => {},
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 11: treasury_audit_room ----------

function makeFederalSealTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    const cx = w / 2;
    const cy = h / 2;

    // Deep federal navy-charcoal background disc
    const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, w * 0.49);
    bg.addColorStop(0.0, "#1c2a3a");
    bg.addColorStop(0.72, "#101a26");
    bg.addColorStop(1.0, "#090f17");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle brushed grain
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = rng() < 0.5 ? "rgba(255,215,130,0.03)" : "rgba(0,0,0,0.09)";
      ctx.fillRect(rng() * w, rng() * h, 14, 1.5);
    }

    // Concentric antique brass rings
    ctx.strokeStyle = "#cfa04d";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#9d7530";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 198, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#e0ba6c";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, 146, 0, Math.PI * 2);
    ctx.stroke();

    // Radial laurel/key ticks around outer ring (zero illegible text)
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r0 = i % 3 === 0 ? 162 : 170;
      const r1 = 188;
      ctx.strokeStyle = i % 3 === 0 ? "#e4be73" : "#a88038";
      ctx.lineWidth = i % 3 === 0 ? 6 : 3.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Subtle balanced compass star + shield emblem
    ctx.fillStyle = "#c89742";
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 === 0 ? 112 : 46;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Inner recessed shield cutout
    ctx.fillStyle = "#162536";
    ctx.strokeStyle = "#e7c77f";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy - 48);
    ctx.lineTo(cx + 46, cy - 48);
    ctx.lineTo(cx + 42, cy + 8);
    ctx.quadraticCurveTo(cx + 32, cy + 48, cx, cy + 62);
    ctx.quadraticCurveTo(cx - 32, cy + 48, cx - 42, cy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Balance bar motif inside shield
    ctx.strokeStyle = "#e7c77f";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy - 12);
    ctx.lineTo(cx + 26, cy - 12);
    ctx.moveTo(cx, cy - 28);
    ctx.lineTo(cx, cy + 32);
    ctx.moveTo(cx - 18, cy + 32);
    ctx.lineTo(cx + 18, cy + 32);
    ctx.stroke();
  });
}

function buildTreasuryAuditRoom(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const walnutTex = makeWoodTex("#573723", "#2b190d", seed + 110, [3, 1.4]);
  const oakPanelTex = makeWoodTex("#694a33", "#382416", seed + 111, [4, 2]);
  const sealTex = makeFederalSealTex(seed + 112);

  // MeshStandardMaterial ONLY — zero clearcoat / zero sheen!
  const walnutMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    roughness: 0.48,
    metalness: 0.06,
  });
  const oakMat = new THREE.MeshStandardMaterial({
    map: oakPanelTex,
    roughness: 0.68,
    metalness: 0.04,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99a44,
    roughness: 0.34,
    metalness: 0.84,
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x22150e,
    roughness: 0.72,
    metalness: 0.08,
  });

  // Grounded walnut CPA / federal audit desk (rear edge z = -0.58 clears standing shopper)
  group.add(buildInstancedCounter(walnutMat, brassMat, skirtMat, 8.6, 1.78, 0.14, 0.31));

  // Brass inlaid trim rails flush on top of walnut desk
  const dummy = new THREE.Object3D();
  const inlayStrips = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.012, 1), brassMat, 4);
  const inlays: readonly [number, number, number, number, number][] = [
    [0, -0.36, 7.6, 0.026, 0],
    [0, 1.06, 7.6, 0.026, 0],
    [-2.12, 0.35, 0.024, 1.38, 0],
    [2.12, 0.35, 0.024, 1.38, 0],
  ];
  inlays.forEach(([ix, iz, sx, sz], i) => {
    dummy.position.set(ix, 0.006, iz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    inlayStrips.setMatrixAt(i, dummy.matrix);
  });
  inlayStrips.instanceMatrix.needsUpdate = true;
  group.add(inlayStrips);

  // Subtle emerald-forest leather blotter pad flush inside brass inlay frame
  const blotter = new THREE.Mesh(
    new THREE.BoxGeometry(3.56, 0.008, 1.24),
    new THREE.MeshStandardMaterial({ color: 0x132b22, roughness: 0.86, metalness: 0.02 })
  );
  blotter.position.set(0, 0.004, 0.2);
  blotter.receiveShadow = true;
  group.add(blotter);

  // Rear paneled oak wall
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), oakMat);
  backWall.position.set(0, 2.5, -4.2);
  group.add(backWall);

  // Instanced oak wainscoting stiles, dado rail, and cornice trim
  const panelTrimMat = new THREE.MeshStandardMaterial({
    color: 0x352216,
    roughness: 0.62,
    metalness: 0.05,
  });
  const stiles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 5.8, 0.12), panelTrimMat, 10);
  for (let i = 0; i < 10; i++) {
    dummy.position.set(-4.5 + i * 1.0, 2.1, -4.12);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stiles.setMatrixAt(i, dummy.matrix);
  }
  stiles.instanceMatrix.needsUpdate = true;
  group.add(stiles);

  const dadoRail = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.12, 0.16), brassMat);
  dadoRail.position.set(0, 0.62, -4.08);
  group.add(dadoRail);

  const corniceRail = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.16, 0.22), panelTrimMat);
  corniceRail.position.set(0, 3.05, -4.02);
  group.add(corniceRail);

  // Subtle federal seal medallion centered on rear oak paneling
  const sealGroup = new THREE.Group();
  sealGroup.position.set(0, 1.82, -4.04);
  const sealRim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.055, 10, 28), brassMat);
  sealGroup.add(sealRim);
  const sealDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.73, 0.73, 0.06, 28),
    new THREE.MeshStandardMaterial({ map: sealTex, roughness: 0.44, metalness: 0.48 })
  );
  sealDisc.rotation.x = Math.PI / 2;
  sealGroup.add(sealDisc);
  group.add(sealGroup);

  // Flanking paneled oak bookshelves + instanced shelves & bound tax/ledger books
  const shelfFrames = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), panelTrimMat, 14);
  const rng = mulberry32(seed + 115);
  const bookTransforms: { x: number; y: number; z: number; sx: number; sy: number; rz: number }[] = [];
  let frameIdx = 0;

  for (const side of [-1, 1] as const) {
    const bx = side * 2.7;
    // Outer carcass back/sides + 4 shelves packed into 1 InstancedMesh
    const carcases: readonly [number, number, number, number, number, number][] = [
      [bx, 1.32, -3.62, 2.08, 3.24, 0.08],
      [bx - 1.0, 1.32, -3.44, 0.08, 3.24, 0.42],
      [bx + 1.0, 1.32, -3.44, 0.08, 3.24, 0.42],
    ];
    for (const [fx, fy, fz, sx, sy, sz] of carcases) {
      dummy.position.set(fx, fy, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      shelfFrames.setMatrixAt(frameIdx++, dummy.matrix);
    }

    for (let row = 0; row < 4; row++) {
      const sy = 0.28 + row * 0.68;
      dummy.position.set(bx, sy, -3.42);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(2.08, 0.055, 0.44);
      dummy.updateMatrix();
      shelfFrames.setMatrixAt(frameIdx++, dummy.matrix);

      // Populate bound ledger / tax code volumes along each shelf
      let cursorX = bx - 0.86;
      while (cursorX < bx + 0.82) {
        const bw = 0.075 + rng() * 0.055;
        const bh = 0.34 + rng() * 0.16;
        const tilt = rng() < 0.09 ? (rng() - 0.5) * 0.14 : 0;
        bookTransforms.push({
          x: cursorX + bw * 0.5,
          y: sy + 0.028 + bh * 0.5,
          z: -3.38 + (rng() - 0.5) * 0.05,
          sx: bw * 0.92,
          sy: bh,
          rz: tilt,
        });
        cursorX += bw + 0.012 + (rng() < 0.08 ? 0.04 : 0);
      }
    }
  }
  shelfFrames.instanceMatrix.needsUpdate = true;
  group.add(shelfFrames);

  const ledgerPalette = [
    0x6b2121, // oxblood
    0x1e3a5f, // federal navy
    0x1f4f3d, // treasury green
    0x334155, // slate buckram
    0x7c5c36, // tan calfskin
    0x592836, // burgundy
  ];
  const books = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 0.26),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.05 }),
    bookTransforms.length
  );
  const color = new THREE.Color();
  bookTransforms.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, 0, b.rz);
    dummy.scale.set(b.sx, b.sy, 1);
    dummy.updateMatrix();
    books.setMatrixAt(i, dummy.matrix);
    color.setHex(ledgerPalette[(i + Math.floor(rng() * 2)) % ledgerPalette.length]);
    books.setColorAt(i, color);
  });
  books.instanceMatrix.needsUpdate = true;
  if (books.instanceColor) books.instanceColor.needsUpdate = true;
  group.add(books);

  // Banker lamps on far rear desk corners with emerald green glass shade + green bounce accent
  const greenGlassMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x059669,
    emissiveIntensity: 0.78,
    roughness: 0.34,
    metalness: 0.08,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
  const bouncePoolMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });

  for (const sx of [-1, 1] as const) {
    const lx = sx * 2.38;
    const lz = -0.34;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.05, 14), brassMat);
    base.position.set(lx, 0.025, lz);
    group.add(base);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.56, 8), brassMat);
    stem.position.set(lx, 0.31, lz);
    group.add(stem);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.44, 12, 1, false, 0, Math.PI), greenGlassMat);
    shade.rotation.z = Math.PI / 2;
    shade.rotation.y = Math.PI;
    shade.position.set(lx, 0.58, lz + 0.03);
    group.add(shade);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.08), bulbMat);
    bulb.position.set(lx, 0.54, lz + 0.03);
    group.add(bulb);

    // Subtle green-glass bounce accent pool on desk surface (zero extra PointLight cost)
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.46, 18), bouncePoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(lx, 0.008, lz + 0.16);
    group.add(pool);
  }

  // Subtle warm cornice uplight strip across top of paneling
  const corniceGlow = new THREE.Mesh(
    new THREE.BoxGeometry(8.6, 0.04, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xffdfa0 })
  );
  corniceGlow.position.set(0, 2.92, -3.96);
  group.add(corniceGlow);

  return {
    id: "treasury_audit_room",
    group,
    update: (time, beat) => {
      const pulse = beat === "xray" ? 0.62 + 0.18 * Math.sin(time * 2.8) : 0.78;
      greenGlassMat.emissiveIntensity = pulse;
      bouncePoolMat.opacity = beat === "xray" ? 0.18 : 0.14;
    },
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Environment 12: suburban_street_plot ----------

function makeBlueprintMatTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#10283d";
    ctx.fillRect(0, 0, w, h);

    // Subtle matte cutting-mat texture grain
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = rng() < 0.5 ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.06)";
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }

    // Minor drafting grid
    ctx.strokeStyle = "rgba(125, 211, 252, 0.14)";
    ctx.lineWidth = 1;
    const minor = 16;
    for (let p = minor; p < w; p += minor) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(w, p);
      ctx.stroke();
    }

    // Major architectural grid
    ctx.strokeStyle = "rgba(125, 211, 252, 0.34)";
    ctx.lineWidth = 2;
    const major = 64;
    for (let p = major; p < w; p += major) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(w, p);
      ctx.stroke();
    }

    // Dashed parcel lot outlines (pure geometric lines, zero unreadable fake labels)
    ctx.strokeStyle = "rgba(251, 191, 36, 0.36)";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(48, 48, 176, 176);
    ctx.strokeRect(288, 48, 176, 176);
    ctx.strokeRect(48, 288, 416, 176);
    ctx.setLineDash([]);

    // Outer frame + registration ticks
    ctx.strokeStyle = "rgba(186, 230, 253, 0.56)";
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, w - 24, h - 24);
  });
}

function buildSuburbanStreetPlot(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const slateTex = makeConcreteOrStoneTex("#324052", "#516580", seed + 120, [3, 1.4], true);
  const matTex = makeBlueprintMatTex(seed + 121);

  // MeshStandardMaterial ONLY — zero clearcoat / zero sheen!
  const slateMat = new THREE.MeshStandardMaterial({
    map: slateTex,
    roughness: 0.56,
    metalness: 0.16,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x8ea0b5,
    roughness: 0.36,
    metalness: 0.74,
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x202b3a,
    roughness: 0.82,
    metalness: 0.12,
  });

  // Dark slate architectural plotting counter (rear edge z = -0.58 clears standing shopper)
  group.add(buildInstancedCounter(slateMat, trimMat, skirtMat, 8.6, 1.78, 0.14, 0.31));

  // Recessed blueprint cutting-mat grid seated flush on counter top
  const blueprintMat = new THREE.Mesh(
    new THREE.BoxGeometry(3.88, 0.008, 1.28),
    new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.84, metalness: 0.04 })
  );
  blueprintMat.position.set(0, 0.004, 0.16);
  blueprintMat.receiveShadow = true;
  group.add(blueprintMat);

  // Thin aluminum recessed border rails around blueprint cutting-mat (1 InstancedMesh)
  const dummy = new THREE.Object3D();
  const matFrame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.016, 1), trimMat, 4);
  const borderParts: readonly [number, number, number, number][] = [
    [0, -0.49, 3.96, 0.036],
    [0, 0.81, 3.96, 0.036],
    [-1.96, 0.16, 0.036, 1.336],
    [1.96, 0.16, 0.036, 1.336],
  ];
  borderParts.forEach(([bx, bz, sx, sz], i) => {
    dummy.position.set(bx, 0.006, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    matFrame.setMatrixAt(i, dummy.matrix);
  });
  matFrame.instanceMatrix.needsUpdate = true;
  group.add(matFrame);

  // Brass drafting scale bar + rolled blueprint tubes parked on outer rear counter corners
  const brassBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.022, 0.065),
    new THREE.MeshStandardMaterial({ color: 0xc99a44, roughness: 0.36, metalness: 0.8 })
  );
  brassBar.position.set(-2.32, 0.011, -0.34);
  brassBar.rotation.y = 0.08;
  group.add(brassBar);

  const rollGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.05, 12);
  rollGeo.rotateZ(Math.PI / 2);
  const rolls = new THREE.InstancedMesh(
    rollGeo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.04 }),
    3
  );
  const color = new THREE.Color();
  const rollCoords: readonly [number, number, number, number, number][] = [
    [2.52, 0.055, -0.34, 0.12, 0xdbeafe],
    [2.58, 0.055, -0.21, 0.08, 0x93c5fd],
    [2.54, 0.145, -0.28, 0.1, 0xe2e8f0],
  ];
  rollCoords.forEach(([rx, ry, rz, rotY, hex], i) => {
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    rolls.setMatrixAt(i, dummy.matrix);
    color.setHex(hex);
    rolls.setColorAt(i, color);
  });
  rolls.instanceMatrix.needsUpdate = true;
  if (rolls.instanceColor) rolls.instanceColor.needsUpdate = true;
  group.add(rolls);

  // Miniature suburban terrain plinth & daylight/dusk street strip behind counter
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 14),
    new THREE.MeshStandardMaterial({ color: 0x283a4d, roughness: 0.9, metalness: 0.04 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.45, -7.2);
  group.add(ground);

  // Receding neighborhood street asphalt + sidewalk curbs
  const street = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.03, 12.0),
    new THREE.MeshStandardMaterial({ color: 0x1e2633, roughness: 0.86, metalness: 0.05 })
  );
  street.position.set(0, -0.435, -7.0);
  group.add(street);

  // Instanced miniature suburban houses (bodies + pitched gable roofs + glowing warm windows)
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-0.56, 0);
  roofShape.lineTo(0, 0.44);
  roofShape.lineTo(0.56, 0);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 0.92, bevelEnabled: false });
  roofGeo.translate(0, 0, -0.46);
  roofGeo.computeVertexNormals();

  interface HouseSpec {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    ry: number;
    wallHex: number;
    roofHex: number;
  }
  const houses: HouseSpec[] = [
    // Left street front row
    { x: -1.85, z: -2.8, w: 0.92, h: 0.72, d: 0.84, ry: Math.PI / 2, wallHex: 0x6b788a, roofHex: 0x2b3b52 },
    { x: -1.95, z: -4.2, w: 1.06, h: 0.92, d: 0.86, ry: Math.PI / 2, wallHex: 0x85786a, roofHex: 0x3b3633 },
    { x: -1.88, z: -5.7, w: 0.96, h: 0.78, d: 0.82, ry: Math.PI / 2, wallHex: 0x5c728a, roofHex: 0x263547 },
    { x: -1.96, z: -7.2, w: 1.02, h: 0.88, d: 0.86, ry: Math.PI / 2, wallHex: 0x736d68, roofHex: 0x2e343d },
    // Left outer row
    { x: -3.55, z: -3.3, w: 1.12, h: 1.05, d: 0.94, ry: 0.14, wallHex: 0x52657a, roofHex: 0x253242 },
    { x: -3.7, z: -5.1, w: 1.18, h: 1.14, d: 0.96, ry: -0.06, wallHex: 0x706358, roofHex: 0x332d28 },
    { x: -3.65, z: -6.9, w: 1.08, h: 0.98, d: 0.92, ry: 0.08, wallHex: 0x4c627d, roofHex: 0x222d3b },
    // Right street front row
    { x: 1.85, z: -2.9, w: 0.96, h: 0.76, d: 0.86, ry: -Math.PI / 2, wallHex: 0x737d8c, roofHex: 0x2e3645 },
    { x: 1.94, z: -4.35, w: 1.04, h: 0.96, d: 0.86, ry: -Math.PI / 2, wallHex: 0x62778c, roofHex: 0x253342 },
    { x: 1.86, z: -5.85, w: 0.98, h: 0.82, d: 0.84, ry: -Math.PI / 2, wallHex: 0x827163, roofHex: 0x36302a },
    { x: 1.98, z: -7.35, w: 1.08, h: 0.9, d: 0.88, ry: -Math.PI / 2, wallHex: 0x556a80, roofHex: 0x253445 },
    // Right outer row
    { x: 3.55, z: -3.45, w: 1.16, h: 1.08, d: 0.94, ry: -0.1, wallHex: 0x637080, roofHex: 0x27313d },
    { x: 3.68, z: -5.2, w: 1.1, h: 1.02, d: 0.92, ry: 0.06, wallHex: 0x566c82, roofHex: 0x223040 },
    { x: 3.62, z: -7.0, w: 1.14, h: 1.12, d: 0.96, ry: -0.05, wallHex: 0x70675e, roofHex: 0x2e2925 },
  ];

  const houseBodies = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.04 }),
    houses.length
  );
  const houseRoofs = new THREE.InstancedMesh(
    roofGeo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.1 }),
    houses.length
  );
  const windows = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.16, 0.18, 0.025),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    houses.length * 2
  );

  const forward = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  houses.forEach((h, i) => {
    // House body grounded flush on y = -0.45 terrain plinth
    dummy.position.set(h.x, -0.45 + h.h * 0.5, h.z);
    dummy.rotation.set(0, h.ry, 0);
    dummy.scale.set(h.w, h.h, h.d);
    dummy.updateMatrix();
    houseBodies.setMatrixAt(i, dummy.matrix);
    color.setHex(h.wallHex);
    houseBodies.setColorAt(i, color);

    // Pitched gable roof seated cleanly atop house wall
    dummy.position.set(h.x, -0.45 + h.h, h.z);
    dummy.rotation.set(0, h.ry, 0);
    dummy.scale.set(h.w * 1.02, 0.78 + (i % 3) * 0.1, h.d * 1.04);
    dummy.updateMatrix();
    houseRoofs.setMatrixAt(i, dummy.matrix);
    color.setHex(h.roofHex);
    houseRoofs.setColorAt(i, color);

    // Twin warm glowing windows on facade facing camera/street
    forward.set(Math.sin(h.ry), 0, Math.cos(h.ry));
    sideVec.set(Math.cos(h.ry), 0, -Math.sin(h.ry));
    for (let wi = 0; wi < 2; wi++) {
      const sign = wi === 0 ? -1 : 1;
      dummy.position.set(
        h.x + forward.x * (h.d * 0.51) + sideVec.x * (sign * h.w * 0.23),
        -0.45 + h.h * 0.52,
        h.z + forward.z * (h.d * 0.51) + sideVec.z * (sign * h.w * 0.23)
      );
      dummy.rotation.set(0, h.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      windows.setMatrixAt(i * 2 + wi, dummy.matrix);
      color.setHex((i + wi) % 3 === 0 ? 0xfbbf24 : 0xfde68a);
      windows.setColorAt(i * 2 + wi, color);
    }
  });
  houseBodies.instanceMatrix.needsUpdate = true;
  if (houseBodies.instanceColor) houseBodies.instanceColor.needsUpdate = true;
  houseRoofs.instanceMatrix.needsUpdate = true;
  if (houseRoofs.instanceColor) houseRoofs.instanceColor.needsUpdate = true;
  windows.instanceMatrix.needsUpdate = true;
  if (windows.instanceColor) windows.instanceColor.needsUpdate = true;
  group.add(houseBodies, houseRoofs, windows);

  // Miniature streetlamp silhouettes & warm lantern globes lining receding street (2 InstancedMesh draw calls)
  const lampCount = 8;
  const lampPosts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.022, 0.032, 1.38, 8),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 }),
    lampCount
  );
  const lampGlobes = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.068, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffdf9e }),
    lampCount
  );
  for (let i = 0; i < 4; i++) {
    const lz = -2.45 - i * 1.65;
    for (let s = 0; s < 2; s++) {
      const idx = i * 2 + s;
      const lx = s === 0 ? -0.96 : 0.96;
      dummy.position.set(lx, -0.45 + 0.69, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampPosts.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(lx, -0.45 + 1.4, lz);
      dummy.updateMatrix();
      lampGlobes.setMatrixAt(idx, dummy.matrix);
    }
  }
  lampPosts.instanceMatrix.needsUpdate = true;
  lampGlobes.instanceMatrix.needsUpdate = true;
  group.add(lampPosts, lampGlobes);

    // Warm atmospheric pool + contact anchor ring so lanterns glow and cast soft sidewalk bounce
    for (let i = 0; i < 4; i++) {
      const lz = -2.45 - i * 1.65;
      for (const lx of [-0.96, 0.96] as const) {
        addLightHaloSprite(group, lx, -0.45 + 1.4, lz, 0.56, 0xffe4a8, 0.36);
      }
    }
    return {
    id: "suburban_street_plot",
    group,
    update: (time, beat) => {
      const glow = beat === "xray" ? 0.88 + 0.12 * Math.sin(time * 2.2) : 1.0;
      (lampGlobes.material as THREE.MeshBasicMaterial).color.setRGB(
        1.0 * glow,
        0.875 * glow,
        0.62 * glow
      );
    },
    setVisible: (v) => {
      group.visible = v;
    },
  };
}

// ---------- Factory ----------

export function createEnvironment(
  envId: EnvironmentId,
  seed = 101
): EnvironmentRig {
  switch (envId) {
    case "grocery_aisle":
      return buildGroceryAisle(seed);
    case "bank_vault_desk":
      return buildBankVaultDesk(seed);
    case "datacenter_aisle":
      return buildDatacenterAisle(seed);
    case "subscription_office":
      return buildSubscriptionOffice(seed);
    case "warehouse_scale_bay":
      return buildWarehouseScaleBay(seed);
    case "trading_floor_wall":
      return buildTradingFloorWall(seed);
    case "airport_gate_desk":
      return buildAirportGateDesk(seed);
    case "clinic_pharmacy_counter":
      return buildClinicPharmacyCounter(seed);
    case "port_customs_dock":
      return buildPortCustomsDock(seed);
    case "treasury_audit_room":
      return buildTreasuryAuditRoom(seed);
    case "suburban_street_plot":
      return buildSuburbanStreetPlot(seed);
    case "retail_checkout":
    default:
      return buildRetailCheckout(seed);
  }
}

export function createAllEnvironments(
  seed = 101
): Map<EnvironmentId, EnvironmentRig> {
  const map = new Map<EnvironmentId, EnvironmentRig>();
  for (const id of ALL_ENV_IDS) {
    const rig = createEnvironment(id, seed);
    rig.setVisible(false);
    map.set(id, rig);
  }
  return map;
}
