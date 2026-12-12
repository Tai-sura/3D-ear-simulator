import * as THREE from 'three';
import type { BalanceAxis } from '../data/guidedTourData';
import type { EustachianPressureMode } from '../data/phase2Data';

function markNoAO(root: THREE.Object3D): void {
  root.userData.noAO = true;
  root.traverse((obj) => {
    obj.userData.noAO = true;
  });
}

function disposeGroupResources(group: THREE.Object3D): void {
  const geoms = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry) geoms.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) mats.add(m);
      } else if (obj.material) {
        mats.add(obj.material);
      }
    }
  });
  for (const g of geoms) g.dispose();
  for (const m of mats) m.dispose();
}

// ============================================================================
// 1. Cochlea Perilymph & Endolymph Translucent Fluid Ripples
// ============================================================================
export class CochleaFluidModule {
  public readonly group = new THREE.Group();
  private uniforms = {
    uPhase: { value: 0 },
    uPeakU: { value: 0.48 },
    uPeakU2: { value: 0.72 },
    uDualActive: { value: 0.0 },
    uActive: { value: 1.0 },
    uNihl: { value: 0.0 },
  };
  private perilymphMat: THREE.ShaderMaterial | null = null;
  private endolymphMat: THREE.ShaderMaterial | null = null;

