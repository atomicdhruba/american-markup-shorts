import * as THREE from "three";
import { createCanvasTex, mulberry32 } from "./studioCore";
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
      ctx.fillStyle = "#242220";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 140; i++) {
        ctx.fillStyle =
          rng() < 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,235,210,0.03)";
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, 18 + rng() * 44, 0, Math.PI * 2);
        ctx.fill();
      }
      const step = 32;
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          ctx.fillStyle = "#0e0c0a";
          ctx.beginPath();
          ctx.arc(x, y, 4.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(180,175,165,0.14)";
          ctx.beginPath();
          ctx.arc(x + 1, y + 1.4, 3.6, 0.2, Math.PI - 0.2);
          ctx.fill();
        }
      }
    },
    true,
    [4, 2]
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
  const g = new THREE.Group();
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(width, thickness, depth),
    topMat
  );
  top.position.set(0, -thickness / 2, centerZ);
  top.receiveShadow = true;
  g.add(top);

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.04, 0.06, 0.05),
    edgeMat
  );
  trim.position.set(0, -0.04, centerZ + depth / 2 + 0.01);
  g.add(trim);

  const rearTrim = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.04, 0.055, 0.045),
    edgeMat
  );
  rearTrim.position.set(0, -0.04, centerZ - depth / 2 - 0.01);
  g.add(rearTrim);

  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.12, 1.8, Math.max(0.4, depth - 0.26)),
    skirtMat
  );
  skirt.position.set(0, -thickness - 0.9, centerZ);
  g.add(skirt);

  return g;
}

// ---------- Environment 1: retail_checkout ----------

