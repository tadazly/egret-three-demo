import * as T from 'three'
import type { DemoContext } from '../../lib/demo'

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
        float wave=exp(-abs(r-(1.-pulse)*810.)/14.);
        color+=vec3(.25,.61,.68)*wave*pulse;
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