  public build(curvePts: { pos: THREE.Vector3; u: number }[]): void {
    if (curvePts.length < 4) return;
    const rawPts = curvePts.map((p) => p.pos.clone());
    // Split gently into Scala Vestibuli (above basilar membrane) and Scala Tympani (below basilar membrane) along glTF cochlea axis
    const cochAxis = new THREE.Vector3(0.68, 0.28, 0.66).normalize();
    const vestibuliCurve = new THREE.CatmullRomCurve3(
      rawPts.map((p) => p.clone().addScaledVector(cochAxis, 0.017))
    );
    const tympaniCurve = new THREE.CatmullRomCurve3(
      rawPts.map((p) => p.clone().addScaledVector(cochAxis, -0.017))
    );

    const createFluidShader = (baseColor: THREE.Color, hotColor: THREE.Color, baseAlpha: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uPhase: this.uniforms.uPhase,
          uPeakU: this.uniforms.uPeakU,
          uPeakU2: this.uniforms.uPeakU2,
          uDualActive: this.uniforms.uDualActive,
          uActive: this.uniforms.uActive,
          uNihl: this.uniforms.uNihl,
          uBaseColor: { value: baseColor },
          uHotColor: { value: hotColor },
          uBaseAlpha: { value: baseAlpha },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            vNormalView = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uPhase;
          uniform float uPeakU;
          uniform float uPeakU2;
          uniform float uDualActive;
          uniform float uActive;
          uniform float uNihl;
          uniform vec3 uBaseColor;
          uniform vec3 uHotColor;
          uniform float uBaseAlpha;
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewPos;
          void main() {
            float u = clamp(vUv.x, 0.0, 1.0);
            float d1 = u - uPeakU;
            float env1 = d1 <= 0.0 ? exp(-pow(d1 / 0.20, 2.0)) : exp(-pow(d1 / 0.055, 2.0));
            float d2 = u - uPeakU2;
            float env2 = d2 <= 0.0 ? exp(-pow(d2 / 0.20, 2.0)) : exp(-pow(d2 / 0.055, 2.0));
            float nihlMask = mix(1.0, smoothstep(0.18, 0.42, u), uNihl);
            float env = max(env1, uDualActive * env2) * nihlMask;

            float ripple = 0.5 + 0.5 * sin(u * 52.0 - uPhase * 2.2);
            float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewPos))), 1.7);
            vec3 col = mix(uBaseColor, uHotColor, clamp(env * 0.88 + ripple * 0.25 * uActive, 0.0, 1.0));
            float alpha = uBaseAlpha * (0.35 + 0.65 * fresnel) * (0.28 + 1.45 * env * ripple * uActive);
            gl_FragColor = vec4(col, clamp(alpha, 0.015, 0.38));
          }
        `,
      });

    this.perilymphMat = createFluidShader(new THREE.Color(0x0284c7), new THREE.Color(0x7dd3fc), 0.14);
    const periGeo = new THREE.TubeGeometry(vestibuliCurve, 128, 0.013, 8, false);
    const periMesh = new THREE.Mesh(periGeo, this.perilymphMat);
    periMesh.renderOrder = 4;

    this.endolymphMat = createFluidShader(new THREE.Color(0x0ea5e9), new THREE.Color(0x99f6e4), 0.12);
    const endoGeo = new THREE.TubeGeometry(tympaniCurve, 128, 0.010, 8, false);
    const endoMesh = new THREE.Mesh(endoGeo, this.endolymphMat);
    endoMesh.renderOrder = 5;

    this.group.add(periMesh, endoMesh);
    markNoAO(this.group);
  }

  public update(
    simTime: number,
    peakU: number,
    peakU2: number | null,
    activeStrength: number,
    nihl: boolean
  ): void {
    this.uniforms.uPhase.value = simTime;
    this.uniforms.uPeakU.value = peakU;
    this.uniforms.uPeakU2.value = peakU2 ?? peakU;
    this.uniforms.uDualActive.value = peakU2 !== null ? 1.0 : 0.0;
    this.uniforms.uActive.value = activeStrength;
    this.uniforms.uNihl.value = nihl ? 1.0 : 0.0;
  }

  public dispose(): void {
    disposeGroupResources(this.group);
  }
}

// ============================================================================
// 2. Semicircular Canals Endolymph Flow & 3-Axis Balance Demo (Exact Bone Arch Path)
// ============================================================================
interface CanalArchSpec {
  axis: Exclude<BalanceAxis, 'none'>;
  curve: THREE.CatmullRomCurve3;
  archMidWorld: THREE.Vector3;
  ringMesh: THREE.Mesh;
  beads: THREE.InstancedMesh;
}

/** Trace an open 3D Catmull-Rom spline strictly along the actual bony arch lumen vertices. */
function fitArchSplineFromMesh(mesh: THREE.Mesh): {
  curve: THREE.CatmullRomCurve3;
  archMidWorld: THREE.Vector3;
} {
  mesh.updateMatrixWorld(true);
  const posAttr = mesh.geometry.getAttribute('position');
  const pts: THREE.Vector3[] = [];
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(mesh.matrixWorld);
    pts.push(v.clone());
    center.add(v);
  }
  center.divideScalar(Math.max(1, pts.length));

  // 3x3 symmetric covariance to find arch plane orthonormal axes (e1, e2)
  let m00 = 0, m01 = 0, m02 = 0, m11 = 0, m12 = 0, m22 = 0;
  for (const p of pts) {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    const dz = p.z - center.z;
    m00 += dx * dx;
    m01 += dx * dy;
    m02 += dx * dz;
    m11 += dy * dy;
    m12 += dy * dz;
    m22 += dz * dz;
  }

  const powerIter = (
    a00: number, a01: number, a02: number, a11: number, a12: number, a22: number,
    seed: THREE.Vector3
  ): THREE.Vector3 => {
    const vec = seed.clone().normalize();
    for (let it = 0; it < 20; it++) {
      const nx = a00 * vec.x + a01 * vec.y + a02 * vec.z;
      const ny = a01 * vec.x + a11 * vec.y + a12 * vec.z;
      const nz = a02 * vec.x + a12 * vec.y + a22 * vec.z;
      vec.set(nx, ny, nz);
      if (vec.lengthSq() < 1e-10) break;
      vec.normalize();
    }
    return vec;
  };

  const e1 = powerIter(m00, m01, m02, m11, m12, m22, new THREE.Vector3(1, 0.3, 0.2));
  const lam1 =
    e1.x * (m00 * e1.x + m01 * e1.y + m02 * e1.z) +
    e1.y * (m01 * e1.x + m11 * e1.y + m12 * e1.z) +
    e1.z * (m02 * e1.x + m12 * e1.y + m22 * e1.z);
  const b00 = m00 - lam1 * e1.x * e1.x;
  const b01 = m01 - lam1 * e1.x * e1.y;
  const b02 = m02 - lam1 * e1.x * e1.z;
  const b11 = m11 - lam1 * e1.y * e1.y;
  const b12 = m12 - lam1 * e1.y * e1.z;
  const b22 = m22 - lam1 * e1.z * e1.z;
  const seed2 = Math.abs(e1.y) < 0.8 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  seed2.addScaledVector(e1, -seed2.dot(e1)).normalize();
  const e2 = powerIter(b00, b01, b02, b11, b12, b22, seed2);
  e2.addScaledVector(e1, -e2.dot(e1)).normalize();

  // Bin vertices around centroid into 24 angular sectors to find the true bony arch centerline
  const nBins = 24;
  const binSums = Array.from({ length: nBins }, () => new THREE.Vector3());
  const binCounts = new Int32Array(nBins);
  for (const p of pts) {
    const rel = p.clone().sub(center);
    const u = rel.dot(e1);
    const w = rel.dot(e2);
    if (Math.hypot(u, w) < 0.04) continue;
    let ang = Math.atan2(w, u);
    if (ang < 0) ang += Math.PI * 2;
    const b = Math.min(nBins - 1, Math.floor((ang / (Math.PI * 2)) * nBins));
    binSums[b].add(p);
    binCounts[b] += 1;
  }

  // Locate the longest contiguous empty gap (the vestibule opening) so a single sparse sector never splits the arch
  let maxGapStart = 0;
  let maxGapLen = 0;
  for (let start = 0; start < nBins; start++) {
    if (binCounts[start] > 0) continue;
    let len = 0;
    while (len < nBins && binCounts[(start + len) % nBins] === 0) {
      len++;
    }
    if (len > maxGapLen) {
      maxGapLen = len;
      maxGapStart = start;
    }
  }

  const orderedPts: THREE.Vector3[] = [];
  const isClosed = maxGapLen < 2;
  if (!isClosed) {
    const startBin = (maxGapStart + maxGapLen) % nBins;
    for (let k = 0; k < nBins - maxGapLen; k++) {
      const b = (startBin + k) % nBins;
      if (binCounts[b] > 0) {
        orderedPts.push(binSums[b].clone().divideScalar(binCounts[b]));
      }
    }
  } else {
    for (let b = 0; b < nBins; b++) {
      if (binCounts[b] > 0) {
        orderedPts.push(binSums[b].clone().divideScalar(binCounts[b]));
      }
    }
  }

  // Smooth outliers via 1 neighbor-average pass while pinning endpoints on bone
  const smoothed = orderedPts.map((p, idx) => {
    if (idx === 0 || idx === orderedPts.length - 1) return p.clone();
    return orderedPts[idx - 1].clone().add(p).add(p).add(orderedPts[idx + 1]).multiplyScalar(0.25);
  });

  const curve = new THREE.CatmullRomCurve3(smoothed, isClosed);
  const archMidWorld = curve.getPoint(0.5);
  return { curve, archMidWorld };
}

export class BalanceFluidModule {
  public readonly group = new THREE.Group();
  private specs: CanalArchSpec[] = [];
  private canalAnchors = new Map<string, THREE.Vector3>();
  private vestBeams: THREE.InstancedMesh | null = null;
  private vestStart = new THREE.Vector3(0.64, 0.16, 0.04);
  private vestEnd = new THREE.Vector3(1.54, 0.16, 0.04);
  private tmpObj = new THREE.Object3D();
  private beadCount = 16;
  private vestCount = 14;

  public build(
    canalMeshes: Partial<Record<Exclude<BalanceAxis, 'none'>, THREE.Mesh>>,
    vestNerveMesh?: THREE.Mesh | null
  ): void {
    const colorMap: Record<Exclude<BalanceAxis, 'none'>, number> = {
      pitch: 0x38bdf8,
      yaw: 0x2dd4bf,
      roll: 0xa78bfa,
    };
    const partIdMap: Record<Exclude<BalanceAxis, 'none'>, string> = {
      pitch: 'Anterior_Semicircular_Canal',
      yaw: 'Lateral_Semicircular_Canal',
      roll: 'Posterior_Semicircular_Canal',
    };

    const beadGeo = new THREE.SphereGeometry(0.011, 10, 10);

    (['pitch', 'yaw', 'roll'] as const).forEach((axis) => {
      const m = canalMeshes[axis];
      if (!m) return;
      const fit = fitArchSplineFromMesh(m);
      this.canalAnchors.set(partIdMap[axis], fit.archMidWorld.clone());

      const ringGeo = new THREE.TubeGeometry(fit.curve, 40, 0.008, 8, false);
      const ringMat = new THREE.MeshBasicMaterial({
        color: colorMap[axis],
        transparent: true,
        opacity: 0.10,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 6;

      const beadMat = new THREE.MeshStandardMaterial({
        color: colorMap[axis],
        emissive: colorMap[axis],
        emissiveIntensity: 0.95,
        roughness: 0.22,
        transparent: true,
        opacity: 0.9,
      });
      const beads = new THREE.InstancedMesh(beadGeo, beadMat, this.beadCount);
      beads.renderOrder = 7;

      this.group.add(ringMesh, beads);
      this.specs.push({
        axis,
        curve: fit.curve,
        archMidWorld: fit.archMidWorld,
        ringMesh,
        beads,
      });
    });

    if (vestNerveMesh) {
      const vb = new THREE.Box3().setFromObject(vestNerveMesh);
      const vc = vb.getCenter(new THREE.Vector3());
      this.vestStart.set(vb.min.x + 0.04, vc.y, vc.z);
      this.vestEnd.set(vb.max.x - 0.04, vc.y, vc.z);
    }

    const vGeo = new THREE.SphereGeometry(0.025, 10, 10);
    const vMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      transparent: true,
      opacity: 0.96,
    });
    this.vestBeams = new THREE.InstancedMesh(vGeo, vMat, this.vestCount);
    this.vestBeams.renderOrder = 10;
    this.group.add(this.vestBeams);
    markNoAO(this.group);
  }

  public getCanalAnchorWorld(partId: string): THREE.Vector3 | undefined {
    return this.canalAnchors.get(partId);
  }

  public update(simTime: number, balanceAxis: BalanceAxis, motionEnabled: boolean): void {
    const activeColorHex: Record<Exclude<BalanceAxis, 'none'>, number> = {
      pitch: 0x38bdf8,
      yaw: 0x2dd4bf,
      roll: 0xa78bfa,
    };

    for (const sp of this.specs) {
      const isActive = balanceAxis === sp.axis;
      const ringMat = sp.ringMesh.material as THREE.MeshBasicMaterial;
      const beadMat = sp.beads.material as THREE.MeshStandardMaterial;
      ringMat.opacity = isActive ? 0.22 : balanceAxis === 'none' ? 0.10 : 0.04;
      beadMat.opacity = isActive ? 0.98 : balanceAxis === 'none' ? 0.35 : 0.10;
      beadMat.emissiveIntensity = isActive ? 1.35 : 0.45;

      const speed = isActive ? 0.24 : 0.05;
      const flowShift = motionEnabled ? simTime * speed : 0.0;

      for (let i = 0; i < this.beadCount; i++) {
        const u = ((i / this.beadCount) + flowShift) % 1.0;
        sp.curve.getPoint(u, this.tmpObj.position);
        const taper = Math.sin(u * Math.PI);
        const sc = (isActive ? 0.95 + 0.35 * taper : 0.55) * (0.4 + 0.6 * taper);
        this.tmpObj.scale.setScalar(sc);
        this.tmpObj.updateMatrix();
        sp.beads.setMatrixAt(i, this.tmpObj.matrix);
      }
      sp.beads.instanceMatrix.needsUpdate = true;
    }

    if (this.vestBeams) {
      const hasBalance = balanceAxis !== 'none';
      this.vestBeams.visible = hasBalance;
      if (hasBalance) {
        const mat = this.vestBeams.material as THREE.MeshStandardMaterial;
        mat.color.setHex(activeColorHex[balanceAxis]);
        mat.emissive.setHex(activeColorHex[balanceAxis]);
        for (let i = 0; i < this.vestCount; i++) {
          const fiber = (i % 3) - 1;
          const phase = ((motionEnabled ? simTime * 0.56 : 0.25) + i / this.vestCount) % 1.0;
          this.tmpObj.position.set(
            THREE.MathUtils.lerp(this.vestStart.x, this.vestEnd.x, phase),
            this.vestStart.y + fiber * 0.022,
            this.vestStart.z + fiber * 0.014
          );
          this.tmpObj.scale.setScalar(0.85 + 0.6 * Math.sin(phase * Math.PI));
          this.tmpObj.updateMatrix();
          this.vestBeams.setMatrixAt(i, this.tmpObj.matrix);
        }
        this.vestBeams.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    disposeGroupResources(this.group);
  }
}

// ============================================================================
// 3. Dedicated 3D Organ of Corti & Stereocilia Micro-Stage
// ============================================================================
export class CortiMicroStage {
  public readonly group = new THREE.Group();
  private basilarMesh: THREE.Mesh | null = null;
  private basilarBaseY: Float32Array = new Float32Array(0);
  private tectorialMesh: THREE.Mesh | null = null;
  private cellBodies: THREE.InstancedMesh | null = null;
  private cellNuclei: THREE.InstancedMesh | null = null;
  private ciliaMesh: THREE.InstancedMesh | null = null;
  private sparksMesh: THREE.InstancedMesh | null = null;

  private readonly cols = 8;
  private readonly rows = 4; // 1 IHC row + 3 OHC rows
  private readonly ciliaPerCell = 7;
  private readonly sparkCount = 36;
  private cellAnchors: { x: number; z: number; row: number; col: number }[] = [];
  private tmpObj = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private healthyCol = new THREE.Color(0xe2e8f0);
  private hotCol = new THREE.Color(0x5eead4);
  private nihlCol = new THREE.Color(0xef4444);

  public build(): void {
    this.group.position.set(-0.24, 0.14, 0.0);
    this.group.visible = false;

    // 1. Undulating Basilar Membrane floor
    const bmGeo = new THREE.PlaneGeometry(2.55, 1.32, 52, 16);
    bmGeo.rotateX(-Math.PI / 2);
    const pos = bmGeo.getAttribute('position');
    this.basilarBaseY = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      this.basilarBaseY[i] = pos.getY(i) - 0.34;
      pos.setY(i, this.basilarBaseY[i]);
    }
    const bmMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f766e,
      emissive: 0x0d9488,
      emissiveIntensity: 0.34,
      roughness: 0.30,
      metalness: 0.05,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
    });
    this.basilarMesh = new THREE.Mesh(bmGeo, bmMat);
    this.group.add(this.basilarMesh);

    // 2. Sculpted organic Tectorial Membrane canopy seated directly on stereocilia tips (zero floating gap)
    const tmShape = new THREE.Shape();
    tmShape.moveTo(-1.22, -0.02);
    tmShape.quadraticCurveTo(-0.45, 0.08, 0.45, 0.075);
    tmShape.quadraticCurveTo(1.20, 0.05, 1.24, -0.015);
    tmShape.quadraticCurveTo(1.18, -0.055, 0.45, -0.048);
    tmShape.quadraticCurveTo(-0.45, -0.042, -1.22, -0.02);
    const tmGeo = new THREE.ExtrudeGeometry(tmShape, {
      depth: 1.12,
      bevelEnabled: true,
      bevelSize: 0.022,
      bevelThickness: 0.022,
      bevelSegments: 3,
      curveSegments: 20,
    });
    tmGeo.translate(0, 0, -0.56);
    const tmMat = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.22,
      roughness: 0.14,
      clearcoat: 0.90,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.tectorialMesh = new THREE.Mesh(tmGeo, tmMat);
    this.tectorialMesh.position.set(0, 0.165, 0.02);
    this.tectorialMesh.renderOrder = 6;
    this.group.add(this.tectorialMesh);

    // 3. 32 Sensory Hair Cells (8 columns x 4 rows) + glowing nuclei
    const totalCells = this.cols * this.rows;
    const bodyGeo = new THREE.CapsuleGeometry(0.054, 0.16, 6, 12);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x6366f1,
      emissive: 0x312e81,
      emissiveIntensity: 0.36,
      roughness: 0.26,
      clearcoat: 0.55,
      transparent: true,
      opacity: 0.90,
    });
    this.cellBodies = new THREE.InstancedMesh(bodyGeo, bodyMat, totalCells);

    const nucGeo = new THREE.SphereGeometry(0.028, 10, 10);
    const nucMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.92,
    });
    this.cellNuclei = new THREE.InstancedMesh(nucGeo, nucMat, totalCells);

    const rowZ = [-0.40, 0.02, 0.21, 0.40];
    for (let c = 0; c < this.cols; c++) {
      const x = THREE.MathUtils.lerp(-0.92, 0.92, c / (this.cols - 1));
      for (let r = 0; r < this.rows; r++) {
        this.cellAnchors.push({ x, z: rowZ[r], row: r, col: c });
      }
    }

    // 4. 224 individual 3D Stereocilia filaments extending cleanly into Tectorial Membrane underside
    const totalCilia = totalCells * this.ciliaPerCell;
    const cilGeo = new THREE.CylinderGeometry(0.006, 0.009, 0.21, 7);
    cilGeo.translate(0, 0.105, 0);
    const cilMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      emissive: 0x2dd4bf,
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.08,
    });
    this.ciliaMesh = new THREE.InstancedMesh(cilGeo, cilMat, totalCilia);

    // 5. 6 Bright Golden Auditory Nerve fibers + synaptic base glow strictly BELOW Basilar Membrane
    for (let f = 0; f < 6; f++) {
      const fz = THREE.MathUtils.lerp(-0.38, 0.38, f / 5);
      const pts = [
        new THREE.Vector3(-0.92, -0.42, fz),
        new THREE.Vector3(-0.12, -0.49, fz * 0.72),
        new THREE.Vector3(0.72, -0.53, fz * 0.35),
        new THREE.Vector3(1.32, -0.55, fz * 0.14),
      ];
      const fCurve = new THREE.CatmullRomCurve3(pts);
      const fGeo = new THREE.TubeGeometry(fCurve, 28, 0.021, 8, false);
      const fMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.95,
        roughness: 0.28,
      });
      this.group.add(new THREE.Mesh(fGeo, fMat));
    }

    const spGeo = new THREE.SphereGeometry(0.028, 10, 10);
    const spMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparksMesh = new THREE.InstancedMesh(spGeo, spMat, this.sparkCount);
    this.sparksMesh.renderOrder = 9;

    this.group.add(this.cellBodies, this.cellNuclei, this.ciliaMesh, this.sparksMesh);
    markNoAO(this.group);
  }

  public update(
    simTime: number,
    frequencyHz: number,
    dbAmp: number,
    driveScale: number,
    nihl: boolean,
    motionEnabled: boolean
  ): void {
    if (!this.group.visible) return;
    const isHighNihl = nihl && frequencyHz >= 2500;
    const waveAmp = (isHighNihl ? 0.025 : 0.088) * dbAmp * driveScale;
    const phase = motionEnabled ? simTime * 1.35 : 0.4;

    if (this.basilarMesh) {
      const pos = this.basilarMesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const yOff = Math.sin(x * 3.1 - phase) * waveAmp;
        pos.setY(i, this.basilarBaseY[i] + yOff);
      }
      pos.needsUpdate = true;
      this.basilarMesh.geometry.computeVertexNormals();
    }

    const globalShear = Math.sin(phase) * (isHighNihl ? 0.14 : 0.44) * Math.min(1.25, dbAmp * driveScale);
    if (this.tectorialMesh) {
      this.tectorialMesh.position.x = globalShear * 0.15;
      this.tectorialMesh.position.y = 0.165 + Math.cos(phase) * waveAmp * 0.20;
    }

    if (this.cellBodies && this.cellNuclei && this.ciliaMesh) {
      let cilIdx = 0;
      for (let idx = 0; idx < this.cellAnchors.length; idx++) {
        const c = this.cellAnchors[idx];
        const cellWave = Math.sin(c.x * 3.1 - phase);
        const cellY = -0.17 + cellWave * waveAmp * 0.85;

        this.tmpObj.position.set(c.x, cellY, c.z);
        this.tmpObj.rotation.set(0, 0, cellWave * 0.06);
        this.tmpObj.scale.setScalar(isHighNihl && c.col < 4 ? 0.88 : 1.0);
        this.tmpObj.updateMatrix();
        this.cellBodies.setMatrixAt(idx, this.tmpObj.matrix);

        this.tmpObj.position.set(c.x, cellY - 0.03, c.z + 0.02);
        this.tmpObj.scale.setScalar(0.95 + 0.15 * Math.max(0, cellWave));
        this.tmpObj.updateMatrix();
        this.cellNuclei.setMatrixAt(idx, this.tmpObj.matrix);

        const cellBroken = isHighNihl && c.col < 4;
        for (let k = 0; k < this.ciliaPerCell; k++) {
          const frac = k / (this.ciliaPerCell - 1);
          const offX = (frac - 0.5) * 0.056;
          const offZ = Math.abs(frac - 0.5) * 0.04 - 0.02;
          const heightScale = (0.68 + 0.52 * frac) * (cellBroken ? 0.54 : 1.0);
          const shearRot = cellBroken
            ? 0.65 * Math.sin(k * 2.3 + c.col)
            : (Math.sin(c.x * 3.1 - phase + 0.25) * 0.48 * dbAmp * driveScale);

          this.tmpObj.position.set(c.x + offX, cellY + 0.11, c.z + offZ);
          this.tmpObj.rotation.set(cellBroken ? 0.32 * Math.cos(k) : 0, 0, -shearRot);
          this.tmpObj.scale.set(1, heightScale, 1);
          this.tmpObj.updateMatrix();
          this.ciliaMesh.setMatrixAt(cilIdx, this.tmpObj.matrix);

          if (cellBroken) {
            this.tmpColor.copy(this.nihlCol);
          } else {
            const exc = Math.max(0, Math.abs(Math.sin(c.x * 3.1 - phase)) * dbAmp);
            this.tmpColor.copy(this.healthyCol).lerp(this.hotCol, Math.min(1, exc));
          }
          this.ciliaMesh.setColorAt(cilIdx, this.tmpColor);
          cilIdx++;
        }
      }
      this.cellBodies.instanceMatrix.needsUpdate = true;
      this.cellNuclei.instanceMatrix.needsUpdate = true;
      this.ciliaMesh.instanceMatrix.needsUpdate = true;
      if (this.ciliaMesh.instanceColor) this.ciliaMesh.instanceColor.needsUpdate = true;
    }

    if (this.sparksMesh) {
      const rate = (isHighNihl ? 0.18 : 1.0) * driveScale * Math.max(0.25, dbAmp);
      for (let i = 0; i < this.sparkCount; i++) {
        const fiber = i % 6;
        const fz = THREE.MathUtils.lerp(-0.38, 0.38, fiber / 5);
        const p = ((motionEnabled ? simTime * (0.42 + 0.22 * rate) : 0.22) + i / this.sparkCount) % 1.0;
        const px = THREE.MathUtils.lerp(-0.88, 1.32, p);
        // Strictly beneath hair cell synaptic bases (-0.28 -> -0.55 along nerve bundle)
        const py = THREE.MathUtils.lerp(-0.42, -0.55, p) + (p < 0.14 ? (1 - p / 0.14) * 0.11 : 0);
        const pz = fz * THREE.MathUtils.lerp(1.0, 0.14, p);
        this.tmpObj.position.set(px, py, pz);
        this.tmpObj.scale.setScalar((0.35 + 0.65 * Math.sin(p * Math.PI)) * (0.78 + 0.65 * rate));
        this.tmpObj.updateMatrix();
        this.sparksMesh.setMatrixAt(i, this.tmpObj.matrix);
      }
      this.sparksMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    disposeGroupResources(this.group);
  }
}

// ============================================================================
// 4. Anatomical Z-Anatomy 3D Human Brain, Brainstem & Primary Auditory Cortex
// ============================================================================
export interface BrainNerveDockInfo {
  audProfile: number[];
  audCenterlineLocal: THREE.Vector3[];
  vestStumpLocal: THREE.Vector3 | null;
  vestProfile: number[] | null;
}

export class BrainCortexModule {
  public readonly group = new THREE.Group();
  private temporalMat: THREE.MeshPhysicalMaterial | null = null;
  private cortexRimMat: THREE.MeshBasicMaterial | null = null;
  private cortexRimMesh: THREE.Mesh | null = null;
  private relayMeshes: THREE.Mesh[] = [];
  private pathwayTubeMat: THREE.MeshBasicMaterial | null = null;
  private ascendingBeads: THREE.InstancedMesh | null = null;
  private beadCurves: THREE.CatmullRomCurve3[] = [];
  private createdTextures: THREE.Texture[] = [];
  private tmpObj = new THREE.Object3D();

  private createStriatedNerveTextures(
    darkRgb: [number, number, number],
    lightRgb: [number, number, number]
  ): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const w = 256;
    const h = 256;
    const cCanvas = document.createElement('canvas');
    cCanvas.width = w;
    cCanvas.height = h;
    const cCtx = cCanvas.getContext('2d')!;

    const bCanvas = document.createElement('canvas');
    bCanvas.width = w;
    bCanvas.height = h;
    const bCtx = bCanvas.getContext('2d')!;

    const cImg = cCtx.createImageData(w, h);
    const bImg = bCtx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const v = (y / h) * Math.PI * 2;
      for (let x = 0; x < w; x++) {
        const u = (x / w) * Math.PI * 2;
        const wave =
          0.5 +
          0.32 * Math.sin(v * 14.0 + Math.sin(u * 2.0) * 1.4) +
          0.18 * Math.sin(v * 29.0 + Math.cos(u * 3.0) * 0.9);
        const f = Math.max(0, Math.min(1, wave));
        const idx = (y * w + x) * 4;
        cImg.data[idx] = Math.round(darkRgb[0] + (lightRgb[0] - darkRgb[0]) * f);
        cImg.data[idx + 1] = Math.round(darkRgb[1] + (lightRgb[1] - darkRgb[1]) * f);
        cImg.data[idx + 2] = Math.round(darkRgb[2] + (lightRgb[2] - darkRgb[2]) * f);
        cImg.data[idx + 3] = 255;

        const g = Math.round(f * 255);
        bImg.data[idx] = g;
        bImg.data[idx + 1] = g;
        bImg.data[idx + 2] = g;
        bImg.data[idx + 3] = 255;
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    bCtx.putImageData(bImg, 0, 0);

    const map = new THREE.CanvasTexture(cCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    const bumpMap = new THREE.CanvasTexture(bCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    this.createdTextures.push(map, bumpMap);
    return { map, bumpMap };
  }

  private buildProfiledLoftTube(
    curve: THREE.CatmullRomCurve3,
    startProfile: number[],
    endRy: number,
    endRz: number,
    tubularSegs = 28,
    radialSegs = 24
  ): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const worldUp = new THREE.Vector3(0, 1, 0);
    const pt = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();

    const smooth01 = (t: number) => t * t * (3 - 2 * t);
    const nBins = startProfile.length;
    const sampleProfile = (theta: number) => {
      if (nBins === 0) return 0.055;
      const norm = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const pos = (norm / (Math.PI * 2)) * nBins;
      const i0 = Math.floor(pos) % nBins;
      const i1 = (i0 + 1) % nBins;
      const f = pos - Math.floor(pos);
      return startProfile[i0] * (1 - f) + startProfile[i1] * f;
    };

    for (let i = 0; i <= tubularSegs; i++) {
      const u = i / tubularSegs;
      curve.getPoint(u, pt);
      curve.getTangent(u, tan).normalize();
      side.crossVectors(tan, worldUp);
      if (side.lengthSq() < 1e-5) {
        side.set(0, 0, 1);
      } else {
        side.normalize();
      }
      up.crossVectors(side, tan).normalize();

      const taperT = u <= 0.03 ? 0 : smooth01(Math.min(1, (u - 0.03) / 0.88));
      const startScale = 0.992;

      for (let j = 0; j <= radialSegs; j++) {
        const theta = (j / radialSegs) * Math.PI * 2;
        const rStart = sampleProfile(theta) * startScale;
        const cs = Math.cos(theta);
        const sn = Math.sin(theta);
        const rEnd = Math.hypot(cs * endRz, sn * endRy);
        const r = THREE.MathUtils.lerp(rStart, rEnd, taperT);
        positions.push(
          pt.x + side.x * cs * r + up.x * sn * r,
          pt.y + side.y * cs * r + up.y * sn * r,
          pt.z + side.z * cs * r + up.z * sn * r
        );
        uvs.push(u * 1.4, (j / radialSegs) * 1.6);
      }
    }

    const row = radialSegs + 1;
    for (let i = 0; i < tubularSegs; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * row + j;
        const b = (i + 1) * row + j;
        const c = i * row + (j + 1);
        const d = (i + 1) * row + (j + 1);
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  public build(
    audNerveEndW: THREE.Vector3,
    brainScene: THREE.Group | null = null,
    nerveDock?: BrainNerveDockInfo
  ): void {
    this.group.position.copy(audNerveEndW);
    this.group.visible = false;

    // Exact local pathway anchors aligned with brain_cortex_meta.json
    const ponsEntry = new THREE.Vector3(0.4822, -0.02, 0.0);
    const midbrainRelay = new THREE.Vector3(0.6004, 0.1735, -0.014);
    const thalamusRelay = new THREE.Vector3(0.44, 0.25, -0.045);
    const audCenter = new THREE.Vector3(0.2575, 0.3234, -0.0885);
    const audOuter = new THREE.Vector3(0.26, 0.31, 0.14);
    const audRingNormal = new THREE.Vector3(-0.35, 0.08, 0.93).normalize();

    if (brainScene) {
      brainScene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;

        const srcMat = obj.material as THREE.MeshStandardMaterial;
        const map = srcMat?.map ?? null;
        const roughMap = srcMat?.roughnessMap ?? null;

        if (obj.name.includes('Brain_Auditory_Cortex')) {
          this.temporalMat = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map,
            roughnessMap: roughMap,
            roughness: 0.32,
            metalness: 0.02,
            clearcoat: 0.38,
            clearcoatRoughness: 0.25,
            emissive: new THREE.Color(0xf59e0b),
            emissiveMap: map,
            emissiveIntensity: 0.42,
          });
          obj.material = this.temporalMat;

          const box = new THREE.Box3().setFromObject(obj);
          box.getCenter(audCenter);
          // Pick the broad mid-height lateral gyrus crown on Brain_Auditory_Cortex so beacon ring sits squarely on yellow cortex
          const posAttr = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
          const v = new THREE.Vector3();
          const scored: { pt: THREE.Vector3; score: number }[] = [];
          for (let i = 0; i < posAttr.count; i++) {
            v.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
            const score = -v.x * 0.85 + v.z * 0.25 - Math.abs(v.y - audCenter.y) * 0.70;
            scored.push({ pt: v.clone(), score });
          }
          scored.sort((a, b) => b.score - a.score);
          const topK = scored.slice(0, Math.min(18, scored.length));
          if (topK.length > 0) {
            audOuter.set(0, 0, 0);
            for (const item of topK) audOuter.add(item.pt);
            audOuter.divideScalar(topK.length);
            audRingNormal.copy(audOuter).sub(audCenter).normalize();
          } else {
            audOuter.set(box.min.x + 0.03, audCenter.y, audCenter.z);
          }
        } else if (obj.name.includes('Brain_Brainstem')) {
          obj.material = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map,
            roughnessMap: roughMap,
            roughness: 0.38,
            metalness: 0.01,
            clearcoat: 0.20,
            clearcoatRoughness: 0.35,
          });
          const box = new THREE.Box3().setFromObject(obj);
          const bsCenter = new THREE.Vector3();
          box.getCenter(bsCenter);
          ponsEntry.set(box.min.x + 0.09, box.min.y + (box.max.y - box.min.y) * 0.58, bsCenter.z);
          midbrainRelay.set(bsCenter.x, box.max.y - 0.08, bsCenter.z);
        } else if (obj.name.includes('Brain_Cerebellum')) {
          obj.material = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map,
            roughnessMap: roughMap,
            roughness: 0.44,
            metalness: 0.01,
            clearcoat: 0.18,
            clearcoatRoughness: 0.38,
          });
        } else {
          // Brain_Cerebrum cortical lobes with baked sulci crevices
          obj.material = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map,
            roughnessMap: roughMap,
            roughness: 0.40,
            metalness: 0.01,
            clearcoat: 0.26,
            clearcoatRoughness: 0.30,
          });
        }
      });

      this.group.add(brainScene);
    }

    // 1. Seamless Striated Dual-Branch CN VIII Vestibulocochlear Nerve Bridges into Pons
    const audTex = this.createStriatedNerveTextures([214, 174, 72], [244, 218, 128]);
    const audBridgeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.022, 0.0, 0.0),
      new THREE.Vector3(0.032, 0.0, 0.0),
      new THREE.Vector3(ponsEntry.x * 0.48, ponsEntry.y * 0.44, ponsEntry.z * 0.44),
      new THREE.Vector3(ponsEntry.x + 0.06, ponsEntry.y, ponsEntry.z),
    ]);
    const defaultAudProfile = new Array<number>(24).fill(0.062);
    const audBridgeGeo = this.buildProfiledLoftTube(
      audBridgeCurve,
      nerveDock?.audProfile ?? defaultAudProfile,
      0.044,
      0.042
    );
    const audBridgeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: audTex.map,
      bumpMap: audTex.bumpMap,
      bumpScale: 0.004,
      emissive: 0xca8a04,
      emissiveIntensity: 0.11,
      roughness: 0.34,
      metalness: 0.02,
      clearcoat: 0.16,
    });
    const nerveBridge = new THREE.Mesh(audBridgeGeo, audBridgeMat);

    let vestBridgeMesh: THREE.Mesh | null = null;
    if (nerveDock?.vestStumpLocal && nerveDock.vestProfile) {
      const vs = nerveDock.vestStumpLocal;
      const vestTex = this.createStriatedNerveTextures([222, 194, 112], [248, 236, 194]);
      const vestCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(vs.x - 0.022, vs.y, vs.z),
        new THREE.Vector3(vs.x + 0.032, vs.y, vs.z),
        new THREE.Vector3(
          (vs.x + ponsEntry.x) * 0.5,
          THREE.MathUtils.lerp(vs.y, ponsEntry.y + 0.022, 0.55),
          THREE.MathUtils.lerp(vs.z, ponsEntry.z - 0.015, 0.55)
        ),
        new THREE.Vector3(ponsEntry.x + 0.06, ponsEntry.y + 0.022, ponsEntry.z - 0.015),
      ]);
      const vestGeo = this.buildProfiledLoftTube(
        vestCurve,
        nerveDock.vestProfile,
        0.038,
        0.036
      );
      const vestMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: vestTex.map,
        bumpMap: vestTex.bumpMap,
        bumpScale: 0.004,
        emissive: 0xb48a28,
        emissiveIntensity: 0.10,
        roughness: 0.34,
        metalness: 0.02,
        clearcoat: 0.16,
      });
      vestBridgeMesh = new THREE.Mesh(vestGeo, vestMat);
    }

    // 2. Ascending Auditory Pathway Tract (Cochlear Exit -> Auditory Nerve -> Pons -> Midbrain -> Thalamus -> Auditory Cortex)
    const periphPts =
      nerveDock?.audCenterlineLocal && nerveDock.audCenterlineLocal.length > 0
        ? nerveDock.audCenterlineLocal
        : [new THREE.Vector3(-0.72, -0.02, 0.0), new THREE.Vector3(-0.36, -0.01, 0.0)];
    const pathwayCurve = new THREE.CatmullRomCurve3([
      ...periphPts,
      new THREE.Vector3(-0.01, 0.0, 0.0),
      new THREE.Vector3(ponsEntry.x * 0.48, ponsEntry.y * 0.44, ponsEntry.z * 0.44),
      ponsEntry.clone(),
      midbrainRelay.clone(),
      thalamusRelay.clone(),
      audCenter.clone(),
      audOuter.clone(),
    ]);
    this.beadCurves = [pathwayCurve];

    const tubeGeo = new THREE.TubeGeometry(pathwayCurve, 48, 0.0085, 8, false);
    this.pathwayTubeMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.42,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pathwayTube = new THREE.Mesh(tubeGeo, this.pathwayTubeMat);
    pathwayTube.userData.noAO = true;
    pathwayTube.renderOrder = 11;

    // 3. Synaptic Relay Nodes (Pons / Inferior Colliculus / Thalamus -> Cortex)
    const relayPts = [ponsEntry, midbrainRelay, thalamusRelay];
    const relayGeo = new THREE.SphereGeometry(0.020, 12, 12);
    this.relayMeshes = relayPts.map((pt) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.78,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const m = new THREE.Mesh(relayGeo, mat);
      m.position.copy(pt);
      m.userData.noAO = true;
      m.renderOrder = 12;
      return m;
    });

    // 4. Clean Surface Ring Beacon on Primary Auditory Cortex (flush with lateral temporal gyrus)
    const ringGeo = new THREE.RingGeometry(0.028, 0.040, 36);
    this.cortexRimMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.cortexRimMesh = new THREE.Mesh(ringGeo, this.cortexRimMat);
    this.cortexRimMesh.position.copy(audOuter).addScaledVector(audRingNormal, 0.008);
    this.cortexRimMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), audRingNormal);
    this.cortexRimMesh.userData.noAO = true;
    this.cortexRimMesh.renderOrder = 12;

    // 5. 18 ascending golden action-potential impulse beads along ascending pathway
    const bGeo = new THREE.SphereGeometry(0.015, 10, 10);
    const bMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ascendingBeads = new THREE.InstancedMesh(bGeo, bMat, 18);
    this.ascendingBeads.userData.noAO = true;
    this.ascendingBeads.renderOrder = 13;

    if (vestBridgeMesh) {
      this.group.add(vestBridgeMesh);
    }
    this.group.add(nerveBridge, pathwayTube, ...this.relayMeshes, this.cortexRimMesh, this.ascendingBeads);
  }

  public update(simTime: number, pulseStrength: number, hotPulse: boolean, motionEnabled: boolean): void {
    if (!this.group.visible) return;
    const boost = hotPulse ? 1.5 : 1.0;
    const osc = 0.84 + 0.16 * Math.sin(simTime * 1.8);

    if (this.temporalMat) {
      this.temporalMat.emissiveIntensity = THREE.MathUtils.clamp((0.28 + 0.42 * pulseStrength) * boost * osc, 0.22, 1.05);
    }
    if (this.pathwayTubeMat) {
      this.pathwayTubeMat.opacity = THREE.MathUtils.clamp(0.28 + 0.26 * pulseStrength * boost, 0.2, 0.62);
    }
    for (let idx = 0; idx < this.relayMeshes.length; idx++) {
      const m = this.relayMeshes[idx];
      const wave = 0.85 + 0.22 * Math.sin(simTime * 2.6 - idx * 1.1);
      m.scale.setScalar(wave * (0.85 + 0.25 * pulseStrength));
      (m.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(0.55 + 0.35 * pulseStrength * boost, 0.4, 0.95);
    }
    if (this.cortexRimMesh && this.cortexRimMat) {
      const s = 0.92 + 0.22 * Math.sin(simTime * 2.0) * boost;
      this.cortexRimMesh.scale.setScalar(s);
      this.cortexRimMat.opacity = THREE.MathUtils.clamp(0.32 + 0.45 * pulseStrength * boost, 0.25, 0.88);
    }
    if (this.ascendingBeads && this.beadCurves[0]) {
      const curve = this.beadCurves[0];
      for (let i = 0; i < 18; i++) {
        const u = ((motionEnabled ? simTime * (0.38 + 0.16 * pulseStrength) : 0.28) + i / 18) % 1.0;
        curve.getPoint(u, this.tmpObj.position);
        this.tmpObj.scale.setScalar(Math.sin(u * Math.PI) * (0.72 + 0.55 * pulseStrength * boost));
        this.tmpObj.updateMatrix();
        this.ascendingBeads.setMatrixAt(i, this.tmpObj.matrix);
      }
      this.ascendingBeads.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const tex of this.createdTextures) {
      tex.dispose();
    }
    this.createdTextures = [];
    disposeGroupResources(this.group);
  }
}

// ============================================================================
// 5. Middle Ear Suspensory Ligaments + Eustachian Dual-Chamber Pressure Airflow
// ============================================================================
export class MiddleEarDynamicsModule {
  public readonly ligamentGroup = new THREE.Group();
  public readonly eustachianGroup = new THREE.Group();

  private outerAirBeads: THREE.InstancedMesh | null = null;
  private middleAirBeads: THREE.InstancedMesh | null = null;
  private tubeFlowBeads: THREE.InstancedMesh | null = null;
  private isthmusRing: THREE.Mesh | null = null;
  private isthmusPinchMesh: THREE.Mesh | null = null;
  private tubeFlowArrows: THREE.Group[] = [];
  private tubeCurve: THREE.CatmullRomCurve3 | null = null;
  private outerPressureArrow: THREE.Group | null = null;
  private middlePressureArrow: THREE.Group | null = null;
  private outerArrowBasePos = new THREE.Vector3();
  private middleArrowBasePos = new THREE.Vector3();
  private drumNormalIn = new THREE.Vector3(0.861, 0.509, 0.0).normalize();
  private tmpTan = new THREE.Vector3();
  private tmpAxisY = new THREE.Vector3(0, 1, 0);
  private tmpNBack = new THREE.Vector3();
  private tmpNLat = new THREE.Vector3();

  private outerAnchor = new THREE.Vector3(-0.08, -0.04, -0.14);
  private middleAnchor = new THREE.Vector3(0.32, 0.04, -0.14);
  private outerOffsets: THREE.Vector3[] = [];
  private middleOffsets: THREE.Vector3[] = [];
  private tmpObj = new THREE.Object3D();
  private colHigh = new THREE.Color(0xfb923c);
  private colRetract = new THREE.Color(0x38bdf8);
  private colLow = new THREE.Color(0x64748b);
  private colEq = new THREE.Color(0x2dd4bf);

  private makePressureArrow(hex: number, length = 0.20, radius = 0.015): THREE.Group {
    const grp = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 0.85,
      roughness: 0.24,
      metalness: 0.08,
      transparent: true,
      opacity: 0.94,
    });
    const shaftLen = length * 0.64;
    const headLen = length * 0.36;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, shaftLen, 12), mat);
    shaft.position.y = shaftLen * 0.5;
    const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 1.95, headLen, 14), mat);
    head.position.y = shaftLen + headLen * 0.5;
    grp.add(shaft, head);
    grp.userData.arrowMat = mat;
    grp.renderOrder = 12;
    return grp;
  }

  public build(
    malleusBox: THREE.Box3 | null,
    incusBox: THREE.Box3 | null,
    eardrumBox: THREE.Box3 | null,
    eustBox: THREE.Box3 | null,
    eustMesh: THREE.Mesh | null = null
  ): void {
    // A. Organic Translucent Fibrous Suspensory Ligaments seated inside ossicles & temporal roof
    const addStrand = (pA: THREE.Vector3, pB: THREE.Vector3, radius: number) => {
      const dir = pB.clone().sub(pA);
      const len = dir.length();
      if (len < 0.02) return;
      const geo = new THREE.CylinderGeometry(radius * 1.35, radius, len, 8);
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xf1e8dc,
        roughness: 0.42,
        clearcoat: 0.3,
        transparent: true,
        opacity: 0.62,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pA).lerp(pB, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      this.ligamentGroup.add(mesh);
    };

    if (malleusBox) {
      const mc = malleusBox.getCenter(new THREE.Vector3());
      const malAnchor = new THREE.Vector3(mc.x, malleusBox.max.y - 0.06, mc.z);
      addStrand(malAnchor, malAnchor.clone().add(new THREE.Vector3(-0.02, 0.14, -0.02)), 0.0045);
      addStrand(malAnchor, malAnchor.clone().add(new THREE.Vector3(-0.10, 0.05, 0.03)), 0.0040);
    }
    if (incusBox) {
      const ic = incusBox.getCenter(new THREE.Vector3());
      const incAnchor = new THREE.Vector3(ic.x + 0.02, incusBox.max.y - 0.08, ic.z - 0.04);
      addStrand(incAnchor, incAnchor.clone().add(new THREE.Vector3(0.05, 0.08, -0.10)), 0.0045);
    }
    markNoAO(this.ligamentGroup);

    // B. Shaded 3D Spherical Air Molecules + Half-Arch Constriction Collar
    if (eardrumBox) {
      const dc = eardrumBox.getCenter(new THREE.Vector3());
      this.outerAnchor.set(eardrumBox.min.x - 0.18, dc.y - 0.01, dc.z);
      this.middleAnchor.set(eardrumBox.max.x + 0.14, dc.y - 0.02, dc.z);
    }
    const airGeo = new THREE.SphereGeometry(0.011, 10, 10);
    const makeAirInstanced = (count: number) =>
      new THREE.InstancedMesh(
        airGeo,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveIntensity: 0.65,
          roughness: 0.24,
          metalness: 0.05,
          transparent: true,
          opacity: 0.90,
        }),
        count
      );

    for (let i = 0; i < 36; i++) {
      const a = i * 2.39996;
      const r = 0.028 + 0.085 * ((i % 7) / 6);
      this.outerOffsets.push(new THREE.Vector3((Math.sin(i * 1.7) - 0.1) * 0.11, Math.cos(a) * r, Math.sin(a) * r * 0.78));
      this.middleOffsets.push(new THREE.Vector3(Math.cos(i * 1.9) * 0.09, Math.sin(a) * r * 0.85, Math.cos(a) * r * 0.68));
    }

    this.outerAirBeads = makeAirInstanced(36);
    this.middleAirBeads = makeAirInstanced(36);
    this.tubeFlowBeads = makeAirInstanced(24);
    this.outerAirBeads.renderOrder = 8;
    this.middleAirBeads.renderOrder = 8;
    this.tubeFlowBeads.renderOrder = 9;

    const tubePts: THREE.Vector3[] = [];
    if (eustMesh) {
      eustMesh.updateMatrixWorld(true);
      const posAttr = eustMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      const worldPts: THREE.Vector3[] = [];
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(eustMesh.matrixWorld);
        worldPts.push(v.clone());
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
      }
      const spanX = Math.max(maxX - minX, 0.1);
      for (const frac of [0.06, 0.18, 0.32, 0.48, 0.66, 0.82]) {
        const tx = minX + spanX * frac;
        let sMinY = Infinity;
        let sMaxY = -Infinity;
        let sMaxZ = -Infinity;
        let hit = 0;
        for (const wp of worldPts) {
          if (Math.abs(wp.x - tx) <= 0.028) {
            hit++;
            if (wp.y < sMinY) sMinY = wp.y;
            if (wp.y > sMaxY) sMaxY = wp.y;
            if (wp.z > sMaxZ) sMaxZ = wp.z;
          }
        }
        if (hit > 0) {
          tubePts.push(new THREE.Vector3(tx, (sMinY + sMaxY) * 0.5, sMaxZ));
        }
      }
    }

    if (tubePts.length >= 3) {
      this.tubeCurve = new THREE.CatmullRomCurve3(tubePts);
    } else {
      const eStart = eustBox
        ? new THREE.Vector3(eustBox.min.x + 0.06, eustBox.max.y - 0.06, eustBox.max.z - 0.01)
        : new THREE.Vector3(0.36, -0.35, -0.19);
      const eEnd = eustBox
        ? new THREE.Vector3(eustBox.max.x - 0.12, eustBox.min.y + 0.12, eustBox.max.z - 0.01)
        : new THREE.Vector3(1.18, -1.24, -0.19);
      const eMid = eStart.clone().lerp(eEnd, 0.48);
      this.tubeCurve = new THREE.CatmullRomCurve3([eStart, eMid, eEnd]);
    }

    // Orthonormal trough frame at isthmus (u = 0.25): X = nLat, Y = nBack (-Z trough), Z = isthTan
    const isthPt = this.tubeCurve.getPoint(0.25);
    const isthTan = this.tubeCurve.getTangent(0.25).normalize();
    const isthNBack = new THREE.Vector3(0, 0, -1).addScaledVector(isthTan, isthTan.z).normalize();
    const isthNLat = new THREE.Vector3().crossVectors(isthNBack, isthTan).normalize();
    const isthMat4 = new THREE.Matrix4().makeBasis(isthNLat, isthNBack, isthTan);
    const isthQuat = new THREE.Quaternion().setFromRotationMatrix(isthMat4);

    // Strictly inner-lumen half-arch collar (outer R <= 0.039 < real r_lumen 0.042, zero wall protrusion)
    const ringGeo = new THREE.TorusGeometry(0.034, 0.0045, 12, 24, Math.PI);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.9,
      roughness: 0.28,
      transparent: true,
      opacity: 0.90,
    });
    this.isthmusRing = new THREE.Mesh(ringGeo, ringMat);
    this.isthmusRing.position.copy(isthPt);
    this.isthmusRing.quaternion.copy(isthQuat);
    this.isthmusRing.renderOrder = 10;

    // Inner-lumen translucent mucosal constriction valve (uses identical X/Y/Z axes as TorusGeometry)
    const valveShape = new THREE.Shape();
    valveShape.moveTo(-0.032, 0);
    valveShape.absarc(0, 0, 0.032, Math.PI, 0, true);
    valveShape.closePath();
    const valveGeo = new THREE.ExtrudeGeometry(valveShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.002,
      bevelSegments: 2,
    });
    valveGeo.translate(0, 0, -0.006);
    const valveMat = new THREE.MeshPhysicalMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.72,
      roughness: 0.34,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.isthmusPinchMesh = new THREE.Mesh(valveGeo, valveMat);
    this.isthmusPinchMesh.position.copy(isthPt);
    this.isthmusPinchMesh.quaternion.copy(isthQuat);
    this.isthmusPinchMesh.renderOrder = 10;

    // 3 sleek teal airflow arrows gliding strictly inside the open lumen when equalized
    this.tubeFlowArrows = [];
    for (let i = 0; i < 3; i++) {
      const arrow = this.makePressureArrow(0x2dd4bf, 0.078, 0.0065);
      arrow.renderOrder = 11;
      arrow.visible = false;
      this.tubeFlowArrows.push(arrow);
    }

    this.eustachianGroup.add(
      this.outerAirBeads,
      this.middleAirBeads,
      this.tubeFlowBeads,
      this.isthmusRing,
      this.isthmusPinchMesh,
      ...this.tubeFlowArrows
    );

    // Dual-side 3D pressure differential arrows flanking Eardrum along true oblique membrane normal
    const dc = eardrumBox ? eardrumBox.getCenter(new THREE.Vector3()) : new THREE.Vector3(0.12, -0.05, -0.12);
    this.outerArrowBasePos
      .copy(dc)
      .addScaledVector(this.drumNormalIn, -0.34)
      .add(new THREE.Vector3(0.0, -0.01, 0.06));
    this.middleArrowBasePos
      .copy(dc)
      .addScaledVector(this.drumNormalIn, 0.30)
      .add(new THREE.Vector3(0.0, -0.03, 0.06));

    this.outerPressureArrow = this.makePressureArrow(0x38bdf8, 0.20, 0.015);
    this.outerPressureArrow.position.copy(this.outerArrowBasePos);
    this.outerPressureArrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.drumNormalIn);

    this.middlePressureArrow = this.makePressureArrow(0xf97316, 0.20, 0.015);
    this.middlePressureArrow.position.copy(this.middleArrowBasePos);
    this.middlePressureArrow.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      this.drumNormalIn.clone().negate()
    );

    this.eustachianGroup.add(this.outerPressureArrow, this.middlePressureArrow);
    this.eustachianGroup.visible = false;
    markNoAO(this.eustachianGroup);
  }

  public update(simTime: number, mode: EustachianPressureMode, motionEnabled: boolean): void {
    if (!this.eustachianGroup.visible) return;
    const t = motionEnabled ? simTime : 0;

    const outerCol = mode === 'ascentOutward' ? this.colLow : mode === 'fluDescentInward' ? this.colRetract : this.colEq;
    const midCol = mode === 'ascentOutward' ? this.colHigh : mode === 'fluDescentInward' ? this.colLow : this.colEq;

    const pulse = motionEnabled ? Math.sin(t * 2.4) * 0.09 : 0;
    const setArrowState = (
      arrow: THREE.Group | null,
      basePos: THREE.Vector3,
      dir: THREE.Vector3,
      hex: number,
      girth: number,
      lengthScale: number,
      opacity: number,
      nudge: number
    ) => {
      if (!arrow) return;
      const mat = arrow.userData.arrowMat as THREE.MeshStandardMaterial | undefined;
      if (mat) {
        mat.color.setHex(hex);
        mat.emissive.setHex(hex);
        mat.opacity = opacity;
      }
      arrow.scale.set(girth, lengthScale, girth);
      arrow.position.copy(basePos).addScaledVector(dir, nudge);
    };

    if (mode === 'ascentOutward') {
      setArrowState(this.middlePressureArrow, this.middleArrowBasePos, this.drumNormalIn, 0xf97316, 1.18, 1.48 + pulse, 0.96, -0.02 * (0.5 + pulse));
      setArrowState(this.outerPressureArrow, this.outerArrowBasePos, this.drumNormalIn, 0x64748b, 0.74, 0.56, 0.62, 0);
    } else if (mode === 'fluDescentInward') {
      setArrowState(this.outerPressureArrow, this.outerArrowBasePos, this.drumNormalIn, 0x38bdf8, 1.18, 1.48 + pulse, 0.96, 0.02 * (0.5 + pulse));
      setArrowState(this.middlePressureArrow, this.middleArrowBasePos, this.drumNormalIn, 0x64748b, 0.74, 0.56, 0.62, 0);
    } else {
      setArrowState(this.outerPressureArrow, this.outerArrowBasePos, this.drumNormalIn, 0x2dd4bf, 0.95, 0.92, 0.88, 0);
      setArrowState(this.middlePressureArrow, this.middleArrowBasePos, this.drumNormalIn, 0x2dd4bf, 0.95, 0.92, 0.88, 0);
    }

    const updateChamber = (mesh: THREE.InstancedMesh | null, anchor: THREE.Vector3, offsets: THREE.Vector3[], col: THREE.Color, highP: boolean) => {
      if (!mesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.color.copy(col);
      mat.emissive.copy(col);
      const jitter = highP ? 0.020 : 0.009;
      const spread = highP ? 0.72 : 1.12;
      for (let i = 0; i < offsets.length; i++) {
        const o = offsets[i];
        this.tmpObj.position.set(
          anchor.x + o.x * spread + Math.sin(t * 2.2 + i) * jitter,
          anchor.y + o.y * spread + Math.cos(t * 2.6 + i * 1.3) * jitter,
          anchor.z + o.z * spread + Math.sin(t * 1.9 + i * 0.7) * jitter
        );
        this.tmpObj.scale.setScalar(highP ? 1.05 : 0.70);
        this.tmpObj.updateMatrix();
        mesh.setMatrixAt(i, this.tmpObj.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    updateChamber(this.outerAirBeads, this.outerAnchor, this.outerOffsets, outerCol, mode === 'fluDescentInward');
    updateChamber(this.middleAirBeads, this.middleAnchor, this.middleOffsets, midCol, mode === 'ascentOutward');

    if (this.tubeFlowBeads && this.tubeCurve) {
      const flowMat = this.tubeFlowBeads.material as THREE.MeshStandardMaterial;
      const sampleInLumen = (u: number, ang: number, phaseShift: number, outPos: THREE.Vector3) => {
        this.tubeCurve!.getPoint(u, outPos);
        this.tubeCurve!.getTangent(u, this.tmpTan).normalize();
        this.tmpNBack.set(0, 0, -1).addScaledVector(this.tmpTan, this.tmpTan.z).normalize();
        this.tmpNLat.crossVectors(this.tmpNBack, this.tmpTan).normalize();
        const backDepth = 0.018 + 0.006 * Math.cos(ang + phaseShift);
        const latShift = 0.011 * Math.sin(ang + phaseShift);
        outPos.addScaledVector(this.tmpNBack, backDepth).addScaledVector(this.tmpNLat, latShift);
      };

      if (mode === 'equalized') {
        flowMat.color.copy(this.colEq);
        flowMat.emissive.copy(this.colEq);
        flowMat.opacity = 0.94;
        for (let i = 0; i < 24; i++) {
          const p = ((t * 0.26) + i / 24) % 1.0;
          sampleInLumen(p, i * 1.8, t, this.tmpObj.position);
          this.tmpObj.scale.setScalar(Math.sin(p * Math.PI) * 0.92);
          this.tmpObj.updateMatrix();
          this.tubeFlowBeads.setMatrixAt(i, this.tmpObj.matrix);
        }
      } else {
        flowMat.color.setHex(0xfbbf24);
        flowMat.emissive.setHex(0xfbbf24);
        flowMat.opacity = 0.88;
        for (let i = 0; i < 24; i++) {
          const uBase = 0.02 + (i / 24) * 0.18;
          const u = THREE.MathUtils.clamp(uBase + 0.018 * Math.sin(t * 1.8 + i), 0.02, 0.21);
          sampleInLumen(u, i * 2.1, t * 0.6, this.tmpObj.position);
          this.tmpObj.scale.setScalar(0.76);
          this.tmpObj.updateMatrix();
          this.tubeFlowBeads.setMatrixAt(i, this.tmpObj.matrix);
        }
      }
      this.tubeFlowBeads.instanceMatrix.needsUpdate = true;
    }

    if (this.isthmusRing) {
      const rMat = this.isthmusRing.material as THREE.MeshStandardMaterial;
      if (mode === 'equalized') {
        rMat.color.setHex(0x2dd4bf);
        rMat.emissive.setHex(0x2dd4bf);
        rMat.opacity = 0.45;
        this.isthmusRing.scale.setScalar(0.98);
      } else {
        rMat.color.setHex(0xef4444);
        rMat.emissive.setHex(0xef4444);
        rMat.opacity = 0.88 + 0.12 * Math.sin(t * 3.0);
        this.isthmusRing.scale.setScalar(0.94);
      }
    }

    if (this.isthmusPinchMesh) {
      if (mode === 'equalized') {
        this.isthmusPinchMesh.visible = false;
      } else {
        this.isthmusPinchMesh.visible = true;
        const pScale = 0.94 + 0.04 * Math.sin(t * 3.0);
        this.isthmusPinchMesh.scale.set(pScale, pScale, 1.0);
      }
    }

    if (this.tubeCurve && this.tubeFlowArrows.length > 0) {
      for (let i = 0; i < this.tubeFlowArrows.length; i++) {
        const arrow = this.tubeFlowArrows[i];
        if (mode !== 'equalized') {
          arrow.visible = false;
          continue;
        }
        arrow.visible = true;
        const phase = ((motionEnabled ? t * 0.24 : 0.12) + i / this.tubeFlowArrows.length) % 1.0;
        const p = 0.14 + phase * 0.54;
        this.tubeCurve.getPoint(p, arrow.position);
        this.tubeCurve.getTangent(p, this.tmpTan).normalize();
        this.tmpNBack.set(0, 0, -1).addScaledVector(this.tmpTan, this.tmpTan.z).normalize();
        arrow.position.addScaledVector(this.tmpNBack, 0.017);
        arrow.quaternion.setFromUnitVectors(this.tmpAxisY, this.tmpTan);
        const sAmp = 0.78 + 0.32 * Math.sin(p * Math.PI);
        arrow.scale.setScalar(sAmp);
      }
    }
  }

  public dispose(): void {
    disposeGroupResources(this.ligamentGroup);
    disposeGroupResources(this.eustachianGroup);
  }
}
