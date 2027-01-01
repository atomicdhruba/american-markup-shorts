import * as THREE from "three";
import { createClayCharacter, type ClayCharacterHandle } from "./clayCharacter";
import { cleanPropText, getCachedPropTexture } from "./propCanvas";
import {
  buildTaperedTube,
  clamp,
  createRoundedBoxGeometry,
  lerp,
  mulberry32,
  sstep,
} from "./studioCore";
import type {
  ActorPose,
  CameraBeat,
  CharacterMood,
  CharacterProp,
  CounterpartyRole,
  PovActionKind,
  PropItemProps,
} from "./types";

export interface StoryCastUpdateState {
  readonly time: number;
  readonly localProgress: number;
  readonly beat: CameraBeat;
  readonly actorPose: ActorPose;
  readonly counterpartyRole: CounterpartyRole;
  readonly povAction: PovActionKind;
  readonly mouthOpen: number;
  readonly payoff: number;
  readonly characterMood: CharacterMood;
  readonly characterProp: CharacterProp;
  readonly characterOutfitHex: string | null;
  readonly accentColor: string;
  readonly cameraQuat?: THREE.Quaternion;
  readonly propTitle?: string;
  readonly propMetric?: string;
  readonly propItems?: readonly PropItemProps[];
}

export interface StoryCastHandle {
  readonly root: THREE.Group;
  readonly update: (state: StoryCastUpdateState) => void;
}

// ---------------------------------------------------------------------------
// Supporting Counterparty Actor (reuses createClayCharacter + role accents)
// ---------------------------------------------------------------------------

interface RoleVisualSpec {
  readonly outfitHex: string;
  readonly hairHex: string;
  readonly pantsHex: string;
  readonly mood: CharacterMood;
  readonly prop: CharacterProp;
  readonly badgeLabel: string;
  readonly tieHex?: string;
  readonly lapelHex?: string;
  readonly shirtInsert?: boolean;
  readonly apron?: boolean;
  readonly labCoat?: boolean;
  readonly stethoscope?: boolean;
}

const ROLE_SPECS: Readonly<Record<Exclude<CounterpartyRole, "none">, RoleVisualSpec>> = {
  banker: {
    outfitHex: "#262c36",
    hairHex: "#2b211c",
    pantsHex: "#1b2029",
    mood: "smug",
    prop: "dossier",
    badgeLabel: "BANKER",
    tieHex: "#16a34a",
    lapelHex: "#cbd5e1",
    shirtInsert: true,
  },
  clerk: {
    outfitHex: "#3a5068",
    hairHex: "#3d2a20",
    pantsHex: "#252f3c",
    mood: "neutral",
    prop: "dossier",
    badgeLabel: "CLERK",
    apron: true,
  },
  executive: {
    outfitHex: "#14213d",
    hairHex: "#444244",
    pantsHex: "#0e172a",
    mood: "smug",
    prop: "dossier",
    badgeLabel: "EXEC",
    tieHex: "#eab308",
    lapelHex: "#f0c441",
    shirtInsert: true,
  },
  doctor: {
    outfitHex: "#eef2f6",
    hairHex: "#26201e",
    pantsHex: "#2b394a",
    mood: "skeptical",
    prop: "dossier",
    badgeLabel: "DR. BILLING",
    labCoat: true,
    stethoscope: true,
    shirtInsert: true,
  },
  official: {
    outfitHex: "#e9eef4",
    hairHex: "#4d4b4a",
    pantsHex: "#1e2430",
    mood: "skeptical",
    prop: "dossier",
    badgeLabel: "OFFICIAL",
    tieHex: "#dc2626",
    lapelHex: "#ca8a04",
  },
  friend: {
    outfitHex: "#b0603e",
    hairHex: "#3a2519",
    pantsHex: "#283952",
    mood: "worried",
    prop: "card",
    badgeLabel: "FRIEND",
  },
};

interface CounterpartyRig {
  readonly wrapper: THREE.Group;
  readonly actor: ClayCharacterHandle;
  readonly accentRoot: THREE.Group;
  readonly shirtInsertMesh: THREE.Mesh;
  readonly tieMesh: THREE.Group;
  readonly tieMat: THREE.MeshStandardMaterial;
  readonly lapelPin: THREE.Mesh;
  readonly lapelMat: THREE.MeshStandardMaterial;
  readonly apronGroup: THREE.Group;
  readonly coatTails: THREE.Group;
  readonly stethoscopeGroup: THREE.Group;
  readonly badgePlane: THREE.Mesh;
  readonly badgeMat: THREE.MeshStandardMaterial;
  lastRole: CounterpartyRole;
}

function makeNameBadgeTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const safe = cleanPropText(label, 14).toUpperCase() || "STAFF";
  return getCachedPropTexture(`cp_badge_${safe}_${accentHex}`, 256, 96, (ctx, w, h) => {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, w, 24);
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = "#0f172a";
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(safe, w * 0.5, h * 0.62, w - 24);
  });
}

