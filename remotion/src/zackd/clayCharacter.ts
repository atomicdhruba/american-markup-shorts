import * as THREE from "three";
import {
  buildTaperedTube,
  clamp,
  createCanvasTex,
  createRoundedBoxGeometry,
  lerp,
  mulberry32,
  sstep,
} from "./studioCore";
import type { CameraBeat } from "./types";

export type ClayCharacterMood = "neutral" | "worried" | "shock";

export interface ClayCharacterState {
  readonly time: number;
  readonly beat: CameraBeat;
  readonly xray: number;
  readonly mouthOpen: number;
  readonly payoff: number;
  readonly cameraQuat?: THREE.Quaternion;
  readonly showWallet?: boolean;
  readonly mood?: ClayCharacterMood;
}

export interface ClayCharacterHandle {
  readonly root: THREE.Group;
  readonly anatomyFocusWorld: THREE.Vector3;
  readonly update: (state: ClayCharacterState) => void;
}

interface SkinMaterialSet {
  readonly skin: THREE.MeshStandardMaterial;
  readonly nail: THREE.MeshStandardMaterial;
  readonly sleeve: THREE.MeshStandardMaterial;
  readonly cuff: THREE.MeshStandardMaterial;
}

// ---------------------------------------------------------------------------
// 512x512 Procedural Matte PBR Canvas Textures (--gl=swangle budget friendly)
// ---------------------------------------------------------------------------

function createSkinTextures(seed = 404): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#e3b292";
    ctx.fillRect(0, 0, w, h);

    // Soft subcutaneous color mottling (warm peach & subtle cool undertone)
    for (let i = 0; i < 280; i++) {
      const r = 18 + rng() * 52;
      ctx.fillStyle =
        rng() < 0.56
          ? "rgba(214, 144, 114, 0.045)"
          : rng() < 0.85
            ? "rgba(248, 214, 190, 0.045)"
            : "rgba(186, 134, 128, 0.03)";
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ultra-fine matte skin micro-grain (no clay thumbprints)
    for (let i = 0; i < 3600; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(165, 108, 84, 0.035)" : "rgba(255, 232, 216, 0.03)";
      ctx.fillRect(rng() * w, rng() * h, 1.4, 1.4);
    }
  });

  const roughnessMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 19);
      // Base ~0.62 satin-matte skin roughness
      ctx.fillStyle = "#9e9e9e";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 240; i++) {
        const v = Math.floor(142 + rng() * 34);
        ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, 16 + rng() * 44, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 2400; i++) {
        const v = rng() < 0.5 ? 136 : 182;
        ctx.fillStyle = `rgba(${v},${v},${v},0.14)`;
        ctx.fillRect(rng() * w, rng() * h, 1.6, 1.6);
      }
    },
    false
  );

  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 31);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4200; i++) {
        const v = rng() < 0.5 ? 112 : 144;
        ctx.fillStyle = `rgba(${v},${v},${v},0.18)`;
        ctx.fillRect(rng() * w, rng() * h, 1.2, 1.2);
      }
    },
    false
  );

  return { map, roughnessMap, bumpMap };
}

function createSweaterTextures(seed = 505): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      // Editorial slate-teal crew knit
      ctx.fillStyle = "#225c6b";
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 280; i++) {
        ctx.fillStyle =
          rng() < 0.5 ? "rgba(18, 56, 68, 0.08)" : "rgba(68, 128, 142, 0.07)";
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, 14 + rng() * 44, 0, Math.PI * 2);
        ctx.fill();
      }

      const cols = 42;
      const rows = 48;
      const cw = w / cols;
      const rh = h / rows;
      ctx.lineCap = "round";
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = (c + 0.5) * cw;
          const y = (r + 0.5) * rh;
          ctx.strokeStyle =
            rng() < 0.5 ? "rgba(14, 42, 52, 0.36)" : "rgba(88, 148, 162, 0.22)";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x - cw * 0.32, y - rh * 0.28);
          ctx.lineTo(x, y + rh * 0.3);
          ctx.lineTo(x + cw * 0.32, y - rh * 0.28);
          ctx.stroke();
        }
      }
    },
    true,
    [2, 2]
  );

  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = "#707070";
      ctx.fillRect(0, 0, w, h);
      const cols = 42;
      const rows = 48;
      const cw = w / cols;
      const rh = h / rows;
      ctx.lineCap = "round";
      ctx.lineWidth = 2.4;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = (c + 0.5) * cw;
          const y = (r + 0.5) * rh;
          ctx.strokeStyle = "#c8c8c8";
          ctx.beginPath();
          ctx.moveTo(x - cw * 0.32, y - rh * 0.28);
          ctx.lineTo(x, y + rh * 0.3);
          ctx.lineTo(x + cw * 0.32, y - rh * 0.28);
          ctx.stroke();
        }
      }
    },
    false,
    [2, 2]
  );

  return { map, bumpMap };
}

function createTwillPantsTexture(seed = 606): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#26303d";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(72, 86, 106, 0.14)";
      ctx.lineWidth = 2;
      for (let i = -h; i < w + h; i += 8) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + h * 0.55, h);
        ctx.stroke();
      }
      for (let i = 0; i < 2200; i++) {
        ctx.fillStyle =
          rng() < 0.5 ? "rgba(18, 24, 32, 0.14)" : "rgba(92, 108, 128, 0.08)";
        ctx.fillRect(rng() * w, rng() * h, 1.5, 1.5);
      }
    },
    true,
    [2, 3]
  );
}

function createHairTextures(seed = 707): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#2a1f1a";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 720; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const len = 34 + rng() * 68;
      ctx.strokeStyle =
        rng() < 0.52 ? "rgba(68, 49, 39, 0.34)" : "rgba(22, 16, 13, 0.36)";
      ctx.lineWidth = 1.2 + rng() * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (rng() - 0.5) * 14, y + len * 0.5, x + 6, y + len);
      ctx.stroke();
    }
  });

  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 17);
      ctx.fillStyle = "#7a7a7a";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 720; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const len = 34 + rng() * 68;
        ctx.strokeStyle = rng() < 0.5 ? "#bababa" : "#444444";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + (rng() - 0.5) * 14, y + len * 0.5, x + 6, y + len);
        ctx.stroke();
      }
    },
    false
  );

  return { map, bumpMap };
}

function createIrisTexture(): THREE.CanvasTexture {
  return createCanvasTex(256, 256, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rOuter = w * 0.48;
    const grad = ctx.createRadialGradient(cx, cy, rOuter * 0.14, cx, cy, rOuter);
    grad.addColorStop(0.0, "#122938");
    grad.addColorStop(0.32, "#2f6b8a");
    grad.addColorStop(0.72, "#235068");
    grad.addColorStop(0.92, "#122634");
    grad.addColorStop(1.0, "#0b1822");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle radial iris fibers
    const rng = mulberry32(911);
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2 + (rng() - 0.5) * 0.03;
      ctx.strokeStyle =
        rng() < 0.5 ? "rgba(116, 186, 214, 0.28)" : "rgba(18, 44, 62, 0.34)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rOuter * 0.26, cy + Math.sin(a) * rOuter * 0.26);
      ctx.lineTo(cx + Math.cos(a) * rOuter * 0.88, cy + Math.sin(a) * rOuter * 0.88);
      ctx.stroke();
    }
  });
}

function createLeatherTexture(seed = 808): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#3c261b";
    ctx.fillRect(0, 0, w, h);
    // Pebbled leather grain
    for (let i = 0; i < 3800; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const rad = 1.2 + rng() * 2.2;
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(32, 18, 12, 0.32)" : "rgba(88, 56, 38, 0.22)";
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    // Perimeter saddle stitching
    ctx.strokeStyle = "rgba(182, 134, 86, 0.72)";
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(20, 20, w - 40, h - 40);
    ctx.setLineDash([]);
  });
}

function createCreditCardTexture(): THREE.CanvasTexture {
  return createCanvasTex(512, 320, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#141d2e");
    grad.addColorStop(0.55, "#1f2e47");
    grad.addColorStop(1, "#0f1726");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle geometric sheen band
    ctx.fillStyle = "rgba(255, 225, 77, 0.08)";
    ctx.beginPath();
    ctx.moveTo(w * 0.55, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(w * 0.28, h);
    ctx.closePath();
    ctx.fill();

    // Gold accent stripe
    ctx.fillStyle = "#ffe14d";
    ctx.fillRect(0, h - 18, w, 18);

    // Contactless waves icon
    ctx.strokeStyle = "rgba(232, 238, 246, 0.8)";
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(146, 138, 12 + i * 10, -0.75, 0.75);
      ctx.stroke();
    }

    // Minimalist card label & masked digits (zero dashes)
    ctx.fillStyle = "#f4f7fb";
    ctx.font = "700 24px sans-serif";
    ctx.fillText("CREDIT", 36, 52);

    ctx.fillStyle = "#d9e2ef";
    ctx.font = "600 26px monospace";
    ctx.fillText("4821  ****  ****  0914", 36, 236);

    ctx.fillStyle = "#94a6be";
    ctx.font = "600 16px sans-serif";
    ctx.fillText("EXP 09/29", 36, 274);
  });
}

