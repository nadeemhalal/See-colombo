import * as THREE from 'three';

// Soft dark patches where things meet the ground. The sun's shadow map cannot show these in shade, at
// dusk or at night, and without them vehicles and people look as if they float. One instanced quad
// per object, so the whole lot is a single draw call.

const MAX = 700;
/** above the road (0.07) and its markings (0.085), below the kerb tops (0.13) */
const Y = 0.1;

export class ContactShadows {
  mesh: THREE.InstancedMesh;
  private n = 0;
  private strength: THREE.InstancedBufferAttribute;
  private m4 = new THREE.Matrix4();

  constructor() {
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.strength.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aStrength', this.strength);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float aStrength;
        varying vec2 vP;
        varying float vS;
        void main() {
          vP = position.xz; vS = aStrength;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec2 vP;
        varying float vS;
        void main() {
          #include <logdepthbuf_fragment>
          // a rounded box that fades to nothing at the edge of the quad
          vec2 d = max(abs(vP) - 0.45, 0.0) / 0.55;
          float a = 1.0 - smoothstep(0.0, 1.0, length(d));
          gl_FragColor = vec4(0.0, 0.0, 0.0, a * vS);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; // spread all around the player
    this.mesh.name = 'contact-shadows';
    this.mesh.count = 0;
  }

  begin() { this.n = 0; }

  /** halfW, halfL: half the footprint in metres (the patch spreads a little past it) */
  add(x: number, z: number, heading: number, halfW: number, halfL: number, strength = 0.6) {
    if (this.n >= MAX) return;
    const c = Math.cos(heading), s = Math.sin(heading);
    const w = halfW * 1.3, l = halfL + halfW * 0.3;
    this.m4.set(c * w, 0, s * l, x, 0, 1, 0, Y, -s * w, 0, c * l, z, 0, 0, 0, 1);
    this.mesh.setMatrixAt(this.n, this.m4);
    this.strength.setX(this.n, strength);
    this.n++;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strength.needsUpdate = true;
  }
}