function buildCounterpartyRig(seed: number): CounterpartyRig {
  const wrapper = new THREE.Group();
  wrapper.name = "counterpartyActor";
  // Deeper right-background across counter so arms/props never clip tabletop hero domes
  wrapper.position.set(0.76, -0.84, -1.12);
  wrapper.rotation.y = -0.56;

  const actor = createClayCharacter(seed + 77);
  wrapper.add(actor.root);

  // Hide protagonist MARKUP emblem so supporting cast looks authentic to their role
  const emblem = actor.root.getObjectByName("protagonistEmblem");
  if (emblem) {
    emblem.visible = false;
  }

  const upperBody = actor.root.getObjectByName("upperBody") ?? actor.root;
  const accentRoot = new THREE.Group();
  accentRoot.name = "roleAccents";
  upperBody.add(accentRoot);

  // Crisp white collared shirt V-insert (banker / executive / doctor)
  const shirtInsertMesh = new THREE.Mesh(
    createRoundedBoxGeometry(0.088, 0.165, 0.020, 0.008, 0.002),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.78, metalness: 0.0 })
  );
  shirtInsertMesh.position.set(0, 0.392, 0.118);
  shirtInsertMesh.rotation.x = -0.14;
  accentRoot.add(shirtInsertMesh);

  // Silk tie (knot + tapered blade)
  const tieMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    roughness: 0.42,
    metalness: 0.08,
  });
  const tieMesh = new THREE.Group();
  const tieKnot = new THREE.Mesh(
    createRoundedBoxGeometry(0.032, 0.028, 0.020, 0.006, 0.002),
    tieMat
  );
  tieKnot.position.set(0, 0.456, 0.128);
  tieMesh.add(tieKnot);
  const tieBlade = new THREE.Mesh(
    createRoundedBoxGeometry(0.034, 0.255, 0.011, 0.004, 0.0015),
    tieMat
  );
  tieBlade.position.set(0, 0.314, 0.136);
  tieBlade.rotation.x = -0.04;
  tieMesh.add(tieBlade);
  accentRoot.add(tieMesh);

  // Lapel pin / executive seal
  const lapelMat = new THREE.MeshStandardMaterial({
    color: 0xf0c441,
    roughness: 0.24,
    metalness: 0.86,
  });
  const lapelPin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.008, 12),
    lapelMat
  );
  lapelPin.rotation.x = Math.PI / 2;
  lapelPin.position.set(0.078, 0.386, 0.128);
  accentRoot.add(lapelPin);

  // Retail clerk dark slate apron
  const apronGroup = new THREE.Group();
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.88,
    metalness: 0.0,
  });
  const apronBib = new THREE.Mesh(
    createRoundedBoxGeometry(0.245, 0.42, 0.020, 0.012, 0.003),
    apronMat
  );
  apronBib.position.set(0, 0.185, 0.143);
  apronGroup.add(apronBib);
  const apronPocket = new THREE.Mesh(
    createRoundedBoxGeometry(0.18, 0.095, 0.012, 0.006, 0.002),
    new THREE.MeshStandardMaterial({ color: 0x2c3b50, roughness: 0.88 })
  );
  apronPocket.position.set(0, 0.088, 0.155);
  apronGroup.add(apronPocket);
  for (const sx of [-1, 1] as const) {
    const strap = new THREE.Mesh(
      createRoundedBoxGeometry(0.018, 0.12, 0.014, 0.004, 0.001),
      apronMat
    );
    strap.position.set(sx * 0.082, 0.435, 0.118);
    strap.rotation.x = -0.34;
    apronGroup.add(strap);
  }
  accentRoot.add(apronGroup);

  // Clinical doctor white lab-coat tails extending past waist belt
  const coatTails = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f6,
    roughness: 0.80,
    metalness: 0.0,
  });
  const coatBack = new THREE.Mesh(
    createRoundedBoxGeometry(0.355, 0.28, 0.056, 0.024, 0.008),
    coatMat
  );
  coatBack.position.set(0, -0.10, -0.072);
  coatTails.add(coatBack);
  for (const sx of [-1, 1] as const) {
    const sideSkirt = new THREE.Mesh(
      createRoundedBoxGeometry(0.145, 0.27, 0.155, 0.024, 0.006),
      coatMat
    );
    sideSkirt.position.set(sx * 0.118, -0.095, 0.018);
    coatTails.add(sideSkirt);
  }
  accentRoot.add(coatTails);

  // Doctor sculpted curved stethoscope
  const stethoscopeGroup = new THREE.Group();
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x18202c,
    roughness: 0.62,
    metalness: 0.1,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.24,
    metalness: 0.86,
  });
  const stethTube = new THREE.Mesh(
    buildTaperedTube(
      [
        new THREE.Vector3(-0.078, 0.34, 0.122),
        new THREE.Vector3(-0.078, 0.45, 0.072),
        new THREE.Vector3(0.0, 0.488, -0.078),
        new THREE.Vector3(0.078, 0.45, 0.072),
        new THREE.Vector3(0.072, 0.31, 0.132),
      ],
      0.0085,
      0.0085,
      10,
      26
    ).geometry,
    rubberMat
  );
  stethoscopeGroup.add(stethTube);
  const chestPiece = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.012, 16),
    chromeMat
  );
  chestPiece.rotation.x = Math.PI / 2;
  chestPiece.position.set(0.072, 0.305, 0.140);
  stethoscopeGroup.add(chestPiece);
  accentRoot.add(stethoscopeGroup);

  // Crisp chest name badge
  const badgeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.08,
  });
  const badgePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.078, 0.029), badgeMat);
  badgePlane.position.set(-0.086, 0.352, 0.141);
  badgePlane.rotation.set(-0.06, -0.22, 0);
  accentRoot.add(badgePlane);

  return {
    wrapper,
    actor,
    accentRoot,
    shirtInsertMesh,
    tieMesh,
    tieMat,
    lapelPin,
    lapelMat,
    apronGroup,
    coatTails,
    stethoscopeGroup,
    badgePlane,
    badgeMat,
    lastRole: "none",
  };
}

function applyCounterpartyRole(rig: CounterpartyRig, role: Exclude<CounterpartyRole, "none">): void {
  if (rig.lastRole === role) return;
  rig.lastRole = role;
  const spec = ROLE_SPECS[role];
  rig.actor.setAppearance({
    outfitHex: spec.outfitHex,
    hairHex: spec.hairHex,
    pantsHex: spec.pantsHex,
  });
  rig.shirtInsertMesh.visible = Boolean(spec.shirtInsert);
  rig.tieMesh.visible = Boolean(spec.tieHex);
  if (spec.tieHex) {
    rig.tieMat.color.set(spec.tieHex);
  }
  rig.lapelPin.visible = Boolean(spec.lapelHex);
  if (spec.lapelHex) {
    rig.lapelMat.color.set(spec.lapelHex);
  }
  rig.apronGroup.visible = Boolean(spec.apron);
  rig.coatTails.visible = Boolean(spec.labCoat);
  rig.stethoscopeGroup.visible = Boolean(spec.stethoscope);
  const badgeAccent = spec.tieHex ?? spec.lapelHex ?? "#2563eb";
  rig.badgeMat.map = makeNameBadgeTexture(spec.badgeLabel, badgeAccent);
  rig.badgeMat.needsUpdate = true;
  rig.badgePlane.visible = role !== "friend";
  rig.badgePlane.position.set(
    role === "clerk" ? -0.066 : -0.086,
    role === "clerk" ? 0.326 : 0.352,
    role === "clerk" ? 0.140 : 0.141
  );
}

// ---------------------------------------------------------------------------
// First-Person Articulated 5-Finger POV Hands (above desk y = 0.02..0.34, z = +0.20..+0.78)
// ---------------------------------------------------------------------------

interface PovFingerRig {
  readonly base: THREE.Group;
  readonly mid: THREE.Group;
}

interface PovHandRig {
  readonly root: THREE.Group;
  readonly sleevePivot: THREE.Group;
  readonly sleeveMat: THREE.MeshStandardMaterial;
  readonly cuffMat: THREE.MeshStandardMaterial;
  readonly shoulderAnchor: THREE.Vector3;
  readonly wrist: THREE.Group;
  readonly fingers: readonly PovFingerRig[]; // 0:index, 1:middle, 2:ring, 3:pinky
  readonly thumb: PovFingerRig;
}

const POV_UNIT_Z = new THREE.Vector3(0, 0, 1);
const POV_CUFF_OFFSET = new THREE.Vector3(0, 0, 0.092);
const _povCuffPos = new THREE.Vector3();
const _povSleeveDir = new THREE.Vector3();

function createPovSkinMaterials(seed: number): {
  skin: THREE.MeshStandardMaterial;
  nail: THREE.MeshStandardMaterial;
} {
  const map = getCachedPropTexture(`pov_skin_map_${seed}`, 256, 256, (ctx, w, h) => {
    const rng = mulberry32(seed + 19);
    ctx.fillStyle = "#ecb996";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle =
        rng() < 0.55 ? "rgba(222, 134, 108, 0.06)" : "rgba(255, 226, 200, 0.05)";
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h, 14 + rng() * 34, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = rng() < 0.5 ? "rgba(160,96,74,0.03)" : "rgba(255,235,220,0.03)";
      ctx.fillRect(rng() * w, rng() * h, 1.5, 1.5);
    }
  });
  return {
    skin: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map,
      roughness: 0.64,
      metalness: 0.0,
    }),
    nail: new THREE.MeshStandardMaterial({
      color: 0xf4cfb8,
      roughness: 0.36,
      metalness: 0.04,
    }),
  };
}