function createReceiptTexture(): THREE.CanvasTexture {
  return createCanvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = "#efeae0";
    ctx.fillRect(0, 0, w, h);

    // Subtle paper fibers
    const rng = mulberry32(991);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(180, 172, 158, 0.14)" : "rgba(255, 255, 255, 0.18)";
      ctx.fillRect(rng() * w, rng() * h, 2, 1.5);
    }

    // Header
    ctx.fillStyle = "#171c26";
    ctx.font = "700 22px monospace";
    ctx.textAlign = "center";
    ctx.fillText("CHECKOUT", w / 2, 48);
    ctx.font = "600 14px monospace";
    ctx.fillStyle = "#4d5563";
    ctx.fillText("CARD RECEIPT COPY", w / 2, 72);

    ctx.strokeStyle = "#8a8f98";
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(20, 96);
    ctx.lineTo(w - 20, 96);
    ctx.stroke();
    ctx.setLineDash([]);

    // Line items
    ctx.textAlign = "left";
    ctx.fillStyle = "#1c222d";
    ctx.font = "600 16px monospace";
    const rows: readonly [string, string, number][] = [
      ["SUBTOTAL", "$97.00", 142],
      ["TAX", "$0.00", 174],
    ];
    for (const [label, amt, y] of rows) {
      ctx.fillText(label, 24, y);
      ctx.textAlign = "right";
      ctx.fillText(amt, w - 24, y);
      ctx.textAlign = "left";
    }

    // Highlighted hidden fee row
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(16, 198, w - 32, 44);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 17px monospace";
    ctx.fillText("CARD FEE", 24, 226);
    ctx.textAlign = "right";
    ctx.fillText("+$3.00", w - 24, 226);

    ctx.textAlign = "left";
    ctx.strokeStyle = "#1f2530";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 266);
    ctx.lineTo(w - 20, 266);
    ctx.stroke();

    ctx.fillStyle = "#11161f";
    ctx.font = "700 22px monospace";
    ctx.fillText("TOTAL", 24, 304);
    ctx.textAlign = "right";
    ctx.fillText("$100.00", w - 24, 304);

    // Barcode stripes
    ctx.fillStyle = "#1c222d";
    let bx = 34;
    while (bx < w - 34) {
      const bw = 2 + Math.floor(rng() * 5);
      ctx.fillRect(bx, 344, bw, 92);
      bx += bw + 2 + Math.floor(rng() * 4);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#4d5563";
    ctx.font = "600 13px monospace";
    ctx.fillText("THANK YOU", w / 2, 468);
  });
}

// ---------------------------------------------------------------------------
// Sculpted Continuous Anatomy Builders
// ---------------------------------------------------------------------------

