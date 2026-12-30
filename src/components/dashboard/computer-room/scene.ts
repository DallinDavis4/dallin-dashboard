/**
 * The homepage computer room: the ship's command deck in 3D. A curved bank of consoles under a big window onto
 * space, floating holo screens and a spinning holo globe, server racks on the side walls, and a crew of chunky,
 * round robots in bold colours (one per live agent) with face screens that blink, squint and smile. They waddle
 * between stations, type, point at screens, wave, hop and nap on charging pads, while a little eyeball drone flies
 * round scanning them. Plain three.js, no React, so it can be loaded on demand.
 */
import * as THREE from "three";

export interface CrewMember {
  /** Shown on a tag above the robot. Empty for the helper bots that fill the room. */
  name: string;
  /** "busy" robots stay longer at consoles; "down" robots nap on a charging pad. */
  status: string;
}

export interface ComputerRoom {
  setCrew(crew: CrewMember[]): void;
  resize(width: number, height: number): void;
  /** Where the pointer is over the scene, each from -1 to 1, for a little parallax. */
  pointer(x: number, y: number): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

const C = {
  cyan: 0x3cf2ff,
  violet: 0x8b5cf6,
  green: 0x2bff88,
  amber: 0xffb547,
} as const;
/** Body colours, in the order robots join. */
const ROBOT_COLORS = [0xff4d5e, 0x3d7bff, 0x2bd96b, 0xffd23f, 0x9b5cff, 0xff8a3d, 0xff5fd2, 0x3cf2ff];
const HOLO_TITLES = ["TRADING", "SIGNALS", "PROJECTS", "BUILD"];

/** The console bank is an arc round a point in front of the camera. */
const ARC_Z = 20;
const ARC_R = 23.5;
const ARC_STEP = 0.135;
const ROBOT_SCALE = 1.05;
const WALK_SPEED = 1.3;

type Kind = "console" | "holo" | "rack" | "dock";
type Gesture = "wave" | "hop" | "look" | "spin" | null;
type Face = "open" | "blink" | "happy" | "focus" | "up" | "sleep";

interface Station {
  x: number;
  z: number;
  /** Heading while working there (radians, 0 = facing the camera, +z). */
  face: number;
  kind: Kind;
  screen?: THREE.MeshBasicMaterial;
  taken: boolean;
}

interface Pill {
  sprite: THREE.Sprite;
  px: number;
  aspect: number;
  parentScale: number;
}

export function createComputerRoom(
  canvas: HTMLCanvasElement,
  opts: { reducedMotion: boolean; fontFamily?: string },
): ComputerRoom {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 4, 0.1, 200);
  const lookAt = new THREE.Vector3(0, 0.9, -0.4);
  const camBase = new THREE.Vector3(0, 6.8, 13.6);
  let viewW = 1;
  let viewH = 1;
  const pills: Pill[] = [];
  const sizePill = (p: Pill) => {
    // sprites that ignore distance: a scale of 1 spans 1 / (2 tan(fov/2)) of the view's height
    const h = ((p.px / viewH) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / p.parentScale;
    p.sprite.scale.set(h * p.aspect, h, 1);
  };

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const canvasTex = (c: HTMLCanvasElement) => {
    const t = track(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const makeCanvas = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return [c, c.getContext("2d")!] as const;
  };
  const font = (px: number, weight = 600) => `${weight} ${px}px ${opts.fontFamily || "system-ui, sans-serif"}`;
  const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

  /* ---------- light ---------- */
  scene.add(new THREE.HemisphereLight(0xb4c6ff, 0x0a0f22, 1.0));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(5, 12, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -15;
  key.shadow.camera.right = 15;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -7;
  key.shadow.camera.far = 40;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const rim = new THREE.DirectionalLight(C.violet, 1.6);
  rim.position.set(0, 5, -12);
  scene.add(rim);

  /* ---------- shared stuff ---------- */
  const box = track(new THREE.BoxGeometry(1, 1, 1));
  const sphere = track(new THREE.SphereGeometry(1, 28, 18));
  const hull = track(new THREE.MeshStandardMaterial({ color: 0x1a2340, roughness: 0.45, metalness: 0.7 }));
  const hullDark = track(new THREE.MeshStandardMaterial({ color: 0x0c1226, roughness: 0.5, metalness: 0.6 }));
  const glowMats = new Map<number, THREE.MeshBasicMaterial>();
  const glow = (color: number) => {
    let m = glowMats.get(color);
    if (!m) {
      m = track(new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      glowMats.set(color, m);
    }
    return m;
  };
  const addBox = (
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D = scene,
    shadows = false,
  ) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    if (shadows) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    parent.add(m);
    return m;
  };
  const radial = (inner: string) => {
    const [c, g] = makeCanvas(128, 128);
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, inner);
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return canvasTex(c);
  };
  const glowSprite = (tex: THREE.Texture, size: number, opacity = 1) => {
    const s = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      ),
    );
    s.scale.set(size, size, 1);
    return s;
  };

