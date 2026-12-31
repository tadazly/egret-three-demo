var __typeError = (msg) => {
  throw TypeError(msg);
};
var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
var __privateSet = (obj, member, value, setter) => (__accessCheck(obj, member, "write to private field"), setter ? setter.call(obj, value) : member.set(obj, value), value);

// src/core/pipeline.ts
import * as T4 from "three";

// src/core/uploads.ts
import * as T2 from "three";

// src/core/compat.ts
import * as T from "three";
function updateBuffer(data, start, end, first, last) {
  if (end <= start && last <= first) return;
  if (!data.addUpdateRange) {
    const range = data.updateRange;
    if (range) {
      const previous = range.count > 0;
      start = Math.min(start, first, previous ? range.offset : Infinity);
      end = Math.max(end, last, previous ? range.offset + range.count : 0);
      range.offset = start;
      range.count = end - start;
    }
  } else if (!data.updateRanges.length && last > first && end > start && (start - last) * data.array.BYTES_PER_ELEMENT > 16384) {
    data.addUpdateRange(first, last - first);
    data.addUpdateRange(start, end - start);
  } else {
    start = Math.min(start, first);
    end = Math.max(end, last);
    for (const range of data.updateRanges) {
      start = Math.min(start, range.start);
      end = Math.max(end, range.start + range.count);
    }
    data.clearUpdateRanges();
    data.addUpdateRange(start, end - start);
  }
  data.needsUpdate = true;
}
function properties(r, t) {
  return r.properties?.get?.(t);
}
function textureHandle(r, t) {
  return properties(r, t)?.__webglTexture;
}
function uploaded(r, t) {
  return properties(r, t)?.__version === t.version;
}
function externalTexture(handle) {
  const External = Reflect.get(T, "ExternalTexture");
  if (External) return new External(handle);
}
function nearest(r, t) {
  const state = r.state, handle = textureHandle(r, t);
  if (!handle || !state?.bindTexture || !state.unbindTexture) return false;
  const gl = r.getContext();
  state.bindTexture(gl.TEXTURE_2D, handle, gl.TEXTURE0);
  try {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    t.magFilter = t.minFilter = T.NearestFilter;
    return true;
  } finally {
    state.unbindTexture();
  }
}
function uploadRows(r, t, image, y, rows) {
  const gl = r.getContext(), state = r.state;
  if (!gl.texStorage2D || !t.source || !("dataReady" in t.source) || !r.properties?.get || !state?.getParameter || !state.bindTexture || !state.unbindTexture || !state.pixelStorei) return false;
  if (!y) {
    t.source.dataReady = false;
    try {
      r.initTexture(t);
    } finally {
      t.source.dataReady = true;
    }
  }
  const handle = textureHandle(r, t);
  if (!handle) {
    t.needsUpdate = true;
    return false;
  }
  const skip = state.getParameter(gl.UNPACK_SKIP_ROWS);
  state.bindTexture(gl.TEXTURE_2D, handle, gl.TEXTURE0);
  try {
    state.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, image.width, rows, gl.RGBA, gl.UNSIGNED_BYTE, image);
  } finally {
    state.pixelStorei(gl.UNPACK_SKIP_ROWS, skip);
    state.unbindTexture();
  }
  return true;
}
async function compileView(r, scene, camera, extra, live, period, conservative) {
  if (extra?.parent && extra.parent !== scene) throw Error("\u4E34\u65F6\u9884\u70ED\u5BF9\u8C61\u5DF2\u6302\u8F7D\u5230\u5176\u4ED6\u7236\u8282\u70B9");
  const insert = extra && !extra.parent;
  const existing = new Set(r.info.programs);
  let done;
  try {
    if (insert) scene.add(extra);
    if (r.compileAsync && r.extensions?.has?.("KHR_parallel_shader_compile") !== false)
      done = r.compileAsync(scene, camera);
    else r.compile(scene, camera);
  } finally {
    if (insert) scene.remove(extra);
  }
  const fresh = r.info.programs?.filter((p) => !existing.has(p));
  await done;
  const slice = period * (conservative ? 0.09 : 0.18);
  let started = performance.now();
  const deadline = started + period * 4;
  for (const program of fresh ?? []) {
    if (!live() || globalThis.document?.hidden || performance.now() >= deadline) break;
    if (!(program.usedTimes > 0 && r.info.programs?.includes(program))) continue;
    program.getUniforms?.();
    program.getAttributes?.();
    if (performance.now() - started < slice || program === fresh?.[fresh.length - 1]) continue;
    if (typeof requestIdleCallback !== "function") break;
    await new Promise((resolve) => requestIdleCallback(() => resolve(), { timeout: Math.ceil(period) }));
    started = performance.now();
  }
}