function buildArticulatedPovHand(
  side: -1 | 1,
  skinMat: THREE.MeshStandardMaterial,
  nailMat: THREE.MeshStandardMaterial,
  outfitHex: string
): PovHandRig {
  const root = new THREE.Group();
  const resolved = /^#[0-9a-fA-F]{6}$/.test(outfitHex) ? outfitHex : "#263c5e";
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved),
    roughness: 0.85,
    metalness: 0.0,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved).multiplyScalar(0.72),
    roughness: 0.88,
    metalness: 0.0,
  });

  // Sealed wrist cuff + rounded joint sphere so sleeve joins seamlessly under any wrist pitch
  const cuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.046, 0.036, 18),
    cuffMat
  );
  cuff.rotation.x = Math.PI / 2;
  cuff.scale.set(1.06, 1.0, 0.80);
  cuff.position.set(0, 0, 0.092);
  cuff.castShadow = true;
  root.add(cuff);

  const cuffCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.043, 14, 10),
    sleeveMat
  );
  cuffCap.scale.set(1.02, 0.82, 0.90);
  cuffCap.position.set(0, 0, 0.095);
  cuffCap.castShadow = true;
  root.add(cuffCap);

  // Separate closed tapered forearm sleeve driven in povRig space from cuff to off-screen shoulder anchor
  // (keeps sleeves aimed downward/rear past the portrait frustum regardless of wrist rotation.x!)
  const sleevePivot = new THREE.Group();
  sleevePivot.name = side === -1 ? "povLeftSleeve" : "povRightSleeve";
  const sleeveGeo = new THREE.CylinderGeometry(0.078, 0.043, 1.0, 20, 1, false);
  sleeveGeo.rotateX(Math.PI / 2);
  sleeveGeo.translate(0, 0, 0.5);
  const sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
  sleeve.scale.set(1.02, 0.84, 1.0);
  sleeve.castShadow = true;
  sleeve.receiveShadow = true;
  sleevePivot.add(sleeve);

  // Anchor slightly above tabletop height (y=0.14, z=2.22) so straight sleeves never dip through y=0 counters while still exiting well below the portrait bottom edge (Y>2020)
  const shoulderAnchor = new THREE.Vector3(side * 0.50, 0.14, 2.22);

  // Smooth wrist bridge into palm
  const wristBridge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.036, 0.092, 16),
    skinMat
  );
  wristBridge.rotation.x = Math.PI / 2;
  wristBridge.scale.set(1.04, 1.0, 0.72);
  wristBridge.position.set(0, 0, 0.046);
  wristBridge.castShadow = true;
  root.add(wristBridge);

  const wrist = new THREE.Group();
  root.add(wrist);

  // Organic contoured palm extending along -Z (forward away from viewer), dorsal up (+Y)
  const palmGeo = createRoundedBoxGeometry(0.082, 0.028, 0.088, 0.014, 0.008);
  const pPos = palmGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    const px = pPos.getX(i);
    const py = pPos.getY(i);
    const pz = pPos.getZ(i);
    const knuckleW = sstep(0.04, -0.04, pz);
    pPos.setX(i, px * lerp(0.84, 1.08, knuckleW));
    // Gentle palmar arch underneath
    if (py < 0) {
      pPos.setY(i, py + Math.exp(-Math.pow(px / 0.028, 2)) * 0.003);
    }
  }
  palmGeo.computeVertexNormals();
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.set(0, 0, -0.040);
  palm.castShadow = true;
  palm.receiveShadow = true;
  wrist.add(palm);

  // 4 articulated fingers (index -> pinky): positive rotation.x lifts, negative curls DOWN (-Y)
  const fingerX = [side * -0.030, side * -0.010, side * 0.010, side * 0.028];
  const seg1 = [0.036, 0.042, 0.038, 0.030];
  const seg2 = [0.028, 0.031, 0.028, 0.022];
  const rads = [0.0088, 0.0090, 0.0084, 0.0072];
  const fingers: PovFingerRig[] = [];

  for (let i = 0; i < 4; i++) {
    const base = new THREE.Group();
    base.position.set(fingerX[i], 0.002, -0.078 + Math.abs(i - 1) * 0.004);
    wrist.add(base);

    const k1 = new THREE.Mesh(new THREE.SphereGeometry(rads[i] * 1.02, 10, 8), skinMat);
    base.add(k1);

    const p1 = new THREE.Mesh(
      new THREE.CylinderGeometry(rads[i] * 0.88, rads[i], seg1[i], 10),
      skinMat
    );
    p1.rotation.x = Math.PI / 2;
    p1.position.set(0, 0, -seg1[i] * 0.5);
    p1.castShadow = true;
    base.add(p1);

    const mid = new THREE.Group();
    mid.position.set(0, 0, -seg1[i]);
    base.add(mid);

    const k2 = new THREE.Mesh(new THREE.SphereGeometry(rads[i] * 0.88, 10, 8), skinMat);
    mid.add(k2);

    const p2 = new THREE.Mesh(
      new THREE.CylinderGeometry(rads[i] * 0.72, rads[i] * 0.86, seg2[i], 10),
      skinMat
    );
    p2.rotation.x = Math.PI / 2;
    p2.position.set(0, 0, -seg2[i] * 0.5);
    p2.castShadow = true;
    mid.add(p2);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(rads[i] * 0.74, 10, 8), skinMat);
    tip.position.set(0, 0, -seg2[i]);
    mid.add(tip);

    const nail = new THREE.Mesh(
      createRoundedBoxGeometry(rads[i] * 1.15, 0.003, seg2[i] * 0.44, 0.002, 0.001),
      nailMat
    );
    nail.position.set(0, rads[i] * 0.66, -seg2[i] * 0.78);
    mid.add(nail);

    fingers.push({ base, mid });
  }

  // Articulated opposable thumb rooted on thenar side
  const thumbBase = new THREE.Group();
  thumbBase.position.set(side * -0.041, -0.004, -0.032);
  thumbBase.rotation.y = side * 0.58;
  wrist.add(thumbBase);

  const tb1 = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 10, 8), skinMat);
  thumbBase.add(tb1);
  const tp1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0094, 0.011, 0.032, 10),
    skinMat
  );
  tp1.rotation.x = Math.PI / 2;
  tp1.position.set(0, 0, -0.016);
  tp1.castShadow = true;
  thumbBase.add(tp1);

  const thumbMid = new THREE.Group();
  thumbMid.position.set(0, 0, -0.032);
  thumbBase.add(thumbMid);
  const tp2 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0082, 0.0094, 0.026, 10),
    skinMat
  );
  tp2.rotation.x = Math.PI / 2;
  tp2.position.set(0, 0, -0.013);
  thumbMid.add(tp2);
  const tTip = new THREE.Mesh(new THREE.SphereGeometry(0.0084, 10, 8), skinMat);
  tTip.position.set(0, 0, -0.026);
  thumbMid.add(tTip);
  const tNail = new THREE.Mesh(
    createRoundedBoxGeometry(0.0098, 0.003, 0.011, 0.002, 0.001),
    nailMat
  );
  tNail.position.set(0, 0.0068, -0.020);
  thumbMid.add(tNail);

  return {
    root,
    sleevePivot,
    sleeveMat,
    cuffMat,
    shoulderAnchor,
    wrist,
    fingers,
    thumb: { base: thumbBase, mid: thumbMid },
  };
}

