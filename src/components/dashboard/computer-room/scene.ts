/**
 * The homepage computer room: an isometric 3D diorama of neon-edged rooms joined by glowing corridors, with robots
 * walking between desks and server racks and working at them. Plain three.js, no React, so it can be loaded on demand.
 */
import * as THREE from "three";

export interface CrewMember {
  /** Shown on a tag above the robot. Empty for the helper bots that fill the room. */
  name: string;
  /** "busy" robots spend longer at desks; "down" robots sit in the lounge. */
  status: string;
}

export interface ComputerRoom {
  setCrew(crew: CrewMember[]): void;
  resize(width: number, height: number): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

const COLORS = {
  cyan: 0x3cf2ff,
  violet: 0x8b5cf6,
  green: 0x2bff88,
  amber: 0xffb547,
  pink: 0xff5fd2,
  ink: 0xdbe7ff,
} as const;

const ROBOT_ACCENTS = [COLORS.cyan, COLORS.violet, COLORS.green, COLORS.amber, COLORS.pink];

type StationKind = "desk" | "rack" | "wall" | "lounge";

interface Station {
  /** Where the robot stands. */
  x: number;
  z: number;
  /** Which way it faces while working (radians, 0 = +z). */
  face: number;
  room: number;
  kind: StationKind;
  /** The screen it lights up while someone works there. */
  screen?: THREE.MeshBasicMaterial;
  taken: boolean;
}

interface Room {
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  color: number;
}

/* Rooms sit along the screen's horizontal (the x - z diagonal), like islands on a map. */
const ROOMS: Room[] = [
  { name: "Server Bay", x: -8, z: 8.5, w: 7, d: 7, color: COLORS.violet },
  { name: "Ops Floor", x: -0.5, z: 1.5, w: 9, d: 9, color: COLORS.cyan },
  { name: "Trading Desk", x: 8, z: -5, w: 7, d: 6, color: COLORS.amber },
  { name: "Build Lab", x: 12.5, z: -12, w: 6, d: 6, color: COLORS.green },
  { name: "Lounge", x: 5.5, z: 8.5, w: 5, d: 4.5, color: COLORS.pink },
];

/** Which rooms a corridor joins. Each corridor runs along x from the first room, then along z into the second. */
const LINKS: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [4, 1],
];

const FLOOR_Y = 0;
const WALK_SPEED = 1.5;
const ROBOT_SCALE = 1.1;