function createSculptedHeadGeometry(): THREE.BufferGeometry {
  // Continuous neck -> jawline -> cheek -> cranium LatheGeometry profile
  // Y in local head space: -0.09 (neck tucked inside collar) to +0.232 (crown)
  const profile = [
    new THREE.Vector2(0.056, -0.095),
    new THREE.Vector2(0.049, -0.062),
    new THREE.Vector2(0.047, -0.028),
    new THREE.Vector2(0.062, -0.008),
    new THREE.Vector2(0.078, 0.012),
    new THREE.Vector2(0.092, 0.038),
    new THREE.Vector2(0.100, 0.068),
    new THREE.Vector2(0.104, 0.098),
    new THREE.Vector2(0.105, 0.132),
    new THREE.Vector2(0.100, 0.168),
    new THREE.Vector2(0.086, 0.198),
    new THREE.Vector2(0.060, 0.220),
    new THREE.Vector2(0.026, 0.232),
    new THREE.Vector2(0.001, 0.235),
  ];

  const geo = new THREE.LatheGeometry(profile, 44);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    // Subtle human oval aspect (slightly narrower in X, deeper in Z)
    x *= 0.94;
    z *= 1.07;

    // Neck slightly recessed behind skull center so head perches forward naturally
    const neckBlend = 1 - sstep(-0.045, 0.015, y);
    z -= neckBlend * 0.016;
    x *= lerp(1.0, 0.96, neckBlend);

    // Taper jaw smoothly downward toward chin in front
    const jawBand = sstep(-0.022, 0.018, y) * (1 - sstep(0.055, 0.095, y));
    if (z > 0) {
      // Project distinct chin tip & narrow lower cheeks (zero sphere seams)
      const chinMask =
        Math.exp(-Math.pow((y + 0.004) / 0.026, 2)) *
        Math.exp(-Math.pow(x / 0.048, 2));
      z += chinMask * 0.022;

      const cheekFlatten =
        Math.exp(-Math.pow((y - 0.036) / 0.034, 2)) *
        Math.exp(-Math.pow(Math.abs(x) / 0.085, 2));
      z += cheekFlatten * 0.006;
    } else {
      // Smooth occipital roundness at back of skull
      const backSkull = Math.exp(-Math.pow((y - 0.115) / 0.068, 2));
      z -= backSkull * 0.014;
    }
    x *= 1 - jawBand * Math.max(0, 1 - Math.abs(z) * 5) * 0.04;

    // Carve smooth recessed eye sockets on the front so glossy eyes nest naturally
    if (z > 0.03) {
      for (const sx of [-1, 1] as const) {
        const dx = (x - sx * 0.038) / 0.026;
        const dy = (y - 0.084) / 0.020;
        const r2 = dx * dx + dy * dy;
        if (r2 < 3.4) {
          const hollow = Math.exp(-r2 * 1.15);
          z -= hollow * 0.019;
        }
      }

      // Delicate continuous brow ridge overhanging sockets
      const browDx = x / 0.066;
      const browDy = (y - 0.114) / 0.014;
      z += Math.exp(-(browDx * browDx * 0.7 + browDy * browDy * 1.25)) * 0.0085;

      // Subtle cheekbone contour just below sockets
      for (const sx of [-1, 1] as const) {
        const cdx = (x - sx * 0.056) / 0.028;
        const cdy = (y - 0.052) / 0.019;
        z += Math.exp(-(cdx * cdx + cdy * cdy)) * 0.0065;
      }

      // Subtle concave philtrum/mouth trough so sculpted lips nest smoothly
      const mdx = x / 0.038;
      const mdy = (y - 0.021) / 0.016;
      z -= Math.exp(-(mdx * mdx + mdy * mdy)) * 0.0055;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function createSculptedTorsoGeometry(): THREE.BufferGeometry {
  // Continuous tailored crew-sweater torso profile (upperBody local Y: -0.02 to +0.50)
  // Smooth convex trapezius-to-shoulder slope so arms tuck flush without padded bulges.
  const profile = [
    new THREE.Vector2(0.001, -0.022),
    new THREE.Vector2(0.146, -0.020),
    new THREE.Vector2(0.160, 0.008),
    new THREE.Vector2(0.162, 0.050),
    new THREE.Vector2(0.156, 0.145),
    new THREE.Vector2(0.168, 0.255),
    new THREE.Vector2(0.180, 0.345),
    new THREE.Vector2(0.178, 0.398),
    new THREE.Vector2(0.164, 0.438),
    new THREE.Vector2(0.132, 0.468),
    new THREE.Vector2(0.094, 0.488),
    new THREE.Vector2(0.068, 0.496),
    new THREE.Vector2(0.001, 0.496),
  ];

  const geo = new THREE.LatheGeometry(profile, 44);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 1.12;
    const y = pos.getY(i);
    let z = pos.getZ(i) * 0.72;

    // Gentle forward chest contour and natural upper back curve
    const chest = Math.exp(-Math.pow((y - 0.34) / 0.12, 2));
    if (z > 0) {
      z += chest * 0.012;
    } else {
      const upperBack = Math.exp(-Math.pow((y - 0.37) / 0.11, 2));
      z -= upperBack * 0.008;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createHairCapGeometry(): THREE.BufferGeometry {
  // Continuous swept groomed hair cap hugging cranium smoothly (zero dough spheres)
  const profile = [
    new THREE.Vector2(0.001, 0.062),
    new THREE.Vector2(0.104, 0.072),
    new THREE.Vector2(0.111, 0.108),
    new THREE.Vector2(0.115, 0.150),
    new THREE.Vector2(0.110, 0.194),
    new THREE.Vector2(0.089, 0.228),
    new THREE.Vector2(0.056, 0.249),
    new THREE.Vector2(0.001, 0.256),
  ];

  const geo = new THREE.LatheGeometry(profile, 40);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.96;
    let y = pos.getY(i);
    let z = pos.getZ(i) * 1.09;

    // Smoothly lift hairline cleanly above forehead in front while keeping low nape in back
    const frontFactor = sstep(-0.02, 0.08, z);
    const crownTaper = 1 - sstep(0.085, 0.215, y);
    y += frontFactor * crownTaper * 0.088;

    // Gently tuck lifted front rim inward so forehead hair hugs skull with zero shelf gap
    if (z > 0.02) {
      const skullRadius = Math.max(0.04, 0.108 - Math.max(0, y - 0.155) * 0.42);
      const rXZ = Math.hypot(x / 0.96, z / 1.09);
      if (rXZ > skullRadius * 1.04) {
        const s = (skullRadius * 1.04) / rXZ;
        x *= s;
        z *= s;
      }
    }

    // Subtle groomed side-part volume at upper crown
    const partLift =
      Math.exp(-Math.pow((x - 0.020) / 0.062, 2)) *
      sstep(0.165, 0.245, y) *
      sstep(-0.04, 0.06, z);
    y += partLift * 0.012;

    if (z < 0) {
      // Smooth tailored back taper toward nape
      const nape = 1 - sstep(0.065, 0.16, y);
      z *= lerp(1.02, 0.94, nape);
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createSweptHairWaveGeometry(): THREE.BufferGeometry {
  // Single sleek continuous front wave crest swept right-to-left across hairline
  const pts = [
    new THREE.Vector3(-0.072, 0.168, 0.084),
    new THREE.Vector3(-0.030, 0.214, 0.098),
    new THREE.Vector3(0.026, 0.226, 0.090),
    new THREE.Vector3(0.074, 0.194, 0.066),
    new THREE.Vector3(0.092, 0.152, 0.028),
  ];
  const { geometry } = buildTaperedTube(pts, 0.021, 0.016, 12, 24);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Slightly flatten inward-outward thickness so sweep reads groomed, not a tube worm
    pos.setXYZ(i, x, y * 1.0 + 0.004, z * 0.96 + 0.004);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function buildUnifiedTaperedDigit(
  pts: readonly THREE.Vector3[],
  rStart: number,
  rEnd: number,
  radialSegs = 12,
  tubularSegs = 22,
  depthFlatten = 0.84
): {
  geometry: THREE.BufferGeometry;
  curve: THREE.CatmullRomCurve3;
  endPoint: THREE.Vector3;
  endTangent: THREE.Vector3;
} {
  // Single continuous curved tube with smooth anatomical taper & rounded closed dome tip.
  // Eliminates knuckle bead spheres and capsule waist seams completely.
  const curve = new THREE.CatmullRomCurve3([...pts]);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1, radialSegs, false);
  const pos = geo.attributes.position;
  const ringStride = radialSegs + 1;
  const domeRings = 4;
  const shaftEnd = tubularSegs - domeRings;

  const center = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const widthAxis = new THREE.Vector3(1, 0, 0);
  const depthAxis = new THREE.Vector3();
  const endPoint = curve.getPointAt(1).clone();
  const endTangent = curve.getTangentAt(1).clone().normalize();

  for (let i = 0; i <= tubularSegs; i++) {
    const rawU = i / tubularSegs;
    let radius: number;
    let domePush = 0;

    if (i <= shaftEnd) {
      const shaftU = i / shaftEnd;
      curve.getPointAt(shaftU, center);
      curve.getTangentAt(shaftU, tangent).normalize();
      radius = lerp(rStart, rEnd, Math.pow(shaftU, 1.05));
    } else {
      const dk = (i - shaftEnd) / domeRings; // 0..1
      const theta = dk * Math.PI * 0.495;
      center.copy(endPoint);
      tangent.copy(endTangent);
      radius = rEnd * Math.max(0.015, Math.cos(theta));
      domePush = rEnd * 0.92 * Math.sin(theta);
    }

    // Read base tube ring center from original unscaled TubeGeometry frame
    const origCenter = curve.getPointAt(rawU);

    depthAxis.crossVectors(widthAxis, tangent);
    if (depthAxis.lengthSq() < 1e-6) {
      depthAxis.set(0, 0, 1);
    } else {
      depthAxis.normalize();
    }

    for (let j = 0; j < ringStride; j++) {
      const idx = i * ringStride + j;
      vertex.set(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
      offset.subVectors(vertex, origCenter);
      const len = offset.length();
      if (len > 1e-6) {
        offset.divideScalar(len);
      }
      // Subtle dorso-palmar anatomical flattening perpendicular to finger curl plane
      const dComp = offset.dot(depthAxis);
      offset.addScaledVector(depthAxis, dComp * (depthFlatten - 1));
      vertex
        .copy(center)
        .addScaledVector(tangent, domePush)
        .addScaledVector(offset, radius);
      pos.setXYZ(idx, vertex.x, vertex.y, vertex.z);
    }
  }

  geo.computeVertexNormals();
  return { geometry: geo, curve, endPoint, endTangent };
}

function buildSculptedPalmGeometry(side: -1 | 1): THREE.BufferGeometry {
  // Continuous organic wrist -> carpal flare -> palm -> arched knuckle ridge mesh.
  // Eliminates flat rounded-box corners, floating wrist spheres, and thumb mound seams.
  const profile = [
    new THREE.Vector2(0.001, -0.078),
    new THREE.Vector2(0.018, -0.075),
    new THREE.Vector2(0.032, -0.068),
    new THREE.Vector2(0.035, -0.056),
    new THREE.Vector2(0.034, -0.038),
    new THREE.Vector2(0.030, -0.018),
    new THREE.Vector2(0.025, 0.002),
    new THREE.Vector2(0.024, 0.022),
    new THREE.Vector2(0.001, 0.024),
  ];

  const geo = new THREE.LatheGeometry(profile, 28);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Oval wrist smoothly flattening into a sleek organic palm cross-section
    const palmMask = sstep(0.018, -0.058, y);
    x *= lerp(1.02, 1.06, palmMask);
    z *= lerp(0.76, 0.40, palmMask);

    // Natural arched knuckle slope (index/middle lower, pinky gently higher)
    const archMask = sstep(-0.028, -0.074, y);
    const nx = x / 0.036; // roughly -1..1
    const sideX = side * nx; // -1 = thumb/index side, +1 = pinky side
    const knuckleLift =
      (Math.max(0, sideX) * 0.0085 + Math.pow(Math.max(0, -sideX - 0.35), 2) * 0.003) *
      archMask;
    y += knuckleLift;

    // Soft dorsal metacarpal fullness (-Z) and gentle palmar concavity (+Z)
    const midPalm = Math.exp(-Math.pow((y + 0.044) / 0.022, 2));
    const centerX = Math.exp(-Math.pow(nx / 0.72, 2));
    if (z > 0) {
      z -= midPalm * centerX * 0.0035;
    } else {
      z -= midPalm * centerX * 0.0025;
    }

    // Integrated organic thenar thumb pad bulging softly on thumb-palmar edge
    const thenarMask =
      Math.exp(-Math.pow((sideX + 0.68) / 0.42, 2)) *
      Math.exp(-Math.pow((y + 0.030) / 0.020, 2));
    if (z > -0.002) {
      z += thenarMask * 0.008;
    }
    x += -side * thenarMask * 0.0045;

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function buildSmoothWristBridge(
  skinMat: THREE.MeshStandardMaterial,
  length: number,
  rInner: number,
  rHand: number,
  ovalX = 1.06,
  ovalThin = 0.78
): THREE.Mesh {
  // Continuous tapered forearm-to-wrist skin bridge extending deeply inside sleeve cuff
  // Local Y runs from +length (inside sleeve) down to 0 (seated seamlessly in palm wrist)
  const profile = [
    new THREE.Vector2(0.001, -0.006),
    new THREE.Vector2(rHand * 0.98, 0.0),
    new THREE.Vector2(lerp(rHand, rInner, 0.25) * 0.94, length * 0.26),
    new THREE.Vector2(lerp(rHand, rInner, 0.58) * 0.98, length * 0.58),
    new THREE.Vector2(rInner, length * 0.96),
    new THREE.Vector2(0.001, length),
  ];
  const geo = new THREE.LatheGeometry(profile, 22);
  geo.scale(ovalX, 1.0, ovalThin);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, skinMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildTailoredCuff(
  cuffMat: THREE.MeshStandardMaterial,
  rOuter: number,
  rInner: number,
  length: number,
  ovalX = 1.06,
  ovalThin = 0.84
): THREE.Mesh {
  // Crisp tailored cuff sleeve collar (replaces puffy torus donut seam)
  const rOpen = Math.max(0.012, rInner);
  const profile = [
    new THREE.Vector2(rOpen, -length * 0.5),
    new THREE.Vector2(rOuter * 0.96, -length * 0.44),
    new THREE.Vector2(rOuter, -length * 0.14),
    new THREE.Vector2(rOuter * 1.02, length * 0.36),
    new THREE.Vector2(rOuter * 0.98, length * 0.5),
    new THREE.Vector2(rOpen, length * 0.48),
  ];
  const geo = new THREE.LatheGeometry(profile, 26);
  geo.scale(ovalX, 1.0, ovalThin);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, cuffMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildSculptedHand(
  skinMat: THREE.MeshStandardMaterial,
  nailMat: THREE.MeshStandardMaterial,
  side: -1 | 1,
  fingerCurls: readonly [number, number, number, number] = [0.22, 0.28, 0.34, 0.4],
  thumbCurl = 0.25
): THREE.Group {
  // Origin at wrist pivot; hand extends cleanly downward along -Y, palm faces +Z when neutral
  const hand = new THREE.Group();

  // Seamless continuous wrist -> carpal flare -> anatomical palm -> arched knuckles
  const palm = new THREE.Mesh(buildSculptedPalmGeometry(side), skinMat);
  palm.castShadow = true;
  palm.receiveShadow = true;
  hand.add(palm);

  // 4 unified smooth tapered fingers (index -> pinky), zero knuckle bead seams
  const fingerX = [
    side * -0.0225,
    side * -0.0075,
    side * 0.0075,
    side * 0.0215,
  ];
  const knuckleY = [-0.060, -0.063, -0.059, -0.053];
  const fingerBaseR = [0.0078, 0.0080, 0.0075, 0.0064];
  const seg1Len = [0.028, 0.032, 0.029, 0.023];
  const seg2Len = [0.022, 0.025, 0.022, 0.017];
  const downAxis = new THREE.Vector3(0, -1, 0);

  for (let i = 0; i < 4; i++) {
    const curl = fingerCurls[i];
    const r0 = fingerBaseR[i];
    const r1 = r0 * 0.70;
    const xBase = fingerX[i];
    const yK = knuckleY[i];
    const splayX = side * (i - 1.5) * -0.0028;

    const c1 = curl;
    const c2 = curl * 0.88;
    const midY = yK - Math.cos(c1) * seg1Len[i];
    const midZ = Math.sin(c1) * seg1Len[i];
    const tipY = midY - Math.cos(c1 + c2) * seg2Len[i];
    const tipZ = midZ + Math.sin(c1 + c2) * seg2Len[i];
    const qY = lerp(midY, tipY, 0.56) - Math.sin(c2 * 0.5) * 0.0018;
    const qZ = lerp(midZ, tipZ, 0.56) + Math.sin(c2 * 0.5) * 0.0012;

    const pts = [
      new THREE.Vector3(xBase * 0.94, yK + 0.014, 0.0),
      new THREE.Vector3(xBase, yK - 0.001, 0.0),
      new THREE.Vector3(xBase + splayX * 0.48, midY, midZ),
      new THREE.Vector3(xBase + splayX * 0.82, qY, qZ),
      new THREE.Vector3(xBase + splayX, tipY, tipZ),
    ];

    const { geometry, curve } = buildUnifiedTaperedDigit(pts, r0, r1, 12, 22, 0.84);
    const digit = new THREE.Mesh(geometry, skinMat);
    digit.castShadow = true;
    digit.receiveShadow = true;
    hand.add(digit);

    // Subtle matte curved fingernail plate seated flush on dorsal tip
    const nailPos = curve.getPointAt(0.84);
    const nailTan = curve.getTangentAt(0.84).normalize();
    const dorsal = new THREE.Vector3(0, nailTan.z, -nailTan.y);
    if (dorsal.lengthSq() > 1e-6) dorsal.normalize();
    const nail = new THREE.Mesh(
      createRoundedBoxGeometry(r1 * 1.18, seg2Len[i] * 0.44, r1 * 0.28, 0.0022, 0.0008),
      nailMat
    );
    nail.position.copy(nailPos).addScaledVector(dorsal, r1 * 0.80);
    nail.quaternion.setFromUnitVectors(downAxis, nailTan);
    hand.add(nail);
  }

  // Unified smooth opposable thumb rooted deep inside integrated thenar mound
  const thumbPts = [
    new THREE.Vector3(side * -0.020, -0.026, 0.003),
    new THREE.Vector3(side * -0.032, -0.041, 0.010),
    new THREE.Vector3(
      side * -0.042,
      -0.056 - thumbCurl * 0.004,
      0.018 + thumbCurl * 0.014
    ),
    new THREE.Vector3(
      side * (-0.040 + thumbCurl * 0.014),
      -0.072 - thumbCurl * 0.003,
      0.026 + thumbCurl * 0.028
    ),
  ];
  const { geometry: thumbGeo, curve: thumbCurve } = buildUnifiedTaperedDigit(
    thumbPts,
    0.0096,
    0.0070,
    12,
    18,
    0.86
  );
  const thumb = new THREE.Mesh(thumbGeo, skinMat);
  thumb.castShadow = true;
  thumb.receiveShadow = true;
  hand.add(thumb);

  const tNailPos = thumbCurve.getPointAt(0.84);
  const tNailTan = thumbCurve.getTangentAt(0.84).normalize();
  const tDorsal = new THREE.Vector3(0, tNailTan.z, -tNailTan.y);
  if (tDorsal.lengthSq() > 1e-6) tDorsal.normalize();
  const tNail = new THREE.Mesh(
    createRoundedBoxGeometry(0.0082, 0.0096, 0.0022, 0.0022, 0.0007),
    nailMat
  );
  tNail.position.copy(tNailPos).addScaledVector(tDorsal, 0.0056);
  tNail.quaternion.setFromUnitVectors(downAxis, tNailTan);
  hand.add(tNail);

  return hand;
}

function buildHandMaterials(seed: number): SkinMaterialSet {
  const skinTex = createSkinTextures(seed);
  const sweaterTex = createSweaterTextures(seed + 101);
  return {
    skin: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: skinTex.map,
      roughnessMap: skinTex.roughnessMap,
      bumpMap: skinTex.bumpMap,
      bumpScale: 0.004,
      roughness: 1.0,
      metalness: 0.0,
    }),
    nail: new THREE.MeshStandardMaterial({
      color: 0xebc5b0,
      roughness: 0.42,
      metalness: 0.0,
    }),
    sleeve: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sweaterTex.map,
      bumpMap: sweaterTex.bumpMap,
      bumpScale: 0.014,
      roughness: 0.84,
      metalness: 0.0,
    }),
    cuff: new THREE.MeshStandardMaterial({
      color: 0x184754,
      bumpMap: sweaterTex.bumpMap,
      bumpScale: 0.012,
      roughness: 0.88,
      metalness: 0.0,
    }),
  };
}

function buildLeatherWallet(seed: number): {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  drainCue: THREE.Group;
  drainCoins: THREE.Mesh[];
  focusAnchor: THREE.Object3D;
} {
  const group = new THREE.Group();
  const leatherTex = createLeatherTexture(seed + 404);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leatherTex,
    roughness: 0.62,
    metalness: 0.0,
    emissive: new THREE.Color(0x3a2410),
    emissiveIntensity: 0.0,
  });

  // Slightly opened bi-fold wallet silhouette (two hinged leather leaves)
  const leafGeo = createRoundedBoxGeometry(0.112, 0.082, 0.010, 0.008, 0.003);
  const backLeaf = new THREE.Mesh(leafGeo, bodyMat);
  backLeaf.position.set(0, 0, -0.007);
  backLeaf.castShadow = true;
  group.add(backLeaf);

  const frontLeaf = new THREE.Mesh(leafGeo, bodyMat);
  frontLeaf.position.set(0, 0.002, 0.009);
  frontLeaf.rotation.x = 0.24;
  frontLeaf.castShadow = true;
  group.add(frontLeaf);

  // Inner dark pocket slot lining
  const liningMat = new THREE.MeshStandardMaterial({
    color: 0x1c1411,
    roughness: 0.9,
  });
  const lining = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.072, 0.006), liningMat);
  lining.position.set(0, 0.001, 0.0);
  group.add(lining);

  // Two tucked crisp green US bill edges peeking cleanly from top slot
  const billMat = new THREE.MeshStandardMaterial({
    color: 0x7a9670,
    roughness: 0.86,
  });
  for (let i = 0; i < 2; i++) {
    const bill = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.024, 0.0016), billMat);
    bill.position.set((i - 0.5) * 0.008, 0.036 + i * 0.005, -0.001 + i * 0.003);
    bill.rotation.z = (i - 0.5) * 0.05;
    group.add(bill);
  }

  // Edge of a dark card tucked into inner pocket
  const slotCard = new THREE.Mesh(
    createRoundedBoxGeometry(0.072, 0.044, 0.0025, 0.004, 0.001),
    new THREE.MeshStandardMaterial({
      map: createCreditCardTexture(),
      roughness: 0.42,
      metalness: 0.2,
    })
  );
  slotCard.position.set(0.006, 0.022, 0.005);
  slotCard.rotation.set(0.12, 0, -0.06);
  group.add(slotCard);

  // Subtle targeted holographic wallet-drain micro cue (replaces whole-body cyan goo & heart skeleton!)
  const drainCue = new THREE.Group();
  drainCue.position.set(0, 0.062, 0.0);
  drainCue.visible = false;
  group.add(drainCue);

  const chipEdgeMat = new THREE.MeshBasicMaterial({
    color: 0xffe14d,
    transparent: true,
    opacity: 0.85,
  });
  const coinGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.0032, 16);
  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xf4c430,
    emissive: 0xffc830,
    emissiveIntensity: 0.45,
    metalness: 0.82,
    roughness: 0.26,
    transparent: true,
    opacity: 0.92,
  });
  const drainCoins: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const coin = new THREE.Mesh(coinGeo, coinMat);
    coin.rotation.x = Math.PI * 0.42;
    drainCue.add(coin);
    drainCoins.push(coin);
  }

  // Crisp subtle vertical slot beam strip (NOT a giant torus ring or blinding flare sprite)
  const slotLine = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.003, 0.003), chipEdgeMat);
  slotLine.position.set(0, -0.012, 0.004);
  drainCue.add(slotLine);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0, 0.05, 0.015);
  group.add(focusAnchor);

  return { group, bodyMat, drainCue, drainCoins, focusAnchor };
}