function setHandCurl(
  hand: PovHandRig,
  curls: readonly [number, number, number, number],
  thumbPitch: number,
  thumbYaw: number,
  side: -1 | 1
): void {
  for (let i = 0; i < 4; i++) {
    hand.fingers[i].base.rotation.x = -curls[i];
    hand.fingers[i].mid.rotation.x = -curls[i] * 0.86;
  }
  hand.thumb.base.rotation.x = -thumbPitch;
  hand.thumb.base.rotation.y = side * (0.48 + thumbYaw);
  hand.thumb.mid.rotation.x = -thumbPitch * 0.72;
}

// ---------------------------------------------------------------------------
// Crisp Cached Prop Canvas Painters (all <=512px, zero em/en dashes, maxWidth!)
// ---------------------------------------------------------------------------

function makeBanknoteTexture(denom: string, seed: number): THREE.CanvasTexture {
  const safe = cleanPropText(denom, 6) || "$100";
  return getCachedPropTexture(`pov_usd_${safe}_${seed}`, 512, 224, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, "#d7e3cb");
    gr.addColorStop(0.5, "#c5d8b8");
    gr.addColorStop(1, "#adc49f");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);

    // Subtle paper grain
    const rng = mulberry32(seed);
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = rng() < 0.5 ? "rgba(42,74,48,0.06)" : "rgba(255,255,244,0.08)";
      ctx.fillRect(rng() * w, rng() * h, 2, 1.5);
    }

    // Ornate dark green engraved border
    ctx.strokeStyle = "#1c4a2e";
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.strokeStyle = "#2d6a42";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(26, 26, w - 52, h - 52);

    // Center portrait oval medallion
    ctx.fillStyle = "#b4c9a8";
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, 58, 72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1c4a2e";
    ctx.lineWidth = 4;
    ctx.stroke();

    // Stylized silhouette bust inside oval
    ctx.fillStyle = "#295439";
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.42, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.68, 34, 24, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    // Treasury seal circle on right
    ctx.fillStyle = "rgba(20, 120, 56, 0.28)";
    ctx.beginPath();
    ctx.arc(w * 0.76, h * 0.56, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#166534";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Crisp header & serial
    ctx.fillStyle = "#183e26";
    ctx.font = "800 18px serif";
    ctx.textAlign = "center";
    ctx.fillText("FEDERAL NOTE", w * 0.5, 48, w * 0.52);

    ctx.fillStyle = "#14532d";
    ctx.font = "700 14px monospace";
    ctx.textAlign = "left";
    ctx.fillText("US 2027 0481 A", 42, h - 38, 150);

    // Corner denominations
    const numOnly = safe.replace("$", "");
    ctx.font = "900 34px serif";
    ctx.fillStyle = "#133520";
    ctx.textAlign = "left";
    ctx.fillText(numOnly, 38, 66, 92);
    ctx.textAlign = "right";
    ctx.fillText(safe, w - 38, 66, 108);
    ctx.fillText(numOnly, w - 38, h - 36, 92);
  });
}

function makeLedgerTexture(
  title: string,
  metric: string,
  items: readonly PropItemProps[] | undefined
): THREE.CanvasTexture {
  const safeTitle = cleanPropText(title, 20).toUpperCase() || "LEDGER";
  const safeMetric = cleanPropText(metric, 14) || "$0.00";
  const rows = (items && items.length > 0 ? items : [
    { label: "BASE CHARGE", value: "$100.00", highlight: false },
    { label: "HIDDEN FEE", value: safeMetric, highlight: true },
    { label: "CASH BACK", value: "0.0%", highlight: false },
  ]).slice(0, 4);
  const key = `pov_ledger_${safeTitle}_${safeMetric}_${rows.map((r) => `${r.label}=${r.value}:${r.highlight ? 1 : 0}`).join(";")}`;
  return getCachedPropTexture(key, 512, 384, (ctx, w, h) => {
    ctx.fillStyle = "#f9f5eb";
    ctx.fillRect(0, 0, w, h);
    // Ruled blue lines
    ctx.strokeStyle = "rgba(59, 130, 246, 0.25)";
    ctx.lineWidth = 2;
    for (let y = 92; y < h - 22; y += 54) {
      ctx.beginPath();
      ctx.moveTo(26, y);
      ctx.lineTo(w - 26, y);
      ctx.stroke();
    }
    // Red margin line
    ctx.strokeStyle = "rgba(220, 38, 38, 0.42)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, h);
    ctx.stroke();

    // Header bar
    ctx.fillStyle = "#162032";
    ctx.fillRect(0, 0, w, 66);
    ctx.fillStyle = "#ffe14d";
    ctx.font = "900 28px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(safeTitle, 78, 44, w - 210);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 24px monospace";
    ctx.textAlign = "right";
    ctx.fillText(safeMetric, w - 28, 44, 150);

    // Handwritten-style ink rows
    rows.forEach((row, idx) => {
      const y = 132 + idx * 54;
      ctx.textAlign = "left";
      ctx.fillStyle = row.highlight ? "#b91c1c" : "#1e293b";
      ctx.font = `${row.highlight ? "900" : "700"} 24px sans-serif`;
      ctx.fillText(cleanPropText(row.label, 18).toUpperCase(), 80, y, 250);
      ctx.textAlign = "right";
      ctx.font = "900 25px monospace";
      ctx.fillText(cleanPropText(row.value, 12), w - 34, y, 140);
    });
  });
}

function makeCalendarTexture(metric: string): THREE.CanvasTexture {
  const digits = cleanPropText(metric, 8).replace(/[^0-9]/g, "");
  const targetDay = clamp(Number.parseInt(digits || "31", 10) || 31, 1, 31);
  return getCachedPropTexture(`pov_cal_2027_${targetDay}`, 512, 384, (ctx, w, h) => {
    ctx.fillStyle = "#f8f6f0";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#b91c1c";
    ctx.fillRect(0, 0, w, 78);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("2027 CALENDAR", 28, 50, w - 160);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffe14d";
    ctx.font = "800 24px monospace";
    ctx.fillText(`DUE ${targetDay}`, w - 28, 50, 120);

    const days = ["S", "M", "T", "W", "T", "F", "S"];
    const padX = 28;
    const cellW = (w - padX * 2) / 7;
    const cellH = 48;
    ctx.fillStyle = "#64748b";
    ctx.font = "800 18px sans-serif";
    ctx.textAlign = "center";
    days.forEach((d, c) => {
      ctx.fillText(d, padX + (c + 0.5) * cellW, 108, cellW);
    });

    for (let day = 1; day <= 31; day++) {
      const idx = day - 1;
      const col = idx % 7;
      const row = Math.floor(idx / 7);
      const cx = padX + (col + 0.5) * cellW;
      const cy = 148 + row * cellH;
      if (day === targetDay) {
        ctx.fillStyle = "rgba(254, 226, 226, 0.9)";
        ctx.fillRect(padX + col * cellW + 4, cy - 26, cellW - 8, cellH - 8);
      }
      ctx.fillStyle = day === targetDay ? "#dc2626" : "#1e293b";
      ctx.font = day === targetDay ? "900 26px sans-serif" : "700 21px sans-serif";
      ctx.fillText(String(day), cx, cy, cellW - 8);
    }
  });
}

