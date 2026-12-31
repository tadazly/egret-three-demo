import * as T from 'three'
import type { DemoContext } from '../../lib/demo'
import type { Tile } from './console'

/** 工装底板与刻度绘制在视图背景上，不占用 EUI 层。 */
export function bench(ctx: DemoContext, scene: T.Scene) {
  const extent = new T.Vector2()
  const pulse = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: { extent: { value: extent }, pulse },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 vUv;
      void main(){
        vUv=uv;
        gl_Position=vec4(position.xy,1.,1.);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec2 extent;
      uniform float pulse;
      float cell(vec2 p,float size){
        vec2 q=abs(mod(p+size*.5,size)-size*.5);
        return 1.-smoothstep(.0,1.15,min(q.x,q.y));
      }
      float band(float v,float center,float w){
        return 1.-smoothstep(w-.6,w+.6,abs(v-center));
      }
      void main(){
        vec2 p=(vUv-.5)*extent-vec2(0,30.);
        vec2 a=abs(p);
        float r=length(p);
        float glow=exp(-dot(p,p)/170000.);
        vec3 color=mix(vec3(.022,.042,.066),vec3(.088,.159,.206),glow);
        color+=vec3(.014,.029,.035)*cell(p,32.);
        color+=vec3(.008,.019,.021)*cell(p,128.);
        vec2 c=abs(mod(p+64.,128.)-64.);
        color+=vec3(.15,.21,.23)*max(band(c.x,0.,.65)*step(c.y,4.),band(c.y,0.,.65)*step(c.x,4.));
        color+=vec3(.035,.099,.13)*(band(r,269.,.5)+band(r,276.,.5));
        color+=vec3(.06,.13,.15)*(band(p.y,0.,.45)+band(p.x,0.,.45))*step(r,326.);
        color+=vec3(.12,.29,.34)*exp(-abs(r-191.)/24.)*(.48+pulse);
        float frame=max(a.x-677.,a.y-306.);
        color+=vec3(.025,.041,.057)*band(frame,0.,1.);
        float slant=band(a.x+a.y,960.,.9)*step(630.,a.x)*step(264.,a.y);
        color+=vec3(.14,.24,.29)*slant;
        color+=vec3(.1,.17,.18)*band(a.x,680.,.5)*step(a.y,240.);
        color*=1.-.38*smoothstep(.4,.8,length(vUv-.5));
        gl_FragColor=vec4(pow(color,vec3(2.2)),1.);
        #include <colorspace_fragment>
      }
    `,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  plane.frustumCulled = false
  plane.renderOrder = -10
  const sky = new T.HemisphereLight(0xe7f4ff, 0x626f7b, 1.6)
  const key = new T.DirectionalLight(0xfff5e8, 2.25)
  const rim = new T.DirectionalLight(0x79cbff, 2.9)
  key.position.set(-3, 5, 4)
  rim.position.set(2, 3, -5)
  scene.add(plane, sky, key, rim)
  ctx.defer(() => {
    plane.geometry.dispose()
    material.dispose()
  })
  return { extent, pulse }
}

/** 让每片空间 UI 拥有实体背板；相同尺寸的外壳复用几何体和材质。 */
export function cases(ctx: DemoContext) {
  const shells = new Map<string, T.ExtrudeGeometry>()
  const material = new T.MeshStandardMaterial({ color: 0x39556b, metalness: 0.34, roughness: 0.44 })
  ctx.defer(() => {
    material.dispose()
    for (const geo of shells.values()) geo.dispose()
  })
  function backing(tile: Tile) {
    const { kind, root, id } = tile
    const { width: w, height: h } = root
    const key = kind === 'dial' ? id : w + 'x' + h
    const cached = shells.get(key)
    if (cached) return cached
    const path = new T.Shape()
    if (kind === 'dial') {
      const i = Number(id.slice(-1))
      const a = -i * Math.PI * 0.5
      const x = i === 1 || i === 2 ? w / 2 : -w / 2,
        y = i < 2 ? h / 2 : -h / 2
      path.absarc(x, y, 202, a - 0.04, a - 1.53, true)
      path.absarc(x, y, 186, a - 1.53, a - 0.04, false)
    } else {
      const x = w / 2 - 2,
        y = h / 2 - 2
      path.moveTo(-x + 11, y)
      path.lineTo(x, y)
      path.lineTo(x, -y + 11)
      path.lineTo(x - 11, -y)
      path.lineTo(-x, -y)
      path.lineTo(-x, y - 11)
    }
    path.closePath()
    const geo = new T.ExtrudeGeometry(path, {
      depth: 10,
      bevelSize: 1.5,
      bevelThickness: 1.5,
      bevelSegments: 1,
      curveSegments: 20,
    })
    geo.translate(0, 0, -12)
    shells.set(key, geo)
    return geo
  }
  return (tile: Tile, parent: T.Group) => {
    if (tile.kind === 'case' || tile.kind === 'dial') parent.add(new T.Mesh(backing(tile), material))
  }
}

/** 每次只有一片面板落位，所有组件共用一个短暂的轮廓光。 */
export function dockingLight(ctx: DemoContext) {
  const uniforms = {
    size: { value: new T.Vector2() },
    origin: { value: new T.Vector2() },
    radius: { value: 0 },
    phase: { value: 0 },
  }
  const glow = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      uniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform vec2 size,origin;
        uniform float phase,radius;
        void main() {
          vec2 p = vUv*size;
          vec2 d = min(p,size-p);
          float edge = min(min(d.x,d.y),min(p.x+size.y-p.y,size.x-p.x+p.y)-9.);
          if (radius > 0.) edge = abs(length(p-origin)-radius);
          float light = .56*exp(-abs(edge-2.)*.28)+.07*exp(-abs(edge)/14.);
          gl_FragColor = vec4(.46,.96,1.,light*sin(phase*3.14159));
        }
      `,
    }),
  )
  glow.renderOrder = 4
  glow.position.z = 2
  ctx.defer(() => {
    glow.geometry.dispose()
    glow.material.dispose()
  })
  return {
    clear() {
      glow.visible = false
    },
    show(tile: Tile, node: T.Group, phase: number) {
      const { width: w, height: h, x, y } = tile.root
      glow.visible = true
      if (glow.parent !== node) node.add(glow)
      glow.scale.set(w, h, 1)
      uniforms.phase.value = phase
      uniforms.size.value.set(w, h)
      uniforms.origin.value.set(720 - x, y + h - 341)
      uniforms.radius.value = tile.kind === 'dial' ? 198 : tile.kind === 'rotor' ? 170 : 0
    },
  }
}