function buildCurledReceiptMesh(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(0.092, 0.195, 6, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    // Natural paper S-curl + gentle vertical pinch tension where fingers grip top
    const normY = py / 0.0975;
    const zCurl = Math.sin(normY * 2.2) * 0.010 - Math.pow(px / 0.046, 2) * 0.003;
    pos.setZ(i, zCurl);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: createReceiptTexture(),
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Reusable Modular Hand + Prop Builders (exported for macro rigs!)
// ---------------------------------------------------------------------------

/**
 * Modular sculpted human forearm + cuff + 5-digit hand gripping a beveled EMV credit card.
 * Local space: wrist pivot near `(0, 0, 0)`, hand extends along `+Z`, card tap edge protrudes to `z ≈ +0.145`.
 */
export function createSculptedHandWithCard(seed = 404): THREE.Group {
  const root = new THREE.Group();
  const mats = buildHandMaterials(seed);

  // Full forearm sleeve (>= 0.98u long) reaching well off-frame so no truncated stump ever appears
  const foreGeo = buildTaperedTube(
    [
      new THREE.Vector3(0, 0.062, -1.04),
      new THREE.Vector3(0, 0.036, -0.64),
      new THREE.Vector3(0, 0.015, -0.26),
      new THREE.Vector3(0, 0.002, -0.056),
    ],
    0.064,
    0.036,
    18,
    24
  ).geometry;
  const sleeve = new THREE.Mesh(foreGeo, mats.sleeve);
  sleeve.castShadow = true;
  sleeve.receiveShadow = true;
  root.add(sleeve);

  const cuff = buildTailoredCuff(mats.cuff, 0.039, 0.027, 0.030, 1.06, 0.84);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, 0.002, -0.056);
  root.add(cuff);

  // Smooth ovalized skin forearm -> wrist -> palm transition deeply seated inside cuff
  const wristBridge = buildSmoothWristBridge(mats.skin, 0.106, 0.031, 0.024, 1.06, 0.78);
  wristBridge.rotation.x = -Math.PI / 2;
  wristBridge.position.set(0, 0.005, 0.008);
  root.add(wristBridge);

  // Hand rotated forward along +Z with palm angled down onto EMV card grip
  const hand = buildSculptedHand(mats.skin, mats.nail, 1, [0.58, 0.66, 0.72, 0.78], 0.42);
  hand.rotation.set(Math.PI / 2 - 0.14, 0, Math.PI);
  hand.position.set(0, 0.007, 0.002);
  root.add(hand);

  // Beveled dark EMV card clamped cleanly between thumb pad & curled index finger
  const cardGroup = new THREE.Group();
  cardGroup.name = "card";
  const cardGeo = createRoundedBoxGeometry(0.118, 0.0042, 0.074, 0.008, 0.0014);
  const cardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: createCreditCardTexture(),
    roughness: 0.34,
    metalness: 0.25,
  });
  const cardMesh = new THREE.Mesh(cardGeo, cardMat);
  cardMesh.castShadow = true;
  cardMesh.receiveShadow = true;
  cardGroup.add(cardMesh);

  // Metallic EMV chip inlay seated flush on card top
  const emvChip = new THREE.Mesh(
    createRoundedBoxGeometry(0.020, 0.0014, 0.016, 0.003, 0.0005),
    new THREE.MeshStandardMaterial({
      color: 0xd9b35b,
      metalness: 0.85,
      roughness: 0.24,
    })
  );
  emvChip.position.set(-0.028, 0.0024, 0.002);
  cardGroup.add(emvChip);

  // Rotate card cleanly out of the pinch point along +Z
  cardGroup.rotation.y = Math.PI / 2;
  cardGroup.position.set(0.004, -0.018, 0.094);
  root.add(cardGroup);

  const contactPoint = new THREE.Object3D();
  contactPoint.name = "contactPoint";
  contactPoint.position.set(0.004, -0.020, 0.148);
  root.add(contactPoint);

  return root;
}