function makeInvoiceTexture(
  title: string,
  metric: string,
  items: readonly PropItemProps[] | undefined
): THREE.CanvasTexture {
  const safeTitle = cleanPropText(title, 20).toUpperCase() || "INVOICE NOTICE";
  const safeMetric = cleanPropText(metric, 14) || "AMOUNT DUE";
  const rows = (items && items.length > 0 ? items : [
    { label: "SUBTOTAL", value: "INCLUDED", highlight: false },
    { label: "EXTRA CHARGE", value: safeMetric, highlight: true },
  ]).slice(0, 4);
  const key = `pov_inv_${safeTitle}_${safeMetric}_${rows.map((r) => `${r.label}=${r.value}:${r.highlight ? 1 : 0}`).join(";")}`;
  return getCachedPropTexture(key, 384, 512, (ctx, w, h) => {
    ctx.fillStyle = "#f7f4ec";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#162032";
    ctx.fillRect(0, 0, w, 78);
    ctx.fillStyle = "#ffe14d";
    ctx.font = "900 24px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(safeTitle, 24, 48, w - 48);

    ctx.fillStyle = "#dc2626";
    ctx.fillRect(22, 98, w - 44, 72);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "900 38px monospace";
    ctx.fillText(safeMetric, w * 0.5, 147, w - 72);

    let y = 216;
    rows.forEach((row) => {
      if (row.highlight) {
        ctx.fillStyle = "rgba(220, 38, 38, 0.16)";
        ctx.fillRect(20, y - 30, w - 40, 44);
      }
      ctx.textAlign = "left";
      ctx.fillStyle = row.highlight ? "#991b1b" : "#1e293b";
      ctx.font = `${row.highlight ? "900" : "700"} 19px sans-serif`;
      ctx.fillText(cleanPropText(row.label, 16).toUpperCase(), 30, y, 198);
      ctx.textAlign = "right";
      ctx.font = "900 20px monospace";
      ctx.fillText(cleanPropText(row.value, 12), w - 30, y, 118);
      y += 52;
    });

    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(24, h - 78);
    ctx.lineTo(w - 24, h - 78);
    ctx.stroke();
    ctx.fillStyle = "#475569";
    ctx.textAlign = "center";
    ctx.font = "700 16px monospace";
    ctx.fillText("STATEMENT COPY", w * 0.5, h - 42, w - 48);
  });
}

function makePovPhoneScreenTexture(
  title: string,
  metric: string,
  active: boolean
): THREE.CanvasTexture {
  const safeTitle = cleanPropText(title, 18).toUpperCase() || "CHECKOUT";
  const safeMetric = cleanPropText(metric, 12) || "$100.00";
  const key = `pov_phone_${safeTitle}_${safeMetric}_${active ? 1 : 0}`;
  return getCachedPropTexture(key, 256, 512, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#0b1424");
    gr.addColorStop(1, "#16243d");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#040812";
    ctx.fillRect(w * 0.30, 14, w * 0.40, 16);

    ctx.textAlign = "center";
    ctx.fillStyle = "#7dd3fc";
    ctx.font = "800 18px sans-serif";
    ctx.fillText(safeTitle, w * 0.5, 92, w - 32);

    ctx.fillStyle = "#ffffff";
    ctx.font = "900 42px monospace";
    ctx.fillText(safeMetric, w * 0.5, 168, w - 28);

    // Status pill
    ctx.fillStyle = active ? "rgba(34,197,94,0.22)" : "rgba(239,68,68,0.22)";
    ctx.fillRect(28, 206, w - 56, 48);
    ctx.strokeStyle = active ? "#22c55e" : "#ef4444";
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 206, w - 56, 48);
    ctx.fillStyle = active ? "#86efac" : "#fca5a5";
    ctx.font = "800 18px sans-serif";
    ctx.fillText(active ? "CONFIRMED" : "PENDING TAP", w * 0.5, 236, w - 72);

    // Pulsing action button
    ctx.fillStyle = active ? "#16a34a" : "#2563eb";
    ctx.fillRect(24, 336, w - 48, 86);
    ctx.strokeStyle = active ? "#bbf7d0" : "#93c5fd";
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 336, w - 48, 86);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 26px sans-serif";
    ctx.fillText(active ? "PAID" : "PAY NOW", w * 0.5, 389, w - 68);
  });
}

function makePovCardTexture(title: string, metric: string): THREE.CanvasTexture {
  const safeTitle = cleanPropText(title, 18).toUpperCase() || "REWARDS CARD";
  const safeMetric = cleanPropText(metric, 14) || "2% BACK";
  return getCachedPropTexture(`pov_card_${safeTitle}_${safeMetric}`, 512, 320, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, "#10192b");
    gr.addColorStop(0.55, "#233658");
    gr.addColorStop(1, "#0d1522");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#ffe14d";
    ctx.fillRect(0, h - 22, w, 22);

    // Gold EMV chip
    ctx.fillStyle = "#e0b85c";
    ctx.fillRect(42, 114, 72, 54);
    ctx.strokeStyle = "#8a6820";
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 114, 72, 54);

    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "left";
    ctx.font = "900 28px sans-serif";
    ctx.fillText(safeTitle, 38, 62, w - 76);

    ctx.fillStyle = "#ffe14d";
    ctx.font = "900 38px monospace";
    ctx.fillText(safeMetric, 38, 240, w - 76);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 18px monospace";
    ctx.fillText("TAP OR INSERT", 38, 278, w - 76);
  });
}

interface PovRig {
  readonly root: THREE.Group;
  readonly leftHand: PovHandRig;
  readonly rightHand: PovHandRig;
  readonly cardScene: THREE.Group;
  readonly cardMesh: THREE.Group;
  readonly cardMat: THREE.MeshStandardMaterial;
  readonly slotLedMat: THREE.MeshBasicMaterial;
  readonly ledgerScene: THREE.Group;
  readonly ledgerMat: THREE.MeshStandardMaterial;
  readonly inkLines: THREE.Mesh[];
  readonly penGroup: THREE.Group;
  readonly cashScene: THREE.Group;
  readonly cashBills: THREE.Mesh[];
  readonly calendarScene: THREE.Group;
  readonly calendarMat: THREE.MeshStandardMaterial;
  readonly calendarRing: THREE.Mesh;
  readonly invoiceScene: THREE.Group;
  readonly invoiceMesh: THREE.Group;
  readonly invoiceMat: THREE.MeshStandardMaterial;
  readonly phoneScene: THREE.Group;
  readonly phoneGroup: THREE.Group;
  readonly phoneScreenMat: THREE.MeshStandardMaterial;
  readonly tapRipple: THREE.Mesh;
  readonly tapRippleMat: THREE.MeshBasicMaterial;
  lastKey: string;
  lastOutfit: string;
}

