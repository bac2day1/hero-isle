import * as THREE from 'three';

// The box only bounds the work. Its surfaces never contribute color: the camera
// sees through layers of moving vapor even when looking straight down the shot.
const half = new THREE.Vector3(0.35, 0.34, 0.69), center = new THREE.Vector3(0, 0.025, -0.37);
const volume = new THREE.BoxGeometry(2 * half.x, 2 * half.y, 2 * half.z).translate(center.x, center.y, center.z);
const side = 32, voxels = new Uint8Array(side ** 3 * 2);
let seed = 7501;
for (let i = 0; i < voxels.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  voxels[i] = seed >>> 24;
}
const noise = new THREE.Data3DTexture(voxels, side, side, side);
noise.format = THREE.RGFormat;
noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
noise.magFilter = noise.minFilter = THREE.LinearFilter; noise.needsUpdate = true;

const clock = { value: 0 };
const vapor = new THREE.ShaderMaterial({
  uniforms: { uNoise: { value: noise }, uTime: clock, uHalf: { value: half }, uCenter: { value: center } },
  transparent: true, premultipliedAlpha: true, depthWrite: false,
  vertexShader: `
    uniform vec3 uHalf, uCenter;
    varying vec3 vEntry, vRay;
    varying float vPhase;
    void main() {
      vec3 eye = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz;
      vEntry = (position - uCenter) / uHalf;
      vRay = (position - eye) / uHalf;
      vPhase = dot(normalize(modelMatrix[0].xyz), vec3(3.1, 0.8, 2.3));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    precision highp sampler3D;
    uniform sampler3D uNoise;
    uniform float uTime;
    varying vec3 vEntry, vRay;
    varying float vPhase;
    void main() {
      vec3 ray = normalize(vRay);
      vec3 exitDist = (1. - sign(ray) * vEntry) / max(abs(ray), vec3(.00001));
      float stepLen = max(0., min(min(exitDist.x, exitDist.y), exitDist.z)) / 12.;
      vec3 p = vEntry + ray * (.5 * stepLen);
      vec4 flame = vec4(0.);
      float time = mod(uTime, 1024.) + vPhase;
      for (int i = 0; i < 12; i++, p += ray * stepLen) {
        float aft = clamp(.5 - .5 * p.z, 0., 1.);
        // Gas peels backward more freely behind the dense leading edge.
        vec3 flow = p * vec3(1.7, 1.7, 2.5) + vec3(vPhase, 0., time * 3.);
        vec2 fold = texture(uNoise, flow / 32.).rg - .5;
        vec2 q = p.xy - fold * (.28 + 1.05 * aft);
        q.y -= .33 * aft * aft;
        vec2 eddy = texture(uNoise, (flow * vec3(3.2, 3.2, 1.65) + vec3(fold * 2., 4.)) / 32.).rg;
        float radius = .72 * sqrt(max(0., 1. - p.z * p.z)) * (1. - .71 * aft);
        float field = radius - length(q * vec2(1., .91)) + (eddy.r - .5) * (.25 + .47 * aft);
        float foldLine = q.y + .24 * q.x + fold.x * .4 + (eddy.g - .5) * (.19 + .32 * aft);
        float sheet = exp(-7. * abs(foldLine));
        float density = smoothstep(-.06, .19, field) * smoothstep(0., .12, 1. - abs(p.z))
                      * mix(.2 + .65 * (1. - aft), 1., sheet);
        float heat = smoothstep(.03, .38, field) * (.22 + .78 * sheet) * (1. - .62 * aft);
        vec3 light = mix(vec3(.38, .002, .033), vec3(1.05, .047, .105), smoothstep(0., .20, field));
        light = mix(light, vec3(.70, .83, .91), smoothstep(.14, .45, heat));
        light = mix(light, vec3(2.25, 2.12, 1.98), smoothstep(.43, .76, heat));
        float alpha = 1. - exp(-density * stepLen * 2.5);
        flame += (1. - flame.a) * vec4(light * alpha, alpha);
      }
      if (flame.a < .003) discard;
      gl_FragColor = flame;
    }`,
});

export const ghostfireTime = t => { clock.value = t; };
export const ghostfire = () => new THREE.Mesh(volume, vapor);