/**
 * Modular sculpted human forearm + cuff + 5-digit hand pinching a curled thermal receipt strip.
 * Local space: wrist pivot near `(0, 0, 0)`, receipt hangs/presents cleanly in front near `z ≈ +0.072`.
 */
export function createSculptedHandWithReceipt(seed = 404): THREE.Group {
  const root = new THREE.Group();
  const mats = buildHandMaterials(seed);

  // Full forearm sleeve (>= 0.98u long) reaching well off-frame so no truncated stump ever appears
  const foreGeo = buildTaperedTube(
    [
      new THREE.Vector3(0, -0.048, -1.04),
      new THREE.Vector3(0, -0.028, -0.64),
      new THREE.Vector3(0, -0.012, -0.26),
      new THREE.Vector3(0, -0.002, -0.056),
    ],
    0.064,
    0.036,
    18,
    24
  ).geometry;
  const sleeve = new THREE.Mesh(foreGeo, mats.sleeve);
  sleeve.castShadow = true;
  sleeve.receiveShadow = true;
  root.add(sleeve);

  const cuff = buildTailoredCuff(mats.cuff, 0.039, 0.027, 0.030, 1.06, 0.84);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, -0.002, -0.056);
  root.add(cuff);

  // Smooth ovalized skin forearm -> wrist -> palm transition deeply seated inside cuff
  const wristBridge = buildSmoothWristBridge(mats.skin, 0.106, 0.031, 0.024, 1.06, 0.78);
  wristBridge.rotation.x = -Math.PI / 2;
  wristBridge.position.set(0, -0.001, 0.008);
  root.add(wristBridge);

  // Hand rotated forward along +Z pinching top edge of curled receipt strip
  const hand = buildSculptedHand(mats.skin, mats.nail, -1, [0.54, 0.62, 0.72, 0.8], 0.44);
  hand.rotation.set(Math.PI / 2 + 0.12, 0, Math.PI);
  hand.position.set(0, 0, 0.002);
  root.add(hand);

  const receipt = buildCurledReceiptMesh();
  receipt.name = "receipt";
  receipt.position.set(0.002, -0.072, 0.076);
  receipt.rotation.set(-0.22, 0.08, 0.02);
  root.add(receipt);

  return root;
}

// ---------------------------------------------------------------------------
// Stylized ~1.72u Human Character Rig (@zackdfilms editorial standard)
// ---------------------------------------------------------------------------