function buildPovRig(seed: number): PovRig {
  const root = new THREE.Group();
  root.name = "povHandsRig";
  // Above desk top y = 0.02..0.34, z = +0.20..+0.78
  root.position.set(0, 0.0, 0.34);

  const skinMats = createPovSkinMaterials(seed);
  const leftHand = buildArticulatedPovHand(-1, skinMats.skin, skinMats.nail, "#263c5e");
  const rightHand = buildArticulatedPovHand(1, skinMats.skin, skinMats.nail, "#263c5e");
  root.add(leftHand.root);
  root.add(leftHand.sleevePivot);
  root.add(rightHand.root);
  root.add(rightHand.sleevePivot);

  // 1) insert_card: metallic counter slot bezel + EMV chip card
  const cardScene = new THREE.Group();
  const slotBody = new THREE.Mesh(
    createRoundedBoxGeometry(0.24, 0.14, 0.28, 0.022, 0.008),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.62 })
  );
  slotBody.position.set(0, 0.072, -0.06);
  slotBody.castShadow = true;
  slotBody.receiveShadow = true;
  cardScene.add(slotBody);
  const slotMouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.145, 0.016, 0.028),
    new THREE.MeshStandardMaterial({ color: 0x05080f, roughness: 0.9 })
  );
  slotMouth.position.set(0, 0.088, 0.074);
  cardScene.add(slotMouth);
  const slotLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const slotLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.010, 0.008), slotLedMat);
  slotLed.position.set(0, 0.118, 0.081);
  cardScene.add(slotLed);

  const cardMesh = new THREE.Group();
  const cardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: makePovCardTexture("REWARDS CARD", "2% BACK"),
    roughness: 0.30,
    metalness: 0.38,
  });
  const cardBody = new THREE.Mesh(
    createRoundedBoxGeometry(0.124, 0.005, 0.196, 0.008, 0.0014),
    cardMat
  );
  cardBody.castShadow = true;
  cardMesh.add(cardBody);
  const chip = new THREE.Mesh(
    createRoundedBoxGeometry(0.024, 0.007, 0.020, 0.003, 0.001),
    new THREE.MeshStandardMaterial({ color: 0xe6be5a, metalness: 0.88, roughness: 0.24 })
  );
  chip.position.set(-0.024, 0.001, -0.052);
  cardMesh.add(chip);
  cardScene.add(cardMesh);
  root.add(cardScene);

  // 2) write_ledger: open ruled spiral notebook + animated ink strokes + ballpoint pen
  const ledgerScene = new THREE.Group();
  const ledgerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
  });
  const notebookBack = new THREE.Mesh(
    createRoundedBoxGeometry(0.42, 0.016, 0.31, 0.010, 0.003),
    new THREE.MeshStandardMaterial({ color: 0x263144, roughness: 0.72 })
  );
  notebookBack.position.set(-0.02, 0.020, 0.02);
  notebookBack.rotation.y = 0.08;
  notebookBack.castShadow = true;
  ledgerScene.add(notebookBack);

  const notebookPage = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.29), ledgerMat);
  notebookPage.rotation.x = -Math.PI / 2;
  notebookPage.rotation.z = 0.08;
  notebookPage.position.set(-0.02, 0.030, 0.02);
  ledgerScene.add(notebookPage);

  // Spiral binding rings along top
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.82, roughness: 0.28 });
  for (let i = 0; i < 8; i++) {
    const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0028, 6, 12), ringMat);
    spiral.rotation.y = Math.PI / 2;
    spiral.position.set(-0.175 + i * 0.046, 0.031, -0.125 - i * 0.0036);
    ledgerScene.add(spiral);
  }

  // Dynamic red ink underline overlays
  const inkLines: THREE.Mesh[] = [];
  const inkMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.007), inkMat);
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = 0.08;
    line.position.set(-0.06, 0.032, -0.025 + i * 0.044);
    ledgerScene.add(line);
    inkLines.push(line);
  }

  // Ballpoint pen
  const penGroup = new THREE.Group();
  const penBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0068, 0.0068, 0.165, 10),
    new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.28, metalness: 0.42 })
  );
  penBarrel.position.y = 0.088;
  penGroup.add(penBarrel);
  const penTip = new THREE.Mesh(
    new THREE.ConeGeometry(0.0068, 0.024, 10),
    new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.26, metalness: 0.88 })
  );
  penTip.rotation.x = Math.PI;
  penTip.position.y = 0.008;
  penGroup.add(penTip);
  ledgerScene.add(penGroup);
  root.add(ledgerScene);

  // 3) count_cash: fanned stack of crisp USD banknotes ($100, $50, $20, $10, $1)
  const cashScene = new THREE.Group();
  const denoms = ["$100", "$50", "$20", "$10", "$1"];
  const cashBills: THREE.Mesh[] = [];
  for (let i = 0; i < denoms.length; i++) {
    const billMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: makeBanknoteTexture(denoms[i], seed + i * 31),
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const billGeo = new THREE.PlaneGeometry(0.24, 0.105, 6, 2);
    const bPos = billGeo.attributes.position;
    for (let k = 0; k < bPos.count; k++) {
      const bx = bPos.getX(k);
      bPos.setZ(k, Math.sin((bx / 0.12) * 1.4) * 0.005);
    }
    billGeo.computeVertexNormals();
    const bill = new THREE.Mesh(billGeo, billMat);
    bill.castShadow = true;
    cashScene.add(bill);
    cashBills.push(bill);
  }
  root.add(cashScene);

  // 4) circle_calendar: open desktop 2027 calendar + animated red circle marker
  const calendarScene = new THREE.Group();
  const calendarMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
  });
  const calBase = new THREE.Mesh(
    createRoundedBoxGeometry(0.42, 0.018, 0.30, 0.010, 0.003),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 })
  );
  calBase.position.set(0, 0.018, 0.02);
  calBase.castShadow = true;
  calendarScene.add(calBase);
  const calPage = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.28), calendarMat);
  calPage.rotation.x = -Math.PI / 2;
  calPage.position.set(0, 0.029, 0.02);
  calendarScene.add(calPage);
  const calendarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.030, 0.0046, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  calendarRing.rotation.x = Math.PI / 2;
  calendarRing.position.set(-0.072, 0.032, 0.10);
  calendarScene.add(calendarRing);
  root.add(calendarScene);

  // 5) hold_invoice: crisp slightly curved printed invoice lifted by both hands
  const invoiceScene = new THREE.Group();
  const invoiceMesh = new THREE.Group();
  const invoiceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const invGeo = new THREE.PlaneGeometry(0.28, 0.37, 8, 8);
  const iPos = invGeo.attributes.position;
  for (let k = 0; k < iPos.count; k++) {
    const ix = iPos.getX(k);
    iPos.setZ(k, -Math.pow(ix / 0.14, 2) * 0.010);
  }
  invGeo.computeVertexNormals();
  const invPaper = new THREE.Mesh(invGeo, invoiceMat);
  invPaper.castShadow = true;
  invoiceMesh.add(invPaper);
  invoiceScene.add(invoiceMesh);
  root.add(invoiceScene);

  // 6) tap_phone: tilted OLED smartphone + pulsing ripple on payment button
  const phoneScene = new THREE.Group();
  const phoneGroup = new THREE.Group();
  const phoneChassis = new THREE.Mesh(
    createRoundedBoxGeometry(0.148, 0.018, 0.286, 0.018, 0.004),
    new THREE.MeshStandardMaterial({ color: 0x161d29, roughness: 0.34, metalness: 0.68 })
  );
  phoneChassis.castShadow = true;
  phoneGroup.add(phoneChassis);
  const phoneScreenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.26,
    roughness: 0.20,
    metalness: 0.06,
  });
  const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.132, 0.266), phoneScreenMat);
  phoneScreen.rotation.x = -Math.PI / 2;
  phoneScreen.position.y = 0.0105;
  phoneGroup.add(phoneScreen);
  const tapRippleMat = new THREE.MeshBasicMaterial({
    color: 0xffe14d,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const tapRipple = new THREE.Mesh(new THREE.RingGeometry(0.018, 0.026, 24), tapRippleMat);
  tapRipple.rotation.x = -Math.PI / 2;
  tapRipple.position.set(0, 0.012, 0.068);
  phoneGroup.add(tapRipple);
  phoneScene.add(phoneGroup);
  root.add(phoneScene);

  return {
    root,
    leftHand,
    rightHand,
    cardScene,
    cardMesh,
    cardMat,
    slotLedMat,
    ledgerScene,
    ledgerMat,
    inkLines,
    penGroup,
    cashScene,
    cashBills,
    calendarScene,
    calendarMat,
    calendarRing,
    invoiceScene,
    invoiceMesh,
    invoiceMat,
    phoneScene,
    phoneGroup,
    phoneScreenMat,
    tapRipple,
    tapRippleMat,
    lastKey: "",
    lastOutfit: "#263c5e",
  };
}

function alignPovSleeveToShoulder(hand: PovHandRig): void {
  _povCuffPos.copy(POV_CUFF_OFFSET).applyEuler(hand.root.rotation).add(hand.root.position);
  hand.sleevePivot.position.copy(_povCuffPos);
  _povSleeveDir.subVectors(hand.shoulderAnchor, _povCuffPos);
  const len = Math.max(0.25, _povSleeveDir.length());
  _povSleeveDir.multiplyScalar(1 / len);
  hand.sleevePivot.quaternion.setFromUnitVectors(POV_UNIT_Z, _povSleeveDir);
  hand.sleevePivot.scale.set(1, 1, len);
}

function updatePovHands(rig: PovRig, state: StoryCastUpdateState): void {
  const { time, localProgress, payoff, povAction, propTitle, propMetric, propItems, characterOutfitHex } = state;
  const outfit =
    characterOutfitHex && /^#[0-9a-fA-F]{6}$/.test(characterOutfitHex)
      ? characterOutfitHex
      : "#263c5e";
  if (outfit !== rig.lastOutfit) {
    rig.lastOutfit = outfit;
    rig.leftHand.sleeveMat.color.set(outfit);
    rig.leftHand.cuffMat.color.set(outfit).multiplyScalar(0.72);
    rig.rightHand.sleeveMat.color.set(outfit);
    rig.rightHand.cuffMat.color.set(outfit).multiplyScalar(0.72);
  }

  rig.cardScene.visible = povAction === "insert_card";
  rig.ledgerScene.visible = povAction === "write_ledger";
  rig.cashScene.visible = povAction === "count_cash";
  rig.calendarScene.visible = povAction === "circle_calendar";
  rig.invoiceScene.visible = povAction === "hold_invoice";
  rig.phoneScene.visible = povAction === "tap_phone";

  const t = clamp(localProgress);
  const pf = clamp(payoff);
  const activeTap = pf > 0.45 || t > 0.52;
  const key = `${povAction}|${propTitle ?? ""}|${propMetric ?? ""}|${activeTap ? 1 : 0}|${(propItems ?? []).map((i) => `${i.label}:${i.value}:${i.highlight ? 1 : 0}`).join(";")}`;
  if (key !== rig.lastKey) {
    rig.lastKey = key;
    if (povAction === "insert_card") {
      rig.cardMat.map = makePovCardTexture(propTitle ?? "REWARDS CARD", propMetric ?? "2% BACK");
      rig.cardMat.needsUpdate = true;
    } else if (povAction === "write_ledger") {
      rig.ledgerMat.map = makeLedgerTexture(propTitle ?? "LEDGER", propMetric ?? "$0.00", propItems);
      rig.ledgerMat.needsUpdate = true;
    } else if (povAction === "circle_calendar") {
      rig.calendarMat.map = makeCalendarTexture(propMetric ?? "31");
      rig.calendarMat.needsUpdate = true;
    } else if (povAction === "hold_invoice") {
      rig.invoiceMat.map = makeInvoiceTexture(propTitle ?? "INVOICE NOTICE", propMetric ?? "AMOUNT DUE", propItems);
      rig.invoiceMat.needsUpdate = true;
    } else if (povAction === "tap_phone") {
      const nextTex = makePovPhoneScreenTexture(propTitle ?? "CHECKOUT", propMetric ?? "$100.00", activeTap);
      rig.phoneScreenMat.map = nextTex;
      rig.phoneScreenMat.emissiveMap = nextTex;
      rig.phoneScreenMat.needsUpdate = true;
    }
  }

  switch (povAction) {
    case "insert_card": {
      const slide = sstep(0.08, 0.72, Math.max(t, pf * 0.9));
      const zCard = lerp(0.20, 0.03, slide);
      const clickBounce = Math.sin(clamp((slide - 0.85) / 0.15) * Math.PI) * 0.012;
      rig.cardMesh.position.set(0, 0.090 + clickBounce, zCard);
      rig.cardMesh.rotation.set(0.0, 0.0, 0.0);
      rig.slotLedMat.color.setHex(slide > 0.78 ? 0x22c55e : 0xffe14d);

      rig.leftHand.root.position.set(-0.18, 0.09, 0.06);
      rig.leftHand.root.rotation.set(-0.12, -0.32, 0.12);
      setHandCurl(rig.leftHand, [0.32, 0.36, 0.42, 0.48], 0.28, 0.08, -1);

      rig.rightHand.root.position.set(0.04, 0.125 + clickBounce, zCard + 0.16);
      rig.rightHand.root.rotation.set(-0.16, 0.14, -0.06);
      setHandCurl(rig.rightHand, [0.58, 0.68, 0.74, 0.80], 0.56, 0.20, 1);
      break;
    }
    case "write_ledger": {
      const prog = clamp(Math.max(pf, t * 0.95));
      const rowIdx = Math.min(2, Math.floor(prog * 3));
      const rowU = clamp((prog * 3) - rowIdx);
      rig.inkLines.forEach((line, i) => {
        const s = i < rowIdx ? 1.0 : i === rowIdx ? Math.max(0.001, rowU) : 0.001;
        line.visible = s > 0.01;
        line.scale.set(s, 1, 1);
        line.position.x = -0.18 + s * 0.12;
      });
      const scribble = Math.sin(time * 9.0) * 0.008;
      const penX = lerp(-0.14, 0.08, rowU);
      const penZ = -0.025 + rowIdx * 0.044 + scribble;
      rig.penGroup.position.set(penX, 0.032, penZ);
      rig.penGroup.rotation.set(0.28, 0.0, -0.52);

      rig.leftHand.root.position.set(-0.22, 0.072, 0.14);
      rig.leftHand.root.rotation.set(-0.18, -0.18, 0.08);
      setHandCurl(rig.leftHand, [0.22, 0.24, 0.28, 0.34], 0.20, 0.08, -1);

      rig.rightHand.root.position.set(penX + 0.09, 0.14, penZ + 0.14);
      rig.rightHand.root.rotation.set(-0.28, 0.22, -0.32);
      setHandCurl(rig.rightHand, [0.64, 0.72, 0.78, 0.84], 0.54, 0.22, 1);
      break;
    }
    case "count_cash": {
      const flipPhase = (time * 1.65) % 1;
      const flipArc = Math.sin(flipPhase * Math.PI);
      rig.cashBills.forEach((bill, i) => {
        const isTop = i === rig.cashBills.length - 1;
        const spread = (i - 2) * 0.095;
        if (isTop) {
          bill.position.set(
            lerp(-0.04, 0.10, flipPhase),
            0.165 + flipArc * 0.065,
            lerp(0.02, -0.03, flipPhase)
          );
          bill.rotation.set(-0.62 - flipArc * 0.22, -0.18 - flipPhase * 0.36, -0.08 + flipPhase * 0.26);
        } else {
          bill.position.set(
            -0.06 + (i - 1.5) * 0.016,
            0.14 + i * 0.004,
            0.03 - i * 0.008
          );
          bill.rotation.set(-0.68, spread, -0.08);
        }
      });

      rig.leftHand.root.position.set(-0.14, 0.14, 0.16);
      rig.leftHand.root.rotation.set(0.18, -0.26, 0.26);
      setHandCurl(rig.leftHand, [0.28, 0.32, 0.36, 0.42], 0.46, 0.18, -1);

      rig.rightHand.root.position.set(0.10 + flipArc * 0.02, 0.195 + flipArc * 0.04, 0.11 - flipPhase * 0.04);
      rig.rightHand.root.rotation.set(-0.14 - flipArc * 0.14, 0.36, -0.24);
      setHandCurl(rig.rightHand, [0.62 + flipArc * 0.14, 0.68, 0.74, 0.80], 0.56 + flipArc * 0.12, 0.24, 1);
      break;
    }
    case "circle_calendar": {
      const targetDigits = cleanPropText(propMetric ?? "31", 8).replace(/[^0-9]/g, "");
      const targetDay = clamp(Number.parseInt(targetDigits || "31", 10) || 31, 1, 31);
      const col = (targetDay - 1) % 7;
      const row = Math.floor((targetDay - 1) / 7);
      const cellX = -0.15 + col * 0.049;
      const cellZ = -0.02 + row * 0.035;
      const circleScale = lerp(0.25, 1.0 + Math.sin(time * 3.5) * 0.04, sstep(0.08, 0.65, Math.max(t, pf)));
      const orb = time * 4.4;
      rig.calendarRing.position.set(cellX, 0.033, cellZ);
      rig.calendarRing.scale.setScalar(circleScale);

      rig.leftHand.root.position.set(-0.22, 0.068, 0.16);
      rig.leftHand.root.rotation.set(-0.18, -0.22, 0.06);
      setHandCurl(rig.leftHand, [0.18, 0.22, 0.26, 0.32], 0.18, 0.08, -1);

      // Right index finger extended pointing / circling target calendar date
      rig.rightHand.root.position.set(
        cellX + 0.04 + Math.cos(orb) * 0.022,
        0.105 + Math.abs(Math.sin(orb)) * 0.012,
        cellZ + 0.11 + Math.sin(orb) * 0.020
      );
      rig.rightHand.root.rotation.set(-0.34, 0.16, -0.08);
      setHandCurl(rig.rightHand, [0.06, 0.82, 0.88, 0.92], 0.56, 0.14, 1);
      break;
    }
    case "hold_invoice": {
      const lift = sstep(0.0, 0.45, t);
      const sway = Math.sin(time * 1.9) * 0.012;
      rig.invoiceMesh.position.set(0, lerp(0.14, 0.24, lift) + sway, 0.04);
      rig.invoiceMesh.rotation.set(-0.56 + sway * 0.5, Math.sin(time * 1.1) * 0.04, 0);

      rig.leftHand.root.position.set(-0.18, lerp(0.11, 0.19, lift) + sway, 0.16);
      rig.leftHand.root.rotation.set(0.28, -0.22, 0.18);
      setHandCurl(rig.leftHand, [0.58, 0.64, 0.70, 0.76], 0.52, 0.16, -1);

      rig.rightHand.root.position.set(0.18, lerp(0.11, 0.19, lift) + sway, 0.16);
      rig.rightHand.root.rotation.set(0.28, 0.22, -0.18);
      setHandCurl(rig.rightHand, [0.58, 0.64, 0.70, 0.76], 0.52, 0.16, 1);
      break;
    }
    case "tap_phone": {
      const tapPulse = Math.pow(Math.max(0, Math.sin(time * 5.2)), 4);
      const ripPhase = (time * 1.4) % 1;
      rig.phoneGroup.position.set(-0.04, 0.155, 0.04);
      rig.phoneGroup.rotation.set(0.46, 0.18, -0.12);
      rig.tapRipple.scale.setScalar(lerp(0.6, 2.3, ripPhase));
      rig.tapRippleMat.opacity = (1 - ripPhase) * 0.85;
      rig.tapRippleMat.color.setHex(activeTap ? 0x22c55e : 0xffe14d);

      rig.leftHand.root.position.set(-0.11, 0.132, 0.14);
      rig.leftHand.root.rotation.set(0.32, -0.18, 0.22);
      setHandCurl(rig.leftHand, [0.36, 0.42, 0.46, 0.52], 0.42, 0.16, -1);

      rig.rightHand.root.position.set(
        0.04,
        0.195 - tapPulse * 0.036,
        0.19 - tapPulse * 0.020
      );
      rig.rightHand.root.rotation.set(-0.28 - tapPulse * 0.10, 0.26, -0.12);
      setHandCurl(rig.rightHand, [0.08, 0.82, 0.88, 0.92], 0.54, 0.16, 1);
      break;
    }
    case "none":
      break;
  }

  alignPovSleeveToShoulder(rig.leftHand);
  alignPovSleeveToShoulder(rig.rightHand);
}

export function createStoryCast(seed = 505): StoryCastHandle {
  const root = new THREE.Group();
  root.name = "storyCastRoot";

  let counterparty: CounterpartyRig | null = null;
  let povRig: PovRig | null = null;

  const update = (state: StoryCastUpdateState): void => {
    // 1. Lazy counterparty actor (zero draw cost when "none")
    if (state.counterpartyRole !== "none") {
      if (!counterparty) {
        counterparty = buildCounterpartyRig(seed);
        root.add(counterparty.wrapper);
      }
      counterparty.wrapper.visible = true;
      applyCounterpartyRole(counterparty, state.counterpartyRole);
      const spec = ROLE_SPECS[state.counterpartyRole];
      const cpPose: ActorPose =
        state.counterpartyRole === "friend"
          ? state.beat === "aftermath"
            ? "celebrate"
            : state.beat === "result"
              ? "point_at_board"
              : "stand_idle"
          : state.beat === "result"
            ? "point_at_board"
            : state.beat === "aftermath"
              ? state.counterpartyRole === "banker" || state.counterpartyRole === "executive"
                ? "celebrate"
                : "hand_over_prop"
              : "stand_idle";

      counterparty.actor.update({
        time: state.time + 0.7,
        beat: state.beat,
        xray: 0,
        mouthOpen: state.mouthOpen * 0.35,
        payoff: state.payoff,
        mood: spec.mood,
        characterProp: spec.prop,
        actorPose: cpPose,
        propTitle: state.propTitle,
        propMetric: state.propMetric,
        propItems: state.propItems,
      });
    } else if (counterparty) {
      counterparty.wrapper.visible = false;
    }

    // 2. Lazy articulated first-person POV hands (zero draw cost when "none")
    if (state.povAction !== "none") {
      if (!povRig) {
        povRig = buildPovRig(seed + 19);
        root.add(povRig.root);
      }
      povRig.root.visible = true;
      updatePovHands(povRig, state);
    } else if (povRig) {
      povRig.root.visible = false;
    }
  };

  return { root, update };
}