function buildRetailCheckout(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const walnut = makeWoodTex("#3c2b22", "#1e140e", seed + 1, [3, 1.4]);
  const wallTex = makeTileGridTex("#1b2434", "#101724", 6, seed + 2, [4, 2]);

  const counterTopMat = new THREE.MeshStandardMaterial({
    map: walnut,
    roughness: 0.58,
    metalness: 0.06,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x627082,
    roughness: 0.36,
    metalness: 0.78,
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x171d28,
    roughness: 0.78,
    metalness: 0.12,
  });
  const backWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.85,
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

  // Wainscot rail along back wall
  const rail = new THREE.Mesh(new THREE.BoxGeometry(16, 0.1, 0.08), metalMat);
  rail.position.set(0, 1.05, -4.55);
  group.add(rail);

  // Flanking impulse-buy gondola shelves + InstancedMesh unbranded retail snack boxes
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x222938, roughness: 0.65, metalness: 0.35 });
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
  }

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
  const floorTex = makeTileGridTex("#263240", "#161f2b", 8, seed + 10, [6, 6]);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x4b5868, roughness: 0.42, metalness: 0.72 });
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x202938, roughness: 0.62, metalness: 0.3 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xd4dde8, roughness: 0.48, metalness: 0.1 });

  // Grounded display counter / shelf plinth at y = 0 (rear edge z = -0.58 clears standing shopper)
  const displayMat = new THREE.MeshStandardMaterial({ color: 0x2a3545, roughness: 0.56, metalness: 0.25 });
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

  // Overhead fluorescent aisle strip fixtures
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
  const mahogany = makeWoodTex("#2c1c18", "#160d0a", seed + 30, [2.5, 1.4]);
  const marble = makeConcreteOrStoneTex("#1d232e", "#5b677c", seed + 31, [3, 2], true);

  const deskTopMat = new THREE.MeshStandardMaterial({
    map: mahogany,
    roughness: 0.44,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9963a,
    roughness: 0.3,
    metalness: 0.88,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x3b4352,
    roughness: 0.4,
    metalness: 0.8,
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

  // Iconic circular steel bank vault door silhouette on back wall
  const vaultGroup = new THREE.Group();
  vaultGroup.position.set(0.3, 1.25, -4.1);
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
  const floorTex = makeTileGridTex("#131d2e", "#080f1c", 6, seed + 40, [4, 4]);
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.56, metalness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.82 });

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
  const oakTex = makeWoodTex("#4a372a", "#261a12", seed + 50, [2.5, 1.2]);
  const matTex = makeDeskMatTex(seed + 51);
  const screenTex = makeBillingMonitorTex();

  const deskTopMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.56, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x262d3c, roughness: 0.48, metalness: 0.68 });
  const feltMat = new THREE.MeshStandardMaterial({ color: 0x151923, roughness: 0.92, metalness: 0.0 });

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
    new THREE.MeshStandardMaterial({ color: 0x5c4230, roughness: 0.66, metalness: 0.04 }),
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

  // Subtle coral linear wall accent strip behind upper wall
  const accentBar = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 0.045, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xff6b4a })
  );
  accentBar.position.set(0, 2.75, -3.26);
  group.add(accentBar);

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
  const concrete = makeConcreteOrStoneTex("#34302c", "#24201c", seed + 60, [3, 1.5], false);
  const pegTex = makePegboardTex(seed + 61);

  const benchMat = new THREE.MeshStandardMaterial({
    map: concrete,
    roughness: 0.78,
    metalness: 0.08,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262930,
    roughness: 0.44,
    metalness: 0.82,
  });
  const pegMat = new THREE.MeshStandardMaterial({
    map: pegTex,
    roughness: 0.86,
    metalness: 0.14,
  });

  // Workbench rear edge at z = -0.58 clears standing shopper
  group.add(buildInstancedCounter(benchMat, ironMat, ironMat, 8.6, 1.78, 0.16, 0.31));

  // Perforated pegboard backing wall
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), pegMat);
  backWall.position.set(0, 2.4, -3.6);
  group.add(backWall);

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
  const slateTex = makeConcreteOrStoneTex("#161d28", "#2d3c52", seed + 70, [3, 1.5], true);
  const railWood = makeWoodTex("#3b2318", "#1d100a", seed + 71, [3, 1]);

  const deskMat = new THREE.MeshStandardMaterial({
    map: slateTex,
    roughness: 0.48,
    metalness: 0.25,
  });
  const bevelMat = new THREE.MeshStandardMaterial({
    map: railWood,
    roughness: 0.46,
    metalness: 0.12,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.36,
    metalness: 0.78,
  });

  // Dark slate ticker desk + mahogany bevel rail (rear edge z = -0.58 clears shopper)
  group.add(buildInstancedCounter(deskMat, bevelMat, trimMat, 8.6, 1.78, 0.14, 0.31));

  // Matte curved acoustic backdrop wall framing trading floor depth
  const arcWall = new THREE.Mesh(
    new THREE.CylinderGeometry(6.2, 6.2, 5.4, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76),
    new THREE.MeshStandardMaterial({
      color: 0x0d1520,
      roughness: 0.88,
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
  const terrazzo = makeConcreteOrStoneTex("#343e4a", "#6e7d91", seed + 80, [4, 4], false);
  const podiumMat = new THREE.MeshStandardMaterial({ color: 0x1f3652, roughness: 0.48, metalness: 0.28 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x8fa1b8, roughness: 0.34, metalness: 0.82 });
  const deskTopMat = new THREE.MeshStandardMaterial({ color: 0xdbe3ec, roughness: 0.46, metalness: 0.08 });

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

  // Back terminal glass curtain wall + bright sky band
  const glassPane = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 6.2),
    new THREE.MeshBasicMaterial({ color: 0x264463 })
  );
  glassPane.position.set(0, 2.2, -5.6);
  group.add(glassPane);

  const horizonBand = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 1.8),
    new THREE.MeshBasicMaterial({ color: 0x4b77a3 })
  );
  horizonBand.position.set(0, 0.9, -5.56);
  group.add(horizonBand);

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

  // Instanced blue gate terminal seats behind boarding zone
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.65, metalness: 0.1 });
  const seatGeo = new THREE.BoxGeometry(0.56, 0.42, 0.48);
  const seats = new THREE.InstancedMesh(seatGeo, seatMat, 10);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 5; c++) {
      const idx = r * 5 + c;
      dummy.position.set(-2.6 + c * 1.3 + (r === 1 ? 0.3 : 0), -0.66, -3.2 - r * 1.05);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seats.setMatrixAt(idx, dummy.matrix);
    }
  }
  seats.instanceMatrix.needsUpdate = true;
  group.add(seats);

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
  const tileTex = makeTileGridTex("#21383f", "#142429", 6, seed + 90, [4, 2]);
  const counterMat = new THREE.MeshStandardMaterial({ color: 0xcbd5db, roughness: 0.42, metalness: 0.06 });
  const tealTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e606b, roughness: 0.46, metalness: 0.25 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x173138, roughness: 0.62, metalness: 0.14 });

  // Clean light-slate/teal clinical counter (rear edge z = -0.58)
  group.add(buildInstancedCounter(counterMat, tealTrimMat, skirtMat, 8.2, 1.78, 0.14, 0.31));

  // Tiled medical backing wall
  const backWall = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 8),
    new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.72, metalness: 0.04 })
  );
  backWall.position.set(0, 2.2, -3.7);
  group.add(backWall);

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
    [4, 2]
  );
}

function buildPortCustomsDock(seed: number): EnvironmentRig {
  const group = new THREE.Group();
  const steelTex = makeConcreteOrStoneTex("#31363d", "#22262b", seed + 100, [3, 1.5], false);
  const corrTex = makeCorrugatedTex(seed + 101);

  const deckMat = new THREE.MeshStandardMaterial({ map: steelTex, roughness: 0.68, metalness: 0.42 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x252b34, roughness: 0.48, metalness: 0.78 });
  const wallMat = new THREE.MeshStandardMaterial({ map: corrTex, roughness: 0.74, metalness: 0.42 });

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
    dummy.position.set(-3.15 + i * 0.42, -0.045, 1.21);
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

  return {
    id: "port_customs_dock",
    group,
    update: () => {},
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