export function createClayCharacter(seed = 404): ClayCharacterHandle {
  const root = new THREE.Group();

  const skinTex = createSkinTextures(seed);
  const sweaterTex = createSweaterTextures(seed + 101);
  const hairTex = createHairTextures(seed + 202);
  const pantsMap = createTwillPantsTexture(seed + 303);

  // Matte skin & fabric materials (MeshStandardMaterial for crisp speed on --gl=swangle)
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: skinTex.map,
    roughnessMap: skinTex.roughnessMap,
    bumpMap: skinTex.bumpMap,
    bumpScale: 0.004,
    roughness: 1.0,
    metalness: 0.0,
  });

  const nailMat = new THREE.MeshStandardMaterial({
    color: 0xebc5b0,
    roughness: 0.42,
    metalness: 0.0,
  });

  const sweaterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sweaterTex.map,
    bumpMap: sweaterTex.bumpMap,
    bumpScale: 0.015,
    roughness: 0.85,
    metalness: 0.0,
  });

  const ribMat = new THREE.MeshStandardMaterial({
    color: 0x184754,
    bumpMap: sweaterTex.bumpMap,
    bumpScale: 0.012,
    roughness: 0.88,
    metalness: 0.0,
  });

  const teeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e6ec,
    roughness: 0.86,
    metalness: 0.0,
  });

  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pantsMap,
    roughness: 0.84,
    metalness: 0.0,
  });

  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x2c1f19,
    roughness: 0.56,
    metalness: 0.05,
  });

  const buckleMat = new THREE.MeshStandardMaterial({
    color: 0xc8a45e,
    roughness: 0.30,
    metalness: 0.84,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: hairTex.map,
    bumpMap: hairTex.bumpMap,
    bumpScale: 0.012,
    roughness: 0.64,
    metalness: 0.0,
  });

  const shoeUpperMat = new THREE.MeshStandardMaterial({
    color: 0x1d2430,
    roughness: 0.60,
    metalness: 0.0,
  });

  const shoeAccentMat = new THREE.MeshStandardMaterial({
    color: 0x354254,
    roughness: 0.58,
    metalness: 0.0,
  });

  const soleMat = new THREE.MeshStandardMaterial({
    color: 0xdce1e8,
    roughness: 0.78,
    metalness: 0.0,
  });

  const lipMat = new THREE.MeshStandardMaterial({
    color: 0xbf7568,
    roughness: 0.44,
    metalness: 0.0,
  });

  const mouthInteriorMat = new THREE.MeshBasicMaterial({ color: 0x240c10 });
  const teethMat = new THREE.MeshStandardMaterial({
    color: 0xebeef2,
    roughness: 0.36,
  });
  const tongueMat = new THREE.MeshStandardMaterial({
    color: 0xc45e66,
    roughness: 0.52,
  });

  // MeshPhysicalMaterial clearcoat strictly on eyes ONLY
  const eyeScleraMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fa,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: createIrisTexture(),
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0a0d12 });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xf4f7fb });

  // -------------------------------------------------------------------------
  // Continuous Grounded Legs & Clean Sneakers (feet strictly flush on y = 0)
  // -------------------------------------------------------------------------
  const legDefs: readonly { sx: -1 | 1; footZ: number; toeYaw: number }[] = [
    { sx: -1, footZ: -0.022, toeYaw: -0.09 },
    { sx: 1, footZ: 0.024, toeYaw: 0.11 },
  ];

  for (const { sx, footZ, toeYaw } of legDefs) {
    const hipX = sx * 0.096;
    const kneeX = sx * 0.098;
    const ankleX = sx * 0.102;
    const kneeZ = footZ * 0.65 + 0.012;

    // Matching spherical hip joint cap bridging seamlessly into pelvis
    const hipCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 16, 12),
      pantsMat
    );
    hipCap.position.set(hipX, 0.855, 0);
    hipCap.scale.set(0.96, 1.0, 1.06);
    hipCap.castShadow = true;
    root.add(hipCap);

    // Tapered thigh tube
    const thighGeo = buildTaperedTube(
      [
        new THREE.Vector3(hipX, 0.865, 0.0),
        new THREE.Vector3(lerp(hipX, kneeX, 0.5), 0.665, kneeZ * 0.65),
        new THREE.Vector3(kneeX, 0.468, kneeZ),
      ],
      0.086,
      0.062,
      16,
      14
    ).geometry;
    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    root.add(thigh);

    // Spherical knee cap smoothly linking thigh to shin
    const kneeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 16, 12),
      pantsMat
    );
    kneeCap.position.set(kneeX, 0.468, kneeZ);
    kneeCap.castShadow = true;
    root.add(kneeCap);

    // Tapered shin tube with subtle calf contour
    const shinGeo = buildTaperedTube(
      [
        new THREE.Vector3(kneeX, 0.468, kneeZ),
        new THREE.Vector3(lerp(kneeX, ankleX, 0.42), 0.315, lerp(kneeZ, footZ, 0.4) - 0.010),
        new THREE.Vector3(ankleX, 0.098, footZ),
      ],
      0.061,
      0.045,
      16,
      14
    ).geometry;
    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.castShadow = true;
    shin.receiveShadow = true;
    root.add(shin);

    // Clean tailored trouser ankle cuff
    const pantCuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.045, 0.009, 10, 20),
      pantsMat
    );
    pantCuff.rotation.x = Math.PI / 2;
    pantCuff.position.set(ankleX, 0.104, footZ);
    pantCuff.castShadow = true;
    root.add(pantCuff);

    // Clean sneaker silhouette seated flush on y = 0
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(ankleX, 0, footZ);
    shoeGroup.rotation.y = toeYaw;
    root.add(shoeGroup);

    const soleGeo = createRoundedBoxGeometry(0.100, 0.028, 0.246, 0.044, 0.005);
    const sole = new THREE.Mesh(soleGeo, soleMat);
    sole.position.set(0, 0.014, 0.048);
    sole.castShadow = true;
    sole.receiveShadow = true;
    shoeGroup.add(sole);

    // Sculpted sneaker upper body (low-profile runner shape)
    const upperGeo = createRoundedBoxGeometry(0.092, 0.066, 0.228, 0.040, 0.016);
    const uPos = upperGeo.attributes.position;
    for (let i = 0; i < uPos.count; i++) {
      let ux = uPos.getX(i);
      let uy = uPos.getY(i);
      const uz = uPos.getZ(i);
      // Slope vamp downward toward toe box (+Z)
      const toeFactor = sstep(-0.02, 0.11, uz);
      if (uy > 0) {
        uy *= lerp(1.0, 0.56, toeFactor);
      }
      ux *= lerp(0.98, 0.88, Math.pow(toeFactor, 1.4));
      uPos.setXYZ(i, ux, uy, uz);
    }
    upperGeo.computeVertexNormals();
    const upper = new THREE.Mesh(upperGeo, shoeUpperMat);
    upper.position.set(0, 0.056, 0.044);
    upper.castShadow = true;
    upper.receiveShadow = true;
    shoeGroup.add(upper);

    // Heel counter collar & ankle tongue
    const heelCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.040, 0.044, 0.048, 16),
      shoeAccentMat
    );
    heelCollar.position.set(0, 0.088, -0.002);
    heelCollar.castShadow = true;
    shoeGroup.add(heelCollar);

    // Crisp subtle white lace bars across vamp
    for (let l = 0; l < 3; l++) {
      const lace = new THREE.Mesh(
        new THREE.BoxGeometry(0.046, 0.005, 0.009),
        soleMat
      );
      lace.position.set(0, 0.084 - l * 0.007, 0.036 + l * 0.018);
      lace.rotation.x = 0.26;
      shoeGroup.add(lace);
    }
  }

  // Watertight sculpted pelvis bridge merging both hips seamlessly (zero gap!)
  const pelvisGeo = createRoundedBoxGeometry(0.326, 0.165, 0.206, 0.072, 0.032);
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.position.set(0, 0.858, -0.002);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  root.add(pelvis);

  // -------------------------------------------------------------------------
  // Upper Body Pivot (waist y = 0.88 matches counter-height scale law!)
  // -------------------------------------------------------------------------
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.88, 0);
  root.add(upperBody);

  // Tailored leather belt + brushed brass buckle
  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(0.160, 0.018, 10, 32),
    beltMat
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.06, 0.72, 1.0);
  belt.position.set(0, -0.004, -0.002);
  belt.castShadow = true;
  upperBody.add(belt);

  const buckle = new THREE.Mesh(
    createRoundedBoxGeometry(0.046, 0.034, 0.012, 0.004, 0.002),
    buckleMat
  );
  buckle.position.set(0, -0.004, 0.120);
  buckle.castShadow = true;
  upperBody.add(buckle);

  // Continuous LatheGeometry tailored crew sweater torso
  const torsoMesh = new THREE.Mesh(createSculptedTorsoGeometry(), sweaterMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  upperBody.add(torsoMesh);

  // Crisp ribbed bottom hem band
  const hem = new THREE.Mesh(
    new THREE.TorusGeometry(0.154, 0.011, 12, 34),
    ribMat
  );
  hem.rotation.x = Math.PI / 2;
  hem.scale.set(1.02, 0.68, 1.0);
  hem.position.set(0, 0.014, 0.0);
  hem.castShadow = true;
  upperBody.add(hem);

  // Sculpted crew collar rim + subtle off-white cotton tee peeking out
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.070, 0.015, 12, 28),
    ribMat
  );
  collar.rotation.x = Math.PI / 2 + 0.16;
  collar.scale.set(1.04, 0.94, 1.0);
  collar.position.set(0, 0.486, 0.005);
  collar.castShadow = true;
  upperBody.add(collar);

  const teePeek = new THREE.Mesh(
    new THREE.TorusGeometry(0.060, 0.007, 8, 24),
    teeMat
  );
  teePeek.rotation.x = Math.PI / 2 + 0.18;
  teePeek.position.set(0, 0.494, 0.008);
  upperBody.add(teePeek);

  // -------------------------------------------------------------------------
  // Tapered Arms with Flush Clavicle Shoulders & Unified Sculpted Hands
  // -------------------------------------------------------------------------
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.172, 0.386, -0.004);
  upperBody.add(leftShoulder);

  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.172, 0.386, -0.004);
  upperBody.add(rightShoulder);

  const leftForePivot = new THREE.Group();
  const rightForePivot = new THREE.Group();
  const leftWristPivot = new THREE.Group();
  const rightWristPivot = new THREE.Group();

  const armConfigs = [
    { sx: -1 as const, shoulder: leftShoulder, fore: leftForePivot, wrist: leftWristPivot },
    { sx: 1 as const, shoulder: rightShoulder, fore: rightForePivot, wrist: rightWristPivot },
  ];

  for (const { sx, shoulder, fore, wrist } of armConfigs) {
    // Compact shoulder cap tucked flush beneath clavicle/sweater slope (zero shoulder-pad bulge)
    const shoulderCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 16, 12),
      sweaterMat
    );
    shoulderCap.scale.set(0.96, 0.94, 0.96);
    shoulderCap.castShadow = true;
    shoulder.add(shoulderCap);

    // Tapered upper arm sleeve matched to shoulder cap radius for seamless knit flow
    const upperArmGeo = buildTaperedTube(
      [
        new THREE.Vector3(0, 0.0, 0.0),
        new THREE.Vector3(sx * 0.004, -0.124, -0.002),
        new THREE.Vector3(sx * 0.006, -0.244, -0.002),
      ],
      0.043,
      0.039,
      14,
      14
    ).geometry;
    const upperArm = new THREE.Mesh(upperArmGeo, sweaterMat);
    upperArm.castShadow = true;
    upperArm.receiveShadow = true;
    shoulder.add(upperArm);

    fore.position.set(sx * 0.006, -0.244, -0.002);
    shoulder.add(fore);

    // Matching spherical elbow joint cap (prevents pinching at any bend angle)
    const elbowCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.039, 14, 12),
      sweaterMat
    );
    elbowCap.castShadow = true;
    fore.add(elbowCap);

    // Tapered forearm sleeve down to tailored ribbed cuff
    const foreGeo = buildTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -0.106, 0.005),
        new THREE.Vector3(0, -0.214, 0.010),
      ],
      0.039,
      0.031,
      14,
      14
    ).geometry;
    const forearm = new THREE.Mesh(foreGeo, sweaterMat);
    forearm.castShadow = true;
    forearm.receiveShadow = true;
    fore.add(forearm);

    const cuff = buildTailoredCuff(ribMat, 0.034, 0.023, 0.026, 1.04, 0.88);
    cuff.position.set(0, -0.214, 0.010);
    fore.add(cuff);

    // Smooth tapered wrist bridge connecting cuff seamlessly into sculpted palm
    const wristStem = buildSmoothWristBridge(skinMat, 0.068, 0.026, 0.023, 1.02, 0.78);
    wristStem.position.set(0, -0.252, 0.010);
    fore.add(wristStem);

    wrist.position.set(0, -0.244, 0.010);
    fore.add(wrist);

    const hand = buildSculptedHand(
      skinMat,
      nailMat,
      sx,
      sx === -1 ? [0.46, 0.56, 0.64, 0.72] : [0.52, 0.58, 0.68, 0.76],
      0.38
    );
    hand.rotation.y = sx === -1 ? 0.52 : -0.52;
    wrist.add(hand);
  }

  // Leather wallet attached cleanly inside left hand grip (consumer finance storytelling prop)
  const wallet = buildLeatherWallet(seed);
  wallet.group.position.set(0.018, -0.044, 0.028);
  wallet.group.rotation.set(0.32, 0.52, -0.22);
  leftWristPivot.add(wallet.group);

  // Curled checkout receipt pinched cleanly inside right hand grip
  const receiptProp = buildCurledReceiptMesh();
  receiptProp.position.set(-0.022, -0.104, 0.028);
  receiptProp.rotation.set(0.24, -0.46, 0.08);
  rightWristPivot.add(receiptProp);

  // -------------------------------------------------------------------------
  // Continuous Sculpted Head, Recessed Glossy Eyes, Hair Cap & Wave
  // -------------------------------------------------------------------------
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.564, 0.008);
  upperBody.add(headPivot);

  const headMesh = new THREE.Mesh(createSculptedHeadGeometry(), skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // Sculpted ears tucked naturally behind jaw
  for (const sx of [-1, 1] as const) {
    const earGroup = new THREE.Group();
    earGroup.position.set(sx * 0.098, 0.072, -0.010);
    earGroup.rotation.set(-0.08, sx * -0.28, sx * 0.06);
    headPivot.add(earGroup);

    const outerEar = new THREE.Mesh(
      new THREE.TorusGeometry(0.022, 0.0075, 10, 18, Math.PI * 1.45),
      skinMat
    );
    outerEar.rotation.set(0, Math.PI / 2, sx * 0.42);
    outerEar.scale.set(0.75, 1.15, 0.85);
    outerEar.castShadow = true;
    earGroup.add(outerEar);

    const innerEar = new THREE.Mesh(
      new THREE.SphereGeometry(0.019, 12, 10),
      skinMat
    );
    innerEar.scale.set(0.32, 1.12, 0.72);
    innerEar.position.set(sx * -0.003, 0, 0);
    earGroup.add(innerEar);
  }

  // Gentle continuous sculpted nose bridge + rounded tip + soft alar wings
  const noseBridge = new THREE.Mesh(
    buildTaperedTube(
      [
        new THREE.Vector3(0, 0.102, 0.096),
        new THREE.Vector3(0, 0.078, 0.114),
        new THREE.Vector3(0, 0.056, 0.125),
      ],
      0.010,
      0.0145,
      12,
      12
    ).geometry,
    skinMat
  );
  noseBridge.castShadow = true;
  headPivot.add(noseBridge);

  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 10), skinMat);
  noseTip.position.set(0, 0.054, 0.125);
  noseTip.scale.set(1.06, 0.88, 0.92);
  noseTip.castShadow = true;
  headPivot.add(noseTip);

  for (const sx of [-1, 1] as const) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 10, 8), skinMat);
    nostril.position.set(sx * 0.013, 0.049, 0.116);
    nostril.scale.set(0.95, 0.72, 0.88);
    headPivot.add(nostril);
  }

  // Articulated mouth with curved bow lips, dark cavity, subtle teeth & tongue
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(0, 0.020, 0.0985);
  headPivot.add(mouthGroup);

  const mouthCavity = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 16, 10),
    mouthInteriorMat
  );
  mouthCavity.scale.set(1.18, 0.16, 0.36);
  mouthCavity.position.z = -0.006;
  mouthGroup.add(mouthCavity);

  const teeth = new THREE.Mesh(
    createRoundedBoxGeometry(0.036, 0.008, 0.008, 0.002, 0.001),
    teethMat
  );
  teeth.position.set(0, 0.007, -0.001);
  mouthGroup.add(teeth);

  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(0.015, 12, 8),
    tongueMat
  );
  tongue.scale.set(1.15, 0.42, 0.55);
  tongue.position.set(0, -0.009, 0.0);
  mouthGroup.add(tongue);

  const upperLipGeo = buildTaperedTube(
    [
      new THREE.Vector3(-0.026, -0.002, -0.006),
      new THREE.Vector3(-0.010, 0.004, 0.002),
      new THREE.Vector3(0.0, 0.002, 0.004),
      new THREE.Vector3(0.010, 0.004, 0.002),
      new THREE.Vector3(0.026, -0.002, -0.006),
    ],
    0.0042,
    0.0042,
    8,
    16
  ).geometry;
  const upperLip = new THREE.Mesh(upperLipGeo, lipMat);
  upperLip.position.y = 0.005;
  mouthGroup.add(upperLip);

  const lowerLipGeo = buildTaperedTube(
    [
      new THREE.Vector3(-0.024, 0.002, -0.005),
      new THREE.Vector3(0.0, -0.003, 0.004),
      new THREE.Vector3(0.024, 0.002, -0.005),
    ],
    0.0050,
    0.0050,
    8,
    14
  ).geometry;
  const lowerLip = new THREE.Mesh(lowerLipGeo, lipMat);
  lowerLip.position.y = -0.006;
  mouthGroup.add(lowerLip);

  // Recessed glossy cornea eyes + tracking pupils + dual catchlights + upper/lower eyelids + arched brows
  const eyeBalls: { sx: -1 | 1; gaze: THREE.Group; upperLid: THREE.Mesh; lowerLid: THREE.Mesh }[] = [];
  const brows: { sx: -1 | 1; group: THREE.Group }[] = [];

  for (const sx of [-1, 1] as const) {
    const socketGroup = new THREE.Group();
    socketGroup.position.set(sx * 0.038, 0.084, 0.084);
    headPivot.add(socketGroup);

    // Glossy eyeball sphere (clearcoat ONLY on eye surfaces)
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(0.0235, 20, 14),
      eyeScleraMat
    );
    sclera.scale.set(1.0, 1.0, 0.90);
    socketGroup.add(sclera);

    // Gaze pivot rotating iris, pupil, and catchlights cleanly on eyeball surface
    const gaze = new THREE.Group();
    socketGroup.add(gaze);

    const iris = new THREE.Mesh(
      new THREE.SphereGeometry(0.0126, 16, 12),
      irisMat
    );
    iris.position.set(0, 0, 0.0135);
    iris.scale.set(1.0, 1.0, 0.62);
    gaze.add(iris);

    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.0066, 12, 10),
      pupilMat
    );
    pupil.position.set(0, 0, 0.0190);
    pupil.scale.set(1.0, 1.0, 0.45);
    gaze.add(pupil);

    const catchMajor = new THREE.Mesh(
      new THREE.SphereGeometry(0.0036, 8, 6),
      catchlightMat
    );
    catchMajor.position.set(-0.0044, 0.0052, 0.0218);
    gaze.add(catchMajor);

    const catchMinor = new THREE.Mesh(
      new THREE.SphereGeometry(0.0018, 8, 6),
      catchlightMat
    );
    catchMinor.position.set(0.0040, -0.0038, 0.0214);
    gaze.add(catchMinor);

    // Articulated upper & lower curved eyelids wrapping smoothly around cornea
    const upperLid = new THREE.Mesh(
      new THREE.SphereGeometry(0.0252, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.50),
      skinMat
    );
    upperLid.scale.set(1.02, 1.0, 0.95);
    upperLid.rotation.x = -1.04;
    socketGroup.add(upperLid);

    const lowerLid = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.0249,
        18,
        8,
        0,
        Math.PI * 2,
        Math.PI * 0.54,
        Math.PI * 0.46
      ),
      skinMat
    );
    lowerLid.scale.set(1.01, 1.0, 0.94);
    lowerLid.rotation.x = 0.88;
    socketGroup.add(lowerLid);

    eyeBalls.push({ sx, gaze, upperLid, lowerLid });

    // Sculpted curved brow ridge tucked cleanly into skin
    const browGroup = new THREE.Group();
    browGroup.position.set(sx * 0.039, 0.118, 0.116);
    headPivot.add(browGroup);

    const browGeo = buildTaperedTube(
      [
        new THREE.Vector3(sx * -0.021, 0.0, 0.004),
        new THREE.Vector3(sx * 0.002, 0.0055, 0.0),
        new THREE.Vector3(sx * 0.023, -0.002, -0.020),
      ],
      0.0068,
      0.0036,
      8,
      12
    ).geometry;
    const browMesh = new THREE.Mesh(browGeo, hairMat);
    browMesh.castShadow = true;
    browGroup.add(browMesh);
    brows.push({ sx, group: browGroup });
  }

  // Smooth continuous hair cap + single sleek front wave sweep (ZERO lumpy spheres!)
  const hairGroup = new THREE.Group();
  headPivot.add(hairGroup);

  const hairCap = new THREE.Mesh(createHairCapGeometry(), hairMat);
  hairCap.castShadow = true;
  hairCap.receiveShadow = true;
  hairGroup.add(hairCap);

  const hairWave = new THREE.Mesh(createSweptHairWaveGeometry(), hairMat);
  hairWave.castShadow = true;
  hairGroup.add(hairWave);

  // Subtle tapered sideburns hugging front of ears
  for (const sx of [-1, 1] as const) {
    const sideburn = new THREE.Mesh(
      buildTaperedTube(
        [
          new THREE.Vector3(sx * 0.088, 0.125, 0.014),
          new THREE.Vector3(sx * 0.088, 0.092, 0.013),
          new THREE.Vector3(sx * 0.088, 0.068, 0.012),
        ],
        0.011,
        0.005,
        8,
        8
      ).geometry,
      hairMat
    );
    hairGroup.add(sideburn);
  }

  // Track wallet focus anchor for stage rim/glow light tracking (NO heart/ribcage organ!)
  const anatomyFocusWorld = new THREE.Vector3();

  const update = ({
    time,
    beat,
    xray,
    mouthOpen,
    payoff,
    showWallet,
    mood,
  }: ClayCharacterState) => {
    const xk = clamp(xray);
    const walletVisible = showWallet !== false;
    wallet.group.visible = walletVisible;

    const effectiveMood: ClayCharacterMood =
      mood ??
      (beat === "aftermath"
        ? "shock"
        : beat === "xray" || beat === "result"
          ? "worried"
          : "neutral");

    // Subtle chest breathing & grounded weight shift (feet locked at y = 0)
    const breathPhase = time * 2.15;
    const breath = Math.sin(breathPhase);
    const weightSway = Math.sin(time * 0.85) * 0.010;
    upperBody.position.set(weightSway, 0.88 + breath * 0.004, 0);
    torsoMesh.scale.set(1 + breath * 0.006, 1 + breath * 0.004, 1 + breath * 0.012);

    // Targeted holographic wallet drain cue (NO milky cyan body wash!)
    const drainIntensity = walletVisible ? clamp(Math.max(xk, beat === "xray" ? 0.35 : 0)) : 0;
    wallet.drainCue.visible = drainIntensity > 0.04;
    wallet.bodyMat.emissiveIntensity = drainIntensity * 0.36;
    if (wallet.drainCue.visible) {
      for (let i = 0; i < wallet.drainCoins.length; i++) {
        const coin = wallet.drainCoins[i];
        const phase = (time * 1.45 + i / wallet.drainCoins.length) % 1;
        coin.position.set(
          (i - 1) * 0.022 + Math.sin(time * 4 + i * 2) * 0.004,
          0.01 + phase * 0.145,
          Math.sin(phase * Math.PI) * 0.014
        );
        coin.rotation.y = time * 3.8 + i * 1.1;
        const fade = Math.sin(phase * Math.PI) * drainIntensity;
        coin.scale.setScalar(lerp(0.65, 1.0, fade));
      }
    }

    // Natural eye blinks (~3.2s cadence) + mood aperture
    const blinkCycle = time % 3.2;
    const blink =
      blinkCycle > 2.98 && blinkCycle < 3.16
        ? Math.sin(((blinkCycle - 2.98) / 0.18) * Math.PI)
        : 0;

    // Subtle living gaze tracking between hero prop (+X) and wallet/receipt
    const targetGazeX =
      effectiveMood === "shock"
        ? 0.08 + Math.sin(time * 2.2) * 0.04
        : beat === "aftermath"
          ? -0.06
          : 0.12 + Math.sin(time * 1.1) * 0.06;
    const targetGazeY =
      effectiveMood === "shock"
        ? -0.04
        : effectiveMood === "worried"
          ? -0.10 + Math.sin(time * 1.4) * 0.03
          : -0.02 + Math.sin(time * 0.9) * 0.02;

    for (const { gaze, upperLid, lowerLid } of eyeBalls) {
      gaze.rotation.set(-targetGazeY, targetGazeX, 0);
      const baseUpper =
        effectiveMood === "shock" ? -1.42 : effectiveMood === "worried" ? -1.08 : -1.02;
      const baseLower =
        effectiveMood === "shock" ? 1.14 : effectiveMood === "worried" ? 0.72 : 0.86;
      upperLid.rotation.x = lerp(baseUpper, -0.06, blink);
      lowerLid.rotation.x = lerp(baseLower, 0.24, blink * 0.5);
    }

    // Expressive sculpted brows
    for (const { sx, group } of brows) {
      if (effectiveMood === "shock") {
        group.position.y = 0.130 + Math.sin(time * 3.5) * 0.002;
        group.rotation.z = sx * 0.12;
      } else if (effectiveMood === "worried") {
        group.position.y = 0.120;
        group.rotation.z = sx * 0.24;
      } else {
        group.position.y = 0.118;
        group.rotation.z = sx * -0.04;
      }
    }

    // Lip-sync mouthOpen blended cleanly with mood expression
    const moodOpen = effectiveMood === "shock" ? 0.62 : effectiveMood === "worried" ? 0.14 : 0.04;
    const mo = clamp(Math.max(mouthOpen, moodOpen));
    mouthCavity.scale.y = lerp(0.14, 0.95, mo);
    upperLip.position.y = lerp(0.005, 0.017, mo);
    lowerLip.position.y = lerp(-0.006, -0.018, mo);
    // Slight downturned lip posture when worried
    mouthGroup.rotation.x = effectiveMood === "worried" ? 0.12 : 0;
    teeth.visible = mo > 0.24;
    tongue.visible = mo > 0.34;

    // Grounded, expressive upper-body & arm poses (wallet & receipt clear of waist counter!)
    if (beat === "aftermath" || effectiveMood === "shock") {
      upperBody.rotation.set(
        -0.05 + breath * 0.014,
        0.06 + Math.sin(time * 1.2) * 0.04,
        -weightSway * 1.6
      );
      headPivot.rotation.set(-0.04, 0.14 + Math.sin(time * 1.8) * 0.06, -0.04);

      // Left hand opens leather wallet clearly forward toward viewer
      leftShoulder.rotation.set(-0.62 + breath * 0.02, 0.22, -0.20);
      leftForePivot.rotation.set(-1.12, 0.18, 0.18);
      leftWristPivot.rotation.set(0.12, 0.28, -0.14);

      // Right hand raises curled checkout receipt reacting to fee line
      rightShoulder.rotation.set(-0.78 - breath * 0.02, -0.18, 0.22);
      rightForePivot.rotation.set(-1.26, -0.24, -0.12);
      rightWristPivot.rotation.set(0.18, -0.32, 0.12);
    } else if (beat === "xray") {
      upperBody.rotation.set(0.04 + breath * 0.012, 0.10, -weightSway);
      headPivot.rotation.set(0.08, 0.18, -0.03);

      // Hold open wallet steady in mid-chest focus as drain cue activates
      leftShoulder.rotation.set(-0.56, 0.26, -0.16);
      leftForePivot.rotation.set(-1.16, 0.22, 0.20);
      leftWristPivot.rotation.set(0.16, 0.34, -0.18);

      // Right arm poised slightly forward toward counter/terminal
      rightShoulder.rotation.set(-0.48, -0.18, 0.18);
      rightForePivot.rotation.set(-0.88, -0.16, -0.08);
      rightWristPivot.rotation.set(0.10, -0.18, 0.06);
    } else if (beat === "result") {
      upperBody.rotation.set(0.03 + breath * 0.012, 0.08, -weightSway);
      headPivot.rotation.set(0.06, 0.16, 0.04);

      leftShoulder.rotation.set(-0.44, 0.16, -0.14);
      leftForePivot.rotation.set(-0.96, 0.14, 0.14);
      leftWristPivot.rotation.set(0.08, 0.18, -0.08);

      rightShoulder.rotation.set(-0.68, -0.16, 0.18);
      rightForePivot.rotation.set(-1.14, -0.18, -0.08);
      rightWristPivot.rotation.set(0.12, -0.26, 0.08);
    } else {
      // Establishing: relaxed standing consumer at counter edge
      upperBody.rotation.set(
        0.02 + breath * 0.012,
        0.10 + Math.sin(time * 0.9) * 0.03,
        -weightSway
      );
      headPivot.rotation.set(0.03, 0.18 + Math.sin(time * 1.1) * 0.05, -0.02);

      leftShoulder.rotation.set(-0.34 + Math.sin(time * 1.2) * 0.02, 0.12, -0.12);
      leftForePivot.rotation.set(-0.78, 0.10, 0.08);
      leftWristPivot.rotation.set(0.06, 0.12, -0.04);

      rightShoulder.rotation.set(-0.46 + Math.sin(time * 1.3) * 0.02, -0.12, 0.14);
      rightForePivot.rotation.set(-0.88, -0.10, -0.06);
      rightWristPivot.rotation.set(0.04, -0.14, 0.04);
    }

    // Expose slight payoff emphasis on wallet cue only when requested
    if (payoff > 0.2 && drainIntensity > 0.04) {
      wallet.bodyMat.emissiveIntensity = Math.min(0.45, drainIntensity * (0.28 + payoff * 0.18));
    }

    root.updateMatrixWorld(true);
    wallet.focusAnchor.getWorldPosition(anatomyFocusWorld);
  };

  return { root, anatomyFocusWorld, update };
}