// src/core/uploads.ts
var MiB = 1024 * 1024;
var clamp = (n, min, max) => Math.max(min, Math.min(max, n));
var versions = /* @__PURE__ */ new WeakMap();
function imageVersion(source) {
  return versions.get(source);
}
var TextureUploads = class {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.queue = /* @__PURE__ */ new Map();
    this.decodes = [];
    this.active = 0;
    this.buffered = 0;
    this.decoding = 0;
    this.staged = 0;
    this.pending = 0;
    this.resident = 0;
    // 仅存已经绘制过、原引用已释放的静态纹理。每个 renderer 独立，绝不跨上下文。
    this.leases = /* @__PURE__ */ new Map();
    this.idleBytes = 0;
    this.invalid = false;
    this.last = 0;
    this.frame = 1e3 / 60;
    this.cadence = 1e3 / 60;
    this.renderCost = 4;
    this.pressure = 0;
    this.rate = { egret: 1.5 * MiB, three: 2 * MiB };
    // 一次提交的成本约为固定开销 + 字节数 / 吞吐量。两种来源分开学习，时间余额共用。
    this.fixed = { egret: 0, three: 0 };
    this.bank = 0;
    this.lastRescue = -Infinity;
    this.lastBound = -Infinity;
    this.reuse = 0.5;
    this.debt = 0;
    this.counters = {
      queued: 0,
      joined: 0,
      promoted: 0,
      aged: 0,
      cancelled: 0,
      declined: 0,
      frames: 0,
      over: 0,
      deferred: 0,
      rescued: 0,
      skipped: 0,
      zeroFrames: 0,
      zeroCalls: 0,
      egret: 0,
      three: 0,
      urgent: 0,
      lazy: 0,
      failed: 0,
      chunks: 0,
      bytes: 0,
      largestMs: 0,
      decoded: 0,
      decodePeak: 0,
      decodeBytesPeak: 0,
      residentPeak: 0,
      queuePeak: 0,
      late: 0,
      syncBytes: 0,
      syncMs: 0,
      budgetMs: 0,
      budgetBytes: 0,
      lastMs: 0,
      lastBytes: 0,
      hits: 0,
      evicted: 0,
      expired: 0,
      incompatible: 0,
      bufferPeak: 0,
      retainedPeak: 0,
      retainedHits: 0,
      retainedBytes: 0,
      retainedDrops: 0,
      retainedExpired: 0,
      pendingPeak: 0,
      rasterReady: 0,
      rasterUsed: 0,
      rasterTimeout: 0
    };
    this.sweep = () => {
      this.expiry = void 0;
      const now = this.now();
      let next = Infinity;
      for (const [key, v] of this.leases) {
        if (v.until <= now) this.evict(key, true);
        else next = Math.min(next, v.until);
      }
      if (next < Infinity) this.expiry = setTimeout(this.sweep, Math.ceil(next - now));
    };
    this.pump = (stamp) => {
      this.raf = void 0;
      if (!this.queue.size || this.invalid) return;
      const t = this.now(), dt = t - this.last, c = this.counters;
      if (this.last && dt > 0 && dt <= this.frame * 2.25) this.cadence = 0.8 * this.cadence + 0.2 * dt;
      const period = clamp(this.cadence, this.frame * 0.5, this.frame * 2);
      if (this.last && dt < period * 4) this.pressure = 0.75 * this.pressure + 0.25 * clamp(dt / period - 1, 0, 1);
      this.last = t;
      const remaining = period - this.renderCost - Math.min(period * 0.5, Math.max(0, t - stamp)) - period * 0.1;
      const quota = Math.min(period * (this.conservative ? 0.13 : 0.27), remaining * 0.6) * (1 - 0.55 * this.pressure);
      const bound = this.pick(this.queue.values())?.bound;
      const ms = Math.max(0, quota - (bound && t - this.lastBound >= period * 1.5 ? 0 : this.debt));
      this.debt = Math.max(0, this.debt - Math.max(1, quota));
      const max = this.conservative ? this.decodeLimit / 5 : 12 * MiB;
      this.bank = Math.min(this.frame, this.bank + ms);
      let bytes = 0;
      c.frames++;
      c.budgetMs = ms;
      c.budgetBytes = 0;
      if (!ms) c.zeroFrames++;
      for (const j of this.queue.values()) if (!j.valid()) this.finish(j, false);
      while (this.queue.size) {
        const j = this.pick(this.queue.values());
        const fixed = this.fixed[j.kind], rate = this.rate[j.kind];
        const elapsed = this.now() - t;
        const floor = Math.floor(Math.min(j.left, max, Math.max(65536, fixed * rate * 0.55)));
        const foreground = j.bound;
        const needed = Math.min(this.frame, fixed + (j.kind === "three" || foreground ? j.left : floor) / rate);
        let left = ms - elapsed;
        if (left < needed) {
          if (bytes) break;
          const wait = t - j.progress;
          if (foreground && ms > 0) left = ms;
          else if (ms > 0 && this.bank >= needed) left = this.bank;
          else if (wait >= period * 8 && t - this.lastRescue >= period * 6 && this.debt <= 0) {
            if (this.conservative && j.priority < 3 && !ms) {
              c.skipped++;
              this.finish(j, false);
              continue;
            }
            this.lastRescue = t;
            c.aged++;
            c.rescued++;
            left = Math.min(this.frame, needed);
          } else {
            c.deferred++;
            break;
          }
          c.budgetMs = left + elapsed;
        }
        const budget = foreground && !bytes ? Math.min(j.left, j.slice ?? j.left) : Math.floor(Math.min(max - bytes, Math.max(floor, (left - fixed) * rate)));
        if (budget < floor || bytes && j.left > budget) break;
        c.budgetBytes = Math.max(c.budgetBytes, bytes + budget);
        if (!ms) c.zeroCalls++;
        if (foreground) this.lastBound = t;
        bytes += this.execute(j, budget);
        if (foreground || this.queue.has(j.key) || bytes >= max || this.now() - t >= ms) break;
      }
      c.lastBytes = bytes;
      c.lastMs = this.now() - t;
      if (bytes) {
        if (bytes > c.budgetBytes || c.lastMs > c.budgetMs) c.over++;
        this.debt = Math.min(period, this.debt + Math.max(0, c.lastMs - Math.max(ms, this.bank)));
        this.bank = 0;
      }
      this.wake();
    };
    /** KTX2 在最终 sampler 设置后调用。交付前仍由 Three 负责格式、mip 链和缓存。 */
    this.preparing = /* @__PURE__ */ new WeakMap();
    // 版本缓存仅属于本队列。更换上下文或纹理 dispose 后，旧的上传记录不可复用。
    this.versions = /* @__PURE__ */ new WeakMap();
    const gb = options.memoryGB;
    this.conservative = !!options.mobile || gb != null && gb <= 4;
    this.maxResident = MiB * (this.conservative ? gb != null && gb <= 2 ? 24 : 40 : gb == null ? 208 : 256);
    this.decodeLimit = MiB * (this.conservative ? 24 : gb == null ? 48 : 64);
    this.handoffLimit = gb != null && gb <= 2 ? this.maxResident / 2 : this.conservative ? this.maxResident * 2.5 : this.maxResident;
    this.parallel = this.conservative ? 1 : Math.min(4, Math.max(2, Math.floor((globalThis.navigator?.hardwareConcurrency || 4) / 3)));
    this.now = options.now ?? (() => performance.now());
    this.schedule = options.schedule ?? ((fn) => requestAnimationFrame(fn));
    this.cancel = options.cancel ?? ((id) => cancelAnimationFrame(id));
  }
  get stats() {
    return {
      ...this.counters,
      retained: this.idleBytes,
      handoffLimit: this.handoffLimit,
      foregroundLimit: this.foregroundLimit,
      pending: this.queue.size,
      pendingBytes: this.pending,
      resident: this.resident,
      buffered: this.buffered,
      decoding: this.active,
      decodingBytes: this.decoding,
      stagedBytes: this.staged,
      decodeWaiting: this.decodes.length,
      conservative: this.conservative,
      fixedEgretMs: this.fixed.egret,
      fixedThreeMs: this.fixed.three,
      reuse: this.reuse,
      residentLimit: this.residentLimit,
      decodeLimit: this.decodeLimit,
      parallel: this.parallel,
      period: this.frame,
      renderCost: this.renderCost
    };
  }
  get stopped() {
    return this.invalid;
  }
  // 等待首次提交的字节和 CPU 解码副本分别计量。超过批量上限时由实际绘制接管。
  fits(bytes) {
    return this.pending + bytes <= this.residentLimit;
  }
  /** 单份已解码图集由加载器交给首次提出需求的消费者，不分配 GPU 对象。 */
  async sheet(version, blob, bytes, live, signal, waitMs = Infinity) {
    if (this.invalid || signal?.aborted || !globalThis.createImageBitmap || globalThis.document?.hidden || bytes < this.decodeLimit / 2 || bytes > this.foregroundLimit || this.staged || this.active || this.decodes.length || this.pending || !live()) return;
    for (const id of this.leases.keys()) if (id.startsWith(version + "|")) return;
    const release = this.hold(blob.size);
    if (!release) return;
    const guard = this.lead(bytes);
    let expired = false, timer;
    let cancel;
    const timeout = new Promise((resolve) => {
      cancel = () => {
        expired = true;
        release();
        resolve();
      };
      timer = setTimeout(() => {
        this.counters.rasterTimeout++;
        cancel();
      }, Math.min(guard, waitMs));
    });
    const abort = () => cancel();
    signal?.addEventListener("abort", abort, { once: true });
    let retained = false;
    const task = this.decode(bytes, 8, async () => {
      if (expired || this.invalid || !live()) return;
      const image = await createImageBitmap(blob, { premultiplyAlpha: "premultiply" });
      if (expired || !live() || this.invalid || globalThis.document?.hidden || image.width * image.height * 4 !== bytes) {
        image.close();
        return;
      }
      this.counters.rasterReady++;
      this.staged += bytes;
      let retry;
      const close = () => {
        if (this.raster?.image !== image) return;
        signal?.removeEventListener("abort", abort);
        clearTimeout(idle);
        clearTimeout(retry);
        this.raster = void 0;
        this.staged -= bytes;
        image.close();
        this.drain();
      };
      const mount = !this.conservative && bytes >= 64 * MiB && waitMs > 0 && Number.isFinite(waitMs) ? { until: this.now() + Math.min(50, this.frame * 2) } : void 0;
      const urgent = () => this.decodes.some((d) => d.priority >= 3);
      const drop = () => {
        if (!this.raster?.owner) close();
      };
      let deferred = false;
      const yieldIfIdle = () => {
        if (retry != null) {
          if (!deferred || !urgent()) return;
          clearTimeout(retry);
          deferred = false;
          retry = setTimeout(drop, 0);
          return;
        }
        retry = setTimeout(() => {
          if (this.raster?.owner) return;
          const src = mount?.source;
          if (mount && src && mount.tag === imageVersion(src) && mount.tag?.src === src.src && !src.premultipliedAlpha && (!src.complete || this.rasterFor(src)) && !urgent()) {
            const left = mount.until - this.now();
            if (left > 0) {
              deferred = true;
              retry = setTimeout(drop, left);
              return;
            }
          }
          close();
        }, 0);
      };
      const idle = setTimeout(close, guard * 2);
      this.raster = { version, image, close, yieldIfIdle, mount };
      retained = true;
      cancel = close;
    }).catch(() => {
    }).finally(release);
    try {
      await Promise.race([task, timeout]);
    } finally {
      clearTimeout(timer);
      if (!retained) signal?.removeEventListener("abort", abort);
    }
  }
  /** 登记已校验的静态图片。撤回旧登记不能覆盖稍后登记的新版本。 */
  tagImage(image, version, { retain = false, sheet = false } = {}) {
    const tag = { version, src: image.src, retain, sheet };
    versions.set(image, tag);
    const slot = this.raster;
    if (slot?.mount && !slot.owner) {
      if (retain && sheet && version === slot.version) {
        slot.mount.source = image;
        slot.mount.tag = tag;
      } else if (slot.mount.source === image) slot.close();
    }
    return () => {
      if (versions.get(image) !== tag) return;
      versions.delete(image);
      const current = this.raster;
      if (current?.mount?.tag === tag && !current.owner) current.close();
    };
  }
  imageVersion(image) {
    return imageVersion(image);
  }
  rasterFor(src) {
    const slot = this.raster, meta = imageVersion(src);
    if (!slot || slot.version !== meta?.version || meta.src !== src.src || src.premultipliedAlpha || src.width !== slot.image.width || src.height !== slot.image.height) return;
    return slot;
  }
  consumeRaster(src) {
    const slot = this.rasterFor(src);
    if (slot) this.counters.rasterUsed++;
    return slot;
  }
  // 单个已确认的大页可独占暂存，不能与其它解码或留存副本叠加。
  get foregroundLimit() {
    return this.conservative ? Math.max(this.decodeLimit, this.residentLimit * 0.8) : this.decodeLimit;
  }
  evict(key, expired = false) {
    const entry = this.leases.get(key);
    this.leases.delete(key);
    this.idleBytes -= entry.bytes;
    if (expired) this.counters.retainedExpired++;
    else this.counters.retainedDrops++;
    entry.texture.dispose();
  }
  /** 卸载时的保留顺序独立于提交顺序。选中交接优先，普通 UI 留出首画空间。 */
  retain(key, texture, bytes, transfer, sheet, uploadMs = 0) {
    if (this.invalid || globalThis.document?.hidden || this.leases.has(key) || !(bytes > 0)) return false;
    const normal = Math.min(this.handoffLimit, this.residentLimit * 0.8, this.foregroundLimit);
    const limit = transfer ? this.handoffLimit : normal;
    if (bytes > limit) return false;
    const now = this.now(), lead = this.lead(bytes);
    const priorityUntil = now + Math.min(6500, Math.max(1800, lead * (transfer ? 24 : 32)));
    const spare = !this.conservative && !transfer && bytes >= this.decodeLimit / 4 && uploadMs > this.frame;
    const until = spare ? now + 8e3 : priorityUntil;
    const rank = transfer ? 4 : sheet ? 2 : 0;
    while (this.idleBytes + bytes > limit) {
      let victim, lowest = Infinity;
      for (const [id, v] of this.leases) {
        const score = v.priorityUntil <= now ? -1 : v.rank;
        if (score <= rank && score < lowest) {
          victim = id;
          lowest = score;
        }
      }
      if (victim == null) return false;
      this.evict(victim);
    }
    this.leases.set(key, { texture, bytes, until, priorityUntil, rank });
    this.idleBytes += bytes;
    this.counters.retainedPeak = Math.max(this.counters.retainedPeak, this.idleBytes);
    clearTimeout(this.expiry);
    this.sweep();
    return true;
  }
  reclaim(key) {
    const item = this.leases.get(key);
    if (!item) return;
    if (item.until <= this.now()) {
      this.evict(key, true);
      return;
    }
    this.leases.delete(key);
    this.idleBytes -= item.bytes;
    this.counters.retainedHits++;
    this.counters.retainedBytes += item.bytes;
    return item.texture;
  }
  /** 以目前实测成本和队列估计可见前需要的准备窗口。单位为毫秒。 */
  lead(bytes, kind = "egret") {
    const t = this.fixed[kind] + (bytes + Math.min(this.pending, this.decodeLimit)) / this.rate[kind];
    const latency = bytes > 0 && kind === "egret" && this.conservative ? Math.max(this.frame, this.cadence) * 4 : 0;
    return clamp(t + latency + this.frame * (2 + this.pressure), this.frame * 2, this.frame * (this.conservative ? 12 : 18));
  }
  // 大图在当前设备上已超过一帧才尝试二分。固定成本过高时整页原子上传更划算。
  splitBound(bytes) {
    const predicted = bytes / this.rate.egret;
    return this.conservative && bytes >= this.decodeLimit / 3 && this.fixed.egret < this.frame * 0.32 && predicted > this.frame * 0.9 && predicted > this.fixed.egret * 3 && bytes <= this.available;
  }
  get grace() {
    return Math.min(450, this.cadence * (this.conservative ? 6 : 9) + this.pending / this.rate.egret * 2);
  }
  get residentLimit() {
    const s = this.renderer.domElement;
    return this.conservative ? this.maxResident : clamp((s?.width || 0) * (s?.height || 0) * 32, 128 * MiB, this.maxResident);
  }
  // 加载图片时给同帧稍后才结束转码的材质保留小块空间。
  get available() {
    return this.residentLimit - this.resident - Math.min(6 * MiB, this.residentLimit * 0.1);
  }
  note(event) {
    this.counters[event]++;
    if (event === "hits" || event === "evicted" || event === "expired")
      this.reuse = 0.92 * this.reuse + (event === "hits" ? 0.08 : 0);
  }
  /** 只抑制无绑定提示、成本高且近期复用低的猜测。已显示内容始终允许按需初始化。 */
  worthPreparing(bytes, priority) {
    if (priority >= 3 || !this.conservative) return true;
    if ((this.reuse < 0.32 || this.fixed.egret > this.frame * 0.16) && (bytes > this.residentLimit * 0.1 || this.pending > this.residentLimit * 0.25)) {
      this.counters.skipped++;
      return false;
    }
    return true;
  }
  /** 切到后台时不会再有 rAF。放弃未交付的预传，让资源加载器继续正常完成。 */
  suspend() {
    this.raster?.close();
    clearTimeout(this.expiry);
    for (const key of this.leases.keys()) this.evict(key);
    if (this.raf != null) this.cancel(this.raf);
    this.raf = void 0;
    for (const j of this.queue.values()) this.finish(j, false);
  }
  /** 解码完成即归还并发名额。副本等待上传期间，字节仍计入同一在途上限。 */
  retainDecoded(bytes, ready, image) {
    this.staged += bytes;
    const release = () => {
      this.staged -= bytes;
      image.close();
      this.drain();
    };
    void ready.then(release, release);
  }
  /** 已下载而等待解码的压缩数据也要限流，拒绝后由原加载路径处理。 */
  hold(bytes) {
    if (this.invalid || bytes < 0 || bytes + this.buffered > this.decodeLimit) {
      this.counters.declined++;
      return;
    }
    this.buffered += bytes;
    this.counters.bufferPeak = Math.max(this.counters.bufferPeak, this.buffered);
    let live = true;
    return () => {
      if (live) {
        live = false;
        this.buffered -= bytes;
      }
    };
  }
  reserve(bytes) {
    if (this.invalid || bytes <= 0 || bytes + this.resident > this.residentLimit) {
      this.counters.declined++;
      return false;
    }
    this.resident += bytes;
    this.counters.residentPeak = Math.max(this.resident, this.counters.residentPeak);
    return true;
  }
  release(bytes) {
    this.resident = Math.max(0, this.resident - bytes);
  }
  /** 解码与上传各自限流。传入的异步操作只在取得额度后才启动。 */
  decode(bytes, priority, run, key) {
    if (this.invalid || !Number.isFinite(bytes) || bytes < 1 || bytes > (priority >= 8 ? this.foregroundLimit : this.decodeLimit)) {
      this.counters.declined++;
      return Promise.reject(new RangeError("\u7EB9\u7406\u89E3\u7801\u8D85\u51FA\u63D0\u524D\u51C6\u5907\u9884\u7B97"));
    }
    return new Promise((resolve, reject) => {
      const job = { key, bytes, priority, created: this.now(), abort: () => reject(new Error("\u7EB9\u7406\u8C03\u5EA6\u5DF2\u505C\u6B62")), start: () => {
        this.active++;
        this.decoding += bytes;
        this.counters.decodePeak = Math.max(this.counters.decodePeak, this.active);
        this.counters.decodeBytesPeak = Math.max(this.counters.decodeBytesPeak, this.decoding + this.staged);
        Promise.resolve().then(() => run(job.priority)).then((v) => {
          this.counters.decoded++;
          resolve(v);
        }, reject).finally(() => {
          this.decoding -= bytes;
          this.active--;
          this.drain();
        });
      } };
      this.decodes.push(job);
      this.drain();
    });
  }
  drain() {
    if (this.decodes.length && this.raster && !this.raster.owner && this.decodes[0].bytes + this.staged > this.decodeLimit)
      this.raster.yieldIfIdle();
    while (!this.invalid && this.decodes.length && this.active < this.parallel) {
      const d = this.pick(this.decodes, 6);
      if (this.decoding + this.staged + d.bytes > Math.max(this.decodeLimit, d.bytes)) break;
      this.decodes.splice(this.decodes.indexOf(d), 1);
      d.start();
    }
  }
  pick(jobs, framesPerLevel = 2) {
    let best, score = -Infinity;
    const now = this.now();
    for (const j of jobs) {
      const urgency = j.deadline == null ? 0 : clamp(3 - (j.deadline - now) / this.frame, 0, 4);
      const value = j.priority + urgency + (now - j.created) / (this.frame * framesPerLevel);
      if (value > score) {
        score = value;
        best = j;
      }
    }
    return best;
  }
  promote(key, priority) {
    for (const d of this.decodes) if (d.key === key && priority > d.priority) {
      this.counters.promoted++;
      d.priority = priority;
      if (this.raster?.mount && !this.raster.owner) this.raster.yieldIfIdle();
    }
    const j = this.queue.get(key);
    if (j && priority > j.priority) {
      this.counters.promoted++;
      j.priority = priority;
    }
  }
  enqueue(work) {
    const old = this.queue.get(work.key);
    if (old) {
      this.counters.joined++;
      this.promote(work.key, work.priority);
      if (work.deadline != null) old.deadline = Math.min(old.deadline ?? Infinity, work.deadline);
      return old.done;
    }
    if (this.invalid || globalThis.document?.hidden || !Number.isFinite(work.bytes) || work.bytes <= 0) {
      work.discard?.();
      return Promise.resolve(false);
    }
    let settle;
    const done = new Promise((resolve) => settle = resolve);
    const now = this.now();
    if (!this.queue.size) this.bank = 0;
    this.queue.set(work.key, { ...work, created: now, progress: now, left: work.bytes, done, settle });
    this.pending += work.bytes;
    this.counters.queued++;
    this.counters.pendingPeak = Math.max(this.counters.pendingPeak, this.pending);
    this.counters.queuePeak = Math.max(this.counters.queuePeak, this.queue.size);
    this.wake();
    return done;
  }
  wake() {
    if (this.raf == null && this.queue.size && !this.invalid) this.raf = this.schedule(this.pump);
  }
  finish(j, ok) {
    if (!this.queue.delete(j.key)) return;
    this.pending -= j.left;
    if (!ok) {
      this.counters.cancelled++;
      j.discard?.();
    } else this.counters[j.kind]++;
    j.settle(ok);
  }
  drop(key) {
    const j = this.queue.get(key);
    if (j) this.finish(j, false);
  }
  cancelDecode(key) {
    for (let i = this.decodes.length - 1; i >= 0; i--) {
      if (this.decodes[i].key !== key) continue;
      this.decodes.splice(i, 1)[0].abort();
    }
    this.drain();
  }
  execute(j, allowance) {
    if (!j.valid()) {
      this.finish(j, false);
      return 0;
    }
    const start = this.now();
    try {
      const n = j.step(allowance);
      if (!(n > 0 && n <= j.left)) throw Error("\u4E0A\u4F20\u6B65\u957F\u65E0\u6548");
      const elapsed = this.now() - start;
      this.record(j.kind, n, elapsed, true);
      j.progress = this.now();
      this.pending -= n;
      j.left -= n;
      if (!j.left) {
        if (j.deadline != null && j.progress > j.deadline) this.counters.late++;
        this.finish(j, true);
      } else this.counters.chunks++;
      return n;
    } catch {
      this.counters.failed++;
      this.finish(j, false);
      return 0;
    }
  }
  record(kind, n, ms, background = false) {
    this.counters.bytes += n;
    this.counters.largestMs = Math.max(ms, this.counters.largestMs);
    if (!background || ms <= 0.04 || n < 65536) return;
    const transfer = n / this.rate[kind];
    if (transfer < this.frame * 0.18) {
      const overhead = clamp(ms - transfer, 0, this.frame * 0.8);
      this.fixed[kind] += (overhead - this.fixed[kind]) * (overhead > this.fixed[kind] ? 0.55 : 0.18);
    }
    const variable = ms - this.fixed[kind];
    if (variable > 0.1 && n >= 131072)
      this.rate[kind] = 0.8 * this.rate[kind] + 0.2 * clamp(n / variable, 0.25 * MiB, 8 * MiB);
  }
  /** 首次可见不能留空。只完成尚未上传的部分，并扣减下一次预传额度。 */
  demand(key) {
    const j = this.queue.get(key);
    if (!j) return;
    this.counters.urgent++;
    const start = this.now();
    this.counters.syncBytes += this.execute(j, j.left);
    this.counters.syncMs += this.now() - start;
    this.debt = Math.min(this.frame, this.debt + this.now() - start);
    if (this.queue.has(key)) this.finish(j, false);
  }
  immediate(kind, bytes, run) {
    const start = this.now();
    run();
    const cost = this.now() - start;
    this.counters.syncBytes += bytes;
    this.counters.syncMs += cost;
    this.counters.lazy++;
    this.debt = Math.min(this.frame, this.debt + cost);
    this.record(kind, bytes, cost);
  }
  rendered(ms, hz) {
    if (hz >= 15 && hz <= 240) this.frame = 1e3 / hz;
    this.renderCost = 0.82 * this.renderCost + 0.18 * Math.min(ms, 2 * this.frame);
  }
  ready(texture) {
    return this.versions.get(texture) === texture.version || uploaded(this.renderer, texture);
  }
  remember(texture) {
    const versions2 = this.versions;
    if (!versions2.has(texture)) {
      const clear = () => {
        versions2.delete(texture);
        texture.removeEventListener("dispose", clear);
      };
      texture.addEventListener("dispose", clear);
    }
    versions2.set(texture, texture.version);
  }
  /** 仅在视图绑定后看实际可提交的材质。绘制前重新检查图层、可见性及换材质。 */
  scene(root, valid, camera) {
    const waiting = /* @__PURE__ */ new Map();
    const frustum = new T2.Frustum(), matrix = new T2.Matrix4();
    if (camera) {
      root.updateMatrixWorld();
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    const matches = (o) => {
      if (camera && !camera.layers.test(o.layers)) return false;
      if (camera && o.frustumCulled && o.isMesh && !frustum.intersectsObject(o)) return false;
      for (let n = o; n; n = n.parent) {
        if (!n.visible) return false;
        if (n === root) return true;
      }
      return false;
    };
    const visit = (value, live) => {
      if (!value?.isTexture || !value.version || value.isVideoTexture || value.isRenderTargetTexture || value.isExternalTexture || value.isCanvasTexture || value.isDepthTexture || value.isCubeTexture || value.isData3DTexture || value.isDataArrayTexture) return;
      const image = value.image;
      if (!image?.width || !image.height || image.complete === false || image.tagName === "CANVAS" || this.ready(value) || textureBytes(value) < 65536) return;
      const refs = waiting.get(value);
      if (refs) refs.push(live);
      else waiting.set(value, [live]);
    };
    if (valid()) root.traverseVisible((o) => {
      if (!o.material || !matches(o) || o.geometry?.drawRange?.count === 0 || o.count === 0) return;
      const add = (m, attached) => {
        if (!m?.visible) return;
        const active = () => m.visible && attached() && matches(o);
        for (const key of Object.keys(m)) {
          const t = m[key];
          if (t?.isTexture && /^(map|.*Map|matcap)$/.test(key)) visit(t, () => m[key] === t && active());
        }
        for (const key of Object.keys(m.uniforms ?? {})) {
          const t = m.uniforms[key]?.value;
          if (t?.isTexture) visit(t, () => m.uniforms[key]?.value === t && active());
        }
      };
      if (Array.isArray(o.material)) {
        for (const g of o.geometry?.groups ?? []) {
          const m = o.material[g.materialIndex], range = o.geometry.drawRange;
          if (g.count && g.start < range.start + range.count && g.start + g.count > range.start)
            add(m, () => o.material[g.materialIndex] === m);
        }
      } else {
        const m = root.overrideMaterial ?? o.material;
        add(m, () => (root.overrideMaterial ?? o.material) === m);
      }
    });
    for (const [t, refs] of waiting) {
      void this.material(t, () => valid() && refs.some((test) => test()), true).then(() => waiting.delete(t));
    }
    return () => {
      for (const [t, refs] of waiting) if (valid() && refs.some((test) => test())) this.demand(t);
      waiting.clear();
    };
  }
  material(texture, valid = () => true, visible = false) {
    if (!visible || !valid()) return Promise.resolve(false);
    const prev = this.preparing.get(texture);
    if (prev) {
      if (prev.version === texture.version) {
        this.counters.joined++;
        prev.owners.add(valid);
        this.promote(texture, 8);
        return prev.done;
      }
      this.drop(texture);
    }
    const t = texture;
    if (!valid() || this.invalid || !texture.version || t.isVideoTexture || t.isRenderTargetTexture || t.isExternalTexture) return Promise.resolve(false);
    if (this.ready(texture)) return Promise.resolve(true);
    const bytes = textureBytes(texture);
    if (!this.fits(bytes)) {
      this.note("declined");
      return Promise.resolve(false);
    }
    if (!this.reserve(bytes)) return Promise.resolve(false);
    const version = texture.version, owners2 = /* @__PURE__ */ new Set([valid]);
    const dispose = () => this.drop(texture);
    texture.addEventListener("dispose", dispose);
    const task = this.enqueue({
      key: texture,
      bytes,
      kind: "three",
      priority: 8,
      deadline: this.now() + this.lead(bytes, "three"),
      bound: visible && this.conservative && bytes > this.decodeLimit / 8,
      valid: () => {
        if (version === texture.version) {
          for (const live of owners2) if (live()) return true;
        }
        return false;
      },
      step: () => {
        if (!this.ready(texture)) {
          this.renderer.initTexture(texture);
          this.remember(texture);
        }
        return bytes;
      }
    }).finally(() => {
      texture.removeEventListener("dispose", dispose);
      if (this.preparing.get(texture)?.done === task) this.preparing.delete(texture);
      this.release(bytes);
    });
    this.preparing.set(texture, { done: task, owners: owners2, version });
    return task;
  }
  dispose() {
    this.invalid = true;
    this.suspend();
    for (const d of this.decodes.splice(0)) d.abort();
  }
};
function textureBytes(t) {
  const image = t.image;
  const mips = t.mipmaps ?? [];
  const chain = mips.reduce((sum, m) => sum + (m.data?.byteLength ?? 0), 0);
  return chain || Math.ceil((image?.data?.byteLength || image?.width * image?.height * 4 || 0) * (t.generateMipmaps ? 4 / 3 : 1));
}