export function createComputerRoom(
  canvas: HTMLCanvasElement,
  opts: { reducedMotion: boolean; fontFamily?: string },
): ComputerRoom {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-10, 10, 5, -5, 0.1, 200);
  let viewW = 1;
  let viewH = 1;
  function sizePill(p: { sprite: THREE.Sprite; px: number; aspect: number; parentScale: number }) {
    const unitsPerPx = (camera.top - camera.bottom) / viewH;
    const h = (p.px * unitsPerPx) / p.parentScale;
    p.sprite.scale.set(h * p.aspect, h, 1);
  }
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  /* ---------- light ---------- */
  scene.add(new THREE.HemisphereLight(0x9fb8ff, 0x0a0f22, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-6, 14, 8);
  scene.add(key);
  for (const r of ROOMS) {
    const glow = new THREE.PointLight(r.color, 6, 9, 1.6);
    glow.position.set(r.x, 2.6, r.z);
    scene.add(glow);
  }

  /* ---------- shared materials ---------- */
  const floorMat = track(new THREE.MeshStandardMaterial({ color: 0x0b1226, roughness: 0.85, metalness: 0.2 }));
  const corridorMat = track(new THREE.MeshStandardMaterial({ color: 0x0a1020, roughness: 0.9, metalness: 0.1 }));
  const furnitureMat = track(new THREE.MeshStandardMaterial({ color: 0x1b2540, roughness: 0.6, metalness: 0.4 }));
  const rackMat = track(new THREE.MeshStandardMaterial({ color: 0x0f1630, roughness: 0.45, metalness: 0.6 }));
  const box = track(new THREE.BoxGeometry(1, 1, 1));
  const neonMats = new Map<number, { line: THREE.MeshBasicMaterial; halo: THREE.MeshBasicMaterial }>();
  const neon = (color: number) => {
    let m = neonMats.get(color);
    if (!m) {
      m = {
        line: track(new THREE.MeshBasicMaterial({ color, toneMapped: false })),
        halo: track(
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.16,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          }),
        ),
      };
      neonMats.set(color, m);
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
  ) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  /** A glowing outline round a rectangle: a bright thin strip plus a wide soft halo. */
  const outline = (cx: number, cz: number, w: number, d: number, color: number, y: number) => {
    const { line, halo } = neon(color);
    const t = 0.07;
    const edges: [number, number, number, number][] = [
      [cx, cz - d / 2, w, t],
      [cx, cz + d / 2, w, t],
      [cx - w / 2, cz, t, d],
      [cx + w / 2, cz, t, d],
    ];
    for (const [x, z, ew, ed] of edges) {
      addBox(line, ew, 0.05, ed, x, y, z);
      addBox(halo, ew + (ew > ed ? 0.4 : 0.45), 0.02, ed + (ed > ew ? 0.4 : 0.45), x, y - 0.01, z);
    }
  };

  /* ---------- code-screen texture, shared by every monitor ---------- */
  const codeCanvas = document.createElement("canvas");
  codeCanvas.width = 128;
  codeCanvas.height = 256;
  {
    const g = codeCanvas.getContext("2d")!;
    g.fillStyle = "#061024";
    g.fillRect(0, 0, 128, 256);
    const palette = ["#3cf2ff", "#8b5cf6", "#2bff88", "#dbe7ff", "#ffb547"];
    for (let row = 0; row < 32; row++) {
      let x = 6 + (row % 4) * 6;
      while (x < 118) {
        const len = 6 + Math.floor(Math.random() * 26);
        g.fillStyle = palette[Math.floor(Math.random() * palette.length)];
        g.globalAlpha = 0.55 + Math.random() * 0.45;
        g.fillRect(x, row * 8 + 2, Math.min(len, 122 - x), 3);
        x += len + 5;
        if (Math.random() < 0.25) break;
      }
    }
  }
  const codeTex = track(new THREE.CanvasTexture(codeCanvas));
  codeTex.colorSpace = THREE.SRGBColorSpace;
  codeTex.wrapS = codeTex.wrapT = THREE.RepeatWrapping;
  codeTex.repeat.set(1, 0.5);
  const screenTextures: THREE.Texture[] = [];
  const screenMaterial = () => {
    const tex = track(codeTex.clone());
    tex.offset.y = Math.random();
    screenTextures.push(tex);
    return track(new THREE.MeshBasicMaterial({ map: tex, color: 0x7f8fb0, toneMapped: false }));
  };

  /* ---------- floating name pills ---------- */
  // Pills keep a fixed size on screen (in CSS pixels), whatever the zoom, so they stay readable on a phone.
  const pills: { sprite: THREE.Sprite; px: number; aspect: number; parentScale: number }[] = [];
  const labelSprite = (text: string, color: number, px: number, parentScale = 1) => {
    const c = document.createElement("canvas");
    const g = c.getContext("2d")!;
    const font = `600 40px ${opts.fontFamily || "system-ui, sans-serif"}`;
    g.font = font;
    const tw = Math.ceil(g.measureText(text).width);
    c.width = tw + 110;
    c.height = 84;
    g.font = font;
    const hex = `#${color.toString(16).padStart(6, "0")}`;
    g.fillStyle = "rgba(3,6,18,0.86)";
    g.strokeStyle = hex;
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(3, 3, c.width - 6, c.height - 6, 38);
    g.fill();
    g.stroke();
    g.fillStyle = hex;
    g.beginPath();
    g.arc(44, c.height / 2, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#dbe7ff";
    g.textBaseline = "middle";
    g.fillText(text, 70, c.height / 2 + 2);
    const tex = track(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = track(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    const s = new THREE.Sprite(mat);
    s.renderOrder = 10;
    pills.push({ sprite: s, px, aspect: c.width / c.height, parentScale });
    sizePill(pills[pills.length - 1]);
    return s;
  };

  /* ---------- rooms, corridors, furniture ---------- */
  const stations: Station[] = [];
  const racksLeds: { mesh: THREE.InstancedMesh; colors: THREE.Color[] }[] = [];
  const holo: { mat: THREE.MeshBasicMaterial; tex: THREE.Texture }[] = [];

  for (const [a, b] of LINKS) {
    const A = ROOMS[a];
    const B = ROOMS[b];
    const color = A.color;
    // along x at A.z, then along z at B.x
    const x0 = Math.min(A.x, B.x);
    const x1 = Math.max(A.x, B.x);
    const z0 = Math.min(A.z, B.z);
    const z1 = Math.max(A.z, B.z);
    const wid = 1.3;
    if (x1 - x0 > 0.01) {
      addBox(corridorMat, x1 - x0 + wid, 0.08, wid, (x0 + x1) / 2, FLOOR_Y - 0.04, A.z);
      outline((x0 + x1) / 2, A.z, x1 - x0 + wid, wid, color, FLOOR_Y + 0.01);
    }
    if (z1 - z0 > 0.01) {
      addBox(corridorMat, wid, 0.08, z1 - z0 + wid, B.x, FLOOR_Y - 0.04, (z0 + z1) / 2);
      outline(B.x, (z0 + z1) / 2, wid, z1 - z0 + wid, B.color, FLOOR_Y + 0.01);
    }
  }

  ROOMS.forEach((r, ri) => {
    addBox(floorMat, r.w, 0.3, r.d, r.x, FLOOR_Y - 0.1, r.z);
    outline(r.x, r.z, r.w, r.d, r.color, FLOOR_Y + 0.06);
    const label = labelSprite(r.name, r.color, 22);
    label.position.set(r.x - r.w / 2 + 0.6, 2.7, r.z - r.d / 2 + 0.6);
    scene.add(label);

    if (r.name === "Server Bay") {
      // Racks along the two far walls, lights facing the camera, techs working in front of them.
      const ledsPer = 18;
      const racks: { x: number; z: number; alongX: boolean }[] = [];
      for (let i = 0; i < 4; i++) racks.push({ x: r.x - 2.4 + i * 1.6, z: r.z - r.d / 2 + 0.6, alongX: true });
      for (let i = 0; i < 3; i++) racks.push({ x: r.x - r.w / 2 + 0.6, z: r.z - 1.2 + i * 1.6, alongX: false });
      const leds = new THREE.InstancedMesh(
        box,
        track(new THREE.MeshBasicMaterial({ toneMapped: false })),
        racks.length * ledsPer,
      );
      const colors: THREE.Color[] = [];
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const pos = new THREE.Vector3();
      let li = 0;
      for (const k of racks) {
        const [w, d] = k.alongX ? [1.1, 0.8] : [0.8, 1.1];
        addBox(rackMat, w, 2.0, d, k.x, 1.0, k.z);
        addBox(neon(COLORS.violet).line, w + 0.02, 0.04, d + 0.02, k.x, 2.02, k.z);
        for (let j = 0; j < ledsPer; j++) {
          const across = -0.36 + (j % 3) * 0.36;
          const ly = 0.35 + Math.floor(j / 3) * 0.28;
          if (k.alongX) {
            pos.set(k.x + across, ly, k.z + 0.41);
            m4.compose(pos, q, new THREE.Vector3(0.18, 0.05, 0.02));
          } else {
            pos.set(k.x + 0.41, ly, k.z + across);
            m4.compose(pos, q, new THREE.Vector3(0.02, 0.05, 0.18));
          }
          leds.setMatrixAt(li, m4);
          const c = new THREE.Color(Math.random() < 0.8 ? COLORS.green : COLORS.cyan);
          colors.push(c);
          leds.setColorAt(li, c);
          li++;
        }
        stations.push(
          k.alongX
            ? { x: k.x, z: k.z + 1.05, face: Math.PI, room: ri, kind: "rack", taken: false }
            : { x: k.x + 1.05, z: k.z, face: -Math.PI / 2, room: ri, kind: "rack", taken: false },
        );
      }
      scene.add(leds);
      racksLeds.push({ mesh: leds, colors });
    }

    if (r.name === "Ops Floor" || r.name === "Trading Desk" || r.name === "Build Lab") {
      // Desks round the edges, so the middle of the room stays clear for walking. The angle turns the desk so its
      // screens face that way: 0 faces the camera's side (+z), PI/2 faces +x.
      const spots: [number, number, number][] = [];
      if (r.name === "Ops Floor") {
        for (let i = 0; i < 3; i++) spots.push([r.x - 1.6 + i * 2.4, r.z - r.d / 2 + 1.1, 0]);
        for (let i = 0; i < 2; i++) spots.push([r.x - 1.4 + i * 2.6, r.z + r.d / 2 - 1.1, Math.PI]);
      } else if (r.name === "Trading Desk") {
        for (let i = 0; i < 3; i++) spots.push([r.x - 2.2 + i * 2.2, r.z - r.d / 2 + 1.1, 0]);
        spots.push([r.x - r.w / 2 + 1.1, r.z + 1.0, Math.PI / 2]);
      } else {
        spots.push([r.x - 1.3, r.z - r.d / 2 + 1.1, 0]);
        spots.push([r.x + 1.3, r.z - r.d / 2 + 1.1, 0]);
        spots.push([r.x - r.w / 2 + 1.1, r.z + 1.0, Math.PI / 2]);
      }
      for (const [dx, dz, face] of spots) {
        const desk = new THREE.Group();
        desk.position.set(dx, 0, dz);
        desk.rotation.y = face;
        scene.add(desk);
        // screens face local +z, toward the robot, who stands at local +z facing -z
        addBox(furnitureMat, 1.5, 0.08, 0.7, 0, 0.72, -0.15, desk);
        addBox(furnitureMat, 0.08, 0.72, 0.6, -0.68, 0.36, -0.15, desk);
        addBox(furnitureMat, 0.08, 0.72, 0.6, 0.68, 0.36, -0.15, desk);
        const screens = r.name === "Trading Desk" ? [-0.45, 0.45] : [0];
        let main: THREE.MeshBasicMaterial | undefined;
        for (const sx of screens) {
          addBox(rackMat, 0.82, 0.52, 0.05, sx, 1.08, -0.36, desk);
          addBox(rackMat, 0.06, 0.3, 0.06, sx, 0.86, -0.38, desk);
          const mat = screenMaterial();
          const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(0.74, 0.44)), mat);
          screen.position.set(sx, 1.08, -0.33);
          desk.add(screen);
          main ??= mat;
        }
        addBox(neon(r.color).line, 0.5, 0.02, 0.16, 0, 0.77, 0.02, desk);
        // the spot where the robot stands, in world space
        const standX = dx + Math.sin(face) * 0.65;
        const standZ = dz + Math.cos(face) * 0.65;
        stations.push({ x: standX, z: standZ, face: face + Math.PI, room: ri, kind: "desk", screen: main, taken: false });
      }
    }

    if (r.name === "Ops Floor") {
      // A big holographic wall screen on the left wall, facing into the room.
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 128;
      const g = c.getContext("2d")!;
      g.strokeStyle = "#3cf2ff";
      g.lineWidth = 3;
      g.beginPath();
      for (let i = 0; i <= 32; i++) {
        const y = 92 - Math.sin(i / 3) * 18 - i * 1.4 - Math.random() * 10;
        if (i === 0) g.moveTo(8 + i * 7.5, y);
        else g.lineTo(8 + i * 7.5, y);
      }
      g.stroke();
      g.fillStyle = "#8b5cf6";
      for (let i = 0; i < 12; i++) g.fillRect(14 + i * 20, 118 - Math.random() * 22, 10, 30);
      g.strokeStyle = "rgba(60,242,255,0.5)";
      g.strokeRect(2, 2, 252, 124);
      const tex = track(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = track(
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      const wall = new THREE.Mesh(track(new THREE.PlaneGeometry(3.2, 1.6)), mat);
      const wx = r.x - r.w / 2 + 0.3;
      wall.position.set(wx, 1.7, r.z + 0.2);
      wall.rotation.y = Math.PI / 2;
      scene.add(wall);
      holo.push({ mat, tex });
      addBox(neon(COLORS.cyan).line, 0.06, 0.06, 3.2, wx, 0.85, r.z + 0.2);
      stations.push({ x: wx + 1.3, z: r.z + 0.2, face: -Math.PI / 2, room: ri, kind: "wall", taken: false });
    }

    if (r.name === "Lounge") {
      // A sofa, a table and a plant; robots that are down rest here.
      addBox(furnitureMat, 2.6, 0.42, 0.9, r.x, 0.21, r.z - 1.3);
      addBox(furnitureMat, 2.6, 0.6, 0.25, r.x, 0.5, r.z - 1.65);
      addBox(neon(COLORS.pink).line, 2.62, 0.04, 0.92, r.x, 0.44, r.z - 1.3);
      addBox(furnitureMat, 1.0, 0.36, 0.6, r.x, 0.18, r.z + 0.6);
      const pot = addBox(furnitureMat, 0.4, 0.4, 0.4, r.x + r.w / 2 - 0.6, 0.2, r.z - r.d / 2 + 0.6);
      const leaf = track(new THREE.MeshStandardMaterial({ color: 0x1f8f5a, roughness: 0.7 }));
      const bush = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.42, 0)), leaf);
      bush.position.set(pot.position.x, 0.75, pot.position.z);
      scene.add(bush);
      for (let i = 0; i < 3; i++) {
        stations.push({ x: r.x - 0.9 + i * 0.9, z: r.z - 0.55, face: 0, room: ri, kind: "lounge", taken: false });
      }
    }
  });

  /* ---------- data packets flowing along corridors ---------- */
  const packetGeo = track(new THREE.BoxGeometry(0.16, 0.16, 0.16));
  const packets = LINKS.flatMap(([a, b], li) =>
    [0, 0.5].map((phase) => {
      const mesh = new THREE.Mesh(packetGeo, neon(ROOMS[a].color).line);
      scene.add(mesh);
      return { a, b, t: phase + li * 0.13, mesh };
    }),
  );
  const corridorPoint = (a: number, b: number, t: number, out: THREE.Vector3) => {
    const A = ROOMS[a];
    const B = ROOMS[b];
    const lx = Math.abs(B.x - A.x);
    const lz = Math.abs(B.z - A.z);
    const d = t * (lx + lz);
    if (d <= lx) out.set(A.x + Math.sign(B.x - A.x) * d, 0.3, A.z);
    else out.set(B.x, 0.3, A.z + Math.sign(B.z - A.z) * (d - lx));
    return out;
  };

  /* ---------- robots ---------- */
  const bodyMat = track(new THREE.MeshStandardMaterial({ color: 0xdfe7f5, roughness: 0.35, metalness: 0.45 }));
  const jointMat = track(new THREE.MeshStandardMaterial({ color: 0x2a3552, roughness: 0.5, metalness: 0.6 }));
  const shadowTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(0,0,0,0.65)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return track(new THREE.CanvasTexture(c));
  })();
  const shadowMat = track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  const shadowGeo = track(new THREE.PlaneGeometry(0.9, 0.9));
  const antennaGeo = track(new THREE.SphereGeometry(0.06, 10, 8));

  interface Robot {
    root: THREE.Group;
    body: THREE.Group;
    head: THREE.Object3D;
    legL: THREE.Object3D;
    legR: THREE.Object3D;
    armL: THREE.Object3D;
    armR: THREE.Object3D;
    bulb: THREE.MeshBasicMaterial;
    accent: THREE.Color;
    tag?: THREE.Sprite;
    member: CrewMember;
    path: THREE.Vector3[];
    station: Station | null;
    workLeft: number;
    phase: number;
    heading: number;
  }

  const robots: Robot[] = [];

  const makeRobot = (member: CrewMember, idx: number): Robot => {
    const accent = ROBOT_ACCENTS[idx % ROBOT_ACCENTS.length];
    const glow = neon(accent).line;
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);

    const limb = (w: number, h: number, x: number, y: number, mat: THREE.Material) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      addBox(mat, w, h, w, 0, -h / 2, 0, pivot);
      body.add(pivot);
      return pivot;
    };
    const legL = limb(0.15, 0.38, -0.12, 0.38, jointMat);
    const legR = limb(0.15, 0.38, 0.12, 0.38, jointMat);
    addBox(bodyMat, 0.52, 0.46, 0.36, 0, 0.62, 0, body);
    addBox(glow, 0.3, 0.06, 0.02, 0, 0.66, 0.185, body);
    const armL = limb(0.11, 0.38, -0.33, 0.8, bodyMat);
    const armR = limb(0.11, 0.38, 0.33, 0.8, bodyMat);
    const head = new THREE.Group();
    head.position.set(0, 1.04, 0);
    body.add(head);
    addBox(bodyMat, 0.44, 0.34, 0.36, 0, 0, 0, head);
    addBox(glow, 0.34, 0.1, 0.02, 0, 0.01, 0.185, head);
    addBox(jointMat, 0.03, 0.18, 0.03, 0.1, 0.25, 0, head);
    const bulb = track(new THREE.MeshBasicMaterial({ color: accent, toneMapped: false }));
    const ball = new THREE.Mesh(antennaGeo, bulb);
    ball.position.set(0.1, 0.36, 0);
    head.add(ball);
    root.scale.setScalar(ROBOT_SCALE);
    scene.add(root);

    let tag: THREE.Sprite | undefined;
    if (member.name) {
      tag = labelSprite(member.name, accent, 17, ROBOT_SCALE);
      tag.position.set(0, 1.75, 0);
      root.add(tag);
    }
    return {
      root,
      body,
      head,
      legL,
      legR,
      armL,
      armR,
      bulb,
      accent: new THREE.Color(accent),
      tag,
      member,
      path: [],
      station: null,
      workLeft: 0,
      phase: Math.random() * Math.PI * 2,
      heading: 0,
    };
  };

  const removeRobot = (r: Robot) => {
    if (r.station) r.station.taken = false;
    scene.remove(r.root);
    const i = pills.findIndex((p) => p.sprite === r.tag);
    if (i >= 0) pills.splice(i, 1);
  };

  /** A route that stays on floors and corridors: out of this room, along the corridor chain, into the next. */
  const routeTo = (from: THREE.Vector3, fromRoom: number, s: Station): THREE.Vector3[] => {
    const pts: THREE.Vector3[] = [];
    const chain = roomChain(fromRoom, s.room);
    pts.push(new THREE.Vector3(ROOMS[fromRoom].x, 0, ROOMS[fromRoom].z));
    for (let i = 1; i < chain.length; i++) {
      const A = ROOMS[chain[i - 1]];
      const B = ROOMS[chain[i]];
      // corridors run along x at the first room's z, then along z at the second room's x,
      // whichever end of the link we start from
      const forward = LINKS.some(([a, b]) => a === chain[i - 1] && b === chain[i]);
      const corner = forward ? new THREE.Vector3(B.x, 0, A.z) : new THREE.Vector3(A.x, 0, B.z);
      pts.push(corner, new THREE.Vector3(B.x, 0, B.z));
    }
    pts.push(new THREE.Vector3(s.x, 0, s.z));
    // skip the first point if we're already standing on it
    if (pts.length && pts[0].distanceTo(from) < 0.05) pts.shift();
    return pts;
  };

  const roomChain = (a: number, b: number): number[] => {
    // breadth-first over the links
    const prev = new Map<number, number>([[a, -1]]);
    const queue = [a];
    while (queue.length) {
      const n = queue.shift()!;
      if (n === b) break;
      for (const [x, y] of LINKS) {
        const m = x === n ? y : y === n ? x : -1;
        if (m >= 0 && !prev.has(m)) {
          prev.set(m, n);
          queue.push(m);
        }
      }
    }
    const out: number[] = [];
    for (let n = b; n !== -1; n = prev.get(n) ?? -1) out.unshift(n);
    return out;
  };

  const roomOf = (p: THREE.Vector3) => {
    let best = 1;
    let bd = Infinity;
    ROOMS.forEach((r, i) => {
      const d = Math.abs(p.x - r.x) / r.w + Math.abs(p.z - r.z) / r.d;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };

  const pickStation = (r: Robot): Station | null => {
    const down = r.member.status === "down";
    const free = stations.filter((s) => !s.taken && s !== r.station && (down ? s.kind === "lounge" : s.kind !== "lounge"));
    if (!free.length) return null;
    // busy robots favour desks; helpers wander anywhere
    const weighted = free.flatMap((s) => (r.member.status === "busy" && s.kind === "desk" ? [s, s, s] : [s]));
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
    } else {
      r.path = routeTo(r.root.position, roomOf(r.root.position), s);
    }
  };

  /* ---------- camera fit ---------- */
  // The points the view must show: every room's floor corners, and the tops of its labels and racks.
  const extents: THREE.Vector3[] = [];
  for (const r of ROOMS) {
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      extents.push(new THREE.Vector3(r.x + (dx * r.w) / 2, -0.2, r.z + (dz * r.d) / 2));
      extents.push(new THREE.Vector3(r.x + (dx * r.w) / 2, 2.2, r.z + (dz * r.d) / 2));
    }
    extents.push(new THREE.Vector3(r.x - r.w / 2 + 0.6, 3.05, r.z - r.d / 2 + 0.6));
  }
  const center = new THREE.Vector3();
  for (const p of extents) center.add(p);
  center.divideScalar(extents.length);

  const placeCamera = (sway: number) => {
    const az = Math.PI / 4 + sway;
    const el = 0.58; // about 33 degrees down
    const dist = 60;
    camera.position.set(
      center.x + Math.sin(az) * Math.cos(el) * dist,
      center.y + Math.sin(el) * dist,
      center.z + Math.cos(az) * Math.cos(el) * dist,
    );
    camera.lookAt(center);
  };

  const fit = () => {
    placeCamera(0);
    camera.updateMatrixWorld();
    const inv = camera.matrixWorldInverse;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const p = new THREE.Vector3();
    for (const e of extents) {
      p.copy(e).applyMatrix4(inv);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    // a little room for the gentle camera sway, and for the header and crew chips laid over the scene
    const halfW = ((maxX - minX) / 2) * 1.05;
    const halfH = ((maxY - minY) / 2) * 1.18;
    const aspect = viewW / viewH;
    // On a narrow screen the whole map would be tiny, so zoom in on the middle and let the end rooms crop.
    const zoom = Math.min(1, Math.max(0.55, aspect / 3));
    const hw = Math.max(halfW, halfH * aspect) * zoom;
    const hh = hw / aspect;
    const midX = (minX + maxX) / 2;
    // shift the rooms down a touch, clear of the header
    const midY = (minY + maxY) / 2 + hh * 0.07;
    camera.left = midX - hw;
    camera.right = midX + hw;
    camera.top = midY + hh;
    camera.bottom = midY - hh;
    camera.updateProjectionMatrix();
    for (const p of pills) sizePill(p);
  };

  /* ---------- animation ---------- */
  let running = false;
  let raf = 0;
  let last = 0;
  let clock = 0;
  let ledTimer = 0;
  const tmp = new THREE.Vector3();
  const ledOff = new THREE.Color(0x0a1a14);

  const stepRobot = (r: Robot, dt: number) => {
    r.phase += dt;
    if (r.path.length) {
      const target = r.path[0];
      tmp.subVectors(target, r.root.position);
      tmp.y = 0;
      const dist = tmp.length();
      if (dist < 0.04) {
        r.path.shift();
        if (!r.path.length && r.station) r.workLeft = workTime(r);
      } else {
        const stepLen = Math.min(dist, WALK_SPEED * dt);
        r.root.position.addScaledVector(tmp.normalize(), stepLen);
        turnTo(r, Math.atan2(tmp.x, tmp.z), dt);
      }
      const swing = Math.sin(r.phase * 9) * 0.6;
      r.legL.rotation.x = swing;
      r.legR.rotation.x = -swing;
      r.armL.rotation.x = -swing * 0.8;
      r.armR.rotation.x = swing * 0.8;
      r.body.position.y = Math.abs(Math.sin(r.phase * 9)) * 0.05;
      r.head.rotation.y *= 0.9;
      return;
    }

    // at a station: face it and work
    if (r.station) turnTo(r, r.station.face, dt);
    r.legL.rotation.x *= 0.8;
    r.legR.rotation.x *= 0.8;
    r.body.position.y *= 0.8;
    const kind = r.station?.kind ?? "lounge";
    if (kind === "desk") {
      // typing: both forearms out, small quick taps
      r.armL.rotation.x = -1.1 + Math.sin(r.phase * 18) * 0.12;
      r.armR.rotation.x = -1.1 + Math.sin(r.phase * 18 + 1.7) * 0.12;
      r.head.rotation.y = Math.sin(r.phase * 0.7) * 0.15;
    } else if (kind === "rack") {
      // reaching up to swap a drive
      r.armR.rotation.x = -2.2 + Math.sin(r.phase * 3) * 0.25;
      r.armL.rotation.x = -0.3;
      r.head.rotation.y = Math.sin(r.phase * 1.3) * 0.2;
    } else if (kind === "wall") {
      // pointing at the big screen
      r.armR.rotation.x = -1.6 + Math.sin(r.phase * 1.5) * 0.4;
      r.armL.rotation.x *= 0.85;
      r.head.rotation.y = Math.sin(r.phase * 0.9) * 0.25;
    } else {
      r.armL.rotation.x *= 0.85;
      r.armR.rotation.x *= 0.85;
      r.head.rotation.y = Math.sin(r.phase * 0.4) * 0.5;
    }
    if (r.station?.screen) r.station.screen.color.setScalar(1);
    r.workLeft -= dt;
    if (r.workLeft <= 0) {
      if (r.station?.screen) r.station.screen.color.setHex(0x7f8fb0);
      const next = pickStation(r);
      if (next) assign(r, next, false);
      else r.workLeft = 4;
    }
  };

  const workTime = (r: Robot) =>
    r.member.status === "busy" ? 12 + Math.random() * 14 : r.member.status === "down" ? 30 + Math.random() * 30 : 5 + Math.random() * 9;

  const turnTo = (r: Robot, target: number, dt: number) => {
    let diff = target - r.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    r.heading += diff * Math.min(1, dt * 8);
    r.root.rotation.y = r.heading;
  };

  const frame = (now: number) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    clock += dt;

    placeCamera(Math.sin(clock * 0.12) * 0.09);
    for (const r of robots) {
      stepRobot(r, dt);
      r.bulb.color.copy(r.accent).multiplyScalar(0.35 + 0.65 * Math.max(0, Math.sin(clock * 3 + r.phase)));
    }
    for (const t of screenTextures) t.offset.y = (t.offset.y + dt * 0.04) % 1;
    for (const h of holo) h.mat.opacity = 0.7 + Math.sin(clock * 2.3) * 0.12;
    for (const p of packets) {
      p.t = (p.t + dt * 0.12) % 1;
      corridorPoint(p.a, p.b, p.t, p.mesh.position);
      p.mesh.rotation.y += dt * 2;
    }
    ledTimer += dt;
    if (ledTimer > 0.12) {
      ledTimer = 0;
      for (const { mesh, colors } of racksLeds) {
        for (let k = 0; k < 8; k++) {
          const i = Math.floor(Math.random() * colors.length);
          const on = Math.random() < 0.7;
          mesh.setColorAt(i, on ? colors[i] : ledOff);
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    renderer.render(scene, camera);
  };

  const renderStill = () => {
    placeCamera(0);
    // pose robots mid-task
    for (const r of robots) stepRobot(r, 0.016);
    renderer.render(scene, camera);
  };

  const api: ComputerRoom = {
    setCrew(crew) {
      const keep = new Map(robots.map((r) => [r.member.name || `#${robots.indexOf(r)}`, r]));
      const next: Robot[] = [];
      crew.forEach((m, i) => {
        const id = m.name || `#${i}`;
        const existing = keep.get(id);
        if (existing) {
          existing.member = m;
          keep.delete(id);
          next.push(existing);
        } else {
          const r = makeRobot(m, i);
          const s = pickStation(r);
          if (s) assign(r, s, true);
          else r.root.position.set(ROOMS[1].x, 0, ROOMS[1].z);
          next.push(r);
        }
      });
      keep.forEach(removeRobot);
      robots.splice(0, robots.length, ...next);
      if (!running) renderStill();
    },
    resize(width, height) {
      viewW = Math.max(1, width);
      viewH = Math.max(1, height);
      renderer.setSize(viewW, viewH, false);
      fit();
      if (!running) renderStill();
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
      renderer.dispose();
    },
  };
  return api;
}