  /* ---------- space outside the window ---------- */
  const starLayers: THREE.PointsMaterial[] = [];
  for (let layer = 0; layer < 2; layer++) {
    const n = 700;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 150;
      pos[i * 3 + 1] = -30 + Math.random() * 40;
      pos[i * 3 + 2] = -45 - Math.random() * 30;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = track(
      new THREE.PointsMaterial({
        color: layer ? 0xbfd4ff : 0xffffff,
        size: layer ? 0.38 : 0.24,
        transparent: true,
        opacity: 0.9,
        toneMapped: false,
        depthWrite: false,
      }),
    );
    starLayers.push(mat);
    scene.add(new THREE.Points(geo, mat));
  }
  for (const [x, y, z, size, color] of [
    [-26, -10, -70, 60, "rgba(139,92,246,0.55)"],
    [24, -14, -72, 55, "rgba(60,242,255,0.35)"],
  ] as const) {
    const neb = glowSprite(radial(color), size, 0.6);
    neb.position.set(x, y, z);
    scene.add(neb);
  }
  // a ringed planet and a glowing blue world, both turning slowly
  const ringed = new THREE.Group();
  ringed.position.set(-22, -6, -55);
  scene.add(ringed);
  const planetTex = (() => {
    const [c, g] = makeCanvas(256, 128);
    for (let y = 0; y < 128; y++) {
      const t = Math.sin(y * 0.19) * 0.5 + Math.sin(y * 0.05) * 0.5;
      g.fillStyle = `rgb(${90 + t * 30},${78 + t * 20},${150 + t * 40})`;
      g.fillRect(0, y, 256, 1);
    }
    return canvasTex(c);
  })();
  const ringedBody = new THREE.Mesh(
    track(new THREE.SphereGeometry(4.2, 40, 24)),
    track(new THREE.MeshStandardMaterial({ map: planetTex, roughness: 0.9 })),
  );
  ringed.add(ringedBody);
  const ring = new THREE.Mesh(
    track(new THREE.RingGeometry(5.6, 8.6, 72)),
    track(
      new THREE.MeshBasicMaterial({ color: 0xb9acf0, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    ),
  );
  ring.rotation.set(-1.25, 0.25, 0);
  ringed.add(ring);

  const worldTex = (() => {
    const [c, g] = makeCanvas(512, 256);
    g.fillStyle = "#06244a";
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(${40 + Math.random() * 40},${200 + Math.random() * 55},${210 + Math.random() * 45},${0.35 + Math.random() * 0.4})`;
      g.beginPath();
      g.ellipse(Math.random() * 512, 40 + Math.random() * 176, 10 + Math.random() * 40, 6 + Math.random() * 22, Math.random() * 3, 0, Math.PI * 2);
      g.fill();
    }
    return canvasTex(c);
  })();
  const world = new THREE.Mesh(
    track(new THREE.SphereGeometry(5.5, 48, 32)),
    track(
      new THREE.MeshStandardMaterial({ map: worldTex, emissiveMap: worldTex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.8 }),
    ),
  );
  world.position.set(20, -9, -50);
  scene.add(world);
  const atmo = glowSprite(radial("rgba(60,242,255,0.55)"), 17, 0.8);
  atmo.position.copy(world.position).add(new THREE.Vector3(0, 0, -1));
  scene.add(atmo);

  /* ---------- the deck: floor, back wall with the window, side walls ---------- */
  const floorTex = (() => {
    const [c, g] = makeCanvas(128, 128);
    g.fillStyle = "#0a1024";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#0e1532";
    g.fillRect(4, 4, 120, 120);
    g.strokeStyle = "rgba(60,242,255,0.35)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 126);
    const t = canvasTex(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(16, 6);
    t.anisotropy = 4;
    return t;
  })();
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(32, 12)),
    track(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        emissiveMap: floorTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.35,
        roughness: 0.32,
        metalness: 0.65,
      }),
    ),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -0.5);
  floor.receiveShadow = true;
  scene.add(floor);
  // glowing arc on the floor along the front of the consoles
  const arcLine = new THREE.Mesh(
    track(new THREE.RingGeometry(ARC_R - 0.62, ARC_R - 0.56, 96, 1, Math.PI / 2 - 0.5, 1.0)),
    glow(C.cyan),
  );
  arcLine.rotation.x = -Math.PI / 2;
  arcLine.position.set(0, 0.012, ARC_Z);
  scene.add(arcLine);

  const WALL_Z = -4.8;
  addBox(hullDark, 30, 1.1, 0.4, 0, 0.55, WALL_Z, scene, true);
  addBox(hull, 30, 0.7, 0.5, 0, 4.95, WALL_Z);
  addBox(glow(C.violet), 30, 0.05, 0.05, 0, 4.58, WALL_Z + 0.26);
  addBox(glow(C.cyan), 30, 0.04, 0.04, 0, 1.12, WALL_Z + 0.22);
  for (const x of [-12, -6, 0, 6, 12]) {
    addBox(hull, 0.55, 5, 0.6, x, 2.5, WALL_Z, scene, true);
    addBox(glow(C.violet), 0.06, 3.2, 0.06, x, 2.6, WALL_Z + 0.32);
  }
  const glass = new THREE.Mesh(
    track(new THREE.PlaneGeometry(30, 3.5)),
    track(
      new THREE.MeshBasicMaterial({ color: C.cyan, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false }),
    ),
  );
  glass.position.set(0, 2.85, WALL_Z);
  scene.add(glass);
  for (const side of [-1, 1]) {
    addBox(hullDark, 0.4, 5.3, 8.4, side * 14.4, 2.65, -0.6, scene, true);
    for (const z of [-3.6, 0.2, 3.0]) addBox(glow(C.violet), 0.05, 4, 0.05, side * 14.18, 2.4, z);
  }

  /* ---------- console bank ---------- */
  const stations: Station[] = [];
  const consoleTex = (() => {
    const [c, g] = makeCanvas(256, 64);
    g.fillStyle = "#071226";
    g.fillRect(0, 0, 256, 64);
    const pal = ["#3cf2ff", "#3cf2ff", "#8b5cf6", "#2bff88", "#ffb547"];
    for (let i = 0; i < 70; i++) {
      g.fillStyle = pal[Math.floor(Math.random() * pal.length)];
      g.globalAlpha = 0.35 + Math.random() * 0.6;
      g.fillRect(8 + Math.random() * 236, 6 + Math.random() * 50, 4 + Math.random() * 18, 3 + Math.random() * 5);
    }
    g.globalAlpha = 1;
    return canvasTex(c);
  })();
  const DIM_SCREEN = 0x8fa0c0;
  const holos: { tex: THREE.CanvasTexture; g: CanvasRenderingContext2D; title: string; seed: number; mesh: THREE.Mesh }[] = [];
  let holoAt = 0;
  for (let i = -3; i <= 3; i++) {
    const th = i * ARC_STEP;
    const seg = new THREE.Group();
    seg.position.set(ARC_R * Math.sin(th), 0, ARC_Z - ARC_R * Math.cos(th));
    seg.rotation.y = -th;
    scene.add(seg);
    addBox(hull, 2.9, 0.78, 0.9, 0, 0.39, 0, seg, true);
    addBox(glow(C.cyan), 2.9, 0.035, 0.035, 0, 0.66, 0.46, seg);
    const top = new THREE.Group();
    top.position.set(0, 0.84, 0.05);
    top.rotation.x = 0.35;
    seg.add(top);
    addBox(hullDark, 2.9, 0.08, 0.75, 0, 0, 0, top, true);
    const screenMat = track(new THREE.MeshBasicMaterial({ map: consoleTex, color: DIM_SCREEN, toneMapped: false }));
    const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(2.7, 0.62)), screenMat);
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = 0.045;
    top.add(screen);
    stations.push({
      x: seg.position.x - Math.sin(th) * 1.1,
      z: seg.position.z + Math.cos(th) * 1.1,
      face: Math.PI - th,
      kind: i === 0 ? "holo" : "console",
      screen: screenMat,
      taken: false,
    });

    if (i !== 0 && i % 2 !== 0) {
      // a floating holo screen above every other console
      const [c, g] = makeCanvas(256, 144);
      const tex = canvasTex(c);
      const mesh = new THREE.Mesh(
        track(new THREE.PlaneGeometry(2.4, 1.35)),
        track(
          new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
          }),
        ),
      );
      mesh.position.set(0, 2.35, -0.15);
      mesh.rotation.x = -0.12;
      seg.add(mesh);
      holos.push({ tex, g, title: HOLO_TITLES[holoAt++ % HOLO_TITLES.length], seed: Math.random() * 10, mesh });
      const light = new THREE.PointLight(C.cyan, 4, 6, 1.8);
      light.position.set(0, 2.2, 0.6);
      seg.add(light);
    }
  }
  const drawHolo = (h: (typeof holos)[number], t: number) => {
    const { g, title, seed } = h;
    g.clearRect(0, 0, 256, 144);
    g.fillStyle = "rgba(60,242,255,0.10)";
    g.fillRect(0, 0, 256, 144);
    g.strokeStyle = "rgba(60,242,255,0.85)";
    g.lineWidth = 2;
    for (const [x, y, dx, dy] of [
      [2, 2, 1, 1],
      [254, 2, -1, 1],
      [2, 142, 1, -1],
      [254, 142, -1, -1],
    ]) {
      g.beginPath();
      g.moveTo(x + dx * 18, y);
      g.lineTo(x, y);
      g.lineTo(x, y + dy * 18);
      g.stroke();
    }
    g.fillStyle = "#3cf2ff";
    g.font = font(15);
    g.fillText(title, 12, 24);
    g.fillStyle = "rgba(219,231,255,0.7)";
    g.font = font(10, 500);
    g.fillText(`LIVE · ${(Math.sin(t * 0.7 + seed) * 50 + 50).toFixed(0)}%`, 180, 24);
    g.strokeStyle = "#3cf2ff";
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const x = 12 + i * 5.6;
      const y = 92 - Math.sin(i * 0.35 + t * 1.6 + seed) * 16 - Math.sin(i * 0.11 + seed) * 12;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.fillStyle = "rgba(139,92,246,0.85)";
    for (let i = 0; i < 14; i++) {
      const hgt = 6 + (Math.sin(i * 1.7 + t * 2.2 + seed) * 0.5 + 0.5) * 22;
      g.fillRect(14 + i * 16, 136 - hgt, 9, hgt);
    }
    g.strokeStyle = "rgba(43,255,136,0.9)";
    g.lineWidth = 3;
    g.beginPath();
    g.arc(226, 66, 16, t * 2 + seed, t * 2 + seed + 4.2);
    g.stroke();
    h.tex.needsUpdate = true;
  };

  // the holo globe over the middle console
  const globe = new THREE.Group();
  globe.position.set(0, 2.75, ARC_Z - ARC_R - 0.05);
  scene.add(globe);
  const globeWire = new THREE.Mesh(
    track(new THREE.IcosahedronGeometry(0.72, 2)),
    track(new THREE.MeshBasicMaterial({ color: C.cyan, wireframe: true, transparent: true, opacity: 0.7, toneMapped: false })),
  );
  globe.add(globeWire);
  const globeCore = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.55, 32, 20)),
    track(
      new THREE.MeshBasicMaterial({
        map: worldTex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    ),
  );
  globe.add(globeCore);
  const orbit = new THREE.Mesh(track(new THREE.TorusGeometry(1.05, 0.012, 6, 96)), glow(C.violet));
  orbit.rotation.x = 1.25;
  globe.add(orbit);
  const moon = new THREE.Mesh(track(new THREE.SphereGeometry(0.07, 12, 8)), glow(C.violet));
  globe.add(moon);
  globe.add(glowSprite(radial("rgba(60,242,255,0.5)"), 2.6, 0.8));
  const beam = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.05, 0.5, 1.6, 24, 1, true)),
    track(
      new THREE.MeshBasicMaterial({
        color: C.cyan,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    ),
  );
  beam.position.y = -1.2;
  globe.add(beam);
  globe.add(new THREE.PointLight(C.cyan, 5, 6, 1.6));

  /* ---------- server racks on the side walls ---------- */
  const ledsPer = 21;
  const rackSpots: { x: number; z: number; side: number }[] = [];
  for (const side of [-1, 1]) for (const z of [-3.2, -1.7, -0.2]) rackSpots.push({ x: side * 13.4, z, side });
  const ledMat = track(new THREE.MeshBasicMaterial({ toneMapped: false }));
  const leds = new THREE.InstancedMesh(box, ledMat, rackSpots.length * ledsPer);
  const ledColors: THREE.Color[] = [];
  const ledOff = new THREE.Color(0x0a1a14);
  {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3(0.02, 0.05, 0.2);
    let li = 0;
    for (const r of rackSpots) {
      addBox(hullDark, 0.9, 2.3, 1.25, r.x, 1.15, r.z, scene, true);
      addBox(glow(C.violet), 0.92, 0.04, 1.27, r.x, 2.32, r.z);
      const front = r.x - r.side * 0.46;
      for (let j = 0; j < ledsPer; j++) {
        p.set(front, 0.35 + Math.floor(j / 3) * 0.27, r.z - 0.38 + (j % 3) * 0.38);
        m4.compose(p, q, s);
        leds.setMatrixAt(li, m4);
        const col = new THREE.Color(Math.random() < 0.75 ? C.green : C.cyan);
        ledColors.push(col);
        leds.setColorAt(li, col);
        li++;
      }
      stations.push({ x: r.x - r.side * 1.15, z: r.z, face: r.side > 0 ? Math.PI / 2 : -Math.PI / 2, kind: "rack", taken: false });
    }
  }
  scene.add(leds);

  /* ---------- charging pads, where robots that are down nap ---------- */
  const pads: THREE.MeshBasicMaterial[] = [];
  for (const x of [-10.6, 10.6]) {
    const padMat = track(
      new THREE.MeshBasicMaterial({ color: C.green, transparent: true, opacity: 0.5, toneMapped: false, depthWrite: false }),
    );
    pads.push(padMat);
    const pad = new THREE.Mesh(track(new THREE.RingGeometry(0.5, 0.64, 40)), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.03, 2.1);
    scene.add(pad);
    addBox(hullDark, 1.0, 0.04, 1.0, x, 0.02, 2.1, scene, true);
    stations.push({ x, z: 2.1, face: 0, kind: "dock", taken: false });
  }

  /* ---------- name pills ---------- */
  const pill = (text: string, color: number, px: number, parentScale: number) => {
    const [c, g] = makeCanvas(8, 8);
    g.font = font(36);
    const tw = Math.ceil(g.measureText(text).width);
    c.width = tw + 96;
    c.height = 72;
    g.fillStyle = "rgba(3,6,18,0.82)";
    g.strokeStyle = hex(color);
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(3, 3, c.width - 6, c.height - 6, 33);
    g.fill();
    g.stroke();
    g.fillStyle = hex(color);
    g.beginPath();
    g.arc(38, 36, 9, 0, Math.PI * 2);
    g.fill();
    g.font = font(36);
    g.fillStyle = "#dbe7ff";
    g.textBaseline = "middle";
    g.fillText(text, 60, 38);
    const s = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({ map: canvasTex(c), transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false }),
      ),
    );
    s.renderOrder = 10;
    const p = { sprite: s, px, aspect: c.width / c.height, parentScale };
    pills.push(p);
    sizePill(p);
    return s;
  };

  /* ---------- the crew: round, chunky robots with a face screen ---------- */
  const white = track(new THREE.MeshStandardMaterial({ color: 0xf1f4fb, roughness: 0.3, metalness: 0.1 }));
  const joint = track(new THREE.MeshStandardMaterial({ color: 0x2c3654, roughness: 0.45, metalness: 0.5 }));
  const faceGeo = track(new THREE.SphereGeometry(1.012, 32, 20, Math.PI / 2 - 0.85, 1.7, 0.62, 1.0));
  const bandGeo = track(new THREE.TorusGeometry(1, 0.06, 10, 40));
  const armGeo = track(new THREE.CapsuleGeometry(0.075, 0.17, 4, 12));
  const legGeo = track(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 12));
  const stalkGeo = track(new THREE.CylinderGeometry(0.014, 0.018, 0.26, 8));
  const bladeGeo = track(new THREE.BoxGeometry(0.42, 0.012, 0.06));

  interface Robot {
    root: THREE.Group;
    /** Squash, stretch, hop and waddle happen here. */
    body: THREE.Group;
    footL: THREE.Object3D;
    footR: THREE.Object3D;
    armL: THREE.Group;
    armR: THREE.Group;
    antenna: THREE.Group;
    bulb: THREE.MeshBasicMaterial;
    prop?: THREE.Object3D;
    face: { g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; drawn: string };
    color: THREE.Color;
    tag?: THREE.Sprite;
    member: CrewMember;
    id: string;
    path: THREE.Vector3[];
    station: Station | null;
    workLeft: number;
    phase: number;
    heading: number;
    aisleZ: number;
    gesture: Gesture;
    gestureLeft: number;
    nextGesture: number;
    blinkIn: number;
    wobble: number;
    wobbleV: number;
  }
  const robots: Robot[] = [];

  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  /** Draws the robot's face screen: glowing eyes that blink, squint, smile, look up or sleep. */
  const drawFace = (r: Robot, face: Face, lookX: number) => {
    const key = `${face}:${lookX.toFixed(1)}`;
    if (r.face.drawn === key) return;
    r.face.drawn = key;
    const g = r.face.g;
    g.fillStyle = "#04060f";
    g.fillRect(0, 0, 256, 128);
    // a soft sheen across the top of the screen
    const sheen = g.createLinearGradient(0, 0, 0, 128);
    sheen.addColorStop(0, "rgba(120,160,255,0.22)");
    sheen.addColorStop(0.35, "rgba(120,160,255,0)");
    g.fillStyle = sheen;
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = "#7ff6ff";
    g.strokeStyle = "#7ff6ff";
    g.shadowColor = "#3cf2ff";
    g.shadowBlur = 14;
    g.lineWidth = 9;
    g.lineCap = "round";
    const cx = 128 + lookX * 18;
    for (const s of [-1, 1]) {
      const x = cx + s * 38;
      g.beginPath();
      if (face === "blink" || face === "sleep") {
        g.moveTo(x - 14, face === "sleep" ? 74 : 66);
        g.lineTo(x + 14, face === "sleep" ? 74 : 66);
        g.stroke();
      } else if (face === "happy") {
        g.moveTo(x - 15, 72);
        g.quadraticCurveTo(x, 44, x + 15, 72);
        g.stroke();
      } else if (face === "focus") {
        g.roundRect(x - 12, 62, 24, 16, 6);
        g.fill();
      } else {
        const y = face === "up" ? 40 : 48;
        g.roundRect(x - 12, y, 24, 36, 11);
        g.fill();
      }
    }
    if (face === "happy") {
      g.beginPath();
      g.moveTo(cx - 16, 92);
      g.quadraticCurveTo(cx, 106, cx + 16, 92);
      g.stroke();
    }
    if (face === "sleep") {
      g.shadowBlur = 6;
      g.font = font(22, 700);
      g.fillText("z", cx + 62, 46);
      g.font = font(15, 700);
      g.fillText("z", cx + 80, 30);
    }
    g.shadowBlur = 0;
    r.face.tex.needsUpdate = true;
  };

  const makeRobot = (member: CrewMember, idx: number, id: string): Robot => {
    const colorHex = ROBOT_COLORS[idx % ROBOT_COLORS.length];
    const paint = track(new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.25, metalness: 0.15 }));
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    // stubby legs and round feet
    const feet: THREE.Object3D[] = [];
    for (const s of [-1, 1]) {
      const foot = new THREE.Group();
      foot.position.set(s * 0.16, 0, 0);
      root.add(foot);
      part(legGeo, joint, foot, 0, 0.17, 0);
      const shoe = part(sphere, white, foot, 0, 0.06, 0.04);
      shoe.scale.set(0.12, 0.075, 0.16);
      feet.push(foot);
    }

    // the round body
    const shell = new THREE.Group();
    shell.position.y = 0.66;
    body.add(shell);
    const ball = part(sphere, paint, shell);
    ball.scale.setScalar(0.42);
    const band = part(bandGeo, joint, shell);
    band.rotation.x = Math.PI / 2;
    band.scale.setScalar(0.415);
    band.position.y = -0.1;
    const [fc, fg] = makeCanvas(256, 128);
    const faceTex = canvasTex(fc);
    const faceMesh = new THREE.Mesh(faceGeo, track(new THREE.MeshBasicMaterial({ map: faceTex, toneMapped: false })));
    faceMesh.scale.setScalar(0.42);
    faceMesh.position.y = 0.02;
    shell.add(faceMesh);
    // a little light on the back so you can tell which way it's walking
    const bulb = track(new THREE.MeshBasicMaterial({ color: C.cyan, toneMapped: false }));
    const back = part(sphere, bulb, shell, 0, 0.05, -0.41);
    back.scale.set(0.05, 0.05, 0.02);

    // stubby arms with round mitts, pivoting at the shoulder
    const arm = (s: number) => {
      const g = new THREE.Group();
      g.position.set(s * 0.41, 0.72, 0);
      body.add(g);
      part(armGeo, paint, g, 0, -0.14, 0);
      const mitt = part(sphere, white, g, 0, -0.29, 0);
      mitt.scale.setScalar(0.09);
      return g;
    };
    const armL = arm(1);
    const armR = arm(-1);

    // a springy antenna with a glowing bulb
    const antenna = new THREE.Group();
    antenna.position.y = 1.06;
    body.add(antenna);
    part(stalkGeo, joint, antenna, 0, 0.12, 0);
    const tip = part(sphere, bulb, antenna, 0, 0.27, 0);
    tip.scale.setScalar(0.055);

    // a bit of personality: some wear a headset, some a propeller cap
    let prop: THREE.Object3D | undefined;
    if (idx % 4 === 0) {
      const arc = part(track(new THREE.TorusGeometry(0.4, 0.025, 8, 32, Math.PI)), joint, shell);
      arc.position.y = 0.02;
      for (const s of [-1, 1]) {
        const cup = part(sphere, joint, shell, s * 0.41, 0.02, 0);
        cup.scale.set(0.05, 0.1, 0.1);
      }
      const micArm = part(track(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 6)), joint, shell, 0.36, -0.1, 0.16);
      micArm.rotation.set(0.9, 0, 0.6);
    } else if (idx % 4 === 2) {
      const cap = part(sphere, paint, body, 0, 1.02, 0);
      cap.scale.set(0.2, 0.09, 0.2);
      const hub = part(sphere, white, body, 0, 1.12, 0);
      hub.scale.setScalar(0.035);
      prop = new THREE.Group();
      prop.position.y = 1.13;
      body.add(prop);
      part(bladeGeo, white, prop);
      part(bladeGeo, white, prop).rotation.y = Math.PI / 2;
      antenna.visible = false;
    }

    root.scale.setScalar(ROBOT_SCALE);
    scene.add(root);

    let tag: THREE.Sprite | undefined;
    if (member.name) {
      tag = pill(member.name, colorHex, 17, ROBOT_SCALE);
      tag.position.set(0, 1.62, 0);
      root.add(tag);
    }
    const r: Robot = {
      root,
      body,
      footL: feet[1],
      footR: feet[0],
      armL,
      armR,
      antenna,
      bulb,
      prop,
      face: { g: fg, tex: faceTex, drawn: "" },
      color: new THREE.Color(colorHex),
      tag,
      member,
      id,
      path: [],
      station: null,
      workLeft: 0,
      phase: Math.random() * 10,
      heading: 0,
      aisleZ: 0.9 + (idx % 4) * 0.42,
      gesture: null,
      gestureLeft: 0,
      nextGesture: 3 + Math.random() * 9,
      blinkIn: 1 + Math.random() * 4,
      wobble: 0,
      wobbleV: 0,
    };
    drawFace(r, "open", 0);
    return r;
  };

  const removeRobot = (r: Robot) => {
    if (r.station) r.station.taken = false;
    scene.remove(r.root);
    const i = pills.findIndex((p) => p.sprite === r.tag);
    if (i >= 0) pills.splice(i, 1);
  };

  const pickStation = (r: Robot): Station | null => {
    const down = r.member.status === "down";
    const free = stations.filter((s) => !s.taken && s !== r.station && (down ? s.kind === "dock" : s.kind !== "dock"));
    if (!free.length) return null;
    const weighted = free.flatMap((s) =>
      r.member.status === "busy" && (s.kind === "console" || s.kind === "holo") ? [s, s, s] : [s],
    );
    return weighted[Math.floor(Math.random() * weighted.length)];
  };

  const assign = (r: Robot, s: Station, instant: boolean) => {
    if (r.station) r.station.taken = false;
    s.taken = true;
    r.station = s;
    if (instant) {
      r.root.position.set(s.x, 0, s.z);
      r.heading = s.face;
      r.root.rotation.y = s.face;
      r.path = [];
      r.workLeft = 3 + Math.random() * 8;
      return;
    }
    // step back into the open aisle, walk along it, then up to the station
    const p = r.root.position;
    r.path = [];
    if (Math.abs(p.z - r.aisleZ) > 0.3) r.path.push(new THREE.Vector3(p.x, 0, r.aisleZ));
    r.path.push(new THREE.Vector3(s.x, 0, r.aisleZ), new THREE.Vector3(s.x, 0, s.z));
  };

  const workTime = (r: Robot) =>
    r.member.status === "busy" ? 12 + Math.random() * 14 : r.member.status === "down" ? 40 + Math.random() * 40 : 6 + Math.random() * 10;

  const angleTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const turnTo = (r: Robot, target: number, dt: number, k = 7) => {
    r.heading += angleTo(r.heading, target) * Math.min(1, dt * k);
    r.root.rotation.y = r.heading;
  };
  const damp = (v: number, target: number, dt: number, k = 10) => v + (target - v) * Math.min(1, dt * k);

  /* ---------- the drone ---------- */
  const visorMat = track(new THREE.MeshStandardMaterial({ color: 0x04060d, roughness: 0.08, metalness: 0.9 }));
  const drone = new THREE.Group();
  scene.add(drone);
  part(sphere, white, drone).scale.setScalar(0.26);
  part(sphere, joint, drone, 0, -0.02, 0).scale.set(0.27, 0.05, 0.27);
  const lensRing = new THREE.Mesh(track(new THREE.CircleGeometry(0.15, 28)), visorMat);
  lensRing.position.z = 0.252;
  drone.add(lensRing);
  const lens = new THREE.Mesh(track(new THREE.CircleGeometry(0.075, 24)), glow(C.cyan));
  lens.position.z = 0.256;
  drone.add(lens);
  for (const s of [-1, 1]) {
    addBox(white, 0.18, 0.04, 0.12, s * 0.33, 0, 0, drone).castShadow = true;
    addBox(glow(C.cyan), 0.03, 0.045, 0.125, s * 0.42, 0, 0, drone);
  }
  const thruster = glowSprite(radial("rgba(60,242,255,0.9)"), 0.45, 0.9);
  thruster.position.y = -0.3;
  drone.add(thruster);
  const coneMat = track(
    new THREE.MeshBasicMaterial({
      color: C.cyan,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  const scanCone = new THREE.Mesh(track(new THREE.ConeGeometry(0.6, 1.4, 28, 1, true)), coneMat);
  scanCone.position.y = -0.85;
  drone.add(scanCone);
  drone.position.set(4, 3, 0);
  const droneState = { target: new THREE.Vector3(4, 3, 0), vel: new THREE.Vector3(), scanning: -1, left: 3 };

  /* ---------- animation ---------- */
  let running = false;
  let raf = 0;
  let last = 0;
  let clock = 0;
  let holoTimer = 0;
  let ledTimer = 0;
  const pointer = new THREE.Vector2();
  const pointerNow = new THREE.Vector2();
  const tmp = new THREE.Vector3();
  const rel = new THREE.Vector3();
  const WHITE = new THREE.Color(0xffffff);

  const stepRobot = (r: Robot, dt: number) => {
    r.phase += dt;
    const p = r.phase;
    const walking = r.path.length > 0;
    const kind = r.station?.kind ?? "console";
    const napping = !walking && kind === "dock";

    // the springy antenna lags behind every move
    r.wobbleV += (-r.wobble * 60 - r.wobbleV * 6) * dt;
    r.wobble += r.wobbleV * dt;
    r.antenna.rotation.z = r.wobble;
    r.antenna.rotation.x = r.wobble * 0.5;
    r.bulb.color.copy(r.color).lerp(WHITE, 0.35).multiplyScalar(napping ? 0.2 : 0.55 + 0.45 * Math.sin(p * 3));
    if (r.prop) r.prop.rotation.y += dt * (walking ? 22 : 5);

    // pick the face for this moment
    r.blinkIn -= dt;
    let face: Face = "open";
    let lookX = 0;
    if (napping) face = "sleep";
    else if (r.gesture === "wave" || r.gesture === "hop" || r.gesture === "spin") face = "happy";
    else if (r.gesture === "look") lookX = Math.sin(p * 1.6) > 0 ? 1 : -1;
    else if (!walking && kind === "console") face = Math.sin(p * 0.45) > 0.75 ? "up" : "focus";
    else if (!walking && (kind === "holo" || kind === "rack")) face = "up";
    if (face !== "sleep" && face !== "happy" && r.blinkIn < 0) face = "blink";
    if (r.blinkIn < -0.13) r.blinkIn = 2 + Math.random() * 4;
    drawFace(r, face, lookX);

    if (walking) {
      r.gesture = null;
      const target = r.path[0];
      tmp.subVectors(target, r.root.position);
      tmp.y = 0;
      const dist = tmp.length();
      if (dist < 0.04) {
        r.path.shift();
        if (!r.path.length && r.station) r.workLeft = workTime(r);
      } else {
        r.root.position.addScaledVector(tmp.normalize(), Math.min(dist, WALK_SPEED * dt));
        const before = r.heading;
        turnTo(r, Math.atan2(tmp.x, tmp.z), dt);
        r.wobbleV -= angleTo(before, r.heading) * 6;
      }
      // a waddle: rock side to side, little steps, a bounce on each one
      const w = p * 9;
      r.body.rotation.z = Math.sin(w) * 0.16;
      r.body.position.y = Math.abs(Math.cos(w)) * 0.06;
      r.body.scale.set(1, 1, 1);
      r.footL.position.y = Math.max(0, Math.sin(w)) * 0.09;
      r.footR.position.y = Math.max(0, -Math.sin(w)) * 0.09;
      r.footL.position.z = Math.sin(w) * 0.08;
      r.footR.position.z = -Math.sin(w) * 0.08;
      r.armL.rotation.x = Math.sin(w) * 0.7;
      r.armR.rotation.x = -Math.sin(w) * 0.7;
      r.armL.rotation.z = damp(r.armL.rotation.z, 0.25, dt);
      r.armR.rotation.z = damp(r.armR.rotation.z, -0.25, dt);
      r.wobbleV += Math.cos(w) * dt * 14;
      return;
    }

    r.body.rotation.z = damp(r.body.rotation.z, 0, dt);
    r.footL.position.y = damp(r.footL.position.y, 0, dt, 14);
    r.footR.position.y = damp(r.footR.position.y, 0, dt, 14);
    r.footL.position.z = damp(r.footL.position.z, 0, dt);
    r.footR.position.z = damp(r.footR.position.z, 0, dt);

    if (!napping && !r.gesture) {
      r.nextGesture -= dt;
      if (r.nextGesture < 0) {
        const roll = Math.random();
        r.gesture = roll < 0.38 ? "wave" : roll < 0.65 ? "hop" : roll < 0.88 ? "look" : "spin";
        r.gestureLeft = r.gesture === "wave" ? 2.6 : r.gesture === "hop" ? 1.6 : r.gesture === "spin" ? 1.4 : 2.4;
        r.nextGesture = 9 + Math.random() * 14;
      }
    }

    if (r.gesture) {
      r.gestureLeft -= dt;
      const g = r.gesture;
      if (g === "wave") {
        // turn round to the camera and wave
        turnTo(r, 0, dt);
        r.armR.rotation.x = damp(r.armR.rotation.x, -0.2, dt);
        r.armR.rotation.z = damp(r.armR.rotation.z, -2.5 + Math.sin(p * 10) * 0.45, dt, 14);
        r.armL.rotation.x = damp(r.armL.rotation.x, 0, dt);
        r.armL.rotation.z = damp(r.armL.rotation.z, 0.2, dt);
        r.body.rotation.z = Math.sin(p * 5) * 0.06;
        r.body.position.y = damp(r.body.position.y, 0, dt);
      } else if (g === "hop") {
        // a happy little hop with squash and stretch, arms up
        const t = 1 - r.gestureLeft / 1.6;
        const hops = (t * 2) % 1;
        const air = Math.sin(hops * Math.PI);
        r.body.position.y = air * 0.32;
        r.body.scale.set(1 - air * 0.06 + (1 - air) * 0.04, 1 + air * 0.1 - (1 - air) * 0.08, 1 - air * 0.06 + (1 - air) * 0.04);
        r.armL.rotation.z = damp(r.armL.rotation.z, 2.4, dt, 14);
        r.armR.rotation.z = damp(r.armR.rotation.z, -2.4, dt, 14);
        if (air < 0.1) r.wobbleV += 0.6;
      } else if (g === "spin") {
        r.heading += dt * 9;
        r.root.rotation.y = r.heading;
        r.armL.rotation.z = damp(r.armL.rotation.z, 1.4, dt);
        r.armR.rotation.z = damp(r.armR.rotation.z, -1.4, dt);
        r.body.position.y = Math.abs(Math.sin(p * 10)) * 0.05;
      } else {
        // looking round: eyes dart, the body turns a little each way
        if (r.station) turnTo(r, r.station.face + Math.sin(p * 1.6) * 0.5, dt, 4);
        r.armL.rotation.z = damp(r.armL.rotation.z, 0.15, dt);
        r.armR.rotation.z = damp(r.armR.rotation.z, -0.15, dt);
      }
      if (r.gestureLeft <= 0) {
        r.gesture = null;
        r.body.scale.set(1, 1, 1);
      }
      return;
    }

    r.body.scale.set(1, 1, 1);
    if (r.station) turnTo(r, r.station.face, dt);
    if (kind === "console") {
      // typing: both mitts forward, tapping away, with a little lean in
      r.armL.rotation.x = damp(r.armL.rotation.x, -1.35 + Math.sin(p * 18) * 0.16, dt, 16);
      r.armR.rotation.x = damp(r.armR.rotation.x, -1.35 + Math.sin(p * 18 + 2) * 0.16, dt, 16);
      r.armL.rotation.z = damp(r.armL.rotation.z, 0.1, dt);
      r.armR.rotation.z = damp(r.armR.rotation.z, -0.1, dt);
      r.body.rotation.x = damp(r.body.rotation.x, 0.08, dt);
      r.body.position.y = Math.abs(Math.sin(p * 9)) * 0.012;
    } else if (kind === "holo") {
      // briefing at the holo globe: pointing up, then talking with its hands
      const point = Math.sin(p * 0.6) > 0;
      r.armR.rotation.x = damp(r.armR.rotation.x, point ? -2.5 : -1.0 + Math.sin(p * 4) * 0.4, dt);
      r.armL.rotation.x = damp(r.armL.rotation.x, -1.0 + Math.sin(p * 4 + 1) * 0.4, dt);
      r.armL.rotation.z = damp(r.armL.rotation.z, 0.2, dt);
      r.armR.rotation.z = damp(r.armR.rotation.z, -0.1, dt);
      r.body.rotation.x = damp(r.body.rotation.x, -0.12, dt);
      r.body.position.y = damp(r.body.position.y, 0, dt);
    } else if (kind === "rack") {
      // reaching up to swap a drive, on tiptoe
      r.armR.rotation.x = damp(r.armR.rotation.x, -2.6 + Math.sin(p * 3) * 0.25, dt);
      r.armL.rotation.x = damp(r.armL.rotation.x, -0.5, dt);
      r.armR.rotation.z = damp(r.armR.rotation.z, -0.1, dt);
      r.armL.rotation.z = damp(r.armL.rotation.z, 0.2, dt);
      r.body.rotation.x = damp(r.body.rotation.x, -0.1, dt);
      r.body.position.y = 0.04 + Math.sin(p * 3) * 0.02;
    } else {
      // napping on the pad: slumped forward, arms down, slow breathing
      r.armL.rotation.x = damp(r.armL.rotation.x, 0, dt, 3);
      r.armR.rotation.x = damp(r.armR.rotation.x, 0, dt, 3);
      r.armL.rotation.z = damp(r.armL.rotation.z, 0.05, dt, 3);
      r.armR.rotation.z = damp(r.armR.rotation.z, -0.05, dt, 3);
      r.body.rotation.x = damp(r.body.rotation.x, 0.22, dt, 3);
      const breath = Math.sin(p * 1.3);
      r.body.position.y = -0.02 + breath * 0.01;
      r.body.scale.set(1 + breath * 0.015, 1 - breath * 0.02, 1 + breath * 0.015);
    }
    if (r.station?.screen) r.station.screen.color.setScalar(1);
    r.workLeft -= dt;
    // robots that are down keep napping until their status changes
    if (napping && r.member.status === "down") r.workLeft = Math.max(r.workLeft, 1);
    if (r.workLeft <= 0) {
      if (r.station?.screen) r.station.screen.color.setHex(DIM_SCREEN);
      r.body.rotation.x = 0;
      const next = pickStation(r);
      if (next) assign(r, next, false);
      else r.workLeft = 4;
    }
  };

  const stepDrone = (dt: number) => {
    const s = droneState;
    s.left -= dt;
    if (s.left <= 0) {
      if (s.scanning < 0 && robots.length && Math.random() < 0.55) {
        s.scanning = Math.floor(Math.random() * robots.length);
        s.left = 3.5;
      } else {
        s.scanning = -1;
        s.target.set((Math.random() - 0.5) * 20, 2.4 + Math.random() * 1.2, -2.2 + Math.random() * 4);
        s.left = 3 + Math.random() * 3;
      }
    }
    const watched = s.scanning >= 0 ? robots[s.scanning] : undefined;
    if (watched) s.target.copy(watched.root.position).add(tmp.set(0, 2.3, 0.1));
    // a springy chase toward the target, so it swoops and settles
    tmp.subVectors(s.target, drone.position).multiplyScalar(2.2);
    s.vel.lerp(tmp, Math.min(1, dt * 2.5));
    drone.position.addScaledVector(s.vel, dt);
    drone.position.y += Math.sin(clock * 2.6) * 0.004;
    const toCam = Math.atan2(camera.position.x - drone.position.x, camera.position.z - drone.position.z);
    const yawTarget = !watched && s.vel.lengthSq() > 0.05 ? Math.atan2(s.vel.x, s.vel.z) : toCam;
    drone.rotation.y += angleTo(drone.rotation.y, yawTarget) * Math.min(1, dt * 4);
    drone.rotation.z = THREE.MathUtils.clamp(-s.vel.x * 0.08, -0.35, 0.35);
    drone.rotation.x = THREE.MathUtils.clamp(s.vel.z * 0.08, -0.3, 0.3);
    coneMat.opacity = damp(coneMat.opacity, watched ? 0.14 + Math.sin(clock * 10) * 0.05 : 0, dt, 6);
    thruster.material.opacity = 0.6 + Math.sin(clock * 30) * 0.25;
  };

  const placeCamera = (dt: number) => {
    pointerNow.lerp(pointer, Math.min(1, dt * 3));
    const sway = Math.sin(clock * 0.11) * 0.05;
    rel.subVectors(camBase, lookAt).applyAxisAngle(THREE.Object3D.DEFAULT_UP, sway);
    camera.position.copy(lookAt).add(rel);
    camera.position.x += pointerNow.x * 0.9;
    camera.position.y -= pointerNow.y * 0.35;
    camera.lookAt(lookAt);
  };

  const animate = (dt: number) => {
    placeCamera(dt);
    for (const r of robots) stepRobot(r, dt);
    stepDrone(dt);
    globeWire.rotation.y += dt * 0.35;
    globeCore.rotation.y += dt * 0.2;
    orbit.rotation.z += dt * 0.6;
    moon.position.set(Math.cos(clock * 0.9) * 1.05, Math.sin(clock * 0.9) * 0.33, Math.sin(clock * 0.9) * -0.35);
    globe.position.y = 2.75 + Math.sin(clock * 1.2) * 0.06;
    ringedBody.rotation.y += dt * 0.03;
    world.rotation.y += dt * 0.025;
    starLayers[0].opacity = 0.75 + Math.sin(clock * 1.3) * 0.2;
    starLayers[1].opacity = 0.75 + Math.sin(clock * 0.9 + 2) * 0.2;
    for (const [i, h] of holos.entries()) h.mesh.position.y = 2.35 + Math.sin(clock * 1.1 + i * 1.7) * 0.05;
    for (const [i, m] of pads.entries()) m.opacity = 0.35 + Math.sin(clock * 2 + i) * 0.2;
    holoTimer += dt;
    if (holoTimer > 0.15) {
      holoTimer = 0;
      for (const h of holos) drawHolo(h, clock);
    }
    ledTimer += dt;
    if (ledTimer > 0.12) {
      ledTimer = 0;
      for (let k = 0; k < 10; k++) {
        const i = Math.floor(Math.random() * ledColors.length);
        leds.setColorAt(i, Math.random() < 0.7 ? ledColors[i] : ledOff);
      }
      if (leds.instanceColor) leds.instanceColor.needsUpdate = true;
    }
  };

  const frame = (now: number) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    animate(dt);
    renderer.render(scene, camera);
  };

  const renderStill = () => {
    for (const h of holos) drawHolo(h, clock);
    animate(0.016);
    renderer.render(scene, camera);
  };

  const api: ComputerRoom = {
    setCrew(crew) {
      const byId = new Map(robots.map((r) => [r.id, r]));
      const next: Robot[] = [];
      crew.forEach((m, i) => {
        const id = m.name || `#${i}`;
        const existing = byId.get(id);
        if (existing) {
          existing.member = m;
          byId.delete(id);
          next.push(existing);
        } else {
          const r = makeRobot(m, i, id);
          const s = pickStation(r);
          if (s) assign(r, s, true);
          else r.root.position.set(0, 0, 1.5);
          next.push(r);
        }
      });
      byId.forEach(removeRobot);
      robots.splice(0, robots.length, ...next);
      if (!running) renderStill();
    },
    resize(width, height) {
      viewW = Math.max(1, width);
      viewH = Math.max(1, height);
      renderer.setSize(viewW, viewH, false);
      const aspect = viewW / viewH;
      camera.aspect = aspect;
      // Show the deck from wall to wall on a wide banner; on a narrow screen, zoom in on the middle.
      const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(46)) / aspect);
      camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(half) * 2, 24, 38);
      camera.updateProjectionMatrix();
      for (const p of pills) sizePill(p);
      if (!running) renderStill();
    },
    pointer(x, y) {
      pointer.set(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1));
    },
    start() {
      if (running || opts.reducedMotion) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    dispose() {
      api.stop();
      for (const d of disposables) d.dispose();
      leds.dispose();
      renderer.dispose();
    },
  };
  return api;
}