// src/core/output.ts
import * as T3 from "three";
var LinearPass = class {
  constructor(r) {
    this.r = r;
    this.origin = new T3.Vector2();
    this.color = new T3.Color();
    this.camera = new T3.Camera();
    this.quad = new T3.Mesh(new T3.PlaneGeometry(2, 2), new T3.ShaderMaterial({
      uniforms: { image: { value: null }, origin: { value: this.origin } },
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: `
      uniform sampler2D image;
      uniform vec2 origin;
      void main(){
        vec4 c=texelFetch(image,ivec2(gl_FragCoord.xy-origin),0);
        if(c.a>0.){
          vec3 rgb=c.rgb/c.a;
          c.rgb=mix(1.055*pow(rgb,vec3(1./2.4))-.055,rgb*12.92,lessThanEqual(rgb,vec3(.0031308)))*c.a;
        }
        gl_FragColor=c;
      }`,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      stencilFunc: T3.EqualStencilFunc
    }));
    this.rejected = false;
    this.used = false;
    this.drawnAt = 0;
    this.requested = 0;
    this.projection = new T3.Matrix4();
    this.world = new T3.Matrix4();
    this.reused = 0;
    this.passes = 0;
    this.fallbacks = 0;
    this.quad.frustumCulled = false;
    const gl = r.getContext();
    this.limit = Math.min(r.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    const counts = (format) => Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? []);
    const depth = counts(gl.DEPTH24_STENCIL8);
    this.supported = counts(gl.SRGB8_ALPHA8).filter((n) => n > 1 && depth.includes(n)).sort((a, b) => b - a);
  }
  get stats() {
    const t = this.target;
    return { passes: this.passes, reused: this.reused, fallbacks: this.fallbacks, width: t?.width ?? 0, height: t?.height ?? 0, samples: t?.samples ?? 0 };
  }
  release() {
    this.lastScene = void 0;
    this.quad.material.uniforms.image.value = null;
    this.target?.dispose();
    this.target = void 0;
  }
  acquire(w, h, requested) {
    const r = this.r, gl = r.getContext();
    const pixels = 128 * 1024 * 1024 / 8;
    if (this.rejected || w > this.limit || h > this.limit || w * h > pixels) return;
    let t = this.target;
    if (t && t.width >= w && t.height >= h && requested === this.requested) return t;
    const width = Math.min(this.limit, Math.max(w, t?.width ?? 0));
    const height = Math.min(this.limit, Math.max(h, t?.height ?? 0));
    if (width * height <= pixels && width * height <= r.domElement.width * r.domElement.height) {
      w = width;
      h = height;
    }
    this.release();
    this.requested = requested;
    const preferred = this.supported.find((n) => n <= requested) ?? (requested > 1 ? this.supported[this.supported.length - 1] : 0);
    let samples = this.supported.find((n) => n <= preferred && w * h * (1 + n) <= pixels) ?? 0;
    for (; ; ) {
      t = new T3.WebGLRenderTarget(w, h, {
        colorSpace: T3.SRGBColorSpace,
        samples,
        stencilBuffer: true,
        resolveDepthBuffer: false,
        resolveStencilBuffer: false,
        generateMipmaps: false,
        minFilter: T3.NearestFilter,
        magFilter: T3.NearestFilter
      });
      let ready = false;
      try {
        r.setRenderTarget(t);
        ready = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      } catch {
      } finally {
        r.setRenderTarget(null);
      }
      if (ready) return this.target = t;
      t.dispose();
      if (!samples || gl.isContextLost()) {
        this.rejected = true;
        return;
      }
      this.supported = [];
      samples = 0;
    }
  }
  /** 预热必须和正式绘制使用相同的 RT 程序变体。首次只建 1×1，不额外持有全屏附件。 */
  prepare(samples) {
    return this.target ?? this.acquire(1, 1, samples);
  }
  prepareComposite(live, period, conservative) {
    return this.compositeReady ??= compileView(this.r, this.quad, this.camera, void 0, live, period, conservative).catch((error) => {
      this.compositeReady = void 0;
      throw error;
    });
  }
  draw(scene, camera, level, x, y, width, height, left, bottom, w, h, version, now = 0, interval = 0, samples = 4) {
    const r = this.r, t = this.acquire(w, h, samples);
    if (!t) {
      this.fallbacks++;
      return false;
    }
    this.used = true;
    const reuse = interval > 0 && version !== void 0 && this.lastScene === scene && this.version === version && now >= this.drawnAt && now - this.drawnAt < interval && this.projection.equals(camera.projectionMatrix) && this.world.equals(camera.matrixWorld) && t.viewport.x === x - left && t.viewport.y === y - bottom && t.viewport.z === width && t.viewport.w === height && t.scissor.z === w && t.scissor.w === h && this.origin.x === left && this.origin.y === bottom;
    if (reuse) this.reused++;
    else {
      this.lastScene = void 0;
      t.viewport.set(x - left, y - bottom, width, height);
      t.scissor.set(0, 0, w, h);
      t.scissorTest = true;
      const alpha = r.getClearAlpha();
      r.getClearColor(this.color);
      try {
        r.setRenderTarget(t);
        r.setClearColor(0, 0);
        r.clear(true, true, true);
        r.render(scene, camera);
      } finally {
        r.setRenderTarget(null);
        r.setClearColor(this.color, alpha);
      }
      if (version !== void 0) {
        this.projection.copy(camera.projectionMatrix);
        this.world.copy(camera.matrixWorld);
        this.version = version;
        this.lastScene = scene;
        this.drawnAt = now;
      }
    }
    this.origin.set(left, bottom);
    const material = this.quad.material;
    material.uniforms.image.value = t.texture;
    material.stencilWrite = level > 0;
    material.stencilRef = level;
    r.render(this.quad, this.camera);
    this.passes++;
    return true;
  }
  endFrame() {
    if (!this.used && this.target) this.release();
    this.used = false;
  }
  dispose() {
    this.release();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
};

// src/core/pipeline.ts
function createRenderer(options) {
  const canvas = options.canvas ?? document.createElement("canvas");
  const attributes = {
    alpha: options.alpha ?? false,
    antialias: false,
    depth: true,
    stencil: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance"
  };
  const context = canvas.getContext("webgl2", attributes);
  if (!context) throw Error("\u65E0\u6CD5\u521B\u5EFA WebGL2 \u4E3B\u753B\u5E03");
  return new T4.WebGLRenderer({ canvas, context, ...attributes });
}
var RenderPipeline = class {
  constructor(options = {}) {
    this.options = options;
    // 注册变化时替换数组。每一帧的采样和绘制共享一个快照，无需逐帧复制。
    this.layers = [];
    this.pending = /* @__PURE__ */ new Set();
    this.lost = false;
    this.disposed = false;
    this.drawing = false;
    this.frameSamples = 0;
    this.frames = 0;
    this.time = 0;
    this.viewport = new T4.Vector4();
    this.scissor = new T4.Vector4();
    this.full = { x: 0, y: 0, width: 0, height: 0 };
    this.onVisibility = () => {
      if (document.hidden) this.queue.suspend();
    };
    this.onLost = (event) => {
      event.preventDefault();
      this.lost = true;
      this.cancelPreparation();
      this.pass?.dispose();
      this.pass = void 0;
      this.queue.dispose();
      this.notifyLayers("lost");
    };
    this.onRestored = () => {
      if (!this.lost || this.disposed) return;
      this.renderer.setClearAlpha?.(this.renderer.getClearAlpha());
      this.queue = new TextureUploads(this.renderer, this.uploadOptions);
      this.lost = false;
      this.notifyLayers("restored");
    };
    this.stepTime = 0;
    if (options.renderer && options.canvas) throw Error("renderer \u4E0E canvas \u53EA\u80FD\u63D0\u4F9B\u4E00\u4E2A");
    this.samples = options.samples ?? 4;
    if (!Number.isInteger(this.samples) || this.samples < 0) throw RangeError("samples \u5FC5\u987B\u4E3A\u975E\u8D1F\u6574\u6570");
    this.ownRenderer = !options.renderer;
    const r = this.renderer = options.renderer ?? createRenderer(options);
    const gl = r.getContext();
    const attrs = gl.getContextAttributes();
    if (!r.capabilities.isWebGL2 || !attrs || attrs.antialias || gl.isContextLost?.()) {
      if (this.ownRenderer) r.dispose();
      throw Error("RenderPipeline \u9700\u8981\u53EF\u7528\u7684 WebGL2 \u4E14\u4E3B\u753B\u5E03 antialias: false");
    }
    this.uploadOptions = { memoryGB: globalThis.navigator?.deviceMemory, ...options.uploads };
    this.queue = new TextureUploads(r, this.uploadOptions);
    r.domElement.addEventListener("webglcontextlost", this.onLost);
    r.domElement.addEventListener("webglcontextrestored", this.onRestored);
    globalThis.document?.addEventListener("visibilitychange", this.onVisibility);
  }
  get uploads() {
    return this.queue;
  }
  get suspended() {
    return this.lost || this.disposed;
  }
  get stats() {
    return { frames: this.frames, suspended: this.suspended, linearPass: this.pass?.stats };
  }
  cancelPreparation() {
    for (const cancel of this.pending) cancel(new Error("\u9884\u70ED\u671F\u95F4\u6E32\u67D3\u4E0A\u4E0B\u6587\u5DF2\u5931\u6548"));
    this.pending.clear();
  }
  notifyLayers(event) {
    const errors = [];
    for (const entry of this.layers) if (entry.active && !this.disposed) {
      try {
        entry.layer[event]?.();
      } catch (error) {
        errors.push(error);
      }
    }
    if (!this.disposed) try {
      if (event === "lost") this.options.onLost?.();
      else this.options.onRestore?.();
    } catch (error) {
      errors.push(error);
    }
    if (errors.length) throw new AggregateError(errors, "\u56FE\u5C42\u4E0A\u4E0B\u6587\u56DE\u8C03\u5931\u8D25 " + event);
  }
  addLayer(layer) {
    if (this.disposed) throw Error("RenderPipeline \u5DF2\u91CA\u653E");
    if (this.layers.some((entry2) => entry2.layer === layer)) throw Error("\u91CD\u590D\u6302\u8F7D\u56FE\u5C42");
    const entry = { layer, active: true };
    this.layers = [...this.layers, entry];
    return () => {
      if (!entry.active) return;
      entry.active = false;
      this.layers = this.layers.filter((current) => current !== entry);
    };
  }
  /** Promise 成功后，当前上下文的材质已完成编译。预热不改变正在显示的帧。 */
  async prepareView(scene, camera, linear = true, extra) {
    const r = this.renderer, q = this.queue;
    if (this.suspended) throw Error("\u6E32\u67D3\u4E0A\u4E0B\u6587\u4E0D\u53EF\u7528");
    if (r.getRenderTarget()) throw Error("\u8BF7\u5728\u79BB\u5C4F\u7ED8\u5236\u7ED3\u675F\u540E\u9884\u70ED\u89C6\u56FE");
    const live = () => !this.suspended && q === this.queue;
    const old = r.outputColorSpace, period = q.stats.period;
    let done;
    try {
      if (old !== T4.SRGBColorSpace) r.outputColorSpace = T4.SRGBColorSpace;
      if (linear) {
        const target = (this.pass ??= new LinearPass(r)).prepare(this.samples);
        if (target) r.setRenderTarget(target);
      }
      done = compileView(r, scene, camera, extra, live, period, q.conservative);
      if (r.getRenderTarget()) {
        r.setRenderTarget(null);
        done = Promise.all([done, this.pass.prepareComposite(live, period, q.conservative)]);
      }
    } finally {
      if (r.getRenderTarget()) r.setRenderTarget(null);
      if (old !== r.outputColorSpace) r.outputColorSpace = old;
    }
    let cancel;
    const cancelled = new Promise((_, reject) => {
      cancel = reject;
    });
    this.pending.add(cancel);
    try {
      await Promise.race([done, cancelled]);
    } finally {
      this.pending.delete(cancel);
    }
    if (!live()) throw Error("\u9884\u70ED\u671F\u95F4\u6E32\u67D3\u4E0A\u4E0B\u6587\u5DF2\u5931\u6548");
  }
  /** 用宿主时钟提交一帧，可选的全屏场景先于挂载的图层绘制。 */
  render(scene, camera, frameRate = 60) {
    this.submit(scene, camera, frameRate);
  }
  /** dt 单位为秒，只决定传给图层的时间，实际 GPU 调度仍测量真实耗时。 */
  step(dt, scene, camera, frameRate = 60) {
    if (!Number.isFinite(dt) || dt < 0) throw RangeError("dt \u5FC5\u987B\u4E3A\u975E\u8D1F\u6709\u9650\u79D2\u6570");
    this.submit(scene, camera, frameRate, dt);
  }
  submit(scene, camera, frameRate, dt) {
    if (!!scene !== !!camera) throw Error("\u8BF7\u540C\u65F6\u63D0\u4F9B\u573A\u666F\u548C\u76F8\u673A");
    if (this.disposed) throw Error("RenderPipeline \u5DF2\u91CA\u653E");
    if (this.lost) return;
    const r = this.renderer, { width, height } = r.domElement;
    if (!width || !height) return;
    if (this.drawing || r.getRenderTarget()) throw Error("\u4E3B\u5E27\u4E0D\u53EF\u5D4C\u5957\u6216\u5728\u79BB\u5C4F\u76EE\u6807\u4E0A\u542F\u52A8");
    const auto = r.autoClear, space = r.outputColorSpace, test = r.getScissorTest();
    r.getViewport(this.viewport);
    r.getScissor(this.scissor);
    const start = performance.now();
    this.time = dt === void 0 ? start / 1e3 : this.stepTime += dt;
    this.drawing = true;
    try {
      const layers = this.layers;
      let samples = scene ? this.samples : 0;
      for (const entry of layers) if (entry.active) samples = Math.max(samples, entry.layer.samples?.() ?? this.samples);
      if (this.suspended) return;
      this.frameSamples = Math.min(samples, this.samples);
      this.full.width = width;
      this.full.height = height;
      r.autoClear = false;
      if (space !== T4.SRGBColorSpace) r.outputColorSpace = T4.SRGBColorSpace;
      const ratio = r.getPixelRatio();
      r.setViewport(0, 0, width / ratio, height / ratio);
      r.setScissorTest(false);
      r.clear(true, true, true);
      if (scene && camera) this.drawView({ scene, camera }, this.full);
      for (const entry of layers) if (entry.active) entry.layer.draw(this, this.time);
      this.frames++;
    } finally {
      this.drawing = false;
      this.pass?.endFrame();
      r.autoClear = auto;
      if (space !== r.outputColorSpace) r.outputColorSpace = space;
      r.setViewport(this.viewport);
      r.setScissor(this.scissor);
      r.setScissorTest(test);
      this.queue.rendered(performance.now() - start, frameRate);
    }
  }
  /** 图层内穿插提交。视口、裁剪均用左上角原点的实际像素。 */
  drawView(view, rect, clip = rect, level = 0, version, interval = 0) {
    if (!this.drawing) throw Error("\u8BF7\u5728\u56FE\u5C42 draw \u5185\u63D0\u4EA4\u89C6\u56FE");
    const r = this.renderer, { width: w, height: h } = this.full, ratio = r.getPixelRatio();
    const { x, y, width, height } = rect, bottom = h - y - height, scissorY = h - clip.y - clip.height;
    r.setViewport(x / ratio, bottom / ratio, width / ratio, height / ratio);
    r.setScissor(clip.x / ratio, scissorY / ratio, clip.width / ratio, clip.height / ratio);
    r.setScissorTest(true);
    try {
      if (view.linear !== false) {
        const pass = this.pass ??= new LinearPass(r);
        if (pass.draw(
          view.scene,
          view.camera,
          level,
          x,
          bottom,
          width,
          height,
          clip.x,
          scissorY,
          clip.width,
          clip.height,
          version,
          this.time,
          interval,
          this.frameSamples
        )) return;
      }
      r.clearDepth();
      if (level) drawMasked(r, view, level);
      else r.render(view.scene, view.camera);
    } finally {
      r.setScissorTest(false);
      r.setViewport(0, 0, w / ratio, h / ratio);
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelPreparation();
    const r = this.renderer;
    r.domElement.removeEventListener("webglcontextlost", this.onLost);
    r.domElement.removeEventListener("webglcontextrestored", this.onRestored);
    globalThis.document?.removeEventListener("visibilitychange", this.onVisibility);
    let failure;
    const cleanup = (fn) => {
      try {
        fn();
      } catch (error) {
        failure ??= error;
      }
    };
    const layers = this.layers;
    this.layers = [];
    for (const entry of layers) entry.active = false;
    for (const { layer } of layers) cleanup(() => layer.dispose?.());
    cleanup(() => this.pass?.dispose());
    this.pass = void 0;
    cleanup(() => this.queue.dispose());
    if (this.ownRenderer) cleanup(() => r.dispose());
    if (failure) throw failure;
  }
};
function drawMasked(r, view, level) {
  const undo = [];
  try {
    view.scene.traverseVisible((obj) => {
      const mat = obj.material;
      if (!mat) return;
      for (const material of Array.isArray(mat) ? mat : [mat]) {
        if (material.stencilWrite) continue;
        const { stencilRef, stencilFunc } = material;
        undo.push(() => Object.assign(material, { stencilWrite: false, stencilRef, stencilFunc }));
        material.stencilWrite = true;
        material.stencilRef = level;
        material.stencilFunc = T4.EqualStencilFunc;
      }
    });
    r.render(view.scene, view.camera);
  } finally {
    for (const restore of undo) restore();
  }
}

// src/core/model.ts
import * as T5 from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
var owners = /* @__PURE__ */ new WeakMap();
function textures(material, resources) {
  const add = (v) => {
    if (v?.isTexture && !v.isRenderTargetTexture) resources.add(v);
  };
  for (const value of Object.values(material)) add(value);
  const uniforms = material.uniforms;
  if (uniforms) for (const { value } of Object.values(uniforms)) {
    if (Array.isArray(value)) value.forEach(add);
    else add(value);
  }
}
function cloneMaterial(mat) {
  const copy = mat.clone();
  if (mat.isShaderMaterial) {
    const uniforms = copy.uniforms;
    for (const [key, { value }] of Object.entries(mat.uniforms)) {
      if (value?.isTexture) uniforms[key].value = value;
      else if (Array.isArray(value)) value.forEach((v, i) => {
        if (v?.isTexture) uniforms[key].value[i] = v;
      });
    }
  }
  return copy;
}
var ModelAsset = class {
  constructor(source) {
    this.resources = /* @__PURE__ */ new Set();
    this.instances = 0;
    this.skinned = false;
    this.template = source.scene;
    this.animations = source.animations ?? source.scene.animations;
    source.scene.traverse((o) => {
      const mesh = o;
      if (mesh.isSkinnedMesh) {
        this.skinned = true;
        this.resources.add(mesh.skeleton);
        for (const bone of mesh.skeleton.bones) {
          let parent = bone;
          while (parent && parent !== source.scene) parent = parent.parent;
          if (!parent) throw Error("\u6A21\u578B\u6839\u8282\u70B9\u5FC5\u987B\u5305\u542B\u6240\u6709\u7ED1\u5B9A\u9AA8\u9ABC");
        }
      }
      if (mesh.geometry) this.resources.add(mesh.geometry);
      if (!mesh.material) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (this.resources.has(mat)) continue;
        this.resources.add(mat);
        textures(mat, this.resources);
      }
    });
    for (const r of this.resources) owners.set(r, (owners.get(r) ?? 0) + 1);
  }
  get refCount() {
    return this.instances + Number(!!this.template);
  }
  instantiate(options = {}) {
    const scene = this.template;
    if (!scene) throw Error("\u6A21\u578B\u8D44\u4EA7\u5DF2\u91CA\u653E");
    const root = this.skinned ? cloneSkeleton(scene) : scene.clone();
    const mixer = new T5.AnimationMixer(root);
    const local = /* @__PURE__ */ new Set();
    const copies = options.cloneMaterials ? /* @__PURE__ */ new Map() : void 0;
    const copy = (mat) => {
      let result = copies.get(mat);
      if (!result) {
        result = cloneMaterial(mat);
        copies.set(mat, result);
        local.add(result);
      }
      return result;
    };
    if (this.skinned || copies) root.traverse((o) => {
      const mesh = o;
      if (mesh.isSkinnedMesh) local.add(mesh.skeleton);
      if (copies && mesh.material)
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
    });
    this.instances++;
    let disposed = false;
    return { root, mixer, animations: this.animations, dispose: () => {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      for (const r of local) r.dispose();
      local.clear();
      this.instances--;
      this.release();
    } };
  }
  /** 资源管理器卸载时释放资产引用。已创建的实例可继续播放，直到最后一个实例退出。 */
  dispose() {
    if (!this.template) return;
    this.template = void 0;
    this.release();
  }
  release() {
    if (this.refCount) return;
    for (const r of this.resources) {
      const count = owners.get(r);
      if (count > 1) owners.set(r, count - 1);
      else {
        owners.delete(r);
        r.dispose();
      }
    }
    this.resources.clear();
  }
};

// src/core/index.ts
function createCore(options = {}) {
  return new RenderPipeline(options);
}

export {
  __privateGet,
  __privateAdd,
  __privateSet,
  updateBuffer,
  textureHandle,
  uploaded,
  externalTexture,
  nearest,
  uploadRows,
  imageVersion,
  textureBytes,
  RenderPipeline,
  ModelAsset,
  createCore
};
