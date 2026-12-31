import * as T from 'three'

/** 从涡轮正面向外释放压力。所有位置由同一条时间轴求值，支持倒放、跳转和重播。 */
export function makeBurst(parent: T.Group) {
  const burst = new T.Group()
  burst.name = 'Turbine burst'
  parent.add(burst)
  const elapsed = { value: 0 }
  // 使用局部种子，重进场景也能得到相同的发射方向。
  let seed = 731
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647

  // #region 绘制爆开瞬间的冲击波与火花
  // 只往已有颜色上叠加光能，保留实体对特效的遮挡。特效自身不挡住后续的空间面板。
  const light = {
    uniforms: { elapsed },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    blending: T.AdditiveBlending,
  }
  const wave = new T.Mesh(
    new T.PlaneGeometry(1024, 1024),
    new T.ShaderMaterial({
      ...light,
      vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
      fragmentShader: `
      uniform float elapsed;
      varying vec2 p;
      void main() {
        float t = max(elapsed, 0.);
        float charge = smoothstep(-.2, 0., elapsed);
        float fade = 1. - smoothstep(.04, .6, t);
        float travel = 1. - pow(max(0., 1. - t / .65), 2.);
        float radius = 166. + 290. * travel + 22. * (1. - charge);
        float r = length(p);
        float d = r - radius;
        if (d > 85.) discard;
        float wave = exp(-.23 * d*d) + .41 * exp(-.074 * abs(d));
        float echo = d + 14. + 64. * travel;
        wave += .26 * exp(-.45 * abs(echo));
        float power = elapsed < 0. ? .24 * charge : fade;
        float flash = step(0., elapsed) * exp(-19. * t);
        float core = exp(-.00013 * r*r) + .62 * exp(-.16 * abs(p.y) - .01 * r);
        float intensity = (wave * power + core * flash) * (1. - smoothstep(50., 85., d));
        vec3 tint = mix(vec3(.012,.53,1.), vec3(.84,1.,1.), smoothstep(.18, 1., intensity));
        gl_FragColor = vec4(tint, min(1., intensity));
        #include <colorspace_fragment>
      }
    `,
    }),
  )
  wave.renderOrder = -1
  burst.add(wave)

  // 沿机匣九处接缝喷出短束火花。每道拖线沿同一条受重力和空气阻力影响的轨迹采样 6 段。
  const count = 54
  const spawn = new Float32Array(count * 4)
  const motion = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    const angle = (((i % 9) + 0.4) * 2 * Math.PI) / 9 + (random() - 0.5) * 0.13
    const radius = 132 + 37 * random()
    const direction = angle + (random() - 0.5) * 0.75
    const speed = 310 + random() ** 1.4 * 855
    spawn.set(
      [radius * Math.cos(angle), radius * Math.sin(angle), 55 * random() - 28, 0.1 * random() ** 2],
      4 * i,
    )
    motion.set(
      [
        Math.cos(direction) * speed,
        Math.sin(direction) * speed,
        860 * random() - 430,
        0.39 + 0.91 * random(),
      ],
      4 * i,
    )
  }
  const strip = new T.PlaneGeometry(2, 1, 1, 6)
  const trails = new T.InstancedBufferGeometry()
  trails.setIndex(strip.index)
  trails.setAttribute('position', strip.attributes.position)
  trails.setAttribute('uv', strip.attributes.uv)
  trails.setAttribute('spawn', new T.InstancedBufferAttribute(spawn, 4))
  trails.setAttribute('motion', new T.InstancedBufferAttribute(motion, 4))
  trails.instanceCount = count
  const sparks = new T.Mesh(
    trails,
    new T.ShaderMaterial({
      ...light,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
      uniform float elapsed;
      attribute vec4 spawn, motion;
      centroid varying vec3 trail;
      void main() {
        float age = max(0., elapsed - spawn.w);
        float glow = 1. - smoothstep(.22, 1., age / motion.w);
        float t = max(0., age - (1. - uv.y) * (.025 + motion.w * .05));
        float drag = 1.84;
        float speed = exp(-drag * t);
        float dist = (1. - speed) / drag;
        vec3 g = vec3(0., -810., 0.);
        vec3 point = spawn.xyz + motion.xyz * dist + g * ((t - dist) / drag);
        vec3 velocity = motion.xyz * speed + g * dist;
        vec4 eye = modelViewMatrix * vec4(point, 1.);
        vec3 v = mat3(modelViewMatrix) * velocity;
        vec2 tangent = v.xy - eye.xy * v.z / eye.z;
        vec2 across = normalize(vec2(-tangent.y, tangent.x) + vec2(.0001, 0.));
        eye.xy += across * position.x * (1.2 + uv.y * 1.55);
        trail = vec3(position.x, uv.y, glow * smoothstep(0., .01, age));
        gl_Position = projectionMatrix * eye;
      }
    `,
      fragmentShader: `
      centroid varying vec3 trail;
      void main() {
        float x = trail.x, t = trail.y;
        float alpha = (exp(-18.*x*x) + .24 * exp(-3.*x*x)) * t * trail.z;
        vec3 tint = mix(vec3(1.,.095,.008), vec3(1.,.8,.4), t*t*t);
        gl_FragColor = vec4(tint, min(1., alpha));
        #include <colorspace_fragment>
      }
    `,
    }),
  )
  // 火花在顶点着色器内移动，初始窄条的包围球不能代表整条轨迹。
  sparks.frustumCulled = false
  sparks.renderOrder = 1
  burst.add(sparks)
  // #endregion

  // 金属屑始终写入深度缓冲。按寿命降序排列，缩小实例数即可跳过已经消失的碎片。
  const chips = Array.from({ length: 16 }, (_, i) => {
    const a = ((i + random()) * 2 * Math.PI) / 16
    const radial = new T.Vector3(Math.cos(a), Math.sin(a), 0)
    return {
      start: radial.clone().multiplyScalar(128 + random() * 46),
      velocity: radial.multiplyScalar(195 + random() * 300).setZ(random() * 640 - 320),
      axis: new T.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(),
      spin: 6 + 19 * random(),
      scale: new T.Vector3(1.6 + random() * 2.3, 3.5 + random() * 4.5, 1 + random()),
      life: 0.56 + 0.84 * random(),
    }
  }).sort((a, b) => b.life - a.life)
  const debris = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshStandardMaterial({ metalness: 0.45, roughness: 0.31 }),
    chips.length,
  )
  debris.instanceMatrix.setUsage(T.DynamicDrawUsage)
  debris.frustumCulled = false
  chips.forEach((_, i) => debris.setColorAt(i, new T.Color([0xcad8e6, 0x7e909d, 0xef5a29][i % 3])))
  burst.add(debris)
  const pivot = new T.Object3D()

  function update(time: number) {
    burst.visible = time > -0.2 && time < 1.4
    if (!burst.visible) return
    elapsed.value = time
    wave.visible = time < 0.6
    wave.position.z = 19 + Math.max(0, time) * 112
    sparks.visible = time > 0
    debris.count = 0
    if (time < 0) return
    const drag = 0.84
    const dist = (1 - Math.exp(-drag * time)) / drag
    for (const chip of chips) {
      if (time >= chip.life) break
      pivot.position.copy(chip.start).addScaledVector(chip.velocity, dist)
      pivot.position.y -= (760 * (time - dist)) / drag
      pivot.quaternion.setFromAxisAngle(chip.axis, chip.spin * time)
      pivot.scale.copy(chip.scale).multiplyScalar(1 - T.MathUtils.smoothstep(time / chip.life, 0.58, 1))
      pivot.updateMatrix()
      debris.setMatrixAt(debris.count++, pivot.matrix)
    }
    debris.instanceMatrix.needsUpdate = true
  }
  burst.visible = false
  return {
    update,
    dispose() {
      burst.removeFromParent()
      for (const mesh of [wave, sparks, debris]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      debris.dispose()
    },
  }
}
