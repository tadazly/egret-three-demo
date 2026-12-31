/*!
Copyright (c) 2014-present, Egret Technology.
All rights reserved.
Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 * Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
 * Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
 * Neither the name of the Egret nor the
   names of its contributors may be used to endorse or promote products
   derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY EGRET AND CONTRIBUTORS "AS IS" AND ANY EXPRESS
OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES
OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL EGRET AND CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;LOSS OF USE, DATA,
OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE,
EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/
import {
  ModelAsset,
  RenderPipeline,
  __privateAdd,
  __privateGet,
  __privateSet,
  createCore,
  externalTexture,
  imageVersion,
  nearest,
  textureBytes,
  textureHandle,
  updateBuffer,
  uploadRows,
  uploaded
} from "./shared.js";

// src/egret/attach.ts
import * as T7 from "three";

// src/egret/canvas.ts
import * as T5 from "three";

// src/egret/assets.ts
import * as T2 from "three";

// src/egret/textures.ts
import * as T from "three";
var locators = /* @__PURE__ */ new WeakMap();
function pageTexture({ data: raw, format, encoding }, width, height) {
  if (!raw?.byteLength) return;
  const bytes2 = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw;
  if (!ArrayBuffer.isView(bytes2)) return;
  if (encoding) {
    const rgb = encoding === "rgb565", packed = encoding !== "rgba8";
    if (bytes2.byteLength !== width * height * (packed ? 2 : 4) || packed && bytes2.byteOffset % 2) return;
    const data2 = packed ? new Uint16Array(bytes2.buffer, bytes2.byteOffset, bytes2.byteLength / 2) : new Uint8Array(bytes2.buffer, bytes2.byteOffset, bytes2.byteLength);
    const type = rgb ? "UNSIGNED_SHORT_5_6_5" : packed ? T.UnsignedShort4444Type : T.UnsignedByteType;
    const t = new T.DataTexture(data2, width, height, rgb ? T.RGBFormat : T.RGBAFormat, type);
    if (rgb) t.internalFormat = "RGB565";
    return t;
  }
  const data = bytes2 instanceof Uint8Array ? bytes2 : new Uint8Array(bytes2.buffer, bytes2.byteOffset, bytes2.byteLength);
  return new T.CompressedTexture([{ data, width, height }], width, height, format);
}
function layout(w, h, page) {
  const { format, data } = page;
  if (page.encoding || !(data instanceof ArrayBuffer) || !Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) return;
  const blocks = Math.ceil(w / 4) * Math.ceil(h / 4), bytes2 = data.byteLength;
  switch (format) {
    case T.RGBA_ASTC_4x4_Format:
      return bytes2 === blocks * 16 && "WEBGL_compressed_texture_astc";
    case T.RGB_ETC2_Format:
    case T.RGBA_ETC2_EAC_Format:
      return bytes2 === blocks * (format === T.RGB_ETC2_Format ? 8 : 16) && "WEBGL_compressed_texture_etc";
    case T.RGBA_BPTC_Format:
      return !(w % 4 || h % 4) && bytes2 === blocks * 16 && "EXT_texture_compression_bptc";
    case T.RGB_S3TC_DXT1_Format:
    case T.RGBA_S3TC_DXT5_Format:
      return !(w % 4 || h % 4) && bytes2 === blocks * (format === T.RGB_S3TC_DXT1_Format ? 8 : 16) && "WEBGL_compressed_texture_s3tc";
  }
}
function watchDisposal(t, handle) {
  const disposed = () => {
    t.removeEventListener("dispose", disposed);
    handle.disposeFlag = true;
  };
  t.addEventListener("dispose", disposed);
}
function pageKey(provider, bitmap, source) {
  try {
    return provider.key?.(bitmap, source);
  } catch {
    return void 0;
  }
}
function discardPage(r, b, src, t, page, provider) {
  const ext = layout(src.width, src.height, page);
  if (!ext || !provider.reload || b.$deleteSource !== true || b.source !== src || b.width !== src.width || b.height !== src.height || !(Math.max(src.width, src.height) <= r.capabilities?.maxTextureSize) || !r.extensions?.has?.(ext) || !uploaded(r, t) || b.webGLTexture.loading || b.webGLTexture.disposeFlag || r.getContext().isContextLost() || t.mipmaps.length !== 1 || t.mipmaps[0].data.buffer !== page.data || t.format !== page.format) return false;
  const key = pageKey(provider, b, src);
  if (!key) return false;
  locators.set(b, { key, width: src.width, height: src.height, format: page.format, kind: b.format });
  b.source = null;
  t.mipmaps.length = 0;
  watchDisposal(t, b.webGLTexture);
  return true;
}
function subscribe(f, result) {
  result.then((src) => f.finish?.(src), () => f.finish?.());
}
function backoff(retries, owner) {
  const delay = Math.min(3e4, (retries.get(owner)?.delay ?? 500) * 2);
  retries.set(owner, { delay, after: performance.now() + delay });
}
var PageRecovery = class {
  constructor(e, provider) {
    this.e = e;
    this.provider = provider;
    this.flights = /* @__PURE__ */ new Map();
    this.retries = /* @__PURE__ */ new WeakMap();
    this.readErrors = /* @__PURE__ */ new WeakMap();
    this.suspended = false;
  }
  // 初次解码按源退避。换源可立即尝试，同一帧多个消费者不会反复调用异常解码器。
  read(source) {
    if (!this.provider) return;
    const retry = this.readErrors.get(source);
    if (retry && performance.now() < retry.after) return null;
    try {
      const page = this.provider.read(source);
      if (retry) this.readErrors.delete(source);
      return page;
    } catch {
      backoff(this.readErrors, source);
      return null;
    }
  }
  request(b) {
    const id = locators.get(b);
    if (this.suspended || !id || !this.provider?.reload || b.format !== id.kind || b.width !== id.width || b.height !== id.height) return;
    const current = this.flights.get(id.key);
    if (current?.clients.has(b)) return;
    const retry = this.retries.get(b);
    if (retry && performance.now() < retry.after) return;
    if (current) {
      current.clients.set(b, id);
      return;
    }
    const f = { clients: /* @__PURE__ */ new Map([[b, id]]), timer: setTimeout(() => f.finish?.(), 15e3) };
    this.flights.set(id.key, f);
    f.finish = (src) => {
      this.close(id.key, f);
      const changed = [];
      const page = src && this.read(src);
      const valid = page && layout(src.width, src.height, page);
      for (const [client, record] of f.clients) {
        if (locators.get(client) !== record) continue;
        if (client.webGLTexture || client.source || client.$source || client.format !== record.kind || client.width !== record.width || client.height !== record.height) {
          locators.delete(client);
          this.retries.delete(client);
          continue;
        }
        if (!valid || src.width !== record.width || src.height !== record.height || page.format !== record.format || pageKey(this.provider, client, src) !== record.key) {
          backoff(this.retries, client);
          continue;
        }
        this.retries.delete(client);
        client.source = src;
        changed.push(client);
      }
      f.clients.clear();
      for (const client of changed) this.e?.BitmapData?.$invalidate?.(client);
    };
    try {
      subscribe(f, this.provider.reload(id.key));
    } catch {
      f.finish?.();
    }
  }
  close(key, f) {
    clearTimeout(f.timer);
    f.finish = void 0;
    this.flights.delete(key);
  }
  cancel(b, forget = false) {
    const id = locators.get(b);
    if (!id) return;
    const f = this.flights.get(id.key);
    if (f?.clients.delete(b) && !f.clients.size) this.close(id.key, f);
    this.retries.delete(b);
    if (forget) locators.delete(b);
  }
  suspend() {
    this.suspended = true;
    for (const [key, f] of this.flights) {
      this.close(key, f);
      f.clients.clear();
    }
    this.retries = /* @__PURE__ */ new WeakMap();
    this.readErrors = /* @__PURE__ */ new WeakMap();
  }
  restore() {
    this.suspended = false;
  }
};

// src/egret/assets.ts
var maxIdleLabelBytes = 4 * 1024 * 1024;
var maxSingleLabelBytes = 256 * 1024;
var idleLabelFrames = 2700;
function needsCanvasTextBypass() {
  const nav = globalThis.navigator, ua = nav?.userAgent;
  if (!ua || !ua.includes("AppleWebKit/")) return false;
  if (/iPhone|iPad|iPod/.test(ua) || nav.platform === "MacIntel" && nav.maxTouchPoints > 1) return true;
  return ua.includes("Macintosh") && ua.includes("Safari/") && !/(?:Chrome|Chromium|Edg|OPR|Firefox)\//.test(ua);
}
function prepare(t, smooth = true) {
  t.flipY = false;
  t.generateMipmaps = false;
  t.magFilter = t.minFilter = smooth ? T2.LinearFilter : T2.NearestFilter;
  t.needsUpdate = true;
  return t;
}
var Assets = class {
  constructor(renderer, e, uploads, provider) {
    this.renderer = renderer;
    this.e = e;
    this.uploads = uploads;
    this.provider = provider;
    this.entries = /* @__PURE__ */ new Map();
    this.handles = /* @__PURE__ */ new Map();
    // 仅跟随已交付的纹理记录耗时，交接成功后仍可沿用，不延长对象寿命。
    this.uploadCosts = /* @__PURE__ */ new WeakMap();
    this.sequence = 0;
    // 仅计入已经越过普通回收期的系统字。每轮新入队的项都比队中旧项更新。
    this.idleLabels = /* @__PURE__ */ new Map();
    this.bypassCanvasTextCache = needsCanvasTextBypass();
    this.idleLabelBytes = 0;
    this.nextLabelExpiry = Infinity;
    this.prepared = /* @__PURE__ */ new Map();
    this.hints = /* @__PURE__ */ new WeakMap();
    this.bound = /* @__PURE__ */ new WeakSet();
    this.claims = /* @__PURE__ */ new Map();
    this.waiting = /* @__PURE__ */ new Map();
    this.gradient = (path) => {
      let item = this.entries.get(path);
      if (!item) {
        const radial = path.gradientType === "radial", w = 256, h = radial ? w : 1;
        const data = new Uint8Array(w * h * 4);
        const { ratios, colors, alphas } = path;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const pos = radial ? Math.hypot(2 * x - 255, 2 * y - 255) : x;
          let i = 0;
          while (i + 1 < ratios.length && pos > ratios[i + 1]) i++;
          const j = Math.min(i + 1, ratios.length - 1);
          const z = T2.MathUtils.clamp((pos - ratios[i]) / (ratios[j] - ratios[i] || 1), 0, 1);
          const alpha = T2.MathUtils.lerp(alphas[i], alphas[j], z), offset = (x + y * w) * 4;
          for (let k = 0; k < 3; k++) {
            const shift = 16 - k * 8;
            data[offset + k] = alpha * T2.MathUtils.lerp(colors[i] >> shift & 255, colors[j] >> shift & 255, z);
          }
          data[offset + 3] = alpha * 255;
        }
        item = { texture: prepare(new T2.DataTexture(data, w, h)), last: this.sequence };
        this.entries.set(path, item);
      }
      item.last = this.sequence;
      return item.texture;
    };
    this.recovery = new PageRecovery(e, provider);
  }
  restore(uploads) {
    this.uploads = uploads;
    this.recovery.restore();
  }
  disposeBitmap(b) {
    this.recovery.cancel(b, true);
    this.forget(b.source);
    const item = this.entries.get(b);
    if (item?.discarded && b.webGLTexture !== item.handle) this.release(b, item);
  }
  /** 预传完成前不会对外发布句柄。仍由 Three 分配、持有和删除 GL 对象。 */
  promote(src, priority) {
    const item = this.prepared.get(src);
    if (!item) {
      if (src?.tagName === "IMG" && this.uploads && priority > (this.hints.get(src) ?? 0)) {
        this.hints.set(src, priority);
        this.uploads.promote(src, priority);
      }
      return;
    }
    item.priority = Math.max(priority, item.priority);
    item.touched = performance.now();
    item.expires = Math.max(item.expires, item.touched + Math.min(35e3, item.priority * 6e3 + Math.min(8e3, item.bytes / 2048)));
    this.uploads.promote(src, priority);
  }
  prime(src, priority = 1, decoded, pma = !!src?.premultipliedAlpha, binding, deadline) {
    const r = this.renderer, q = this.uploads;
    if (!binding?.()) return Promise.resolve(false);
    if (!q || !r || q.stopped || globalThis.document?.hidden || !src?.width || !src.height) return Promise.resolve(false);
    const old = this.prepared.get(src);
    if (old) {
      if (old.texture.premultiplyAlpha === !pma) {
        this.promote(src, priority);
        return old.ready;
      }
      this.forget(src);
    }
    if (src.tagName !== "IMG" || !src.complete || !src.naturalWidth) return Promise.resolve(false);
    priority = Math.max(priority, this.hints.get(src) ?? 0);
    this.hints.delete(src);
    const { width, height } = src, bytes2 = width * height * 4;
    if (bytes2 < 65536 || bytes2 > q.residentLimit || Math.max(width, height) > r.capabilities.maxTextureSize) return Promise.resolve(false);
    if (!q.worthPreparing(bytes2, priority)) return Promise.resolve(false);
    if (bytes2 > q.available) {
      const retain = (v) => v.touched + v.priority * 160 + (v.priority >= 4 ? 2400 : 0) + Math.min(2e3, 14e3 * v.bytes / q.residentLimit);
      const score = retain({ touched: performance.now(), priority, bytes: bytes2 });
      const byAge = [...this.prepared].sort((a, b) => retain(a[1]) - retain(b[1]));
      const victims = [];
      let available = q.available;
      for (const [key, item2] of byAge) {
        if (retain(item2) > score) break;
        if (item2.bitmap || item2.priority >= 8) continue;
        victims.push(key);
        available += item2.bytes;
        if (bytes2 <= available) break;
      }
      if (bytes2 <= available) for (const key of victims) {
        q.note("evicted");
        this.forget(key);
      }
    }
    if (bytes2 > q.available) {
      q.note("declined");
      return Promise.resolve(false);
    }
    if (!q.fits(bytes2)) {
      q.note("declined");
      return Promise.resolve(false);
    }
    if (!q.reserve(bytes2)) return Promise.resolve(false);
    const t = prepare(new T2.Texture(decoded ?? src));
    t.premultiplyAlpha = !pma;
    const gl = r.getContext();
    let y = 0;
    const url = src.src;
    const ready = q.enqueue({
      key: src,
      kind: "egret",
      priority,
      bytes: bytes2,
      bound: true,
      deadline,
      slice: Math.ceil(height / 2) * width * 4,
      valid: () => (!binding || binding()) && src.width === width && src.height === height && src.src === url && !gl.isContextLost() && (src.premultipliedAlpha == null || pma === !!src.premultipliedAlpha),
      discard: () => this.forget(src),
      step: (allowance) => {
        const rows = Math.min(height - y, Math.max(1, Math.floor(allowance / (width * 4))));
        if (!decoded || !y && bytes2 <= allowance || !uploadRows(r, t, decoded, y, rows)) {
          r.initTexture(t);
          return (height - y) * width * 4;
        }
        y += rows;
        return width * rows * 4;
      }
    });
    const now = performance.now();
    const item = { texture: t, bytes: bytes2, touched: now, expires: now + 3500 + Math.min(3500, 2e4 * bytes2 / q.residentLimit), ready, url, priority, bitmap: decoded };
    this.prepared.set(src, item);
    if (priority > 2) this.promote(src, priority);
    ready.then(() => {
      t.image = src;
      item.bitmap = void 0;
    });
    return ready;
  }
  forget(src) {
    const item = this.prepared.get(src);
    if (!item) return;
    this.prepared.delete(src);
    this.uploads.drop(src);
    this.uploads.release(item.bytes);
    item.texture.dispose();
  }
  take(src, smooth) {
    const item = this.prepared.get(src);
    if (!item) return;
    if (item.url !== src.src || item.texture.premultiplyAlpha !== !src.premultipliedAlpha) {
      this.uploads.note("incompatible");
      this.forget(src);
      return;
    }
    this.uploads.demand(src);
    if (!this.prepared.delete(src)) return;
    this.uploads.release(item.bytes);
    if (!smooth) {
      if (!nearest(this.renderer, item.texture)) {
        item.texture.dispose();
        return;
      }
    }
    this.uploads.note("hits");
    return item.texture;
  }
  tick() {
    for (const [b, c] of this.claims) {
      if (!this.active(b, c)) this.cancelClaim(b, c);
    }
    for (const [b, c] of this.waiting) {
      if (!this.active(b, c)) {
        const item = this.entries.get(b);
        if (item) this.release(b, item);
        else this.waiting.delete(b);
      }
    }
    if (this.prepared.size) {
      const now = performance.now();
      for (const [src, item] of this.prepared) if (item.expires < now) {
        this.uploads.note("expired");
        this.forget(src);
      }
    }
    ++this.sequence;
    if (this.sequence % 60 === 0) {
      const pending = [];
      for (const [key, item] of this.entries) {
        if (item.last >= this.sequence - 120 || item.handle) continue;
        if (item.labelBytes && item.labelBytes <= maxSingleLabelBytes && !globalThis.document?.hidden) {
          if (!this.idleLabels.has(key)) pending.push([key, item]);
        } else this.release(key, item);
      }
      pending.sort((a, b) => a[1].last - b[1].last);
      for (const [key, item] of pending) {
        if (this.idleLabelBytes + item.labelBytes > maxIdleLabelBytes) this.trimLabels(item.labelBytes);
        this.idleLabels.set(key, item);
        this.idleLabelBytes += item.labelBytes;
      }
      if (pending.length) this.trimLabels();
    }
    if (this.sequence >= this.nextLabelExpiry) this.trimLabels();
  }
  trimLabels(incoming = 0) {
    this.nextLabelExpiry = Infinity;
    for (const [key, item] of this.idleLabels) {
      const expiry = item.last + idleLabelFrames;
      if (this.idleLabelBytes + incoming <= maxIdleLabelBytes && expiry > this.sequence) {
        this.nextLabelExpiry = expiry;
        break;
      }
      this.release(key, item);
    }
  }
  clearIdleLabels() {
    for (const [key, item] of this.idleLabels) this.release(key, item);
    this.nextLabelExpiry = Infinity;
  }
  release(key, item) {
    if (item.labelBytes && this.idleLabels.delete(key)) this.idleLabelBytes -= item.labelBytes;
    if (this.waiting.has(key)) key.e3aPendingTexture = false;
    this.waiting.delete(key);
    if (item.handle) {
      if (item.bitmap?.webGLTexture === item.handle) item.bitmap.webGLTexture = null;
      this.handles.delete(item.handle);
    }
    const canvas = item.labelCanvas;
    if (canvas) {
      this.entries.delete(key);
      item.texture.dispose();
      if (item.texture.image === canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }
    item.texture.dispose();
    this.entries.delete(key);
  }
  remove(handle) {
    const entry = this.handles.get(handle);
    if (!entry) return false;
    const b = entry.bitmap, src = b?.source, meta = imageVersion(src), t = entry.texture;
    const transfer = (entry.transferUntil ?? 0) > performance.now();
    if (entry.key && meta && (transfer || meta.retain) && b.webGLTexture === handle && !handle.disposeFlag && !this.waiting.has(b) && this.identity(src, t.magFilter === T2.LinearFilter) === entry.key && t.image === src && !t.generateMipmaps && !t.mipmaps?.length && t.colorSpace === T2.NoColorSpace && !t.flipY && t.type === T2.UnsignedByteType && t.format === T2.RGBAFormat && t.wrapS === T2.ClampToEdgeWrapping && t.wrapT === T2.ClampToEdgeWrapping && uploaded(this.renderer, t) && t.magFilter === t.minFilter && t.premultiplyAlpha === !src.premultipliedAlpha && this.uploads?.retain(entry.key, t, src.width * src.height * 4, transfer, meta.sheet, this.uploadCosts.get(t))) {
      this.entries.delete(b);
      this.handles.delete(handle);
      b.webGLTexture = null;
      t.image = null;
      return true;
    }
    this.release(entry.bitmap, entry);
    return true;
  }
  transfer(bitmap) {
    const item = this.entries.get(bitmap);
    if (item?.key && !this.waiting.has(bitmap))
      item.transferUntil = performance.now() + this.uploads.lead(0) * 4;
  }
  identity(src, smooth) {
    const meta = imageVersion(src);
    if (!this.uploads || !meta?.version || meta.src !== src.src || src.tagName !== "IMG" || !src.complete || !src.width || !src.height || src.width !== src.naturalWidth || src.height !== src.naturalHeight) return;
    return meta.version + "|" + src.width + "x" + src.height + "|" + +!!src.premultipliedAlpha + "|" + +smooth;
  }
  reuse(b, smooth) {
    const key = this.identity(b.source, smooth);
    if (!key) return;
    const t = this.uploads.reclaim(key);
    if (!t) return;
    const handle = textureHandle(this.renderer, t);
    if (!handle || handle.disposeFlag || t.image != null || !uploaded(this.renderer, t)) {
      t.dispose();
      return;
    }
    t.image = b.source;
    const item = { texture: t, last: this.sequence, bitmap: b, handle, key };
    b.webGLTexture = handle;
    this.handles.set(handle, item);
    this.entries.set(b, item);
    return t;
  }
  dispose() {
    this.recovery.suspend();
    this.clearIdleLabels();
    for (const [b, c] of this.claims) this.cancelClaim(b, c);
    for (const key of this.prepared.keys()) this.forget(key);
    for (const [key, item] of this.entries) this.release(key, item);
  }
  bitmap(b, smooth = true) {
    if (!b) return;
    if (b.isTexture) return b;
    if (!b.webGLTexture && this.bound.has(b)) this.uploads?.demand(b);
    if (this.waiting.delete(b)) b.e3aPendingTexture = false;
    let item = this.entries.get(b);
    if (item?.discarded && (b.webGLTexture !== item.handle || item.handle.disposeFlag || b.source)) {
      this.release(b, item);
      item = void 0;
    }
    if (item) {
      item.last = this.sequence;
      return item.texture;
    }
    return this.createBitmap(b, smooth);
  }
  handedOff(b, c) {
    this.waiting.set(b, c);
    b.e3aPendingTexture = true;
  }
  active(b, c) {
    if (this.uploads?.stopped || b.source !== c.source || c.source.src !== c.url) return false;
    for (const [owner, valid] of c.owners) if (!valid()) c.owners.delete(owner);
    return c.owners.size > 0;
  }
  cancelClaim(b, c) {
    if (this.claims.get(b) !== c) return;
    this.claims.delete(b);
    this.uploads?.drop(b);
    this.uploads?.cancelDecode(b);
    if (this.prepared.has(c.source)) this.forget(c.source);
  }
  /** 同一 BitmapData 只准备一次。请求代次独立于可复用的 GPU 句柄。 */
  bindBitmap(b, valid, blob, owner = valid, deadline, smooth = true) {
    const src = b?.source, q = this.uploads;
    if (!q || q.stopped || !src || src.tagName !== "IMG" || !src.complete || !valid()) return Promise.resolve();
    const prev = this.claims.get(b) ?? this.waiting.get(b);
    if (prev && prev.source === src && prev.url === src.src) {
      prev.owners.set(owner, valid);
      if (deadline != null) prev.deadline = Math.min(prev.deadline, deadline);
      q.promote(b, 8);
      return prev.done;
    }
    if (prev) this.cancelClaim(b, prev);
    if (b.webGLTexture || this.entries.has(b)) return Promise.resolve();
    const bytes2 = src.width * src.height * 4;
    if (bytes2 < 65536 || bytes2 > q.residentLimit) return Promise.resolve();
    const c = {
      source: src,
      url: src.src,
      owners: /* @__PURE__ */ new Map([[owner, valid]]),
      deadline: deadline ?? performance.now() + q.lead(bytes2),
      smooth,
      upcoming: deadline != null,
      done: Promise.resolve()
    };
    if (this.reuse(b, smooth)) {
      this.handedOff(b, c);
      return c.done;
    }
    this.claims.set(b, c);
    c.done = this.prepareBound(b, c, bytes2, blob).finally(() => {
      if (this.claims.get(b) === c) this.claims.delete(b);
    });
    return c.done;
  }
  async prepareBound(b, c, bytes2, blob) {
    const q = this.uploads, src = c.source;
    q.cancelDecode(src);
    this.promote(src, 7);
    const live = () => this.claims.get(b) === c && this.active(b, c) && !b.webGLTexture && !this.entries.has(b);
    const bind = async (decoded) => {
      if (!live()) return;
      if (!q.fits(bytes2)) {
        q.note("declined");
        return;
      }
      this.bound.add(b);
      try {
        await q.enqueue({
          kind: "egret",
          key: b,
          bytes: bytes2,
          priority: 8,
          bound: true,
          deadline: c.deadline,
          valid: live,
          step: () => {
            if (this.createBitmap(b, c.smooth, true, decoded)) this.handedOff(b, c);
            return bytes2;
          }
        });
      } finally {
        this.bound.delete(b);
      }
    };
    const slot = q.rasterFor(src);
    if (slot) {
      slot.owner = b;
      try {
        await bind();
      } finally {
        if (slot.owner === b) slot.close();
      }
      return;
    }
    if (!blob && !c.upcoming || !globalThis.createImageBitmap || bytes2 > q.foregroundLimit) return bind();
    await q.decode(bytes2, 8, async () => {
      if (!live()) return;
      const pma = !!src.premultipliedAlpha;
      let image;
      try {
        image = await createImageBitmap(blob ?? src, { premultiplyAlpha: pma ? "none" : "premultiply" });
      } catch {
        return bind();
      }
      try {
        if (pma !== !!src.premultipliedAlpha || image.width !== src.width || image.height !== src.height) return bind();
        if (q.splitBound(bytes2) && !this.prepared.has(src)) {
          const ready = await this.prime(src, 8, image, pma, live, c.deadline);
          if (ready && live()) {
            if (this.bitmap(b, c.smooth)) this.handedOff(b, c);
            return;
          }
          if (!live()) {
            if (ready) this.forget(src);
            return;
          }
        }
        await bind(image);
      } finally {
        image.close();
      }
    }, b).catch(() => {
    });
  }
  unbindBitmap(b) {
    if (!b) return;
    this.recovery.cancel(b);
    const c = this.claims.get(b) ?? this.waiting.get(b);
    if (c && this.active(b, c)) return;
    if (c) this.cancelClaim(b, c);
    this.uploads?.drop(b);
    this.uploads?.cancelDecode(b);
    const entry = this.entries.get(b);
    if (entry?.handle && entry.handle === b.webGLTexture && !entry.texture.isExternalTexture)
      this.release(b, entry);
  }
  createBitmap(b, smooth, queued = false, decoded) {
    const src = b.source ?? b.$source;
    if (!src && !b.webGLTexture) {
      this.recovery.request(b);
      return;
    }
    this.recovery.cancel(b, true);
    const transcode = this.provider && src && typeof src === "object" ? this.recovery.read(src) : void 0;
    if (transcode === null) return;
    if (!transcode && !b.webGLTexture && !queued && !this.prepared.has(src)) {
      const cached = this.reuse(b, smooth);
      if (cached) return cached;
    }
    let item;
    let texture;
    const staged = !transcode && !b.webGLTexture && src && this.take(src, smooth);
    const raster = !transcode && !staged && !decoded && !b.webGLTexture && src && this.uploads?.consumeRaster(src);
    if (raster) decoded = raster.image;
    if (b.webGLTexture?.loading || b.webGLTexture?.disposeFlag) return;
    const external = b.webGLTexture && externalTexture(b.webGLTexture);
    if (external) texture = external;
    else if (staged) texture = staged;
    else if (src?.isTexture) return src;
    else if (src?.width && src.height) {
      if (transcode) {
        const result = pageTexture(transcode, src.width, src.height);
        if (!result) return;
        texture = result;
      } else if (src.data instanceof Uint8Array || src.data instanceof Uint8ClampedArray) {
        texture = new T2.DataTexture(src.data, src.width, src.height);
      } else if (src.tagName === "VIDEO") texture = new T2.VideoTexture(src);
      else if (src.tagName || typeof ImageBitmap !== "undefined" && src instanceof ImageBitmap || typeof OffscreenCanvas !== "undefined" && src instanceof OffscreenCanvas) texture = new T2.Texture(decoded ?? src);
      else return;
      texture.premultiplyAlpha = !src.premultipliedAlpha && !src.data && !transcode;
      prepare(texture, smooth);
    } else return;
    item = { texture, last: this.sequence, bitmap: b, key: b.webGLTexture ? void 0 : this.identity(src, smooth) };
    this.entries.set(b, item);
    if (this.renderer) {
      if (external) this.handles.set(item.handle = b.webGLTexture, item);
      else if (!b.webGLTexture) {
        if (!staged) {
          try {
            const q = this.uploads;
            const timed = item.key && q && !q.conservative && !transcode && src.width * src.height * 4 >= q.decodeLimit / 4 && imageVersion(src)?.retain;
            const start = timed ? performance.now() : void 0;
            if (q && !queued && !transcode) q.immediate("egret", textureBytes(texture), () => this.renderer.initTexture(texture));
            else this.renderer.initTexture(texture);
            if (start !== void 0) this.uploadCosts.set(texture, performance.now() - start);
          } catch (error) {
            this.release(b, item);
            throw error;
          } finally {
            if (decoded) texture.image = src;
            if (raster) raster.close();
          }
        }
        const handle = textureHandle(this.renderer, texture);
        if (handle) {
          handle.width = src.width;
          handle.height = src.height;
          handle[this.e.UNPACK_PREMULTIPLY_ALPHA_WEBGL] = true;
          b.webGLTexture = handle;
          this.handles.set(item.handle = handle, item);
          if (transcode) handle.smoothing = smooth;
          if (transcode && texture.isCompressedTexture)
            item.discarded = discardPage(this.renderer, b, src, texture, transcode, this.provider);
        }
      }
    }
    return texture;
  }
  handle(b) {
    const snapshot = b.source?.e3aTexture;
    if (snapshot && this.renderer) return textureHandle(this.renderer, snapshot);
    this.bitmap(b);
    return b.webGLTexture;
  }
  label(text, font, size, color, stroke, border, transient) {
    const key = JSON.stringify([font, color, stroke, border, text]);
    let entry = this.entries.get(key);
    if (!entry) {
      const c = document.createElement("canvas"), ctx = c.getContext("2d");
      ctx.font = font;
      const pad = Math.ceil(size * 0.35 + stroke), width = Math.ceil(ctx.measureText(text).width) + 2 * pad;
      const scale = Math.min(2, 4096 / width);
      c.width = Math.ceil(width * scale);
      c.height = Math.ceil((size + 2 * pad) * scale);
      ctx.scale(scale, scale);
      ctx.font = font;
      ctx.lineJoin = "round";
      ctx.textBaseline = "middle";
      ctx.lineWidth = stroke * 2;
      ctx.strokeStyle = "#" + border.toString(16).padStart(6, "0");
      ctx.fillStyle = "#" + color.toString(16).padStart(6, "0");
      if (this.bypassCanvasTextCache && ctx.wordSpacing === "0px") ctx.wordSpacing = "0.01px";
      if (stroke) ctx.strokeText(text, pad, c.height / (scale * 2));
      ctx.fillText(text, pad, c.height / (scale * 2));
      const t = prepare(new T2.CanvasTexture(c));
      t.premultiplyAlpha = true;
      t.userData = { pad, w: c.width / scale, h: c.height / scale };
      entry = { texture: t, last: this.sequence, labelBytes: c.width * c.height * 4 };
      if (this.bypassCanvasTextCache && transient) entry.labelCanvas = c;
      this.entries.set(key, entry);
    } else if (this.idleLabels.size && this.idleLabels.delete(key)) {
      this.idleLabelBytes -= entry.labelBytes;
    }
    if (!transient && entry.labelCanvas) entry.labelCanvas = void 0;
    entry.last = this.sequence;
    return entry.texture;
  }
  text(n, p, batch, transient = false) {
    const data = n.drawData;
    const utils = this.e?.WebGLUtils;
    const sdf = n.sdfEnabled && utils?.GetSdfDataByFontFamily(n.fontFamily);
    const page = this.handles.get(sdf?.sdfTexture)?.texture;
    let prevY = NaN, endX = 0;
    for (let i = 0; i < data.length; i += 4) {
      const x = data[i], y = data[i + 1], text = String(data[i + 2]), f = data[i + 3] ?? {};
      if (!text.trim()) continue;
      const size = f.size ?? n.size ?? 30, color = f.textColor ?? n.textColor ?? 16777215;
      const stroke = f.stroke ?? n.stroke ?? 0, border = f.strokeColor ?? n.strokeColor ?? 0;
      const bold = f.bold ?? n.bold, italic = f.italic ?? n.italic;
      if (page && hasGlyphs(text, sdf.charToTexture)) {
        const style = utils.getSdfBoldAdjustedStyle(bold, color, stroke, border) ?? { stroke, strokeColor: border };
        const q = { ...p, tint: color }, scale = size / sdf.baseSize;
        const s = T2.MathUtils.clamp(size, 10, 50);
        const lin = 0.12 * Math.min(1, style.stroke) + 0.04 * T2.MathUtils.clamp(style.stroke - 1, 0, 1);
        const v = -2734375e-10 * s * s + 0.24609375 * s + 4.19140625;
        const u = -0.0012109375 * s * s + 0.01796875 * s - 2.18359375;
        const width = lin * (v + u * lin) * (0.7 + 0.01 * sdf.baseSize) / Math.max(3.5 * size / 30, 1);
        let left = y === prevY ? endX : x;
        const glyph = { border: style.strokeColor, width, texel: 1 / sdf.textureWidth };
        for (let j = 0; j < text.length; ) {
          const id = text.codePointAt(j);
          j += id > 65535 ? 2 : 1;
          const g = sdf.charToTexture[id], a = g.atlasBounds;
          if (a) {
            const w = a.right - a.left, h = a.bottom - a.top;
            const top = y + size * (g.planeBounds.top + (sdf.yOriginTop ? -sdf.ascender - 0.5 : 0.5)) - (sdf.yOriginTop ? 0 : 4 * scale);
            batch(q, page).rect(
              q,
              left + g.planeBounds.left * size,
              top,
              w * scale,
              h * scale,
              page,
              a.left / sdf.textureWidth,
              a.top / sdf.textureHeight,
              w / sdf.textureWidth,
              h / sdf.textureHeight,
              false,
              glyph
            );
          }
          left += size * g.advance;
        }
        prevY = y;
        endX = left;
      } else {
        const font = (italic ? "italic " : "") + (bold ? "bold " : "") + size + "px " + (f.fontFamily || n.fontFamily || "Arial");
        const t = this.label(text, font, size, color, stroke, border, transient);
        const { w, h, pad } = t.userData;
        batch(p, t).rect(p, x - pad, y - h / 2, w, h, t);
        prevY = NaN;
      }
    }
  }
};
function hasGlyphs(text, table) {
  for (let i = 0; i < text.length; ) {
    const id = text.codePointAt(i);
    if (!table[id]) return false;
    i += id > 65535 ? 2 : 1;
  }
  return true;
}

// src/egret/geometry.ts
import * as T3 from "three";
var identity = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
function concat(m, n, x = 0, y = 0, out = { ...identity }) {
  const tx = n.tx + n.a * x + n.c * y, ty = n.ty + n.b * x + n.d * y;
  const a = m.a * n.a + m.c * n.b, b = m.b * n.a + m.d * n.b, c = m.a * n.c + m.c * n.d, d = m.b * n.c + m.d * n.d;
  out.tx = m.tx + m.a * tx + m.c * ty;
  out.ty = m.ty + m.b * tx + m.d * ty;
  out.a = a;
  out.b = b;
  out.c = c;
  out.d = d;
  return out;
}
var white = { m: identity, alpha: 1, tint: 16777215, blend: 0 };
var slots = 8;
var vertexShader = `
attribute vec3 ink;
attribute float inkAlpha;
attribute float slot;
attribute vec3 outline;
varying float vTexel;
varying vec4 vInk;
varying vec4 vOutline;
varying vec2 vUv;
flat varying float vSlot;
void main(){
  vUv=uv; vInk=vec4(ink,inkAlpha); vSlot=slot; int rgb=int(outline.x);
  vOutline=vec4(vec3((rgb>>16)&255,(rgb>>8)&255,rgb&255)/255.,outline.y); vTexel=outline.z;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
var fragmentShader = (cutout, linear) => `
uniform sampler2D pages[${slots}];
uniform mat4 transformColor;
uniform vec4 offsetColor;
uniform bool transformEnabled;
uniform vec4 glow;
uniform float halo;
varying float vTexel;
varying vec4 vInk;
varying vec4 vOutline;
varying vec2 vUv;
flat varying float vSlot;
vec4 readPage(int page){
  vec4 result=vec4(1.);
  ${Array.from({ length: slots }, (_, i) => "if(page==" + i + ") result=texture2D(pages[" + i + "],vUv);").join("\n  ")}
  return result;
}
void main(){
  bool additive=vSlot>=${slots}.;
  vec4 p=readPage(int(vSlot)-(additive?${slots + 1}:0));
  if(vOutline.w>=0.){
    float sd=p.a-.7142857;
    float ms=max(min(p.r,p.g),min(max(p.r,p.g),p.b))-.7142857;
    float d=mix(min(sd,ms),max(sd,ms),smoothstep(-.08,.08,sd));
    vec2 dx=dFdx(vUv),dy=dFdy(vUv);
    float range=max(3.5*vTexel*dot(vec2(1.),inversesqrt(max(dx*dx+dy*dy,vec2(1e-12)))),1.);
    float edge=.35*range;
    float fill=smoothstep(.08,.92,(range*d+max(edge-1.,0.)*.5)/edge+.5);
    float stroke=vOutline.w>0.?smoothstep(.08,.92,(d+vOutline.w)/.175+.5)*(1.-fill):0.;
    p=vec4(vInk.rgb*fill+vOutline.rgb*stroke,fill+stroke);
    if(halo>0.)p+=vec4(glow.rgb,1.)*glow.a*smoothstep(-halo,0.,range*d)*(1.-p.a);
    p*=vInk.a;
  }else{
    p*=vec4(vInk.rgb*vInk.a,vInk.a);
  }
  if(transformEnabled && p.a>0.){
    p=clamp(transformColor*vec4(p.rgb/p.a,p.a)+offsetColor,0.,1.);
    p.rgb*=p.a;
  }
  ${cutout ? "if(p.a<.001) discard;" : ""}
  // Egret \u7684\u56FE\u96C6\u3001\u6587\u5B57\u4E0E\u6EE4\u955C\u5728\u9884\u4E58 sRGB \u4E0B\u8BA1\u7B97\u3002\u7EBF\u6027\u76EE\u6807\u9700\u8981\u5148\u8FD8\u539F\u76F4\u901A\u989C\u8272\uFF0C
  // \u89E3\u7801\u540E\u518D\u9884\u4E58\uFF0C\u4E14\u5FC5\u987B\u65E9\u4E8E\u52A0\u8272\u6279\u6B21\u6E05\u7A7A alpha\u3002
  ${linear ? `if(p.a>0.){
    vec3 c=p.rgb/p.a;
    p.rgb=mix(pow((c+.055)/1.055,vec3(2.4)),c/12.92,lessThanEqual(c,vec3(.04045)))*p.a;
  }` : ""}
  // \u4E0D\u900F\u660E\u5E95\u56FE\u4E0A\uFF0C\u9884\u4E58\u989C\u8272\u914D\u5408\u96F6\u6E90 alpha \u7B49\u4EF7\u4E8E\u52A0\u8272\u3002\u4FDD\u7559\u539F alpha \u5B8C\u6210\u6EE4\u955C\u548C\u88C1\u526A\u3002
  if(additive)p.a=0.;
  gl_FragColor=p;
}`;
var normalUI = fragmentShader(false, false);
var maskedUI = fragmentShader(true, false);
var linearUI = fragmentShader(false, true);
var linearMaskedUI = fragmentShader(true, true);
var compileUI = (shader, r) => {
  if (r.getRenderTarget() || r.outputColorSpace === T3.LinearSRGBColorSpace)
    shader.fragmentShader = shader.fragmentShader === maskedUI ? linearMaskedUI : linearUI;
};
var stride = 9;
var quad = [0, 1, 2, 0, 2, 3];
var corners = [0, 0, 1, 0, 1, 1, 0, 1];
var component = (c, s) => (c >> s & 255) / 255;
var RectStamp = class {
  constructor() {
    this.vertex = -1;
    this.index = 0;
    this.slot = 0;
    this.x = 0;
    this.y = 0;
    this.w = 0;
    this.h = 0;
    this.u = 0;
    this.v = 0;
    this.du = 0;
    this.dv = 0;
    this.rot = false;
    this.a = 1;
    this.b = 0;
    this.c = 0;
    this.d = 1;
    this.tx = 0;
    this.ty = 0;
    this.tint = 0;
    this.alpha = 1;
    this.border = 0;
    this.width = 0;
    this.texel = 0;
  }
};
var GeometryStream = class {
  constructor() {
    this.geometry = new T3.BufferGeometry();
    this.positions = new Float32Array(0);
    this.pStart = Infinity;
    this.pEnd = 0;
    this.firstP = Infinity;
    this.lastP = 0;
    this.vertices = new Float32Array(0);
    this.indices = new Uint16Array(0);
    this.vStart = Infinity;
    this.vEnd = 0;
    this.iStart = Infinity;
    this.iEnd = 0;
    this.front = [];
    this.overlay = [];
    this.stamps = this.front;
    this.overlayVertex = 0;
    this.overlayIndex = 0;
    this.firstV = Infinity;
    this.lastV = 0;
    this.firstI = Infinity;
    this.lastI = 0;
    this.primitive = 0;
    this.vertexCount = 0;
    this.indexCount = 0;
    this.hits = 0;
    this.corners = new Float64Array(8);
    this.geometry.boundingSphere = new T3.Sphere(new T3.Vector3(), Infinity);
  }
  begin() {
    this.firstP = this.pStart = Infinity;
    this.lastP = this.pEnd = 0;
    this.vertexCount = this.indexCount = this.hits = this.primitive = 0;
    this.stamps = this.front;
    this.firstV = this.firstI = this.vStart = this.iStart = Infinity;
    this.lastV = this.lastI = this.vEnd = this.iEnd = 0;
  }
  /** 地图模板出栈后，以前段曾用的最大长度固定 HUD 起点。用分组的索引区间跳过空隙。 */
  beginOverlay() {
    this.front.length = this.primitive;
    this.stamps = this.overlay;
    this.primitive = 0;
    this.firstV = this.vStart;
    this.lastV = this.vEnd;
    this.firstP = this.pStart;
    this.lastP = this.pEnd;
    this.pStart = Infinity;
    this.pEnd = 0;
    this.firstI = this.iStart;
    this.lastI = this.iEnd;
    this.vStart = this.iStart = Infinity;
    this.vEnd = this.iEnd = 0;
    this.vertexCount = this.overlayVertex = Math.max(this.vertexCount, this.overlayVertex);
    this.indexCount = this.overlayIndex = Math.max(this.indexCount, this.overlayIndex);
  }
  reserve(n, k) {
    const count = this.vertexCount + n, indices = this.indexCount + k;
    if (count * stride > this.vertices.length) {
      const capacity = T3.MathUtils.ceilPowerOfTwo(Math.max(16, count));
      const pos = new Float32Array(capacity * 3);
      pos.set(this.positions);
      this.positions = pos;
      const next = new Float32Array(capacity * stride);
      next.set(this.vertices);
      this.vertices = next;
    }
    const large = count > 65535 && this.indices instanceof Uint16Array;
    if (large || indices > this.indices.length) {
      const ArrayType = large || this.indices instanceof Uint32Array ? Uint32Array : Uint16Array;
      const next = new ArrayType(T3.MathUtils.ceilPowerOfTwo(Math.max(24, indices, this.indices.length)));
      next.set(this.indices);
      this.indices = next;
    }
  }
  addIndices(source) {
    const dst = this.indices, base = this.vertexCount, offset = this.indexCount;
    const n = source.length;
    this.indexCount += n;
    let i = 0;
    while (i < n && dst[offset + i] === base + source[i]) i++;
    if (i === n) return;
    this.iStart = Math.min(this.iStart, offset + i);
    let end = n;
    while (end > i + 1 && dst[offset + end - 1] === base + source[end - 1]) end--;
    this.iEnd = offset + end;
    for (; i < end; i++) dst[offset + i] = base + source[i];
  }
  transform(xy, m, opacity) {
    const dst = this.positions, alpha = Math.fround(opacity);
    const { a, b, c, d, tx, ty } = m;
    let start = Infinity, end = 0;
    for (let j = 0, i = this.vertexCount * 3; j < xy.length; j += 2, i += 3) {
      const x = xy[j], y = xy[j + 1];
      const px = Math.fround(a * x + c * y + tx), py = Math.fround(-(b * x + d * y + ty));
      if (dst[i] === px && dst[i + 1] === py && dst[i + 2] === alpha) continue;
      dst[i] = px;
      dst[i + 1] = py;
      dst[i + 2] = alpha;
      if (start > i) start = i;
      end = i + 3;
    }
    if (end) {
      this.pStart = Math.min(this.pStart, start);
      this.pEnd = end;
    }
  }
  rect(p, slot, x, y, w, h, u, v, du, dv, rotated, glyph) {
    const i = this.primitive++, s = this.stamps[i] ?? (this.stamps[i] = new RectStamp());
    s.meshUV = void 0;
    const m = p.m, border = glyph?.border ?? 0, width = glyph?.width ?? -1, texel = glyph?.texel ?? 0;
    if (!p.gradient && s.vertex === this.vertexCount && s.index === this.indexCount && s.slot === slot && s.x === x && s.y === y && s.w === w && s.h === h && s.u === u && s.v === v && s.du === du && s.dv === dv && s.rot === rotated && s.a === m.a && s.b === m.b && s.c === m.c && s.d === m.d && s.tx === m.tx && s.ty === m.ty && s.tint === p.tint && s.alpha === p.alpha && s.border === border && s.width === width && s.texel === texel) {
      this.vertexCount += 4;
      this.indexCount += 6;
      this.hits++;
      return;
    }
    s.vertex = p.gradient ? -1 : this.vertexCount;
    s.index = this.indexCount;
    s.slot = slot;
    s.x = x;
    s.y = y;
    s.w = w;
    s.h = h;
    s.u = u;
    s.v = v;
    s.du = du;
    s.dv = dv;
    s.rot = rotated;
    s.a = m.a;
    s.b = m.b;
    s.c = m.c;
    s.d = m.d;
    s.tx = m.tx;
    s.ty = m.ty;
    s.tint = p.tint;
    s.alpha = p.alpha;
    s.border = border;
    s.width = width;
    s.texel = texel;
    const xy = this.corners;
    xy[0] = xy[6] = x;
    xy[1] = xy[3] = y;
    xy[2] = xy[4] = x + w;
    xy[5] = xy[7] = y + h;
    this.write(p, slot, xy, quad, corners, u, v, du, dv, rotated, glyph);
  }
  append(p, slot, xy, indices, uv, u, v, du, dv, rotated) {
    const i = this.primitive++;
    if (xy instanceof Float32Array && uv instanceof Float32Array && xy.length === uv.length && !p.gradient) {
      const s = this.stamps[i] ?? (this.stamps[i] = new RectStamp());
      this.reserve(xy.length / 2, indices.length);
      this.addIndices(indices);
      this.transform(xy, p.m, p.alpha);
      const token = uv.e3aUVVersion;
      if (!token || s.meshUV !== token || s.x !== this.vertexCount || s.y !== xy.length || s.u !== u || s.v !== v || s.du !== du || s.dv !== dv || s.rot !== rotated || s.slot !== slot || s.tint !== p.tint) {
        this.meshAttributes(p, slot, uv, u, v, du, dv, rotated);
        s.meshUV = token;
        s.x = this.vertexCount;
        s.y = xy.length;
        s.u = u;
        s.v = v;
        s.du = du;
        s.dv = dv;
        s.rot = rotated;
        s.slot = slot;
        s.tint = p.tint;
      }
      s.vertex = -1;
      this.vertexCount += xy.length / 2;
      return;
    }
    if (this.stamps[i]) {
      this.stamps[i].vertex = -1;
      this.stamps[i].meshUV = void 0;
    }
    this.write(p, slot, xy, indices, uv, u, v, du, dv, rotated);
  }
  meshAttributes(p, slot, uv, u, v, du, dv, rotated) {
    const dst = this.vertices;
    const red = Math.fround(component(p.tint, 16)), green = Math.fround(component(p.tint, 8));
    const blue = Math.fround(component(p.tint, 0));
    let i = this.vertexCount * stride;
    for (let j = 0; j < uv.length; j += 2, i += stride) {
      const a = Math.fround(u + (rotated ? 1 - uv[j + 1] : uv[j]) * du), b = Math.fround(v + (rotated ? uv[j] : uv[j + 1]) * dv);
      if (dst[i] === a && dst[i + 1] === b && dst[i + 2] === red && dst[i + 3] === green && dst[i + 4] === blue && dst[i + 5] === slot && dst[i + 6] === 0 && dst[i + 7] === -1 && dst[i + 8] === 0) continue;
      dst[i] = a;
      dst[i + 1] = b;
      dst[i + 2] = red;
      dst[i + 3] = green;
      dst[i + 4] = blue;
      dst[i + 5] = slot;
      dst[i + 6] = 0;
      dst[i + 7] = -1;
      dst[i + 8] = 0;
      this.vStart = Math.min(this.vStart, i);
      this.vEnd = i + stride;
    }
  }
  write(p, slot, xy, indices, uv, u, v, du, dv, rotated, glyph) {
    this.reserve(xy.length / 2, indices.length);
    this.addIndices(indices);
    const data = this.vertices, m = p.m;
    const r = component(p.tint, 16), g = component(p.tint, 8), b = component(p.tint, 0);
    const alpha = Math.fround(p.alpha), border = glyph?.border ?? 0, width = Math.fround(glyph?.width ?? -1), texel = Math.fround(glyph?.texel ?? 0);
    let i = this.vertexCount * stride;
    for (let j = 0; j < xy.length; j += 2, i += stride) {
      const x = xy[j], y = xy[j + 1], s = uv[j] ?? 0, f = uv[j + 1] ?? 0;
      let red = r, green = g, blue = b;
      if (p.gradient) {
        const { start, end, bounds, axis } = p.gradient;
        const t = T3.MathUtils.clamp(axis === 1 ? (x - bounds.x) / (bounds.width || 1) : (y - bounds.y) / (bounds.height || 1), 0, 1);
        red *= T3.MathUtils.lerp(start.x, end.x, t);
        green *= T3.MathUtils.lerp(start.y, end.y, t);
        blue *= T3.MathUtils.lerp(start.z, end.z, t);
      }
      const px = Math.fround(m.a * x + m.c * y + m.tx), py = Math.fround(-(m.b * x + m.d * y + m.ty));
      const a = Math.fround(u + (rotated ? 1 - f : s) * du), c = Math.fround(v + (rotated ? s : f) * dv);
      red = Math.fround(red);
      green = Math.fround(green);
      blue = Math.fround(blue);
      const k = (this.vertexCount + j / 2) * 3, coords = this.positions;
      if (coords[k] !== px || coords[k + 1] !== py || coords[k + 2] !== alpha) {
        coords[k] = px;
        coords[k + 1] = py;
        coords[k + 2] = alpha;
        this.pStart = Math.min(this.pStart, k);
        this.pEnd = k + 3;
      }
      if (data[i] === a && data[i + 1] === c && data[i + 2] === red && data[i + 3] === green && data[i + 4] === blue && data[i + 5] === slot && data[i + 6] === border && data[i + 7] === width && data[i + 8] === texel) continue;
      data[i] = a;
      data[i + 1] = c;
      data[i + 2] = red;
      data[i + 3] = green;
      data[i + 4] = blue;
      data[i + 5] = slot;
      data[i + 6] = border;
      data[i + 7] = width;
      data[i + 8] = texel;
      this.vStart = Math.min(this.vStart, i);
      this.vEnd = i + stride;
    }
    this.vertexCount += xy.length / 2;
  }
  finish() {
    this.stamps.length = this.primitive;
    if (this.stamps === this.front) {
      this.overlay.length = this.overlayVertex = this.overlayIndex = 0;
    }
    if (!this.indexCount) return;
    if (this.stream?.array !== this.vertices || this.index?.array !== this.indices) {
      if (this.stream) this.dispose();
      const geometry = this.geometry;
      const data = this.stream = new T3.InterleavedBuffer(this.vertices, stride).setUsage(T3.DynamicDrawUsage);
      this.coords = new T3.InterleavedBuffer(this.positions, 3).setUsage(T3.DynamicDrawUsage);
      geometry.setAttribute("position", new T3.InterleavedBufferAttribute(this.coords, 2, 0));
      geometry.setAttribute("inkAlpha", new T3.InterleavedBufferAttribute(this.coords, 1, 2));
      for (const [name, length, offset] of [["uv", 2, 0], ["ink", 3, 2], ["slot", 1, 5], ["outline", 3, 6]])
        geometry.setAttribute(name, new T3.InterleavedBufferAttribute(data, length, offset));
      this.index = new T3.BufferAttribute(this.indices, 1).setUsage(T3.DynamicDrawUsage);
      geometry.setIndex(this.index);
    } else {
      updateBuffer(this.coords, this.pStart, this.pEnd, this.firstP, this.lastP);
      updateBuffer(this.stream, this.vStart, this.vEnd, this.firstV, this.lastV);
      updateBuffer(this.index, this.iStart, this.iEnd, this.firstI, this.lastI);
    }
  }
  dispose() {
    this.geometry.dispose();
  }
};
var DrawBatch = class {
  constructor(cutout, snapshot = false) {
    this.group = { start: 0, count: 0, materialIndex: 0 };
    this.pages = [];
    this.blend = 0;
    this.level = 0;
    this.change = 0;
    this.material = new T3.ShaderMaterial({
      vertexShader,
      fragmentShader: cutout ? maskedUI : normalUI,
      transparent: true,
      depthWrite: false,
      side: T3.DoubleSide,
      premultipliedAlpha: true,
      toneMapped: false,
      blending: T3.CustomBlending,
      uniforms: {
        pages: { value: [] },
        transformColor: { value: new T3.Matrix4() },
        offsetColor: { value: new T3.Vector4() },
        transformEnabled: { value: false },
        glow: { value: new T3.Vector4() },
        halo: { value: 0 }
      }
    });
    this.material.forceSinglePass = true;
    if (!snapshot) this.material.onBeforeCompile = compileUI;
  }
  begin(stream, p, level, change, blend, clip) {
    this.stream = stream;
    this.group.start = stream.indexCount;
    this.group.count = this.pages.length = 0;
    this.filter = p.filter;
    this.glow = p.glow;
    this.blend = blend;
    this.level = level;
    this.change = change;
    this.material.screenClip = clip;
  }
  accepts(p, level, change, blend, t) {
    return level === this.level && this.change === change && this.filter === p.filter && this.glow === p.glow && this.blend === blend && (!t || this.pages.length < slots || this.pages.includes(t));
  }
  /** 外层矩形在本段提交前升级为模板，已有图元保持原索引和顺序。 */
  useOuterStencil() {
    this.material.screenClip = void 0;
    this.level = 1;
  }
  page(t) {
    if (!t) return -1;
    const i = this.pages.indexOf(t);
    return i < 0 ? this.pages.push(t) - 1 : i;
  }
  slot(p, t) {
    return this.page(t) + (p.blend === 1 && !this.blend ? slots + 1 : 0);
  }
  append(p, t, xy, indices, uv = corners, u = 0, v = 0, du = 1, dv = 1, rotated = false) {
    this.stream.append(p, this.slot(p, t), xy, indices, uv, u, v, du, dv, rotated);
    this.group.count += indices.length;
  }
  rect(p, x, y, w, h, t, u = 0, v = 0, du = 1, dv = 1, rotated = false, glyph) {
    this.stream.rect(p, this.slot(p, t), x, y, w, h, u, v, du, dv, rotated, glyph);
    this.group.count += 6;
  }
  finish(batch, depthTest) {
    this.group.materialIndex = batch;
    this.stream.geometry.groups[batch] = this.group;
    const mat = this.material, f = this.filter, uniforms = mat.uniforms;
    mat.depthTest = depthTest && !this.change;
    mat.colorWrite = !this.change;
    mat.stencilWrite = !!(this.level || this.change);
    mat.stencilFunc = T3.EqualStencilFunc;
    mat.stencilRef = this.level;
    mat.stencilZPass = this.change > 0 ? T3.IncrementStencilOp : this.change < 0 ? T3.DecrementStencilOp : T3.KeepStencilOp;
    mat.blendSrc = this.blend === 2 ? T3.ZeroFactor : this.blend === 3 ? T3.DstColorFactor : T3.OneFactor;
    mat.blendDst = this.blend === 1 ? T3.OneFactor : T3.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = this.blend === 2 ? T3.ZeroFactor : T3.OneFactor;
    mat.blendDstAlpha = T3.OneMinusSrcAlphaFactor;
    uniforms.transformEnabled.value = !!f;
    const glow = this.glow;
    uniforms.halo.value = glow ? (glow.blurX + glow.blurY) * 0.5 : 0;
    if (glow) uniforms.glow.value.set(component(glow.color, 16), component(glow.color, 8), component(glow.color, 0), Math.min(1, glow.alpha * glow.strength));
    if (f) {
      uniforms.transformColor.value.set(f[0], f[1], f[2], f[3], f[5], f[6], f[7], f[8], f[10], f[11], f[12], f[13], f[15], f[16], f[17], f[18]);
      uniforms.offsetColor.value.set(f[4] / 255, f[9] / 255, f[14] / 255, f[19] / 255);
    }
    const textures = uniforms.pages.value;
    for (let i = 0; i < slots; i++) textures[i] = this.pages[i] ?? null;
  }
  retire(idle) {
    this.stream = idle;
    this.filter = this.glow = this.material.screenClip = void 0;
    this.pages.length = this.material.uniforms.pages.value.length = 0;
  }
  dispose() {
    this.material.dispose();
  }
};

// src/egret/paths.ts
import * as T4 from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
var cache = /* @__PURE__ */ new WeakMap();
function tessellate(path) {
  const d = path.$data, cmd = path.$commands;
  const old = cache.get(path);
  if (old && old.length === d.length) return old.shapes;
  const shape = new T4.ShapePath();
  let j = 0;
  for (const op of cmd) {
    if (!shape.currentPath && op !== 1) shape.moveTo(0, 0);
    if (op === 1) shape.moveTo(d[j++], d[j++]);
    else if (op === 2) shape.lineTo(d[j++], d[j++]);
    else if (op === 3) shape.quadraticCurveTo(d[j++], d[j++], d[j++], d[j++]);
    else if (op === 4) shape.bezierCurveTo(d[j++], d[j++], d[j++], d[j++], d[j++], d[j++]);
  }
  const shapes = [];
  if (path.type === 3) {
    const style = SVGLoader.getStrokeStyle(path.lineWidth, "", path.joints, path.caps === "none" ? "butt" : path.caps, path.miterLimit);
    for (const part of shape.subPaths) {
      const pts = part.getPoints(12);
      if (pts.length < 2) continue;
      const xyz = [], xy = [], indices = [];
      SVGLoader.pointsToStrokeWithBuffers(pts, style, 8, 1e-3, xyz);
      for (let i = 0; i < xyz.length; i += 3) {
        xy.push(xyz[i], xyz[i + 1]);
        indices.push(i / 3);
      }
      shapes.push({ xy, indices });
    }
  } else for (const face of shape.toShapes()) {
    const { shape: outer, holes } = face.extractPoints(12);
    const indices = T4.ShapeUtils.triangulateShape(outer, holes).flat();
    const xy = outer.concat(...holes).flatMap((pt) => [pt.x, pt.y]);
    shapes.push({ xy, indices });
  }
  cache.set(path, { length: d.length, shapes });
  return shapes;
}
function graphics(n, p, batch, gradient) {
  for (const path of n.drawData) {
    const alpha = p.alpha * (path.fillAlpha ?? path.lineAlpha ?? 1);
    const ink = { ...p, alpha, tint: path.fillColor ?? path.lineColor ?? p.tint };
    if (!alpha) continue;
    for (const { xy, indices } of tessellate(path)) {
      if (!indices.length) continue;
      if (path.type === 2) {
        const t = gradient(path), m = path.matrix, det = m.a * m.d - m.b * m.c || 1, uv = [];
        for (let j = 0; j < xy.length; j += 2) {
          const x = xy[j] - m.tx, y = xy[j + 1] - m.ty;
          uv.push(0.5 + 0.5 * (m.d * x - m.c * y) / det, 0.5 + 0.5 * (m.a * y - m.b * x) / det);
        }
        batch(ink, t).append(ink, t, xy, indices, uv);
      } else batch(ink).append(ink, void 0, xy, indices);
    }
  }
}
function hitPath(n, x, y) {
  for (const path of n.drawData) for (const { xy, indices } of tessellate(path)) {
    const side = (i, j) => (xy[2 * i] - x) * (xy[2 * j + 1] - y) - (xy[2 * j] - x) * (xy[2 * i + 1] - y);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const s = side(a, b), t = side(b, c), u = side(c, a);
      if (s + t + u !== 0 && (Math.min(s, t, u) >= 0 || Math.max(s, t, u) <= 0)) return true;
    }
  }
  return false;
}

// src/egret/canvas.ts
var syncDisplay = /* @__PURE__ */ Symbol("E3A.syncDisplay");
var planes = /* @__PURE__ */ new Set();
var cleanup = typeof FinalizationRegistry === "function" && typeof WeakRef === "function" ? new FinalizationRegistry((ref) => planes.delete(ref)) : void 0;
function* canvasInstances() {
  for (const ref of planes) {
    const plane = ref.deref();
    if (plane) yield plane;
  }
}
var enumerateCanvases = cleanup ? canvasInstances : void 0;
function nearSample(v) {
  return Math.abs(v - Math.floor(v) - 0.5) <= 1 / 32;
}
var BatchPool = class {
  constructor(cutout, snapshot = false) {
    this.cutout = cutout;
    this.snapshot = snapshot;
    this.items = [];
    this.used = 0;
    this.previous = 0;
  }
  take() {
    const i = this.used++;
    return this.items[i] ?? (this.items[i] = new DrawBatch(this.cutout, this.snapshot));
  }
  finish(idle) {
    for (let i = this.used; i < this.previous; i++) this.items[i].retire(idle);
    this.previous = this.used;
    this.used = 0;
  }
  dispose(cache2) {
    for (const item of this.items) {
      if (!cache2?.retainMaterial(this.cutout, item.material)) item.dispose();
    }
    this.items.length = 0;
  }
};
var EgretCanvas = class extends T5.Object3D {
  constructor(root, options = {}, onDispose) {
    super();
    this.root = root;
    this.options = options;
    this.onDispose = onDispose;
    this.isEgretCanvas = true;
    this.clippedBatch = false;
    this.batches = [];
    this.used = 0;
    this.streams = [];
    this.segment = 0;
    this.opaqueLevel = Infinity;
    this.level = 0;
    this.change = 0;
    this.targetHeight = 0;
    this.offsets = [{ tx: 0, ty: 0, x: 0, y: 0 }];
    this.pendingMatrix = identity;
    this.pendingStart = 0;
    this.replaying = /* @__PURE__ */ new Set();
    // 同一遍历中的嵌套重放共享计数，不保留位图、重绘树或异步回调。
    this.missingTextures = 0;
    this.destroyed = false;
    this.transform = { ...identity };
    // 仅按当前递归深度借用。兄弟节点可复用槽位，画布之间不共享，离栈时释放滤镜引用。
    this.paints = [];
    this.depth = 0;
    this.unsupported = /* @__PURE__ */ new Set();
    this.batch = (p, t) => {
      if (p.blend === 2) this.opaqueLevel = Infinity;
      const blend = this.level >= this.opaqueLevel && p.blend === 1 ? 0 : p.blend;
      const clip = this.scissor ? this.clip : void 0;
      if (!this.current?.accepts(p, this.level, this.change, blend, t) || this.current.material.screenClip !== clip) {
        const stream = this.streams[this.segment] ?? (this.streams[this.segment] = new GeometryStream());
        if (!this.used) stream.begin();
        const batch = (this.change || this.depthTest ? this.cutout : this.normal).take();
        batch.begin(stream, p, this.level, this.change, blend, clip);
        if (clip) this.clippedBatch = true;
        this.batches[this.used++] = batch;
        this.current = batch;
      }
      return this.current;
    };
    this.name = "EgretCanvas";
    this.normal = new BatchPool(false, options.snapshot);
    this.cutout = new BatchPool(true, options.snapshot);
    this.assets = options.assets ?? new Assets();
    this.width = options.width;
    this.height = options.height;
    this.autoUpdate = options.autoUpdate ?? true;
    this.depthTest = options.depthTest ?? true;
    this.renderOrder = options.renderOrder ?? 0;
    if (cleanup && !options.snapshot) {
      const ref = this.instanceRef = new WeakRef(this);
      planes.add(ref);
      cleanup.register(this, ref, ref);
    }
  }
  get needsStencil() {
    return !!this.mesh?.material.some((m) => m.stencilWrite);
  }
  get geometryStats() {
    return { segments: this.segment, cachedRects: this.segment ? this.streams.reduce((sum, s) => sum + s.hits, 0) : 0 };
  }
  borrow(parent, local, x = 0, y = 0) {
    const i = this.depth++;
    const p = this.paints[i] ?? (this.paints[i] = { ...white, m: { ...identity } });
    concat(parent.m, local, x, y, p.m);
    p.alpha = parent.alpha;
    p.blend = parent.blend;
    p.tint = parent.tint;
    p.filter = parent.filter;
    return p;
  }
  restore(p) {
    p.glow = void 0;
    p.gradient = void 0;
    p.filter = void 0;
    this.depth--;
  }
  get displayMatrix() {
    return this.transform;
  }
  /** 射线到画布逻辑坐标。保留 Egret 本身的层级和事件命中语义。 */
  hitTest(ray) {
    this.updateWorldMatrix(true, false);
    const r = ray.clone().applyMatrix4(this.matrixWorld.clone().invert());
    const point = r.intersectPlane(new T5.Plane(new T5.Vector3(0, 0, 1)), new T5.Vector3());
    if (!point || !this.visible) return;
    const x = point.x, y = -point.y;
    if (this.width != null && (x < 0 || x >= this.width) || this.height != null && (y < 0 || y >= this.height)) return;
    const m = this.transform, det = m.a * m.d - m.b * m.c;
    if (!det) return;
    const u = (m.d * (x - m.tx) - m.c * (y - m.ty)) / det, v = (m.a * (y - m.ty) - m.b * (x - m.tx)) / det;
    const pos = this.root.localToGlobal?.(u, v) ?? { x: u, y: v };
    return { x: u, y: v, target: this.root.$hitTest?.(pos.x, pos.y) };
  }
  updateMatrixWorld(force) {
    if (this.visible && this.autoUpdate && !this.destroyed) this.sync();
    super.updateMatrixWorld(force);
  }
  /** 当前模板区域刚刚由全屏不透明视图填满。仅在下一个绘制边界前有效。 */
  markOpaque() {
    this.opaqueLevel = this.level;
    this.opaqueClip = this.clip;
  }
  /** 屏幕各段同步后立即提交，所以同一画布只需一个可见 Mesh。每段独立保留缓冲和静态缓存。 */
  finish() {
    const count = this.used;
    if (count) {
      const stream = this.streams[this.segment++];
      stream.finish();
      let mesh = this.mesh;
      if (!mesh) {
        mesh = this.mesh = new T5.Mesh(stream.geometry, []);
        mesh.name = "EgretCanvas \xB7 UI";
        mesh.frustumCulled = false;
        mesh.raycast = () => {
        };
        this.add(mesh);
      }
      mesh.visible = true;
      mesh.geometry = stream.geometry;
      mesh.layers.mask = this.layers.mask;
      mesh.renderOrder = this.renderOrder;
      mesh.onBeforeRender = this.clippedBatch ? this.scissor : T5.Object3D.prototype.onBeforeRender;
      const materials = mesh.material;
      for (let i = 0; i < count; i++) {
        const batch = this.batches[i];
        batch.finish(i, this.depthTest);
        materials[i] = batch.material;
      }
      materials.length = stream.geometry.groups.length = count;
    } else if (this.mesh) {
      this.mesh.visible = false;
      this.mesh.material.length = 0;
      this.mesh.geometry = this.streams[0].geometry;
    }
    this.normal.finish(this.streams[0]);
    this.cutout.finish(this.streams[0]);
    this.used = 0;
    this.clippedBatch = false;
    this.current = void 0;
    this.opaqueLevel = Infinity;
    this.opaqueClip = void 0;
    return count;
  }
  sync(matrix = identity, interleave, scissor, targetHeight = 0, offsetX = matrix.tx, offsetY = matrix.ty) {
    if (this.destroyed) throw Error("EgretCanvas \u5DF2\u91CA\u653E");
    const { a, b, c, d, tx, ty } = matrix;
    Object.assign(this.transform, { a, b, c, d, tx, ty });
    if (!this.options.assets) this.assets.tick();
    this.interleave = interleave;
    this.scissor = scissor;
    this.targetHeight = scissor && !b && !c ? targetHeight : 0;
    this.offsets[0].x = offsetX;
    this.offsets[0].y = offsetY;
    this.pendingRect = void 0;
    this.missingTextures = 0;
    this.level = this.change = this.used = this.segment = 0;
    this.clippedBatch = false;
    this.opaqueLevel = Infinity;
    this.current = void 0;
    this.clip = void 0;
    const paint = { ...white, m: matrix };
    const draw = () => this.options.snapshot ? this.contents(this.root, paint, false) : this.visit(this.root, paint, true);
    if (this.width != null && this.height != null)
      this.rectangle({ x: 0, y: 0, width: this.width, height: this.height }, paint, draw);
    else draw();
    this.interleave = void 0;
    const count = this.finish();
    while (this.streams.length > Math.max(this.segment, 1)) this.streams.pop().dispose();
    return count;
  }
  masked(mask, body) {
    if (this.level >= 255) throw Error("UI \u6A21\u677F\u5D4C\u5957\u8D85\u8FC7 255 \u5C42");
    this.change = 1;
    mask();
    this.level++;
    this.change = 0;
    body();
    this.change = -1;
    mask();
    this.endStencil();
  }
  endStencil() {
    this.level--;
    this.change = 0;
    if (this.level < this.opaqueLevel && this.opaqueLevel !== Infinity) {
      if (this.used) this.streams[this.segment].beginOverlay();
      this.opaqueLevel = Infinity;
    }
  }
  endClip(old) {
    if (this.opaqueClip === this.clip && this.opaqueLevel !== Infinity) {
      if (this.used) this.streams[this.segment].beginOverlay();
      this.current = void 0;
      this.opaqueLevel = Infinity;
    }
    this.clip = old;
  }
  // Egret 把平移累加在局部坐标，只有遇到缩放才乘进矩阵。提前合并锚点，
  // 即使数学等价，也可能让整数宽高落在截断边界的另一侧。复用当前深度的槽位。
  offset(o, parent, local, scroll) {
    const prev = this.offsets[this.depth - 1];
    const next = this.offsets[this.depth] ?? (this.offsets[this.depth] = { tx: 0, ty: 0, x: 0, y: 0 });
    let x = prev.x + (local?.tx ?? o.$x ?? 0), y = prev.y + (local?.ty ?? o.$y ?? 0);
    if (local && (o.$useTranslate ?? (local.a !== 1 || local.d !== 1 || local.b || local.c))) {
      next.tx = parent.a * x + parent.c * y + prev.tx;
      next.ty = parent.b * x + parent.d * y + prev.ty;
      x = y = 0;
    } else {
      next.tx = prev.tx;
      next.ty = prev.ty;
    }
    next.x = x - (o.$anchorOffsetX || 0) - (scroll?.x || 0);
    next.y = y - (o.$anchorOffsetY || 0) - (scroll?.y || 0);
  }
  independent(r, m, body) {
    const o = this.offsets[this.depth], x = r.x + o.x, y = r.y + o.y;
    const x0 = m.a * x + o.tx, x1 = m.a * (x + r.width) + o.tx;
    const y0 = m.d * y + o.ty, y1 = m.d * (y + r.height) + o.ty;
    const h = this.targetHeight, height = Math.trunc(Math.abs(y1 - y0));
    this.clip = {
      x: Math.trunc(Math.min(x0, x1)),
      y: h - Math.trunc(h - Math.max(y0, y1)) - height,
      width: Math.trunc(Math.abs(x1 - x0)),
      height
    };
    this.pendingRect = r;
    this.pendingMatrix = m;
    this.pendingStart = this.used;
    body();
    this.pendingRect = void 0;
    if (this.level) {
      const ink = { ...white, m };
      this.change = -1;
      this.batch(ink).rect(ink, r.x, r.y, r.width, r.height);
      this.endStencil();
    } else this.endClip();
  }
  nested() {
    const r = this.pendingRect;
    this.pendingRect = void 0;
    const m = this.pendingMatrix, x = m.tx + m.a * r.x, y = m.ty + m.d * r.y;
    const right = x + m.a * r.width, bottom = y + m.d * r.height;
    const l = Math.min(x, right), t = Math.min(y, bottom);
    const w = Math.abs(right - x), h = Math.abs(bottom - y);
    if (!nearSample(l) && !nearSample(t) && !nearSample(l + w) && !nearSample(t + h)) {
      const clip = this.clip;
      clip.x = Math.round(l);
      clip.y = Math.round(t);
      clip.width = Math.round(l + w) - clip.x;
      clip.height = Math.round(t + h) - clip.y;
      return;
    }
    this.clip = void 0;
    this.change = 1;
    const ink = { ...white, m }, push = this.batch(ink);
    push.rect(ink, r.x, r.y, r.width, r.height);
    for (let i = this.used - 1; i > this.pendingStart; i--) {
      const batch = this.batches[i - 1];
      batch.useOuterStencil();
      this.batches[i] = batch;
    }
    this.batches[this.pendingStart] = push;
    this.current = void 0;
    this.change = 0;
    this.level = 1;
  }
  rectangle(r, p, body) {
    if (!(r.width > 0 && r.height > 0)) return;
    const old = this.clip, m = p.m;
    const left = m.tx + m.a * r.x, top = m.ty + m.d * r.y;
    if (!m.b && !m.c) {
      const right = left + m.a * r.width, bottom = top + m.d * r.height;
      const x = Math.max(Math.min(left, right), old?.x ?? -Infinity);
      const y = Math.max(Math.min(top, bottom), old?.y ?? -Infinity);
      const width = Math.min(Math.max(left, right), old ? old.x + old.width : Infinity) - x;
      const height = Math.min(Math.max(top, bottom), old ? old.y + old.height : Infinity) - y;
      if (width <= 0 || height <= 0) return;
      if (this.scissor && !nearSample(x) && !nearSample(y) && !nearSample(x + width) && !nearSample(y + height)) {
        const l = Math.round(x), t = Math.round(y), r2 = Math.round(x + width), b = Math.round(y + height);
        if (r2 <= l || b <= t) return;
        this.clip = { x: l, y: t, width: r2 - l, height: b - t };
        body();
        this.endClip(old);
        return;
      }
      if (!this.scissor) this.clip = { x, y, width, height };
    }
    const ink = { ...white, m };
    this.masked(() => this.batch(ink).rect(ink, r.x, r.y, r.width, r.height), body);
    this.clip = old;
  }
  visit(o, parent, root = false, mask = false) {
    if (!o || o.$visible === false) return;
    const alpha = root && mask ? 1 : o.$alpha ?? 1;
    if (alpha === 0) return;
    if (o.$stage !== o && o.visible === false) return;
    if (!root && !mask && (o.$renderMode === 1 || o.$maskedObject || this.options.hidden?.has(o))) return;
    const scroll = o.$scrollRect;
    const local = root ? identity : o.$getMatrix?.();
    const p = this.borrow(
      parent,
      local ?? identity,
      (local ? 0 : o.$x ?? 0) - (root ? 0 : o.$anchorOffsetX || 0) - (scroll?.x || 0),
      (local ? 0 : o.$y ?? 0) - (root ? 0 : o.$anchorOffsetY || 0) - (scroll?.y || 0)
    );
    if (this.targetHeight && !this.level && !this.clip && !mask && (o.$children || scroll || o.$maskRect))
      this.offset(o, parent.m, local, scroll);
    p.alpha *= alpha;
    try {
      this.drawObject(o, p, mask, scroll);
    } finally {
      this.restore(p);
    }
  }
  drawObject(o, p, mask, scroll) {
    const tint = o.tint;
    if (tint != null && tint !== 16777215) p.tint = tint;
    if (o.$blendMode) p.blend = o.$blendMode;
    if (o.$filters) for (const f of o.$filters) {
      if (f.$matrix?.length === 20) p.filter = f.$matrix;
      else if (f.type === "glow" && !f.inner && !f.knockout && o.$renderNode?.type === 2) p.glow = f;
      else if (f.type === "custom" && f.uniforms?.sColor && f.uniforms.eColor && f.uniforms.gradientType) {
        const { sColor, eColor, gradientType } = f.uniforms;
        p.gradient = { start: sColor, end: eColor, axis: gradientType, bounds: o.$getOriginalBounds() };
      } else this.unsupported.add(f.type ?? f.__class__ ?? "filter");
    }
    const rect = scroll || o.$maskRect;
    if (mask || !rect && !o.$mask) {
      this.contents(o, p, mask);
      return;
    }
    this.clipped(o, p, rect);
  }
  clipped(o, p, rect) {
    const m = p.m;
    const body = () => this.contents(o, p, false);
    if (this.pendingRect) this.nested();
    if (rect && this.targetHeight && !this.clip && !this.level && !m.b && !m.c && !o.$mask && !this.replaying.size) {
      if (rect.width > 0 && rect.height > 0) this.independent(rect, m, body);
      return;
    }
    const clipped = () => {
      const shape = o.$mask;
      if (!shape) {
        body();
        return;
      }
      const inverse = o.$getInvertedConcatenatedMatrix?.();
      const transform = shape.$getConcatenatedMatrix?.();
      const mat = inverse && transform ? concat(m, concat(inverse, transform)) : m;
      this.masked(() => this.visit(shape, { ...white, m: mat }, true, true), body);
    };
    if (rect) this.rectangle(rect, p, clipped);
    else clipped();
  }
  contents(o, p, mask) {
    if (this.pendingRect && this.interleave && this.options.views?.has(o)) this.nested();
    if (!mask && this.interleave?.(o, p, false, this.level, this.clip)) return;
    o[syncDisplay]?.();
    const node = o.$renderDirty ? o.$getRenderNode() : o.$renderNode;
    if (node) this.node(node, p);
    if (o.sortableChildren && o.$sortDirty) o.sortChildren();
    const children = o.$children;
    if (children) for (let i = 0; i < children.length; i++) this.visit(children[i], p, false, mask);
    if (!mask) this.interleave?.(o, p, true, this.level, this.clip);
  }
  node(n, parent) {
    if (n.matrix || Number.isFinite(n.alpha) || n.blendMode || n.filter?.$matrix) {
      const p = this.borrow(parent, n.matrix ?? identity);
      p.glow = parent.glow;
      p.gradient = parent.gradient;
      if (Number.isFinite(n.alpha)) p.alpha *= n.alpha;
      if (n.blendMode) p.blend = n.blendMode;
      if (n.filter?.$matrix) p.filter = n.filter.$matrix;
      try {
        this.drawNode(n, p);
      } finally {
        this.restore(p);
      }
    } else this.drawNode(n, parent);
  }
  drawNode(n, p) {
    const d = n.drawData;
    switch (n.type) {
      case 2:
        this.assets.text(n, p, this.batch, !!(this.options.screen || this.options.snapshot));
        return;
      case 3:
        graphics(n, p, this.batch, this.assets.gradient);
        return;
      case 4:
        for (const child of d) this.node(child, p);
        return;
      case 1:
      case 5:
      case 6:
        break;
      default:
        this.unsupported.add("node " + n.type);
        return;
    }
    if (!n.image) return;
    const source = n.image.source;
    if (source?.e3aReplay?.recover) this.assets.snapshots?.capture(source, source.e3aReplay);
    const replay = source?.e3aReplay;
    const snapshot = source?.e3aTexture;
    const t = replay ? void 0 : snapshot ?? this.assets.bitmap(n.image, n.smoothing !== false);
    if (!t && !replay) {
      this.missingTextures++;
      return;
    }
    let w = n.imageWidth || n.image.width, h = n.imageHeight || n.image.height;
    if (!w || !h) return;
    if (snapshot) {
      w *= snapshot.image.width / source.width;
      h *= snapshot.image.height / source.height;
    }
    if (n.type === 6) this.image(n, p, t, w, h, n.sourceX, n.sourceY, n.sourceW, n.sourceH, n.drawX, n.drawY, n.drawW, n.drawH);
    else for (let i = 0; i < d.length; i += 8) this.image(n, p, t, w, h, d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], d[i + 7]);
  }
  image(n, p, t, w, h, sx, sy, sw, sh, x, y, dw, dh) {
    if (!sw || !sh) return;
    if (!t) {
      this.replay(n.image.source, p, w, h, sx, sy, sw, sh, x, y, dw, dh);
      return;
    }
    const u = sx / w, v = sy / h, du = (n.rotated ? sh : sw) / w, dv = (n.rotated ? sw : sh) / h;
    if (n.type === 5) {
      if (n.indices?.length) this.batch(p, t).append(p, t, n.vertices, n.indices, n.uvs, u, v, du, dv, n.rotated);
    } else this.batch(p, t).rect(p, x, y, dw, dh, t, u, v, du, dv, n.rotated);
  }
  replay(source, p, w, h, sx, sy, sw, sh, x, y, dw, dh) {
    const replay = source.e3aReplay;
    if (this.replaying.has(source)) return;
    if (!(source.width > 0 && source.height > 0)) return;
    if (this.pendingRect) this.nested();
    const a = dw / sw, b = dh / sh;
    const mat = concat(p.m, { a: a * w / source.width, b: 0, c: 0, d: b * h / source.height, tx: x - sx * a, ty: y - sy * b });
    this.replaying.add(source);
    const before = this.missingTextures;
    try {
      this.rectangle({ x, y, width: dw, height: dh }, p, () => this.contents(replay.root, { ...p, m: concat(mat, replay.matrix) }, false));
      if (replay.waiting && before === this.missingTextures) replay.recover = true;
    } finally {
      this.replaying.delete(source);
    }
  }
  /** 在旧上下文失效时解绑 Three 的几何销毁回调，CPU 数据留待新上下文重新上传。 */
  releaseBuffers() {
    for (const stream of this.streams) stream.dispose();
  }
  dispose() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.instanceRef) {
      planes.delete(this.instanceRef);
      cleanup?.unregister(this.instanceRef);
    }
    const cache2 = this.options.snapshot ? this.assets.snapshots : void 0;
    this.normal.dispose(cache2);
    this.cutout.dispose(cache2);
    this.batches.length = 0;
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.material.length = 0;
      this.mesh = void 0;
    }
    this.releaseBuffers();
    this.streams.length = 0;
    if (!this.options.assets) this.assets.dispose();
    this.removeFromParent();
    this.onDispose?.(this);
    this.onDispose = void 0;
  }
};

// src/vendor/runtime.js
function createDisplay(egret) {
  var FPS, egret_stages = [];
  var __reflect = function(p, c, t) {
    p.__class__ = c, t ? t.push(c) : t = [c], p.__types__ = p.__types__ ? t.concat(p.__types__) : t;
  };
  var __extends = function __extends2(t, e) {
    function r() {
      this.constructor = t;
    }
    for (var i2 in e) e.hasOwnProperty(i2) && (t[i2] = e[i2]);
    r.prototype = e.prototype, t.prototype = new r();
  };
  var global = window, __global = window;
  var __define = function(o, p, g, s) {
    Object.defineProperty(o, p, { configurable: true, enumerable: true, get: g, set: s });
  };
  var egret;
  (function(egret2) {
    egret2.$hashCount = 1;
    var HashObject = (function() {
      function HashObject2() {
        this.$hashCode = egret2.$hashCount++;
      }
      Object.defineProperty(HashObject2.prototype, "hashCode", {
        /**
         * a unique identification number assigned to this instance.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 返回此对象唯一的哈希值,用于唯一确定一个对象。hashCode为大于等于1的整数。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$hashCode;
        },
        enumerable: true,
        configurable: true
      });
      return HashObject2;
    })();
    egret2.HashObject = HashObject;
    __reflect(HashObject.prototype, "egret.HashObject", ["egret.IHashObject"]);
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var ONCE_EVENT_LIST = [];
    var EventDispatcher = (function(_super) {
      __extends(EventDispatcher2, _super);
      function EventDispatcher2(target) {
        if (target === void 0) {
          target = null;
        }
        var _this = _super.call(this) || this;
        _this.$EventDispatcher = {
          0: target ? target : _this,
          1: {},
          2: {},
          3: 0
        };
        return _this;
      }
      EventDispatcher2.prototype.$getEventMap = function(useCapture) {
        var values = this.$EventDispatcher;
        var eventMap = useCapture ? values[
          2
          /* captureEventsMap */
        ] : values[
          1
          /* eventsMap */
        ];
        return eventMap;
      };
      EventDispatcher2.prototype.addEventListener = function(type, listener, thisObject, useCapture, priority) {
        this.$addListener(type, listener, thisObject, useCapture, priority);
      };
      EventDispatcher2.prototype.once = function(type, listener, thisObject, useCapture, priority) {
        this.$addListener(type, listener, thisObject, useCapture, priority, true);
      };
      EventDispatcher2.prototype.$addListener = function(type, listener, thisObject, useCapture, priority, dispatchOnce) {
        if (!listener) {
          egret2.$error(1003, "listener");
        }
        var values = this.$EventDispatcher;
        var eventMap = useCapture ? values[
          2
          /* captureEventsMap */
        ] : values[
          1
          /* eventsMap */
        ];
        var list = eventMap[type];
        if (!list) {
          list = eventMap[type] = [];
        } else if (values[
          3
          /* notifyLevel */
        ] !== 0) {
          eventMap[type] = list = list.concat();
        }
        this.$insertEventBin(list, type, listener, thisObject, useCapture, priority, dispatchOnce);
      };
      EventDispatcher2.prototype.$insertEventBin = function(list, type, listener, thisObject, useCapture, priority, dispatchOnce) {
        priority = +priority | 0;
        var insertIndex = -1;
        var length = list.length;
        for (var i2 = 0; i2 < length; i2++) {
          var bin = list[i2];
          if (bin.listener == listener && bin.thisObject == thisObject && bin.target == this) {
            return false;
          }
          if (insertIndex == -1 && bin.priority < priority) {
            insertIndex = i2;
          }
        }
        var eventBin = {
          type,
          listener,
          thisObject,
          priority,
          target: this,
          useCapture,
          dispatchOnce: !!dispatchOnce
        };
        if (insertIndex !== -1) {
          list.splice(insertIndex, 0, eventBin);
        } else {
          list.push(eventBin);
        }
        return true;
      };
      EventDispatcher2.prototype.removeEventListener = function(type, listener, thisObject, useCapture) {
        var values = this.$EventDispatcher;
        var eventMap = useCapture ? values[
          2
          /* captureEventsMap */
        ] : values[
          1
          /* eventsMap */
        ];
        var list = eventMap[type];
        if (!list) {
          return;
        }
        if (values[
          3
          /* notifyLevel */
        ] !== 0) {
          eventMap[type] = list = list.concat();
        }
        this.$removeEventBin(list, listener, thisObject);
        if (list.length == 0) {
          eventMap[type] = null;
        }
      };
      EventDispatcher2.prototype.$removeEventBin = function(list, listener, thisObject) {
        var length = list.length;
        for (var i2 = 0; i2 < length; i2++) {
          var bin = list[i2];
          if (bin.listener == listener && bin.thisObject == thisObject && bin.target == this) {
            list.splice(i2, 1);
            return true;
          }
        }
        return false;
      };
      EventDispatcher2.prototype.hasEventListener = function(type) {
        var values = this.$EventDispatcher;
        return !!(values[
          1
          /* eventsMap */
        ][type] || values[
          2
          /* captureEventsMap */
        ][type]);
      };
      EventDispatcher2.prototype.willTrigger = function(type) {
        return this.hasEventListener(type);
      };
      EventDispatcher2.prototype.dispatchEvent = function(event) {
        event.$currentTarget = this.$EventDispatcher[
          0
          /* eventTarget */
        ];
        event.$setTarget(event.$currentTarget);
        return this.$notifyListener(event, false);
      };
      EventDispatcher2.prototype.$notifyListener = function(event, capturePhase) {
        var values = this.$EventDispatcher;
        var eventMap = capturePhase ? values[
          2
          /* captureEventsMap */
        ] : values[
          1
          /* eventsMap */
        ];
        var list = eventMap[event.$type];
        if (!list) {
          return true;
        }
        var length = list.length;
        if (length == 0) {
          return true;
        }
        var onceList = ONCE_EVENT_LIST;
        values[
          3
          /* notifyLevel */
        ]++;
        for (var i2 = 0; i2 < length; i2++) {
          var eventBin = list[i2];
          eventBin.listener.call(eventBin.thisObject, event);
          if (eventBin.dispatchOnce) {
            onceList.push(eventBin);
          }
          if (event.$isPropagationImmediateStopped) {
            break;
          }
        }
        values[
          3
          /* notifyLevel */
        ]--;
        while (onceList.length) {
          var eventBin = onceList.pop();
          eventBin.target.removeEventListener(eventBin.type, eventBin.listener, eventBin.thisObject, eventBin.useCapture);
        }
        return !event.$isDefaultPrevented;
      };
      EventDispatcher2.prototype.dispatchEventWith = function(type, bubbles, data, cancelable) {
        if (bubbles || this.hasEventListener(type)) {
          var event_1 = egret2.Event.create(egret2.Event, type, bubbles, cancelable);
          event_1.data = data;
          var result = this.dispatchEvent(event_1);
          egret2.Event.release(event_1);
          return result;
        }
        return true;
      };
      return EventDispatcher2;
    })(egret2.HashObject);
    egret2.EventDispatcher = EventDispatcher;
    __reflect(EventDispatcher.prototype, "egret.EventDispatcher", ["egret.IEventDispatcher"]);
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Filter = (function(_super) {
      __extends(Filter2, _super);
      function Filter2() {
        var _this = _super.call(this) || this;
        _this.type = null;
        _this.$id = null;
        _this.paddingTop = 0;
        _this.paddingBottom = 0;
        _this.paddingLeft = 0;
        _this.paddingRight = 0;
        _this.$uniforms = {};
        if (egret2.nativeRender) {
          egret_native.NativeDisplayObject.createFilter(_this);
        }
        return _this;
      }
      Filter2.prototype.$toJson = function() {
        return "";
      };
      Filter2.prototype.updatePadding = function() {
      };
      Filter2.prototype.onPropertyChange = function() {
        var self = this;
        self.updatePadding();
        if (egret2.nativeRender) {
          egret_native.NativeDisplayObject.setFilterPadding(self.$id, self.paddingTop, self.paddingBottom, self.paddingLeft, self.paddingRight);
          egret_native.NativeDisplayObject.setDataToFilter(self);
        }
      };
      return Filter2;
    })(egret2.HashObject);
    egret2.Filter = Filter;
    __reflect(Filter.prototype, "egret.Filter");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function clampRotation(value) {
      value %= 360;
      if (value > 180) {
        value -= 360;
      } else if (value < -180) {
        value += 360;
      }
      return value;
    }
    var DisplayObject = (function(_super) {
      __extends(DisplayObject2, _super);
      function DisplayObject2() {
        var _this = _super.call(this) || this;
        _this.renderCulling = false;
        _this.$children = null;
        _this.$name = "";
        _this.$parent = null;
        _this.$stage = null;
        _this.$nestLevel = 0;
        _this.$useTranslate = false;
        _this.$matrix = new egret2.Matrix();
        _this.$matrixDirty = false;
        _this.$x = 0;
        _this.$y = 0;
        _this.$scaleX = 1;
        _this.$scaleY = 1;
        _this.$rotation = 0;
        _this.$skewX = 0;
        _this.$skewXdeg = 0;
        _this.$skewY = 0;
        _this.$skewYdeg = 0;
        _this.$explicitWidth = NaN;
        _this.$explicitHeight = NaN;
        _this.$anchorOffsetX = 0;
        _this.$anchorOffsetY = 0;
        _this.$visible = true;
        _this.$displayList = null;
        _this.$cacheAsBitmap = false;
        _this.$cacheDirty = false;
        _this.$alpha = 1;
        _this.$touchEnabled = DisplayObject2.defaultTouchEnabled;
        _this.$scrollRect = null;
        _this.$blendMode = 0;
        _this.$maskedObject = null;
        _this.$mask = null;
        _this.$maskRect = null;
        _this.$parentDisplayList = null;
        _this.$renderNode = null;
        _this.$renderDirty = false;
        _this.$renderMode = null;
        _this._tint = 0;
        _this.$tintRGB = 0;
        _this.$sortDirty = false;
        _this._zIndex = 0;
        _this.$lastSortedIndex = 0;
        _this.sortableChildren = false;
        if (egret2.nativeRender) {
          _this.createNativeDisplayObject();
        }
        _this.tint = 16777215;
        return _this;
      }
      DisplayObject2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          0
          /* CONTAINER */
        );
      };
      Object.defineProperty(DisplayObject2.prototype, "name", {
        /**
         * Indicates the instance name of the DisplayObject. The object can be identified in the child list of its parent
         * display object container by calling the getChildByName() method of the display object container.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示 DisplayObject 的实例名称。
         * 通过调用父显示对象容器的 getChildByName() 方法，可以在父显示对象容器的子列表中标识该对象。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$name;
        },
        set: function(value) {
          this.$name = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "parent", {
        /**
         * Indicates the DisplayObjectContainer object that contains this display object. Use the parent property to specify
         * a relative path to display objects that are above the current display object in the display list hierarchy.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示包含此显示对象的 DisplayObjectContainer 对象。
         * 使用 parent 属性可以指定高于显示列表层次结构中当前显示对象的显示对象的相对路径。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$parent;
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setParent = function(parent) {
        this.$parent = parent;
      };
      DisplayObject2.prototype.$onAddToStage = function(stage, nestLevel) {
        var self = this;
        self.$stage = stage;
        self.$nestLevel = nestLevel;
        self.$hasAddToStage = true;
        egret2.Sprite.$EVENT_ADD_TO_STAGE_LIST.push(self);
      };
      DisplayObject2.prototype.$onRemoveFromStage = function() {
        var self = this;
        self.$nestLevel = 0;
        egret2.Sprite.$EVENT_REMOVE_FROM_STAGE_LIST.push(self);
      };
      DisplayObject2.prototype.$updateUseTransform = function() {
        var self = this;
        if (self.$scaleX == 1 && self.$scaleY == 1 && self.$skewX == 0 && self.$skewY == 0) {
          self.$useTranslate = false;
        } else {
          self.$useTranslate = true;
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "stage", {
        /**
         * The Stage of the display object. you can create and load multiple display objects into the display list, and
         * the stage property of each display object refers to the same Stage object.<br/>
         * If a display object is not added to the display list, its stage property is set to null.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 显示对象的舞台。
         * 例如，您可以创建多个显示对象并加载到显示列表中，每个显示对象的 stage 属性是指向相同的 Stage 对象。<br/>
         * 如果显示对象未添加到显示列表，则其 stage 属性会设置为 null。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$stage;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "matrix", {
        /**
         * A Matrix object containing values that alter the scaling, rotation, and translation of the display object.<br/>
         * Note: to change the value of a display object's matrix, you must make a copy of the entire matrix object, then copy
         * the new object into the matrix property of the display object.
         * @example the following code increases the tx value of a display object's matrix
         * <pre>
         *     let myMatrix:Matrix = myDisplayObject.matrix;
         *     myMatrix.tx += 10;
         *     myDisplayObject.matrix = myMatrix;
         * </pre>
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 一个 Matrix 对象，其中包含更改显示对象的缩放、旋转和平移的值。<br/>
         * 注意：要改变一个显示对象矩阵的值，您必引用整个矩阵对象，然后将它重新赋值给显示对象的 matrix 属性。
         * @example 以下代码改变了显示对象矩阵的tx属性值：
         * <pre>
         *     let myMatrix:Matrix = myDisplayObject.matrix;
         *     myMatrix.tx += 10;
         *     myDisplayObject.matrix = myMatrix;
         * </pre>
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getMatrix().clone();
        },
        set: function(value) {
          this.$setMatrix(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getMatrix = function() {
        var self = this;
        if (self.$matrixDirty) {
          self.$matrixDirty = false;
          self.$matrix.$updateScaleAndRotation(self.$scaleX, self.$scaleY, self.$skewX, self.$skewY);
        }
        self.$matrix.tx = self.$x;
        self.$matrix.ty = self.$y;
        return self.$matrix;
      };
      DisplayObject2.prototype.$setMatrix = function(matrix, needUpdateProperties) {
        if (needUpdateProperties === void 0) {
          needUpdateProperties = true;
        }
        var self = this;
        var m = self.$matrix;
        m.a = matrix.a;
        m.b = matrix.b;
        m.c = matrix.c;
        m.d = matrix.d;
        self.$x = matrix.tx;
        self.$y = matrix.ty;
        self.$matrixDirty = false;
        if (m.a == 1 && m.b == 0 && m.c == 0 && m.d == 1) {
          self.$useTranslate = false;
        } else {
          self.$useTranslate = true;
        }
        if (needUpdateProperties) {
          self.$scaleX = m.$getScaleX();
          self.$scaleY = m.$getScaleY();
          self.$skewX = matrix.$getSkewX();
          self.$skewY = matrix.$getSkewY();
          self.$skewXdeg = clampRotation(self.$skewX * 180 / Math.PI);
          self.$skewYdeg = clampRotation(self.$skewY * 180 / Math.PI);
          self.$rotation = clampRotation(self.$skewY * 180 / Math.PI);
        }
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setMatrix(matrix.a, matrix.b, matrix.c, matrix.d, matrix.tx, matrix.ty);
        }
      };
      DisplayObject2.prototype.$getConcatenatedMatrix = function() {
        var self = this;
        var matrix = self.$concatenatedMatrix;
        if (!matrix) {
          matrix = self.$concatenatedMatrix = new egret2.Matrix();
        }
        if (self.$parent) {
          self.$parent.$getConcatenatedMatrix().$preMultiplyInto(self.$getMatrix(), matrix);
        } else {
          matrix.copyFrom(self.$getMatrix());
        }
        var offsetX = self.$anchorOffsetX;
        var offsetY = self.$anchorOffsetY;
        var rect = self.$scrollRect;
        if (rect) {
          matrix.$preMultiplyInto(egret2.$TempMatrix.setTo(1, 0, 0, 1, -rect.x - offsetX, -rect.y - offsetY), matrix);
        } else if (offsetX != 0 || offsetY != 0) {
          matrix.$preMultiplyInto(egret2.$TempMatrix.setTo(1, 0, 0, 1, -offsetX, -offsetY), matrix);
        }
        return self.$concatenatedMatrix;
      };
      DisplayObject2.prototype.$getInvertedConcatenatedMatrix = function() {
        var self = this;
        if (!self.$invertedConcatenatedMatrix) {
          self.$invertedConcatenatedMatrix = new egret2.Matrix();
        }
        self.$getConcatenatedMatrix().$invertInto(self.$invertedConcatenatedMatrix);
        return self.$invertedConcatenatedMatrix;
      };
      Object.defineProperty(DisplayObject2.prototype, "x", {
        /**
         * Indicates the x coordinate of the DisplayObject instance relative to the local coordinates of the parent
         * DisplayObjectContainer.<br/>
         * If the object is inside a DisplayObjectContainer that has transformations, it is in
         * the local coordinate system of the enclosing DisplayObjectContainer. Thus, for a DisplayObjectContainer
         * rotated 90° counterclockwise, the DisplayObjectContainer's children inherit a coordinate system that is
         * rotated 90° counterclockwise. The object's coordinates refer to the registration point position.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示 DisplayObject 实例相对于父级 DisplayObjectContainer 本地坐标的 x 坐标。<br/>
         * 如果该对象位于具有变形的 DisplayObjectContainer 内，则它也位于包含 DisplayObjectContainer 的本地坐标系中。
         * 因此，对于逆时针旋转 90 度的 DisplayObjectContainer，该 DisplayObjectContainer 的子级将继承逆时针旋转 90 度的坐标系。
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getX();
        },
        set: function(value) {
          this.$setX(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getX = function() {
        return this.$x;
      };
      DisplayObject2.prototype.$setX = function(value) {
        var self = this;
        if (self.$x == value) {
          return false;
        }
        self.$x = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setX(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
        return true;
      };
      Object.defineProperty(DisplayObject2.prototype, "y", {
        /**
         * Indicates the y coordinate of the DisplayObject instance relative to the local coordinates of the parent
         * DisplayObjectContainer. <br/>
         * If the object is inside a DisplayObjectContainer that has transformations, it is in
         * the local coordinate system of the enclosing DisplayObjectContainer. Thus, for a DisplayObjectContainer rotated
         * 90° counterclockwise, the DisplayObjectContainer's children inherit a coordinate system that is rotated 90°
         * counterclockwise. The object's coordinates refer to the registration point position.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示 DisplayObject 实例相对于父级 DisplayObjectContainer 本地坐标的 y 坐标。<br/>
         * 如果该对象位于具有变形的 DisplayObjectContainer 内，则它也位于包含 DisplayObjectContainer 的本地坐标系中。
         * 因此，对于逆时针旋转 90 度的 DisplayObjectContainer，该 DisplayObjectContainer 的子级将继承逆时针旋转 90 度的坐标系。
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getY();
        },
        set: function(value) {
          this.$setY(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getY = function() {
        return this.$y;
      };
      DisplayObject2.prototype.$setY = function(value) {
        var self = this;
        if (self.$y == value) {
          return false;
        }
        self.$y = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setY(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
        return true;
      };
      Object.defineProperty(DisplayObject2.prototype, "scaleX", {
        /**
         * Indicates the horizontal scale (percentage) of the object as applied from the registration point. <br/>
         * The default 1.0 equals 100% scale.
         * @default 1
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示从注册点开始应用的对象的水平缩放比例（百分比）。<br/>
         * 1.0 等于 100% 缩放。
         * @default 1
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getScaleX();
        },
        set: function(value) {
          this.$setScaleX(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getScaleX = function() {
        return this.$scaleX;
      };
      DisplayObject2.prototype.$setScaleX = function(value) {
        var self = this;
        if (self.$scaleX == value) {
          return;
        }
        self.$scaleX = value;
        self.$matrixDirty = true;
        self.$updateUseTransform();
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setScaleX(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "scaleY", {
        /**
         * Indicates the vertical scale (percentage) of an object as applied from the registration point of the object.
         * 1.0 is 100% scale.
         * @default 1
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示从对象注册点开始应用的对象的垂直缩放比例（百分比）。1.0 是 100% 缩放。
         * @default 1
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getScaleY();
        },
        set: function(value) {
          this.$setScaleY(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getScaleY = function() {
        return this.$scaleY;
      };
      DisplayObject2.prototype.$setScaleY = function(value) {
        var self = this;
        if (self.$scaleY == value) {
          return;
        }
        self.$scaleY = value;
        self.$matrixDirty = true;
        self.$updateUseTransform();
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setScaleY(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "rotation", {
        /**
         * Indicates the rotation of the DisplayObject instance, in degrees, from its original orientation. Values from
         * 0 to 180 represent clockwise rotation; values from 0 to -180 represent counterclockwise rotation. Values outside
         * this range are added to or subtracted from 360 to obtain a value within the range. For example, the statement
         * myDisplayObject.rotation = 450 is the same as myDisplayObject.rotation = 90.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示 DisplayObject 实例距其原始方向的旋转程度，以度为单位。
         * 从 0 到 180 的值表示顺时针方向旋转；从 0 到 -180 的值表示逆时针方向旋转。对于此范围之外的值，可以通过加上或
         * 减去 360 获得该范围内的值。例如，myDisplayObject.rotation = 450语句与 myDisplayObject.rotation = 90 是相同的。
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getRotation();
        },
        set: function(value) {
          this.$setRotation(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getRotation = function() {
        return this.$rotation;
      };
      DisplayObject2.prototype.$setRotation = function(value) {
        value = clampRotation(value);
        var self = this;
        if (value == self.$rotation) {
          return;
        }
        var delta = value - self.$rotation;
        var angle = delta / 180 * Math.PI;
        self.$skewX += angle;
        self.$skewY += angle;
        self.$rotation = value;
        self.$matrixDirty = true;
        self.$updateUseTransform();
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setRotation(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "skewX", {
        /**
         * 表示DisplayObject的x方向斜切
         * @member {number} egret.DisplayObject#skewX
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$skewXdeg;
        },
        set: function(value) {
          this.$setSkewX(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setSkewX = function(value) {
        var self = this;
        if (value == self.$skewXdeg) {
          return;
        }
        self.$skewXdeg = value;
        value = clampRotation(value);
        value = value / 180 * Math.PI;
        self.$skewX = value;
        self.$matrixDirty = true;
        self.$updateUseTransform();
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setSkewX(self.$skewXdeg);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "skewY", {
        /**
         * 表示DisplayObject的y方向斜切
         * @member {number} egret.DisplayObject#skewY
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$skewYdeg;
        },
        set: function(value) {
          this.$setSkewY(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setSkewY = function(value) {
        var self = this;
        if (value == self.$skewYdeg) {
          return;
        }
        self.$skewYdeg = value;
        value = clampRotation(value);
        value = (value + self.$rotation) / 180 * Math.PI;
        self.$skewY = value;
        self.$matrixDirty = true;
        self.$updateUseTransform();
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setSkewY(self.$skewYdeg);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "width", {
        /**
         * Indicates the width of the display object, in pixels. The width is calculated based on the bounds of the content
         * of the display object.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示显示对象的宽度，以像素为单位。宽度是根据显示对象内容的范围来计算的。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getWidth();
        },
        set: function(value) {
          this.$setWidth(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getWidth = function() {
        var self = this;
        return isNaN(self.$explicitWidth) ? self.$getOriginalBounds().width : self.$explicitWidth;
      };
      DisplayObject2.prototype.$setWidth = function(value) {
        value = isNaN(value) ? NaN : value;
        if (this.$explicitWidth == value) {
          return;
        }
        this.$explicitWidth = value;
      };
      Object.defineProperty(DisplayObject2.prototype, "height", {
        /**
         * Indicates the height of the display object, in pixels. The height is calculated based on the bounds of the
         * content of the display object.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示显示对象的高度，以像素为单位。高度是根据显示对象内容的范围来计算的。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getHeight();
        },
        set: function(value) {
          this.$setHeight(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getHeight = function() {
        var self = this;
        return isNaN(self.$explicitHeight) ? self.$getOriginalBounds().height : self.$explicitHeight;
      };
      DisplayObject2.prototype.$setHeight = function(value) {
        value = isNaN(value) ? NaN : value;
        if (this.$explicitHeight == value) {
          return;
        }
        this.$explicitHeight = value;
      };
      Object.defineProperty(DisplayObject2.prototype, "measuredWidth", {
        /**
         * 测量宽度
         * @ 调试环境下该方法在组件的原型链下一层的 eui.js 的 UIComponent原型中 所以调试环境和正式环境下该只读属性的实际值并不相同
         * @ 不相同的情况发生在 使用虚拟布局时  即类似 list组件开启 useVirtualLayout
         * @ 保障正式环境 和 调试环境 获取内容宽度相同 请使用 ccontentWidth ！
         * @returns {number}
         * @member {egret.Rectangle} egret.DisplayObject#measuredWidth
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$getOriginalBounds().width;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "measuredHeight", {
        /**
         * 测量高度
         * @ 调试环境下该方法在组件的原型链下一层的 eui.js 的 UIComponent原型中 所以调试环境和正式环境下该只读属性的实际值并不相
         * @ 不相同的情况发生在 使用虚拟布局时  即类似 list组件开启 useVirtualLayout
         * @ 保障正式环境 和 调试环境 获取内容高度相同 请使用 contentHeight ！
         * @returns {number}
         * @member {egret.Rectangle} egret.DisplayObject#measuredWidth
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$getOriginalBounds().height;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "anchorOffsetX", {
        /**
         * X represents the object of which is the anchor.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示从对象绝对锚点X。
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$anchorOffsetX;
        },
        set: function(value) {
          this.$setAnchorOffsetX(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setAnchorOffsetX = function(value) {
        var self = this;
        if (self.$anchorOffsetX == value) {
          return;
        }
        self.$anchorOffsetX = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setAnchorOffsetX(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "anchorOffsetY", {
        /**
         * Y represents the object of which is the anchor.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示从对象绝对锚点Y。
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$anchorOffsetY;
        },
        set: function(value) {
          this.$setAnchorOffsetY(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setAnchorOffsetY = function(value) {
        var self = this;
        if (self.$anchorOffsetY == value) {
          return;
        }
        self.$anchorOffsetY = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setAnchorOffsetY(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "visible", {
        /**
         * Whether or not the display object is visible. Display objects that are not visible are disabled. For example,
         * if visible=false for an DisplayObject instance, it cannot receive touch or other user input.
         * @default true
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 显示对象是否可见。不可见的显示对象将被禁用。例如，如果实例的 visible 为 false，则无法接受触摸或用户交互操作。
         * @default true
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$visible;
        },
        set: function(value) {
          this.$setVisible(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setVisible = function(value) {
        var self = this;
        if (self.$visible == value) {
          return;
        }
        self.$visible = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setVisible(value);
        } else {
          self.$updateRenderMode();
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "cacheAsBitmap", {
        /**
         * If set to true, Egret runtime caches an internal bitmap representation of the display object. This caching can
         * increase performance for display objects that contain complex vector content. After you set the cacheAsBitmap
         * property to true, the rendering does not change, however the display object performs pixel snapping automatically.
         * The execution speed can be significantly faster depending on the complexity of the content.The cacheAsBitmap
         * property is best used with display objects that have mostly static content and that do not scale and rotate frequently.<br/>
         * Note: The display object will not create the bitmap caching when the memory exceeds the upper limit,even if you set it to true.
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 如果设置为 true，则 Egret 运行时将缓存显示对象的内部位图表示形式。此缓存可以提高包含复杂矢量内容的显示对象的性能。
         * 将 cacheAsBitmap 属性设置为 true 后，呈现并不更改，但是，显示对象将自动执行像素贴紧。执行速度可能会大大加快，
         * 具体取决于显示对象内容的复杂性。最好将 cacheAsBitmap 属性与主要具有静态内容且不频繁缩放或旋转的显示对象一起使用。<br/>
         * 注意：在内存超过上限的情况下，即使将 cacheAsBitmap 属性设置为 true，显示对象也不使用位图缓存。
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$cacheAsBitmap;
        },
        set: function(value) {
          var self = this;
          self.$cacheAsBitmap = value;
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setCacheAsBitmap(value);
          } else {
            self.$setHasDisplayList(value);
          }
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setHasDisplayList = function(value) {
        var self = this;
        var hasDisplayList = !!self.$displayList;
        if (hasDisplayList == value) {
          return;
        }
        if (value) {
          var displayList = egret2.sys.DisplayList.create(self);
          if (displayList) {
            self.$displayList = displayList;
            self.$cacheDirty = true;
          }
        } else {
          self.$displayList = null;
        }
      };
      DisplayObject2.prototype.$cacheDirtyUp = function() {
        var p = this.$parent;
        if (p && !p.$cacheDirty) {
          p.$cacheDirty = true;
          p.$cacheDirtyUp();
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "alpha", {
        /**
         * Indicates the alpha transparency value of the object specified. Valid values are 0 (fully transparent) to 1 (fully opaque).
         * The default value is 1. Display objects with alpha set to 0 are active, even though they are invisible.
         * @default 1
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示指定对象的 Alpha 透明度值。
         * 有效值为 0（完全透明）到 1（完全不透明）。alpha 设置为 0 的显示对象是可触摸的，即使它们不可见。
         * @default 1
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$alpha;
        },
        set: function(value) {
          this.$setAlpha(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setAlpha = function(value) {
        var self = this;
        if (self.$alpha == value) {
          return;
        }
        self.$alpha = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setAlpha(value);
        } else {
          self.$updateRenderMode();
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "touchEnabled", {
        /**
         * Specifies whether this object receives touch or other user input. The default value is false, which means that
         * by default any DisplayObject instance that is on the display list cannot receive touch events. If touchEnabled is
         * set to false, the instance does not receive any touch events (or other user input events). Any children of
         * this instance on the display list are not affected. To change the touchEnabled behavior for all children of
         * an object on the display list, use DisplayObjectContainer.touchChildren.
         * @see egret.DisplayObjectContainer#touchChildren
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 指定此对象是否接收触摸或其他用户输入。默认值为 false，这表示默认情况下，显示列表上的任何 DisplayObject 实例都不会接收触摸事件或
         * 其他用户输入事件。如果将 touchEnabled 设置为 false，则实例将不接收任何触摸事件（或其他用户输入事件）。显示列表上的该实例的任
         * 何子级都不会受到影响。要更改显示列表上对象的所有子级的 touchEnabled 行为，请使用 DisplayObjectContainer.touchChildren。
         * @see egret.DisplayObjectContainer#touchChildren
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getTouchEnabled();
        },
        set: function(value) {
          this.$setTouchEnabled(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$getTouchEnabled = function() {
        return this.$touchEnabled;
      };
      DisplayObject2.prototype.$setTouchEnabled = function(value) {
        this.$touchEnabled = !!value;
      };
      Object.defineProperty(DisplayObject2.prototype, "scrollRect", {
        /**
         * The scroll rectangle bounds of the display object. The display object is cropped to the size defined by the rectangle,
         * and it scrolls within the rectangle when you change the x and y properties of the scrollRect object. A scrolled display
         * object always scrolls in whole pixel increments.You can scroll an object left and right by setting the x property of
         * the scrollRect Rectangle object. You can scroll an object up and down by setting the y property of the scrollRect
         * Rectangle object. If the display object is rotated 90° and you scroll it left and right, the display object actually
         * scrolls up and down.<br/>
         *
         * Note: to change the value of a display object's scrollRect, you must make a copy of the entire scrollRect object, then copy
         * the new object into the scrollRect property of the display object.
         * @example the following code increases the x value of a display object's scrollRect
         * <pre>
         *     let myRectangle:Rectangle = myDisplayObject.scrollRect;
         *     myRectangle.x += 10;
         *     myDisplayObject.scrollRect = myRectangle;
         * </pre>
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 显示对象的滚动矩形范围。显示对象被裁切为矩形定义的大小，当您更改 scrollRect 对象的 x 和 y 属性时，它会在矩形内滚动。
         * 滚动的显示对象始终以整像素为增量进行滚动。您可以通过设置 scrollRect Rectangle 对象的 x 属性来左右滚动对象， 还可以通过设置
         * scrollRect 对象的 y 属性来上下滚动对象。如果显示对象旋转了 90 度，并且您左右滚动它，则实际上显示对象会上下滚动。<br/>
         *
         * 注意：要改变一个显示对象 scrollRect 属性的值，您必引用整个 scrollRect 对象，然后将它重新赋值给显示对象的 scrollRect 属性。
         * @example 以下代码改变了显示对象 scrollRect 的 x 属性值：
         * <pre>
         *     let myRectangle:Rectangle = myDisplayObject.scrollRect;
         *     myRectangle.x += 10;
         *     myDisplayObject.scrollRect = myRectangle;//设置完scrollRect的x、y、width、height值之后，一定要对myDisplayObject重新赋值scrollRect，不然会出问题。
         * </pre>
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$scrollRect;
        },
        set: function(value) {
          this.$setScrollRect(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setScrollRect = function(value) {
        var self = this;
        if (!value && !self.$scrollRect) {
          self.$updateRenderMode();
          return;
        }
        if (value) {
          if (!self.$scrollRect) {
            self.$scrollRect = new egret2.Rectangle();
          }
          self.$scrollRect.copyFrom(value);
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setScrollRect(value.x, value.y, value.width, value.height);
          }
        } else {
          self.$scrollRect = null;
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setScrollRect(0, 0, 0, 0);
          }
        }
        if (!egret2.nativeRender) {
          self.$updateRenderMode();
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "blendMode", {
        /**
         * A value from the BlendMode class that specifies which blend mode to use. Determine how a source image (new one)
         * is drawn on the target image (old one).<br/>
         * If you attempt to set this property to an invalid value, Egret runtime set the value to BlendMode.NORMAL.
         * @default egret.BlendMode.NORMAL
         * @see egret.BlendMode
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * BlendMode 枚举中的一个值，用于指定要使用的混合模式，确定如何将一个源（新的）图像绘制到目标（已有）的图像上<br/>
         * 如果尝试将此属性设置为无效值，则运行时会将此值设置为 BlendMode.NORMAL。
         * @default egret.BlendMode.NORMAL
         * @see egret.BlendMode
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return egret2.sys.numberToBlendMode(this.$blendMode);
        },
        set: function(value) {
          var self = this;
          var mode = egret2.sys.blendModeToNumber(value);
          if (self.$blendMode == mode) {
            return;
          }
          self.$blendMode = mode;
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setBlendMode(mode);
          } else {
            self.$updateRenderMode();
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "mask", {
        /**
         * The calling display object is masked by the specified mask object. To ensure that masking works when the Stage
         * is scaled, the mask display object must be in an active part of the display list. The mask object itself is not drawn.
         * Set mask to null to remove the mask. To be able to scale a mask object, it must be on the display list. To be
         * able to drag a mask object , it must be on the display list.<br/>
         * Note: A single mask object cannot be used to mask more than one calling display object. When the mask is assigned
         * to a second display object, it is removed as the mask of the first object, and that object's mask property becomes null.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 调用显示对象被指定的 mask 对象遮罩。要确保当舞台缩放时蒙版仍然有效，mask 显示对象必须处于显示列表的活动部分。
         * 但不绘制 mask 对象本身。将 mask 设置为 null 可删除蒙版。要能够缩放遮罩对象，它必须在显示列表中。要能够拖动蒙版
         * 对象，它必须在显示列表中。<br/>
         * 注意：单个 mask 对象不能用于遮罩多个执行调用的显示对象。在将 mask 分配给第二个显示对象时，会撤消其作为第一个对象的遮罩，
         * 该对象的 mask 属性将变为 null。
         *
         * 下面例子为 mask 为 Rectangle 类型对象，这种情况下，修改 mask 的值后，一定要对 myDisplayObject 重新赋值 mask，不然会出问题。
         * @example 以下代码改变了显示对象 mask 的 x 属性值：
         * <pre>
         *     let myMask:Rectangle = myDisplayObject.mask;
         *     myMask.x += 10;
         *     myDisplayObject.mask = myMask;//设置完 mask 的x、y、width、height值之后，一定要对myDisplayObject重新赋值 mask，不然会出问题。
         * </pre>
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          var self = this;
          return self.$mask ? self.$mask : self.$maskRect;
        },
        set: function(value) {
          var self = this;
          if (value === self) {
            return;
          }
          if (value) {
            if (value instanceof DisplayObject2) {
              if (value == self.$mask) {
                return;
              }
              if (value.$maskedObject) {
                value.$maskedObject.mask = null;
              }
              value.$maskedObject = self;
              self.$mask = value;
              if (!egret2.nativeRender) {
                value.$updateRenderMode();
              }
              if (self.$maskRect) {
                if (egret2.nativeRender) {
                  self.$nativeDisplayObject.setMaskRect(0, 0, 0, 0);
                }
                self.$maskRect = null;
              }
              if (egret2.nativeRender) {
                self.$nativeDisplayObject.setMask(value.$nativeDisplayObject.id);
              }
            } else {
              if (!self.$maskRect) {
                self.$maskRect = new egret2.Rectangle();
              }
              self.$maskRect.copyFrom(value);
              if (egret2.nativeRender) {
                self.$nativeDisplayObject.setMaskRect(value.x, value.y, value.width, value.height);
              }
              if (self.$mask) {
                self.$mask.$maskedObject = null;
                if (!egret2.nativeRender) {
                  self.$mask.$updateRenderMode();
                }
              }
              if (self.mask) {
                if (egret2.nativeRender) {
                  self.$nativeDisplayObject.setMask(-1);
                }
                self.$mask = null;
              }
            }
          } else {
            if (self.$mask) {
              self.$mask.$maskedObject = null;
              if (!egret2.nativeRender) {
                self.$mask.$updateRenderMode();
              }
            }
            if (self.mask) {
              if (egret2.nativeRender) {
                self.$nativeDisplayObject.setMask(-1);
              }
              self.$mask = null;
            }
            if (self.$maskRect) {
              if (egret2.nativeRender) {
                self.$nativeDisplayObject.setMaskRect(0, 0, 0, 0);
              }
              self.$maskRect = null;
            }
          }
          if (!egret2.nativeRender) {
            self.$updateRenderMode();
          }
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.$setMaskRect = function(value) {
        var self = this;
        if (!value && !self.$maskRect) {
          return;
        }
        if (value) {
          if (!self.$maskRect) {
            self.$maskRect = new egret2.Rectangle();
          }
          self.$maskRect.copyFrom(value);
        } else {
          self.$maskRect = null;
        }
      };
      DisplayObject2.prototype.$setCompositeEffects = function(value) {
        if (!this.$effects)
          this.$effects = { source: this.$forwardFilters, composited: value };
        else
          this.$effects.composited = value;
      };
      DisplayObject2.prototype.$setSourceEffects = function(value) {
        if (!this.$effects)
          this.$effects = { source: value, composited: this.$filters };
        else
          this.$effects.source = value;
      };
      DisplayObject2.prototype.$invalidateEffectCache = function() {
        var p = this.$parent;
        if (p && !p.$cacheDirty) {
          p.$cacheDirty = true;
          p.$cacheDirtyUp();
        }
        var maskedObject = this.$maskedObject;
        if (maskedObject && !maskedObject.$cacheDirty) {
          maskedObject.$cacheDirty = true;
          maskedObject.$cacheDirtyUp();
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "filters", {
        /**
         * An indexed array that contains each filter object currently associated with the display object.
         * @version Egret 3.1.0
         * @platform Web
         * @language en_US
         */
        /**
         * 包含当前与显示对象关联的每个滤镜对象的索引数组。
         * @version Egret 3.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$effects ? this.$effects.composited : this.$filters;
        },
        set: function(value) {
          this.SetFilters(value);
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "compositeFilters", {
        /** filters 的别名；两个属性共用状态，以后一次赋值为准。 */
        get: function() {
          return this.filters;
        },
        set: function(value) {
          this.SetFilters(value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.SetFilters = function(value) {
        var self = this;
        var filters = self.$filters;
        if (!filters && !value) {
          self.$filters = value;
          self.$setCompositeEffects(value);
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setFilters(null);
          } else {
            self.$updateRenderMode();
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
          return;
        }
        if (value && value.length) {
          value = value.concat();
          self.$filters = value;
          self.$setCompositeEffects(value);
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setFilters(value);
          }
        } else {
          self.$filters = value;
          self.$setCompositeEffects(value);
          if (egret2.nativeRender) {
            self.$nativeDisplayObject.setFilters(null);
          }
        }
        if (!egret2.nativeRender) {
          self.$updateRenderMode();
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(DisplayObject2.prototype, "forwardFilters", {
        /**
         * 前向滤镜组 -- 在绘制时取代默认shader执行，不会像filters在绘制完之后执行
         *
         * @  目前只能支持一个，传多个默认使用第一个，后续可能扩展为多个
         *
         * @version Egret 3.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$effects ? this.$effects.source : this.$forwardFilters;
        },
        set: function(value) {
          this.$forwardFilters = value && value.length ? value.concat() : value;
          this.$setSourceEffects(this.$forwardFilters);
          this.$invalidateEffectCache();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "sourceFilters", {
        /** 源纹理效果；当前阶段只绘制数组中的第一个滤镜。 */
        get: function() {
          return this.forwardFilters;
        },
        set: function(value) {
          this.forwardFilters = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DisplayObject2.prototype, "extraTextures", {
        /**
         * 额外纹理组 -- 如果应用前向滤镜，会从第三个纹理单元开始绑定额外纹理组中的所有纹理
         * @version Egret 3.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$extraTextures;
        },
        set: function(value) {
          this.$extraTextures = value && value.length ? value.concat() : value;
          this.$invalidateEffectCache();
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.getTransformedBounds = function(targetCoordinateSpace, resultRect) {
        targetCoordinateSpace = targetCoordinateSpace || this;
        return this.$getTransformedBounds(targetCoordinateSpace, resultRect);
      };
      DisplayObject2.prototype.getBounds = function(resultRect, calculateAnchor) {
        if (calculateAnchor === void 0) {
          calculateAnchor = true;
        }
        var self = this;
        resultRect = self.$getTransformedBounds(self, resultRect);
        if (calculateAnchor) {
          if (self.$anchorOffsetX != 0) {
            resultRect.x -= self.$anchorOffsetX;
          }
          if (self.$anchorOffsetY != 0) {
            resultRect.y -= self.$anchorOffsetY;
          }
        }
        return resultRect;
      };
      DisplayObject2.prototype.$getTransformedBounds = function(targetCoordinateSpace, resultRect) {
        var self = this;
        var bounds = self.$getOriginalBounds();
        if (!resultRect) {
          resultRect = new egret2.Rectangle();
        }
        resultRect.copyFrom(bounds);
        if (targetCoordinateSpace == self) {
          return resultRect;
        }
        var m;
        if (targetCoordinateSpace) {
          m = egret2.$TempMatrix;
          var invertedTargetMatrix = targetCoordinateSpace.$getInvertedConcatenatedMatrix();
          invertedTargetMatrix.$preMultiplyInto(self.$getConcatenatedMatrix(), m);
        } else {
          m = self.$getConcatenatedMatrix();
        }
        m.$transformBounds(resultRect);
        return resultRect;
      };
      DisplayObject2.prototype.globalToLocal = function(stageX, stageY, resultPoint) {
        if (stageX === void 0) {
          stageX = 0;
        }
        if (stageY === void 0) {
          stageY = 0;
        }
        if (egret2.nativeRender) {
          egret_native.updateNativeRender();
          var result = egret_native.nrGlobalToLocal(this.$nativeDisplayObject.id, stageX, stageY);
          var arr = result.split(",");
          var x = parseFloat(arr[0]);
          var y = parseFloat(arr[1]);
          if (resultPoint) {
            resultPoint.setTo(x, y);
          } else {
            resultPoint = new egret2.Point(x, y);
          }
          return resultPoint;
        } else {
          var m = this.$getInvertedConcatenatedMatrix();
          return m.transformPoint(stageX, stageY, resultPoint);
        }
      };
      DisplayObject2.prototype.localToGlobal = function(localX, localY, resultPoint) {
        if (localX === void 0) {
          localX = 0;
        }
        if (localY === void 0) {
          localY = 0;
        }
        if (egret2.nativeRender) {
          egret_native.updateNativeRender();
          var result = egret_native.nrLocalToGlobal(this.$nativeDisplayObject.id, localX, localY);
          var arr = result.split(",");
          var x = parseFloat(arr[0]);
          var y = parseFloat(arr[1]);
          if (resultPoint) {
            resultPoint.setTo(x, y);
          } else {
            resultPoint = new egret2.Point(x, y);
          }
          return resultPoint;
        } else {
          var m = this.$getConcatenatedMatrix();
          return m.transformPoint(localX, localY, resultPoint);
        }
      };
      DisplayObject2.prototype.$getOriginalBounds = function() {
        var self = this;
        var bounds = self.$getContentBounds();
        self.$measureChildBounds(bounds);
        var offset = self.$measureFiltersOffset(false);
        if (offset) {
          bounds.x += offset.minX;
          bounds.y += offset.minY;
          bounds.width += -offset.minX + offset.maxX;
          bounds.height += -offset.minY + offset.maxY;
        }
        return bounds;
      };
      DisplayObject2.prototype.$measureChildBounds = function(bounds) {
      };
      DisplayObject2.prototype.$getContentBounds = function() {
        var bounds = egret2.$TempRectangle;
        bounds.setEmpty();
        this.$measureContentBounds(bounds);
        return bounds;
      };
      DisplayObject2.prototype.$measureContentBounds = function(bounds) {
      };
      DisplayObject2.prototype.$getRenderNode = function() {
        var self = this;
        var node = self.$renderNode;
        if (!node) {
          return null;
        }
        if (self.$renderDirty) {
          node.cleanBeforeRender();
          self.$updateRenderNode();
          self.$renderDirty = false;
          node = self.$renderNode;
        }
        return node;
      };
      DisplayObject2.prototype.$updateRenderMode = function() {
        var self = this;
        if (!self.$visible || self.$alpha <= 0 || self.$maskedObject) {
          self.$renderMode = 1;
        } else if (self.filters && self.filters.length > 0) {
          self.$renderMode = 2;
        } else if (self.$blendMode !== 0 || self.$mask && self.$mask.$stage) {
          self.$renderMode = 3;
        } else if (self.$scrollRect || self.$maskRect) {
          self.$renderMode = 4;
        } else {
          self.$renderMode = null;
        }
      };
      DisplayObject2.prototype.$measureFiltersOffset = function(fromParent) {
        var display = this;
        var minX = 0;
        var minY = 0;
        var maxX = 0;
        var maxY = 0;
        while (display) {
          var filters = display.$filters;
          if (filters && filters.length) {
            var length_1 = filters.length;
            for (var i2 = 0; i2 < length_1; i2++) {
              var filter = filters[i2];
              if (filter.type == "blur") {
                var offsetX = filter.blurX;
                var offsetY = filter.blurY;
                minX -= offsetX;
                minY -= offsetY;
                maxX += offsetX;
                maxY += offsetY;
              } else if (filter.type == "glow") {
                var offsetX = filter.blurX;
                var offsetY = filter.blurY;
                minX -= offsetX;
                minY -= offsetY;
                maxX += offsetX;
                maxY += offsetY;
                var distance = filter.distance || 0;
                var angle = filter.angle || 0;
                var distanceX = 0;
                var distanceY = 0;
                if (distance != 0) {
                  distanceX = distance * egret2.NumberUtils.cos(angle);
                  if (distanceX > 0) {
                    distanceX = Math.ceil(distanceX);
                  } else {
                    distanceX = Math.floor(distanceX);
                  }
                  distanceY = distance * egret2.NumberUtils.sin(angle);
                  if (distanceY > 0) {
                    distanceY = Math.ceil(distanceY);
                  } else {
                    distanceY = Math.floor(distanceY);
                  }
                  minX += distanceX;
                  maxX += distanceX;
                  minY += distanceY;
                  maxY += distanceY;
                }
              } else if (filter.type == "custom") {
                var padding = filter.padding;
                minX -= padding;
                minY -= padding;
                maxX += padding;
                maxY += padding;
              }
            }
          }
          if (fromParent) {
            display = display.$parent;
          } else {
            display = null;
          }
        }
        minX = Math.min(minX, 0);
        minY = Math.min(minY, 0);
        maxX = Math.max(maxX, 0);
        maxY = Math.max(maxY, 0);
        return { minX, minY, maxX, maxY };
      };
      DisplayObject2.prototype.$getConcatenatedMatrixAt = function(root, matrix) {
        var invertMatrix = root.$getInvertedConcatenatedMatrix();
        if (invertMatrix.a === 0 || invertMatrix.d === 0) {
          var target = this;
          var rootLevel = root.$nestLevel;
          matrix.identity();
          while (target.$nestLevel > rootLevel) {
            var rect = target.$scrollRect;
            if (rect) {
              matrix.concat(egret2.$TempMatrix.setTo(1, 0, 0, 1, -rect.x, -rect.y));
            }
            matrix.concat(target.$getMatrix());
            target = target.$parent;
          }
        } else {
          invertMatrix.$preMultiplyInto(matrix, matrix);
        }
      };
      DisplayObject2.prototype.$updateRenderNode = function() {
      };
      DisplayObject2.prototype.$hitTest = function(stageX, stageY) {
        var self = this;
        if (!egret2.nativeRender && !self.$renderNode || !self.$visible || self.$scaleX == 0 || self.$scaleY == 0) {
          return null;
        }
        var m = self.$getInvertedConcatenatedMatrix();
        if (m.a == 0 && m.b == 0 && m.c == 0 && m.d == 0) {
          return null;
        }
        var bounds = self.$getContentBounds();
        var localX = m.a * stageX + m.c * stageY + m.tx;
        var localY = m.b * stageX + m.d * stageY + m.ty;
        if (bounds.contains(localX, localY)) {
          if (!self.$children) {
            var rect = self.$scrollRect ? self.$scrollRect : self.$maskRect;
            if (rect && !rect.contains(localX, localY)) {
              return null;
            }
            if (self.$mask && !self.$mask.$hitTest(stageX, stageY)) {
              return null;
            }
          }
          return self;
        }
        return null;
      };
      DisplayObject2.prototype.hitTestPoint = function(x, y, shapeFlag) {
        var self = this;
        if (!shapeFlag) {
          if (self.$scaleX == 0 || self.$scaleY == 0) {
            return false;
          }
          var m = self.$getInvertedConcatenatedMatrix();
          var bounds = self.getBounds(null, false);
          var localX = m.a * x + m.c * y + m.tx;
          var localY = m.b * x + m.d * y + m.ty;
          if (bounds.contains(localX, localY)) {
            var rect = self.$scrollRect ? self.$scrollRect : self.$maskRect;
            if (rect && !rect.contains(localX, localY)) {
              return false;
            }
            return true;
          }
          return false;
        } else {
          var m = self.$getInvertedConcatenatedMatrix();
          var localX = m.a * x + m.c * y + m.tx;
          var localY = m.b * x + m.d * y + m.ty;
          var data = void 0;
          if (egret2.nativeRender) {
            var buffer = egret2.sys.customHitTestBuffer;
            buffer.resize(3, 3);
            egret_native.forHitTest = true;
            egret_native.activateBuffer(buffer);
            egret_native.updateNativeRender();
            egret_native.nrRenderDisplayObject2(self.$nativeDisplayObject.id, 1 - localX, 1 - localY, true);
            try {
              data = new Uint8Array(4);
              egret_native.nrGetPixels(1, 1, 1, 1, data);
            } catch (e) {
              throw new Error(egret2.sys.tr(1039));
            }
            egret_native.activateBuffer(null);
            egret_native.forHitTest = false;
            if (data[3] === 0) {
              return false;
            }
            return true;
          } else {
            var displayList = self.$displayList;
            if (displayList) {
              var buffer = displayList.renderBuffer;
              try {
                data = buffer.getPixels(localX - displayList.offsetX, localY - displayList.offsetY);
              } catch (e) {
                throw new Error(egret2.sys.tr(1039));
              }
            } else {
              var buffer = egret2.sys.customHitTestBuffer;
              buffer.resize(3, 3);
              var matrix = egret2.Matrix.create();
              matrix.identity();
              matrix.translate(1 - localX, 1 - localY);
              egret2.sys.systemRenderer.render(this, buffer, matrix, true);
              egret2.Matrix.release(matrix);
              try {
                data = buffer.getPixels(1, 1);
              } catch (e) {
                throw new Error(egret2.sys.tr(1039));
              }
            }
            if (data[3] === 0) {
              return false;
            }
            return true;
          }
        }
      };
      DisplayObject2.prototype.$addListener = function(type, listener, thisObject, useCapture, priority, dispatchOnce) {
        _super.prototype.$addListener.call(this, type, listener, thisObject, useCapture, priority, dispatchOnce);
        var isEnterFrame = type == egret2.Event.ENTER_FRAME;
        if (isEnterFrame || type == egret2.Event.RENDER) {
          var list = isEnterFrame ? DisplayObject2.$enterFrameCallBackList : DisplayObject2.$renderCallBackList;
          if (list.indexOf(this) == -1) {
            list.push(this);
          }
        }
      };
      DisplayObject2.prototype.removeEventListener = function(type, listener, thisObject, useCapture) {
        _super.prototype.removeEventListener.call(this, type, listener, thisObject, useCapture);
        var isEnterFrame = type == egret2.Event.ENTER_FRAME;
        if ((isEnterFrame || type == egret2.Event.RENDER) && !this.hasEventListener(type)) {
          var list = isEnterFrame ? DisplayObject2.$enterFrameCallBackList : DisplayObject2.$renderCallBackList;
          var index = list.indexOf(this);
          if (index !== -1) {
            list.splice(index, 1);
          }
        }
      };
      DisplayObject2.prototype.dispatchEvent = function(event) {
        if (!event.$bubbles) {
          return _super.prototype.dispatchEvent.call(this, event);
        }
        var list = this.$getPropagationList(this);
        var targetIndex = list.length * 0.5;
        event.$setTarget(this);
        this.$dispatchPropagationEvent(event, list, targetIndex);
        return !event.$isDefaultPrevented;
      };
      DisplayObject2.prototype.$getPropagationList = function(target) {
        var list = [];
        while (target) {
          list.push(target);
          target = target.$parent;
        }
        var captureList = list.concat();
        captureList.reverse();
        list = captureList.concat(list);
        return list;
      };
      DisplayObject2.prototype.$dispatchPropagationEvent = function(event, list, targetIndex) {
        var length = list.length;
        var captureIndex = targetIndex - 1;
        for (var i2 = 0; i2 < length; i2++) {
          var currentTarget = list[i2];
          event.$currentTarget = currentTarget;
          if (i2 < captureIndex)
            event.$eventPhase = 1;
          else if (i2 == targetIndex || i2 == captureIndex)
            event.$eventPhase = 2;
          else
            event.$eventPhase = 3;
          currentTarget.$notifyListener(event, i2 < targetIndex);
          if (event.$isPropagationStopped || event.$isPropagationImmediateStopped) {
            return;
          }
        }
      };
      DisplayObject2.prototype.willTrigger = function(type) {
        var parent = this;
        while (parent) {
          if (parent.hasEventListener(type))
            return true;
          parent = parent.$parent;
        }
        return false;
      };
      Object.defineProperty(DisplayObject2.prototype, "tint", {
        /**
         * Set a tint color for the current object
         * @version Egret 5.2.24
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 给当前对象设置填充色
         * @version Egret 5.2.24
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._tint;
        },
        set: function(value) {
          this._tint = value;
          this.$tintRGB = (value >> 16) + (value & 65280) + ((value & 255) << 16);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.prototype.sortChildren = function() {
        this.$sortDirty = false;
      };
      Object.defineProperty(DisplayObject2.prototype, "zIndex", {
        /**
         * the z-order (front-to-back order) of the object
         * @version Egret 5.2.24
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 设置对象的 Z 轴顺序（前后顺序）
         * @version Egret 5.2.24
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._zIndex;
        },
        set: function(value) {
          this._zIndex = value;
          if (this.parent) {
            this.parent.$sortDirty = true;
          }
        },
        enumerable: true,
        configurable: true
      });
      DisplayObject2.defaultTouchEnabled = false;
      DisplayObject2.$enterFrameCallBackList = [];
      DisplayObject2.$renderCallBackList = [];
      return DisplayObject2;
    })(egret2.EventDispatcher);
    egret2.DisplayObject = DisplayObject;
    __reflect(DisplayObject.prototype, "egret.DisplayObject");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.$TextureScaleFactor = 1;
    var Texture2 = (function(_super) {
      __extends(Texture3, _super);
      function Texture3() {
        var _this = _super.call(this) || this;
        _this.disposeBitmapData = true;
        _this.$bitmapX = 0;
        _this.$bitmapY = 0;
        _this.$bitmapWidth = 0;
        _this.$bitmapHeight = 0;
        _this.$offsetX = 0;
        _this.$offsetY = 0;
        _this.$textureWidth = 0;
        _this.$textureHeight = 0;
        _this.$sourceWidth = 0;
        _this.$sourceHeight = 0;
        _this.$bitmapData = null;
        _this.$ktxData = null;
        _this.$rotated = false;
        return _this;
      }
      Object.defineProperty(Texture3.prototype, "textureWidth", {
        /**
         * Texture width, read only
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 纹理宽度，只读属性，不可以设置
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getTextureWidth();
        },
        enumerable: true,
        configurable: true
      });
      Texture3.prototype.$getTextureWidth = function() {
        return this.$textureWidth;
      };
      Object.defineProperty(Texture3.prototype, "textureHeight", {
        /**
         * Texture height, read only
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 纹理高度，只读属性，不可以设置
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getTextureHeight();
        },
        enumerable: true,
        configurable: true
      });
      Texture3.prototype.$getTextureHeight = function() {
        return this.$textureHeight;
      };
      Texture3.prototype.$getScaleBitmapWidth = function() {
        return this.$bitmapWidth * egret2.$TextureScaleFactor;
      };
      Texture3.prototype.$getScaleBitmapHeight = function() {
        return this.$bitmapHeight * egret2.$TextureScaleFactor;
      };
      Object.defineProperty(Texture3.prototype, "bitmapData", {
        /**
         * The BitmapData object being referenced.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 被引用的 BitmapData 对象。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$bitmapData;
        },
        set: function(value) {
          this.$ktxData = null;
          this._setBitmapData(value);
        },
        enumerable: true,
        configurable: true
      });
      Texture3.prototype._setBitmapData = function(value) {
        this.$bitmapData = value;
        var scale = egret2.$TextureScaleFactor;
        var w = value.width * scale;
        var h = value.height * scale;
        this.$initData(0, 0, w, h, 0, 0, w, h, value.width, value.height);
      };
      Object.defineProperty(Texture3.prototype, "ktxData", {
        /**
         * The KTX object being referenced.
        * @version Egret 5.2.21
        * @platform Web,Native
        * @language en_US
        */
        /**
         * 被引用的 KTXData 对象。
         * @version Egret 5.2.21
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$ktxData;
        },
        set: function(data) {
          this._setKtxData(data);
        },
        enumerable: true,
        configurable: true
      });
      Texture3.prototype._setKtxData = function(value) {
        if (!value) {
          egret2.error("ktx data is null");
          return;
        }
        if (value == this.$ktxData) {
          return;
        }
        var ktx = new egret2.KTXContainer(value, 1);
        if (ktx.isInvalid) {
          egret2.error("ktx data is invalid");
          return;
        }
        this.$ktxData = value;
        var bitmapData = new egret2.BitmapData(value);
        bitmapData.format = "ktx";
        ktx.uploadLevels(bitmapData, false);
        this._setBitmapData(bitmapData);
      };
      Texture3.prototype.$initData = function(bitmapX, bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, textureWidth, textureHeight, sourceWidth, sourceHeight, rotated) {
        if (rotated === void 0) {
          rotated = false;
        }
        var scale = egret2.$TextureScaleFactor;
        this.$bitmapX = bitmapX / scale;
        this.$bitmapY = bitmapY / scale;
        this.$bitmapWidth = bitmapWidth / scale;
        this.$bitmapHeight = bitmapHeight / scale;
        this.$offsetX = offsetX;
        this.$offsetY = offsetY;
        this.$textureWidth = textureWidth;
        this.$textureHeight = textureHeight;
        this.$sourceWidth = sourceWidth;
        this.$sourceHeight = sourceHeight;
        this.$rotated = rotated;
        egret2.BitmapData.$invalidate(this.$bitmapData);
      };
      Texture3.prototype.getPixel32 = function(x, y) {
        throw new Error();
      };
      Texture3.prototype.getPixels = function(x, y, width, height) {
        if (width === void 0) {
          width = 1;
        }
        if (height === void 0) {
          height = 1;
        }
        throw new Error();
      };
      Texture3.prototype.toDataURL = function(type, rect, encoderOptions) {
        throw new Error();
      };
      Texture3.prototype.saveToFile = function(type, filePath, rect) {
        throw new Error();
      };
      Texture3.prototype.dispose = function() {
        if (this.$bitmapData) {
          if (this.disposeBitmapData) {
            this.$bitmapData.$dispose();
          }
          this.$bitmapData = null;
        }
      };
      return Texture3;
    })(egret2.HashObject);
    egret2.Texture = Texture2;
    __reflect(Texture2.prototype, "egret.Texture");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Event = (function(_super) {
      __extends(Event2, _super);
      function Event2(type, bubbles, cancelable, data) {
        var _this = _super.call(this) || this;
        _this.$eventPhase = 2;
        _this.$currentTarget = null;
        _this.$target = null;
        _this.$isDefaultPrevented = false;
        _this.$isPropagationStopped = false;
        _this.$isPropagationImmediateStopped = false;
        _this.$type = type;
        _this.$bubbles = !!bubbles;
        _this.$cancelable = !!cancelable;
        _this.data = data;
        return _this;
      }
      Object.defineProperty(Event2.prototype, "type", {
        /**
         * The type of event. The type is case-sensitive.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件的类型。类型区分大小写。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$type;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Event2.prototype, "bubbles", {
        /**
         * Indicates whether an event is a bubbling event.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示事件是否为冒泡事件。如果事件可以冒泡，则此值为 true；否则为 false。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$bubbles;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Event2.prototype, "cancelable", {
        /**
         * Indicates whether the behavior associated with the event can be prevented. If the behavior can be
         * canceled, this value is true; otherwise it is false.
         * @see #preventDefault()
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示是否可以阻止与事件相关联的行为。如果可以取消该行为，则此值为 true；否则为 false。
         * @see #preventDefault()
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$cancelable;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Event2.prototype, "eventPhase", {
        /**
         * The current phase in the event flow. This property can contain the following numeric values:
         * The capture phase (EventPhase.CAPTURING_PHASE).
         * The target phase (EventPhase.AT_TARGET)
         * The bubbling phase (EventPhase.BUBBLING_PHASE).
         * @see egret.EventPhase
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件流中的当前阶段。此属性可以包含以下数值：
         * 捕获阶段 (EventPhase.CAPTURING_PHASE)。
         * 目标阶段 (EventPhase.AT_TARGET)。
         * 冒泡阶段 (EventPhase.BUBBLING_PHASE)。
         * @see egret.EventPhase
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$eventPhase;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Event2.prototype, "currentTarget", {
        /**
         * The object that is actively processing the Event object with an event listener. For example, if a
         * user clicks an OK button, the current target could be the node containing that button or one of its ancestors
         * that has registered an event listener for that event.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 当前正在使用某个事件侦听器处理 Event 对象的对象。例如，如果用户单击“确定”按钮，
         * 则当前目标可以是包含该按钮的节点，也可以是它的已为该事件注册了事件侦听器的始祖之一。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$currentTarget;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Event2.prototype, "target", {
        /**
         * The event target. This property contains the target node. For example, if a user clicks an OK button,
         * the target node is the display list node containing that button.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件目标。此属性包含目标节点。例如，如果用户单击“确定”按钮，则目标节点就是包含该按钮的显示列表节点。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$target;
        },
        enumerable: true,
        configurable: true
      });
      Event2.prototype.$setTarget = function(target) {
        this.$target = target;
        return true;
      };
      Event2.prototype.isDefaultPrevented = function() {
        return this.$isDefaultPrevented;
      };
      Event2.prototype.preventDefault = function() {
        if (this.$cancelable)
          this.$isDefaultPrevented = true;
      };
      Event2.prototype.stopPropagation = function() {
        if (this.$bubbles)
          this.$isPropagationStopped = true;
      };
      Event2.prototype.stopImmediatePropagation = function() {
        if (this.$bubbles)
          this.$isPropagationImmediateStopped = true;
      };
      Event2.prototype.clean = function() {
        this.data = this.$currentTarget = null;
        this.$setTarget(null);
      };
      Event2.dispatchEvent = function(target, type, bubbles, data) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        var event = Event2.create(Event2, type, bubbles);
        var props = Event2._getPropertyData(Event2);
        if (data != void 0) {
          props.data = data;
        }
        var result = target.dispatchEvent(event);
        Event2.release(event);
        return result;
      };
      Event2._getPropertyData = function(EventClass) {
        var props = EventClass._props;
        if (!props)
          props = EventClass._props = {};
        return props;
      };
      Event2.create = function(EventClass, type, bubbles, cancelable) {
        var eventPool;
        var hasEventPool = EventClass.hasOwnProperty("eventPool");
        if (hasEventPool) {
          eventPool = EventClass.eventPool;
        }
        if (!eventPool) {
          eventPool = EventClass.eventPool = [];
        }
        if (eventPool.length) {
          var event_2 = eventPool.pop();
          event_2.$type = type;
          event_2.$bubbles = !!bubbles;
          event_2.$cancelable = !!cancelable;
          event_2.$isDefaultPrevented = false;
          event_2.$isPropagationStopped = false;
          event_2.$isPropagationImmediateStopped = false;
          event_2.$eventPhase = 2;
          return event_2;
        }
        return new EventClass(type, bubbles, cancelable);
      };
      Event2.release = function(event) {
        event.clean();
        var EventClass = Object.getPrototypeOf(event).constructor;
        EventClass.eventPool.push(event);
      };
      Event2.ADDED_TO_STAGE = "addedToStage";
      Event2.REMOVED_FROM_STAGE = "removedFromStage";
      Event2.ADDED = "added";
      Event2.REMOVED = "removed";
      Event2.ENTER_FRAME = "enterFrame";
      Event2.RENDER = "render";
      Event2.RESIZE = "resize";
      Event2.CHANGE = "change";
      Event2.CHANGING = "changing";
      Event2.COMPLETE = "complete";
      Event2.LOOP_COMPLETE = "loopComplete";
      Event2.FOCUS_IN = "focusIn";
      Event2.FOCUS_OUT = "focusOut";
      Event2.ENDED = "ended";
      Event2.ACTIVATE = "activate";
      Event2.DEACTIVATE = "deactivate";
      Event2.CLOSE = "close";
      Event2.CONNECT = "connect";
      Event2.LEAVE_STAGE = "leaveStage";
      Event2.SOUND_COMPLETE = "soundComplete";
      return Event2;
    })(egret2.HashObject);
    egret2.Event = Event;
    __reflect(Event.prototype, "egret.Event");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function _getString(code) {
      var params = [];
      for (var _i = 1; _i < arguments.length; _i++) {
        params[_i - 1] = arguments[_i];
      }
      return egret2.sys.tr.apply(egret2.sys, arguments);
    }
    egret2.getString = _getString;
    function _error(code) {
      var params = [];
      for (var _i = 1; _i < arguments.length; _i++) {
        params[_i - 1] = arguments[_i];
      }
      var text = egret2.sys.tr.apply(null, arguments);
      if (true) {
        egret2.sys.$errorToFPS("Error #" + code + ": " + text);
      }
      throw new Error("#" + code + ": " + text);
    }
    egret2.$error = _error;
    function _warn(code) {
      var params = [];
      for (var _i = 1; _i < arguments.length; _i++) {
        params[_i - 1] = arguments[_i];
      }
      var text = egret2.sys.tr.apply(null, arguments);
      if (true) {
        egret2.sys.$warnToFPS("Warning #" + code + ": " + text);
      }
      egret2.warn("Warning #" + code + ": " + text);
    }
    egret2.$warn = _warn;
    function _markReadOnly(instance, property, isProperty) {
      if (isProperty === void 0) {
        isProperty = true;
      }
      var data = Object.getOwnPropertyDescriptor(isProperty ? instance.prototype : instance, property);
      if (data == null) {
        console.log(instance);
        return;
      }
      data.set = function(value) {
        if (isProperty) {
          egret2.$warn(1010, egret2.getQualifiedClassName(instance), property);
        } else {
          egret2.$warn(1014, egret2.getQualifiedClassName(instance), property);
        }
      };
      Object.defineProperty(instance.prototype, property, data);
    }
    function markCannotUse(instance, property, defaultValue) {
      Object.defineProperty(instance.prototype, property, {
        get: function() {
          egret2.$warn(1009, egret2.getQualifiedClassName(instance), property);
          return defaultValue;
        },
        set: function(value) {
          egret2.$error(1009, egret2.getQualifiedClassName(instance), property);
        },
        enumerable: true,
        configurable: true
      });
    }
    egret2.$markCannotUse = markCannotUse;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var pointPool = [];
    var DEG_TO_RAD2 = Math.PI / 180;
    var Point = (function(_super) {
      __extends(Point2, _super);
      function Point2(x, y) {
        if (x === void 0) {
          x = 0;
        }
        if (y === void 0) {
          y = 0;
        }
        var _this = _super.call(this) || this;
        _this.x = x;
        _this.y = y;
        return _this;
      }
      Point2.release = function(point) {
        if (!point) {
          return;
        }
        pointPool.push(point);
      };
      Point2.create = function(x, y) {
        var point = pointPool.pop();
        if (!point) {
          point = new Point2();
        }
        return point.setTo(x, y);
      };
      Object.defineProperty(Point2.prototype, "length", {
        /**
         * The length of the line segment from (0,0) to this point.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 从 (0,0) 到此点的线段长度。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return Math.sqrt(this.x * this.x + this.y * this.y);
        },
        enumerable: true,
        configurable: true
      });
      Point2.prototype.setTo = function(x, y) {
        this.x = x;
        this.y = y;
        return this;
      };
      Point2.prototype.clone = function() {
        return new Point2(this.x, this.y);
      };
      Point2.prototype.equals = function(toCompare) {
        return this.x == toCompare.x && this.y == toCompare.y;
      };
      Point2.distance = function(p1, p2) {
        return Math.sqrt((p1.x - p2.x) * (p1.x - p2.x) + (p1.y - p2.y) * (p1.y - p2.y));
      };
      Point2.prototype.copyFrom = function(sourcePoint) {
        this.x = sourcePoint.x;
        this.y = sourcePoint.y;
      };
      Point2.prototype.add = function(v) {
        return new Point2(this.x + v.x, this.y + v.y);
      };
      Point2.interpolate = function(pt1, pt2, f) {
        var f1 = 1 - f;
        return new Point2(pt1.x * f + pt2.x * f1, pt1.y * f + pt2.y * f1);
      };
      Point2.prototype.normalize = function(thickness) {
        if (this.x != 0 || this.y != 0) {
          var relativeThickness = thickness / this.length;
          this.x *= relativeThickness;
          this.y *= relativeThickness;
        }
      };
      Point2.prototype.offset = function(dx, dy) {
        this.x += dx;
        this.y += dy;
      };
      Point2.polar = function(len, angle) {
        return new Point2(len * egret2.NumberUtils.cos(angle / DEG_TO_RAD2), len * egret2.NumberUtils.sin(angle / DEG_TO_RAD2));
      };
      Point2.prototype.subtract = function(v) {
        return new Point2(this.x - v.x, this.y - v.y);
      };
      Point2.prototype.toString = function() {
        return "(x=" + this.x + ", y=" + this.y + ")";
      };
      return Point2;
    })(egret2.HashObject);
    egret2.Point = Point;
    __reflect(Point.prototype, "egret.Point");
    egret2.$TempPoint = new Point();
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var DisplayObjectContainer = (function(_super) {
      __extends(DisplayObjectContainer2, _super);
      function DisplayObjectContainer2() {
        var _this = _super.call(this) || this;
        _this.$touchChildren = true;
        _this.$children = [];
        return _this;
      }
      Object.defineProperty(DisplayObjectContainer2.prototype, "numChildren", {
        /**
         * Returns the number of children of this object.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 返回此对象的子项数目。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$children.length;
        },
        enumerable: true,
        configurable: true
      });
      DisplayObjectContainer2.prototype.setChildrenSortMode = function(value) {
        if (egret2.nativeRender && this.$nativeDisplayObject.setChildrenSortMode) {
          this.$nativeDisplayObject.setChildrenSortMode(value);
        }
      };
      DisplayObjectContainer2.prototype.addChild = function(child) {
        var index = this.$children.length;
        if (child.$parent == this)
          index--;
        return this.$doAddChild(child, index);
      };
      DisplayObjectContainer2.prototype.addChildAt = function(child, index) {
        index = +index | 0;
        if (index < 0 || index >= this.$children.length) {
          index = this.$children.length;
          if (child.$parent == this) {
            index--;
          }
        }
        return this.$doAddChild(child, index);
      };
      DisplayObjectContainer2.prototype.$doAddChild = function(child, index, notifyListeners) {
        if (notifyListeners === void 0) {
          notifyListeners = true;
        }
        var self = this;
        if (true) {
          if (child == self) {
            egret2.$error(1005);
          } else if (child instanceof egret2.DisplayObjectContainer && child.contains(self)) {
            egret2.$error(1004);
          }
        }
        var host = child.$parent;
        if (host == self) {
          self.doSetChildIndex(child, index);
          return child;
        }
        if (host) {
          host.removeChild(child);
        }
        self.$children.splice(index, 0, child);
        child.$setParent(self);
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.addChildAt(child.$nativeDisplayObject.id, index);
        }
        var stage = self.$stage;
        if (stage) {
          child.$onAddToStage(stage, self.$nestLevel + 1);
        }
        if (notifyListeners) {
          child.dispatchEventWith(egret2.Event.ADDED, true);
        }
        if (stage) {
          var list = DisplayObjectContainer2.$EVENT_ADD_TO_STAGE_LIST;
          while (list.length) {
            var childAddToStage = list.shift();
            if (childAddToStage.$stage && notifyListeners) {
              childAddToStage.dispatchEventWith(egret2.Event.ADDED_TO_STAGE);
            }
          }
        }
        if (!egret2.nativeRender) {
          if (child.$maskedObject) {
            child.$maskedObject.$updateRenderMode();
          }
          if (!self.$cacheDirty) {
            self.$cacheDirty = true;
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        }
        this.$childAdded(child, index);
        return child;
      };
      DisplayObjectContainer2.prototype.contains = function(child) {
        while (child) {
          if (child == this) {
            return true;
          }
          child = child.$parent;
        }
        return false;
      };
      DisplayObjectContainer2.prototype.getChildAt = function(index) {
        index = +index | 0;
        if (index >= 0 && index < this.$children.length) {
          return this.$children[index];
        } else {
          egret2.$error(1007);
          return null;
        }
      };
      DisplayObjectContainer2.prototype.getChildIndex = function(child) {
        return this.$children.indexOf(child);
      };
      DisplayObjectContainer2.prototype.getChildByName = function(name) {
        var children = this.$children;
        var length = children.length;
        var displayObject;
        for (var i2 = 0; i2 < length; i2++) {
          displayObject = children[i2];
          if (displayObject.name == name) {
            return displayObject;
          }
        }
        return null;
      };
      DisplayObjectContainer2.prototype.removeChild = function(child) {
        var index = this.$children.indexOf(child);
        if (index >= 0) {
          return this.$doRemoveChild(index);
        } else {
          egret2.$error(1006);
          return null;
        }
      };
      DisplayObjectContainer2.prototype.removeChildAt = function(index) {
        index = +index | 0;
        if (index >= 0 && index < this.$children.length) {
          return this.$doRemoveChild(index);
        } else {
          egret2.$error(1007);
          return null;
        }
      };
      DisplayObjectContainer2.prototype.$doRemoveChild = function(index, notifyListeners) {
        if (notifyListeners === void 0) {
          notifyListeners = true;
        }
        index = +index | 0;
        var self = this;
        var children = this.$children;
        var child = children[index];
        this.$childRemoved(child, index);
        if (notifyListeners) {
          child.dispatchEventWith(egret2.Event.REMOVED, true);
        }
        if (this.$stage) {
          child.$onRemoveFromStage();
          var list = DisplayObjectContainer2.$EVENT_REMOVE_FROM_STAGE_LIST;
          while (list.length > 0) {
            var childAddToStage = list.shift();
            if (notifyListeners && childAddToStage.$hasAddToStage) {
              childAddToStage.$hasAddToStage = false;
              childAddToStage.dispatchEventWith(egret2.Event.REMOVED_FROM_STAGE);
            }
            childAddToStage.$hasAddToStage = false;
            childAddToStage.$stage = null;
          }
        }
        var displayList = this.$displayList || this.$parentDisplayList;
        child.$setParent(null);
        var indexNow = children.indexOf(child);
        if (indexNow != -1) {
          children.splice(indexNow, 1);
        }
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.removeChild(child.$nativeDisplayObject.id);
        } else {
          if (child.$maskedObject) {
            child.$maskedObject.$updateRenderMode();
          }
          if (!self.$cacheDirty) {
            self.$cacheDirty = true;
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        }
        return child;
      };
      DisplayObjectContainer2.prototype.setChildIndex = function(child, index) {
        index = +index | 0;
        if (index < 0 || index >= this.$children.length) {
          index = this.$children.length - 1;
        }
        this.doSetChildIndex(child, index);
      };
      DisplayObjectContainer2.prototype.doSetChildIndex = function(child, index) {
        var self = this;
        var lastIndex = this.$children.indexOf(child);
        if (lastIndex < 0) {
          egret2.$error(1006);
        }
        if (lastIndex == index) {
          return;
        }
        this.$childRemoved(child, lastIndex);
        this.$children.splice(lastIndex, 1);
        this.$children.splice(index, 0, child);
        this.$childAdded(child, index);
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.removeChild(child.$nativeDisplayObject.id);
          this.$nativeDisplayObject.addChildAt(child.$nativeDisplayObject.id, index);
        } else {
          if (!self.$cacheDirty) {
            self.$cacheDirty = true;
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        }
      };
      DisplayObjectContainer2.prototype.swapChildrenAt = function(index1, index2) {
        index1 = +index1 | 0;
        index2 = +index2 | 0;
        if (index1 >= 0 && index1 < this.$children.length && index2 >= 0 && index2 < this.$children.length) {
          this.doSwapChildrenAt(index1, index2);
        } else {
          egret2.$error(1007);
        }
      };
      DisplayObjectContainer2.prototype.swapChildren = function(child1, child2) {
        var index1 = this.$children.indexOf(child1);
        var index2 = this.$children.indexOf(child2);
        if (index1 == -1 || index2 == -1) {
          egret2.$error(1006);
        } else {
          this.doSwapChildrenAt(index1, index2);
        }
      };
      DisplayObjectContainer2.prototype.doSwapChildrenAt = function(index1, index2) {
        var self = this;
        if (index1 > index2) {
          var temp = index2;
          index2 = index1;
          index1 = temp;
        } else if (index1 == index2) {
          return;
        }
        var list = this.$children;
        var child1 = list[index1];
        var child2 = list[index2];
        this.$childRemoved(child1, index1);
        this.$childRemoved(child2, index2);
        list[index1] = child2;
        list[index2] = child1;
        this.$childAdded(child2, index1);
        this.$childAdded(child1, index2);
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.swapChild(index1, index2);
        } else {
          if (!self.$cacheDirty) {
            self.$cacheDirty = true;
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        }
      };
      DisplayObjectContainer2.prototype.removeChildren = function() {
        var children = this.$children;
        for (var i2 = children.length - 1; i2 >= 0; i2--) {
          this.$doRemoveChild(i2);
        }
      };
      DisplayObjectContainer2.prototype.$childAdded = function(child, index) {
      };
      DisplayObjectContainer2.prototype.$childRemoved = function(child, index) {
      };
      DisplayObjectContainer2.prototype.$onAddToStage = function(stage, nestLevel) {
        _super.prototype.$onAddToStage.call(this, stage, nestLevel);
        var children = this.$children;
        var length = children.length;
        nestLevel++;
        for (var i2 = 0; i2 < length; i2++) {
          var child = this.$children[i2];
          child.$onAddToStage(stage, nestLevel);
          if (child.$maskedObject) {
            child.$maskedObject.$updateRenderMode();
          }
        }
      };
      DisplayObjectContainer2.prototype.$onRemoveFromStage = function() {
        _super.prototype.$onRemoveFromStage.call(this);
        var children = this.$children;
        var length = children.length;
        for (var i2 = 0; i2 < length; i2++) {
          var child = children[i2];
          child.$onRemoveFromStage();
        }
      };
      DisplayObjectContainer2.prototype.$measureChildBounds = function(bounds) {
        var children = this.$children;
        var length = children.length;
        if (length == 0) {
          return;
        }
        var xMin = 0, xMax = 0, yMin = 0, yMax = 0;
        var found = false;
        for (var i2 = -1; i2 < length; i2++) {
          var childBounds = void 0;
          if (i2 == -1) {
            childBounds = bounds;
          } else {
            children[i2].getBounds(egret2.$TempRectangle);
            children[i2].$getMatrix().$transformBounds(egret2.$TempRectangle);
            childBounds = egret2.$TempRectangle;
          }
          if (childBounds.isEmpty()) {
            continue;
          }
          if (found) {
            xMin = Math.min(xMin, childBounds.x);
            xMax = Math.max(xMax, childBounds.x + childBounds.width);
            yMin = Math.min(yMin, childBounds.y);
            yMax = Math.max(yMax, childBounds.y + childBounds.height);
          } else {
            found = true;
            xMin = childBounds.x;
            xMax = xMin + childBounds.width;
            yMin = childBounds.y;
            yMax = yMin + childBounds.height;
          }
        }
        bounds.setTo(xMin, yMin, xMax - xMin, yMax - yMin);
      };
      Object.defineProperty(DisplayObjectContainer2.prototype, "touchChildren", {
        /**
         * Determines whether or not the children of the object are touch, or user input device, enabled. If an object is
         * enabled, a user can interact with it by using a touch or user input device.
         * @default true
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 确定对象的子级是否支持触摸或用户输入设备。如果对象支持触摸或用户输入设备，用户可以通过使用触摸或用户输入设备与之交互。
         * @default true
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$getTouchChildren();
        },
        set: function(value) {
          this.$setTouchChildren(!!value);
        },
        enumerable: true,
        configurable: true
      });
      DisplayObjectContainer2.prototype.$getTouchChildren = function() {
        return this.$touchChildren;
      };
      DisplayObjectContainer2.prototype.$setTouchChildren = function(value) {
        if (this.$touchChildren == value) {
          return false;
        }
        this.$touchChildren = value;
        return true;
      };
      DisplayObjectContainer2.prototype.$hitTest = function(stageX, stageY) {
        if (!this.$visible) {
          return null;
        }
        var m = this.$getInvertedConcatenatedMatrix();
        var localX = m.a * stageX + m.c * stageY + m.tx;
        var localY = m.b * stageX + m.d * stageY + m.ty;
        var rect = this.$scrollRect ? this.$scrollRect : this.$maskRect;
        if (rect && !rect.contains(localX, localY)) {
          return null;
        }
        if (this.$mask && !this.$mask.$hitTest(stageX, stageY)) {
          return null;
        }
        var children = this.$children;
        var found = false;
        var target = null;
        for (var i2 = children.length - 1; i2 >= 0; i2--) {
          var child = children[i2];
          if (child.$maskedObject) {
            continue;
          }
          target = child.$hitTest(stageX, stageY);
          if (target) {
            found = true;
            if (target.$touchEnabled) {
              break;
            } else {
              target = null;
            }
          }
        }
        if (target) {
          if (this.$touchChildren) {
            return target;
          }
          return this;
        }
        if (found) {
          return this;
        }
        return _super.prototype.$hitTest.call(this, stageX, stageY);
      };
      DisplayObjectContainer2.prototype._sortChildrenFunc = function(a, b) {
        if (a.zIndex === b.zIndex) {
          return a.$lastSortedIndex - b.$lastSortedIndex;
        }
        return a.zIndex - b.zIndex;
      };
      DisplayObjectContainer2.prototype.sortChildren = function() {
        _super.prototype.sortChildren.call(this);
        this.$sortDirty = false;
        var sortRequired = false;
        var children = this.$children;
        var child = null;
        for (var i2 = 0, j = children.length; i2 < j; ++i2) {
          child = children[i2];
          child.$lastSortedIndex = i2;
          if (!sortRequired && child.zIndex !== 0) {
            sortRequired = true;
          }
        }
        if (sortRequired && children.length > 1) {
          children.sort(this._sortChildrenFunc);
        }
      };
      DisplayObjectContainer2.$EVENT_ADD_TO_STAGE_LIST = [];
      DisplayObjectContainer2.$EVENT_REMOVE_FROM_STAGE_LIST = [];
      return DisplayObjectContainer2;
    })(egret2.DisplayObject);
    egret2.DisplayObjectContainer = DisplayObjectContainer;
    __reflect(DisplayObjectContainer.prototype, "egret.DisplayObjectContainer");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var SpriteSheet = (function(_super) {
      __extends(SpriteSheet2, _super);
      function SpriteSheet2(texture) {
        var _this = _super.call(this) || this;
        _this._bitmapX = 0;
        _this._bitmapY = 0;
        _this._textureMap = egret2.createMap();
        _this.$texture = texture;
        _this._bitmapX = texture.$bitmapX - texture.$offsetX;
        _this._bitmapY = texture.$bitmapY - texture.$offsetY;
        return _this;
      }
      SpriteSheet2.prototype.getTexture = function(name) {
        return this._textureMap[name];
      };
      SpriteSheet2.prototype.createTexture = function(name, bitmapX, bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, textureWidth, textureHeight) {
        if (offsetX === void 0) {
          offsetX = 0;
        }
        if (offsetY === void 0) {
          offsetY = 0;
        }
        if (textureWidth === void 0) {
          textureWidth = offsetX + bitmapWidth;
        }
        if (textureHeight === void 0) {
          textureHeight = offsetY + bitmapHeight;
        }
        var texture = new egret2.Texture();
        texture.disposeBitmapData = false;
        texture.$bitmapData = this.$texture.$bitmapData;
        texture.$initData(this._bitmapX + bitmapX, this._bitmapY + bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, textureWidth, textureHeight, this.$texture.$sourceWidth, this.$texture.$sourceHeight);
        this._textureMap[name] = texture;
        return texture;
      };
      SpriteSheet2.prototype.dispose = function() {
        if (this.$texture) {
          this.$texture.dispose();
        }
      };
      return SpriteSheet2;
    })(egret2.HashObject);
    egret2.SpriteSheet = SpriteSheet;
    __reflect(SpriteSheet.prototype, "egret.SpriteSheet");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.$locale_strings = egret2.$locale_strings || {};
    egret2.$language = "en_US";
  })(egret || (egret = {}));
  (function(egret2) {
    var sys;
    (function(sys2) {
      function tr(code) {
        var args = [];
        for (var _i = 1; _i < arguments.length; _i++) {
          args[_i - 1] = arguments[_i];
        }
        var text = egret2.$locale_strings[egret2.$language][code];
        if (!text) {
          return "{" + code + "}";
        }
        var length = args.length;
        for (var i2 = 0; i2 < length; i2++) {
          text = text.replace("{" + i2 + "}", args[i2]);
        }
        return text;
      }
      sys2.tr = tr;
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Bitmap = (function(_super) {
      __extends(Bitmap2, _super);
      function Bitmap2(value) {
        var _this = _super.call(this) || this;
        _this.$texture = null;
        _this.$bitmapData = null;
        _this.$bitmapX = 0;
        _this.$bitmapY = 0;
        _this.$bitmapWidth = 0;
        _this.$bitmapHeight = 0;
        _this.$offsetX = 0;
        _this.$offsetY = 0;
        _this.$textureWidth = 0;
        _this.$textureHeight = 0;
        _this.$sourceWidth = 0;
        _this.$sourceHeight = 0;
        _this.$smoothing = Bitmap2.defaultSmoothing;
        _this.$explicitBitmapWidth = NaN;
        _this.$explicitBitmapHeight = NaN;
        _this.$scale9Grid = null;
        _this.$fillMode = "scale";
        _this._pixelHitTest = false;
        _this.$renderNode = new egret2.sys.NormalBitmapNode();
        _this.$setTexture(value);
        if (value) {
          _this.$renderNode.rotated = value.$rotated;
        }
        return _this;
      }
      Bitmap2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          1
          /* BITMAP */
        );
      };
      Bitmap2.prototype.$onAddToStage = function(stage, nestLevel) {
        _super.prototype.$onAddToStage.call(this, stage, nestLevel);
        var texture = this.$texture;
        if (texture && texture.$bitmapData) {
          egret2.BitmapData.$addDisplayObject(this, texture.$bitmapData);
        }
      };
      Bitmap2.prototype.$onRemoveFromStage = function() {
        _super.prototype.$onRemoveFromStage.call(this);
        var texture = this.$texture;
        if (texture) {
          egret2.BitmapData.$removeDisplayObject(this, texture.$bitmapData);
        }
      };
      Object.defineProperty(Bitmap2.prototype, "texture", {
        /**
         * The Texture object being referenced.
         * If you pass the constructor of type BitmapData or last set for bitmapData, this value returns null.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 被引用的 Texture 对象。
         * 如果传入构造函数的类型为 BitmapData 或者最后设置的为 bitmapData，则此值返回 null。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$texture;
        },
        set: function(value) {
          var self = this;
          self.$setTexture(value);
          if (value && self.$renderNode) {
            self.$renderNode.rotated = value.$rotated;
          }
        },
        enumerable: true,
        configurable: true
      });
      Bitmap2.prototype.$setTexture = function(value) {
        var self = this;
        var oldTexture = self.$texture;
        if (value == oldTexture) {
          return false;
        }
        self.$texture = value;
        if (value) {
          self.$refreshImageData();
        } else {
          if (oldTexture) {
            egret2.BitmapData.$removeDisplayObject(self, oldTexture.$bitmapData);
          }
          self.setImageData(null, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
          self.$renderDirty = true;
          var p_1 = self.$parent;
          if (p_1 && !p_1.$cacheDirty) {
            p_1.$cacheDirty = true;
            p_1.$cacheDirtyUp();
          }
          var maskedObject_1 = self.$maskedObject;
          if (maskedObject_1 && !maskedObject_1.$cacheDirty) {
            maskedObject_1.$cacheDirty = true;
            maskedObject_1.$cacheDirtyUp();
          }
          if (egret2.nativeRender) {
            this.setBitmapDataToWasm(null);
          }
          return true;
        }
        if (self.$stage) {
          if (oldTexture && oldTexture.$bitmapData) {
            var oldHashCode = oldTexture.$bitmapData.hashCode;
            var newHashCode = value.$bitmapData ? value.$bitmapData.hashCode : -1;
            if (oldHashCode == newHashCode) {
              self.$renderDirty = true;
              var p_2 = self.$parent;
              if (p_2 && !p_2.$cacheDirty) {
                p_2.$cacheDirty = true;
                p_2.$cacheDirtyUp();
              }
              var maskedObject_2 = self.$maskedObject;
              if (maskedObject_2 && !maskedObject_2.$cacheDirty) {
                maskedObject_2.$cacheDirty = true;
                maskedObject_2.$cacheDirtyUp();
              }
              return true;
            }
            egret2.BitmapData.$removeDisplayObject(self, oldTexture.$bitmapData);
          }
          egret2.BitmapData.$addDisplayObject(self, value.$bitmapData);
        }
        self.$renderDirty = true;
        var p = self.$parent;
        if (p && !p.$cacheDirty) {
          p.$cacheDirty = true;
          p.$cacheDirtyUp();
        }
        var maskedObject = self.$maskedObject;
        if (maskedObject && !maskedObject.$cacheDirty) {
          maskedObject.$cacheDirty = true;
          maskedObject.$cacheDirtyUp();
        }
        return true;
      };
      Bitmap2.prototype.$setBitmapData = function(value) {
        this.$setTexture(value);
      };
      Bitmap2.prototype.setBitmapDataToWasm = function(data) {
        this.$nativeDisplayObject.setTexture(data);
      };
      Bitmap2.prototype.$refreshImageData = function() {
        var texture = this.$texture;
        if (texture) {
          if (egret2.nativeRender) {
            this.setBitmapDataToWasm(texture);
          }
          this.setImageData(texture.$bitmapData, texture.$bitmapX, texture.$bitmapY, texture.$bitmapWidth, texture.$bitmapHeight, texture.$offsetX, texture.$offsetY, texture.$getTextureWidth(), texture.$getTextureHeight(), texture.$sourceWidth, texture.$sourceHeight);
        } else {
          if (egret2.nativeRender) {
            this.setBitmapDataToWasm(null);
          }
        }
      };
      Bitmap2.prototype.setImageData = function(bitmapData, bitmapX, bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, textureWidth, textureHeight, sourceWidth, sourceHeight) {
        this.$bitmapData = bitmapData;
        this.$bitmapX = bitmapX;
        this.$bitmapY = bitmapY;
        this.$bitmapWidth = bitmapWidth;
        this.$bitmapHeight = bitmapHeight;
        this.$offsetX = offsetX;
        this.$offsetY = offsetY;
        this.$textureWidth = textureWidth;
        this.$textureHeight = textureHeight;
        this.$sourceWidth = sourceWidth;
        this.$sourceHeight = sourceHeight;
      };
      Object.defineProperty(Bitmap2.prototype, "scale9Grid", {
        /**
         * Represent a Rectangle Area that the 9 scale area of Image.
         * Notice: This property is valid only when <code>fillMode</code>
         * is <code>BitmapFillMode.SCALE</code>.
         *
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 矩形区域，它定义素材对象的九个缩放区域。
         * 注意:此属性仅在<code>fillMode</code>为<code>BitmapFillMode.SCALE</code>时有效。
         *
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$scale9Grid;
        },
        set: function(value) {
          this.$setScale9Grid(value);
        },
        enumerable: true,
        configurable: true
      });
      Bitmap2.prototype.$setScale9Grid = function(value) {
        var self = this;
        self.$scale9Grid = value;
        self.$renderDirty = true;
        if (egret2.nativeRender) {
          if (value) {
            self.$nativeDisplayObject.setScale9Grid(value.x, value.y, value.width, value.height);
          } else {
            self.$nativeDisplayObject.setScale9Grid(0, 0, -1, -1);
          }
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Object.defineProperty(Bitmap2.prototype, "fillMode", {
        /**
         * Determines how the bitmap fills in the dimensions.
         * <p>When set to <code>BitmapFillMode.REPEAT</code>, the bitmap
         * repeats to fill the region.</p>
         * <p>When set to <code>BitmapFillMode.SCALE</code>, the bitmap
         * stretches to fill the region.</p>
         *
         * @default <code>BitmapFillMode.SCALE</code>
         *
         * @version Egret 2.4
         * @platform Web
         * @language en_US
         */
        /**
         * 确定位图填充尺寸的方式。
         * <p>设置为 <code>BitmapFillMode.REPEAT</code>时，位图将重复以填充区域。</p>
         * <p>设置为 <code>BitmapFillMode.SCALE</code>时，位图将拉伸以填充区域。</p>
         *
         * @default <code>BitmapFillMode.SCALE</code>
         *
         * @version Egret 2.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$fillMode;
        },
        set: function(value) {
          this.$setFillMode(value);
        },
        enumerable: true,
        configurable: true
      });
      Bitmap2.prototype.$setFillMode = function(value) {
        var self = this;
        if (value == self.$fillMode) {
          return false;
        }
        self.$fillMode = value;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setBitmapFillMode(self.$fillMode);
        } else {
          self.$renderDirty = true;
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
        return true;
      };
      Object.defineProperty(Bitmap2.prototype, "smoothing", {
        /**
         * Whether or not the bitmap is smoothed when scaled.
         * @version Egret 2.4
         * @platform Web
         * @language en_US
         */
        /**
         * 控制在缩放时是否对位图进行平滑处理。
         * @version Egret 2.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$smoothing;
        },
        set: function(value) {
          var self = this;
          if (value == this.$smoothing) {
            return;
          }
          this.$smoothing = value;
          this.$renderNode.smoothing = value;
          if (!egret2.nativeRender) {
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        },
        enumerable: true,
        configurable: true
      });
      Bitmap2.prototype.$setWidth = function(value) {
        var self = this;
        if (value < 0 || value == self.$explicitBitmapWidth) {
          return false;
        }
        self.$explicitBitmapWidth = value;
        self.$renderDirty = true;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setWidth(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
        return true;
      };
      Bitmap2.prototype.$setHeight = function(value) {
        var self = this;
        if (value < 0 || value == self.$explicitBitmapHeight) {
          return false;
        }
        self.$explicitBitmapHeight = value;
        self.$renderDirty = true;
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setHeight(value);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
        return true;
      };
      Bitmap2.prototype.$getWidth = function() {
        return isNaN(this.$explicitBitmapWidth) ? this.$getContentBounds().width : this.$explicitBitmapWidth;
      };
      Bitmap2.prototype.$getHeight = function() {
        return isNaN(this.$explicitBitmapHeight) ? this.$getContentBounds().height : this.$explicitBitmapHeight;
      };
      Bitmap2.prototype.$measureContentBounds = function(bounds) {
        if (this.$bitmapData) {
          var w = !isNaN(this.$explicitBitmapWidth) ? this.$explicitBitmapWidth : this.$textureWidth;
          var h = !isNaN(this.$explicitBitmapHeight) ? this.$explicitBitmapHeight : this.$textureHeight;
          bounds.setTo(0, 0, w, h);
        } else {
          var w = !isNaN(this.$explicitBitmapWidth) ? this.$explicitBitmapWidth : 0;
          var h = !isNaN(this.$explicitBitmapHeight) ? this.$explicitBitmapHeight : 0;
          bounds.setTo(0, 0, w, h);
        }
      };
      Bitmap2.prototype.$updateRenderNode = function() {
        if (this.$texture) {
          var destW = !isNaN(this.$explicitBitmapWidth) ? this.$explicitBitmapWidth : this.$textureWidth;
          var destH = !isNaN(this.$explicitBitmapHeight) ? this.$explicitBitmapHeight : this.$textureHeight;
          var scale9Grid = this.scale9Grid || this.$texture["scale9Grid"];
          if (scale9Grid) {
            if (this.$renderNode instanceof egret2.sys.NormalBitmapNode) {
              this.$renderNode = new egret2.sys.BitmapNode();
            }
            egret2.sys.BitmapNode.$updateTextureDataWithScale9Grid(this.$renderNode, this.$bitmapData, scale9Grid, this.$bitmapX, this.$bitmapY, this.$bitmapWidth, this.$bitmapHeight, this.$offsetX, this.$offsetY, this.$textureWidth, this.$textureHeight, destW, destH, this.$sourceWidth, this.$sourceHeight, this.$smoothing);
          } else {
            if (this.fillMode == egret2.BitmapFillMode.REPEAT && this.$renderNode instanceof egret2.sys.NormalBitmapNode) {
              this.$renderNode = new egret2.sys.BitmapNode();
            }
            egret2.sys.BitmapNode.$updateTextureData(this.$renderNode, this.$bitmapData, this.$bitmapX, this.$bitmapY, this.$bitmapWidth, this.$bitmapHeight, this.$offsetX, this.$offsetY, this.$textureWidth, this.$textureHeight, destW, destH, this.$sourceWidth, this.$sourceHeight, this.$fillMode, this.$smoothing);
          }
        }
      };
      Object.defineProperty(Bitmap2.prototype, "pixelHitTest", {
        /**
         * Specifies whether this object use precise hit testing by checking the alpha value of each pixel.If pixelHitTest
         * is set to true,the transparent area of the bitmap will be touched through.<br/>
         * Note:If the image is loaded from cross origin,that we can't access to the pixel data,so it might cause
         * the pixelHitTest property invalid.
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 是否开启精确像素碰撞。设置为true显示对象本身的透明区域将能够被穿透。<br/>
         * 注意：若图片资源是以跨域方式从外部服务器加载的，将无法访问图片的像素数据，而导致此属性失效。
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._pixelHitTest;
        },
        set: function(value) {
          this._pixelHitTest = !!value;
        },
        enumerable: true,
        configurable: true
      });
      Bitmap2.prototype.$hitTest = function(stageX, stageY) {
        var target = _super.prototype.$hitTest.call(this, stageX, stageY);
        if (target && this._pixelHitTest) {
          var boo = this.hitTestPoint(stageX, stageY, true);
          if (!boo) {
            target = null;
          }
        }
        return target;
      };
      Bitmap2.defaultSmoothing = true;
      return Bitmap2;
    })(egret2.DisplayObject);
    egret2.Bitmap = Bitmap;
    __reflect(Bitmap.prototype, "egret.Bitmap");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var RenderNode = (function() {
        function RenderNode2() {
          this.type = 0;
          this.drawData = [];
          this.renderCount = 0;
        }
        RenderNode2.prototype.cleanBeforeRender = function() {
          this.drawData.length = 0;
          this.renderCount = 0;
        };
        RenderNode2.prototype.$getRenderCount = function() {
          return this.renderCount;
        };
        return RenderNode2;
      })();
      sys2.RenderNode = RenderNode;
      __reflect(RenderNode.prototype, "egret.sys.RenderNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var Path2D = (function() {
        function Path2D2() {
          this.type = 0;
          this.$commands = [];
          this.$data = [];
          this.commandPosition = 0;
          this.dataPosition = 0;
          this.$lastX = 0;
          this.$lastY = 0;
        }
        Path2D2.prototype.moveTo = function(x, y) {
          this.$commands[this.commandPosition++] = 1;
          var pos = this.dataPosition;
          this.$data[pos++] = x;
          this.$data[pos++] = y;
          this.dataPosition = pos;
        };
        Path2D2.prototype.lineTo = function(x, y) {
          this.$commands[this.commandPosition++] = 2;
          var pos = this.dataPosition;
          this.$data[pos++] = x;
          this.$data[pos++] = y;
          this.dataPosition = pos;
        };
        Path2D2.prototype.curveTo = function(controlX, controlY, anchorX, anchorY) {
          this.$commands[this.commandPosition++] = 3;
          var pos = this.dataPosition;
          this.$data[pos++] = controlX;
          this.$data[pos++] = controlY;
          this.$data[pos++] = anchorX;
          this.$data[pos++] = anchorY;
          this.dataPosition = pos;
        };
        Path2D2.prototype.cubicCurveTo = function(controlX1, controlY1, controlX2, controlY2, anchorX, anchorY) {
          this.$commands[this.commandPosition++] = 4;
          var pos = this.dataPosition;
          this.$data[pos++] = controlX1;
          this.$data[pos++] = controlY1;
          this.$data[pos++] = controlX2;
          this.$data[pos++] = controlY2;
          this.$data[pos++] = anchorX;
          this.$data[pos++] = anchorY;
          this.dataPosition = pos;
        };
        Path2D2.prototype.drawRect = function(x, y, width, height) {
          var x2 = x + width;
          var y2 = y + height;
          this.moveTo(x, y);
          this.lineTo(x2, y);
          this.lineTo(x2, y2);
          this.lineTo(x, y2);
          this.lineTo(x, y);
        };
        Path2D2.prototype.drawRoundRect = function(x, y, width, height, ellipseWidth, ellipseHeight) {
          var radiusX = ellipseWidth * 0.5 | 0;
          var radiusY = ellipseHeight ? ellipseHeight * 0.5 | 0 : radiusX;
          if (!radiusX || !radiusY) {
            this.drawRect(x, y, width, height);
            return;
          }
          var hw = width * 0.5;
          var hh = height * 0.5;
          if (radiusX > hw) {
            radiusX = hw;
          }
          if (radiusY > hh) {
            radiusY = hh;
          }
          if (hw === radiusX && hh === radiusY) {
            if (radiusX === radiusY) {
              this.drawCircle(x + radiusX, y + radiusY, radiusX);
            } else {
              this.drawEllipse(x, y, radiusX * 2, radiusY * 2);
            }
            return;
          }
          var right = x + width;
          var bottom = y + height;
          var xlw = x + radiusX;
          var xrw = right - radiusX;
          var ytw = y + radiusY;
          var ybw = bottom - radiusY;
          this.moveTo(right, ybw);
          this.curveTo(right, bottom, xrw, bottom);
          this.lineTo(xlw, bottom);
          this.curveTo(x, bottom, x, ybw);
          this.lineTo(x, ytw);
          this.curveTo(x, y, xlw, y);
          this.lineTo(xrw, y);
          this.curveTo(right, y, right, ytw);
          this.lineTo(right, ybw);
        };
        Path2D2.prototype.drawCircle = function(x, y, radius) {
          this.arcToBezier(x, y, radius, radius, 0, Math.PI * 2);
        };
        Path2D2.prototype.drawEllipse = function(x, y, width, height) {
          var radiusX = width * 0.5;
          var radiusY = height * 0.5;
          x += radiusX;
          y += radiusY;
          this.arcToBezier(x, y, radiusX, radiusY, 0, Math.PI * 2);
        };
        Path2D2.prototype.drawArc = function(x, y, radius, startAngle, endAngle, anticlockwise) {
          if (anticlockwise) {
            if (endAngle >= startAngle) {
              endAngle -= Math.PI * 2;
            }
          } else {
            if (endAngle <= startAngle) {
              endAngle += Math.PI * 2;
            }
          }
          this.arcToBezier(x, y, radius, radius, startAngle, endAngle, anticlockwise);
        };
        Path2D2.prototype.arcToBezier = function(x, y, radiusX, radiusY, startAngle, endAngle, anticlockwise) {
          var halfPI = Math.PI * 0.5;
          var start = startAngle;
          var end = start;
          if (anticlockwise) {
            end += -halfPI - start % halfPI;
            if (end < endAngle) {
              end = endAngle;
            }
          } else {
            end += halfPI - start % halfPI;
            if (end > endAngle) {
              end = endAngle;
            }
          }
          var currentX = x + Math.cos(start) * radiusX;
          var currentY = y + Math.sin(start) * radiusY;
          if (this.$lastX != currentX || this.$lastY != currentY) {
            this.moveTo(currentX, currentY);
          }
          var u = Math.cos(start);
          var v = Math.sin(start);
          for (var i2 = 0; i2 < 4; i2++) {
            var addAngle = end - start;
            var a = 4 * Math.tan(addAngle / 4) / 3;
            var x1 = currentX - v * a * radiusX;
            var y1 = currentY + u * a * radiusY;
            u = Math.cos(end);
            v = Math.sin(end);
            currentX = x + u * radiusX;
            currentY = y + v * radiusY;
            var x2 = currentX + v * a * radiusX;
            var y2 = currentY - u * a * radiusY;
            this.cubicCurveTo(x1, y1, x2, y2, currentX, currentY);
            if (end === endAngle) {
              break;
            }
            start = end;
            if (anticlockwise) {
              end = start - halfPI;
              if (end < endAngle) {
                end = endAngle;
              }
            } else {
              end = start + halfPI;
              if (end > endAngle) {
                end = endAngle;
              }
            }
          }
        };
        return Path2D2;
      })();
      sys2.Path2D = Path2D;
      __reflect(Path2D.prototype, "egret.sys.Path2D");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var BaseShader = (function() {
    function BaseShader2() {
    }
    Object.defineProperty(BaseShader2, "verTex", {
      /** 获取顶点着色器配置 */
      get: function() {
        return this.vertexShaderSrc;
      },
      /** 设置顶点着色器配置 */
      set: function(v) {
        this.vertexShaderSrc = v;
      },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(BaseShader2, "fragment", {
      /** 获取片元着色器配置 */
      get: function() {
        return this.fragmentShaderSrc;
      },
      /** 设置片元着色器配置 */
      set: function(v) {
        this.fragmentShaderSrc = v;
      },
      enumerable: true,
      configurable: true
    });
    BaseShader2.createShader = function(moudleId) {
      if (moudleId === void 0) {
        moudleId = -1;
      }
    };
    BaseShader2.unloadShader = function(moudleId) {
      if (moudleId === void 0) {
        moudleId = -1;
      }
    };
    BaseShader2.uniformObj = {};
    BaseShader2.moudleIds = /* @__PURE__ */ new Set();
    return BaseShader2;
  })();
  __reflect(BaseShader.prototype, "BaseShader");
  var egret;
  (function(egret2) {
    egret2.fontMapping = {};
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function createMap() {
      var obj = /* @__PURE__ */ Object.create(null);
      obj.__v8__ = void 0;
      delete obj.__v8__;
      return obj;
    }
    egret2.createMap = createMap;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var GlowFilter = (function(_super) {
      __extends(GlowFilter2, _super);
      function GlowFilter2(color, alpha, blurX, blurY, strength, quality, inner, knockout) {
        if (color === void 0) {
          color = 16711680;
        }
        if (alpha === void 0) {
          alpha = 1;
        }
        if (blurX === void 0) {
          blurX = 6;
        }
        if (blurY === void 0) {
          blurY = 6;
        }
        if (strength === void 0) {
          strength = 2;
        }
        if (quality === void 0) {
          quality = 1;
        }
        if (inner === void 0) {
          inner = false;
        }
        if (knockout === void 0) {
          knockout = false;
        }
        var _this = _super.call(this) || this;
        var self = _this;
        self.type = "glow";
        self.$color = color;
        self.$blue = color & 255;
        self.$green = (color & 65280) >> 8;
        self.$red = color >> 16;
        self.$alpha = alpha;
        self.$blurX = blurX;
        self.$blurY = blurY;
        self.$strength = strength;
        self.$quality = quality;
        self.$inner = inner;
        self.$knockout = knockout;
        self.$uniforms.color = { x: _this.$red / 255, y: _this.$green / 255, z: _this.$blue / 255, w: 1 };
        self.$uniforms.alpha = alpha;
        self.$uniforms.blurX = blurX;
        self.$uniforms.blurY = blurY;
        self.$uniforms.strength = strength;
        self.$uniforms.inner = inner ? 1 : 0;
        self.$uniforms.knockout = knockout ? 0 : 1;
        self.$uniforms.dist = 0;
        self.$uniforms.angle = 0;
        self.$uniforms.hideObject = 0;
        self.onPropertyChange();
        return _this;
      }
      Object.defineProperty(GlowFilter2.prototype, "color", {
        /**
         * The color of the glow.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 光晕颜色。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$color;
        },
        set: function(value) {
          if (this.$color == value) {
            return;
          }
          this.$color = value;
          this.$blue = value & 255;
          this.$green = (value & 65280) >> 8;
          this.$red = value >> 16;
          this.$uniforms.color.x = this.$red / 255;
          this.$uniforms.color.y = this.$green / 255;
          this.$uniforms.color.z = this.$blue / 255;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "alpha", {
        /**
         * The alpha transparency value for the color.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 颜色的 Alpha 透明度值。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$alpha;
        },
        set: function(value) {
          if (this.$alpha == value) {
            return;
          }
          this.$alpha = value;
          this.$uniforms.alpha = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "blurX", {
        /**
         * The amount of horizontal blur.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 水平模糊量。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$blurX;
        },
        set: function(value) {
          var self = this;
          if (self.$blurX == value) {
            return;
          }
          self.$blurX = value;
          self.$uniforms.blurX = value;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "blurY", {
        /**
         * The amount of vertical blur.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 垂直模糊量。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$blurY;
        },
        set: function(value) {
          var self = this;
          if (self.$blurY == value) {
            return;
          }
          self.$blurY = value;
          self.$uniforms.blurY = value;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "strength", {
        /**
         * The strength of the imprint or spread.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 印记或跨页的强度。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$strength;
        },
        set: function(value) {
          if (this.$strength == value) {
            return;
          }
          this.$strength = value;
          this.$uniforms.strength = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "quality", {
        /**
         * The number of times to apply the filter.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 应用滤镜的次数。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$quality;
        },
        set: function(value) {
          if (this.$quality == value) {
            return;
          }
          this.$quality = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "inner", {
        /**
         * Specifies whether the glow is an inner glow.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 指定发光是否为内侧发光。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$inner;
        },
        set: function(value) {
          if (this.$inner == value) {
            return;
          }
          this.$inner = value;
          this.$uniforms.inner = value ? 1 : 0;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(GlowFilter2.prototype, "knockout", {
        /**
         * Specifies whether the object has a knockout effect.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 指定对象是否具有挖空效果。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$knockout;
        },
        set: function(value) {
          if (this.$knockout == value) {
            return;
          }
          this.$knockout = value;
          this.$uniforms.knockout = value ? 0 : 1;
        },
        enumerable: true,
        configurable: true
      });
      GlowFilter2.prototype.$toJson = function() {
        return '{"color": ' + this.$color + ', "red": ' + this.$red + ', "green": ' + this.$green + ', "blue": ' + this.$blue + ', "alpha": ' + this.$alpha + ', "blurX": ' + this.$blurX + ', "blurY": ' + this.blurY + ', "strength": ' + this.$strength + ', "quality": ' + this.$quality + ', "inner": ' + this.$inner + ', "knockout": ' + this.$knockout + "}";
      };
      GlowFilter2.prototype.updatePadding = function() {
        var self = this;
        self.paddingLeft = self.blurX;
        self.paddingRight = self.blurX;
        self.paddingTop = self.blurY;
        self.paddingBottom = self.blurY;
      };
      return GlowFilter2;
    })(egret2.Filter);
    egret2.GlowFilter = GlowFilter;
    __reflect(GlowFilter.prototype, "egret.GlowFilter");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var BlendMode = (function() {
      function BlendMode2() {
      }
      BlendMode2.NORMAL = "normal";
      BlendMode2.ADD = "add";
      BlendMode2.ERASE = "erase";
      BlendMode2.MULTIPLY = "multiply";
      return BlendMode2;
    })();
    egret2.BlendMode = BlendMode;
    __reflect(BlendMode.prototype, "egret.BlendMode");
  })(egret || (egret = {}));
  (function(egret2) {
    var sys;
    (function(sys2) {
      var blendModeString = ["normal", "add", "erase", "multiply"];
      var blendModeNumber = {};
      var length = blendModeString.length;
      for (var i2 = 0; i2 < length; i2++) {
        var str = blendModeString[i2];
        blendModeNumber[str] = i2;
      }
      function blendModeToNumber(blendMode) {
        if (egret2.nativeRender && blendMode === egret2.BlendMode.MULTIPLY) {
          return 0;
        }
        var num = blendModeNumber[blendMode];
        return num === void 0 ? 0 : num;
      }
      sys2.blendModeToNumber = blendModeToNumber;
      function numberToBlendMode(blendMode) {
        var str2 = blendModeString[blendMode];
        return str2 === void 0 ? "normal" : str2;
      }
      sys2.numberToBlendMode = numberToBlendMode;
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.ChildrenSortMode = {
      /**
       * Default mode.
       * @version Egret 5.2.19
       * @platform Native
       * @language en_US
       */
      /**
       * 默认方式。
       * @version Egret 5.2.19
       * @platform Native
       * @language zh_CN
       */
      DEFAULT: "default",
      /**
       * Y increase mode. Automatic sorted ascending by y coordinates.
       * @version Egret 5.2.19
       * @platform Native
       * @language en_US
       */
      /**
       * Y递增模式。自动按y坐标升序排序。
       * @version Egret 5.2.19
       * @platform Native
       * @language en_US
       */
      INCREASE_Y: "increaseY",
      /**
       * Y decrease mode. Automatic sorted descending by y coordinates.
       * @version Egret 5.2.19
       * @platform Native
       * @language en_US
       */
      /**
       * Y递减模式。自动按y坐标降序排序。
       * @version Egret 5.2.19
       * @platform Native
       * @language en_US
       */
      DECREASE_Y: "decreaseY"
    };
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.CapsStyle = {
      /**
       * Used to specify no caps in the caps parameter of the egret.Graphics.lineStyle() method.
       * @version Egret 2.5
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 用于在 egret.Graphics.lineStyle() 方法的 caps 参数中指定没有端点。
       * @version Egret 2.5
       * @platform Web,Native
       * @language zh_CN
       */
      NONE: "none",
      /**
       * Used to specify round caps in the caps parameter of the egret.Graphics.lineStyle() method.
       * @version Egret 2.5
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 用于在 egret.Graphics.lineStyle() 方法的 caps 参数中指定圆头端点。
       * @version Egret 2.5
       * @platform Web,Native
       * @language zh_CN
       */
      ROUND: "round",
      /**
       * Used to specify square caps in the caps parameter of the egret.Graphics.lineStyle() method.
       * @version Egret 2.5
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 用于在 egret.Graphics.lineStyle() 方法的 caps 参数中指定方头端点。
       * @version Egret 2.5
       * @platform Web,Native
       * @language zh_CN
       */
      SQUARE: "square"
    };
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var WebGLUtils = (function() {
      function WebGLUtils2() {
      }
      WebGLUtils2.getSdfBoldEffectiveStroke = function(bold, stroke) {
        if (!bold) {
          return stroke;
        }
        if (stroke <= 0) {
          return 1;
        }
        var adjustedStroke = stroke + 1;
        return adjustedStroke > 2 ? null : adjustedStroke;
      };
      WebGLUtils2.getSdfBoldAdjustedStyle = function(bold, textColor, stroke, strokeColor) {
        if (!bold) {
          return { stroke, strokeColor };
        }
        if (stroke <= 0) {
          return { stroke: 1, strokeColor: textColor };
        }
        var adjustedStroke = stroke + 1;
        if (adjustedStroke > 2) {
          return null;
        }
        return { stroke: adjustedStroke, strokeColor };
      };
      WebGLUtils2.GetSdfDataByFontFamily = function(fontFamily) {
        if (!fontFamily) {
          return void 0;
        }
        var fonts = fontFamily.split(",");
        for (var i2 = 0; i2 < fonts.length; ++i2) {
          var f = fonts[i2];
          if (WebGLUtils2.sdfData[f]) {
            return WebGLUtils2.sdfData[f];
          }
        }
        return void 0;
      };
      WebGLUtils2.IsSdfDataHasTexture = function(sdfTexture) {
        for (var key in WebGLUtils2.sdfData) {
          if (WebGLUtils2.sdfData[key].sdfTexture === sdfTexture) {
            return true;
          }
        }
        return false;
      };
      WebGLUtils2.premultiplyTint = function(tint, alpha) {
        if (alpha === 1) {
          return (alpha * 255 << 24) + tint;
        }
        if (alpha === 0) {
          return 0;
        }
        var R = tint >> 16 & 255;
        var G = tint >> 8 & 255;
        var B = tint & 255;
        R = R * alpha + 0.5 | 0;
        G = G * alpha + 0.5 | 0;
        B = B * alpha + 0.5 | 0;
        return (alpha * 255 << 24) + (R << 16) + (G << 8) + B;
      };
      WebGLUtils2.sdfData = {};
      WebGLUtils2.globalSdfEnabled = false;
      return WebGLUtils2;
    })();
    egret2.WebGLUtils = WebGLUtils;
    __reflect(WebGLUtils.prototype, "egret.WebGLUtils");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var FocusEvent = (function(_super) {
      __extends(FocusEvent2, _super);
      function FocusEvent2(type, bubbles, cancelable) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        if (cancelable === void 0) {
          cancelable = false;
        }
        return _super.call(this, type, bubbles, cancelable) || this;
      }
      FocusEvent2.FOCUS_IN = "focusIn";
      FocusEvent2.FOCUS_OUT = "focusOut";
      return FocusEvent2;
    })(egret2.Event);
    egret2.FocusEvent = FocusEvent;
    __reflect(FocusEvent.prototype, "egret.FocusEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var GeolocationEvent = (function(_super) {
      __extends(GeolocationEvent2, _super);
      function GeolocationEvent2() {
        return _super !== null && _super.apply(this, arguments) || this;
      }
      GeolocationEvent2.PERMISSION_DENIED = "permissionDenied";
      GeolocationEvent2.UNAVAILABLE = "unavailable";
      return GeolocationEvent2;
    })(egret2.Event);
    egret2.GeolocationEvent = GeolocationEvent;
    __reflect(GeolocationEvent.prototype, "egret.GeolocationEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var HTTPStatusEvent = (function(_super) {
      __extends(HTTPStatusEvent2, _super);
      function HTTPStatusEvent2(type, bubbles, cancelable) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        if (cancelable === void 0) {
          cancelable = false;
        }
        var _this = _super.call(this, type, bubbles, cancelable) || this;
        _this._status = 0;
        return _this;
      }
      Object.defineProperty(HTTPStatusEvent2.prototype, "status", {
        /**
         * he server returns the HTTP status code.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 由服务器返回的 HTTP 状态代码。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._status;
        },
        enumerable: true,
        configurable: true
      });
      HTTPStatusEvent2.dispatchHTTPStatusEvent = function(target, status) {
        var event = egret2.Event.create(HTTPStatusEvent2, HTTPStatusEvent2.HTTP_STATUS);
        event._status = status;
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      HTTPStatusEvent2.HTTP_STATUS = "httpStatus";
      return HTTPStatusEvent2;
    })(egret2.Event);
    egret2.HTTPStatusEvent = HTTPStatusEvent;
    __reflect(HTTPStatusEvent.prototype, "egret.HTTPStatusEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var IOErrorEvent = (function(_super) {
      __extends(IOErrorEvent2, _super);
      function IOErrorEvent2(type, bubbles, cancelable) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        if (cancelable === void 0) {
          cancelable = false;
        }
        return _super.call(this, type, bubbles, cancelable) || this;
      }
      IOErrorEvent2.dispatchIOErrorEvent = function(target) {
        var event = egret2.Event.create(IOErrorEvent2, IOErrorEvent2.IO_ERROR);
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      IOErrorEvent2.IO_ERROR = "ioError";
      return IOErrorEvent2;
    })(egret2.Event);
    egret2.IOErrorEvent = IOErrorEvent;
    __reflect(IOErrorEvent.prototype, "egret.IOErrorEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var MotionEvent = (function(_super) {
      __extends(MotionEvent2, _super);
      function MotionEvent2() {
        return _super !== null && _super.apply(this, arguments) || this;
      }
      return MotionEvent2;
    })(egret2.Event);
    egret2.MotionEvent = MotionEvent;
    __reflect(MotionEvent.prototype, "egret.MotionEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var OrientationEvent = (function(_super) {
      __extends(OrientationEvent2, _super);
      function OrientationEvent2() {
        return _super !== null && _super.apply(this, arguments) || this;
      }
      return OrientationEvent2;
    })(egret2.Event);
    egret2.OrientationEvent = OrientationEvent;
    __reflect(OrientationEvent.prototype, "egret.OrientationEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var ProgressEvent = (function(_super) {
      __extends(ProgressEvent2, _super);
      function ProgressEvent2(type, bubbles, cancelable, bytesLoaded, bytesTotal) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        if (cancelable === void 0) {
          cancelable = false;
        }
        if (bytesLoaded === void 0) {
          bytesLoaded = 0;
        }
        if (bytesTotal === void 0) {
          bytesTotal = 0;
        }
        var _this = _super.call(this, type, bubbles, cancelable) || this;
        _this.bytesLoaded = 0;
        _this.bytesTotal = 0;
        _this.bytesLoaded = bytesLoaded;
        _this.bytesTotal = bytesTotal;
        return _this;
      }
      ProgressEvent2.dispatchProgressEvent = function(target, type, bytesLoaded, bytesTotal) {
        if (bytesLoaded === void 0) {
          bytesLoaded = 0;
        }
        if (bytesTotal === void 0) {
          bytesTotal = 0;
        }
        var event = egret2.Event.create(ProgressEvent2, type);
        event.bytesLoaded = bytesLoaded;
        event.bytesTotal = bytesTotal;
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      ProgressEvent2.PROGRESS = "progress";
      ProgressEvent2.SOCKET_DATA = "socketData";
      return ProgressEvent2;
    })(egret2.Event);
    egret2.ProgressEvent = ProgressEvent;
    __reflect(ProgressEvent.prototype, "egret.ProgressEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var StageOrientationEvent = (function(_super) {
      __extends(StageOrientationEvent2, _super);
      function StageOrientationEvent2(type, bubbles, cancelable) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        if (cancelable === void 0) {
          cancelable = false;
        }
        return _super.call(this, type, bubbles, cancelable) || this;
      }
      StageOrientationEvent2.dispatchStageOrientationEvent = function(target, type) {
        var event = egret2.Event.create(StageOrientationEvent2, type);
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      StageOrientationEvent2.ORIENTATION_CHANGE = "orientationChange";
      return StageOrientationEvent2;
    })(egret2.Event);
    egret2.StageOrientationEvent = StageOrientationEvent;
    __reflect(StageOrientationEvent.prototype, "egret.StageOrientationEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var TextEvent = (function(_super) {
      __extends(TextEvent2, _super);
      function TextEvent2(type, bubbles, cancelable, text) {
        if (bubbles === void 0) {
          bubbles = false;
        }
        if (cancelable === void 0) {
          cancelable = false;
        }
        if (text === void 0) {
          text = "";
        }
        var _this = _super.call(this, type, bubbles, cancelable) || this;
        _this.text = text;
        return _this;
      }
      TextEvent2.dispatchTextEvent = function(target, type, text) {
        var event = egret2.Event.create(TextEvent2, type);
        event.text = text;
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      TextEvent2.LINK = "link";
      return TextEvent2;
    })(egret2.Event);
    egret2.TextEvent = TextEvent;
    __reflect(TextEvent.prototype, "egret.TextEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var TimerEvent = (function(_super) {
      __extends(TimerEvent2, _super);
      function TimerEvent2(type, bubbles, cancelable) {
        return _super.call(this, type, bubbles, cancelable) || this;
      }
      TimerEvent2.prototype.updateAfterEvent = function() {
        egret2.sys.$requestRenderingFlag = true;
      };
      TimerEvent2.dispatchTimerEvent = function(target, type, bubbles, cancelable) {
        var event = egret2.Event.create(TimerEvent2, type, bubbles, cancelable);
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      TimerEvent2.TIMER = "timer";
      TimerEvent2.TIMER_COMPLETE = "timerComplete";
      return TimerEvent2;
    })(egret2.Event);
    egret2.TimerEvent = TimerEvent;
    __reflect(TimerEvent.prototype, "egret.TimerEvent");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var CompressedTextureData = /* @__PURE__ */ (function() {
      function CompressedTextureData2() {
      }
      return CompressedTextureData2;
    })();
    egret2.CompressedTextureData = CompressedTextureData;
    __reflect(CompressedTextureData.prototype, "egret.CompressedTextureData");
    egret2.etc_alpha_mask = "etc_alpha_mask";
    egret2.engine_default_empty_texture = "engine_default_empty_texture";
    egret2.is_compressed_texture = "is_compressed_texture";
    egret2.glContext = "glContext";
    egret2.UNPACK_PREMULTIPLY_ALPHA_WEBGL = "UNPACK_PREMULTIPLY_ALPHA_WEBGL";
    var BitmapData = (function(_super) {
      __extends(BitmapData2, _super);
      function BitmapData2(source) {
        var _this = _super.call(this) || this;
        _this.format = "image";
        _this.$deleteSource = true;
        _this.compressedTextureData = [];
        _this.debugCompressedTextureURL = "";
        _this.etcAlphaMask = null;
        if (egret2.nativeRender) {
          var nativeBitmapData = new egret_native.NativeBitmapData();
          nativeBitmapData.$init();
          _this.$nativeBitmapData = nativeBitmapData;
        }
        _this.source = source;
        _this.source = source;
        if (_this.source) {
          _this.width = +source.width;
          _this.height = +source.height;
        } else {
        }
        return _this;
      }
      Object.defineProperty(BitmapData2.prototype, "source", {
        get: function() {
          return this.$source;
        },
        set: function(value) {
          this.$source = value;
          if (egret2.nativeRender) {
            egret_native.NativeDisplayObject.setSourceToNativeBitmapData(this.$nativeBitmapData, value);
          }
        },
        enumerable: true,
        configurable: true
      });
      BitmapData2.create = function(type, data, callback) {
        var base64 = "";
        if (type === "arraybuffer") {
          base64 = egret2.Base64Util.encode(data);
        } else {
          base64 = data;
        }
        var imageType = "image/png";
        if (base64.charAt(0) === "/") {
          imageType = "image/jpeg";
        } else if (base64.charAt(0) === "R") {
          imageType = "image/gif";
        } else if (base64.charAt(0) === "i") {
          imageType = "image/png";
        }
        var img = new Image();
        img.src = "data:" + imageType + ";base64," + base64;
        img.crossOrigin = "*";
        var bitmapData = new BitmapData2(img);
        img.onload = function() {
          img.onload = void 0;
          bitmapData.source = img;
          bitmapData.height = img.height;
          bitmapData.width = img.width;
          if (callback) {
            callback(bitmapData);
          }
        };
        return bitmapData;
      };
      BitmapData2.prototype.$dispose = function() {
        if (egret2.Capabilities.renderMode == "webgl" && this.webGLTexture) {
          egret2.WebGLUtils.deleteWebGLTexture(this.webGLTexture);
          this.webGLTexture = null;
        }
        if (this.source && this.source.dispose) {
          this.source.dispose();
        }
        if (this.source && this.source.src) {
          this.source.src = "";
        }
        this.source = null;
        this.clearCompressedTextureData();
        this.debugCompressedTextureURL = "";
        this.etcAlphaMask = null;
        if (egret2.nativeRender) {
          egret_native.NativeDisplayObject.disposeNativeBitmapData(this.$nativeBitmapData);
        }
        BitmapData2.$dispose(this);
      };
      BitmapData2.$addDisplayObject = function(displayObject, bitmapData) {
        if (!bitmapData) {
          return;
        }
        var hashCode = bitmapData.hashCode;
        if (!hashCode) {
          return;
        }
        if (!BitmapData2._displayList[hashCode]) {
          BitmapData2._displayList[hashCode] = [displayObject];
          return;
        }
        var tempList = BitmapData2._displayList[hashCode];
        if (tempList.indexOf(displayObject) < 0) {
          tempList.push(displayObject);
        }
      };
      BitmapData2.$removeDisplayObject = function(displayObject, bitmapData) {
        if (!bitmapData) {
          return;
        }
        var hashCode = bitmapData.hashCode;
        if (!hashCode) {
          return;
        }
        if (!BitmapData2._displayList[hashCode]) {
          return;
        }
        var tempList = BitmapData2._displayList[hashCode];
        var index = tempList.indexOf(displayObject);
        if (index >= 0) {
          tempList.splice(index, 1);
        }
      };
      BitmapData2.$invalidate = function(bitmapData) {
        if (!bitmapData) {
          return;
        }
        var hashCode = bitmapData.hashCode;
        if (!hashCode) {
          return;
        }
        if (!BitmapData2._displayList[hashCode]) {
          return;
        }
        var tempList = BitmapData2._displayList[hashCode];
        for (var i2 = 0; i2 < tempList.length; i2++) {
          if (tempList[i2] instanceof egret2.Bitmap) {
            tempList[i2].$refreshImageData();
          }
          var bitmap = tempList[i2];
          bitmap.$renderDirty = true;
          var p = bitmap.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = bitmap.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      BitmapData2.$dispose = function(bitmapData) {
        if (!bitmapData) {
          return;
        }
        var hashCode = bitmapData.hashCode;
        if (!hashCode) {
          return;
        }
        if (!BitmapData2._displayList[hashCode]) {
          return;
        }
        var tempList = BitmapData2._displayList[hashCode];
        for (var _i = 0, tempList_1 = tempList; _i < tempList_1.length; _i++) {
          var node = tempList_1[_i];
          if (node instanceof egret2.Bitmap) {
            node.$bitmapData = null;
          }
          node.$renderDirty = true;
          var p = node.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = node.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
        delete BitmapData2._displayList[hashCode];
      };
      BitmapData2.prototype._getCompressedTextureData = function(level, face) {
        var levelData = this.compressedTextureData[level];
        return levelData ? levelData[face] : null;
      };
      BitmapData2.prototype.getCompressed2dTextureData = function() {
        return this._getCompressedTextureData(0, 0);
      };
      BitmapData2.prototype.hasCompressed2d = function() {
        return !!this.getCompressed2dTextureData();
      };
      BitmapData2.prototype.clearCompressedTextureData = function() {
        this.compressedTextureData.length = 0;
      };
      BitmapData2._displayList = egret2.createMap();
      return BitmapData2;
    })(egret2.HashObject);
    egret2.BitmapData = BitmapData;
    __reflect(BitmapData.prototype, "egret.BitmapData");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var localPoint = new egret2.Point();
    var TouchEvent = (function(_super) {
      __extends(TouchEvent2, _super);
      function TouchEvent2(type, bubbles, cancelable, stageX, stageY, touchPointID) {
        var _this = _super.call(this, type, bubbles, cancelable) || this;
        _this.targetChanged = true;
        _this.touchDown = false;
        _this.$initTo(stageX, stageY, touchPointID);
        return _this;
      }
      TouchEvent2.prototype.$initTo = function(stageX, stageY, touchPointID) {
        this.touchPointID = +touchPointID || 0;
        this.$stageX = +stageX || 0;
        this.$stageY = +stageY || 0;
      };
      Object.defineProperty(TouchEvent2.prototype, "stageX", {
        /**
         * The horizontal coordinate at which the event occurred in global Stage coordinates.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件发生点在全局舞台坐标中的水平坐标。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$stageX;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TouchEvent2.prototype, "stageY", {
        /**
         * The vertical coordinate at which the event occurred in global Stage coordinates.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件发生点在全局舞台坐标中的垂直坐标。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$stageY;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TouchEvent2.prototype, "localX", {
        /**
         * The horizontal coordinate at which the event occurred relative to the display object.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件发生点相对于所属显示对象的水平坐标。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          if (this.targetChanged) {
            this.getLocalXY();
          }
          return this._localX;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TouchEvent2.prototype, "localY", {
        /**
         * The vertical coordinate at which the event occurred relative to the display object.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 事件发生点相对于所属显示对象的垂直坐标。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          if (this.targetChanged) {
            this.getLocalXY();
          }
          return this._localY;
        },
        enumerable: true,
        configurable: true
      });
      TouchEvent2.prototype.getLocalXY = function() {
        this.targetChanged = false;
        var m = this.$target.$getInvertedConcatenatedMatrix();
        m.transformPoint(this.$stageX, this.$stageY, localPoint);
        this._localX = localPoint.x;
        this._localY = localPoint.y;
      };
      TouchEvent2.prototype.$setTarget = function(target) {
        this.$target = target;
        this.targetChanged = !!target;
        return true;
      };
      TouchEvent2.prototype.updateAfterEvent = function() {
        egret2.sys.$requestRenderingFlag = true;
      };
      TouchEvent2.dispatchTouchEvent = function(target, type, bubbles, cancelable, stageX, stageY, touchPointID, touchDown) {
        if (touchDown === void 0) {
          touchDown = false;
        }
        if (!bubbles && !target.hasEventListener(type)) {
          return true;
        }
        var event = egret2.Event.create(TouchEvent2, type, bubbles, cancelable);
        event.$initTo(stageX, stageY, touchPointID);
        event.touchDown = touchDown;
        var result = target.dispatchEvent(event);
        egret2.Event.release(event);
        return result;
      };
      TouchEvent2.TOUCH_MOVE = "touchMove";
      TouchEvent2.TOUCH_BEGIN = "touchBegin";
      TouchEvent2.TOUCH_END = "touchEnd";
      TouchEvent2.TOUCH_CANCEL = "touchCancel";
      TouchEvent2.TOUCH_TAP = "touchTap";
      TouchEvent2.TOUCH_RELEASE_OUTSIDE = "touchReleaseOutside";
      return TouchEvent2;
    })(egret2.Event);
    egret2.TouchEvent = TouchEvent;
    __reflect(TouchEvent.prototype, "egret.TouchEvent");
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var BlurFilter = (function(_super) {
      __extends(BlurFilter2, _super);
      function BlurFilter2(blurX, blurY, quality) {
        if (blurX === void 0) {
          blurX = 4;
        }
        if (blurY === void 0) {
          blurY = 4;
        }
        if (quality === void 0) {
          quality = 1;
        }
        var _this = _super.call(this) || this;
        var self = _this;
        self.type = "blur";
        self.$blurX = blurX;
        self.$blurY = blurY;
        self.$quality = quality;
        self.blurXFilter = new BlurXFilter(blurX);
        self.blurYFilter = new BlurYFilter(blurY);
        self.onPropertyChange();
        return _this;
      }
      Object.defineProperty(BlurFilter2.prototype, "blurX", {
        /**
         * The amount of horizontal blur.
         * @version Egret 3.1.0
         * @platform Web
         * @language en_US
         */
        /**
         * 水平模糊量。
         * @version Egret 3.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$blurX;
        },
        set: function(value) {
          var self = this;
          if (self.$blurX == value) {
            return;
          }
          self.$blurX = value;
          self.blurXFilter.blurX = value;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(BlurFilter2.prototype, "blurY", {
        /**
         * The amount of vertical blur.
         * @version Egret 3.1.0
         * @platform Web
         * @language en_US
         */
        /**
         * 垂直模糊量。
         * @version Egret 3.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$blurY;
        },
        set: function(value) {
          var self = this;
          if (self.$blurY == value) {
            return;
          }
          self.$blurY = value;
          self.blurYFilter.blurY = value;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      BlurFilter2.prototype.$toJson = function() {
        return '{"blurX": ' + this.$blurX + ', "blurY": ' + this.$blurY + ', "quality": 1}';
      };
      BlurFilter2.prototype.updatePadding = function() {
        var self = this;
        self.paddingLeft = self.blurX;
        self.paddingRight = self.blurX;
        self.paddingTop = self.blurY;
        self.paddingBottom = self.blurY;
      };
      BlurFilter2.prototype.onPropertyChange = function() {
        var self = this;
        self.updatePadding();
        if (egret2.nativeRender) {
          egret_native.NativeDisplayObject.setFilterPadding(self.blurXFilter.$id, 0, 0, self.paddingLeft, self.paddingRight);
          egret_native.NativeDisplayObject.setFilterPadding(self.blurYFilter.$id, self.paddingTop, self.paddingBottom, 0, 0);
          egret_native.NativeDisplayObject.setDataToFilter(self);
        }
      };
      return BlurFilter2;
    })(egret2.Filter);
    egret2.BlurFilter = BlurFilter;
    __reflect(BlurFilter.prototype, "egret.BlurFilter");
    var BlurXFilter = (function(_super) {
      __extends(BlurXFilter2, _super);
      function BlurXFilter2(blurX) {
        if (blurX === void 0) {
          blurX = 4;
        }
        var _this = _super.call(this) || this;
        if (egret2.nativeRender) {
          _this.type = "blur";
        } else {
          _this.type = "blurX";
        }
        _this.$uniforms.blur = { x: blurX, y: 0 };
        _this.onPropertyChange();
        return _this;
      }
      Object.defineProperty(BlurXFilter2.prototype, "blurX", {
        get: function() {
          return this.$uniforms.blur.x;
        },
        set: function(value) {
          this.$uniforms.blur.x = value;
        },
        enumerable: true,
        configurable: true
      });
      return BlurXFilter2;
    })(egret2.Filter);
    __reflect(BlurXFilter.prototype, "BlurXFilter", ["egret.IBlurXFilter"]);
    var BlurYFilter = (function(_super) {
      __extends(BlurYFilter2, _super);
      function BlurYFilter2(blurY) {
        if (blurY === void 0) {
          blurY = 4;
        }
        var _this = _super.call(this) || this;
        if (egret2.nativeRender) {
          _this.type = "blur";
        } else {
          _this.type = "blurY";
        }
        _this.$uniforms.blur = { x: 0, y: blurY };
        _this.onPropertyChange();
        return _this;
      }
      Object.defineProperty(BlurYFilter2.prototype, "blurY", {
        get: function() {
          return this.$uniforms.blur.y;
        },
        set: function(value) {
          this.$uniforms.blur.y = value;
        },
        enumerable: true,
        configurable: true
      });
      return BlurYFilter2;
    })(egret2.Filter);
    __reflect(BlurYFilter.prototype, "BlurYFilter", ["egret.IBlurYFilter"]);
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var ColorMatrixFilter = (function(_super) {
      __extends(ColorMatrixFilter2, _super);
      function ColorMatrixFilter2(matrix) {
        if (matrix === void 0) {
          matrix = null;
        }
        var _this = _super.call(this) || this;
        _this.$matrix = [];
        _this.matrix2 = [];
        _this.type = "colorTransform";
        _this.$uniforms.matrix = [
          1,
          0,
          0,
          0,
          0,
          1,
          0,
          0,
          0,
          0,
          1,
          0,
          0,
          0,
          0,
          1
        ];
        _this.$uniforms.colorAdd = { x: 0, y: 0, z: 0, w: 0 };
        _this.setMatrix(matrix);
        _this.onPropertyChange();
        return _this;
      }
      Object.defineProperty(ColorMatrixFilter2.prototype, "matrix", {
        /**
         * A comma delimited list of 20 doubles that comprise a 4x5 matrix applied to the rendered element.
         * The matrix is in row major order -- that is, the first five elements are multipled by the vector [srcR,srcG,srcB,srcA,1] to determine the output red value, the second five determine the output green value, etc.
         * The value must either be an array or comma delimited string of 20 numbers.
         * @version Egret 3.1.0
         * @platform Web
         * @language en_US
         */
        /**
         * 构成应用于所呈示的元素的一个 4x5 矩阵的、以逗号分隔的 20 个双精度数的列表。
         * 矩阵以行作为主要顺序，即用第一行五个元素乘以矢量 [srcR,srcG,srcB,srcA,1] 以确定输出的红色值，用第二行的五个元素确定输出的绿色值，等等。
         * 该值必须为 20 个数字组成的数组或以逗号分隔的字符串。
         * @version Egret 3.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          for (var i2 = 0; i2 < 20; i2++) {
            this.matrix2[i2] = this.$matrix[i2];
          }
          return this.matrix2;
        },
        set: function(value) {
          this.setMatrix(value);
        },
        enumerable: true,
        configurable: true
      });
      ColorMatrixFilter2.prototype.setMatrix = function(value) {
        if (value) {
          for (var i2 = 0; i2 < 20; i2++) {
            this.$matrix[i2] = value[i2];
          }
        } else {
          for (var i2 = 0; i2 < 20; i2++) {
            this.$matrix[i2] = i2 == 0 || i2 == 6 || i2 == 12 || i2 == 18 ? 1 : 0;
          }
        }
        var $matrix = this.$matrix;
        var matrix = this.$uniforms.matrix;
        var colorAdd = this.$uniforms.colorAdd;
        for (var i2 = 0, j = 0; i2 < $matrix.length; i2++) {
          if (i2 === 4) {
            colorAdd.x = $matrix[i2] / 255;
          } else if (i2 === 9) {
            colorAdd.y = $matrix[i2] / 255;
          } else if (i2 === 14) {
            colorAdd.z = $matrix[i2] / 255;
          } else if (i2 === 19) {
            colorAdd.w = $matrix[i2] / 255;
          } else {
            matrix[j] = $matrix[i2];
            j++;
          }
        }
        this.onPropertyChange();
      };
      ColorMatrixFilter2.prototype.$toJson = function() {
        return '{"matrix": [' + this.$matrix.toString() + "]}";
      };
      return ColorMatrixFilter2;
    })(egret2.Filter);
    egret2.ColorMatrixFilter = ColorMatrixFilter;
    __reflect(ColorMatrixFilter.prototype, "egret.ColorMatrixFilter");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var SOURCE_KEY_MAP = {};
    var chars2 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".split("");
    var uuid = new Array(36);
    var rnd = 0, r;
    var generateUUID = function() {
      for (var i2 = 0; i2 < 36; i2++) {
        if (i2 === 8 || i2 === 13 || i2 === 18 || i2 === 23) {
          uuid[i2] = "-";
        } else if (i2 === 14) {
          uuid[i2] = "4";
        } else {
          if (rnd <= 2)
            rnd = 33554432 + Math.random() * 16777216 | 0;
          r = rnd & 15;
          rnd = rnd >> 4;
          uuid[i2] = chars2[i2 === 19 ? r & 3 | 8 : r];
        }
      }
      return uuid.join("");
    };
    var CustomFilter = (function(_super) {
      __extends(CustomFilter2, _super);
      function CustomFilter2(vertexSrc, fragmentSrc, uniforms) {
        if (uniforms === void 0) {
          uniforms = {};
        }
        var _this = _super.call(this) || this;
        _this.$padding = 0;
        _this.$vertexSrc = vertexSrc;
        _this.$fragmentSrc = fragmentSrc;
        var tempKey = vertexSrc + fragmentSrc;
        if (!SOURCE_KEY_MAP[tempKey]) {
          SOURCE_KEY_MAP[tempKey] = generateUUID();
        }
        _this.$shaderKey = SOURCE_KEY_MAP[tempKey];
        _this.$uniforms = uniforms;
        _this.type = "custom";
        return _this;
      }
      Object.defineProperty(CustomFilter2.prototype, "padding", {
        /**
         * The inner margin of the filter.
         * If the desired area of the custom filter is larger than the original area (stroke, etc.), you need to set it manually.
         * @version Egret 4.1.0
         * @platform Web
         * @language en_US
         */
        /**
         * 滤镜的内边距
         * 如果自定义滤镜所需区域比原区域大（描边等），需要手动设置
         * @version Egret 4.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$padding;
        },
        set: function(value) {
          var self = this;
          if (self.$padding == value) {
            return;
          }
          self.$padding = value;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(CustomFilter2.prototype, "uniforms", {
        /**
         * The initial value of the uniform in the shader (key, value one-to-one correspondence), currently only supports numbers and arrays.
         * @version Egret 4.1.0
         * @platform Web
         * @language en_US
         */
        /**
         * 着色器中uniform的初始值（key，value一一对应），目前仅支持数字和数组。
         * @version Egret 4.1.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$uniforms;
        },
        enumerable: true,
        configurable: true
      });
      CustomFilter2.prototype.onPropertyChange = function() {
        if (egret2.nativeRender) {
          var self_1 = this;
          egret_native.NativeDisplayObject.setFilterPadding(self_1.$id, self_1.$padding, self_1.$padding, self_1.$padding, self_1.$padding);
          egret_native.NativeDisplayObject.setDataToFilter(self_1);
        }
      };
      return CustomFilter2;
    })(egret2.Filter);
    egret2.CustomFilter = CustomFilter;
    __reflect(CustomFilter.prototype, "egret.CustomFilter");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var DropShadowFilter = (function(_super) {
      __extends(DropShadowFilter2, _super);
      function DropShadowFilter2(distance, angle, color, alpha, blurX, blurY, strength, quality, inner, knockout, hideObject) {
        if (distance === void 0) {
          distance = 4;
        }
        if (angle === void 0) {
          angle = 45;
        }
        if (color === void 0) {
          color = 0;
        }
        if (alpha === void 0) {
          alpha = 1;
        }
        if (blurX === void 0) {
          blurX = 4;
        }
        if (blurY === void 0) {
          blurY = 4;
        }
        if (strength === void 0) {
          strength = 1;
        }
        if (quality === void 0) {
          quality = 1;
        }
        if (inner === void 0) {
          inner = false;
        }
        if (knockout === void 0) {
          knockout = false;
        }
        if (hideObject === void 0) {
          hideObject = false;
        }
        var _this = _super.call(this, color, alpha, blurX, blurY, strength, quality, inner, knockout) || this;
        var self = _this;
        self.$distance = distance;
        self.$angle = angle;
        self.$hideObject = hideObject;
        self.$uniforms.dist = distance;
        self.$uniforms.angle = angle / 180 * Math.PI;
        self.$uniforms.hideObject = hideObject ? 1 : 0;
        self.onPropertyChange();
        return _this;
      }
      Object.defineProperty(DropShadowFilter2.prototype, "distance", {
        /**
         * The offset distance of the bevel.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 阴影的偏移距离，以像素为单位。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$distance;
        },
        set: function(value) {
          var self = this;
          if (self.$distance == value) {
            return;
          }
          self.$distance = value;
          self.$uniforms.dist = value;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DropShadowFilter2.prototype, "angle", {
        /**
         * The angle of the bevel.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 阴影的角度。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$angle;
        },
        set: function(value) {
          var self = this;
          if (self.$angle == value) {
            return;
          }
          self.$angle = value;
          self.$uniforms.angle = value / 180 * Math.PI;
          self.onPropertyChange();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(DropShadowFilter2.prototype, "hideObject", {
        /**
         * Indicates whether or not the object is hidden.
         * @version Egret 3.1.4
         * @platform Web
         * @language en_US
         */
        /**
         * 表示是否隐藏对象。
         * @version Egret 3.1.4
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$hideObject;
        },
        set: function(value) {
          if (this.$hideObject == value) {
            return;
          }
          this.$hideObject = value;
          this.$uniforms.hideObject = value ? 1 : 0;
        },
        enumerable: true,
        configurable: true
      });
      DropShadowFilter2.prototype.$toJson = function() {
        return '{"distance": ' + this.$distance + ', "angle": ' + this.$angle + ', "color": ' + this.$color + ', "red": ' + this.$red + ', "green": ' + this.$green + ', "blue": ' + this.$blue + ', "alpha": ' + this.$alpha + ', "blurX": ' + this.$blurX + ', "blurY": ' + this.blurY + ', "strength": ' + this.$strength + ', "quality": ' + this.$quality + ', "inner": ' + this.$inner + ', "knockout": ' + this.$knockout + ', "hideObject": ' + this.$hideObject + "}";
      };
      DropShadowFilter2.prototype.updatePadding = function() {
        var self = this;
        self.paddingLeft = self.blurX;
        self.paddingRight = self.blurX;
        self.paddingTop = self.blurY;
        self.paddingBottom = self.blurY;
        var distance = self.distance || 0;
        var angle = self.angle || 0;
        var distanceX = 0;
        var distanceY = 0;
        if (distance != 0) {
          distanceX = distance * egret2.NumberUtils.cos(angle);
          if (distanceX > 0) {
            distanceX = Math.ceil(distanceX);
          } else {
            distanceX = Math.floor(distanceX);
          }
          distanceY = distance * egret2.NumberUtils.sin(angle);
          if (distanceY > 0) {
            distanceY = Math.ceil(distanceY);
          } else {
            distanceY = Math.floor(distanceY);
          }
          self.paddingLeft += distanceX;
          self.paddingRight += distanceX;
          self.paddingTop += distanceY;
          self.paddingBottom += distanceY;
        }
      };
      return DropShadowFilter2;
    })(egret2.GlowFilter);
    egret2.DropShadowFilter = DropShadowFilter;
    __reflect(DropShadowFilter.prototype, "egret.DropShadowFilter");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var GradientType = (function() {
      function GradientType2() {
      }
      GradientType2.LINEAR = "linear";
      GradientType2.RADIAL = "radial";
      return GradientType2;
    })();
    egret2.GradientType = GradientType;
    __reflect(GradientType.prototype, "egret.GradientType");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function clampAngle(value) {
      value %= Math.PI * 2;
      if (value < 0) {
        value += Math.PI * 2;
      }
      return value;
    }
    function createBezierPoints(pointsData, pointsAmount) {
      var points = [];
      for (var i2 = 0; i2 < pointsAmount; i2++) {
        var point = getBezierPointByFactor(pointsData, i2 / pointsAmount);
        if (point)
          points.push(point);
      }
      return points;
    }
    function getBezierPointByFactor(pointsData, t) {
      var i2 = 0;
      var x = 0, y = 0;
      var len = pointsData.length;
      if (len / 2 == 3) {
        var x0 = pointsData[i2++];
        var y0 = pointsData[i2++];
        var x1 = pointsData[i2++];
        var y1 = pointsData[i2++];
        var x2 = pointsData[i2++];
        var y2 = pointsData[i2++];
        x = getCurvePoint(x0, x1, x2, t);
        y = getCurvePoint(y0, y1, y2, t);
      } else if (len / 2 == 4) {
        var x0 = pointsData[i2++];
        var y0 = pointsData[i2++];
        var x1 = pointsData[i2++];
        var y1 = pointsData[i2++];
        var x2 = pointsData[i2++];
        var y2 = pointsData[i2++];
        var x3 = pointsData[i2++];
        var y3 = pointsData[i2++];
        x = getCubicCurvePoint(x0, x1, x2, x3, t);
        y = getCubicCurvePoint(y0, y1, y2, y3, t);
      }
      return egret2.Point.create(x, y);
    }
    function getCurvePoint(value0, value1, value2, factor) {
      var result = Math.pow(1 - factor, 2) * value0 + 2 * factor * (1 - factor) * value1 + Math.pow(factor, 2) * value2;
      return result;
    }
    function getCubicCurvePoint(value0, value1, value2, value3, factor) {
      var result = Math.pow(1 - factor, 3) * value0 + 3 * factor * Math.pow(1 - factor, 2) * value1 + 3 * (1 - factor) * Math.pow(factor, 2) * value2 + Math.pow(factor, 3) * value3;
      return result;
    }
    var Graphics = (function(_super) {
      __extends(Graphics2, _super);
      function Graphics2() {
        var _this = _super.call(this) || this;
        _this.lastX = 0;
        _this.lastY = 0;
        _this.fillPath = null;
        _this.strokePath = null;
        _this.topLeftStrokeWidth = 0;
        _this.bottomRightStrokeWidth = 0;
        _this.minX = Infinity;
        _this.minY = Infinity;
        _this.maxX = -Infinity;
        _this.maxY = -Infinity;
        _this.includeLastPosition = true;
        _this.$renderNode = new egret2.sys.GraphicsNode();
        return _this;
      }
      Graphics2.prototype.$setTarget = function(target) {
        if (this.$targetDisplay) {
          this.$targetDisplay.$renderNode = null;
        }
        target.$renderNode = this.$renderNode;
        this.$targetDisplay = target;
        this.$targetIsSprite = target instanceof egret2.Sprite;
      };
      Graphics2.prototype.setStrokeWidth = function(width) {
        switch (width) {
          case 1:
            this.topLeftStrokeWidth = 0;
            this.bottomRightStrokeWidth = 1;
            break;
          case 3:
            this.topLeftStrokeWidth = 1;
            this.bottomRightStrokeWidth = 2;
            break;
          default:
            var half = Math.ceil(width * 0.5) | 0;
            this.topLeftStrokeWidth = half;
            this.bottomRightStrokeWidth = half;
            break;
        }
      };
      Graphics2.prototype.beginFill = function(color, alpha) {
        if (alpha === void 0) {
          alpha = 1;
        }
        color = +color || 0;
        alpha = +alpha || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setBeginFill(color, alpha);
        }
        this.fillPath = this.$renderNode.beginFill(color, alpha, this.strokePath);
        if (this.$renderNode.drawData.length > 1) {
          this.fillPath.moveTo(this.lastX, this.lastY);
        }
      };
      Graphics2.prototype.beginGradientFill = function(type, colors, alphas, ratios, matrix) {
        if (matrix === void 0) {
          matrix = null;
        }
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setBeginGradientFill(type, colors, alphas, ratios, matrix);
        }
        this.fillPath = this.$renderNode.beginGradientFill(type, colors, alphas, ratios, matrix, this.strokePath);
        if (this.$renderNode.drawData.length > 1) {
          this.fillPath.moveTo(this.lastX, this.lastY);
        }
      };
      Graphics2.prototype.endFill = function() {
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setEndFill();
        }
        this.fillPath = null;
      };
      Graphics2.prototype.lineStyle = function(thickness, color, alpha, pixelHinting, scaleMode, caps, joints, miterLimit, lineDash) {
        if (thickness === void 0) {
          thickness = NaN;
        }
        if (color === void 0) {
          color = 0;
        }
        if (alpha === void 0) {
          alpha = 1;
        }
        if (pixelHinting === void 0) {
          pixelHinting = false;
        }
        if (scaleMode === void 0) {
          scaleMode = "normal";
        }
        if (caps === void 0) {
          caps = null;
        }
        if (joints === void 0) {
          joints = null;
        }
        if (miterLimit === void 0) {
          miterLimit = 3;
        }
        thickness = +thickness || 0;
        color = +color || 0;
        alpha = +alpha || 0;
        miterLimit = +miterLimit || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setLineStyle(thickness, color, alpha, pixelHinting, scaleMode, caps, joints, miterLimit);
        }
        if (thickness <= 0) {
          this.strokePath = null;
          this.setStrokeWidth(0);
        } else {
          this.setStrokeWidth(thickness);
          this.strokePath = this.$renderNode.lineStyle(thickness, color, alpha, caps, joints, miterLimit, lineDash);
          if (this.$renderNode.drawData.length > 1) {
            this.strokePath.moveTo(this.lastX, this.lastY);
          }
        }
      };
      Graphics2.prototype.drawRect = function(x, y, width, height) {
        x = +x || 0;
        y = +y || 0;
        width = +width || 0;
        height = +height || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setDrawRect(x, y, width, height);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.drawRect(x, y, width, height);
        strokePath && strokePath.drawRect(x, y, width, height);
        this.extendBoundsByPoint(x + width, y + height);
        this.updatePosition(x, y);
        this.dirty();
      };
      Graphics2.prototype.drawRoundRect = function(x, y, width, height, ellipseWidth, ellipseHeight) {
        x = +x || 0;
        y = +y || 0;
        width = +width || 0;
        height = +height || 0;
        ellipseWidth = +ellipseWidth || 0;
        ellipseHeight = +ellipseHeight || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setDrawRoundRect(x, y, width, height, ellipseWidth, ellipseHeight);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.drawRoundRect(x, y, width, height, ellipseWidth, ellipseHeight);
        strokePath && strokePath.drawRoundRect(x, y, width, height, ellipseWidth, ellipseHeight);
        var radiusX = ellipseWidth * 0.5 | 0;
        var radiusY = ellipseHeight ? ellipseHeight * 0.5 | 0 : radiusX;
        var right = x + width;
        var bottom = y + height;
        var ybw = bottom - radiusY;
        this.extendBoundsByPoint(x, y);
        this.extendBoundsByPoint(right, bottom);
        this.updatePosition(right, ybw);
        this.dirty();
      };
      Graphics2.prototype.drawCircle = function(x, y, radius) {
        x = +x || 0;
        y = +y || 0;
        radius = +radius || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setDrawCircle(x, y, radius);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.drawCircle(x, y, radius);
        strokePath && strokePath.drawCircle(x, y, radius);
        this.extendBoundsByPoint(x - radius - 1, y - radius - 1);
        this.extendBoundsByPoint(x + radius + 2, y + radius + 2);
        this.updatePosition(x + radius, y);
        this.dirty();
      };
      Graphics2.prototype.drawEllipse = function(x, y, width, height) {
        x = +x || 0;
        y = +y || 0;
        width = +width || 0;
        height = +height || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setDrawEllipse(x, y, width, height);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.drawEllipse(x, y, width, height);
        strokePath && strokePath.drawEllipse(x, y, width, height);
        this.extendBoundsByPoint(x - 1, y - 1);
        this.extendBoundsByPoint(x + width + 2, y + height + 2);
        this.updatePosition(x + width, y + height * 0.5);
        this.dirty();
      };
      Graphics2.prototype.moveTo = function(x, y) {
        x = +x || 0;
        y = +y || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setMoveTo(x, y);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.moveTo(x, y);
        strokePath && strokePath.moveTo(x, y);
        this.includeLastPosition = false;
        this.lastX = x;
        this.lastY = y;
        this.dirty();
      };
      Graphics2.prototype.lineTo = function(x, y) {
        x = +x || 0;
        y = +y || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setLineTo(x, y);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.lineTo(x, y);
        strokePath && strokePath.lineTo(x, y);
        this.updatePosition(x, y);
        this.dirty();
      };
      Graphics2.prototype.curveTo = function(controlX, controlY, anchorX, anchorY) {
        controlX = +controlX || 0;
        controlY = +controlY || 0;
        anchorX = +anchorX || 0;
        anchorY = +anchorY || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setCurveTo(controlX, controlY, anchorX, anchorY);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.curveTo(controlX, controlY, anchorX, anchorY);
        strokePath && strokePath.curveTo(controlX, controlY, anchorX, anchorY);
        var lastX = this.lastX || 0;
        var lastY = this.lastY || 0;
        var bezierPoints = createBezierPoints([lastX, lastY, controlX, controlY, anchorX, anchorY], 50);
        for (var i2 = 0; i2 < bezierPoints.length; i2++) {
          var point = bezierPoints[i2];
          this.extendBoundsByPoint(point.x, point.y);
          egret2.Point.release(point);
        }
        this.extendBoundsByPoint(anchorX, anchorY);
        this.updatePosition(anchorX, anchorY);
        this.dirty();
      };
      Graphics2.prototype.cubicCurveTo = function(controlX1, controlY1, controlX2, controlY2, anchorX, anchorY) {
        controlX1 = +controlX1 || 0;
        controlY1 = +controlY1 || 0;
        controlX2 = +controlX2 || 0;
        controlY2 = +controlY2 || 0;
        anchorX = +anchorX || 0;
        anchorY = +anchorY || 0;
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setCubicCurveTo(controlX1, controlY1, controlX2, controlY2, anchorX, anchorY);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        fillPath && fillPath.cubicCurveTo(controlX1, controlY1, controlX2, controlY2, anchorX, anchorY);
        strokePath && strokePath.cubicCurveTo(controlX1, controlY1, controlX2, controlY2, anchorX, anchorY);
        var lastX = this.lastX || 0;
        var lastY = this.lastY || 0;
        var bezierPoints = createBezierPoints([lastX, lastY, controlX1, controlY1, controlX2, controlY2, anchorX, anchorY], 50);
        for (var i2 = 0; i2 < bezierPoints.length; i2++) {
          var point = bezierPoints[i2];
          this.extendBoundsByPoint(point.x, point.y);
          egret2.Point.release(point);
        }
        this.extendBoundsByPoint(anchorX, anchorY);
        this.updatePosition(anchorX, anchorY);
        this.dirty();
      };
      Graphics2.prototype.drawArc = function(x, y, radius, startAngle, endAngle, anticlockwise) {
        if (radius < 0 || startAngle === endAngle) {
          return;
        }
        x = +x || 0;
        y = +y || 0;
        radius = +radius || 0;
        startAngle = +startAngle || 0;
        endAngle = +endAngle || 0;
        anticlockwise = !!anticlockwise;
        startAngle = clampAngle(startAngle);
        endAngle = clampAngle(endAngle);
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setDrawArc(x, y, radius, startAngle, endAngle, anticlockwise);
        }
        var fillPath = this.fillPath;
        var strokePath = this.strokePath;
        if (fillPath) {
          fillPath.$lastX = this.lastX;
          fillPath.$lastY = this.lastY;
          fillPath.drawArc(x, y, radius, startAngle, endAngle, anticlockwise);
        }
        if (strokePath) {
          strokePath.$lastX = this.lastX;
          strokePath.$lastY = this.lastY;
          strokePath.drawArc(x, y, radius, startAngle, endAngle, anticlockwise);
        }
        if (anticlockwise) {
          this.arcBounds(x, y, radius, endAngle, startAngle);
        } else {
          this.arcBounds(x, y, radius, startAngle, endAngle);
        }
        var endX = x + Math.cos(endAngle) * radius;
        var endY = y + Math.sin(endAngle) * radius;
        this.updatePosition(endX, endY);
        this.dirty();
      };
      Graphics2.prototype.dirty = function() {
        var self = this;
        self.$renderNode.dirtyRender = true;
        if (!egret2.nativeRender) {
          var target = self.$targetDisplay;
          target.$cacheDirty = true;
          var p = target.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = target.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Graphics2.prototype.arcBounds = function(x, y, radius, startAngle, endAngle) {
        var PI = Math.PI;
        if (Math.abs(startAngle - endAngle) < 0.01) {
          this.extendBoundsByPoint(x - radius, y - radius);
          this.extendBoundsByPoint(x + radius, y + radius);
          return;
        }
        if (startAngle > endAngle) {
          endAngle += PI * 2;
        }
        var startX = Math.cos(startAngle) * radius;
        var endX = Math.cos(endAngle) * radius;
        var xMin = Math.min(startX, endX);
        var xMax = Math.max(startX, endX);
        var startY = Math.sin(startAngle) * radius;
        var endY = Math.sin(endAngle) * radius;
        var yMin = Math.min(startY, endY);
        var yMax = Math.max(startY, endY);
        var startRange = startAngle / (PI * 0.5);
        var endRange = endAngle / (PI * 0.5);
        for (var i2 = Math.ceil(startRange); i2 <= endRange; i2++) {
          switch (i2 % 4) {
            case 0:
              xMax = radius;
              break;
            case 1:
              yMax = radius;
              break;
            case 2:
              xMin = -radius;
              break;
            case 3:
              yMin = -radius;
              break;
          }
        }
        xMin = Math.floor(xMin);
        yMin = Math.floor(yMin);
        xMax = Math.ceil(xMax);
        yMax = Math.ceil(yMax);
        this.extendBoundsByPoint(xMin + x, yMin + y);
        this.extendBoundsByPoint(xMax + x, yMax + y);
      };
      Graphics2.prototype.clear = function() {
        if (egret2.nativeRender) {
          this.$targetDisplay.$nativeDisplayObject.setGraphicsClear();
        }
        this.$renderNode.clear();
        this.updatePosition(0, 0);
        this.minX = Infinity;
        this.minY = Infinity;
        this.maxX = -Infinity;
        this.maxY = -Infinity;
        this.dirty();
      };
      Graphics2.prototype.extendBoundsByPoint = function(x, y) {
        this.extendBoundsByX(x);
        this.extendBoundsByY(y);
      };
      Graphics2.prototype.extendBoundsByX = function(x) {
        this.minX = Math.min(this.minX, x - this.topLeftStrokeWidth);
        this.maxX = Math.max(this.maxX, x + this.bottomRightStrokeWidth);
        this.updateNodeBounds();
      };
      Graphics2.prototype.extendBoundsByY = function(y) {
        this.minY = Math.min(this.minY, y - this.topLeftStrokeWidth);
        this.maxY = Math.max(this.maxY, y + this.bottomRightStrokeWidth);
        this.updateNodeBounds();
      };
      Graphics2.prototype.updateNodeBounds = function() {
        var node = this.$renderNode;
        node.x = this.minX;
        node.y = this.minY;
        node.width = Math.ceil(this.maxX - this.minX);
        node.height = Math.ceil(this.maxY - this.minY);
      };
      Graphics2.prototype.updatePosition = function(x, y) {
        if (!this.includeLastPosition) {
          this.extendBoundsByPoint(this.lastX, this.lastY);
          this.includeLastPosition = true;
        }
        this.lastX = x;
        this.lastY = y;
        this.extendBoundsByPoint(x, y);
      };
      Graphics2.prototype.$measureContentBounds = function(bounds) {
        if (this.minX === Infinity) {
          bounds.setEmpty();
        } else {
          bounds.setTo(this.minX, this.minY, this.maxX - this.minX, this.maxY - this.minY);
        }
      };
      Graphics2.prototype.$hitTest = function(stageX, stageY) {
        var target = this.$targetDisplay;
        var m = target.$getInvertedConcatenatedMatrix();
        var localX = m.a * stageX + m.c * stageY + m.tx;
        var localY = m.b * stageX + m.d * stageY + m.ty;
        var buffer = egret2.sys.canvasHitTestBuffer;
        buffer.resize(3, 3);
        var node = this.$renderNode;
        var matrix = egret2.Matrix.create();
        matrix.identity();
        matrix.translate(1 - localX, 1 - localY);
        egret2.sys.canvasRenderer.drawNodeToBuffer(node, buffer, matrix, true);
        egret2.Matrix.release(matrix);
        try {
          var data = buffer.getPixels(1, 1);
          if (data[3] === 0) {
            return null;
          }
        } catch (e) {
          throw new Error(egret2.sys.tr(1039));
        }
        return target;
      };
      Graphics2.prototype.$onRemoveFromStage = function() {
        if (this.$renderNode) {
          this.$renderNode.clean();
        }
        if (egret2.nativeRender) {
          egret_native.NativeDisplayObject.disposeGraphicData(this);
        }
      };
      return Graphics2;
    })(egret2.HashObject);
    egret2.Graphics = Graphics;
    __reflect(Graphics.prototype, "egret.Graphics");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var PI = Math.PI;
    var TwoPI = PI * 2;
    var DEG_TO_RAD2 = PI / 180;
    var matrixPool = [];
    var Matrix = (function(_super) {
      __extends(Matrix2, _super);
      function Matrix2(a, b, c, d, tx, ty) {
        if (a === void 0) {
          a = 1;
        }
        if (b === void 0) {
          b = 0;
        }
        if (c === void 0) {
          c = 0;
        }
        if (d === void 0) {
          d = 1;
        }
        if (tx === void 0) {
          tx = 0;
        }
        if (ty === void 0) {
          ty = 0;
        }
        var _this = _super.call(this) || this;
        _this.a = a;
        _this.b = b;
        _this.c = c;
        _this.d = d;
        _this.tx = tx;
        _this.ty = ty;
        return _this;
      }
      Matrix2.release = function(matrix) {
        if (!matrix) {
          return;
        }
        matrixPool.push(matrix);
      };
      Matrix2.create = function() {
        var matrix = matrixPool.pop();
        if (!matrix) {
          matrix = new Matrix2();
        }
        return matrix;
      };
      Matrix2.prototype.clone = function() {
        return new Matrix2(this.a, this.b, this.c, this.d, this.tx, this.ty);
      };
      Matrix2.prototype.concat = function(other) {
        var a = this.a * other.a;
        var b = 0;
        var c = 0;
        var d = this.d * other.d;
        var tx = this.tx * other.a + other.tx;
        var ty = this.ty * other.d + other.ty;
        if (this.b !== 0 || this.c !== 0 || other.b !== 0 || other.c !== 0) {
          a += this.b * other.c;
          d += this.c * other.b;
          b += this.a * other.b + this.b * other.d;
          c += this.c * other.a + this.d * other.c;
          tx += this.ty * other.c;
          ty += this.tx * other.b;
        }
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.tx = tx;
        this.ty = ty;
      };
      Matrix2.prototype.copyFrom = function(other) {
        this.a = other.a;
        this.b = other.b;
        this.c = other.c;
        this.d = other.d;
        this.tx = other.tx;
        this.ty = other.ty;
        return this;
      };
      Matrix2.prototype.identity = function() {
        this.a = this.d = 1;
        this.b = this.c = this.tx = this.ty = 0;
      };
      Matrix2.prototype.invert = function() {
        this.$invertInto(this);
      };
      Matrix2.prototype.$invertInto = function(target) {
        var a = this.a;
        var b = this.b;
        var c = this.c;
        var d = this.d;
        var tx = this.tx;
        var ty = this.ty;
        if (b == 0 && c == 0) {
          target.b = target.c = 0;
          if (a == 0 || d == 0) {
            target.a = target.d = target.tx = target.ty = 0;
          } else {
            a = target.a = 1 / a;
            d = target.d = 1 / d;
            target.tx = -a * tx;
            target.ty = -d * ty;
          }
          return;
        }
        var determinant = a * d - b * c;
        if (determinant == 0) {
          target.identity();
          return;
        }
        determinant = 1 / determinant;
        var k = target.a = d * determinant;
        b = target.b = -b * determinant;
        c = target.c = -c * determinant;
        d = target.d = a * determinant;
        target.tx = -(k * tx + c * ty);
        target.ty = -(b * tx + d * ty);
      };
      Matrix2.prototype.rotate = function(angle) {
        angle = +angle;
        if (angle !== 0) {
          angle = angle / DEG_TO_RAD2;
          var u = egret2.NumberUtils.cos(angle);
          var v = egret2.NumberUtils.sin(angle);
          var ta = this.a;
          var tb = this.b;
          var tc = this.c;
          var td = this.d;
          var ttx = this.tx;
          var tty = this.ty;
          this.a = ta * u - tb * v;
          this.b = ta * v + tb * u;
          this.c = tc * u - td * v;
          this.d = tc * v + td * u;
          this.tx = ttx * u - tty * v;
          this.ty = ttx * v + tty * u;
        }
      };
      Matrix2.prototype.scale = function(sx, sy) {
        if (sx !== 1) {
          this.a *= sx;
          this.c *= sx;
          this.tx *= sx;
        }
        if (sy !== 1) {
          this.b *= sy;
          this.d *= sy;
          this.ty *= sy;
        }
      };
      Matrix2.prototype.setTo = function(a, b, c, d, tx, ty) {
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.tx = tx;
        this.ty = ty;
        return this;
      };
      Matrix2.prototype.transformPoint = function(pointX, pointY, resultPoint) {
        var x = this.a * pointX + this.c * pointY + this.tx;
        var y = this.b * pointX + this.d * pointY + this.ty;
        if (resultPoint) {
          resultPoint.setTo(x, y);
          return resultPoint;
        }
        return new egret2.Point(x, y);
      };
      Matrix2.prototype.translate = function(dx, dy) {
        this.tx += dx;
        this.ty += dy;
      };
      Matrix2.prototype.equals = function(other) {
        return this.a == other.a && this.b == other.b && this.c == other.c && this.d == other.d && this.tx == other.tx && this.ty == other.ty;
      };
      Matrix2.prototype.prepend = function(a, b, c, d, tx, ty) {
        var tx1 = this.tx;
        if (a != 1 || b != 0 || c != 0 || d != 1) {
          var a1 = this.a;
          var c1 = this.c;
          this.a = a1 * a + this.b * c;
          this.b = a1 * b + this.b * d;
          this.c = c1 * a + this.d * c;
          this.d = c1 * b + this.d * d;
        }
        this.tx = tx1 * a + this.ty * c + tx;
        this.ty = tx1 * b + this.ty * d + ty;
        return this;
      };
      Matrix2.prototype.append = function(a, b, c, d, tx, ty) {
        var a1 = this.a;
        var b1 = this.b;
        var c1 = this.c;
        var d1 = this.d;
        if (a != 1 || b != 0 || c != 0 || d != 1) {
          this.a = a * a1 + b * c1;
          this.b = a * b1 + b * d1;
          this.c = c * a1 + d * c1;
          this.d = c * b1 + d * d1;
        }
        this.tx = tx * a1 + ty * c1 + this.tx;
        this.ty = tx * b1 + ty * d1 + this.ty;
        return this;
      };
      Matrix2.prototype.deltaTransformPoint = function(point) {
        var self = this;
        var x = self.a * point.x + self.c * point.y;
        var y = self.b * point.x + self.d * point.y;
        return new egret2.Point(x, y);
      };
      Matrix2.prototype.toString = function() {
        return "(a=" + this.a + ", b=" + this.b + ", c=" + this.c + ", d=" + this.d + ", tx=" + this.tx + ", ty=" + this.ty + ")";
      };
      Matrix2.prototype.createBox = function(scaleX, scaleY, rotation, tx, ty) {
        if (rotation === void 0) {
          rotation = 0;
        }
        if (tx === void 0) {
          tx = 0;
        }
        if (ty === void 0) {
          ty = 0;
        }
        var self = this;
        if (rotation !== 0) {
          rotation = rotation / DEG_TO_RAD2;
          var u = egret2.NumberUtils.cos(rotation);
          var v = egret2.NumberUtils.sin(rotation);
          self.a = u * scaleX;
          self.b = v * scaleY;
          self.c = -v * scaleX;
          self.d = u * scaleY;
        } else {
          self.a = scaleX;
          self.b = 0;
          self.c = 0;
          self.d = scaleY;
        }
        self.tx = tx;
        self.ty = ty;
      };
      Matrix2.prototype.createGradientBox = function(width, height, rotation, tx, ty) {
        if (rotation === void 0) {
          rotation = 0;
        }
        if (tx === void 0) {
          tx = 0;
        }
        if (ty === void 0) {
          ty = 0;
        }
        this.createBox(width / 1638.4, height / 1638.4, rotation, tx + width / 2, ty + height / 2);
      };
      Matrix2.prototype.$transformBounds = function(bounds) {
        var a = this.a;
        var b = this.b;
        var c = this.c;
        var d = this.d;
        var tx = this.tx;
        var ty = this.ty;
        var x = bounds.x;
        var y = bounds.y;
        var xMax = x + bounds.width;
        var yMax = y + bounds.height;
        var x0 = a * x + c * y + tx;
        var y0 = b * x + d * y + ty;
        var x1 = a * xMax + c * y + tx;
        var y1 = b * xMax + d * y + ty;
        var x2 = a * xMax + c * yMax + tx;
        var y2 = b * xMax + d * yMax + ty;
        var x3 = a * x + c * yMax + tx;
        var y3 = b * x + d * yMax + ty;
        var tmp = 0;
        if (x0 > x1) {
          tmp = x0;
          x0 = x1;
          x1 = tmp;
        }
        if (x2 > x3) {
          tmp = x2;
          x2 = x3;
          x3 = tmp;
        }
        bounds.x = Math.floor(x0 < x2 ? x0 : x2);
        bounds.width = Math.ceil((x1 > x3 ? x1 : x3) - bounds.x);
        if (y0 > y1) {
          tmp = y0;
          y0 = y1;
          y1 = tmp;
        }
        if (y2 > y3) {
          tmp = y2;
          y2 = y3;
          y3 = tmp;
        }
        bounds.y = Math.floor(y0 < y2 ? y0 : y2);
        bounds.height = Math.ceil((y1 > y3 ? y1 : y3) - bounds.y);
      };
      Matrix2.prototype.getDeterminant = function() {
        return this.a * this.d - this.b * this.c;
      };
      Matrix2.prototype.$getScaleX = function() {
        var m = this;
        if (m.b == 0) {
          return m.a;
        }
        var result = Math.sqrt(m.a * m.a + m.b * m.b);
        return this.getDeterminant() < 0 ? -result : result;
      };
      Matrix2.prototype.$getScaleY = function() {
        var m = this;
        if (m.c == 0) {
          return m.d;
        }
        var result = Math.sqrt(m.c * m.c + m.d * m.d);
        return this.getDeterminant() < 0 ? -result : result;
      };
      Matrix2.prototype.$getSkewX = function() {
        if (this.d < 0) {
          return Math.atan2(this.d, this.c) + PI / 2;
        } else {
          return Math.atan2(this.d, this.c) - PI / 2;
        }
      };
      Matrix2.prototype.$getSkewY = function() {
        if (this.a < 0) {
          return Math.atan2(this.b, this.a) - PI;
        } else {
          return Math.atan2(this.b, this.a);
        }
      };
      Matrix2.prototype.$updateScaleAndRotation = function(scaleX, scaleY, skewX, skewY) {
        if ((skewX == 0 || skewX == TwoPI) && (skewY == 0 || skewY == TwoPI)) {
          this.a = scaleX;
          this.b = this.c = 0;
          this.d = scaleY;
          return;
        }
        skewX = skewX / DEG_TO_RAD2;
        skewY = skewY / DEG_TO_RAD2;
        var u = egret2.NumberUtils.cos(skewX);
        var v = egret2.NumberUtils.sin(skewX);
        if (skewX == skewY) {
          this.a = u * scaleX;
          this.b = v * scaleX;
        } else {
          this.a = egret2.NumberUtils.cos(skewY) * scaleX;
          this.b = egret2.NumberUtils.sin(skewY) * scaleX;
        }
        this.c = -v * scaleY;
        this.d = u * scaleY;
      };
      Matrix2.prototype.$preMultiplyInto = function(other, target) {
        var a = other.a * this.a;
        var b = 0;
        var c = 0;
        var d = other.d * this.d;
        var tx = other.tx * this.a + this.tx;
        var ty = other.ty * this.d + this.ty;
        if (other.b !== 0 || other.c !== 0 || this.b !== 0 || this.c !== 0) {
          a += other.b * this.c;
          d += other.c * this.b;
          b += other.a * this.b + other.b * this.d;
          c += other.c * this.a + other.d * this.c;
          tx += other.ty * this.c;
          ty += other.tx * this.b;
        }
        target.a = a;
        target.b = b;
        target.c = c;
        target.d = d;
        target.tx = tx;
        target.ty = ty;
      };
      return Matrix2;
    })(egret2.HashObject);
    egret2.Matrix = Matrix;
    __reflect(Matrix.prototype, "egret.Matrix");
    egret2.$TempMatrix = new Matrix();
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var rectanglePool = [];
    var Rectangle = (function(_super) {
      __extends(Rectangle2, _super);
      function Rectangle2(x, y, width, height) {
        if (x === void 0) {
          x = 0;
        }
        if (y === void 0) {
          y = 0;
        }
        if (width === void 0) {
          width = 0;
        }
        if (height === void 0) {
          height = 0;
        }
        var _this = _super.call(this) || this;
        _this.x = x;
        _this.y = y;
        _this.width = width;
        _this.height = height;
        return _this;
      }
      Rectangle2.release = function(rect) {
        if (!rect) {
          return;
        }
        rectanglePool.push(rect);
      };
      Rectangle2.create = function() {
        var rect = rectanglePool.pop();
        if (!rect) {
          rect = new Rectangle2();
        }
        return rect;
      };
      Object.defineProperty(Rectangle2.prototype, "right", {
        /**
         * The sum of the x and width properties.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * x 和 width 属性的和。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.x + this.width;
        },
        set: function(value) {
          this.width = value - this.x;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Rectangle2.prototype, "bottom", {
        /**
         * The sum of the y and height properties.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * y 和 height 属性的和。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.y + this.height;
        },
        set: function(value) {
          this.height = value - this.y;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Rectangle2.prototype, "left", {
        /**
         * The x coordinate of the top-left corner of the rectangle. Changing the left property of a Rectangle object has
         * no effect on the y and height properties. However it does affect the width property, whereas changing the x value
         * does not affect the width property.
         * The value of the left property is equal to the value of the x property.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 矩形左上角的 x 坐标。更改 Rectangle 对象的 left 属性对 y 和 height 属性没有影响。但是，它会影响 width 属性，而更改 x 值不会影响 width 属性。
         * left 属性的值等于 x 属性的值。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.x;
        },
        set: function(value) {
          this.width += this.x - value;
          this.x = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Rectangle2.prototype, "top", {
        /**
         * The y coordinate of the top-left corner of the rectangle. Changing the top property of a Rectangle object has
         * no effect on the x and width properties. However it does affect the height property, whereas changing the y
         * value does not affect the height property.<br/>
         * The value of the top property is equal to the value of the y property.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 矩形左上角的 y 坐标。更改 Rectangle 对象的 top 属性对 x 和 width 属性没有影响。但是，它会影响 height 属性，而更改 y 值不会影响 height 属性。<br/>
         * top 属性的值等于 y 属性的值。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.y;
        },
        set: function(value) {
          this.height += this.y - value;
          this.y = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Rectangle2.prototype, "topLeft", {
        /**
         * The location of the Rectangle object's top-left corner, determined by the x and y coordinates of the point.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 由该点的 x 和 y 坐标确定的 Rectangle 对象左上角的位置。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return new egret2.Point(this.left, this.top);
        },
        set: function(value) {
          this.top = value.y;
          this.left = value.x;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Rectangle2.prototype, "bottomRight", {
        /**
         * The location of the Rectangle object's bottom-right corner, determined by the values of the right and bottom properties.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 由 right 和 bottom 属性的值确定的 Rectangle 对象的右下角的位置。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return new egret2.Point(this.right, this.bottom);
        },
        set: function(value) {
          this.bottom = value.y;
          this.right = value.x;
        },
        enumerable: true,
        configurable: true
      });
      Rectangle2.prototype.copyFrom = function(sourceRect) {
        this.x = sourceRect.x;
        this.y = sourceRect.y;
        this.width = sourceRect.width;
        this.height = sourceRect.height;
        return this;
      };
      Rectangle2.prototype.setTo = function(x, y, width, height) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        return this;
      };
      Rectangle2.prototype.contains = function(x, y) {
        return this.x <= x && this.x + this.width >= x && this.y <= y && this.y + this.height >= y;
      };
      Rectangle2.prototype.intersection = function(toIntersect) {
        return this.clone().$intersectInPlace(toIntersect);
      };
      Rectangle2.prototype.inflate = function(dx, dy) {
        this.x -= dx;
        this.width += 2 * dx;
        this.y -= dy;
        this.height += 2 * dy;
      };
      Rectangle2.prototype.$intersectInPlace = function(clipRect) {
        var x0 = this.x;
        var y0 = this.y;
        var x1 = clipRect.x;
        var y1 = clipRect.y;
        var l = Math.max(x0, x1);
        var r = Math.min(x0 + this.width, x1 + clipRect.width);
        if (l <= r) {
          var t = Math.max(y0, y1);
          var b = Math.min(y0 + this.height, y1 + clipRect.height);
          if (t <= b) {
            this.setTo(l, t, r - l, b - t);
            return this;
          }
        }
        this.setEmpty();
        return this;
      };
      Rectangle2.prototype.intersects = function(toIntersect) {
        return Math.max(this.x, toIntersect.x) <= Math.min(this.right, toIntersect.right) && Math.max(this.y, toIntersect.y) <= Math.min(this.bottom, toIntersect.bottom);
      };
      Rectangle2.prototype.isEmpty = function() {
        return this.width <= 0 || this.height <= 0;
      };
      Rectangle2.prototype.setEmpty = function() {
        this.x = 0;
        this.y = 0;
        this.width = 0;
        this.height = 0;
      };
      Rectangle2.prototype.clone = function() {
        return new Rectangle2(this.x, this.y, this.width, this.height);
      };
      Rectangle2.prototype.containsPoint = function(point) {
        if (this.x <= point.x && this.x + this.width > point.x && this.y <= point.y && this.y + this.height > point.y) {
          return true;
        }
        return false;
      };
      Rectangle2.prototype.containsRect = function(rect) {
        var r1 = rect.x + rect.width;
        var b1 = rect.y + rect.height;
        var r2 = this.x + this.width;
        var b2 = this.y + this.height;
        return rect.x >= this.x && rect.x < r2 && rect.y >= this.y && rect.y < b2 && r1 > this.x && r1 <= r2 && b1 > this.y && b1 <= b2;
      };
      Rectangle2.prototype.equals = function(toCompare) {
        if (this === toCompare) {
          return true;
        }
        return this.x === toCompare.x && this.y === toCompare.y && this.width === toCompare.width && this.height === toCompare.height;
      };
      Rectangle2.prototype.inflatePoint = function(point) {
        this.inflate(point.x, point.y);
      };
      Rectangle2.prototype.offset = function(dx, dy) {
        this.x += dx;
        this.y += dy;
      };
      Rectangle2.prototype.offsetPoint = function(point) {
        this.offset(point.x, point.y);
      };
      Rectangle2.prototype.toString = function() {
        return "(x=" + this.x + ", y=" + this.y + ", width=" + this.width + ", height=" + this.height + ")";
      };
      Rectangle2.prototype.union = function(toUnion) {
        var result = this.clone();
        if (toUnion.isEmpty()) {
          return result;
        }
        if (result.isEmpty()) {
          result.copyFrom(toUnion);
          return result;
        }
        var l = Math.min(result.x, toUnion.x);
        var t = Math.min(result.y, toUnion.y);
        result.setTo(l, t, Math.max(result.right, toUnion.right) - l, Math.max(result.bottom, toUnion.bottom) - t);
        return result;
      };
      Rectangle2.prototype.$getBaseWidth = function(angle) {
        var u = Math.abs(Math.cos(angle));
        var v = Math.abs(Math.sin(angle));
        return u * this.width + v * this.height;
      };
      Rectangle2.prototype.$getBaseHeight = function(angle) {
        var u = Math.abs(Math.cos(angle));
        var v = Math.abs(Math.sin(angle));
        return v * this.width + u * this.height;
      };
      return Rectangle2;
    })(egret2.HashObject);
    egret2.Rectangle = Rectangle;
    __reflect(Rectangle.prototype, "egret.Rectangle");
    egret2.$TempRectangle = new Rectangle();
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.$locale_strings = egret2.$locale_strings || {};
    egret2.$locale_strings["en_US"] = egret2.$locale_strings["en_US"] || {};
    var locale_strings = egret2.$locale_strings["en_US"];
    locale_strings[1001] = "Could not find Egret entry class: {0}\u3002";
    locale_strings[1002] = "Egret entry class '{0}' must inherit from egret.DisplayObject.";
    locale_strings[1003] = "Parameter {0} must be non-null.";
    locale_strings[1004] = "An object cannot be added as a child to one of it's children (or children's children, etc.).";
    locale_strings[1005] = "An object cannot be added as a child of itself.";
    locale_strings[1006] = "The supplied DisplayObject must be a child of the caller.";
    locale_strings[1007] = "An index specified for a parameter was out of range.";
    locale_strings[1008] = "Instantiate singleton error\uFF0Csingleton class {0} can not create multiple instances.";
    locale_strings[1009] = 'the Class {0} cannot use the property "{1}"';
    locale_strings[1010] = 'the property "{1}" of the Class "{0}" is readonly';
    locale_strings[1011] = "Stream Error. URL: {0}";
    locale_strings[1012] = "The type of parameter {0} must be Class.";
    locale_strings[1013] = "Variable assignment is NaN, please see the code!";
    locale_strings[1014] = 'the constant "{1}" of the Class "{0}" is read-only';
    locale_strings[1015] = "xml not found!";
    locale_strings[1016] = "{0}has been obsoleted";
    locale_strings[1017] = "The format of JSON file is incorrect: {0}\ndata: {1}";
    locale_strings[1018] = "the scale9Grid is not correct";
    locale_strings[1019] = "Network ab:{0}";
    locale_strings[1020] = "Cannot initialize Shader";
    locale_strings[1021] = "Current browser does not support webgl";
    locale_strings[1022] = "{0} ArgumentError";
    locale_strings[1023] = "This method is not available in the ScrollView!";
    locale_strings[1025] = "end of the file";
    locale_strings[1026] = "! EncodingError The code point {0} could not be encoded.";
    locale_strings[1027] = "DecodingError";
    locale_strings[1028] = ". called injection is not configured rule: {0}, please specify configuration during its initial years of injection rule, and then call the corresponding single case.";
    locale_strings[1029] = "Function.prototype.bind - what is trying to be bound is not callable";
    locale_strings[1033] = "Photos can not be used across domains toDataURL to convert base64";
    locale_strings[1034] = 'Music file decoding failed: "{0}", please use the standard conversion tool reconversion under mp3.';
    locale_strings[1035] = "Native does not support this feature!";
    locale_strings[1036] = "Sound has stopped, please recall Sound.play () to play the sound!";
    locale_strings[1037] = "Non-load the correct blob!";
    locale_strings[1038] = "XML format error!";
    locale_strings[1039] = "Cross domains pictures can not get pixel information!";
    locale_strings[1040] = "hitTestPoint can not detect crossOrigin images! Please check if the display object has crossOrigin elements.";
    locale_strings[1041] = "{0} is deprecated, please use {1} replace";
    locale_strings[1042] = "The parameters passed in the region needs is an integer in drawToTexture method. Otherwise, some browsers will draw abnormal.";
    locale_strings[1043] = "Compile errors in {0}, the attribute name: {1}, the attribute value: {2}.";
    locale_strings[1044] = "The current version of the Runtime does not support video playback, please use the latest version";
    locale_strings[1045] = "The resource url is not found";
    locale_strings[1046] = "BitmapText no corresponding characters: {0}, please check the configuration file";
    locale_strings[1047] = "egret.localStorage.setItem save failed,key={0}&value={1}";
    locale_strings[1048] = "Video loading failed";
    locale_strings[1049] = "In the absence of sound is not allowed to play after loading";
    locale_strings[1050] = "ExternalInterface calls the method without js registration: {0}";
    locale_strings[1051] = "runtime only support webgl render mode";
    locale_strings[1052] = "network request timeout{0}";
    locale_strings[3e3] = "Theme configuration file failed to load: {0}";
    locale_strings[3001] = "Cannot find the skin name which is configured in Theme: {0}";
    locale_strings[3002] = 'Index:"{0}" is out of the collection element index range';
    locale_strings[3003] = "Cannot be available in this component. If this component is container, please continue to use";
    locale_strings[3004] = "addChild(){0}addElement() replace";
    locale_strings[3005] = "addChildAt(){0}addElementAt() replace";
    locale_strings[3006] = "removeChild(){0}removeElement() replace";
    locale_strings[3007] = "removeChildAt(){0}removeElementAt() replace";
    locale_strings[3008] = "setChildIndex(){0}setElementIndex() replace";
    locale_strings[3009] = "swapChildren(){0}swapElements() replace";
    locale_strings[3010] = "swapChildrenAt(){0}swapElementsAt() replace";
    locale_strings[3011] = 'Index:"{0}" is out of the visual element index range';
    locale_strings[3012] = "This method is not available in Scroller component!";
    locale_strings[3013] = "UIStage is GUI root container, and only one such instant is in the display list\uFF01";
    locale_strings[3014] = "set fullscreen error";
    locale_strings[3100] = "Current browser does not support WebSocket";
    locale_strings[3101] = "Please connect Socket firstly";
    locale_strings[3102] = "Please set the type of binary type";
    locale_strings[3200] = "getResByUrl must be called after loadConfig";
    locale_strings[4e3] = "An Bone cannot be added as a child to itself or one of its children (or children's children, etc.)";
    locale_strings[4001] = "Abstract class can not be instantiated!";
    locale_strings[4002] = "Unnamed data!";
    locale_strings[4003] = "Nonsupport version!";
    locale_strings[4500] = "The platform does not support {0} adapter mode and has been automatically replaced with {1} mode, please modify your code adapter logic";
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.JointStyle = {
      /**
       * Specifies beveled joints in the joints parameter of the egret.Graphics.lineStyle() method.
       * @version Egret 2.5
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 在 egret.Graphics.lineStyle() 方法的 joints 参数中指定斜角连接。
       * @version Egret 2.5
       * @platform Web,Native
       * @language zh_CN
       */
      BEVEL: "bevel",
      /**
       * Specifies mitered joints in the joints parameter of the egret.Graphics.lineStyle() method.
       * @version Egret 2.5
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 在 egret.Graphics.lineStyle() 方法的 joints 参数中指定尖角连接。
       * @version Egret 2.5
       * @platform Web,Native
       * @language zh_CN
       */
      MITER: "miter",
      /**
       * Specifies round joints in the joints parameter of the egret.Graphics.lineStyle() method.
       * @version Egret 2.5
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 在 egret.Graphics.lineStyle() 方法的 joints 参数中指定圆角连接。
       * @version Egret 2.5
       * @platform Web,Native
       * @language zh_CN
       */
      ROUND: "round"
    };
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.$locale_strings = egret2.$locale_strings || {};
    egret2.$locale_strings["zh_CN"] = egret2.$locale_strings["zh_CN"] || {};
    var locale_strings = egret2.$locale_strings["zh_CN"];
    locale_strings[1001] = "\u627E\u4E0D\u5230Egret\u5165\u53E3\u7C7B: {0}\u3002";
    locale_strings[1002] = "Egret\u5165\u53E3\u7C7B {0} \u5FC5\u987B\u7EE7\u627F\u81EAegret.DisplayObject\u3002";
    locale_strings[1003] = "\u53C2\u6570 {0} \u4E0D\u80FD\u4E3A null\u3002";
    locale_strings[1004] = "\u65E0\u6CD5\u5C06\u5BF9\u8C61\u6DFB\u52A0\u4E3A\u5B83\u7684\u4E00\u4E2A\u5B50\u5BF9\u8C61\uFF08\u6216\u5B50\u5BF9\u8C61\u7684\u5B50\u5BF9\u8C61\u7B49\uFF09\u7684\u5B50\u5BF9\u8C61\u3002";
    locale_strings[1005] = "\u4E0D\u80FD\u5C06\u5BF9\u8C61\u6DFB\u52A0\u4E3A\u5176\u81EA\u8EAB\u7684\u5B50\u5BF9\u8C61\u3002";
    locale_strings[1006] = "\u63D0\u4F9B\u7684 DisplayObject \u5FC5\u987B\u662F\u8C03\u7528\u8005\u7684\u5B50\u7EA7\u3002";
    locale_strings[1007] = "\u4E3A\u53C2\u6570\u6307\u5B9A\u7684\u7D22\u5F15\u4E0D\u5728\u8303\u56F4\u5185\u3002";
    locale_strings[1008] = "\u5B9E\u4F8B\u5316\u5355\u4F8B\u51FA\u9519\uFF0C\u4E0D\u5141\u8BB8\u5B9E\u4F8B\u5316\u591A\u4E2A {0} \u5BF9\u8C61\u3002";
    locale_strings[1009] = "\u7C7B {0} \u4E0D\u53EF\u4EE5\u4F7F\u7528\u5C5E\u6027 {1}";
    locale_strings[1010] = "\u7C7B {0} \u5C5E\u6027 {1} \u662F\u53EA\u8BFB\u7684";
    locale_strings[1011] = "\u6D41\u9519\u8BEF\u3002URL: {0}";
    locale_strings[1012] = "\u53C2\u6570 {0} \u7684\u7C7B\u578B\u5FC5\u987B\u4E3A Class\u3002";
    locale_strings[1013] = "\u53D8\u91CF\u8D4B\u503C\u4E3ANaN\uFF0C\u8BF7\u67E5\u770B\u4EE3\u7801\uFF01";
    locale_strings[1014] = "\u7C7B {0} \u5E38\u91CF {1} \u662F\u53EA\u8BFB\u7684";
    locale_strings[1015] = "xml not found!";
    locale_strings[1016] = "{0}\u5DF2\u7ECF\u5E9F\u5F03";
    locale_strings[1017] = "JSON\u6587\u4EF6\u683C\u5F0F\u4E0D\u6B63\u786E: {0}\ndata: {1}";
    locale_strings[1018] = "9\u5BAB\u683C\u8BBE\u7F6E\u9519\u8BEF";
    locale_strings[1019] = "\u7F51\u7EDC\u5F02\u5E38:{0}";
    locale_strings[1020] = "\u65E0\u6CD5\u521D\u59CB\u5316\u7740\u8272\u5668";
    locale_strings[1021] = "\u5F53\u524D\u6D4F\u89C8\u5668\u4E0D\u652F\u6301webgl";
    locale_strings[1022] = "{0} ArgumentError";
    locale_strings[1023] = "\u6B64\u65B9\u6CD5\u5728ScrollView\u5185\u4E0D\u53EF\u7528!";
    locale_strings[1025] = "\u9047\u5230\u6587\u4EF6\u5C3E";
    locale_strings[1026] = "EncodingError! The code point {0} could not be encoded.";
    locale_strings[1027] = "DecodingError";
    locale_strings[1028] = "\u8C03\u7528\u4E86\u672A\u914D\u7F6E\u7684\u6CE8\u5165\u89C4\u5219:{0}\u3002 \u8BF7\u5148\u5728\u9879\u76EE\u521D\u59CB\u5316\u91CC\u914D\u7F6E\u6307\u5B9A\u7684\u6CE8\u5165\u89C4\u5219\uFF0C\u518D\u8C03\u7528\u5BF9\u5E94\u5355\u4F8B\u3002";
    locale_strings[1029] = "Function.prototype.bind - what is trying to be bound is not callable";
    locale_strings[1033] = "\u8DE8\u57DF\u56FE\u7247\u4E0D\u53EF\u4EE5\u4F7F\u7528toDataURL\u6765\u8F6C\u6362\u6210base64";
    locale_strings[1034] = '\u97F3\u4E50\u6587\u4EF6\u89E3\u7801\u5931\u8D25\uFF1A"{0}"\uFF0C\u8BF7\u4F7F\u7528\u6807\u51C6\u7684\u8F6C\u6362\u5DE5\u5177\u91CD\u65B0\u8F6C\u6362\u4E0Bmp3\u3002';
    locale_strings[1035] = "Native \u4E0B\u6682\u672A\u5B9E\u73B0\u6B64\u529F\u80FD\uFF01";
    locale_strings[1036] = "\u58F0\u97F3\u5DF2\u505C\u6B62\uFF0C\u8BF7\u91CD\u65B0\u8C03\u7528 Sound.play() \u6765\u64AD\u653E\u58F0\u97F3\uFF01";
    locale_strings[1037] = "\u975E\u6B63\u786E\u7684blob\u52A0\u8F7D\uFF01";
    locale_strings[1038] = "XML \u683C\u5F0F\u9519\u8BEF!";
    locale_strings[1039] = "\u8DE8\u57DF\u56FE\u7247\u4E0D\u80FD\u83B7\u53D6\u50CF\u7D20\u4FE1\u606F!";
    locale_strings[1040] = "hitTestPoint \u4E0D\u80FD\u5BF9\u8DE8\u57DF\u56FE\u7247\u8FDB\u884C\u68C0\u6D4B! \u8BF7\u68C0\u67E5\u8BE5\u663E\u793A\u5BF9\u8C61\u5185\u662F\u5426\u542B\u6709\u8DE8\u57DF\u5143\u7D20";
    locale_strings[1041] = "{0} \u5DF2\u5E9F\u5F03,\u8BF7\u4F7F\u7528 {1} \u4EE3\u66FF";
    locale_strings[1042] = "drawToTexture\u65B9\u6CD5\u4F20\u5165\u7684\u533A\u57DF\u5404\u4E2A\u53C2\u6570\u9700\u8981\u4E3A\u6574\u6570,\u5426\u5219\u67D0\u4E9B\u6D4F\u89C8\u5668\u7ED8\u5236\u4F1A\u51FA\u73B0\u5F02\u5E38";
    locale_strings[1043] = "{0} \u4E2D\u5B58\u5728\u7F16\u8BD1\u9519\u8BEF\uFF0C\u5C5E\u6027\u540D : {1}\uFF0C\u5C5E\u6027\u503C : {2}";
    locale_strings[1044] = "\u5F53\u524D\u7684 runtime \u7248\u672C\u4E0D\u652F\u6301\u89C6\u9891\u64AD\u653E,\u8BF7\u4F7F\u7528\u6700\u65B0\u7684\u7248\u672C";
    locale_strings[1045] = "\u6CA1\u6709\u8BBE\u7F6E\u8981\u52A0\u8F7D\u7684\u8D44\u6E90\u5730\u5740";
    locale_strings[1046] = "BitmapText \u627E\u4E0D\u5230\u5BF9\u5E94\u5B57\u7B26:{0}\uFF0C\u8BF7\u68C0\u67E5\u914D\u7F6E\u6587\u4EF6";
    locale_strings[1047] = "egret.localStorage.setItem\u4FDD\u5B58\u5931\u8D25,key={0}&value={1}";
    locale_strings[1048] = "\u89C6\u9891\u52A0\u8F7D\u5931\u8D25";
    locale_strings[1049] = "\u58F0\u97F3\u5728\u6CA1\u6709\u52A0\u8F7D\u5B8C\u4E4B\u524D\u4E0D\u5141\u8BB8\u64AD\u653E";
    locale_strings[1050] = "ExternalInterface\u8C03\u7528\u4E86js\u6CA1\u6709\u6CE8\u518C\u7684\u65B9\u6CD5: {0}";
    locale_strings[1051] = "runtime \u53EA\u652F\u6301 webgl \u6E32\u67D3\u6A21\u5F0F";
    locale_strings[1052] = "\u7F51\u7EDC\u8BF7\u6C42\u8D85\u65F6:{0}";
    locale_strings[3e3] = "\u4E3B\u9898\u914D\u7F6E\u6587\u4EF6\u52A0\u8F7D\u5931\u8D25: {0}";
    locale_strings[3001] = "\u627E\u4E0D\u5230\u4E3B\u9898\u4E2D\u6240\u914D\u7F6E\u7684\u76AE\u80A4\u7C7B\u540D: {0}";
    locale_strings[3002] = '\u7D22\u5F15:"{0}"\u8D85\u51FA\u96C6\u5408\u5143\u7D20\u7D22\u5F15\u8303\u56F4';
    locale_strings[3003] = "\u5728\u6B64\u7EC4\u4EF6\u4E2D\u4E0D\u53EF\u7528\uFF0C\u82E5\u6B64\u7EC4\u4EF6\u4E3A\u5BB9\u5668\u7C7B\uFF0C\u8BF7\u4F7F\u7528";
    locale_strings[3004] = "addChild(){0}addElement()\u4EE3\u66FF";
    locale_strings[3005] = "addChildAt(){0}addElementAt()\u4EE3\u66FF";
    locale_strings[3006] = "removeChild(){0}removeElement()\u4EE3\u66FF";
    locale_strings[3007] = "removeChildAt(){0}removeElementAt()\u4EE3\u66FF";
    locale_strings[3008] = "setChildIndex(){0}setElementIndex()\u4EE3\u66FF";
    locale_strings[3009] = "swapChildren(){0}swapElements()\u4EE3\u66FF";
    locale_strings[3010] = "swapChildrenAt(){0}swapElementsAt()\u4EE3\u66FF";
    locale_strings[3011] = '\u7D22\u5F15:"{0}"\u8D85\u51FA\u53EF\u89C6\u5143\u7D20\u7D22\u5F15\u8303\u56F4';
    locale_strings[3012] = "\u6B64\u65B9\u6CD5\u5728Scroller\u7EC4\u4EF6\u5185\u4E0D\u53EF\u7528!";
    locale_strings[3013] = "UIStage\u662FGUI\u6839\u5BB9\u5668\uFF0C\u53EA\u80FD\u6709\u4E00\u4E2A\u6B64\u5B9E\u4F8B\u5728\u663E\u793A\u5217\u8868\u4E2D\uFF01";
    locale_strings[3014] = "\u8BBE\u7F6E\u5168\u5C4F\u6A21\u5F0F\u5931\u8D25";
    locale_strings[3100] = "\u5F53\u524D\u6D4F\u89C8\u5668\u4E0D\u652F\u6301WebSocket";
    locale_strings[3101] = "\u8BF7\u5148\u8FDE\u63A5WebSocket";
    locale_strings[3102] = "\u8BF7\u5148\u8BBE\u7F6Etype\u4E3A\u4E8C\u8FDB\u5236\u7C7B\u578B";
    locale_strings[3200] = "getResByUrl \u5FC5\u987B\u5728 loadConfig \u4E4B\u540E\u8C03\u7528";
    locale_strings[4e3] = "An Bone cannot be added as a child to itself or one of its children (or children's children, etc.)";
    locale_strings[4001] = "Abstract class can not be instantiated!";
    locale_strings[4002] = "Unnamed data!";
    locale_strings[4003] = "Nonsupport version!";
    locale_strings[4500] = "\u8BE5\u5E73\u53F0\u4E0D\u652F\u6301 {0} \u9002\u914D\u6A21\u5F0F\uFF0C\u5DF2\u7ECF\u81EA\u52A8\u66FF\u6362\u4E3A {1} \u6A21\u5F0F\uFF0C\u8BF7\u4FEE\u6539\u60A8\u7684\u4EE3\u7801\u9002\u914D\u903B\u8F91";
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var localStorage;
    /* @__PURE__ */ (function(localStorage2) {
    })(localStorage = egret2.localStorage || (egret2.localStorage = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var usingChannel = [];
      function $pushSoundChannel(channel) {
        if (usingChannel.indexOf(channel) < 0) {
          usingChannel.push(channel);
        }
      }
      sys2.$pushSoundChannel = $pushSoundChannel;
      function $popSoundChannel(channel) {
        var index = usingChannel.indexOf(channel);
        if (index >= 0) {
          usingChannel.splice(index, 1);
          return true;
        }
        return false;
      }
      sys2.$popSoundChannel = $popSoundChannel;
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var HttpMethod;
    (function(HttpMethod2) {
      HttpMethod2.GET = "GET";
      HttpMethod2.POST = "POST";
    })(HttpMethod = egret2.HttpMethod || (egret2.HttpMethod = {}));
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var HttpResponseType = (function() {
      function HttpResponseType2() {
      }
      HttpResponseType2.TEXT = "text";
      HttpResponseType2.ARRAY_BUFFER = "arraybuffer";
      return HttpResponseType2;
    })();
    egret2.HttpResponseType = HttpResponseType;
    __reflect(HttpResponseType.prototype, "egret.HttpResponseType");
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var displayListPool = [];
      var blendModes = ["source-over", "lighter", "destination-out"];
      var defaultCompositeOp = "source-over";
      var DisplayList = (function(_super) {
        __extends(DisplayList2, _super);
        function DisplayList2(root) {
          var _this = _super.call(this) || this;
          _this.isStage = false;
          _this.$renderNode = new sys2.BitmapNode();
          _this.renderBuffer = null;
          _this.offsetX = 0;
          _this.offsetY = 0;
          _this.offsetMatrix = new egret2.Matrix();
          _this.$canvasScaleX = 1;
          _this.$canvasScaleY = 1;
          _this.root = root;
          _this.isStage = root instanceof egret2.Stage;
          return _this;
        }
        DisplayList2.create = function(target) {
          var displayList = new egret2.sys.DisplayList(target);
          try {
            var buffer = new sys2.RenderBuffer();
            displayList.renderBuffer = buffer;
          } catch (e) {
            return null;
          }
          displayList.root = target;
          return displayList;
        };
        DisplayList2.prototype.$getRenderNode = function() {
          return this.$renderNode;
        };
        DisplayList2.prototype.setClipRect = function(width, height) {
          width *= DisplayList2.$canvasScaleX;
          height *= DisplayList2.$canvasScaleY;
          this.renderBuffer.resize(width, height);
        };
        DisplayList2.prototype.drawToSurface = function() {
          var drawCalls = 0;
          this.$canvasScaleX = this.offsetMatrix.a = DisplayList2.$canvasScaleX;
          this.$canvasScaleY = this.offsetMatrix.d = DisplayList2.$canvasScaleY;
          if (!this.isStage) {
            this.changeSurfaceSize();
          }
          var buffer = this.renderBuffer;
          buffer.clear();
          drawCalls = sys2.systemRenderer.render(this.root, buffer, this.offsetMatrix);
          if (!this.isStage) {
            var surface = buffer.surface;
            var renderNode = this.$renderNode;
            renderNode.drawData.length = 0;
            var width = surface.width;
            var height = surface.height;
            if (!this.bitmapData) {
              this.bitmapData = new egret2.BitmapData(surface);
            } else {
              this.bitmapData.source = surface;
              this.bitmapData.width = width;
              this.bitmapData.height = height;
            }
            renderNode.image = this.bitmapData;
            renderNode.imageWidth = width;
            renderNode.imageHeight = height;
            renderNode.drawImage(0, 0, width, height, -this.offsetX, -this.offsetY, width / this.$canvasScaleX, height / this.$canvasScaleY);
          }
          return drawCalls;
        };
        DisplayList2.prototype.changeSurfaceSize = function() {
          var root = this.root;
          var oldOffsetX = this.offsetX;
          var oldOffsetY = this.offsetY;
          var bounds = this.root.$getOriginalBounds();
          var scaleX = this.$canvasScaleX;
          var scaleY = this.$canvasScaleY;
          this.offsetX = -bounds.x;
          this.offsetY = -bounds.y;
          this.offsetMatrix.setTo(this.offsetMatrix.a, 0, 0, this.offsetMatrix.d, this.offsetX, this.offsetY);
          var buffer = this.renderBuffer;
          var width = Math.max(257, bounds.width * scaleX);
          var height = Math.max(257, bounds.height * scaleY);
          if (this.offsetX == oldOffsetX && this.offsetY == oldOffsetY && buffer.surface.width == width && buffer.surface.height == height) {
            return;
          }
          buffer.resize(width, height);
        };
        DisplayList2.$setCanvasScale = function(x, y) {
          DisplayList2.$canvasScaleX = x;
          DisplayList2.$canvasScaleY = y;
          if (egret2.nativeRender) {
            egret_native.nrSetCanvasScaleFactor(DisplayList2.$canvasScaleFactor, x, y);
          }
        };
        DisplayList2.$canvasScaleFactor = 1;
        DisplayList2.$canvasScaleX = 1;
        DisplayList2.$canvasScaleY = 1;
        return DisplayList2;
      })(egret2.HashObject);
      sys2.DisplayList = DisplayList;
      __reflect(DisplayList.prototype, "egret.sys.DisplayList");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var Player = (function(_super) {
        __extends(Player2, _super);
        function Player2(buffer, stage, entryClassName) {
          var _this = _super.call(this) || this;
          _this.isPlaying = false;
          if (!buffer) {
            egret2.$error(1003, "buffer");
          }
          _this.entryClassName = entryClassName;
          _this.stage = stage;
          _this.screenDisplayList = _this.createDisplayList(stage, buffer);
          _this.showFPS = false;
          _this.showLog = false;
          _this.stageDisplayList = null;
          if (egret2.nativeRender) {
            egret_native.rootWebGLBuffer = buffer;
          }
          return _this;
        }
        Player2.prototype.createDisplayList = function(stage, buffer) {
          var displayList = new sys2.DisplayList(stage);
          displayList.renderBuffer = buffer;
          stage.$displayList = displayList;
          return displayList;
        };
        Player2.prototype.start = function() {
          if (this.isPlaying || !this.stage) {
            return;
          }
          sys2.$TempStage = sys2.$TempStage || this.stage;
          this.isPlaying = true;
          if (!this.root) {
            this.initialize();
          }
          egret2.ticker.$addPlayer(this);
        };
        Player2.prototype.initialize = function() {
          var rootClass;
          if (this.entryClassName) {
            rootClass = egret2.getDefinitionByName(this.entryClassName);
          }
          if (rootClass) {
            var rootContainer = new rootClass();
            this.root = rootContainer;
            if (rootContainer instanceof egret2.DisplayObject) {
              this.stage.addChild(rootContainer);
            } else {
              egret2.$error(1002, this.entryClassName);
            }
          } else {
            egret2.$error(1001, this.entryClassName);
          }
        };
        Player2.prototype.stop = function() {
          this.pause();
          this.stage = null;
        };
        Player2.prototype.pause = function() {
          if (!this.isPlaying) {
            return;
          }
          this.isPlaying = false;
          egret2.ticker.$removePlayer(this);
        };
        Player2.prototype.$render = function(triggerByFrame, costTicker) {
          if (egret2.nativeRender) {
            egret_native.updateNativeRender();
            egret_native.nrRender();
            return;
          }
          var stage = this.stage;
          var t1 = egret2.getTimer();
          var drawCalls = stage.$displayList.drawToSurface();
          var t2 = egret2.getTimer();
          if (triggerByFrame && this.showFPS) {
            fpsDisplay.update(drawCalls, t2 - t1, costTicker);
          }
        };
        Player2.prototype.updateStageSize = function(stageWidth, stageHeight) {
          var stage = this.stage;
          stage.$stageWidth = stageWidth;
          stage.$stageHeight = stageHeight;
          if (egret2.nativeRender) {
            egret_native.nrResize(stageWidth, stageHeight);
          } else {
            this.screenDisplayList.setClipRect(stageWidth, stageHeight);
            if (this.stageDisplayList) {
              this.stageDisplayList.setClipRect(stageWidth, stageHeight);
            }
          }
          stage.dispatchEventWith(egret2.Event.RESIZE);
        };
        Player2.prototype.displayFPS = function(showFPS, showLog, logFilter, styles) {
          showLog = !!showLog;
          if (showLog) {
            egret2.log = function() {
              var length = arguments.length;
              var info = "";
              for (var i3 = 0; i3 < length; i3++) {
                info += arguments[i3] + " ";
              }
              sys2.$logToFPS(info);
              console.log.apply(console, toArray(arguments));
            };
            egret2.warn = function() {
              var length = arguments.length;
              var info = "";
              for (var i3 = 0; i3 < length; i3++) {
                info += arguments[i3] + " ";
              }
              sys2.$warnToFPS(info);
              console.warn.apply(console, toArray(arguments));
            };
            egret2.error = function() {
              var length = arguments.length;
              var info = "";
              for (var i3 = 0; i3 < length; i3++) {
                info += arguments[i3] + " ";
              }
              sys2.$errorToFPS(info);
              console.error.apply(console, toArray(arguments));
            };
          }
          this.showFPS = !!showFPS;
          this.showLog = showLog;
          if (!fpsDisplay) {
            fpsDisplay = new FPS(this.stage, showFPS, showLog, logFilter, styles);
            var logLength = logLines.length;
            for (var i2 = 0; i2 < logLength; i2++) {
              fpsDisplay.updateInfo(logLines[i2]);
            }
            logLines = null;
            var warnLength = warnLines.length;
            for (var i2 = 0; i2 < warnLength; i2++) {
              fpsDisplay.updateWarn(warnLines[i2]);
            }
            warnLines = null;
            var errorLength = errorLines.length;
            for (var i2 = 0; i2 < errorLength; i2++) {
              fpsDisplay.updateError(errorLines[i2]);
            }
            errorLines = null;
          }
        };
        return Player2;
      })(egret2.HashObject);
      sys2.Player = Player;
      __reflect(Player.prototype, "egret.sys.Player");
      var logLines = [];
      var warnLines = [];
      var errorLines = [];
      var fpsDisplay;
      sys2.$logToFPS = function(info) {
        if (!fpsDisplay) {
          logLines.push(info);
          return;
        }
        fpsDisplay.updateInfo(info);
      };
      sys2.$warnToFPS = function(info) {
        if (!fpsDisplay) {
          warnLines.push(info);
          return;
        }
        fpsDisplay.updateWarn(info);
      };
      sys2.$errorToFPS = function(info) {
        if (!fpsDisplay) {
          errorLines.push(info);
          return;
        }
        fpsDisplay.updateError(info);
      };
      var FPSImpl = (function() {
        function FPSImpl2(stage, showFPS, showLog, logFilter, styles) {
          this.showFPS = showFPS;
          this.showLog = showLog;
          this.logFilter = logFilter;
          this.styles = styles;
          this.infoLines = [];
          this.totalTime = 0;
          this.totalTick = 0;
          this.lastTime = 0;
          this.drawCalls = 0;
          this.costRender = 0;
          this.costTicker = 0;
          this.infoLines = [];
          this.totalTime = 0;
          this.totalTick = 0;
          this.lastTime = 0;
          this.drawCalls = 0;
          this.costRender = 0;
          this.costTicker = 0;
          this._stage = stage;
          this.showFPS = showFPS;
          this.showLog = showLog;
          this.logFilter = logFilter;
          this.styles = styles;
          this.fpsDisplay = new egret2.FPSDisplay(stage, showFPS, showLog, logFilter, styles);
          var logFilterRegExp;
          try {
            logFilterRegExp = logFilter ? new RegExp(logFilter) : null;
          } catch (e) {
            egret2.log(e);
          }
          this.filter = function(message) {
            if (logFilterRegExp)
              return logFilterRegExp.test(message);
            return !logFilter || message.indexOf(logFilter) == 0;
          };
        }
        FPSImpl2.prototype.update = function(drawCalls, costRender, costTicker) {
          var current = egret2.getTimer();
          this.totalTime += current - this.lastTime;
          this.lastTime = current;
          this.totalTick++;
          this.drawCalls += drawCalls;
          this.costRender += costRender;
          this.costTicker += costTicker;
          if (this.totalTime >= 1e3) {
            var lastFPS = Math.min(Math.ceil(this.totalTick * 1e3 / this.totalTime), egret2.ticker.$frameRate);
            var lastDrawCalls = Math.round(this.drawCalls / this.totalTick);
            var lastCostRender = Math.round(this.costRender / this.totalTick);
            var lastCostTicker = Math.round(this.costTicker / this.totalTick);
            this.fpsDisplay.update({
              fps: lastFPS,
              draw: lastDrawCalls,
              costTicker: lastCostTicker,
              costRender: lastCostRender
            });
            this.totalTick = 0;
            this.totalTime = this.totalTime % 1e3;
            this.drawCalls = 0;
            this.costRender = 0;
            this.costTicker = 0;
          }
        };
        FPSImpl2.prototype.updateInfo = function(info) {
          if (!info) {
            return;
          }
          if (!this.showLog) {
            return;
          }
          if (!this.filter(info)) {
            return;
          }
          this.fpsDisplay.updateInfo(info);
        };
        FPSImpl2.prototype.updateWarn = function(info) {
          if (!info) {
            return;
          }
          if (!this.showLog) {
            return;
          }
          if (!this.filter(info)) {
            return;
          }
          if (this.fpsDisplay.updateWarn) {
            this.fpsDisplay.updateWarn(info);
          } else {
            this.fpsDisplay.updateInfo("[Warning]" + info);
          }
        };
        FPSImpl2.prototype.updateError = function(info) {
          if (!info) {
            return;
          }
          if (!this.showLog) {
            return;
          }
          if (!this.filter(info)) {
            return;
          }
          if (this.fpsDisplay.updateError) {
            this.fpsDisplay.updateError(info);
          } else {
            this.fpsDisplay.updateInfo("[Error]" + info);
          }
        };
        return FPSImpl2;
      })();
      __reflect(FPSImpl.prototype, "FPSImpl");
      FPS = FPSImpl;
      function toArray(argument) {
        var args = [];
        for (var i2 = 0; i2 < argument.length; i2++) {
          args.push(argument[i2]);
        }
        return args;
      }
      egret2.warn = function() {
        console.warn.apply(console, toArray(arguments));
      };
      egret2.error = function() {
        console.error.apply(console, toArray(arguments));
      };
      egret2.assert = function() {
        console.assert.apply(console, toArray(arguments));
      };
      egret2.log = function() {
        console.log.apply(console, toArray(arguments));
      };
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  (function(egret2) {
    egret2.nativeRender = false;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    /* @__PURE__ */ (function(sys2) {
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var DefaultScreenAdapter = (function(_super) {
        __extends(DefaultScreenAdapter2, _super);
        function DefaultScreenAdapter2() {
          return _super.call(this) || this;
        }
        DefaultScreenAdapter2.prototype.calculateStageSize = function(scaleMode, screenWidth, screenHeight, contentWidth, contentHeight) {
          var displayWidth = screenWidth;
          var displayHeight = screenHeight;
          var stageWidth = contentWidth;
          var stageHeight = contentHeight;
          var scaleX = screenWidth / stageWidth || 0;
          var scaleY = screenHeight / stageHeight || 0;
          switch (scaleMode) {
            case egret2.StageScaleMode.EXACT_FIT:
              break;
            case egret2.StageScaleMode.FIXED_AUTO:
              if (screenWidth > screenHeight) {
                stageWidth = Math.round(screenWidth / scaleY);
              } else {
                stageHeight = Math.round(screenHeight / scaleX);
              }
              break;
            case egret2.StageScaleMode.FIXED_HEIGHT:
              stageWidth = Math.round(screenWidth / scaleY);
              break;
            case egret2.StageScaleMode.FIXED_WIDTH:
              stageHeight = Math.round(screenHeight / scaleX);
              break;
            case egret2.StageScaleMode.NO_BORDER:
              if (scaleX > scaleY) {
                displayHeight = Math.round(stageHeight * scaleX);
              } else {
                displayWidth = Math.round(stageWidth * scaleY);
              }
              break;
            case egret2.StageScaleMode.SHOW_ALL:
              if (scaleX > scaleY) {
                displayWidth = Math.round(stageWidth * scaleY);
              } else {
                displayHeight = Math.round(stageHeight * scaleX);
              }
              break;
            case egret2.StageScaleMode.FIXED_NARROW:
              if (scaleX > scaleY) {
                stageWidth = Math.round(screenWidth / scaleY);
              } else {
                stageHeight = Math.round(screenHeight / scaleX);
              }
              break;
            case egret2.StageScaleMode.FIXED_WIDE:
              if (scaleX > scaleY) {
                stageHeight = Math.round(screenHeight / scaleX);
              } else {
                stageWidth = Math.round(screenWidth / scaleY);
              }
              break;
            default:
              stageWidth = screenWidth;
              stageHeight = screenHeight;
              break;
          }
          if (egret2.Capabilities.runtimeType != egret2.RuntimeType.WXGAME) {
            if (stageWidth % 2 != 0) {
              stageWidth += 1;
            }
            if (stageHeight % 2 != 0) {
              stageHeight += 1;
            }
            if (displayWidth % 2 != 0) {
              displayWidth += 1;
            }
            if (displayHeight % 2 != 0) {
              displayHeight += 1;
            }
          }
          return {
            stageWidth,
            stageHeight,
            displayWidth,
            displayHeight
          };
        };
        return DefaultScreenAdapter2;
      })(egret2.HashObject);
      sys2.DefaultScreenAdapter = DefaultScreenAdapter;
      __reflect(DefaultScreenAdapter.prototype, "egret.sys.DefaultScreenAdapter", ["egret.sys.IScreenAdapter"]);
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var StageScaleMode = (function() {
      function StageScaleMode2() {
      }
      StageScaleMode2.FIXED_AUTO = "fixedAuto";
      StageScaleMode2.NO_SCALE = "noScale";
      StageScaleMode2.SHOW_ALL = "showAll";
      StageScaleMode2.NO_BORDER = "noBorder";
      StageScaleMode2.EXACT_FIT = "exactFit";
      StageScaleMode2.FIXED_WIDTH = "fixedWidth";
      StageScaleMode2.FIXED_HEIGHT = "fixedHeight";
      StageScaleMode2.FIXED_NARROW = "fixedNarrow";
      StageScaleMode2.FIXED_WIDE = "fixedWide";
      return StageScaleMode2;
    })();
    egret2.StageScaleMode = StageScaleMode;
    __reflect(StageScaleMode.prototype, "egret.StageScaleMode");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      function mainCanvas(width, height) {
        console.error("empty sys.mainCanvas = " + width + ", " + height);
        return null;
      }
      sys2.mainCanvas = mainCanvas;
      function createCanvas(width, height) {
        console.error("empty sys.createCanvas = " + width + ", " + height);
        return null;
      }
      sys2.createCanvas = createCanvas;
      function resizeContext(renderContext, width, height, useMaxSize) {
        console.error("empty sys.resizeContext = " + renderContext + ", " + width + ", " + height + ", " + useMaxSize);
      }
      sys2.resizeContext = resizeContext;
      function getContextWebGL(surface) {
        console.error("empty sys.getContextWebGL = " + surface);
        return null;
      }
      sys2.getContextWebGL = getContextWebGL;
      function getContext2d(surface) {
        console.error("empty sys.getContext2d = " + surface);
        return null;
      }
      sys2.getContext2d = getContext2d;
      function createTexture(renderContext, bitmapData) {
        console.error("empty sys.createTexture = " + bitmapData);
        return null;
      }
      sys2.createTexture = createTexture;
      function _createTexture(renderContext, width, height, data) {
        console.error("empty sys._createTexture = " + width + ", " + height + ", " + data);
        return null;
      }
      sys2._createTexture = _createTexture;
      function drawTextureElements(renderContext, data, offset) {
        console.error("empty sys.drawTextureElements = " + renderContext + ", " + data + ", " + offset);
        return 0;
      }
      sys2.drawTextureElements = drawTextureElements;
      function drawTextureElementsInstance(renderContext, data, offset) {
        console.error("empty sys.drawTextureElementsInstance = " + renderContext + ", " + data + ", " + offset);
        return 0;
      }
      sys2.drawTextureElementsInstance = drawTextureElementsInstance;
      function measureTextWith(context, text) {
        console.error("empty sys.measureTextWith = " + context + ", " + text);
        return 0;
      }
      sys2.measureTextWith = measureTextWith;
      function createCanvasRenderBufferSurface(defaultFunc, width, height, root) {
        console.error("empty sys.createCanvasRenderBufferSurface = " + width + ", " + height);
        return null;
      }
      sys2.createCanvasRenderBufferSurface = createCanvasRenderBufferSurface;
      function resizeCanvasRenderBuffer(renderContext, width, height, useMaxSize) {
        console.error("empty sys.resizeContext = " + renderContext + ", " + width + ", " + height + ", " + useMaxSize);
      }
      sys2.resizeCanvasRenderBuffer = resizeCanvasRenderBuffer;
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var KTXContainer = (function() {
      function KTXContainer2(arrayBuffer, facesExpected, threeDExpected, textureArrayExpected) {
        this.arrayBuffer = arrayBuffer;
        this.isInvalid = false;
        var identifier = new Uint8Array(this.arrayBuffer, 0, 12);
        if (identifier[0] !== 171 || identifier[1] !== 75 || identifier[2] !== 84 || identifier[3] !== 88 || identifier[4] !== 32 || identifier[5] !== 49 || identifier[6] !== 49 || identifier[7] !== 187 || identifier[8] !== 13 || identifier[9] !== 10 || identifier[10] !== 26 || identifier[11] !== 10) {
          this.isInvalid = true;
          console.error("texture missing KTX identifier");
          return;
        }
        var dataSize = Uint32Array.BYTES_PER_ELEMENT;
        var headerDataView = new DataView(this.arrayBuffer, 12, 13 * dataSize);
        var endianness = headerDataView.getUint32(0, true);
        var littleEndian = endianness === 67305985;
        this.glType = headerDataView.getUint32(1 * dataSize, littleEndian);
        this.glTypeSize = headerDataView.getUint32(2 * dataSize, littleEndian);
        this.glFormat = headerDataView.getUint32(3 * dataSize, littleEndian);
        this.glInternalFormat = headerDataView.getUint32(4 * dataSize, littleEndian);
        this.glBaseInternalFormat = headerDataView.getUint32(5 * dataSize, littleEndian);
        this.pixelWidth = headerDataView.getUint32(6 * dataSize, littleEndian);
        this.pixelHeight = headerDataView.getUint32(7 * dataSize, littleEndian);
        this.pixelDepth = headerDataView.getUint32(8 * dataSize, littleEndian);
        this.numberOfArrayElements = headerDataView.getUint32(9 * dataSize, littleEndian);
        this.numberOfFaces = headerDataView.getUint32(10 * dataSize, littleEndian);
        this.numberOfMipmapLevels = headerDataView.getUint32(11 * dataSize, littleEndian);
        this.bytesOfKeyValueData = headerDataView.getUint32(12 * dataSize, littleEndian);
        if (this.glType !== 0) {
          console.error("only compressed formats currently supported");
          return;
        } else {
          this.numberOfMipmapLevels = Math.max(1, this.numberOfMipmapLevels);
        }
        if (this.pixelHeight === 0 || this.pixelDepth !== 0) {
          console.error("only 2D textures currently supported");
          return;
        }
        if (this.numberOfArrayElements !== 0) {
          console.error("texture arrays not currently supported");
          return;
        }
        if (this.numberOfFaces !== facesExpected) {
          console.error("number of faces expected" + facesExpected + ", but found " + this.numberOfFaces);
          return;
        }
        this.loadType = KTXContainer2.COMPRESSED_2D;
      }
      KTXContainer2.prototype.uploadLevels = function(bitmapData, loadMipmaps) {
        if (this.loadType === KTXContainer2.COMPRESSED_2D) {
          this._upload2DCompressedLevels(bitmapData, loadMipmaps);
        }
      };
      KTXContainer2.prototype._upload2DCompressedLevels = function(bitmapData, loadMipmaps) {
        bitmapData.clearCompressedTextureData();
        var compressedTextureData = bitmapData.compressedTextureData;
        var dataOffset = KTXContainer2.HEADER_LEN + this.bytesOfKeyValueData;
        var width = this.pixelWidth;
        var height = this.pixelHeight;
        var mipmapCount = loadMipmaps ? this.numberOfMipmapLevels : 1;
        for (var level = 0; level < mipmapCount; level++) {
          var imageSize = new Int32Array(this.arrayBuffer, dataOffset, 1)[0];
          dataOffset += 4;
          var levelData = [];
          for (var face = 0; face < this.numberOfFaces; face++) {
            var byteArray = new Uint8Array(this.arrayBuffer, dataOffset, imageSize);
            var compressedData = new egret2.CompressedTextureData();
            compressedData.glInternalFormat = this.glInternalFormat;
            compressedData.width = width;
            compressedData.height = height;
            compressedData.byteArray = byteArray;
            compressedData.face = face;
            compressedData.level = level;
            levelData.push(compressedData);
            dataOffset += imageSize;
            dataOffset += 3 - (imageSize + 3) % 4;
          }
          compressedTextureData.push(levelData);
          width = Math.max(1, width * 0.5);
          height = Math.max(1, height * 0.5);
        }
        var compressed2d = bitmapData.getCompressed2dTextureData();
        if (compressed2d) {
          bitmapData.width = compressed2d.width;
          bitmapData.height = compressed2d.height;
        }
      };
      KTXContainer2.HEADER_LEN = 12 + 13 * 4;
      KTXContainer2.COMPRESSED_2D = 0;
      KTXContainer2.COMPRESSED_3D = 1;
      KTXContainer2.TEX_2D = 2;
      KTXContainer2.TEX_3D = 3;
      return KTXContainer2;
    })();
    egret2.KTXContainer = KTXContainer;
    __reflect(KTXContainer.prototype, "egret.KTXContainer");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var TouchHandler = (function(_super) {
        __extends(TouchHandler2, _super);
        function TouchHandler2(stage) {
          var _this = _super.call(this) || this;
          _this.maxTouches = 0;
          _this.useTouchesCount = 0;
          _this.touchDownTarget = {};
          _this.lastTouchX = -1;
          _this.lastTouchY = -1;
          _this.stage = stage;
          return _this;
        }
        TouchHandler2.prototype.$initMaxTouches = function() {
          this.maxTouches = this.stage.$maxTouches;
        };
        TouchHandler2.prototype.onTouchBegin = function(x, y, touchPointID) {
          if (this.useTouchesCount >= this.maxTouches) {
            return;
          }
          this.lastTouchX = x;
          this.lastTouchY = y;
          var target = this.findTarget(x, y);
          if (this.touchDownTarget[touchPointID] == null) {
            this.touchDownTarget[touchPointID] = target;
            this.useTouchesCount++;
          }
          egret2.TouchEvent.dispatchTouchEvent(target, egret2.TouchEvent.TOUCH_BEGIN, true, true, x, y, touchPointID, true);
        };
        TouchHandler2.prototype.onTouchMove = function(x, y, touchPointID) {
          if (this.touchDownTarget[touchPointID] == null) {
            return;
          }
          if (this.lastTouchX == x && this.lastTouchY == y) {
            return;
          }
          this.lastTouchX = x;
          this.lastTouchY = y;
          var target = this.findTarget(x, y);
          egret2.TouchEvent.dispatchTouchEvent(target, egret2.TouchEvent.TOUCH_MOVE, true, true, x, y, touchPointID, true);
        };
        TouchHandler2.prototype.onTouchEnd = function(x, y, touchPointID) {
          if (this.touchDownTarget[touchPointID] == null) {
            return;
          }
          var target = this.findTarget(x, y);
          var oldTarget = this.touchDownTarget[touchPointID];
          delete this.touchDownTarget[touchPointID];
          this.useTouchesCount--;
          egret2.TouchEvent.dispatchTouchEvent(target, egret2.TouchEvent.TOUCH_END, true, true, x, y, touchPointID, false);
          if (oldTarget == target) {
            egret2.TouchEvent.dispatchTouchEvent(target, egret2.TouchEvent.TOUCH_TAP, true, true, x, y, touchPointID, false);
          } else {
            egret2.TouchEvent.dispatchTouchEvent(oldTarget, egret2.TouchEvent.TOUCH_RELEASE_OUTSIDE, true, true, x, y, touchPointID, false);
          }
        };
        TouchHandler2.prototype.findTarget = function(stageX, stageY) {
          var target = this.stage.$hitTest(stageX, stageY);
          if (!target) {
            target = this.stage;
          }
          return target;
        };
        return TouchHandler2;
      })(egret2.HashObject);
      sys2.TouchHandler = TouchHandler;
      __reflect(TouchHandler.prototype, "egret.sys.TouchHandler");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var BitmapNode = (function(_super) {
        __extends(BitmapNode2, _super);
        function BitmapNode2() {
          var _this = _super.call(this) || this;
          _this.image = null;
          _this.smoothing = true;
          _this.blendMode = null;
          _this.alpha = NaN;
          _this.filter = null;
          _this.rotated = false;
          _this.type = 1;
          return _this;
        }
        BitmapNode2.prototype.drawImage = function(sourceX, sourceY, sourceW, sourceH, drawX, drawY, drawW, drawH) {
          this.drawData.push(sourceX, sourceY, sourceW, sourceH, drawX, drawY, drawW, drawH);
          this.renderCount++;
        };
        BitmapNode2.prototype.cleanBeforeRender = function() {
          _super.prototype.cleanBeforeRender.call(this);
          this.image = null;
          this.matrix = null;
          this.blendMode = null;
          this.alpha = NaN;
          this.filter = null;
        };
        BitmapNode2.$updateTextureData = function(node, image, bitmapX, bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, textureWidth, textureHeight, destW, destH, sourceWidth, sourceHeight, fillMode, smoothing) {
          if (!image) {
            return;
          }
          var scale = egret2.$TextureScaleFactor;
          node.smoothing = smoothing;
          node.image = image;
          node.imageWidth = sourceWidth;
          node.imageHeight = sourceHeight;
          if (fillMode == egret2.BitmapFillMode.SCALE) {
            var tsX = destW / textureWidth * scale;
            var tsY = destH / textureHeight * scale;
            node.drawImage(bitmapX, bitmapY, bitmapWidth, bitmapHeight, tsX * offsetX, tsY * offsetY, tsX * bitmapWidth, tsY * bitmapHeight);
          } else if (fillMode == egret2.BitmapFillMode.CLIP) {
            var displayW = Math.min(textureWidth, destW);
            var displayH = Math.min(textureHeight, destH);
            var scaledBitmapW = bitmapWidth * scale;
            var scaledBitmapH = bitmapHeight * scale;
            BitmapNode2.drawClipImage(node, scale, bitmapX, bitmapY, scaledBitmapW, scaledBitmapH, offsetX, offsetY, displayW, displayH);
          } else {
            var scaledBitmapW = bitmapWidth * scale;
            var scaledBitmapH = bitmapHeight * scale;
            for (var startX = 0; startX < destW; startX += textureWidth) {
              for (var startY = 0; startY < destH; startY += textureHeight) {
                var displayW = Math.min(destW - startX, textureWidth);
                var displayH = Math.min(destH - startY, textureHeight);
                BitmapNode2.drawClipImage(node, scale, bitmapX, bitmapY, scaledBitmapW, scaledBitmapH, offsetX, offsetY, displayW, displayH, startX, startY);
              }
            }
          }
        };
        BitmapNode2.$updateTextureDataWithScale9Grid = function(node, image, scale9Grid, bitmapX, bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, textureWidth, textureHeight, destW, destH, sourceWidth, sourceHeight, smoothing) {
          node.smoothing = smoothing;
          node.image = image;
          node.imageWidth = sourceWidth;
          node.imageHeight = sourceHeight;
          var imageWidth = bitmapWidth;
          var imageHeight = bitmapHeight;
          destW = destW - (textureWidth - bitmapWidth * egret2.$TextureScaleFactor);
          destH = destH - (textureHeight - bitmapHeight * egret2.$TextureScaleFactor);
          var targetW0 = scale9Grid.x - offsetX;
          var targetH0 = scale9Grid.y - offsetY;
          var sourceW0 = targetW0 / egret2.$TextureScaleFactor;
          var sourceH0 = targetH0 / egret2.$TextureScaleFactor;
          var sourceW1 = scale9Grid.width / egret2.$TextureScaleFactor;
          var sourceH1 = scale9Grid.height / egret2.$TextureScaleFactor;
          if (sourceH1 == 0) {
            sourceH1 = 1;
            if (sourceH0 >= imageHeight) {
              sourceH0--;
            }
          }
          if (sourceW1 == 0) {
            sourceW1 = 1;
            if (sourceW0 >= imageWidth) {
              sourceW0--;
            }
          }
          var sourceX0 = bitmapX;
          var sourceX1 = sourceX0 + sourceW0;
          var sourceX2 = sourceX1 + sourceW1;
          var sourceW2 = imageWidth - sourceW0 - sourceW1;
          var sourceY0 = bitmapY;
          var sourceY1 = sourceY0 + sourceH0;
          var sourceY2 = sourceY1 + sourceH1;
          var sourceH2 = imageHeight - sourceH0 - sourceH1;
          var targetW2 = sourceW2 * egret2.$TextureScaleFactor;
          var targetH2 = sourceH2 * egret2.$TextureScaleFactor;
          if ((sourceW0 + sourceW2) * egret2.$TextureScaleFactor > destW || (sourceH0 + sourceH2) * egret2.$TextureScaleFactor > destH) {
            node.drawImage(bitmapX, bitmapY, bitmapWidth, bitmapHeight, offsetX, offsetY, destW, destH);
            return;
          }
          var targetX0 = offsetX;
          var targetX1 = targetX0 + targetW0;
          var targetX2 = targetX0 + (destW - targetW2);
          var targetW1 = destW - targetW0 - targetW2;
          var targetY0 = offsetY;
          var targetY1 = targetY0 + targetH0;
          var targetY2 = targetY0 + destH - targetH2;
          var targetH1 = destH - targetH0 - targetH2;
          if (sourceH0 > 0) {
            if (sourceW0 > 0)
              node.drawImage(sourceX0, sourceY0, sourceW0, sourceH0, targetX0, targetY0, targetW0, targetH0);
            if (sourceW1 > 0)
              node.drawImage(sourceX1, sourceY0, sourceW1, sourceH0, targetX1, targetY0, targetW1, targetH0);
            if (sourceW2 > 0)
              node.drawImage(sourceX2, sourceY0, sourceW2, sourceH0, targetX2, targetY0, targetW2, targetH0);
          }
          if (sourceH1 > 0) {
            if (sourceW0 > 0)
              node.drawImage(sourceX0, sourceY1, sourceW0, sourceH1, targetX0, targetY1, targetW0, targetH1);
            if (sourceW1 > 0)
              node.drawImage(sourceX1, sourceY1, sourceW1, sourceH1, targetX1, targetY1, targetW1, targetH1);
            if (sourceW2 > 0)
              node.drawImage(sourceX2, sourceY1, sourceW2, sourceH1, targetX2, targetY1, targetW2, targetH1);
          }
          if (sourceH2 > 0) {
            if (sourceW0 > 0)
              node.drawImage(sourceX0, sourceY2, sourceW0, sourceH2, targetX0, targetY2, targetW0, targetH2);
            if (sourceW1 > 0)
              node.drawImage(sourceX1, sourceY2, sourceW1, sourceH2, targetX1, targetY2, targetW1, targetH2);
            if (sourceW2 > 0)
              node.drawImage(sourceX2, sourceY2, sourceW2, sourceH2, targetX2, targetY2, targetW2, targetH2);
          }
        };
        BitmapNode2.drawClipImage = function(node, scale, bitmapX, bitmapY, scaledBitmapW, scaledBitmapH, offsetX, offsetY, destW, destH, startX, startY) {
          if (startX === void 0) {
            startX = 0;
          }
          if (startY === void 0) {
            startY = 0;
          }
          var offset = offsetX + scaledBitmapW - destW;
          if (offset > 0) {
            scaledBitmapW -= offset;
          }
          offset = offsetY + scaledBitmapH - destH;
          if (offset > 0) {
            scaledBitmapH -= offset;
          }
          node.drawImage(bitmapX, bitmapY, scaledBitmapW / scale, scaledBitmapH / scale, startX + offsetX, startY + offsetY, scaledBitmapW, scaledBitmapH);
        };
        return BitmapNode2;
      })(sys2.RenderNode);
      sys2.BitmapNode = BitmapNode;
      __reflect(BitmapNode.prototype, "egret.sys.BitmapNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var CAPS_STYLES = ["none", "round", "square"];
      var JOINT_STYLES = ["bevel", "miter", "round"];
      var GraphicsNode = (function(_super) {
        __extends(GraphicsNode2, _super);
        function GraphicsNode2() {
          var _this = _super.call(this) || this;
          _this.dirtyRender = true;
          _this.type = 3;
          return _this;
        }
        GraphicsNode2.prototype.beginFill = function(color, alpha, beforePath) {
          if (alpha === void 0) {
            alpha = 1;
          }
          var path = new sys2.FillPath();
          path.fillColor = color;
          path.fillAlpha = alpha;
          if (beforePath) {
            var index = this.drawData.lastIndexOf(beforePath);
            this.drawData.splice(index, 0, path);
          } else {
            this.drawData.push(path);
          }
          this.renderCount++;
          return path;
        };
        GraphicsNode2.prototype.beginGradientFill = function(type, colors, alphas, ratios, matrix, beforePath) {
          var m = new egret2.Matrix();
          if (matrix) {
            m.a = matrix.a * 819.2;
            m.b = matrix.b * 819.2;
            m.c = matrix.c * 819.2;
            m.d = matrix.d * 819.2;
            m.tx = matrix.tx;
            m.ty = matrix.ty;
          } else {
            m.a = 100;
            m.d = 100;
          }
          var path = new sys2.GradientFillPath();
          path.gradientType = type;
          path.colors = colors;
          path.alphas = alphas;
          path.ratios = ratios;
          path.matrix = m;
          if (beforePath) {
            var index = this.drawData.lastIndexOf(beforePath);
            this.drawData.splice(index, 0, path);
          } else {
            this.drawData.push(path);
          }
          this.renderCount++;
          return path;
        };
        GraphicsNode2.prototype.lineStyle = function(thickness, color, alpha, caps, joints, miterLimit, lineDash) {
          if (alpha === void 0) {
            alpha = 1;
          }
          if (miterLimit === void 0) {
            miterLimit = 3;
          }
          if (lineDash === void 0) {
            lineDash = [];
          }
          if (CAPS_STYLES.indexOf(caps) == -1) {
            caps = "round";
          }
          if (JOINT_STYLES.indexOf(joints) == -1) {
            joints = "round";
          }
          var path = new sys2.StrokePath();
          path.lineWidth = thickness;
          path.lineColor = color;
          path.lineAlpha = alpha;
          path.caps = caps || egret2.CapsStyle.ROUND;
          path.joints = joints;
          path.miterLimit = miterLimit;
          path.lineDash = lineDash;
          this.drawData.push(path);
          this.renderCount++;
          return path;
        };
        GraphicsNode2.prototype.clear = function() {
          this.drawData.length = 0;
          this.dirtyRender = true;
          this.renderCount = 0;
        };
        GraphicsNode2.prototype.cleanBeforeRender = function() {
        };
        GraphicsNode2.prototype.clean = function() {
          if (this.$texture) {
            egret2.WebGLUtils.deleteWebGLTexture(this.$texture);
            this.$texture = null;
            this.dirtyRender = true;
          }
        };
        return GraphicsNode2;
      })(sys2.RenderNode);
      sys2.GraphicsNode = GraphicsNode;
      __reflect(GraphicsNode.prototype, "egret.sys.GraphicsNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var GroupNode = (function(_super) {
        __extends(GroupNode2, _super);
        function GroupNode2() {
          var _this = _super.call(this) || this;
          _this.type = 4;
          return _this;
        }
        GroupNode2.prototype.addNode = function(node) {
          this.drawData.push(node);
        };
        GroupNode2.prototype.cleanBeforeRender = function() {
          var data = this.drawData;
          for (var i2 = data.length - 1; i2 >= 0; i2--) {
            data[i2].cleanBeforeRender();
          }
        };
        GroupNode2.prototype.$getRenderCount = function() {
          var result = 0;
          var data = this.drawData;
          for (var i2 = data.length - 1; i2 >= 0; i2--) {
            result += data[i2].$getRenderCount();
          }
          return result;
        };
        return GroupNode2;
      })(sys2.RenderNode);
      sys2.GroupNode = GroupNode;
      __reflect(GroupNode.prototype, "egret.sys.GroupNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var MeshNode = (function(_super) {
        __extends(MeshNode2, _super);
        function MeshNode2() {
          var _this = _super.call(this) || this;
          _this.image = null;
          _this.batchAdditive = false;
          _this.skipEmptyTriangles = false;
          _this.smoothing = true;
          _this.bounds = new egret2.Rectangle();
          _this.blendMode = null;
          _this.alpha = NaN;
          _this.filter = null;
          _this.rotated = false;
          _this.type = 5;
          _this.vertices = [];
          _this.uvs = [];
          _this.indices = [];
          return _this;
        }
        MeshNode2.prototype.drawMesh = function(sourceX, sourceY, sourceW, sourceH, drawX, drawY, drawW, drawH) {
          this.drawData.push(sourceX, sourceY, sourceW, sourceH, drawX, drawY, drawW, drawH);
          this.renderCount++;
        };
        MeshNode2.prototype.cleanBeforeRender = function() {
          _super.prototype.cleanBeforeRender.call(this);
          this.image = null;
          this.matrix = null;
        };
        return MeshNode2;
      })(sys2.RenderNode);
      sys2.MeshNode = MeshNode;
      __reflect(MeshNode.prototype, "egret.sys.MeshNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var NormalBitmapNode = (function(_super) {
        __extends(NormalBitmapNode2, _super);
        function NormalBitmapNode2() {
          var _this = _super.call(this) || this;
          _this.image = null;
          _this.smoothing = true;
          _this.rotated = false;
          _this.type = 6;
          return _this;
        }
        NormalBitmapNode2.prototype.drawImage = function(sourceX, sourceY, sourceW, sourceH, drawX, drawY, drawW, drawH) {
          var self = this;
          self.sourceX = sourceX;
          self.sourceY = sourceY;
          self.sourceW = sourceW;
          self.sourceH = sourceH;
          self.drawX = drawX;
          self.drawY = drawY;
          self.drawW = drawW;
          self.drawH = drawH;
          self.renderCount = 1;
        };
        NormalBitmapNode2.prototype.cleanBeforeRender = function() {
          _super.prototype.cleanBeforeRender.call(this);
          this.image = null;
        };
        return NormalBitmapNode2;
      })(sys2.RenderNode);
      sys2.NormalBitmapNode = NormalBitmapNode;
      __reflect(NormalBitmapNode.prototype, "egret.sys.NormalBitmapNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Mesh2 = (function(_super) {
      __extends(Mesh3, _super);
      function Mesh3(value) {
        var _this = _super.call(this, value) || this;
        _this._verticesDirty = true;
        _this._bounds = new egret2.Rectangle();
        _this.$renderNode = new egret2.sys.MeshNode();
        return _this;
      }
      Mesh3.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          12
          /* MESH */
        );
      };
      Mesh3.prototype.setBitmapDataToWasm = function(data) {
        this.$nativeDisplayObject.setBitmapDataToMesh(data);
      };
      Mesh3.prototype.$updateRenderNode = function() {
        var image = this.$bitmapData;
        if (!image) {
          return;
        }
        var scale = egret2.$TextureScaleFactor;
        var node = this.$renderNode;
        node.smoothing = this.$smoothing;
        node.image = image;
        node.imageWidth = this.$sourceWidth;
        node.imageHeight = this.$sourceHeight;
        var destW = !isNaN(this.$explicitBitmapWidth) ? this.$explicitBitmapWidth : this.$textureWidth;
        var destH = !isNaN(this.$explicitBitmapHeight) ? this.$explicitBitmapHeight : this.$textureHeight;
        var tsX = destW / this.$textureWidth;
        var tsY = destH / this.$textureHeight;
        var bitmapWidth = this.$bitmapWidth;
        var bitmapHeight = this.$bitmapHeight;
        node.drawMesh(this.$bitmapX, this.$bitmapY, bitmapWidth, bitmapHeight, this.$offsetX * tsX, this.$offsetY * tsY, tsX * bitmapWidth, tsY * bitmapHeight);
      };
      Mesh3.prototype.$updateVertices = function() {
        var self = this;
        self._verticesDirty = true;
        self.$renderDirty = true;
        if (egret2.nativeRender) {
          var renderNode = this.$renderNode;
          this.$nativeDisplayObject.setDataToMesh(renderNode.vertices, renderNode.indices, renderNode.uvs);
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      Mesh3.prototype.$measureContentBounds = function(bounds) {
        if (this._verticesDirty) {
          this._verticesDirty = false;
          var node = this.$renderNode;
          var vertices = node.vertices;
          if (vertices.length) {
            this._bounds.setTo(Number.MAX_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE, -Number.MAX_VALUE);
            for (var i2 = 0, l = vertices.length; i2 < l; i2 += 2) {
              var x = vertices[i2];
              var y = vertices[i2 + 1];
              if (this._bounds.x > x)
                this._bounds.x = x;
              if (this._bounds.width < x)
                this._bounds.width = x;
              if (this._bounds.y > y)
                this._bounds.y = y;
              if (this._bounds.height < y)
                this._bounds.height = y;
            }
            this._bounds.width -= this._bounds.x;
            this._bounds.height -= this._bounds.y;
          } else {
            this._bounds.setTo(0, 0, 0, 0);
          }
          node.bounds.copyFrom(this._bounds);
        }
        bounds.copyFrom(this._bounds);
      };
      return Mesh3;
    })(egret2.Bitmap);
    egret2.Mesh = Mesh2;
    __reflect(Mesh2.prototype, "egret.Mesh");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var TextNode = (function(_super) {
        __extends(TextNode2, _super);
        function TextNode2() {
          var _this = _super.call(this) || this;
          _this.textColor = 16777215;
          _this.strokeColor = 0;
          _this.size = 30;
          _this.stroke = 0;
          _this.bold = false;
          _this.italic = false;
          _this.fontFamily = "Arial";
          _this.sdfEnabled = false;
          _this.dirtyRender = true;
          _this.type = 2;
          return _this;
        }
        TextNode2.prototype.drawText = function(x, y, text, format) {
          this.drawData.push(x, y, text, format);
          this.renderCount++;
          this.dirtyRender = true;
        };
        TextNode2.prototype.clean = function() {
          if (this.$texture) {
            egret2.WebGLUtils.deleteWebGLTexture(this.$texture);
            this.$texture = null;
            this.dirtyRender = true;
          }
        };
        TextNode2.prototype.cleanBeforeRender = function() {
          _super.prototype.cleanBeforeRender.call(this);
          this.dirtyRender = true;
        };
        return TextNode2;
      })(sys2.RenderNode);
      sys2.TextNode = TextNode;
      __reflect(TextNode.prototype, "egret.sys.TextNode");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var FillPath = (function(_super) {
        __extends(FillPath2, _super);
        function FillPath2() {
          var _this = _super.call(this) || this;
          _this.type = 1;
          return _this;
        }
        return FillPath2;
      })(sys2.Path2D);
      sys2.FillPath = FillPath;
      __reflect(FillPath.prototype, "egret.sys.FillPath");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var GradientFillPath = (function(_super) {
        __extends(GradientFillPath2, _super);
        function GradientFillPath2() {
          var _this = _super.call(this) || this;
          _this.type = 2;
          return _this;
        }
        return GradientFillPath2;
      })(sys2.Path2D);
      sys2.GradientFillPath = GradientFillPath;
      __reflect(GradientFillPath.prototype, "egret.sys.GradientFillPath");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.OrientationMode = {
      /**
       * 适配屏幕
       */
      AUTO: "auto",
      /**
       * 默认竖屏
       */
      PORTRAIT: "portrait",
      /**
       * 默认横屏，舞台顺时针旋转90度
       */
      LANDSCAPE: "landscape",
      /**
       * 默认横屏，舞台逆时针旋转90度
       */
      LANDSCAPE_FLIPPED: "landscapeFlipped"
    };
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      var StrokePath = (function(_super) {
        __extends(StrokePath2, _super);
        function StrokePath2() {
          var _this = _super.call(this) || this;
          _this.type = 3;
          return _this;
        }
        return StrokePath2;
      })(sys2.Path2D);
      sys2.StrokePath = StrokePath;
      __reflect(StrokePath.prototype, "egret.sys.StrokePath");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var blendModes = ["source-over", "lighter", "destination-out", "source-over"];
    var defaultCompositeOp = "source-over";
    var BLACK_COLOR = "#000000";
    var CAPS_STYLES = { none: "butt", square: "square", round: "round" };
    var renderBufferPool = [];
    var renderBufferPool_Filters = [];
    function getFontString(node, format) {
      var italic = format.italic == null ? node.italic : format.italic;
      var bold = format.bold == null ? node.bold : format.bold;
      var size = format.size == null ? node.size : format.size;
      var fontFamily = format.fontFamily || node.fontFamily;
      var font = italic ? "italic " : "normal ";
      font += bold ? "bold " : "normal ";
      font += size + "px " + fontFamily;
      return font;
    }
    egret2.getFontString = getFontString;
    function getRGBAString(color, alpha) {
      var red = color >> 16;
      var green = color >> 8 & 255;
      var blue = color & 255;
      return "rgba(" + red + "," + green + "," + blue + "," + alpha + ")";
    }
    egret2.getRGBAString = getRGBAString;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.DeviceOrientation = null;
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var AlphaMaskShader = (function(_super) {
    __extends(AlphaMaskShader2, _super);
    function AlphaMaskShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    AlphaMaskShader2.createShader = function() {
      egret.megaShaderController.useUniform([], []);
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "";
        this.fragment = "\n            vec4 AlphaMaskShader() {\n                float alpha = texture(uSamplerAlphaMask, vTextureCoord).r;\n                if (alpha < 0.0039) { discard; }\n                vec4 v4Color = texture(uSampler, vTextureCoord);\n                v4Color.rgb = v4Color.rgb * alpha;\n                v4Color.a = alpha;\n                return v4Color * vColor;\n            }";
      } else {
        this.verTex = "";
        this.fragment = "\n            vec4 AlphaMaskShader() {\n                float alpha = texture2D(uSamplerAlphaMask, vTextureCoord).r;\n                if (alpha < 0.0039) { discard; }\n                vec4 v4Color = texture2D(uSampler, vTextureCoord);\n                v4Color.rgb = v4Color.rgb * alpha;\n                v4Color.a = alpha;\n                return v4Color * vColor;\n            }";
      }
      egret.megaShaderController.useSelfProgram("AlphaMaskShader", [this.verTex, this.fragment]);
    };
    AlphaMaskShader2.customApply = function(target, uniform) {
      if (target || uniform) {
        console.warn("\u8BE5shader\u7981\u6B62\u5916\u90E8\u4F7F\u7528!");
        return;
      }
      this.createShader();
      egret.megaShaderController.egretDefault(this.uniformObj, "AlphaMaskShader");
    };
    ;
    AlphaMaskShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram("AlphaMaskShader");
    };
    return AlphaMaskShader2;
  })(BaseShader);
  __reflect(AlphaMaskShader.prototype, "AlphaMaskShader");
  var egret;
  (function(egret2) {
    var RenderTexture = (function(_super) {
      __extends(RenderTexture2, _super);
      function RenderTexture2() {
        var _this = _super.call(this) || this;
        _this.$renderBuffer = new egret2.sys.RenderBuffer();
        var bitmapData = new egret2.BitmapData(_this.$renderBuffer.surface);
        bitmapData.$deleteSource = false;
        _this._setBitmapData(bitmapData);
        return _this;
      }
      RenderTexture2.prototype.drawToTexture = function(displayObject, clipBounds, scale) {
        if (scale === void 0) {
          scale = 1;
        }
        if (clipBounds && (clipBounds.width == 0 || clipBounds.height == 0)) {
          return false;
        }
        var bounds = clipBounds || displayObject.$getOriginalBounds();
        if (bounds.width == 0 || bounds.height == 0) {
          return false;
        }
        scale /= egret2.$TextureScaleFactor;
        var width = (bounds.x + bounds.width) * scale;
        var height = (bounds.y + bounds.height) * scale;
        if (clipBounds) {
          width = bounds.width * scale;
          height = bounds.height * scale;
        }
        var renderBuffer = this.$renderBuffer;
        if (!renderBuffer) {
          return false;
        }
        renderBuffer.resize(width, height);
        this.$bitmapData.width = width;
        this.$bitmapData.height = height;
        if (egret2.nativeRender) {
          egret_native.activateBuffer(this.$renderBuffer);
          var useClip = false;
          var clipX = 0;
          var clipY = 0;
          var clipW = 0;
          var clipH = 0;
          if (clipBounds) {
            useClip = true;
            clipX = clipBounds.x;
            clipY = clipBounds.y;
            clipW = clipBounds.width;
            clipH = clipBounds.height;
          }
          egret_native.updateNativeRender();
          egret_native.nrRenderDisplayObject(displayObject.$nativeDisplayObject.id, scale, useClip, clipX, clipY, clipW, clipH);
          egret_native.activateBuffer(null);
        } else {
          var matrix = egret2.Matrix.create();
          matrix.identity();
          matrix.scale(scale, scale);
          if (clipBounds) {
            matrix.translate(-clipBounds.x, -clipBounds.y);
          }
          egret2.sys.systemRenderer.render(displayObject, renderBuffer, matrix, true);
          egret2.Matrix.release(matrix);
        }
        this.$initData(0, 0, width, height, 0, 0, width, height, width, height);
        return true;
      };
      RenderTexture2.prototype.getPixel32 = function(x, y) {
        var data;
        if (this.$renderBuffer) {
          var scale = egret2.$TextureScaleFactor;
          x = Math.round(x / scale);
          y = Math.round(y / scale);
          data = this.$renderBuffer.getPixels(x, y, 1, 1);
        }
        return data;
      };
      RenderTexture2.prototype.dispose = function() {
        _super.prototype.dispose.call(this);
        this.$renderBuffer = null;
      };
      return RenderTexture2;
    })(egret2.Texture);
    egret2.RenderTexture = RenderTexture;
    __reflect(RenderTexture.prototype, "egret.RenderTexture");
  })(egret || (egret = {}));
  var BlurShader = (function(_super) {
    __extends(BlurShader2, _super);
    function BlurShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    BlurShader2.createShader = function() {
      egret.megaShaderController.useUniform([], [
        ShaderConst.blur,
        ShaderConst.uTextureSize
      ]);
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "";
        this.fragment = "\n            vec4 BlurShader() {\n                const int sampleRadius = 5;\n                const int samples = sampleRadius * 2 + 1;    \n                vec2 blurUv = blur / uTextureSize;    \n                vec4 color = vec4(0, 0, 0, 0);    \n                vec2 uv = vec2(0.0, 0.0);   \n                blurUv /= float(sampleRadius);    \n                for (int i = -sampleRadius; i <= sampleRadius; i++) {        \n                    uv.x = vTextureCoord.x + float(i) * blurUv.x;        \n                    uv.y = vTextureCoord.y + float(i) * blurUv.y;        \n                    color += textureLod(uSampler, uv, 0.0);\n                }    \n                return color /= float(samples); \n            }";
      } else {
        this.verTex = "";
        this.fragment = "\n            vec4 BlurShader() {\n                const int sampleRadius = 5;\n                const int samples = sampleRadius * 2 + 1;    \n                vec2 blurUv = blur / uTextureSize;    \n                vec4 color = vec4(0, 0, 0, 0);    \n                vec2 uv = vec2(0.0, 0.0);   \n                blurUv /= float(sampleRadius);    \n                for (int i = -sampleRadius; i <= sampleRadius; i++) {        \n                    uv.x = vTextureCoord.x + float(i) * blurUv.x;        \n                    uv.y = vTextureCoord.y + float(i) * blurUv.y;        \n                    color += texture2D(uSampler, uv);\n                }    \n                return color /= float(samples); \n            }";
      }
      egret.megaShaderController.useSelfProgram("BlurShader", [this.verTex, this.fragment]);
    };
    BlurShader2.customApply = function(target, uniform) {
      if (target) {
        console.warn("\u8BF7\u52FF\u5916\u90E8\u4F7F\u7528\u672Cshader\uFF01\u5982\u9700\u4F7F\u7528\u6A21\u7CCA\u6EE4\u955C\uFF0C\u8BF7\u4F7F\u7528new egret.BlurFilter()");
        return;
      }
      this.createShader();
      this.uniformObj = uniform;
      egret.megaShaderController.egretDefault(this.uniformObj, "BlurShader");
    };
    ;
    BlurShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram("BlurShader");
    };
    return BlurShader2;
  })(BaseShader);
  __reflect(BlurShader.prototype, "BlurShader");
  var ColorTransformAlphamskShader = (function(_super) {
    __extends(ColorTransformAlphamskShader2, _super);
    function ColorTransformAlphamskShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    ColorTransformAlphamskShader2.createShader = function() {
      egret.megaShaderController.useUniform([], [
        ShaderConst.matrix,
        ShaderConst.colorAdd
      ]);
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "";
        this.fragment = "\n            vec4 ColorTransformAlphamskShader() {\n                float alpha = texture(uSamplerAlphaMask, vTextureCoord).r;\n                if (alpha < 0.0039) { discard; }\n                vec4 texColor = texture(uSampler, vTextureCoord);\n                if(texColor.a > 0.0) {\n                    // \u62B5\u6D88\u9884\u4E58\u7684alpha\u901A\u9053\n                    texColor = vec4(texColor.rgb / texColor.a, texColor.a);\n                }\n                vec4 v4Color = clamp(texColor * matrix + colorAdd, 0.0, 1.0);\n                v4Color.rgb = v4Color.rgb * alpha;\n                v4Color.a = alpha;\n                return v4Color * vColor;\n            }";
      } else {
        this.verTex = "";
        this.fragment = "\n            vec4 ColorTransformAlphamskShader() {\n                float alpha = texture2D(uSamplerAlphaMask, vTextureCoord).r;\n                if (alpha < 0.0039) { discard; }\n                vec4 texColor = texture2D(uSampler, vTextureCoord);\n                if(texColor.a > 0.0) {\n                    // \u62B5\u6D88\u9884\u4E58\u7684alpha\u901A\u9053\n                    texColor = vec4(texColor.rgb / texColor.a, texColor.a);\n                }\n                vec4 v4Color = clamp(texColor * matrix + colorAdd, 0.0, 1.0);\n                v4Color.rgb = v4Color.rgb * alpha;\n                v4Color.a = alpha;\n                return v4Color * vColor;\n            }";
      }
      egret.megaShaderController.useSelfProgram("ColorTransformAlphamskShader", [this.verTex, this.fragment]);
    };
    ColorTransformAlphamskShader2.customApply = function(target, uniform) {
      if (target) {
        console.warn("\u8BE5shader\u7981\u6B62\u5916\u90E8\u4F7F\u7528\uFF01");
        return;
      }
      this.createShader();
      this.uniformObj = uniform;
      egret.megaShaderController.egretDefault(this.uniformObj, "ColorTransformAlphamskShader");
    };
    ;
    ColorTransformAlphamskShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram("ColorTransformAlphamskShader");
    };
    return ColorTransformAlphamskShader2;
  })(BaseShader);
  __reflect(ColorTransformAlphamskShader.prototype, "ColorTransformAlphamskShader");
  var ColorTransformShader = (function(_super) {
    __extends(ColorTransformShader2, _super);
    function ColorTransformShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    ColorTransformShader2.createShader = function() {
      egret.megaShaderController.useUniform([], [
        ShaderConst.matrix,
        ShaderConst.colorAdd
      ]);
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "";
        this.fragment = "\n            vec4 ColorTransformShader() {\n                vec4 texColor = texture(uSampler, vTextureCoord);\n                if(texColor.a > 0.) {\n                    texColor = vec4(texColor.rgb / texColor.a, texColor.a);\n                }\n                vec4 locColor = clamp(texColor * matrix + colorAdd, 0., 1.);\n                return vColor * vec4(locColor.rgb * locColor.a, locColor.a);\n            }";
      } else {
        this.verTex = "";
        this.fragment = "\n            vec4 ColorTransformShader() {\n                vec4 texColor = texture2D(uSampler, vTextureCoord);\n                if(texColor.a > 0.) {\n                    texColor = vec4(texColor.rgb / texColor.a, texColor.a);\n                }\n                vec4 locColor = clamp(texColor * matrix + colorAdd, 0., 1.);\n                return  vColor * vec4(locColor.rgb * locColor.a, locColor.a);\n            }";
      }
      egret.megaShaderController.useSelfProgram("ColorTransformShader", [this.verTex, this.fragment]);
    };
    ColorTransformShader2.customApply = function(target, uniform) {
      if (target) {
        console.warn("\u8BE5shader\u7981\u6B62\u5916\u90E8\u4F7F\u7528\uFF01");
        return;
      }
      this.createShader();
      this.uniformObj = uniform;
      egret.megaShaderController.egretDefault(this.uniformObj, "ColorTransformShader");
    };
    ;
    ColorTransformShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram("ColorTransformShader");
    };
    return ColorTransformShader2;
  })(BaseShader);
  __reflect(ColorTransformShader.prototype, "ColorTransformShader");
  var GlowShader = (function(_super) {
    __extends(GlowShader2, _super);
    function GlowShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    GlowShader2.createShader = function() {
      egret.megaShaderController.useUniform([], [
        ShaderConst.dist,
        ShaderConst.angle,
        ShaderConst.color,
        ShaderConst.alpha,
        ShaderConst.blurX,
        ShaderConst.blurY,
        ShaderConst.strength,
        ShaderConst.inner,
        ShaderConst.knockout,
        ShaderConst.hideObject,
        ShaderConst.uTextureSize
      ]);
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "";
        this.fragment = "\n            float random(vec2 scale) {\n                return fract(sin(dot(gl_FragCoord.xy, scale)) * 43758.5453);\n            }\n            /** mega\u7740\u8272\u5668\u6700\u7EC8\u4F1A\u8C03\u7528\u7684\u65B9\u6CD5\uFF0C\u4E0D\u8981\u6539\u8FD9\u4E2A\u6700\u7EC8\u65B9\u6CD5\u7684\u547D\u540D \u9876\u70B9\u7528void \u7247\u5143\u8FD4\u56DE vec4 */\n            vec4 GlowShader() {\n                vec2 px = vec2(1.0 / uTextureSize.x, 1.0 / uTextureSize.y);\n                const float linearSamplingTimes = 7.0;\n                const float circleSamplingTimes = 12.0;\n                vec4 ownColor = texture(uSampler, vTextureCoord);\n                vec4 curColor;\n                float totalAlpha = 0.0;\n                float maxTotalAlpha = 0.0;\n                float curDistanceX = 0.0;\n                float curDistanceY = 0.0;\n                float offsetX = dist * cos(angle) * px.x;\n                float offsetY = dist * sin(angle) * px.y;\n                const float PI = 3.14159265358979323846264;\n                float cosAngle;\n                float sinAngle;\n                float offset = PI * 2.0 / circleSamplingTimes * random(vec2(12.9898, 78.233));\n                float stepX = blurX * px.x / linearSamplingTimes;\n                float stepY = blurY * px.y / linearSamplingTimes;\n                for (float a = 0.0; a <= PI * 2.0; a += PI * 2.0 / circleSamplingTimes) {\n                    cosAngle = cos(a + offset);\n                    sinAngle = sin(a + offset);\n                    for (float i = 1.0; i <= linearSamplingTimes; i++) {\n                        curDistanceX = i * stepX * cosAngle;\n                        curDistanceY = i * stepY * sinAngle;\n                        if (vTextureCoord.x + curDistanceX - offsetX >= 0.0 && vTextureCoord.y + curDistanceY + offsetY <= 1.0) {\n                            // \u663E\u5F0F\u4F7F\u7528\u57FA\u7840 mip\uFF0C\u907F\u514D ANGLE \u5C55\u5E73 MegaShader \u7684\u6548\u679C\u5206\u652F\u3002\n                            curColor = textureLod(uSampler, vec2(\n                                vTextureCoord.x + curDistanceX - offsetX,\n                                vTextureCoord.y + curDistanceY + offsetY\n                            ), 0.0);\n                            totalAlpha += (linearSamplingTimes - i) * curColor.a;\n                        }\n                        maxTotalAlpha += (linearSamplingTimes - i);\n                    }\n\n                }\n                ownColor.a = max(ownColor.a, 0.0001);\n                ownColor.rgb = ownColor.rgb / ownColor.a;\n                float outerGlowAlpha = (totalAlpha / maxTotalAlpha) * strength * alpha * (1. - inner) * max(min(hideObject, knockout), 1. - ownColor.a);\n                float innerGlowAlpha = ((maxTotalAlpha - totalAlpha) / maxTotalAlpha) * strength * alpha * inner * ownColor.a;\n                ownColor.a = max(ownColor.a * knockout * (1. - hideObject), 0.0001);\n                vec3 mix1 = mix(ownColor.rgb, color.rgb, innerGlowAlpha / (innerGlowAlpha + ownColor.a));\n                vec3 mix2 = mix(mix1, color.rgb, outerGlowAlpha / (innerGlowAlpha + ownColor.a + outerGlowAlpha));\n                float resultAlpha = min(ownColor.a + outerGlowAlpha + innerGlowAlpha, 1.);\n                return vec4(mix2 * resultAlpha, resultAlpha);\n            }";
      } else {
        this.verTex = "";
        this.fragment = "\n            float random(vec2 scale) {\n                return fract(sin(dot(gl_FragCoord.xy, scale)) * 43758.5453);\n            }\n            /** mega\u7740\u8272\u5668\u6700\u7EC8\u4F1A\u8C03\u7528\u7684\u65B9\u6CD5\uFF0C\u4E0D\u8981\u6539\u8FD9\u4E2A\u6700\u7EC8\u65B9\u6CD5\u7684\u547D\u540D \u9876\u70B9\u7528void \u7247\u5143\u8FD4\u56DE vec4 */\n            vec4 GlowShader() {\n                vec2 px = vec2(1.0 / uTextureSize.x, 1.0 / uTextureSize.y);\n                const float linearSamplingTimes = 7.0;\n                const float circleSamplingTimes = 12.0;\n                vec4 ownColor = texture2D(uSampler, vTextureCoord);\n                vec4 curColor;\n                float totalAlpha = 0.0;\n                float maxTotalAlpha = 0.0;\n                float curDistanceX = 0.0;\n                float curDistanceY = 0.0;\n                float offsetX = dist * cos(angle) * px.x;\n                float offsetY = dist * sin(angle) * px.y;\n                const float PI = 3.14159265358979323846264;\n                float cosAngle;\n                float sinAngle;\n                float offset = PI * 2.0 / circleSamplingTimes * random(vec2(12.9898, 78.233));\n                float stepX = blurX * px.x / linearSamplingTimes;\n                float stepY = blurY * px.y / linearSamplingTimes;\n                for (float a = 0.0; a <= PI * 2.0; a += PI * 2.0 / circleSamplingTimes) {\n                    cosAngle = cos(a + offset);\n                    sinAngle = sin(a + offset);\n                    for (float i = 1.0; i <= linearSamplingTimes; i++) {\n                        curDistanceX = i * stepX * cosAngle;\n                        curDistanceY = i * stepY * sinAngle;\n                        if (vTextureCoord.x + curDistanceX - offsetX >= 0.0 && vTextureCoord.y + curDistanceY + offsetY <= 1.0) {\n                            curColor = texture2D(uSampler, vec2(vTextureCoord.x + curDistanceX - offsetX, vTextureCoord.y + curDistanceY + offsetY));\n                            totalAlpha += (linearSamplingTimes - i) * curColor.a;\n                        }\n                        maxTotalAlpha += (linearSamplingTimes - i);\n                    }\n\n                }\n                ownColor.a = max(ownColor.a, 0.0001);\n                ownColor.rgb = ownColor.rgb / ownColor.a;\n                float outerGlowAlpha = (totalAlpha / maxTotalAlpha) * strength * alpha * (1. - inner) * max(min(hideObject, knockout), 1. - ownColor.a);\n                float innerGlowAlpha = ((maxTotalAlpha - totalAlpha) / maxTotalAlpha) * strength * alpha * inner * ownColor.a;\n                ownColor.a = max(ownColor.a * knockout * (1. - hideObject), 0.0001);\n                vec3 mix1 = mix(ownColor.rgb, color.rgb, innerGlowAlpha / (innerGlowAlpha + ownColor.a));\n                vec3 mix2 = mix(mix1, color.rgb, outerGlowAlpha / (innerGlowAlpha + ownColor.a + outerGlowAlpha));\n                float resultAlpha = min(ownColor.a + outerGlowAlpha + innerGlowAlpha, 1.);\n                return vec4(mix2 * resultAlpha, resultAlpha);\n            }";
      }
      egret.megaShaderController.useSelfProgram("GlowShader", [this.verTex, this.fragment]);
    };
    GlowShader2.customApply = function(target, uniform) {
      if (target) {
        console.warn("\u8BF7\u52FF\u5916\u90E8\u4F7F\u7528\u672Cshader\uFF01\u5982\u9700\u4F7F\u7528\u53D1\u5149\u6EE4\u955C\uFF0C\u8BF7\u4F7F\u7528new egret.GlowFilter()");
        return;
      }
      this.createShader();
      this.uniformObj = uniform;
      egret.megaShaderController.egretDefault(this.uniformObj, "GlowShader");
    };
    ;
    GlowShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram("GlowShader");
    };
    return GlowShader2;
  })(BaseShader);
  __reflect(GlowShader.prototype, "GlowShader");
  var egret;
  (function(egret2) {
    var megaShaderController = (function() {
      function megaShaderController2() {
      }
      megaShaderController2.getInstance = function() {
        if (!megaShaderController2._instance) {
          megaShaderController2._instance = new megaShaderController2();
        }
        return megaShaderController2._instance;
      };
      megaShaderController2.useUniform = function(ver, fragment) {
        var _this = this;
        ver = ver.concat([
          ShaderConst.shaderIndex,
          ShaderConst.projectionVector,
          ShaderConst.uTextureSize,
          ShaderConst.iTime
        ]);
        fragment = fragment.concat([
          ShaderConst.shaderIndex,
          ShaderConst.uSampler,
          ShaderConst.uSamplerAlphaMask,
          ShaderConst.uUseAlphaMask,
          ShaderConst.iTime
        ]);
        ver.forEach(function(tex) {
          _this.verSet.add(tex);
        });
        fragment.forEach(function(frag) {
          _this.fragmentSet.add(frag);
        });
      };
      megaShaderController2.getVerUniform = function() {
        var str = "";
        this.verSet.forEach(function(val) {
          str += "uniform " + val + ";\n";
        });
        return str;
      };
      megaShaderController2.getFragmentUniform = function() {
        var str = "";
        this.fragmentSet.forEach(function(val) {
          str += "uniform " + val + ";\n";
        });
        return str;
      };
      megaShaderController2.useSelfProgram = function(key, val, moduleId, input) {
        if (moduleId === void 0) {
          moduleId = -1;
        }
        if (this.errorShader.has(key))
          return;
        if (input)
          this.effectInputs.set(key, input);
        var old = this.selfProgram.get(key);
        if (old) {
          this.programCount[key] ? this.programCount[key].add(moduleId) : this.programCount[key] = /* @__PURE__ */ new Set([moduleId]);
        } else {
          this.selfProgram.set(key, val);
          this.programCount[key] = /* @__PURE__ */ new Set([moduleId]);
        }
      };
      megaShaderController2.delSelfProgram = function(key, moduleId, error) {
        if (moduleId === void 0) {
          moduleId = -1;
        }
        if (error === void 0) {
          error = false;
        }
        if (moduleId > 0 || error) {
          var old = this.selfProgram.get(key);
          if (old) {
            if (this.programCount[key].size > 0) {
              this.programCount[key].delete(moduleId);
            }
            if (this.programCount[key].size == 0 || error) {
              if (window["DEBUG"])
                console.log("\u79FB\u9664shader\u7247\u6BB5: ", key);
              this.selfProgram.delete(key);
              this.effectInputs.delete(key);
              this.newShader.delete(key);
            }
          }
        }
      };
      megaShaderController2.verTexMega = function() {
        var str = "";
        this.selfProgram.forEach(function(val) {
          str += val[0];
          str += "\n";
        });
        return str;
      };
      megaShaderController2.fragmentMega = function() {
        var str = "";
        this.selfProgram.forEach(function(val) {
          str += val[1];
          str += "\n";
        });
        return str;
      };
      megaShaderController2.useSelfVer = function() {
        var _this = this;
        var str = "";
        this.selfProgram.forEach(function(val, key) {
          var shaderIndex = Array.from(_this.selfProgram.keys()).indexOf(key);
          if (shaderIndex > -1 && val[0]) {
            str += "if(shaderIndex == " + shaderIndex + ".0){";
            str += key + "();";
            str += "}\n    ";
          }
        });
        return str;
      };
      Object.defineProperty(megaShaderController2, "isWebGL2", {
        get: function() {
          if (typeof window === "undefined" || !("WebGL2RenderingContext" in window)) {
            return false;
          }
          var gl = egret2.web.WebGLRenderContext.getInstance(0, 0).context;
          return !(gl instanceof WebGLRenderingContext);
        },
        enumerable: true,
        configurable: true
      });
      megaShaderController2.egretTexToWebGLTex = function(tex) {
        var webGLTex = [];
        for (var i2 = 0; i2 < tex.length; i2++) {
          var bitmapData = tex[i2] instanceof egret2.Texture ? tex[i2].bitmapData : tex[i2];
          webGLTex.push(egret2.web.WebGLRenderContext.getInstance(0, 0).getWebGLTexture(bitmapData));
        }
        return webGLTex;
      };
      megaShaderController2.useSelfFragment = function() {
        var _this = this;
        var str = "";
        this.selfProgram.forEach(function(val, key) {
          var shaderIndex = Array.from(_this.selfProgram.keys()).indexOf(key);
          if (shaderIndex > -1 && val[1]) {
            str += "if(shaderIndex == " + shaderIndex + ".0){";
            if (egret2.megaShaderController.isWebGL2) {
              str += "outColor = " + key + "();";
            } else {
              str += "gl_FragColor = " + key + "();";
            }
            str += "}\n    ";
          }
        });
        return str;
      };
      megaShaderController2.createShader = function() {
        if (egret2.megaShaderController.isWebGL2) {
          this.vertexShaderSrc = "#version 300 es\n            precision highp float;\n            in vec2 aVertexPosition;\n            in vec2 aTextureCoord;\n            in vec4 aColor;\n            \n            out vec2 vTextureCoord;\n            out vec4 vColor;\n            " + this.getVerUniform() + "\n            " + this.getPreFunVer() + "\n            const vec2 center = vec2(-1.0, 1.0);\n            void defaultVerText(void) {\n                gl_Position = vec4((aVertexPosition / projectionVector) + center, 0.0, 1.0);\n                vTextureCoord = aTextureCoord;\n                vColor = aColor;\n            }\n            " + this.verTexMega() + "\n            void main(void) {\n                defaultVerText();\n                " + this.useSelfVer() + "\n            } ";
          this.fragmentShaderSrc = "#version 300 es\n            precision highp float;\n            in vec2 vTextureCoord;\n            in vec4 vColor;\n            out vec4 outColor;\n\n            " + this.getFragmentUniform() + "\n            " + this.getPreFunFragment() + "\n            /** \u9ED8\u8BA4\u7684\u7247\u5143\u7740\u8272\u5668 */\n            vec4 defaultFragment(){\n                return texture(uSampler, vTextureCoord) * vColor;\n            }\n\n            " + this.fragmentMega() + "\n            void main(void) {\n                if(shaderIndex == -1.0){\n                    outColor = defaultFragment();\n                }\n                " + this.useSelfFragment() + "\n                if (uUseAlphaMask > 0.5) {\n                    float alphaMask = texture(uSamplerAlphaMask, vTextureCoord).r;\n                    if (alphaMask < 0.0039) discard;\n                    outColor *= alphaMask;\n                }\n            } ";
        } else {
          this.vertexShaderSrc = "precision highp float;\n            attribute vec2 aVertexPosition;\n            attribute vec2 aTextureCoord;\n            attribute vec4 aColor;\n\n            varying vec2 vTextureCoord;\n            varying vec4 vColor;\n            " + this.getVerUniform() + "\n            " + this.getPreFunVer() + "\n            const vec2 center = vec2(-1.0, 1.0);\n            void defaultVerText(void) {\n                gl_Position = vec4((aVertexPosition / projectionVector) + center, 0.0, 1.0);\n                vTextureCoord = aTextureCoord;\n                vColor = aColor;\n            }\n            " + this.verTexMega() + "\n            void main(void) {\n                defaultVerText();\n                " + this.useSelfVer() + "\n            } ";
          this.fragmentShaderSrc = "precision highp float;\n            varying vec2 vTextureCoord;\n            varying vec4 vColor;\n\n            " + this.getFragmentUniform() + "\n            " + this.getPreFunFragment() + "\n\n            /** \u9ED8\u8BA4\u7684\u7247\u5143\u7740\u8272\u5668 */\n            vec4 defaultFragment(){\n                return texture2D(uSampler, vTextureCoord) * vColor;\n            }\n\n            " + this.fragmentMega() + "\n            void main(void) {\n                if(shaderIndex == -1.0){\n                    gl_FragColor = defaultFragment();\n                }\n                " + this.useSelfFragment() + "\n                if (uUseAlphaMask > 0.5) {\n                    float alphaMask = texture2D(uSamplerAlphaMask, vTextureCoord).r;\n                    if (alphaMask < 0.0039) discard;\n                    gl_FragColor *= alphaMask;\n                }\n            } ";
        }
      };
      megaShaderController2.addPreFunVer = function(key) {
        this.preFunVer.add(key);
      };
      megaShaderController2.addPreFunFragment = function(key) {
        this.preFunFragment.add(key);
      };
      megaShaderController2.getPreFunVer = function() {
        var str = "";
        this.preFunVer.forEach(function(funStr) {
          str += funStr + "\n";
        });
        return str;
      };
      megaShaderController2.getPreFunFragment = function() {
        var str = "";
        this.preFunFragment.forEach(function(funStr) {
          str += funStr + "\n";
        });
        return str;
      };
      megaShaderController2.hexToRgb = function(hex) {
        var r = (hex >> 16 & 255) / 255;
        var g = (hex >> 8 & 255) / 255;
        var b = (hex & 255) / 255;
        return { x: r, y: g, z: b };
      };
      megaShaderController2.getShader = function(uniform) {
        var newFilter = new egret2.CustomFilter(this.vertexShaderSrc, this.fragmentShaderSrc, uniform);
        if (window["DEBUG"] && (!this.currentProgram || this.currentProgram.$shaderKey != newFilter.$shaderKey)) {
          console.log("\u66F4\u65B0shader");
          console.log(newFilter);
          console.log(this.vertexShaderSrc);
          console.log(this.fragmentShaderSrc);
          console.log(uniform);
        }
        this.currentProgram = newFilter;
        return newFilter;
      };
      megaShaderController2.useDefault = function() {
        if (!this.currentProgram || this.currentProgram.uniforms["shaderIndex"] != -1) {
          if (!this.vertexShaderSrc) {
            this.useUniform([], []);
            this.createShader();
          }
          var uniform = {
            shaderIndex: -1
          };
          var newFilter = new egret2.CustomFilter(this.vertexShaderSrc, this.fragmentShaderSrc, uniform);
          this.currentProgram = newFilter;
        }
        return this.currentProgram;
      };
      Object.defineProperty(megaShaderController2.prototype, "gl", {
        get: function() {
          if (!megaShaderController2._gl) {
            megaShaderController2._gl = egret2.web.WebGLRenderContext.getInstance(0, 0).context;
          }
          return megaShaderController2._gl;
        },
        enumerable: true,
        configurable: true
      });
      megaShaderController2.shaderApply = function(target, uniform, key, forward) {
        if (forward === void 0) {
          forward = false;
        }
        if (this.errorShader.has(key))
          return;
        if (this.createCheck(key)) {
          var shaderIndex = Array.from(this.selfProgram.keys()).indexOf(key);
          uniform["shaderIndex"] = shaderIndex;
          var input = this.effectInputs.get(key);
          if (input ? input === "source" : forward) {
            target.forwardFilters = [this.getShader(uniform)];
          } else {
            target.filters = [this.getShader(uniform)];
          }
        }
      };
      megaShaderController2.createCheck = function(key) {
        this.createShader();
        return this.selfProgram.has(key);
      };
      megaShaderController2.superposeSupport = function(uniform, key) {
        if (!this.createCheck(key))
          return;
        var shaderIndex = Array.from(this.selfProgram.keys()).indexOf(key);
        uniform["shaderIndex"] = shaderIndex;
        return this.getShader(uniform);
      };
      megaShaderController2.superposeShader = function(target, shaders, forwardFilters, extraTextures) {
        if (forwardFilters === void 0) {
          forwardFilters = [];
        }
        if (extraTextures === void 0) {
          extraTextures = [];
        }
        target.filters = shaders;
        target.forwardFilters = forwardFilters;
        target.extraTextures = extraTextures;
      };
      megaShaderController2.egretDefault = function(uniform, key) {
        if (!this.createCheck(key))
          return;
        var shaderIndex = Array.from(this.selfProgram.keys()).indexOf(key);
        uniform["shaderIndex"] = shaderIndex;
        this.getShader(uniform);
      };
      megaShaderController2.selfProgram = /* @__PURE__ */ new Map();
      megaShaderController2.effectInputs = /* @__PURE__ */ new Map();
      megaShaderController2.programCount = {};
      megaShaderController2.verSet = /* @__PURE__ */ new Set();
      megaShaderController2.fragmentSet = /* @__PURE__ */ new Set();
      megaShaderController2.preFunVer = /* @__PURE__ */ new Set();
      megaShaderController2.preFunFragment = /* @__PURE__ */ new Set();
      megaShaderController2.newShader = /* @__PURE__ */ new Set();
      megaShaderController2.errorShader = /* @__PURE__ */ new Set();
      return megaShaderController2;
    })();
    egret2.megaShaderController = megaShaderController;
    __reflect(megaShaderController.prototype, "egret.megaShaderController");
  })(egret || (egret = {}));
  var PrimitiveShader = (function(_super) {
    __extends(PrimitiveShader2, _super);
    function PrimitiveShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    PrimitiveShader2.createShader = function() {
      egret.megaShaderController.useUniform([], []);
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "";
        this.fragment = "\n            vec4 PrimitiveShader() {\n                return vColor; \n            }";
      } else {
        this.verTex = "";
        this.fragment = "\n             vec4 PrimitiveShader() {\n                 return vColor; \n             }";
      }
      egret.megaShaderController.useSelfProgram("PrimitiveShader", [this.verTex, this.fragment]);
    };
    PrimitiveShader2.customApply = function(target, uniform) {
      if (target || uniform) {
        console.warn("\u8BE5shader\u7981\u6B62\u5916\u90E8\u4F7F\u7528!");
        return;
      }
      this.createShader();
      egret.megaShaderController.egretDefault(this.uniformObj, "PrimitiveShader");
    };
    ;
    PrimitiveShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram("PrimitiveShader");
    };
    return PrimitiveShader2;
  })(BaseShader);
  __reflect(PrimitiveShader.prototype, "PrimitiveShader");
  var SdfShader = (function(_super) {
    __extends(SdfShader2, _super);
    function SdfShader2() {
      return _super !== null && _super.apply(this, arguments) || this;
    }
    SdfShader2.SetBaseSize = function(toValue) {
      SdfShader2.baseSize = toValue;
      SdfShader2.strokeScale = 0.01 * (this.baseSize - this.calBaseSize) + 1;
      SdfShader2.strokeOuterEdgeScale = 0.05 * (this.baseSize - this.calBaseSize) + 1;
    };
    SdfShader2.createShader = function() {
      egret.megaShaderController.useUniform([], [ShaderConst.uTextureSize]);
      var buildMsdfFillBody = function(textureSample) {
        return "\n			float sdfFillEdgeWidth(float screenPxRange) {\n				const float edgeScale = 0.35;\n				return max(edgeScale, screenPxRange * edgeScale);\n			}\n			float sdfFillBias(float edgeWidth) {\n				return max(edgeWidth - 1.0, 0.0) * 0.5;\n			}\n			float sdfEdgeAlpha(float pxDist, float edgeWidth) {\n				float t = pxDist / edgeWidth + 0.5;\n				return smoothstep(0.08, 0.92, t);\n			}\n			vec4 SdfShader(void) {\n				vec4 dist = " + textureSample + ";\n				float sdf = dist.a;\n				float msdf = msdfMedian(dist.r, dist.g, dist.b);\n				const float distanceRange = 7.0;\n				const float distanceRangeMiddle = -1.5;\n				const float zeroDistance = 0.5 - distanceRangeMiddle / distanceRange;\n				float screenPxRange = msdfScreenPxRange(vTextureCoord);\n				float sdfDist = sdf - zeroDistance;\n				float msdfDist = msdf - zeroDistance;\n				// mtsdf\uFF1A\u5B57\u5185 max / \u5B57\u5916 min\uFF0C\u8FB9\u754C\u8F6F\u5207\u51CF\u8F7B\u659C\u7EBF\u4F2A\u5F71\n				float mtsdfInside = smoothstep(-0.08, 0.08, sdfDist);\n				float signedDist = mix(\n					min(msdfDist, sdfDist),\n					max(msdfDist, sdfDist),\n					mtsdfInside\n				);\n				float pxDist = screenPxRange * signedDist;\n\n				// \u9002\u7528\u8303\u56F4\uFF08\u8D85\u8303\u56F4 clamp\uFF09\uFF1A\n				// - fontSize(size): [10, 50]\n				// - stroke \u8F93\u5165: [0, 2]\n				float strokeRaw = clamp(vSdf_stroke.a, 0.0, 2.0);\n				// stroke \u7EBF\u6027\u5316\u540E\u518D\u8FDB size \u4E8C\u6B21\uFF1A\u8FC7 (0,0)(1,0.12)(2,0.16)\uFF0Csize30/50 \u6807\u5B9A\n				float strokeLin = strokeRaw <= 1.0\n					? (0.12 * strokeRaw)\n					: (0.12 + 0.04 * (strokeRaw - 1.0));\n				// \u6807\u5B9A\uFF1Asize30/50 \u4E0D\u52A8\uFF1Bsize10 stroke1 \u53D6 4.25/4.75 \u4E2D\u70B9\n				// size=10: stroke1->4.5, stroke2->4.75\n				// size=30: stroke1->8.59375, stroke2->11.71875\n				// size=50: stroke1->11.5, stroke2->14.375\n				// stroke0->0\uFF1AstrokePx = strokeLin * (v(s) + u(s) * strokeLin)\n				// v(s) \u4E09\u70B9\uFF1A10->6.625, 30->11.328125, 50->15.8125\n				// u(s) \u4E09\u70B9\uFF1A10->-2.125, 30->-2.734375, 50->-4.3125\n				float s = clamp(vSdf_fontSize, 10.0, 50.0);\n				float v = (-0.0002734375 * s * s) + (0.24609375 * s) + 4.19140625;\n				float u = (-0.0012109375 * s * s) + (0.01796875 * s) + (-2.18359375);\n				float strokePx = max(strokeLin * (v + u * strokeLin), 0.0);\n				float hasStroke = step(0.001, strokePx);\n				const float sdfBaseSize = " + SdfShader2.baseSize.toFixed(1) + ";\n				const float sdfCalBaseSize = " + SdfShader2.calBaseSize.toFixed(1) + ";\n				// ref \u7528\u6807\u5B9A baseSize\uFF1BscreenPxRange \u968F\u5B9E\u9645 atlas UV\u3002base 30\u219220 \u65F6\u7B14\u753B\u8865\u6BD4 = calBaseSize/sdfBaseSize = 1.5\n				float refScreenPxRange = max(0.5 * distanceRange * vSdf_fontSize / sdfCalBaseSize, 1.0);\n				float strokePxScaled = strokePx * screenPxRange / refScreenPxRange * " + SdfShader2.strokeScale.toFixed(2) + ";\n				float fillEdgeWidth = sdfFillEdgeWidth(screenPxRange);\n				float fillBias = sdfFillBias(fillEdgeWidth);\n				float fillAlpha = sdfEdgeAlpha(pxDist + fillBias, fillEdgeWidth);\n				float outlineDist = pxDist + strokePxScaled;\n				float outerEdgeWidth = fillEdgeWidth * " + SdfShader2.strokeOuterEdgeScale.toFixed(2) + ";\n				float outerAlpha = sdfEdgeAlpha(outlineDist, outerEdgeWidth);\n				float outlineAlpha = outerAlpha * (1.0 - fillAlpha) * hasStroke;\n				float finalAlpha = clamp(fillAlpha + outlineAlpha, 0.0, 1.0);\n\n				vec3 fontColor = vSdf_fontColor / 255.0;\n				vec3 strokeColor = vSdf_stroke.rgb / 255.0;\n				vec3 rgb = fontColor * fillAlpha + strokeColor * outlineAlpha;\n				return vec4(rgb, finalAlpha) * vColor;\n			}";
      };
      var msdfMedianFn = "\n			float msdfMedian(float r, float g, float b) {\n				return max(min(r, g), min(max(r, g), b));\n			}";
      var msdfScreenPxRangeFnGL2 = "\n			float msdfScreenPxRange(vec2 texCoord) {\n				const float distanceRange = 7.0;\n				vec2 unitRange = vec2(distanceRange) / uTextureSize;\n				vec2 dx = dFdx(texCoord);\n				vec2 dy = dFdy(texCoord);\n				vec2 texGrad = inversesqrt(max(dx*dx + dy*dy, vec2(1e-12)));\n				return max(0.5 * dot(unitRange, texGrad), 1.0);\n			}";
      var msdfScreenPxRangeFnGL1 = "\n			float msdfScreenPxRange(vec2 texCoord) {\n				const float distanceRange = 7.0;\n				const float sdfBaseSize = " + SdfShader2.baseSize.toFixed(1) + ";\n				vec2 unitRange = vec2(distanceRange) / uTextureSize;\n				vec2 dx = vec2(sdfBaseSize / (uTextureSize.x * vSdf_fontSize), 0.0);\n				vec2 dy = vec2(0.0, sdfBaseSize / (uTextureSize.y * vSdf_fontSize));\n				vec2 texGrad = inversesqrt(max(dx * dx + dy * dy, vec2(1e-12)));\n				return max(0.5 * dot(unitRange, texGrad), 1.0);\n			}";
      var buildCommonFragment = function(textureSample, screenPxRangeFn) {
        return "\n			" + msdfMedianFn + "\n			" + screenPxRangeFn + "\n			" + buildMsdfFillBody(textureSample);
      };
      if (egret.megaShaderController.isWebGL2) {
        this.verTex = "\n			in vec3 aSdf_fontColor;\n			in float aSdf_fontSize;\n			in vec4 aSdf_stroke;\n			out vec3 vSdf_fontColor;\n			out float vSdf_fontSize;\n			out vec4 vSdf_stroke;\n			void SdfShader(void)\n            {\n                vSdf_fontColor = aSdf_fontColor;\n                vSdf_fontSize = aSdf_fontSize;\n				vSdf_stroke = aSdf_stroke;\n            }\n			";
        this.fragment = "\n			in vec3 vSdf_fontColor;\n			in float vSdf_fontSize;\n			in vec4 vSdf_stroke;\n			" + buildCommonFragment("texture(uSampler, vTextureCoord)", msdfScreenPxRangeFnGL2);
      } else {
        this.verTex = "\n			attribute vec3 aSdf_fontColor;\n			attribute float aSdf_fontSize;\n			attribute vec4 aSdf_stroke;\n			varying vec3 vSdf_fontColor;\n			varying float vSdf_fontSize;\n			varying vec4 vSdf_stroke;\n			void SdfShader(void)\n            {\n                vSdf_fontColor = aSdf_fontColor;\n                vSdf_fontSize = aSdf_fontSize;\n				vSdf_stroke = aSdf_stroke;\n            }";
        this.fragment = "\n			varying vec3 vSdf_fontColor;\n			varying float vSdf_fontSize;\n			varying vec4 vSdf_stroke;\n			" + buildCommonFragment("texture2D(uSampler, vTextureCoord)", msdfScreenPxRangeFnGL1);
      }
      egret.megaShaderController.useSelfProgram(this.shaderName, [this.verTex, this.fragment]);
    };
    SdfShader2.customApply = function() {
      var _this = this;
      if (this.thisFilter === void 0) {
        this.createShader();
        this.uniformObj = {};
        this.thisFilter = egret.megaShaderController.superposeSupport(this.uniformObj, this.shaderName);
        SdfShader2.customApply = function() {
          return _this.thisFilter;
        };
        return this.thisFilter;
      }
      return this.thisFilter;
    };
    SdfShader2.unloadShader = function() {
      egret.megaShaderController.delSelfProgram(this.shaderName);
    };
    SdfShader2.shaderName = "SdfShader";
    SdfShader2.baseSize = 20;
    SdfShader2.calBaseSize = 30;
    SdfShader2.strokeScale = 0.9;
    SdfShader2.strokeOuterEdgeScale = 0.5;
    return SdfShader2;
  })(BaseShader);
  __reflect(SdfShader.prototype, "SdfShader");
  var ShaderConst;
  (function(ShaderConst2) {
    ShaderConst2.shaderIndex = "float shaderIndex";
    ShaderConst2.projectionVector = "vec2 projectionVector";
    ShaderConst2.uTextureSize = "vec2 uTextureSize";
    ShaderConst2.uSampler = "sampler2D uSampler";
    ShaderConst2.uSamplerAlphaMask = "sampler2D uSamplerAlphaMask";
    ShaderConst2.uUseAlphaMask = "float uUseAlphaMask";
    ShaderConst2.iTime = "float iTime";
    ShaderConst2.blur = "vec2 blur";
    ShaderConst2.matrix = "mat4 matrix";
    ShaderConst2.colorAdd = "vec4 colorAdd";
    ShaderConst2.dist = "float dist";
    ShaderConst2.angle = "float angle";
    ShaderConst2.color = "vec3 color";
    ShaderConst2.alpha = "float alpha";
    ShaderConst2.blurX = "float blurX";
    ShaderConst2.blurY = "float blurY";
    ShaderConst2.strength = "float strength";
    ShaderConst2.inner = "float inner";
    ShaderConst2.knockout = "float knockout";
    ShaderConst2.hideObject = "float hideObject";
    ShaderConst2.uSamplerExtra_0 = "sampler2D uSamplerExtra_0";
    ShaderConst2.uSamplerExtra_1 = "sampler2D uSamplerExtra_1";
    ShaderConst2.uSamplerExtra_2 = "sampler2D uSamplerExtra_2";
    ShaderConst2.uSamplerExtra_3 = "sampler2D uSamplerExtra_3";
    ShaderConst2.uSamplerExtra_4 = "sampler2D uSamplerExtra_4";
    ShaderConst2.uSamplerExtra_5 = "sampler2D uSamplerExtra_5";
    ShaderConst2.uSamplerExtra_6 = "sampler2D uSamplerExtra_6";
    ShaderConst2.uSamplerExtra_7 = "sampler2D uSamplerExtra_7";
    ShaderConst2.uSamplerExtra_8 = "sampler2D uSamplerExtra_8";
    ShaderConst2.uSamplerExtra_9 = "sampler2D uSamplerExtra_9";
    ShaderConst2.uSamplerExtra_10 = "sampler2D uSamplerExtra_10";
    ShaderConst2.uSamplerExtra_11 = "sampler2D uSamplerExtra_11";
    ShaderConst2.uSamplerExtra_12 = "sampler2D uSamplerExtra_12";
    ShaderConst2.uSamplerExtra_13 = "sampler2D uSamplerExtra_13";
  })(ShaderConst || (ShaderConst = {}));
  var egret;
  (function(egret2) {
    var RuntimeType;
    (function(RuntimeType2) {
      RuntimeType2.WEB = "web";
      RuntimeType2.NATIVE = "native";
      RuntimeType2.RUNTIME2 = "runtime2";
      RuntimeType2.MYGAME = "mygame";
      RuntimeType2.WXGAME = "wxgame";
      RuntimeType2.BAIDUGAME = "baidugame";
      RuntimeType2.QGAME = "qgame";
      RuntimeType2.OPPOGAME = "oppogame";
      RuntimeType2.QQGAME = "qqgame";
      RuntimeType2.VIVOGAME = "vivogame";
    })(RuntimeType = egret2.RuntimeType || (egret2.RuntimeType = {}));
    var Capabilities = (function() {
      function Capabilities2() {
      }
      Capabilities2.language = "zh-CN";
      Capabilities2.os = "Unknown";
      Capabilities2.runtimeType = egret2.RuntimeType.WEB;
      Capabilities2.engineVersion = "5.2.29";
      Capabilities2.renderMode = "Unknown";
      Capabilities2.boundingClientWidth = 0;
      Capabilities2.boundingClientHeight = 0;
      return Capabilities2;
    })();
    egret2.Capabilities = Capabilities;
    __reflect(Capabilities.prototype, "egret.Capabilities");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Shape = (function(_super) {
      __extends(Shape2, _super);
      function Shape2() {
        var _this = _super.call(this) || this;
        _this.$graphics = new egret2.Graphics();
        _this.$graphics.$setTarget(_this);
        return _this;
      }
      Shape2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          8
          /* GRAPHICS */
        );
      };
      Object.defineProperty(Shape2.prototype, "graphics", {
        /**
         * Specifies the Graphics object belonging to this Shape object, where vector drawing commands can occur.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取 Shape 中的 Graphics 对象。可通过此对象执行矢量绘图命令。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$graphics;
        },
        enumerable: true,
        configurable: true
      });
      Shape2.prototype.$measureContentBounds = function(bounds) {
        this.$graphics.$measureContentBounds(bounds);
      };
      Shape2.prototype.$hitTest = function(stageX, stageY) {
        var target = _super.prototype.$hitTest.call(this, stageX, stageY);
        if (target == this) {
          target = this.$graphics.$hitTest(stageX, stageY);
        }
        return target;
      };
      Shape2.prototype.$onRemoveFromStage = function() {
        _super.prototype.$onRemoveFromStage.call(this);
        if (this.$graphics) {
          this.$graphics.$onRemoveFromStage();
        }
      };
      return Shape2;
    })(egret2.DisplayObject);
    egret2.Shape = Shape;
    __reflect(Shape.prototype, "egret.Shape");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var implMap = {};
    function registerImplementation(interfaceName, instance) {
      implMap[interfaceName] = instance;
    }
    egret2.registerImplementation = registerImplementation;
    function getImplementation(interfaceName) {
      return implMap[interfaceName];
    }
    egret2.getImplementation = getImplementation;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Sprite = (function(_super) {
      __extends(Sprite2, _super);
      function Sprite2() {
        var _this = _super.call(this) || this;
        _this.$graphics = new egret2.Graphics();
        _this.$graphics.$setTarget(_this);
        return _this;
      }
      Sprite2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          9
          /* SPRITE */
        );
      };
      Object.defineProperty(Sprite2.prototype, "graphics", {
        /**
         * Specifies the Graphics object belonging to this Shape object, where vector drawing commands can occur.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取 Shape 中的 Graphics 对象。可通过此对象执行矢量绘图命令。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$graphics;
        },
        enumerable: true,
        configurable: true
      });
      Sprite2.prototype.$hitTest = function(stageX, stageY) {
        if (!this.$visible) {
          return null;
        }
        var m = this.$getInvertedConcatenatedMatrix();
        var localX = m.a * stageX + m.c * stageY + m.tx;
        var localY = m.b * stageX + m.d * stageY + m.ty;
        var rect = this.$scrollRect ? this.$scrollRect : this.$maskRect;
        if (rect && !rect.contains(localX, localY)) {
          return null;
        }
        if (this.$mask && !this.$mask.$hitTest(stageX, stageY)) {
          return null;
        }
        var children = this.$children;
        var found = false;
        var target = null;
        for (var i2 = children.length - 1; i2 >= 0; i2--) {
          var child = children[i2];
          if (child.$maskedObject) {
            continue;
          }
          target = child.$hitTest(stageX, stageY);
          if (target) {
            found = true;
            if (target.$touchEnabled) {
              break;
            } else {
              target = null;
            }
          }
        }
        if (target) {
          if (this.$touchChildren) {
            return target;
          }
          return this;
        }
        if (found) {
          return this;
        }
        target = egret2.DisplayObject.prototype.$hitTest.call(this, stageX, stageY);
        if (target) {
          target = this.$graphics.$hitTest(stageX, stageY);
        }
        return target;
      };
      Sprite2.prototype.$measureContentBounds = function(bounds) {
        this.$graphics.$measureContentBounds(bounds);
      };
      Sprite2.prototype.$onRemoveFromStage = function() {
        _super.prototype.$onRemoveFromStage.call(this);
        if (this.$graphics) {
          this.$graphics.$onRemoveFromStage();
        }
      };
      return Sprite2;
    })(egret2.DisplayObjectContainer);
    egret2.Sprite = Sprite;
    __reflect(Sprite.prototype, "egret.Sprite");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var BitmapFont = (function(_super) {
      __extends(BitmapFont2, _super);
      function BitmapFont2(texture, config) {
        var _this = _super.call(this, texture) || this;
        _this.firstCharHeight = 0;
        if (typeof config == "string") {
          _this.charList = _this.parseConfig(config);
        } else if (config && config.hasOwnProperty("frames")) {
          _this.charList = config.frames;
        } else {
          _this.charList = {};
        }
        return _this;
      }
      BitmapFont2.prototype.getTexture = function(name) {
        var texture = this._textureMap[name];
        if (!texture) {
          var c = this.charList[name];
          if (!c) {
            return null;
          }
          texture = this.createTexture(name, c.x, c.y, c.w, c.h, c.offX, c.offY, c.sourceW, c.sourceH);
          this._textureMap[name] = texture;
        }
        return texture;
      };
      BitmapFont2.prototype.getConfig = function(name, key) {
        if (!this.charList[name]) {
          return 0;
        }
        return this.charList[name][key];
      };
      BitmapFont2.prototype._getFirstCharHeight = function() {
        if (this.firstCharHeight == 0) {
          for (var str in this.charList) {
            var c = this.charList[str];
            if (c) {
              var sourceH = c.sourceH;
              if (sourceH === void 0) {
                var h = c.h;
                if (h === void 0) {
                  h = 0;
                }
                var offY = c.offY;
                if (offY === void 0) {
                  offY = 0;
                }
                sourceH = h + offY;
              }
              if (sourceH <= 0) {
                continue;
              }
              this.firstCharHeight = sourceH;
              break;
            }
          }
        }
        return this.firstCharHeight;
      };
      BitmapFont2.prototype.parseConfig = function(fntText) {
        fntText = fntText.split("\r\n").join("\n");
        var lines = fntText.split("\n");
        var charsCount = this.getConfigByKey(lines[3], "count");
        var chars2 = {};
        for (var i2 = 4; i2 < 4 + charsCount; i2++) {
          var charText = lines[i2];
          var letter = String.fromCharCode(this.getConfigByKey(charText, "id"));
          var c = {};
          chars2[letter] = c;
          c["x"] = this.getConfigByKey(charText, "x");
          c["y"] = this.getConfigByKey(charText, "y");
          c["w"] = this.getConfigByKey(charText, "width");
          c["h"] = this.getConfigByKey(charText, "height");
          c["offX"] = this.getConfigByKey(charText, "xoffset");
          c["offY"] = this.getConfigByKey(charText, "yoffset");
          c["xadvance"] = this.getConfigByKey(charText, "xadvance");
        }
        return chars2;
      };
      BitmapFont2.prototype.getConfigByKey = function(configText, key) {
        var itemConfigTextList = configText.split(" ");
        for (var i2 = 0, length_5 = itemConfigTextList.length; i2 < length_5; i2++) {
          var itemConfigText = itemConfigTextList[i2];
          if (key == itemConfigText.substring(0, key.length)) {
            var value = itemConfigText.substring(key.length + 1);
            return parseInt(value);
          }
        }
        return 0;
      };
      return BitmapFont2;
    })(egret2.SpriteSheet);
    egret2.BitmapFont = BitmapFont;
    __reflect(BitmapFont.prototype, "egret.BitmapFont");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var BitmapText = (function(_super) {
      __extends(BitmapText2, _super);
      function BitmapText2() {
        var _this = _super.call(this) || this;
        _this.$smoothing = egret2.Bitmap.defaultSmoothing;
        _this.$text = "";
        _this.$textFieldWidth = NaN;
        _this.$textLinesChanged = false;
        _this.$textFieldHeight = NaN;
        _this.$font = null;
        _this.$fontStringChanged = false;
        _this.$lineSpacing = 0;
        _this.$letterSpacing = 0;
        _this.$textAlign = egret2.HorizontalAlign.LEFT;
        _this.$verticalAlign = egret2.VerticalAlign.TOP;
        _this.$textWidth = NaN;
        _this.$textHeight = NaN;
        _this.$textOffsetX = 0;
        _this.$textOffsetY = 0;
        _this.$textStartX = 0;
        _this.$textStartY = 0;
        _this.textLines = [];
        _this.$lineHeights = [];
        if (!egret2.nativeRender) {
          _this.$renderNode = new egret2.sys.BitmapNode();
        }
        return _this;
      }
      BitmapText2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          11
          /* BITMAP_TEXT */
        );
      };
      Object.defineProperty(BitmapText2.prototype, "smoothing", {
        /**
         * Whether or not is smoothed when scaled.
         * @default true。
         * @version Egret 3.0
         * @platform Web
         * @language en_US
         */
        /**
         * 控制在缩放时是否进行平滑处理。
         * @default true。
         * @version Egret 3.0
         * @platform Web
         * @language zh_CN
         */
        get: function() {
          return this.$smoothing;
        },
        set: function(value) {
          var self = this;
          if (value == self.$smoothing) {
            return;
          }
          self.$smoothing = value;
          if (!egret2.nativeRender) {
            var p = self.$parent;
            if (p && !p.$cacheDirty) {
              p.$cacheDirty = true;
              p.$cacheDirtyUp();
            }
            var maskedObject = self.$maskedObject;
            if (maskedObject && !maskedObject.$cacheDirty) {
              maskedObject.$cacheDirty = true;
              maskedObject.$cacheDirtyUp();
            }
          }
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(BitmapText2.prototype, "text", {
        /**
         * A string to display in the text field.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 要显示的文本内容
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$text;
        },
        set: function(value) {
          this.$setText(value);
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$setText = function(value) {
        if (value == null) {
          value = "";
        } else {
          value = String(value);
        }
        var self = this;
        if (value == self.$text)
          return false;
        self.$text = value;
        self.$invalidateContentBounds();
        return true;
      };
      BitmapText2.prototype.$getWidth = function() {
        var self = this;
        var w = self.$textFieldWidth;
        return isNaN(w) ? self.$getContentBounds().width : w;
      };
      BitmapText2.prototype.$setWidth = function(value) {
        var self = this;
        if (value < 0 || value == self.$textFieldWidth) {
          return false;
        }
        self.$textFieldWidth = value;
        self.$invalidateContentBounds();
        return true;
      };
      BitmapText2.prototype.$invalidateContentBounds = function() {
        this.$renderDirty = true;
        this.$textLinesChanged = true;
        this.$updateRenderNode();
      };
      BitmapText2.prototype.$getHeight = function() {
        var self = this;
        var h = self.$textFieldHeight;
        return isNaN(h) ? self.$getContentBounds().height : h;
      };
      BitmapText2.prototype.$setHeight = function(value) {
        var self = this;
        if (value < 0 || value == self.$textFieldHeight) {
          return false;
        }
        self.$textFieldHeight = value;
        self.$invalidateContentBounds();
        return true;
      };
      Object.defineProperty(BitmapText2.prototype, "font", {
        /**
         * The name of the font to use, or a comma-separated list of font names, the type of value must be BitmapFont.
         * @default null
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 要使用的字体的名称或用逗号分隔的字体名称列表，类型必须是 BitmapFont。
         * @default null
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$font;
        },
        set: function(value) {
          this.$setFont(value);
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$setFont = function(value) {
        var self = this;
        if (self.$font == value) {
          return false;
        }
        self.$font = value;
        self.$fontStringChanged = true;
        this.$invalidateContentBounds();
        return true;
      };
      Object.defineProperty(BitmapText2.prototype, "lineSpacing", {
        /**
         /**
         * An integer representing the amount of vertical space between lines.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 一个整数，表示行与行之间的垂直间距量
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$lineSpacing;
        },
        set: function(value) {
          this.$setLineSpacing(value);
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$setLineSpacing = function(value) {
        var self = this;
        if (self.$lineSpacing == value)
          return false;
        self.$lineSpacing = value;
        self.$invalidateContentBounds();
        return true;
      };
      Object.defineProperty(BitmapText2.prototype, "letterSpacing", {
        /**
         * An integer representing the amount of distance between characters.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 一个整数，表示字符之间的距离。
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$letterSpacing;
        },
        set: function(value) {
          this.$setLetterSpacing(value);
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$setLetterSpacing = function(value) {
        var self = this;
        if (self.$letterSpacing == value) {
          return false;
        }
        self.$letterSpacing = value;
        self.$invalidateContentBounds();
        return true;
      };
      Object.defineProperty(BitmapText2.prototype, "textAlign", {
        /**
         * Horizontal alignment of text.
         * @default：egret.HorizontalAlign.LEFT
         * @version Egret 2.5.6
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文本的水平对齐方式。
         * @default：egret.HorizontalAlign.LEFT
         * @version Egret 2.5.6
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$textAlign;
        },
        set: function(value) {
          this.$setTextAlign(value);
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$setTextAlign = function(value) {
        var self = this;
        if (self.$textAlign == value) {
          return false;
        }
        self.$textAlign = value;
        self.$invalidateContentBounds();
        return true;
      };
      Object.defineProperty(BitmapText2.prototype, "verticalAlign", {
        /**
         * Vertical alignment of text.
         * @default：egret.VerticalAlign.TOP
         * @version Egret 2.5.6
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文字的垂直对齐方式。
         * @default：egret.VerticalAlign.TOP
         * @version Egret 2.5.6
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$verticalAlign;
        },
        set: function(value) {
          this.$setVerticalAlign(value);
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$setVerticalAlign = function(value) {
        var self = this;
        if (self.$verticalAlign == value) {
          return false;
        }
        self.$verticalAlign = value;
        self.$invalidateContentBounds();
        return true;
      };
      BitmapText2.prototype.$updateRenderNode = function() {
        var self = this;
        var textLines = this.$getTextLines();
        var length = textLines.length;
        if (length == 0) {
          if (egret2.nativeRender && self.$font) {
            self.$nativeDisplayObject.setDataToBitmapNode(self.$nativeDisplayObject.id, self.$font.$texture, []);
            self.$nativeDisplayObject.setWidth(0);
            self.$nativeDisplayObject.setHeight(0);
          }
          return;
        }
        var drawArr = [];
        var textLinesWidth = this.$textLinesWidth;
        var bitmapFont = self.$font;
        var node;
        if (!egret2.nativeRender) {
          node = this.$renderNode;
          if (bitmapFont.$texture) {
            node.image = bitmapFont.$texture.$bitmapData;
          }
          node.smoothing = self.$smoothing;
        }
        var emptyHeight = bitmapFont._getFirstCharHeight();
        var emptyWidth = Math.ceil(emptyHeight * BitmapText2.EMPTY_FACTOR);
        var hasSetHeight = !isNaN(self.$textFieldHeight);
        var textWidth = self.$textWidth;
        var textFieldWidth = self.$textFieldWidth;
        var textFieldHeight = self.$textFieldHeight;
        var align = self.$textAlign;
        var yPos = this.$textOffsetY + this.$textStartY;
        var lineHeights = this.$lineHeights;
        for (var i2 = 0; i2 < length; i2++) {
          var lineHeight = lineHeights[i2];
          if (hasSetHeight && i2 > 0 && yPos + lineHeight > textFieldHeight) {
            break;
          }
          var line = textLines[i2];
          var len = line.length;
          var xPos = this.$textOffsetX;
          if (align != egret2.HorizontalAlign.LEFT) {
            var countWidth = textFieldWidth > textWidth ? textFieldWidth : textWidth;
            if (align == egret2.HorizontalAlign.RIGHT) {
              xPos += countWidth - textLinesWidth[i2];
            } else if (align == egret2.HorizontalAlign.CENTER) {
              xPos += Math.floor((countWidth - textLinesWidth[i2]) / 2);
            }
          }
          for (var j = 0; j < len; j++) {
            var character = line.charAt(j);
            var texture = bitmapFont.getTexture(character);
            if (!texture) {
              if (character == " ") {
                xPos += emptyWidth;
              } else {
                egret2.$warn(1046, character);
              }
              continue;
            }
            var bitmapWidth = texture.$bitmapWidth;
            var bitmapHeight = texture.$bitmapHeight;
            if (egret2.nativeRender) {
              drawArr.push(texture.$bitmapX, texture.$bitmapY, bitmapWidth, bitmapHeight, xPos + texture.$offsetX, yPos + texture.$offsetY, texture.$getScaleBitmapWidth(), texture.$getScaleBitmapHeight(), texture.$sourceWidth, texture.$sourceHeight);
            } else {
              node.imageWidth = texture.$sourceWidth;
              node.imageHeight = texture.$sourceHeight;
              node.drawImage(texture.$bitmapX, texture.$bitmapY, bitmapWidth, bitmapHeight, xPos + texture.$offsetX, yPos + texture.$offsetY, texture.$getScaleBitmapWidth(), texture.$getScaleBitmapHeight());
            }
            xPos += (bitmapFont.getConfig(character, "xadvance") || texture.$getTextureWidth()) + self.$letterSpacing;
          }
          yPos += lineHeight + self.$lineSpacing;
        }
        if (egret2.nativeRender) {
          self.$nativeDisplayObject.setDataToBitmapNode(self.$nativeDisplayObject.id, bitmapFont.$texture, drawArr);
          var bounds = self.$getContentBounds();
          self.$nativeDisplayObject.setWidth(bounds.width);
          self.$nativeDisplayObject.setHeight(bounds.height);
        }
      };
      BitmapText2.prototype.$measureContentBounds = function(bounds) {
        var lines = this.$getTextLines();
        if (lines.length == 0) {
          bounds.setEmpty();
        } else {
          bounds.setTo(this.$textOffsetX + this.$textStartX, this.$textOffsetY + this.$textStartY, this.$textWidth - this.$textOffsetX, this.$textHeight - this.$textOffsetY);
        }
      };
      Object.defineProperty(BitmapText2.prototype, "textWidth", {
        /**
         * Get the BitmapText measured width
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取位图文本测量宽度
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          this.$getTextLines();
          return this.$textWidth;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(BitmapText2.prototype, "textHeight", {
        /**
         * Get Text BitmapText height
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取位图文本测量高度
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          this.$getTextLines();
          return this.$textHeight;
        },
        enumerable: true,
        configurable: true
      });
      BitmapText2.prototype.$getTextLines = function() {
        var self = this;
        if (!self.$textLinesChanged) {
          return self.textLines;
        }
        var textLines = [];
        self.textLines = textLines;
        var textLinesWidth = [];
        self.$textLinesWidth = textLinesWidth;
        self.$textLinesChanged = false;
        var lineHeights = [];
        self.$lineHeights = lineHeights;
        if (!self.$text || !self.$font) {
          self.$textWidth = 0;
          self.$textHeight = 0;
          return textLines;
        }
        var lineSpacing = self.$lineSpacing;
        var letterSpacing = self.$letterSpacing;
        var textWidth = 0;
        var textHeight = 0;
        var textOffsetX = 0;
        var textOffsetY = 0;
        var hasWidthSet = !isNaN(self.$textFieldWidth);
        var textFieldWidth = self.$textFieldWidth;
        var textFieldHeight = self.$textFieldHeight;
        var bitmapFont = self.$font;
        var emptyHeight = bitmapFont._getFirstCharHeight();
        var emptyWidth = Math.ceil(emptyHeight * BitmapText2.EMPTY_FACTOR);
        var text = self.$text;
        var textArr = text.split(/(?:\r\n|\r|\n)/);
        var length = textArr.length;
        var isFirstLine = true;
        var isFirstChar;
        var isLastChar;
        var lineHeight;
        var xPos;
        for (var i2 = 0; i2 < length; i2++) {
          var line = textArr[i2];
          var len = line.length;
          lineHeight = 0;
          xPos = 0;
          isFirstChar = true;
          isLastChar = false;
          for (var j = 0; j < len; j++) {
            if (!isFirstChar) {
              xPos += letterSpacing;
            }
            var character = line.charAt(j);
            var texureWidth = void 0;
            var textureHeight = void 0;
            var offsetX = 0;
            var offsetY = 0;
            var texture = bitmapFont.getTexture(character);
            if (!texture) {
              if (character == " ") {
                texureWidth = emptyWidth;
                textureHeight = emptyHeight;
              } else {
                egret2.$warn(1046, character);
                if (isFirstChar) {
                  isFirstChar = false;
                }
                continue;
              }
            } else {
              texureWidth = texture.$getTextureWidth();
              textureHeight = texture.$getTextureHeight();
              offsetX = texture.$offsetX;
              offsetY = texture.$offsetY;
            }
            if (isFirstChar) {
              isFirstChar = false;
            }
            if (isFirstLine) {
              isFirstLine = false;
            }
            if (hasWidthSet && j > 0 && xPos + texureWidth > textFieldWidth) {
              if (!setLineData(line.substring(0, j)))
                break;
              line = line.substring(j);
              len = line.length;
              j = 0;
              if (j == len - 1) {
                xPos = texureWidth;
              } else {
                xPos = bitmapFont.getConfig(character, "xadvance") || texureWidth;
              }
              lineHeight = textureHeight;
              continue;
            }
            if (j == len - 1) {
              xPos += texureWidth;
            } else {
              xPos += bitmapFont.getConfig(character, "xadvance") || texureWidth;
            }
            lineHeight = Math.max(textureHeight, lineHeight);
          }
          if (textFieldHeight && i2 > 0 && textHeight > textFieldHeight) {
            break;
          }
          isLastChar = true;
          if (!setLineData(line))
            break;
        }
        function setLineData(str) {
          if (textFieldHeight && textLines.length > 0 && textHeight > textFieldHeight) {
            return false;
          }
          textHeight += lineHeight + lineSpacing;
          if (!isFirstChar && !isLastChar) {
            xPos -= letterSpacing;
          }
          textLines.push(str);
          lineHeights.push(lineHeight);
          textLinesWidth.push(xPos);
          textWidth = Math.max(xPos, textWidth);
          return true;
        }
        textHeight -= lineSpacing;
        self.$textWidth = textWidth;
        self.$textHeight = textHeight;
        this.$textOffsetX = textOffsetX;
        this.$textOffsetY = textOffsetY;
        this.$textStartX = 0;
        this.$textStartY = 0;
        var alignType;
        if (textFieldWidth > textWidth) {
          alignType = self.$textAlign;
          if (alignType == egret2.HorizontalAlign.RIGHT) {
            this.$textStartX = textFieldWidth - textWidth;
          } else if (alignType == egret2.HorizontalAlign.CENTER) {
            this.$textStartX = Math.floor((textFieldWidth - textWidth) / 2);
          }
        }
        if (textFieldHeight > textHeight) {
          alignType = self.$verticalAlign;
          if (alignType == egret2.VerticalAlign.BOTTOM) {
            this.$textStartY = textFieldHeight - textHeight;
          } else if (alignType == egret2.VerticalAlign.MIDDLE) {
            this.$textStartY = Math.floor((textFieldHeight - textHeight) / 2);
          }
        }
        return textLines;
      };
      BitmapText2.EMPTY_FACTOR = 0.33;
      return BitmapText2;
    })(egret2.DisplayObject);
    egret2.BitmapText = BitmapText;
    __reflect(BitmapText.prototype, "egret.BitmapText");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var HorizontalAlign = (function() {
      function HorizontalAlign2() {
      }
      HorizontalAlign2.LEFT = "left";
      HorizontalAlign2.RIGHT = "right";
      HorizontalAlign2.CENTER = "center";
      HorizontalAlign2.JUSTIFY = "justify";
      HorizontalAlign2.CONTENT_JUSTIFY = "contentJustify";
      return HorizontalAlign2;
    })();
    egret2.HorizontalAlign = HorizontalAlign;
    __reflect(HorizontalAlign.prototype, "egret.HorizontalAlign");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var HtmlTextParser = (function() {
      function HtmlTextParser2() {
        this.replaceArr = [];
        this.resutlArr = [];
        this.initReplaceArr();
      }
      HtmlTextParser2.prototype.initReplaceArr = function() {
        this.replaceArr = [];
        this.replaceArr.push([/&lt;/g, "<"]);
        this.replaceArr.push([/&gt;/g, ">"]);
        this.replaceArr.push([/&amp;/g, "&"]);
        this.replaceArr.push([/&quot;/g, '"']);
        this.replaceArr.push([/&apos;/g, "'"]);
      };
      HtmlTextParser2.prototype.replaceSpecial = function(value) {
        for (var i2 = 0; i2 < this.replaceArr.length; i2++) {
          var k = this.replaceArr[i2][0];
          var v = this.replaceArr[i2][1];
          value = value.replace(k, v);
        }
        return value;
      };
      HtmlTextParser2.prototype.parse = function(htmltext) {
        this.stackArray = [];
        this.resutlArr = [];
        var firstIdx = 0;
        var length = htmltext.length;
        while (firstIdx < length) {
          var starIdx = htmltext.indexOf("<", firstIdx);
          if (starIdx < 0) {
            this.addToResultArr(htmltext.substring(firstIdx));
            firstIdx = length;
          } else {
            this.addToResultArr(htmltext.substring(firstIdx, starIdx));
            var fontEnd = htmltext.indexOf(">", starIdx);
            if (fontEnd == -1) {
              egret2.$error(1038);
              fontEnd = starIdx;
            } else if (htmltext.charAt(starIdx + 1) == "/") {
              this.stackArray.pop();
            } else {
              this.addToArray(htmltext.substring(starIdx + 1, fontEnd));
            }
            firstIdx = fontEnd + 1;
          }
        }
        return this.resutlArr;
      };
      HtmlTextParser2.prototype.parser = function(htmltext) {
        return this.parse(htmltext);
      };
      HtmlTextParser2.prototype.addToResultArr = function(value) {
        if (value == "") {
          return;
        }
        value = this.replaceSpecial(value);
        if (this.stackArray.length > 0) {
          this.resutlArr.push({ text: value, style: this.stackArray[this.stackArray.length - 1] });
        } else {
          this.resutlArr.push({ text: value });
        }
      };
      HtmlTextParser2.prototype.changeStringToObject = function(str) {
        str = str.trim();
        var info = {};
        var header = [];
        if (str.charAt(0) == "i" || str.charAt(0) == "b" || str.charAt(0) == "u") {
          this.addProperty(info, str, "true");
        } else if (header = str.match(/^(font|a)\s/)) {
          str = str.substring(header[0].length).trim();
          var next = 0;
          var titles = void 0;
          while (titles = str.match(this.getHeadReg())) {
            var title = titles[0];
            var value = "";
            str = str.substring(title.length).trim();
            if (str.charAt(0) == '"') {
              next = str.indexOf('"', 1);
              value = str.substring(1, next);
              next += 1;
            } else if (str.charAt(0) == "'") {
              next = str.indexOf("'", 1);
              value = str.substring(1, next);
              next += 1;
            } else {
              value = str.match(/(\S)+/)[0];
              next = value.length;
            }
            this.addProperty(info, title.substring(0, title.length - 1).trim(), value.trim());
            str = str.substring(next).trim();
          }
        }
        return info;
      };
      HtmlTextParser2.prototype.getHeadReg = function() {
        return /^(color|textcolor|strokecolor|stroke|b|bold|i|italic|u|delete|size|fontfamily|href|target)(\s)*=/;
      };
      HtmlTextParser2.prototype.addProperty = function(info, head, value) {
        switch (head.toLowerCase()) {
          case "color":
          case "textcolor":
            value = value.replace(/#/, "0x");
            info.textColor = parseInt(value);
            break;
          case "strokecolor":
            value = value.replace(/#/, "0x");
            info.strokeColor = parseInt(value);
            break;
          case "stroke":
            info.stroke = parseInt(value);
            break;
          case "b":
          case "bold":
            info.bold = value == "true";
            break;
          case "u":
            info.underline = value == "true";
            break;
          case "delete":
            info.delete = value == "true";
            break;
          case "i":
          case "italic":
            info.italic = value == "true";
            break;
          case "size":
            info.size = parseInt(value);
            break;
          case "fontfamily":
            info.fontFamily = value;
            break;
          case "href":
            info.href = this.replaceSpecial(value);
            break;
          case "target":
            info.target = this.replaceSpecial(value);
            break;
        }
      };
      HtmlTextParser2.prototype.addToArray = function(infoStr) {
        var info = this.changeStringToObject(infoStr);
        if (this.stackArray.length == 0) {
          this.stackArray.push(info);
        } else {
          var lastInfo = this.stackArray[this.stackArray.length - 1];
          for (var key in lastInfo) {
            if (info[key] == null) {
              info[key] = lastInfo[key];
            }
          }
          this.stackArray.push(info);
        }
      };
      return HtmlTextParser2;
    })();
    egret2.HtmlTextParser = HtmlTextParser;
    __reflect(HtmlTextParser.prototype, "egret.HtmlTextParser");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var InputController = (function(_super) {
      __extends(InputController2, _super);
      function InputController2() {
        var _this = _super.call(this) || this;
        _this.stageTextAdded = false;
        _this._text = null;
        _this._isFocus = false;
        return _this;
      }
      InputController2.prototype.init = function(text) {
        this._text = text;
        this.stageText = new egret2.StageText();
        this.stageText.$setTextField(this._text);
      };
      InputController2.prototype._addStageText = function() {
        if (this.stageTextAdded) {
          return;
        }
        if (!this._text.$inputEnabled) {
          this._text.$touchEnabled = true;
        }
        this.tempStage = this._text.stage;
        this.stageText.$addToStage();
        this.stageText.addEventListener("updateText", this.updateTextHandler, this);
        this._text.addEventListener(egret2.TouchEvent.TOUCH_BEGIN, this.onMouseDownHandler, this);
        this.stageText.addEventListener("blur", this.blurHandler, this);
        this.stageText.addEventListener("focus", this.focusHandler, this);
        this.stageTextAdded = true;
      };
      InputController2.prototype._removeStageText = function() {
        if (!this.stageTextAdded) {
          return;
        }
        if (!this._text.$inputEnabled) {
          this._text.$touchEnabled = false;
        }
        this.stageText.$removeFromStage();
        this.stageText.removeEventListener("updateText", this.updateTextHandler, this);
        this._text.removeEventListener(egret2.TouchEvent.TOUCH_BEGIN, this.onMouseDownHandler, this);
        this.tempStage.removeEventListener(egret2.TouchEvent.TOUCH_BEGIN, this.onStageDownHandler, this);
        this.stageText.removeEventListener("blur", this.blurHandler, this);
        this.stageText.removeEventListener("focus", this.focusHandler, this);
        this.stageTextAdded = false;
      };
      InputController2.prototype._getText = function() {
        return this.stageText.$getText();
      };
      InputController2.prototype._setText = function(value) {
        this.stageText.$setText(value);
      };
      InputController2.prototype._setColor = function(value) {
        this.stageText.$setColor(value);
      };
      InputController2.prototype.focusHandler = function(event) {
        if (!this._isFocus) {
          this._isFocus = true;
          if (!event["showing"]) {
            this._text.$setIsTyping(true);
          }
          this._text.dispatchEvent(new egret2.FocusEvent(egret2.FocusEvent.FOCUS_IN, true));
        }
      };
      InputController2.prototype.blurHandler = function(event) {
        if (this._isFocus) {
          this._isFocus = false;
          this.tempStage.removeEventListener(egret2.TouchEvent.TOUCH_BEGIN, this.onStageDownHandler, this);
          this._text.$setIsTyping(false);
          this.stageText.$onBlur();
          this._text.dispatchEvent(new egret2.FocusEvent(egret2.FocusEvent.FOCUS_OUT, true));
        }
      };
      InputController2.prototype.onMouseDownHandler = function(event) {
        this.$onFocus();
      };
      InputController2.prototype.$onFocus = function() {
        var _this = this;
        var self = this;
        if (!this._text.visible) {
          return;
        }
        if (this._isFocus) {
          return;
        }
        this.tempStage.removeEventListener(egret2.TouchEvent.TOUCH_BEGIN, this.onStageDownHandler, this);
        egret2.callLater(function() {
          _this.tempStage.addEventListener(egret2.TouchEvent.TOUCH_BEGIN, _this.onStageDownHandler, _this);
        }, this);
        if (egret2.nativeRender) {
          this.stageText.$setText(this._text.$TextField[
            13
            /* text */
          ]);
        }
        this.stageText.$show();
      };
      InputController2.prototype.onStageDownHandler = function(event) {
        if (event.$target != this._text) {
          this.stageText.$hide();
        }
      };
      InputController2.prototype.updateTextHandler = function(event) {
        var values = this._text.$TextField;
        var textValue = this.stageText.$getText();
        var isChanged = false;
        var reg;
        var result;
        if (values[
          35
          /* restrictAnd */
        ] != null) {
          reg = new RegExp("[" + values[
            35
            /* restrictAnd */
          ] + "]", "g");
          result = textValue.match(reg);
          if (result) {
            textValue = result.join("");
          } else {
            textValue = "";
          }
          isChanged = true;
        }
        if (values[
          36
          /* restrictNot */
        ] != null) {
          reg = new RegExp("[^" + values[
            36
            /* restrictNot */
          ] + "]", "g");
          result = textValue.match(reg);
          if (result) {
            textValue = result.join("");
          } else {
            textValue = "";
          }
          isChanged = true;
        }
        if (isChanged && this.stageText.$getText() != textValue) {
          this.stageText.$setText(textValue);
        }
        this.resetText();
        this._text.dispatchEvent(new egret2.Event(egret2.Event.CHANGE, true));
      };
      InputController2.prototype.resetText = function() {
        this._text.$setBaseText(this.stageText.$getText());
      };
      InputController2.prototype._hideInput = function() {
        this.stageText.$removeFromStage();
      };
      InputController2.prototype.updateInput = function() {
        if (!this._text.$visible && this.stageText) {
          this._hideInput();
        }
      };
      InputController2.prototype._updateProperties = function() {
        if (this._isFocus) {
          this.stageText.$resetStageText();
          this.updateInput();
          return;
        }
        this.stageText.$setText(this._text.$TextField[
          13
          /* text */
        ]);
        this.stageText.$resetStageText();
        this.updateInput();
      };
      return InputController2;
    })(egret2.HashObject);
    egret2.InputController = InputController;
    __reflect(InputController.prototype, "egret.InputController");
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var SplitRegex = new RegExp("(?=[\\u00BF-\\u1FFF\\u2C00-\\uD7FF]|\\b|\\s)(?![\u3002\uFF0C\uFF01\u3001\u300B\u2026\uFF09)}\u201D\u3011\\.\\,\\!\\?\\]\\:])");
    function measureTextWidth(text, values, style) {
      style = style || {};
      var italic = style.italic == null ? values[
        16
        /* italic */
      ] : style.italic;
      var bold = style.bold == null ? values[
        15
        /* bold */
      ] : style.bold;
      var size = style.size == null ? values[
        0
        /* fontSize */
      ] : style.size;
      var fontFamily = style.fontFamily || values[
        8
        /* fontFamily */
      ] || TextField.default_fontFamily;
      return egret2.sys.measureText(text, fontFamily, size, bold, italic);
    }
    var TextField = (function(_super) {
      __extends(TextField2, _super);
      function TextField2() {
        var _this = _super.call(this) || this;
        _this.$defaultSdfPending = false;
        _this.filterCache = [];
        _this.$inputEnabled = false;
        _this.inputUtils = null;
        _this.$graphicsNode = null;
        _this.$graphicsNodeFront = null;
        _this.isFlow = false;
        _this.textArr = [];
        _this.linesArr = [];
        _this.$isTyping = false;
        var textNode = new egret2.sys.TextNode();
        textNode.fontFamily = TextField2.default_fontFamily;
        _this.textNode = textNode;
        _this.$renderNode = textNode;
        _this.$TextField = {
          0: TextField2.default_size,
          1: 0,
          2: TextField2.default_textColor,
          3: NaN,
          4: NaN,
          5: 0,
          6: 0,
          7: 0,
          8: TextField2.default_fontFamily,
          9: "left",
          10: "top",
          11: "#ffffff",
          12: "",
          13: "",
          14: [],
          15: false,
          16: false,
          17: true,
          18: false,
          19: false,
          20: false,
          21: 0,
          22: 0,
          23: 0,
          24: egret2.TextFieldType.DYNAMIC,
          25: 0,
          26: "#000000",
          27: 0,
          28: -1,
          29: 0,
          30: false,
          31: false,
          32: 0,
          33: false,
          34: 16777215,
          35: null,
          36: null,
          37: egret2.TextFieldInputType.TEXT,
          38: false,
          39: false,
          40: void 0
        };
        if (TextField2.default_sdfEnabled) {
          _this.$defaultSdfPending = true;
        }
        return _this;
      }
      Object.defineProperty(TextField2, "default_sdfEnabled", {
        /**
         * default sdfEnabled for new TextField / Label instances.
         * Changing this walks the stage tree and applies $setSdfEnabled.
         * @default false
         * @version Egret x.x.x
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 新建 TextField / Label 时默认是否启用 SDF。
         * 修改后会遍历舞台树并通过 $setSdfEnabled 刷新已有 TextField。
         * @default false
         * @version Egret x.x.x
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return TextField2._default_sdfEnabled;
        },
        set: function(value) {
          value = !!value;
          if (TextField2._default_sdfEnabled === value) {
            return;
          }
          TextField2._default_sdfEnabled = value;
          TextField2.$applyDefaultSdfEnabledToStage();
        },
        enumerable: true,
        configurable: true
      });
      TextField2.$applyDefaultSdfEnabledToStage = function() {
        var stage = egret2.lifecycle.stage;
        if (stage) {
          TextField2.$applyDefaultSdfEnabledToNode(stage);
        }
      };
      TextField2.$applyDefaultSdfEnabledToNode = function(node) {
        if (node instanceof TextField2) {
          node.$setSdfEnabled(TextField2._default_sdfEnabled);
          return;
        }
        if (node instanceof egret2.DisplayObjectContainer) {
          var container = node;
          for (var i2 = 0, n = container.numChildren; i2 < n; i2++) {
            TextField2.$applyDefaultSdfEnabledToNode(container.getChildAt(i2));
          }
        }
      };
      Object.defineProperty(TextField2.prototype, "filters", {
        get: function() {
          if (this.filterCache && this.filterCache.length === 0) {
            return void 0;
          }
          return this.filterCache;
        },
        set: function(value) {
          this.SetFilters(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.UpdateSdfFilter = function() {
        this.UpdateSdfFilterCache();
        var self = this;
        self.$updateRenderMode();
        this.$invalidateTextField();
      };
      TextField2.prototype.SetFilters = function(value) {
        var self = this;
        if (value && value.length) {
          value = value.concat();
        }
        self.$filters = value;
        this.$setCompositeEffects(value);
        this.UpdateSdfFilter();
      };
      TextField2.prototype.UpdateSdfFilterCache = function() {
        var begin = 0;
        if (this.sdfEnabled && (!this.$filters || this.$filters.length === 0)) {
          var sdfFilter = SdfShader.customApply();
          if (sdfFilter) {
            this.filterCache[0] = sdfFilter;
            begin = 1;
          }
        }
        if (this.$filters) {
          for (var i2 = 0; i2 < this.$filters.length; ++i2) {
            this.filterCache[begin + i2] = this.$filters[i2];
          }
          this.filterCache.length = begin + this.$filters.length;
        } else {
          this.filterCache.length = begin;
        }
      };
      TextField2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          7
          /* TEXT */
        );
      };
      TextField2.prototype.isInput = function() {
        return this.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT;
      };
      TextField2.prototype.$setTouchEnabled = function(value) {
        _super.prototype.$setTouchEnabled.call(this, value);
        if (this.isInput()) {
          this.$inputEnabled = true;
        }
      };
      Object.defineProperty(TextField2.prototype, "sdfEnabled", {
        /**
         * Indicates whether the text is rendered using SDF (Signed Distance Field) technique.
         * If true, text will be rendered using SDF which can improve text quality at different scales.
         * If false, text will be rendered using the standard rendering.
         * @default false
         * @version Egret x.x.x
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 表示文本是否使用SDF（有向距离场）技术渲染。
         * 如果为 true，则文本将使用SDF渲染，这可以提高不同缩放比例下的文本质量。
         * 如果为 false，则使用标准渲染。
         * @default false
         * @version Egret x.x.x
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            39
            /* sdfEnabled */
          ];
        },
        set: function(value) {
          this.$setSdfEnabled(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setSdfEnabled = function(value) {
        this.$defaultSdfPending = false;
        var values = this.$TextField;
        if (values[
          39
          /* sdfEnabled */
        ] == value) {
          return false;
        }
        if (!value) {
          values[
            39
            /* sdfEnabled */
          ] = false;
          values[
            40
            /* sdfData */
          ] = void 0;
          this.UpdateSdfFilter();
          return true;
        }
        if (this.isFlow && !this.$isTextFlowSdfCapable()) {
          values[
            39
            /* sdfEnabled */
          ] = false;
          values[
            40
            /* sdfData */
          ] = void 0;
          this.UpdateSdfFilter();
          return false;
        }
        var sdfData = egret2.WebGLUtils.GetSdfDataByFontFamily(this.fontFamily);
        if (sdfData === void 0) {
          return false;
        }
        if (!this.$isSdfEligible(sdfData)) {
          values[
            39
            /* sdfEnabled */
          ] = false;
          values[
            40
            /* sdfData */
          ] = void 0;
          this.UpdateSdfFilter();
          return false;
        }
        values[
          39
          /* sdfEnabled */
        ] = true;
        values[
          40
          /* sdfData */
        ] = sdfData;
        this.UpdateSdfFilter();
        return true;
      };
      TextField2.prototype.$getMinFontSizeForStroke = function(stroke) {
        if (stroke <= 0) {
          return 10;
        }
        if (stroke < 1) {
          return 10 + stroke;
        }
        if (stroke < 2) {
          return 11 + (stroke - 1) * 5;
        }
        return 16;
      };
      TextField2.prototype.$collectTextForSdfCheck = function() {
        var values = this.$TextField;
        if (this.isFlow && this.textArr && this.textArr.length) {
          var text = "";
          for (var i2 = 0; i2 < this.textArr.length; i2++) {
            var element = this.textArr[i2];
            if (element && element.text) {
              text += element.text;
            }
          }
          return text;
        }
        return values[
          13
          /* text */
        ] || "";
      };
      TextField2.prototype.$isSdfStyleEligible = function(size, stroke) {
        if (size < 10 || size > 50) {
          return false;
        }
        if (stroke < 0 || stroke > 2) {
          return false;
        }
        if (size < this.$getMinFontSizeForStroke(stroke)) {
          return false;
        }
        return true;
      };
      TextField2.prototype.$isTextFlowSdfCapable = function() {
        if (!this.isFlow || !this.textArr || this.textArr.length === 0) {
          return true;
        }
        var values = this.$TextField;
        var flowFontFamily = null;
        for (var i2 = 0; i2 < this.textArr.length; i2++) {
          var style = this.textArr[i2] && this.textArr[i2].style;
          if (!style)
            continue;
          if (style.italic) {
            return false;
          }
          var segSize = style.size !== void 0 ? style.size : values[
            0
            /* fontSize */
          ];
          var segStroke = style.stroke !== void 0 ? style.stroke : values[
            27
            /* stroke */
          ];
          var segBold = style.bold != null ? style.bold : values[
            15
            /* bold */
          ];
          if (segBold || !this.$isSdfStyleEligible(segSize, segStroke)) {
            return false;
          }
          var ff = style.fontFamily;
          if (ff) {
            if (!flowFontFamily) {
              flowFontFamily = ff;
            } else if (ff !== flowFontFamily) {
              return false;
            }
          }
          if (ff && !egret2.WebGLUtils.GetSdfDataByFontFamily(ff)) {
            return false;
          }
        }
        if (flowFontFamily) {
          var ffList = (this.fontFamily || "").split(",").map(function(s) {
            return s.trim();
          }).filter(function(s) {
            return !!s;
          });
          if (ffList.indexOf(flowFontFamily) < 0) {
            return false;
          }
        }
        return true;
      };
      TextField2.prototype.$isTextInSdfCharset = function(sdfData) {
        var text = this.$collectTextForSdfCheck();
        var sdf = sdfData.charToTexture;
        for (var i2 = 0; i2 < text.length; i2++) {
          var char = text.charAt(i2);
          if (char === "\r" || char === "\n") {
            continue;
          }
          if (sdf[char.charCodeAt(0)] === void 0) {
            return false;
          }
        }
        return true;
      };
      TextField2.prototype.$isSdfEligible = function(sdfData) {
        if (!egret2.WebGLUtils.globalSdfEnabled) {
          return false;
        }
        var data = sdfData;
        if (data === void 0) {
          data = egret2.WebGLUtils.GetSdfDataByFontFamily(this.fontFamily);
        }
        if (data === void 0) {
          return false;
        }
        var values = this.$TextField;
        if (values[
          15
          /* bold */
        ] || values[
          16
          /* italic */
        ] || values[
          33
          /* background */
        ]) {
          return false;
        }
        var size = values[
          0
          /* fontSize */
        ];
        var stroke = values[
          27
          /* stroke */
        ];
        if (!this.$isSdfStyleEligible(size, stroke)) {
          return false;
        }
        return this.$isTextInSdfCharset(data);
      };
      TextField2.prototype.refreshSdfEligibility = function() {
        var values = this.$TextField;
        if (!values[
          39
          /* sdfEnabled */
        ]) {
          return;
        }
        var sdfData = egret2.WebGLUtils.GetSdfDataByFontFamily(this.fontFamily);
        if (sdfData !== void 0 && this.$isSdfEligible(sdfData)) {
          values[
            40
            /* sdfData */
          ] = sdfData;
          this.$invalidateTextField();
          return;
        }
        values[
          39
          /* sdfEnabled */
        ] = false;
        values[
          40
          /* sdfData */
        ] = void 0;
        this.UpdateSdfFilter();
        this.$invalidateTextField();
      };
      TextField2.prototype.refreshSdfStateForFontFamily = function() {
        this.refreshSdfEligibility();
      };
      Object.defineProperty(TextField2.prototype, "fontFamily", {
        /**
         * The name of the font to use, or a comma-separated list of font names.
         * @default "Arial"
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 要使用的字体的名称或用逗号分隔的字体名称列表。
         * @default "Arial"
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            8
            /* fontFamily */
          ];
        },
        set: function(value) {
          this.$setFontFamily(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setFontFamily = function(value) {
        var values = this.$TextField;
        if (values[
          8
          /* fontFamily */
        ] == value) {
          return false;
        }
        values[
          8
          /* fontFamily */
        ] = value;
        this.invalidateFontString();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setFontFamily(value);
        }
        this.refreshSdfStateForFontFamily();
        return true;
      };
      Object.defineProperty(TextField2.prototype, "size", {
        /**
         * The size in pixels of text
         * @default 30
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文本的字号大小。
         * @default 30
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            0
            /* fontSize */
          ];
        },
        set: function(value) {
          this.$setSize(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setSize = function(value) {
        var values = this.$TextField;
        if (values[
          0
          /* fontSize */
        ] == value) {
          return false;
        }
        values[
          0
          /* fontSize */
        ] = value;
        this.invalidateFontString();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setFontSize(value);
        }
        this.refreshSdfEligibility();
        return true;
      };
      Object.defineProperty(TextField2.prototype, "bold", {
        /**
         * Specifies whether the text is boldface.
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 是否显示为粗体。
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            15
            /* bold */
          ];
        },
        set: function(value) {
          this.$setBold(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setBold = function(value) {
        var values = this.$TextField;
        if (value == values[
          15
          /* bold */
        ]) {
          return false;
        }
        values[
          15
          /* bold */
        ] = value;
        this.invalidateFontString();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setBold(value);
        }
        this.refreshSdfEligibility();
        return true;
      };
      Object.defineProperty(TextField2.prototype, "italic", {
        /**
         * Determines whether the text is italic font.
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 是否显示为斜体。
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            16
            /* italic */
          ];
        },
        set: function(value) {
          this.$setItalic(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setItalic = function(value) {
        var values = this.$TextField;
        if (value == values[
          16
          /* italic */
        ]) {
          return false;
        }
        values[
          16
          /* italic */
        ] = value;
        this.invalidateFontString();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setItalic(value);
        }
        this.refreshSdfEligibility();
        return true;
      };
      TextField2.prototype.invalidateFontString = function() {
        this.$TextField[
          17
          /* fontStringChanged */
        ] = true;
        this.$invalidateTextField();
      };
      Object.defineProperty(TextField2.prototype, "textAlign", {
        /**
         * Horizontal alignment of text.
         * @default：egret.HorizontalAlign.LEFT
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文本的水平对齐方式。
         * @default：egret.HorizontalAlign.LEFT
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            9
            /* textAlign */
          ];
        },
        set: function(value) {
          this.$setTextAlign(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setTextAlign = function(value) {
        var values = this.$TextField;
        if (values[
          9
          /* textAlign */
        ] == value) {
          return false;
        }
        values[
          9
          /* textAlign */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setTextAlign(value);
        }
        return true;
      };
      Object.defineProperty(TextField2.prototype, "verticalAlign", {
        /**
         * Vertical alignment of text.
         * @default：egret.VerticalAlign.TOP
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文字的垂直对齐方式。
         * @default：egret.VerticalAlign.TOP
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            10
            /* verticalAlign */
          ];
        },
        set: function(value) {
          this.$setVerticalAlign(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setVerticalAlign = function(value) {
        var values = this.$TextField;
        if (values[
          10
          /* verticalAlign */
        ] == value) {
          return false;
        }
        values[
          10
          /* verticalAlign */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setVerticalAlign(value);
        }
        return true;
      };
      Object.defineProperty(TextField2.prototype, "lineSpacing", {
        /**
         * An integer representing the amount of vertical space between lines.
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 一个整数，表示行与行之间的垂直间距量
         * @default 0
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            1
            /* lineSpacing */
          ];
        },
        set: function(value) {
          this.$setLineSpacing(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setLineSpacing = function(value) {
        var values = this.$TextField;
        if (values[
          1
          /* lineSpacing */
        ] == value) {
          return false;
        }
        values[
          1
          /* lineSpacing */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setLineSpacing(value);
        }
        return true;
      };
      Object.defineProperty(TextField2.prototype, "textColor", {
        /**
         * Color of the text.
         * @default 0x000000
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文本颜色
         * @default 0x000000
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            2
            /* textColor */
          ];
        },
        set: function(value) {
          this.$setTextColor(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setTextColor = function(value) {
        var values = this.$TextField;
        if (values[
          2
          /* textColor */
        ] == value) {
          return false;
        }
        values[
          2
          /* textColor */
        ] = value;
        if (this.inputUtils) {
          this.inputUtils._setColor(this.$TextField[
            2
            /* textColor */
          ]);
        }
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setTextColor(value);
        }
        return true;
      };
      Object.defineProperty(TextField2.prototype, "wordWrap", {
        /**
         * A Boolean value that indicates whether the text field word wrap. If the value is true, then the text field by word wrap;
         * if the value is false, the text field by newline characters.
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 一个布尔值，表示文本字段是否按单词换行。如果值为 true，则该文本字段按单词换行；
         * 如果值为 false，则该文本字段按字符换行。
         * @default false
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            19
            /* wordWrap */
          ];
        },
        set: function(value) {
          this.$setWordWrap(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setWordWrap = function(value) {
        var values = this.$TextField;
        if (value == values[
          19
          /* wordWrap */
        ]) {
          return;
        }
        if (values[
          20
          /* displayAsPassword */
        ]) {
          return;
        }
        values[
          19
          /* wordWrap */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setWordWrap(value);
        }
      };
      Object.defineProperty(TextField2.prototype, "type", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            24
            /* type */
          ];
        },
        /**
         * Type of the text field.
         * Any one of the following TextFieldType constants: TextFieldType.DYNAMIC (specifies the dynamic text field that users can not edit), or TextFieldType.INPUT (specifies the dynamic text field that users can edit).
         * @default egret.TextFieldType.DYNAMIC
         * @language en_US
         */
        /**
         * 文本字段的类型。
         * 以下 TextFieldType 常量中的任一个：TextFieldType.DYNAMIC（指定用户无法编辑的动态文本字段），或 TextFieldType.INPUT（指定用户可以编辑的输入文本字段）。
         * @default egret.TextFieldType.DYNAMIC
         * @language zh_CN
         */
        set: function(value) {
          this.$setType(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setType = function(value) {
        var values = this.$TextField;
        if (values[
          24
          /* type */
        ] != value) {
          values[
            24
            /* type */
          ] = value;
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setType(value);
          }
          if (value == egret2.TextFieldType.INPUT) {
            if (isNaN(values[
              3
              /* textFieldWidth */
            ])) {
              this.$setWidth(100);
            }
            if (isNaN(values[
              4
              /* textFieldHeight */
            ])) {
              this.$setHeight(30);
            }
            this.$setTouchEnabled(true);
            if (this.inputUtils == null) {
              this.inputUtils = new egret2.InputController();
            }
            this.inputUtils.init(this);
            this.$invalidateTextField();
            if (this.$stage) {
              this.inputUtils._addStageText();
            }
          } else {
            if (this.inputUtils) {
              this.inputUtils._removeStageText();
              this.inputUtils = null;
            }
            this.$setTouchEnabled(false);
          }
          return true;
        }
        return false;
      };
      Object.defineProperty(TextField2.prototype, "inputType", {
        /**
         * @version Egret 3.1.2
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            37
            /* inputType */
          ];
        },
        /**
         * Pop-up keyboard type.
         * Any of a TextFieldInputType constants.
         * @language en_US
         */
        /**
         * 弹出键盘的类型。
         * TextFieldInputType 常量中的任一个。
         * @language zh_CN
         */
        set: function(value) {
          if (this.$TextField[
            37
            /* inputType */
          ] == value) {
            return;
          }
          this.$TextField[
            37
            /* inputType */
          ] = value;
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setInputType(value);
          }
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "text", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$getText();
        },
        /**
         * Serve as a string of the current text field in the text
         * @language en_US
         */
        /**
         * 作为文本字段中当前文本的字符串
         * @language zh_CN
         */
        set: function(value) {
          this.$setText(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$getText = function() {
        if (this.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT) {
          return this.inputUtils._getText();
        }
        return this.$TextField[
          13
          /* text */
        ];
      };
      TextField2.prototype.$setBaseText = function(value) {
        if (value == null) {
          value = "";
        } else {
          value = value.toString();
        }
        this.isFlow = false;
        var values = this.$TextField;
        if (values[
          13
          /* text */
        ] != value) {
          this.$invalidateTextField();
          values[
            13
            /* text */
          ] = value;
          var text = "";
          if (values[
            20
            /* displayAsPassword */
          ]) {
            text = this.changeToPassText(value);
          } else {
            text = value;
          }
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setText(text);
          }
          this.setMiddleStyle([{ text }]);
          this.refreshSdfEligibility();
          return true;
        }
        return false;
      };
      TextField2.prototype.$setText = function(value) {
        if (value == null) {
          value = "";
        }
        var result = this.$setBaseText(value);
        if (this.inputUtils) {
          this.inputUtils._setText(this.$TextField[
            13
            /* text */
          ]);
        }
        return result;
      };
      Object.defineProperty(TextField2.prototype, "displayAsPassword", {
        /**
         * Specify whether the text field is a password text field.
         * If the value of this property is true, the text field is treated as a password text field and hides the input characters using asterisks instead of the actual characters. If false, the text field is not treated as a password text field.
         * @default false
         * @language en_US
         */
        /**
         * 指定文本字段是否是密码文本字段。
         * 如果此属性的值为 true，则文本字段被视为密码文本字段，并使用星号而不是实际字符来隐藏输入的字符。如果为 false，则不会将文本字段视为密码文本字段。
         * @default false
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            20
            /* displayAsPassword */
          ];
        },
        set: function(value) {
          this.$setDisplayAsPassword(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setDisplayAsPassword = function(value) {
        var values = this.$TextField;
        if (values[
          20
          /* displayAsPassword */
        ] != value) {
          values[
            20
            /* displayAsPassword */
          ] = value;
          this.$invalidateTextField();
          var text = "";
          if (value) {
            text = this.changeToPassText(values[
              13
              /* text */
            ]);
          } else {
            text = values[
              13
              /* text */
            ];
          }
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setText(text);
          }
          this.setMiddleStyle([{ text }]);
          return true;
        }
        return false;
      };
      Object.defineProperty(TextField2.prototype, "strokeColor", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            25
            /* strokeColor */
          ];
        },
        /**
         * Represent the stroke color of the text.
         * Contain three 8-bit numbers with RGB color components; for example, 0xFF0000 is red, 0x00FF00 is green.
         * @default 0x000000
         * @language en_US
         */
        /**
         * 表示文本的描边颜色。
         * 包含三个 8 位 RGB 颜色成分的数字；例如，0xFF0000 为红色，0x00FF00 为绿色。
         * @default 0x000000
         * @language zh_CN
         */
        set: function(value) {
          this.$setStrokeColor(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setStrokeColor = function(value) {
        var values = this.$TextField;
        if (values[
          25
          /* strokeColor */
        ] != value) {
          this.$invalidateTextField();
          values[
            25
            /* strokeColor */
          ] = value;
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setStrokeColor(value);
          }
          values[
            26
            /* strokeColorString */
          ] = egret2.toColorString(value);
          return true;
        }
        return false;
      };
      Object.defineProperty(TextField2.prototype, "stroke", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            27
            /* stroke */
          ];
        },
        /**
         * Indicate the stroke width.
         * 0 means no stroke.
         * @default 0
         * @language en_US
         */
        /**
         * 表示描边宽度。
         * 0为没有描边。
         * @default 0
         * @language zh_CN
         */
        set: function(value) {
          this.$setStroke(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setStroke = function(value) {
        if (this.$TextField[
          27
          /* stroke */
        ] != value) {
          this.$invalidateTextField();
          this.$TextField[
            27
            /* stroke */
          ] = value;
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setStroke(value);
          }
          this.refreshSdfEligibility();
          return true;
        }
        return false;
      };
      Object.defineProperty(TextField2.prototype, "maxChars", {
        /**
         * The maximum number of characters that the text field can contain, as entered by a user. \n A script can insert more text than maxChars allows; the maxChars property indicates only how much text a user can enter. If the value of this property is 0, a user can enter an unlimited amount of text.
         * The default value is 0.
         * @default 0
         * @language en_US
         */
        /**
         * 文本字段中最多可包含的字符数（即用户输入的字符数）。
         * 脚本可以插入比 maxChars 允许的字符数更多的文本；maxChars 属性仅表示用户可以输入多少文本。如果此属性的值为 0，则用户可以输入无限数量的文本。
         * @default 0
         * @language zh_CN
         */
        get: function() {
          return this.$TextField[
            21
            /* maxChars */
          ];
        },
        set: function(value) {
          this.$setMaxChars(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setMaxChars = function(value) {
        if (this.$TextField[
          21
          /* maxChars */
        ] != value) {
          this.$TextField[
            21
            /* maxChars */
          ] = value;
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setMaxChars(value);
          }
          return true;
        }
        return false;
      };
      Object.defineProperty(TextField2.prototype, "scrollV", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return Math.min(Math.max(this.$TextField[
            28
            /* scrollV */
          ], 1), this.maxScrollV);
        },
        /**
         * Vertical position of text in a text field. scrollV property helps users locate specific passages in a long article, and create scrolling text fields.
         * Vertically scrolling units are lines, and horizontal scrolling unit is pixels.
         * If the first displayed line is the first line in the text field, scrollV is set to 1 (instead of 0).
         * @language en_US
         */
        /**
         * 文本在文本字段中的垂直位置。scrollV 属性可帮助用户定位到长篇文章的特定段落，还可用于创建滚动文本字段。
         * 垂直滚动的单位是行，而水平滚动的单位是像素。
         * 如果显示的第一行是文本字段中的第一行，则 scrollV 设置为 1（而非 0）。
         * @language zh_CN
         */
        set: function(value) {
          value = Math.max(value, 1);
          if (value == this.$TextField[
            28
            /* scrollV */
          ]) {
            return;
          }
          this.$TextField[
            28
            /* scrollV */
          ] = value;
          if (egret2.nativeRender) {
            this.$nativeDisplayObject.setScrollV(value);
          }
          this.$invalidateTextField();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "maxScrollV", {
        /**
         * The maximum value of scrollV
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * scrollV 的最大值
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          this.$getLinesArr();
          return Math.max(this.$TextField[
            29
            /* numLines */
          ] - egret2.TextFieldUtils.$getScrollNum(this) + 1, 1);
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "selectionBeginIndex", {
        /**
         * @private
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return 0;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "selectionEndIndex", {
        /**
         * @private
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return 0;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "caretIndex", {
        /**
         * @private
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return 0;
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setSelection = function(beginIndex, endIndex) {
        return false;
      };
      TextField2.prototype.$getLineHeight = function() {
        return this.$TextField[
          1
          /* lineSpacing */
        ] + this.$TextField[
          0
          /* fontSize */
        ];
      };
      Object.defineProperty(TextField2.prototype, "numLines", {
        /**
         * Number of lines of text.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 文本行数。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          this.$getLinesArr();
          return this.$TextField[
            29
            /* numLines */
          ];
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "multiline", {
        get: function() {
          return this.$TextField[
            30
            /* multiline */
          ];
        },
        /**
         * Indicate whether field is a multiline text field. Note that this property is valid only when the type is TextFieldType.INPUT.
         * If the value is true, the text field is multiline; if the value is false, the text field is a single-line text field. In a field of type TextFieldType.INPUT, the multiline value determines whether the Enter key creates a new line (a value of false, and the Enter key is ignored).
         * @default false
         * @language en_US
         */
        /**
         * 表示字段是否为多行文本字段。注意，此属性仅在type为TextFieldType.INPUT时才有效。
         * 如果值为 true，则文本字段为多行文本字段；如果值为 false，则文本字段为单行文本字段。在类型为 TextFieldType.INPUT 的字段中，multiline 值将确定 Enter 键是否创建新行（如果值为 false，则将忽略 Enter 键）。
         * @default false
         * @language zh_CN
         */
        set: function(value) {
          this.$setMultiline(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setMultiline = function(value) {
        if (this.$TextField[
          30
          /* multiline */
        ] == value) {
          return false;
        }
        this.$TextField[
          30
          /* multiline */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setMultiline(value);
        }
        return true;
      };
      Object.defineProperty(TextField2.prototype, "restrict", {
        get: function() {
          var values = this.$TextField;
          var str = null;
          if (values[
            35
            /* restrictAnd */
          ] != null) {
            str = values[
              35
              /* restrictAnd */
            ];
          }
          if (values[
            36
            /* restrictNot */
          ] != null) {
            if (str == null) {
              str = "";
            }
            str += "^" + values[
              36
              /* restrictNot */
            ];
          }
          return str;
        },
        /**
         * Indicates a user can enter into the text field character set. If you restrict property is null, you can enter any character. If you restrict property is an empty string, you can not enter any character. If you restrict property is a string of characters, you can enter only characters in the string in the text field. The string is scanned from left to right. You can use a hyphen (-) to specify a range. Only restricts user interaction; a script may put any text into the text field. <br/>
         * If the string of characters caret (^) at the beginning, all characters are initially accepted, then the string are excluded from receiving ^ character. If the string does not begin with a caret (^) to, any characters are initially accepted and then a string of characters included in the set of accepted characters. <br/>
         * The following example allows only uppercase characters, spaces, and numbers in the text field: <br/>
         * My_txt.restrict = "A-Z 0-9"; <br/>
         * The following example includes all characters except lowercase letters: <br/>
         * My_txt.restrict = "^ a-z"; <br/>
         * If you need to enter characters \ ^, use two backslash "\\ -" "\\ ^": <br/>
         * Can be used anywhere in the string ^ to rule out including characters and switch between characters, but can only be used to exclude a ^. The following code includes only uppercase letters except uppercase Q: <br/>
         * My_txt.restrict = "A-Z ^ Q"; <br/>
         * @version Egret 2.4
         * @platform Web,Native
         * @default null
         * @language en_US
         */
        /**
         * 表示用户可输入到文本字段中的字符集。如果 restrict 属性的值为 null，则可以输入任何字符。如果 restrict 属性的值为空字符串，则不能输入任何字符。如果 restrict 属性的值为一串字符，则只能在文本字段中输入该字符串中的字符。从左向右扫描该字符串。可以使用连字符 (-) 指定一个范围。只限制用户交互；脚本可将任何文本放入文本字段中。<br/>
         * 如果字符串以尖号 (^) 开头，则先接受所有字符，然后从接受字符集中排除字符串中 ^ 之后的字符。如果字符串不以尖号 (^) 开头，则最初不接受任何字符，然后将字符串中的字符包括在接受字符集中。<br/>
         * 下例仅允许在文本字段中输入大写字符、空格和数字：<br/>
         * my_txt.restrict = "A-Z 0-9";<br/>
         * 下例包含除小写字母之外的所有字符：<br/>
         * my_txt.restrict = "^a-z";<br/>
         * 如果需要输入字符 \ ^，请使用2个反斜杠 "\\-" "\\^" ：<br/>
         * 可在字符串中的任何位置使用 ^，以在包含字符与排除字符之间进行切换，但是最多只能有一个 ^ 用来排除。下面的代码只包含除大写字母 Q 之外的大写字母：<br/>
         * my_txt.restrict = "A-Z^Q";<br/>
         * @version Egret 2.4
         * @platform Web,Native
         * @default null
         * @language zh_CN
         */
        set: function(value) {
          var values = this.$TextField;
          if (value == null) {
            values[
              35
              /* restrictAnd */
            ] = null;
            values[
              36
              /* restrictNot */
            ] = null;
          } else {
            var index = -1;
            while (index < value.length) {
              index = value.indexOf("^", index);
              if (index == 0) {
                break;
              } else if (index > 0) {
                if (value.charAt(index - 1) != "\\") {
                  break;
                }
                index++;
              } else {
                break;
              }
            }
            if (index == 0) {
              values[
                35
                /* restrictAnd */
              ] = null;
              values[
                36
                /* restrictNot */
              ] = value.substring(index + 1);
            } else if (index > 0) {
              values[
                35
                /* restrictAnd */
              ] = value.substring(0, index);
              values[
                36
                /* restrictNot */
              ] = value.substring(index + 1);
            } else {
              values[
                35
                /* restrictAnd */
              ] = value;
              values[
                36
                /* restrictNot */
              ] = null;
            }
          }
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setWidth = function(value) {
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setTextFieldWidth(value);
        }
        var values = this.$TextField;
        if (isNaN(value)) {
          if (isNaN(values[
            3
            /* textFieldWidth */
          ])) {
            return false;
          }
          values[
            3
            /* textFieldWidth */
          ] = NaN;
        } else {
          if (values[
            3
            /* textFieldWidth */
          ] == value) {
            return false;
          }
          values[
            3
            /* textFieldWidth */
          ] = value;
        }
        value = +value;
        if (value < 0) {
          return false;
        }
        this.$invalidateTextField();
        return true;
      };
      TextField2.prototype.$setHeight = function(value) {
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setTextFieldHeight(value);
        }
        var values = this.$TextField;
        if (isNaN(value)) {
          if (isNaN(values[
            4
            /* textFieldHeight */
          ])) {
            return false;
          }
          values[
            4
            /* textFieldHeight */
          ] = NaN;
        } else {
          if (values[
            4
            /* textFieldHeight */
          ] == value) {
            return false;
          }
          values[
            4
            /* textFieldHeight */
          ] = value;
        }
        value = +value;
        if (value < 0) {
          return false;
        }
        this.$invalidateTextField();
        return true;
      };
      TextField2.prototype.$getWidth = function() {
        var values = this.$TextField;
        return isNaN(values[
          3
          /* textFieldWidth */
        ]) ? this.$getContentBounds().width : values[
          3
          /* textFieldWidth */
        ];
      };
      TextField2.prototype.$getHeight = function() {
        var values = this.$TextField;
        return isNaN(values[
          4
          /* textFieldHeight */
        ]) ? this.$getContentBounds().height : values[
          4
          /* textFieldHeight */
        ];
      };
      Object.defineProperty(TextField2.prototype, "border", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            31
            /* border */
          ];
        },
        /**
         * Specifies whether the text field has a border.
         * If true, the text field has a border. If false, the text field has no border.
         * Use borderColor property to set the border color.
         * @default false
         * @language en_US
         */
        /**
         * 指定文本字段是否具有边框。
         * 如果为 true，则文本字段具有边框。如果为 false，则文本字段没有边框。
         * 使用 borderColor 属性来设置边框颜色。
         * @default false
         * @language zh_CN
         */
        set: function(value) {
          this.$setBorder(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setBorder = function(value) {
        value = !!value;
        if (this.$TextField[
          31
          /* border */
        ] == value) {
          return;
        }
        this.$TextField[
          31
          /* border */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setBorder(value);
        }
      };
      Object.defineProperty(TextField2.prototype, "borderColor", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            32
            /* borderColor */
          ];
        },
        /**
         * The color of the text field border.
         * Even currently is no border can be retrieved or set this property, but only if the text field has the border property is set to true, the color is visible.
         * @default 0x000000
         * @language en_US
         */
        /**
         * 文本字段边框的颜色。
         * 即使当前没有边框，也可检索或设置此属性，但只有当文本字段已将 border 属性设置为 true 时，才可以看到颜色。
         * @default 0x000000
         * @language zh_CN
         */
        set: function(value) {
          this.$setBorderColor(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setBorderColor = function(value) {
        value = +value || 0;
        if (this.$TextField[
          32
          /* borderColor */
        ] == value) {
          return;
        }
        this.$TextField[
          32
          /* borderColor */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setBorderColor(value);
        }
      };
      Object.defineProperty(TextField2.prototype, "background", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            33
            /* background */
          ];
        },
        /**
         * Specifies whether the text field has a background fill.
         * If true, the text field has a background fill. If false, the text field has no background fill.
         * Use the backgroundColor property to set the background color of the text field.
         * @default false
         * @language en_US
         */
        /**
         * 指定文本字段是否具有背景填充。
         * 如果为 true，则文本字段具有背景填充。如果为 false，则文本字段没有背景填充。
         * 使用 backgroundColor 属性来设置文本字段的背景颜色。
         * @default false
         * @language zh_CN
         */
        set: function(value) {
          this.$setBackground(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setBackground = function(value) {
        if (this.$TextField[
          33
          /* background */
        ] == value) {
          return;
        }
        this.$TextField[
          33
          /* background */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setBackground(value);
        }
        this.refreshSdfEligibility();
      };
      Object.defineProperty(TextField2.prototype, "backgroundColor", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.$TextField[
            34
            /* backgroundColor */
          ];
        },
        /**
         * Color of the text field background.
         * Even currently is no background, can be retrieved or set this property, but only if the text field has the background property set to true, the color is visible.
         * @default 0xFFFFFF
         * @language en_US
         */
        /**
         * 文本字段背景的颜色。
         * 即使当前没有背景，也可检索或设置此属性，但只有当文本字段已将 background 属性设置为 true 时，才可以看到颜色。
         * @default 0xFFFFFF
         * @language zh_CN
         */
        set: function(value) {
          this.$setBackgroundColor(value);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.$setBackgroundColor = function(value) {
        if (this.$TextField[
          34
          /* backgroundColor */
        ] == value) {
          return;
        }
        this.$TextField[
          34
          /* backgroundColor */
        ] = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setBackgroundColor(value);
        }
      };
      TextField2.prototype.fillFront = function(lines) {
        var graphics2 = this.$graphicsNodeFront;
        if (lines && lines.length > 0) {
          if (!graphics2) {
            graphics2 = this.$graphicsNodeFront = new egret2.sys.GraphicsNode();
          }
          var values = this.$TextField;
          var strokePath = void 0;
          var textColor = values[
            2
            /* textColor */
          ];
          var lastColor = -1;
          var length_6 = lines.length;
          for (var i2 = 0; i2 < length_6; i2 += 4) {
            var x = lines[i2];
            var y = lines[i2 + 1];
            var w = lines[i2 + 2];
            var color = lines[i2 + 3] || textColor;
            if (lastColor < 0 || lastColor != color) {
              lastColor = color;
              strokePath = graphics2.lineStyle(2, color, 1, egret2.CapsStyle.NONE);
            }
            strokePath.moveTo(x, y);
            strokePath.lineTo(x + w, y);
          }
          var bounds = this.$getRenderBounds();
          graphics2.x = bounds.x;
          graphics2.y = bounds.y;
          graphics2.width = bounds.width;
          graphics2.height = bounds.height;
          egret2.Rectangle.release(bounds);
        } else {
          this.$graphicsNodeFront = null;
        }
      };
      TextField2.prototype.fillBackground = function(lines) {
        var graphics2 = this.$graphicsNode;
        var values = this.$TextField;
        if (values[
          33
          /* background */
        ] || values[
          31
          /* border */
        ] || lines && lines.length > 0) {
          if (!graphics2) {
            graphics2 = this.$graphicsNode = new egret2.sys.GraphicsNode();
          }
          var fillPath = void 0;
          var strokePath = void 0;
          if (values[
            33
            /* background */
          ]) {
            fillPath = graphics2.beginFill(values[
              34
              /* backgroundColor */
            ]);
            fillPath.drawRect(0, 0, this.$getWidth(), this.$getHeight());
          }
          if (values[
            31
            /* border */
          ]) {
            strokePath = graphics2.lineStyle(1, values[
              32
              /* borderColor */
            ]);
            strokePath.drawRect(0, 0, this.$getWidth() - 1, this.$getHeight() - 1);
          }
          if (lines && lines.length > 0) {
            var textColor = values[
              2
              /* textColor */
            ];
            var lastColor = -1;
            var length_7 = lines.length;
            for (var i2 = 0; i2 < length_7; i2 += 4) {
              var x = lines[i2];
              var y = lines[i2 + 1];
              var w = lines[i2 + 2];
              var color = lines[i2 + 3] || textColor;
              if (lastColor < 0 || lastColor != color) {
                lastColor = color;
                strokePath = graphics2.lineStyle(2, color, 1, egret2.CapsStyle.NONE);
              }
              strokePath.moveTo(x, y);
              strokePath.lineTo(x + w, y);
            }
          }
          var bounds = this.$getRenderBounds();
          graphics2.x = bounds.x;
          graphics2.y = bounds.y;
          graphics2.width = bounds.width;
          graphics2.height = bounds.height;
          egret2.Rectangle.release(bounds);
        } else {
          this.$graphicsNode = null;
        }
      };
      TextField2.prototype.setFocus = function() {
        if (this.type == egret2.TextFieldType.INPUT && this.$stage) {
          this.inputUtils.$onFocus();
        }
      };
      TextField2.prototype.$onRemoveFromStage = function() {
        _super.prototype.$onRemoveFromStage.call(this);
        this.removeEvent();
        if (this.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT) {
          this.inputUtils._removeStageText();
        }
        if (this.textNode) {
          this.textNode.clean();
          if (egret2.nativeRender) {
            egret_native.NativeDisplayObject.disposeTextData(this);
          }
        }
      };
      TextField2.prototype.$onAddToStage = function(stage, nestLevel) {
        _super.prototype.$onAddToStage.call(this, stage, nestLevel);
        if (this.$defaultSdfPending) {
          this.$setSdfEnabled(TextField2.default_sdfEnabled);
        }
        this.addEvent();
        if (this.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT) {
          this.inputUtils._addStageText();
        }
      };
      TextField2.prototype.$invalidateTextField = function() {
        var self = this;
        self.$renderDirty = true;
        self.$TextField[
          18
          /* textLinesChanged */
        ] = true;
        self.$TextField[
          38
          /* textLinesChangedForNativeRender */
        ] = true;
        if (egret2.nativeRender) {
        } else {
          var p = self.$parent;
          if (p && !p.$cacheDirty) {
            p.$cacheDirty = true;
            p.$cacheDirtyUp();
          }
          var maskedObject = self.$maskedObject;
          if (maskedObject && !maskedObject.$cacheDirty) {
            maskedObject.$cacheDirty = true;
            maskedObject.$cacheDirtyUp();
          }
        }
      };
      TextField2.prototype.$getRenderBounds = function() {
        var bounds = this.$getContentBounds();
        var tmpBounds = egret2.Rectangle.create();
        tmpBounds.copyFrom(bounds);
        if (this.$TextField[
          31
          /* border */
        ]) {
          tmpBounds.width += 2;
          tmpBounds.height += 2;
        }
        var _strokeDouble = this.$TextField[
          27
          /* stroke */
        ] * 2;
        if (_strokeDouble > 0) {
          tmpBounds.width += _strokeDouble * 2;
          tmpBounds.height += _strokeDouble * 2;
        }
        tmpBounds.x -= _strokeDouble + 2;
        tmpBounds.y -= _strokeDouble + 2;
        tmpBounds.width = Math.ceil(tmpBounds.width) + 4;
        tmpBounds.height = Math.ceil(tmpBounds.height) + 4;
        return tmpBounds;
      };
      TextField2.prototype.$measureContentBounds = function(bounds) {
        this.$getLinesArr();
        var w = 0;
        var h = 0;
        if (egret2.nativeRender) {
          w = egret_native.nrGetTextFieldWidth(this.$nativeDisplayObject.id);
          h = egret_native.nrGetTextFieldHeight(this.$nativeDisplayObject.id);
        } else {
          w = !isNaN(this.$TextField[
            3
            /* textFieldWidth */
          ]) ? this.$TextField[
            3
            /* textFieldWidth */
          ] : this.$TextField[
            5
            /* textWidth */
          ];
          h = !isNaN(this.$TextField[
            4
            /* textFieldHeight */
          ]) ? this.$TextField[
            4
            /* textFieldHeight */
          ] : egret2.TextFieldUtils.$getTextHeight(this);
        }
        bounds.setTo(0, 0, w, h);
      };
      TextField2.prototype.$updateRenderNode = function() {
        if (this.$graphicsNode) {
          this.$graphicsNode.clear();
        }
        if (this.$graphicsNodeFront) {
          this.$graphicsNodeFront.clear();
        }
        if (this.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT) {
          this.inputUtils._updateProperties();
          if (this.$isTyping) {
            this.fillBackground();
            return;
          }
        } else if (this.$TextField[
          3
          /* textFieldWidth */
        ] == 0) {
          return;
        }
        var _a = this.drawText(), underLines = _a[0], deleteLines = _a[1];
        this.fillBackground(underLines);
        this.fillFront(deleteLines);
        if (this.$graphicsNodeFront || this.$graphicsNode) {
          if (!egret2.nativeRender) {
            var groupNode = new egret2.sys.GroupNode();
            if (this.$graphicsNode) {
              groupNode.addNode(this.$graphicsNode);
            }
            groupNode.addNode(this.textNode);
            if (this.$graphicsNodeFront) {
              groupNode.addNode(this.$graphicsNodeFront);
            }
            this.$renderNode = groupNode;
          } else {
            this.$renderNode = this.textNode;
          }
        } else {
          this.$renderNode = this.textNode;
        }
        var bounds = this.$getRenderBounds();
        var node = this.textNode;
        node.x = bounds.x;
        node.y = bounds.y;
        node.width = Math.ceil(bounds.width);
        node.height = Math.ceil(bounds.height);
        egret2.Rectangle.release(bounds);
      };
      Object.defineProperty(TextField2.prototype, "textFlow", {
        /**
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.textArr;
        },
        /**
         * Set rich text
         * @language en_US
         */
        /**
         * 设置富文本
         * @see http://edn.egret.com/cn/index.php/article/index/id/146
         * @language zh_CN
         */
        set: function(textArr) {
          this.isFlow = true;
          var text = "";
          if (textArr == null)
            textArr = [];
          for (var i2 = 0; i2 < textArr.length; i2++) {
            var element = textArr[i2];
            text += element.text;
          }
          if (this.$TextField[
            20
            /* displayAsPassword */
          ]) {
            this.$setBaseText(text);
          } else {
            this.$TextField[
              13
              /* text */
            ] = text;
            this.setMiddleStyle(textArr);
            if (egret2.nativeRender) {
              this.$nativeDisplayObject.setTextFlow(textArr);
            }
          }
          var values = this.$TextField;
          if (values[
            39
            /* sdfEnabled */
          ] && !this.$isTextFlowSdfCapable()) {
            values[
              39
              /* sdfEnabled */
            ] = false;
            values[
              40
              /* sdfData */
            ] = void 0;
            this.UpdateSdfFilter();
            return;
          }
          this.refreshSdfEligibility();
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.changeToPassText = function(text) {
        if (this.$TextField[
          20
          /* displayAsPassword */
        ]) {
          var passText = "";
          for (var i2 = 0, num = text.length; i2 < num; i2++) {
            switch (text.charAt(i2)) {
              case "\n":
                passText += "\n";
                break;
              case "\r":
                break;
              default:
                passText += "*";
            }
          }
          return passText;
        }
        return text;
      };
      TextField2.prototype.setMiddleStyle = function(textArr) {
        this.$TextField[
          18
          /* textLinesChanged */
        ] = true;
        this.$TextField[
          38
          /* textLinesChangedForNativeRender */
        ] = true;
        this.textArr = textArr;
        this.$invalidateTextField();
      };
      Object.defineProperty(TextField2.prototype, "textWidth", {
        /**
         * Get the text measured width
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取文本测量宽度
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          this.$getLinesArr();
          if (egret2.nativeRender) {
            return egret_native.nrGetTextWidth(this.$nativeDisplayObject.id);
          }
          return this.$TextField[
            5
            /* textWidth */
          ];
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(TextField2.prototype, "textHeight", {
        /**
         * Get Text measuring height
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取文本测量高度
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          this.$getLinesArr();
          if (egret2.nativeRender) {
            return egret_native.nrGetTextHeight(this.$nativeDisplayObject.id);
          }
          return egret2.TextFieldUtils.$getTextHeight(this);
        },
        enumerable: true,
        configurable: true
      });
      TextField2.prototype.appendText = function(text) {
        this.appendElement({ text });
      };
      TextField2.prototype.appendElement = function(element) {
        var text = this.$TextField[
          13
          /* text */
        ] + element.text;
        if (egret2.nativeRender) {
          this.textArr.push(element);
          this.$TextField[
            13
            /* text */
          ] = text;
          this.$TextField[
            18
            /* textLinesChanged */
          ] = true;
          this.$TextField[
            38
            /* textLinesChangedForNativeRender */
          ] = true;
          this.$nativeDisplayObject.setTextFlow(this.textArr);
          return;
        }
        if (this.$TextField[
          20
          /* displayAsPassword */
        ]) {
          this.$setBaseText(text);
        } else {
          this.$TextField[
            13
            /* text */
          ] = text;
          this.textArr.push(element);
          this.setMiddleStyle(this.textArr);
        }
        this.refreshSdfEligibility();
      };
      TextField2.prototype.$getLinesArr = function() {
        var values = this.$TextField;
        if (egret2.nativeRender && values[
          38
          /* textLinesChangedForNativeRender */
        ]) {
          egret_native.updateNativeRender();
          values[
            38
            /* textLinesChangedForNativeRender */
          ] = false;
          return;
        } else {
          return this.$getLinesArr2();
        }
      };
      TextField2.prototype.$getLinesArr2 = function() {
        var values = this.$TextField;
        if (!values[
          18
          /* textLinesChanged */
        ]) {
          return this.linesArr;
        }
        values[
          18
          /* textLinesChanged */
        ] = false;
        var text2Arr = this.textArr;
        this.linesArr.length = 0;
        values[
          6
          /* textHeight */
        ] = 0;
        values[
          5
          /* textWidth */
        ] = 0;
        var textFieldWidth = values[
          3
          /* textFieldWidth */
        ];
        if (!isNaN(textFieldWidth) && textFieldWidth == 0) {
          values[
            29
            /* numLines */
          ] = 0;
          return [{ width: 0, height: 0, charNum: 0, elements: [], hasNextLine: false }];
        }
        var linesArr = this.linesArr;
        var lineW = 0;
        var lineCharNum = 0;
        var lineH = 0;
        var lineCount = 0;
        var lineElement;
        for (var i2 = 0, text2ArrLength = text2Arr.length; i2 < text2ArrLength; i2++) {
          var element = text2Arr[i2];
          if (!element.text) {
            if (lineElement) {
              lineElement.width = lineW;
              lineElement.height = lineH;
              lineElement.charNum = lineCharNum;
              values[
                5
                /* textWidth */
              ] = Math.max(values[
                5
                /* textWidth */
              ], lineW);
              values[
                6
                /* textHeight */
              ] += lineH;
            }
            continue;
          }
          element.style = element.style || {};
          var text = element.text.toString();
          var textArr = text.split(/(?:\r\n|\r|\n)/);
          for (var j = 0, textArrLength = textArr.length; j < textArrLength; j++) {
            if (linesArr[lineCount] == null) {
              lineElement = {
                width: 0,
                height: 0,
                elements: [],
                charNum: 0,
                hasNextLine: false
              };
              linesArr[lineCount] = lineElement;
              lineW = 0;
              lineH = 0;
              lineCharNum = 0;
            }
            if (values[
              24
              /* type */
            ] == egret2.TextFieldType.INPUT) {
              lineH = values[
                0
                /* fontSize */
              ];
            } else {
              lineH = Math.max(lineH, element.style.size || values[
                0
                /* fontSize */
              ]);
            }
            var isNextLine = true;
            if (textArr[j] == "") {
              if (j == textArrLength - 1) {
                isNextLine = false;
              }
            } else {
              var w = measureTextWidth(textArr[j], values, element.style);
              if (isNaN(textFieldWidth)) {
                lineW += w;
                lineCharNum += textArr[j].length;
                lineElement.elements.push({
                  width: w,
                  text: textArr[j],
                  style: element.style
                });
                if (j == textArrLength - 1) {
                  isNextLine = false;
                }
              } else {
                if (lineW + w <= textFieldWidth) {
                  lineElement.elements.push({
                    width: w,
                    text: textArr[j],
                    style: element.style
                  });
                  lineW += w;
                  lineCharNum += textArr[j].length;
                  if (j == textArrLength - 1) {
                    isNextLine = false;
                  }
                } else {
                  var k = 0;
                  var ww = 0;
                  var word = textArr[j];
                  var words = void 0;
                  if (values[
                    19
                    /* wordWrap */
                  ]) {
                    words = word.split(SplitRegex);
                  } else {
                    words = word.match(/./g);
                  }
                  var wl = words.length;
                  var charNum = 0;
                  for (; k < wl; k++) {
                    var codeLen = words[k].length;
                    var has4BytesUnicode = false;
                    if (codeLen == 1 && k < wl - 1) {
                      var charCodeHigh = words[k].charCodeAt(0);
                      var charCodeLow = words[k + 1].charCodeAt(0);
                      if (charCodeHigh >= 55296 && charCodeHigh <= 56319 && (charCodeLow & 64512) == 56320) {
                        var realWord = words[k] + words[k + 1];
                        codeLen = 2;
                        has4BytesUnicode = true;
                        w = measureTextWidth(realWord, values, element.style);
                      } else {
                        w = measureTextWidth(words[k], values, element.style);
                      }
                    } else {
                      w = measureTextWidth(words[k], values, element.style);
                    }
                    if (lineW != 0 && lineW + w > textFieldWidth && lineW + k != 0) {
                      break;
                    }
                    if (ww + w > textFieldWidth) {
                      var words2 = words[k].match(/./g);
                      for (var k2 = 0, wl2 = words2.length; k2 < wl2; k2++) {
                        var codeLen = words2[k2].length;
                        var has4BytesUnicode2 = false;
                        if (codeLen == 1 && k2 < wl2 - 1) {
                          var charCodeHigh = words2[k2].charCodeAt(0);
                          var charCodeLow = words2[k2 + 1].charCodeAt(0);
                          if (charCodeHigh >= 55296 && charCodeHigh <= 56319 && (charCodeLow & 64512) == 56320) {
                            var realWord = words2[k2] + words2[k2 + 1];
                            codeLen = 2;
                            has4BytesUnicode2 = true;
                            w = measureTextWidth(realWord, values, element.style);
                          } else {
                            w = measureTextWidth(words2[k2], values, element.style);
                          }
                        } else {
                          w = measureTextWidth(words2[k2], values, element.style);
                        }
                        if (k2 > 0 && lineW + w > textFieldWidth) {
                          break;
                        }
                        charNum += codeLen;
                        ww += w;
                        lineW += w;
                        lineCharNum += charNum;
                        if (has4BytesUnicode2) {
                          k2++;
                        }
                      }
                    } else {
                      charNum += codeLen;
                      ww += w;
                      lineW += w;
                      lineCharNum += charNum;
                    }
                    if (has4BytesUnicode) {
                      k++;
                    }
                  }
                  if (k > 0) {
                    lineElement.elements.push({
                      width: ww,
                      text: word.substring(0, charNum),
                      style: element.style
                    });
                    var leftWord = word.substring(charNum);
                    var m = void 0;
                    var lwleng = leftWord.length;
                    for (m = 0; m < lwleng; m++) {
                      if (leftWord.charAt(m) != " ") {
                        break;
                      }
                    }
                    textArr[j] = leftWord.substring(m);
                  }
                  if (textArr[j] != "") {
                    j--;
                    isNextLine = false;
                  }
                }
              }
            }
            if (isNextLine) {
              lineCharNum++;
              lineElement.hasNextLine = true;
            }
            if (j < textArr.length - 1) {
              lineElement.width = lineW;
              lineElement.height = lineH;
              lineElement.charNum = lineCharNum;
              values[
                5
                /* textWidth */
              ] = Math.max(values[
                5
                /* textWidth */
              ], lineW);
              values[
                6
                /* textHeight */
              ] += lineH;
              lineCount++;
            }
          }
          if (i2 == text2Arr.length - 1 && lineElement) {
            lineElement.width = lineW;
            lineElement.height = lineH;
            lineElement.charNum = lineCharNum;
            values[
              5
              /* textWidth */
            ] = Math.max(values[
              5
              /* textWidth */
            ], lineW);
            values[
              6
              /* textHeight */
            ] += lineH;
          }
        }
        values[
          29
          /* numLines */
        ] = linesArr.length;
        return linesArr;
      };
      TextField2.prototype.$setIsTyping = function(value) {
        this.$isTyping = value;
        this.$invalidateTextField();
        if (egret2.nativeRender) {
          this.$nativeDisplayObject.setIsTyping(value);
        }
      };
      TextField2.prototype.drawText = function() {
        var node = this.textNode;
        var values = this.$TextField;
        node.bold = values[
          15
          /* bold */
        ];
        node.fontFamily = values[
          8
          /* fontFamily */
        ] || TextField2.default_fontFamily;
        node.italic = values[
          16
          /* italic */
        ];
        node.size = values[
          0
          /* fontSize */
        ];
        node.stroke = values[
          27
          /* stroke */
        ];
        node.strokeColor = values[
          25
          /* strokeColor */
        ];
        node.textColor = values[
          2
          /* textColor */
        ];
        node.sdfEnabled = values[
          39
          /* sdfEnabled */
        ];
        node.sdfData = values[
          40
          /* sdfData */
        ];
        var lines = this.$getLinesArr();
        if (values[
          5
          /* textWidth */
        ] == 0) {
          return [];
        }
        var maxWidth = !isNaN(values[
          3
          /* textFieldWidth */
        ]) ? values[
          3
          /* textFieldWidth */
        ] : values[
          5
          /* textWidth */
        ];
        var textHeight = egret2.TextFieldUtils.$getTextHeight(this);
        var drawY = 0;
        var startLine = egret2.TextFieldUtils.$getStartLine(this);
        var textFieldHeight = values[
          4
          /* textFieldHeight */
        ];
        if (!isNaN(textFieldHeight) && textFieldHeight > textHeight) {
          var vAlign = egret2.TextFieldUtils.$getValign(this);
          drawY += vAlign * (textFieldHeight - textHeight);
        }
        drawY = Math.round(drawY);
        var hAlign = egret2.TextFieldUtils.$getHalign(this);
        var drawX = 0;
        var underLineData = [];
        var deleteLineData = [];
        for (var i2 = startLine, numLinesLength = values[
          29
          /* numLines */
        ]; i2 < numLinesLength; i2++) {
          var line = lines[i2];
          var h = line.height;
          drawY += h / 2;
          if (i2 != startLine) {
            if (values[
              24
              /* type */
            ] == egret2.TextFieldType.INPUT && !values[
              30
              /* multiline */
            ]) {
              break;
            }
            if (!isNaN(textFieldHeight) && drawY > textFieldHeight) {
              break;
            }
          }
          drawX = Math.round((maxWidth - line.width) * hAlign);
          for (var j = 0, elementsLength = line.elements.length; j < elementsLength; j++) {
            var element = line.elements[j];
            var size = element.style.size || values[
              0
              /* fontSize */
            ];
            node.drawText(drawX, drawY + (h - size) / 2, element.text, element.style);
            if (element.style.underline) {
              underLineData.push(drawX, drawY + h / 2, element.width, element.style.textColor);
            }
            if (element.style.delete) {
              deleteLineData.push(drawX, drawY, element.width, element.style.textColor);
            }
            drawX += element.width;
          }
          drawY += h / 2 + values[
            1
            /* lineSpacing */
          ];
        }
        return [underLineData, deleteLineData];
      };
      TextField2.prototype.addEvent = function() {
        this.addEventListener(egret2.TouchEvent.TOUCH_TAP, this.onTapHandler, this);
      };
      TextField2.prototype.removeEvent = function() {
        this.removeEventListener(egret2.TouchEvent.TOUCH_TAP, this.onTapHandler, this);
      };
      TextField2.prototype.onTapHandler = function(e) {
        if (this.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT) {
          return;
        }
        var ele = egret2.TextFieldUtils.$getTextElement(this, e.localX, e.localY);
        if (ele == null) {
          return;
        }
        var style = ele.style;
        if (style && style.href) {
          if (style.href.match(/^event:/)) {
            var type = style.href.match(/^event:/)[0];
            egret2.TextEvent.dispatchTextEvent(this, egret2.TextEvent.LINK, style.href.substring(type.length));
          } else {
            open(style.href, style.target || "_blank");
          }
        }
      };
      TextField2.default_fontFamily = "Arial";
      TextField2.default_size = 30;
      TextField2.default_textColor = 16777215;
      TextField2._default_sdfEnabled = false;
      return TextField2;
    })(egret2.DisplayObject);
    egret2.TextField = TextField;
    __reflect(TextField.prototype, "egret.TextField");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var TextFieldInputType = (function() {
      function TextFieldInputType2() {
      }
      TextFieldInputType2.TEXT = "text";
      TextFieldInputType2.TEL = "tel";
      TextFieldInputType2.PASSWORD = "password";
      return TextFieldInputType2;
    })();
    egret2.TextFieldInputType = TextFieldInputType;
    __reflect(TextFieldInputType.prototype, "egret.TextFieldInputType");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var TextFieldType = (function() {
      function TextFieldType2() {
      }
      TextFieldType2.DYNAMIC = "dynamic";
      TextFieldType2.INPUT = "input";
      return TextFieldType2;
    })();
    egret2.TextFieldType = TextFieldType;
    __reflect(TextFieldType.prototype, "egret.TextFieldType");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var TextFieldUtils = (function() {
      function TextFieldUtils2() {
      }
      TextFieldUtils2.$getStartLine = function(textfield) {
        var values = textfield.$TextField;
        var textHeight = TextFieldUtils2.$getTextHeight(textfield);
        var startLine = 0;
        var textFieldHeight = values[
          4
          /* textFieldHeight */
        ];
        if (!isNaN(textFieldHeight)) {
          if (textHeight < textFieldHeight) {
          } else if (textHeight > textFieldHeight) {
            startLine = Math.max(values[
              28
              /* scrollV */
            ] - 1, 0);
            startLine = Math.min(values[
              29
              /* numLines */
            ] - 1, startLine);
          }
          if (!values[
            30
            /* multiline */
          ]) {
            startLine = Math.max(values[
              28
              /* scrollV */
            ] - 1, 0);
            if (values[
              29
              /* numLines */
            ] > 0) {
              startLine = Math.min(values[
                29
                /* numLines */
              ] - 1, startLine);
            }
          }
        }
        return startLine;
      };
      TextFieldUtils2.$getHalign = function(textfield) {
        var lineArr = textfield.$getLinesArr2();
        var halign = 0;
        if (textfield.$TextField[
          9
          /* textAlign */
        ] == egret2.HorizontalAlign.CENTER) {
          halign = 0.5;
        } else if (textfield.$TextField[
          9
          /* textAlign */
        ] == egret2.HorizontalAlign.RIGHT) {
          halign = 1;
        }
        if (textfield.$TextField[
          24
          /* type */
        ] == egret2.TextFieldType.INPUT && !textfield.$TextField[
          30
          /* multiline */
        ] && lineArr.length > 1) {
          halign = 0;
        }
        return halign;
      };
      TextFieldUtils2.$getTextHeight = function(textfield) {
        var textHeight = egret2.TextFieldType.INPUT == textfield.$TextField[
          24
          /* type */
        ] && !textfield.$TextField[
          30
          /* multiline */
        ] ? textfield.$TextField[
          0
          /* fontSize */
        ] : textfield.$TextField[
          6
          /* textHeight */
        ] + (textfield.$TextField[
          29
          /* numLines */
        ] - 1) * textfield.$TextField[
          1
          /* lineSpacing */
        ];
        return textHeight;
      };
      TextFieldUtils2.$getValign = function(textfield) {
        var textHeight = TextFieldUtils2.$getTextHeight(textfield);
        var textFieldHeight = textfield.$TextField[
          4
          /* textFieldHeight */
        ];
        if (!isNaN(textFieldHeight)) {
          if (textHeight < textFieldHeight) {
            var valign = 0;
            if (textfield.$TextField[
              10
              /* verticalAlign */
            ] == egret2.VerticalAlign.MIDDLE)
              valign = 0.5;
            else if (textfield.$TextField[
              10
              /* verticalAlign */
            ] == egret2.VerticalAlign.BOTTOM)
              valign = 1;
            return valign;
          }
        }
        return 0;
      };
      TextFieldUtils2.$getTextElement = function(textfield, x, y) {
        var hitTextEle = TextFieldUtils2.$getHit(textfield, x, y);
        var lineArr = textfield.$getLinesArr2();
        if (hitTextEle && lineArr[hitTextEle.lineIndex] && lineArr[hitTextEle.lineIndex].elements[hitTextEle.textElementIndex]) {
          return lineArr[hitTextEle.lineIndex].elements[hitTextEle.textElementIndex];
        }
        return null;
      };
      TextFieldUtils2.$getHit = function(textfield, x, y) {
        var lineArr = textfield.$getLinesArr2();
        if (textfield.$TextField[
          3
          /* textFieldWidth */
        ] == 0) {
          return null;
        }
        var line = 0;
        var textHeight = TextFieldUtils2.$getTextHeight(textfield);
        var startY = 0;
        var textFieldHeight = textfield.$TextField[
          4
          /* textFieldHeight */
        ];
        if (!isNaN(textFieldHeight) && textFieldHeight > textHeight) {
          var valign = TextFieldUtils2.$getValign(textfield);
          startY = valign * (textFieldHeight - textHeight);
          if (startY != 0) {
            y -= startY;
          }
        }
        var startLine = TextFieldUtils2.$getStartLine(textfield);
        var lineH = 0;
        for (var i2 = startLine; i2 < lineArr.length; i2++) {
          var lineEle = lineArr[i2];
          if (lineH + lineEle.height >= y) {
            if (lineH < y) {
              line = i2 + 1;
            }
            break;
          } else {
            lineH += lineEle.height;
          }
          if (lineH + textfield.$TextField[
            1
            /* lineSpacing */
          ] > y) {
            return null;
          }
          lineH += textfield.$TextField[
            1
            /* lineSpacing */
          ];
        }
        if (line == 0) {
          return null;
        }
        var lineElement = lineArr[line - 1];
        var textFieldWidth = textfield.$TextField[
          3
          /* textFieldWidth */
        ];
        if (isNaN(textFieldWidth)) {
          textFieldWidth = textfield.textWidth;
        }
        var halign = TextFieldUtils2.$getHalign(textfield);
        x -= halign * (textFieldWidth - lineElement.width);
        var lineW = 0;
        for (var i2 = 0; i2 < lineElement.elements.length; i2++) {
          var iwTE = lineElement.elements[i2];
          if (lineW + iwTE.width <= x) {
            lineW += iwTE.width;
          } else if (lineW < x) {
            return { "lineIndex": line - 1, "textElementIndex": i2 };
          }
        }
        return null;
      };
      TextFieldUtils2.$getScrollNum = function(textfield) {
        var scrollNum = 1;
        if (textfield.$TextField[
          30
          /* multiline */
        ]) {
          var height = textfield.height;
          var size = textfield.size;
          var lineSpacing = textfield.lineSpacing;
          scrollNum = Math.floor(height / (size + lineSpacing));
          var leftH = height - (size + lineSpacing) * scrollNum;
          if (leftH > size / 2) {
            scrollNum++;
          }
        }
        return scrollNum;
      };
      return TextFieldUtils2;
    })();
    egret2.TextFieldUtils = TextFieldUtils;
    __reflect(TextFieldUtils.prototype, "egret.TextFieldUtils");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    /* @__PURE__ */ (function(sys2) {
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var VerticalAlign = (function() {
      function VerticalAlign2() {
      }
      VerticalAlign2.TOP = "top";
      VerticalAlign2.BOTTOM = "bottom";
      VerticalAlign2.MIDDLE = "middle";
      VerticalAlign2.JUSTIFY = "justify";
      VerticalAlign2.CONTENT_JUSTIFY = "contentJustify";
      return VerticalAlign2;
    })();
    egret2.VerticalAlign = VerticalAlign;
    __reflect(VerticalAlign.prototype, "egret.VerticalAlign");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Base64Util = (function() {
      function Base64Util2() {
      }
      Base64Util2.encode = function(arraybuffer) {
        var bytes2 = new Uint8Array(arraybuffer);
        var len = bytes2.length;
        var base64 = "";
        for (var i2 = 0; i2 < len; i2 += 3) {
          base64 += chars[bytes2[i2] >> 2];
          base64 += chars[(bytes2[i2] & 3) << 4 | bytes2[i2 + 1] >> 4];
          base64 += chars[(bytes2[i2 + 1] & 15) << 2 | bytes2[i2 + 2] >> 6];
          base64 += chars[bytes2[i2 + 2] & 63];
        }
        if (len % 3 === 2) {
          base64 = base64.substring(0, base64.length - 1) + "=";
        } else if (len % 3 === 1) {
          base64 = base64.substring(0, base64.length - 2) + "==";
        }
        return base64;
      };
      Base64Util2.decode = function(base64) {
        var bufferLength = base64.length * 0.75;
        var len = base64.length;
        var p = 0;
        var encoded1 = 0;
        var encoded2 = 0;
        var encoded3 = 0;
        var encoded4 = 0;
        if (base64[base64.length - 1] === "=") {
          bufferLength--;
          if (base64[base64.length - 2] === "=") {
            bufferLength--;
          }
        }
        var arraybuffer = new ArrayBuffer(bufferLength), bytes2 = new Uint8Array(arraybuffer);
        for (var i2 = 0; i2 < len; i2 += 4) {
          encoded1 = lookup[base64.charCodeAt(i2)];
          encoded2 = lookup[base64.charCodeAt(i2 + 1)];
          encoded3 = lookup[base64.charCodeAt(i2 + 2)];
          encoded4 = lookup[base64.charCodeAt(i2 + 3)];
          bytes2[p++] = encoded1 << 2 | encoded2 >> 4;
          bytes2[p++] = (encoded2 & 15) << 4 | encoded3 >> 2;
          bytes2[p++] = (encoded3 & 3) << 6 | encoded4 & 63;
        }
        return arraybuffer;
      };
      return Base64Util2;
    })();
    egret2.Base64Util = Base64Util;
    __reflect(Base64Util.prototype, "egret.Base64Util");
  })(egret || (egret = {}));
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var lookup = new Uint8Array(256);
  for (var i = 0; i < chars.length; i++) {
    lookup[chars.charCodeAt(i)] = i;
  }
  var egret;
  (function(egret2) {
    var Endian = (function() {
      function Endian2() {
      }
      Endian2.LITTLE_ENDIAN = "littleEndian";
      Endian2.BIG_ENDIAN = "bigEndian";
      return Endian2;
    })();
    egret2.Endian = Endian;
    __reflect(Endian.prototype, "egret.Endian");
    var ByteArray = (function() {
      function ByteArray2(buffer, bufferExtSize) {
        if (bufferExtSize === void 0) {
          bufferExtSize = 0;
        }
        this.bufferExtSize = 0;
        this.EOF_byte = -1;
        this.EOF_code_point = -1;
        if (bufferExtSize < 0) {
          bufferExtSize = 0;
        }
        this.bufferExtSize = bufferExtSize;
        var bytes2, wpos = 0;
        if (buffer) {
          var uint8 = void 0;
          if (buffer instanceof Uint8Array) {
            uint8 = buffer;
            wpos = buffer.length;
          } else {
            wpos = buffer.byteLength;
            uint8 = new Uint8Array(buffer);
          }
          if (bufferExtSize == 0) {
            bytes2 = new Uint8Array(wpos);
          } else {
            var multi = (wpos / bufferExtSize | 0) + 1;
            bytes2 = new Uint8Array(multi * bufferExtSize);
          }
          bytes2.set(uint8);
        } else {
          bytes2 = new Uint8Array(bufferExtSize);
        }
        this.write_position = wpos;
        this._position = 0;
        this._bytes = bytes2;
        this.data = new DataView(bytes2.buffer);
        this.endian = Endian.BIG_ENDIAN;
      }
      Object.defineProperty(ByteArray2.prototype, "endian", {
        /**
         * Changes or reads the byte order; egret.EndianConst.BIG_ENDIAN or egret.EndianConst.LITTLE_EndianConst.
         * @default egret.EndianConst.BIG_ENDIAN
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 更改或读取数据的字节顺序；egret.EndianConst.BIG_ENDIAN 或 egret.EndianConst.LITTLE_ENDIAN。
         * @default egret.EndianConst.BIG_ENDIAN
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$endian == 0 ? Endian.LITTLE_ENDIAN : Endian.BIG_ENDIAN;
        },
        set: function(value) {
          this.$endian = value == Endian.LITTLE_ENDIAN ? 0 : 1;
        },
        enumerable: true,
        configurable: true
      });
      ByteArray2.prototype.setArrayBuffer = function(buffer) {
      };
      Object.defineProperty(ByteArray2.prototype, "readAvailable", {
        /**
         * 可读的剩余字节数
         *
         * @returns
         *
         * @memberOf ByteArray
         */
        get: function() {
          return this.write_position - this._position;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "buffer", {
        get: function() {
          return this.data.buffer.slice(0, this.write_position);
        },
        /**
         * @private
         */
        set: function(value) {
          var wpos = value.byteLength;
          var uint8 = new Uint8Array(value);
          var bufferExtSize = this.bufferExtSize;
          var bytes2;
          if (bufferExtSize == 0) {
            bytes2 = new Uint8Array(wpos);
          } else {
            var multi = (wpos / bufferExtSize | 0) + 1;
            bytes2 = new Uint8Array(multi * bufferExtSize);
          }
          bytes2.set(uint8);
          this.write_position = wpos;
          this._bytes = bytes2;
          this.data = new DataView(bytes2.buffer);
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "rawBuffer", {
        get: function() {
          return this.data.buffer;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "bytes", {
        get: function() {
          return this._bytes;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "dataView", {
        /**
         * @private
         * @version Egret 2.4
         * @platform Web,Native
         */
        get: function() {
          return this.data;
        },
        /**
         * @private
         */
        set: function(value) {
          this.buffer = value.buffer;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "bufferOffset", {
        /**
         * @private
         */
        get: function() {
          return this.data.byteOffset;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "position", {
        /**
         * The current position of the file pointer (in bytes) to move or return to the ByteArray object. The next time you start reading reading method call in this position, or will start writing in this position next time call a write method.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 将文件指针的当前位置（以字节为单位）移动或返回到 ByteArray 对象中。下一次调用读取方法时将在此位置开始读取，或者下一次调用写入方法时将在此位置开始写入。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._position;
        },
        set: function(value) {
          this._position = value;
          if (value > this.write_position) {
            this.write_position = value;
          }
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(ByteArray2.prototype, "length", {
        /**
         * The length of the ByteArray object (in bytes).
                  * If the length is set to be larger than the current length, the right-side zero padding byte array.
                  * If the length is set smaller than the current length, the byte array is truncated.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * ByteArray 对象的长度（以字节为单位）。
         * 如果将长度设置为大于当前长度的值，则用零填充字节数组的右侧。
         * 如果将长度设置为小于当前长度的值，将会截断该字节数组。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.write_position;
        },
        set: function(value) {
          this.write_position = value;
          if (this.data.byteLength > value) {
            this._position = value;
          }
          this._validateBuffer(value);
        },
        enumerable: true,
        configurable: true
      });
      ByteArray2.prototype._validateBuffer = function(value) {
        if (this.data.byteLength < value) {
          var be = this.bufferExtSize;
          var tmp = void 0;
          if (be == 0) {
            tmp = new Uint8Array(value);
          } else {
            var nLen = ((value / be >> 0) + 1) * be;
            tmp = new Uint8Array(nLen);
          }
          tmp.set(this._bytes);
          this._bytes = tmp;
          this.data = new DataView(tmp.buffer);
        }
      };
      Object.defineProperty(ByteArray2.prototype, "bytesAvailable", {
        /**
         * The number of bytes that can be read from the current position of the byte array to the end of the array data.
         * When you access a ByteArray object, the bytesAvailable property in conjunction with the read methods each use to make sure you are reading valid data.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 可从字节数组的当前位置到数组末尾读取的数据的字节数。
         * 每次访问 ByteArray 对象时，将 bytesAvailable 属性与读取方法结合使用，以确保读取有效的数据。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.data.byteLength - this._position;
        },
        enumerable: true,
        configurable: true
      });
      ByteArray2.prototype.clear = function() {
        var buffer = new ArrayBuffer(this.bufferExtSize);
        this.data = new DataView(buffer);
        this._bytes = new Uint8Array(buffer);
        this._position = 0;
        this.write_position = 0;
      };
      ByteArray2.prototype.readBoolean = function() {
        if (this.validate(
          1
          /* SIZE_OF_BOOLEAN */
        ))
          return !!this._bytes[this.position++];
      };
      ByteArray2.prototype.readByte = function() {
        if (this.validate(
          1
          /* SIZE_OF_INT8 */
        ))
          return this.data.getInt8(this.position++);
      };
      ByteArray2.prototype.readBytes = function(bytes2, offset, length) {
        if (offset === void 0) {
          offset = 0;
        }
        if (length === void 0) {
          length = 0;
        }
        if (!bytes2) {
          return;
        }
        var pos = this._position;
        var available = this.write_position - pos;
        if (available < 0) {
          egret2.$error(1025);
          return;
        }
        if (length == 0) {
          length = available;
        } else if (length > available) {
          egret2.$error(1025);
          return;
        }
        var position = bytes2._position;
        bytes2._position = 0;
        bytes2.validateBuffer(offset + length);
        bytes2._position = position;
        bytes2._bytes.set(this._bytes.subarray(pos, pos + length), offset);
        this.position += length;
      };
      ByteArray2.prototype.readDouble = function() {
        if (this.validate(
          8
          /* SIZE_OF_FLOAT64 */
        )) {
          var value = this.data.getFloat64(
            this._position,
            this.$endian == 0
            /* LITTLE_ENDIAN */
          );
          this.position += 8;
          return value;
        }
      };
      ByteArray2.prototype.readFloat = function() {
        if (this.validate(
          4
          /* SIZE_OF_FLOAT32 */
        )) {
          var value = this.data.getFloat32(
            this._position,
            this.$endian == 0
            /* LITTLE_ENDIAN */
          );
          this.position += 4;
          return value;
        }
      };
      ByteArray2.prototype.readInt = function() {
        if (this.validate(
          4
          /* SIZE_OF_INT32 */
        )) {
          var value = this.data.getInt32(
            this._position,
            this.$endian == 0
            /* LITTLE_ENDIAN */
          );
          this.position += 4;
          return value;
        }
      };
      ByteArray2.prototype.readShort = function() {
        if (this.validate(
          2
          /* SIZE_OF_INT16 */
        )) {
          var value = this.data.getInt16(
            this._position,
            this.$endian == 0
            /* LITTLE_ENDIAN */
          );
          this.position += 2;
          return value;
        }
      };
      ByteArray2.prototype.readUnsignedByte = function() {
        if (this.validate(
          1
          /* SIZE_OF_UINT8 */
        ))
          return this._bytes[this.position++];
      };
      ByteArray2.prototype.readUnsignedInt = function() {
        if (this.validate(
          4
          /* SIZE_OF_UINT32 */
        )) {
          var value = this.data.getUint32(
            this._position,
            this.$endian == 0
            /* LITTLE_ENDIAN */
          );
          this.position += 4;
          return value;
        }
      };
      ByteArray2.prototype.readUnsignedShort = function() {
        if (this.validate(
          2
          /* SIZE_OF_UINT16 */
        )) {
          var value = this.data.getUint16(
            this._position,
            this.$endian == 0
            /* LITTLE_ENDIAN */
          );
          this.position += 2;
          return value;
        }
      };
      ByteArray2.prototype.readUTF = function() {
        var length = this.readUnsignedShort();
        if (length > 0) {
          return this.readUTFBytes(length);
        } else {
          return "";
        }
      };
      ByteArray2.prototype.readUTFBytes = function(length) {
        if (!this.validate(length)) {
          return;
        }
        var data = this.data;
        var bytes2 = new Uint8Array(data.buffer, data.byteOffset + this._position, length);
        this.position += length;
        return this.decodeUTF8(bytes2);
      };
      ByteArray2.prototype.writeBoolean = function(value) {
        this.validateBuffer(
          1
          /* SIZE_OF_BOOLEAN */
        );
        this._bytes[this.position++] = +value;
      };
      ByteArray2.prototype.writeByte = function(value) {
        this.validateBuffer(
          1
          /* SIZE_OF_INT8 */
        );
        this._bytes[this.position++] = value & 255;
      };
      ByteArray2.prototype.writeBytes = function(bytes2, offset, length) {
        if (offset === void 0) {
          offset = 0;
        }
        if (length === void 0) {
          length = 0;
        }
        var writeLength;
        if (offset < 0) {
          return;
        }
        if (length < 0) {
          return;
        } else if (length == 0) {
          writeLength = bytes2.length - offset;
        } else {
          writeLength = Math.min(bytes2.length - offset, length);
        }
        if (writeLength > 0) {
          this.validateBuffer(writeLength);
          this._bytes.set(bytes2._bytes.subarray(offset, offset + writeLength), this._position);
          this.position = this._position + writeLength;
        }
      };
      ByteArray2.prototype.writeDouble = function(value) {
        this.validateBuffer(
          8
          /* SIZE_OF_FLOAT64 */
        );
        this.data.setFloat64(
          this._position,
          value,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 8;
      };
      ByteArray2.prototype.writeFloat = function(value) {
        this.validateBuffer(
          4
          /* SIZE_OF_FLOAT32 */
        );
        this.data.setFloat32(
          this._position,
          value,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 4;
      };
      ByteArray2.prototype.writeInt = function(value) {
        this.validateBuffer(
          4
          /* SIZE_OF_INT32 */
        );
        this.data.setInt32(
          this._position,
          value,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 4;
      };
      ByteArray2.prototype.writeShort = function(value) {
        this.validateBuffer(
          2
          /* SIZE_OF_INT16 */
        );
        this.data.setInt16(
          this._position,
          value,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 2;
      };
      ByteArray2.prototype.writeUnsignedInt = function(value) {
        this.validateBuffer(
          4
          /* SIZE_OF_UINT32 */
        );
        this.data.setUint32(
          this._position,
          value,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 4;
      };
      ByteArray2.prototype.writeUnsignedShort = function(value) {
        this.validateBuffer(
          2
          /* SIZE_OF_UINT16 */
        );
        this.data.setUint16(
          this._position,
          value,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 2;
      };
      ByteArray2.prototype.writeUTF = function(value) {
        var utf8bytes = this.encodeUTF8(value);
        var length = utf8bytes.length;
        this.validateBuffer(2 + length);
        this.data.setUint16(
          this._position,
          length,
          this.$endian == 0
          /* LITTLE_ENDIAN */
        );
        this.position += 2;
        this._writeUint8Array(utf8bytes, false);
      };
      ByteArray2.prototype.writeUTFBytes = function(value) {
        this._writeUint8Array(this.encodeUTF8(value));
      };
      ByteArray2.prototype.toString = function() {
        return "[ByteArray] length:" + this.length + ", bytesAvailable:" + this.bytesAvailable;
      };
      ByteArray2.prototype._writeUint8Array = function(bytes2, validateBuffer) {
        if (validateBuffer === void 0) {
          validateBuffer = true;
        }
        var pos = this._position;
        var npos = pos + bytes2.length;
        if (validateBuffer) {
          this.validateBuffer(npos);
        }
        this.bytes.set(bytes2, pos);
        this.position = npos;
      };
      ByteArray2.prototype.validate = function(len) {
        var bl = this._bytes.length;
        if (bl > 0 && this._position + len <= bl) {
          return true;
        } else {
          egret2.$error(1025);
        }
      };
      ByteArray2.prototype.validateBuffer = function(len) {
        this.write_position = len > this.write_position ? len : this.write_position;
        len += this._position;
        this._validateBuffer(len);
      };
      ByteArray2.prototype.encodeUTF8 = function(str) {
        var pos = 0;
        var codePoints = this.stringToCodePoints(str);
        var outputBytes = [];
        while (codePoints.length > pos) {
          var code_point = codePoints[pos++];
          if (this.inRange(code_point, 55296, 57343)) {
            this.encoderError(code_point);
          } else if (this.inRange(code_point, 0, 127)) {
            outputBytes.push(code_point);
          } else {
            var count = void 0, offset = void 0;
            if (this.inRange(code_point, 128, 2047)) {
              count = 1;
              offset = 192;
            } else if (this.inRange(code_point, 2048, 65535)) {
              count = 2;
              offset = 224;
            } else if (this.inRange(code_point, 65536, 1114111)) {
              count = 3;
              offset = 240;
            }
            outputBytes.push(this.div(code_point, Math.pow(64, count)) + offset);
            while (count > 0) {
              var temp = this.div(code_point, Math.pow(64, count - 1));
              outputBytes.push(128 + temp % 64);
              count -= 1;
            }
          }
        }
        return new Uint8Array(outputBytes);
      };
      ByteArray2.prototype.decodeUTF8 = function(data) {
        var fatal = false;
        var pos = 0;
        var result = "";
        var code_point;
        var utf8_code_point = 0;
        var utf8_bytes_needed = 0;
        var utf8_bytes_seen = 0;
        var utf8_lower_boundary = 0;
        while (data.length > pos) {
          var _byte = data[pos++];
          if (_byte == this.EOF_byte) {
            if (utf8_bytes_needed != 0) {
              code_point = this.decoderError(fatal);
            } else {
              code_point = this.EOF_code_point;
            }
          } else {
            if (utf8_bytes_needed == 0) {
              if (this.inRange(_byte, 0, 127)) {
                code_point = _byte;
              } else {
                if (this.inRange(_byte, 194, 223)) {
                  utf8_bytes_needed = 1;
                  utf8_lower_boundary = 128;
                  utf8_code_point = _byte - 192;
                } else if (this.inRange(_byte, 224, 239)) {
                  utf8_bytes_needed = 2;
                  utf8_lower_boundary = 2048;
                  utf8_code_point = _byte - 224;
                } else if (this.inRange(_byte, 240, 244)) {
                  utf8_bytes_needed = 3;
                  utf8_lower_boundary = 65536;
                  utf8_code_point = _byte - 240;
                } else {
                  this.decoderError(fatal);
                }
                utf8_code_point = utf8_code_point * Math.pow(64, utf8_bytes_needed);
                code_point = null;
              }
            } else if (!this.inRange(_byte, 128, 191)) {
              utf8_code_point = 0;
              utf8_bytes_needed = 0;
              utf8_bytes_seen = 0;
              utf8_lower_boundary = 0;
              pos--;
              code_point = this.decoderError(fatal, _byte);
            } else {
              utf8_bytes_seen += 1;
              utf8_code_point = utf8_code_point + (_byte - 128) * Math.pow(64, utf8_bytes_needed - utf8_bytes_seen);
              if (utf8_bytes_seen !== utf8_bytes_needed) {
                code_point = null;
              } else {
                var cp = utf8_code_point;
                var lower_boundary = utf8_lower_boundary;
                utf8_code_point = 0;
                utf8_bytes_needed = 0;
                utf8_bytes_seen = 0;
                utf8_lower_boundary = 0;
                if (this.inRange(cp, lower_boundary, 1114111) && !this.inRange(cp, 55296, 57343)) {
                  code_point = cp;
                } else {
                  code_point = this.decoderError(fatal, _byte);
                }
              }
            }
          }
          if (code_point !== null && code_point !== this.EOF_code_point) {
            if (code_point <= 65535) {
              if (code_point > 0)
                result += String.fromCharCode(code_point);
            } else {
              code_point -= 65536;
              result += String.fromCharCode(55296 + (code_point >> 10 & 1023));
              result += String.fromCharCode(56320 + (code_point & 1023));
            }
          }
        }
        return result;
      };
      ByteArray2.prototype.encoderError = function(code_point) {
        egret2.$error(1026, code_point);
      };
      ByteArray2.prototype.decoderError = function(fatal, opt_code_point) {
        if (fatal) {
          egret2.$error(1027);
        }
        return opt_code_point || 65533;
      };
      ByteArray2.prototype.inRange = function(a, min, max) {
        return min <= a && a <= max;
      };
      ByteArray2.prototype.div = function(n, d) {
        return Math.floor(n / d);
      };
      ByteArray2.prototype.stringToCodePoints = function(string) {
        var cps = [];
        var i2 = 0, n = string.length;
        while (i2 < string.length) {
          var c = string.charCodeAt(i2);
          if (!this.inRange(c, 55296, 57343)) {
            cps.push(c);
          } else if (this.inRange(c, 56320, 57343)) {
            cps.push(65533);
          } else {
            if (i2 == n - 1) {
              cps.push(65533);
            } else {
              var d = string.charCodeAt(i2 + 1);
              if (this.inRange(d, 56320, 57343)) {
                var a = c & 1023;
                var b = d & 1023;
                i2 += 1;
                cps.push(65536 + (a << 10) + b);
              } else {
                cps.push(65533);
              }
            }
          }
          i2 += 1;
        }
        return cps;
      };
      return ByteArray2;
    })();
    egret2.ByteArray = ByteArray;
    __reflect(ByteArray.prototype, "egret.ByteArray");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.BitmapFillMode = {
      /**
       * Repeat the bitmap to fill area.
       * @version Egret 2.4
       * @platform Web
       * @language en_US
       */
      /**
       * 重复位图以填充区域。
       * @version Egret 2.4
       * @platform Web
       * @language zh_CN
       */
      REPEAT: "repeat",
      /**
       * Scale bitmap fill to fill area.
       * @version Egret 2.4
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 位图填充拉伸以填充区域。
       * @version Egret 2.4
       * @platform Web,Native
       * @language zh_CN
       */
      SCALE: "scale",
      /**
       * The bitmap ends at the edge of the region.
       * @version Egret 2.4
       * @platform Web,Native
       * @language en_US
       */
      /**
       * 在区域的边缘处截断不显示位图。
       * @version Egret 2.4
       * @platform Web,Native
       * @language zh_CN
       */
      CLIP: "clip"
    };
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function registerClass(classDefinition, className, interfaceNames) {
      if (true) {
        if (!classDefinition) {
          egret2.$error(1003, "classDefinition");
        }
        if (!classDefinition.prototype) {
          egret2.$error(1012, "classDefinition");
        }
        if (className === void 0) {
          egret2.$error(1003, "className");
        }
      }
      var prototype = classDefinition.prototype;
      Object.defineProperty(prototype, "__class__", {
        value: className,
        enumerable: false,
        writable: true
      });
      var types = [className];
      if (interfaceNames) {
        types = types.concat(interfaceNames);
      }
      var superTypes = prototype.__types__;
      if (prototype.__types__) {
        var length_8 = superTypes.length;
        for (var i2 = 0; i2 < length_8; i2++) {
          var name_1 = superTypes[i2];
          if (types.indexOf(name_1) == -1) {
            types.push(name_1);
          }
        }
      }
      Object.defineProperty(prototype, "__types__", {
        value: types,
        enumerable: false,
        writable: true
      });
    }
    egret2.registerClass = registerClass;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Stage = (function(_super) {
      __extends(Stage2, _super);
      function Stage2() {
        var _this = _super.call(this) || this;
        _this.$stageWidth = 0;
        _this.$stageHeight = 0;
        _this.$scaleMode = egret2.StageScaleMode.SHOW_ALL;
        _this.$orientation = egret2.OrientationMode.AUTO;
        _this.$maxTouches = 99;
        _this.$stage = _this;
        _this.$nestLevel = 1;
        return _this;
      }
      Stage2.prototype.createNativeDisplayObject = function() {
        this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
          13
          /* STAGE */
        );
      };
      Object.defineProperty(Stage2.prototype, "frameRate", {
        /**
         * Gets and sets the frame rate of the stage. The frame rate is defined as frames per second. Valid range for the
         * frame rate is from 0.01 to 1000 frames per second.<br/>
         * Note: setting the frameRate property of one Stage object changes the frame rate for all Stage objects
         * @default 30
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 获取并设置舞台的帧速率。帧速率是指每秒显示的帧数。帧速率的有效范围为每秒 0.01 到 60 个帧。<br/>
         * 注意: 修改任何一个Stage的frameRate属性都会同步修改其他Stage的帧率。
         * @default 30
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return egret2.ticker.$frameRate;
        },
        set: function(value) {
          egret2.ticker.$setFrameRate(value);
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Stage2.prototype, "stageWidth", {
        /**
         * Indicates the width of the stage, in pixels.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 舞台的当前宽度（以像素为单位）。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$stageWidth;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Stage2.prototype, "stageHeight", {
        /**
         * Indicates the height of the stage, in pixels.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 舞台的当前高度（以像素为单位）。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this.$stageHeight;
        },
        enumerable: true,
        configurable: true
      });
      Stage2.prototype.invalidate = function() {
        egret2.sys.$invalidateRenderFlag = true;
      };
      Stage2.prototype.registerImplementation = function(interfaceName, instance) {
        egret2.registerImplementation(interfaceName, instance);
      };
      Stage2.prototype.getImplementation = function(interfaceName) {
        return egret2.getImplementation(interfaceName);
      };
      Object.defineProperty(Stage2.prototype, "scaleMode", {
        /**
         * A StageScaleMode class that specifies which scale mode to use. The following are valid values:<br/>
         * <ul>
         * <li>StageScaleMode.EXACT_FIT -- The entire application be visible in the specified area without trying to preserve the original aspect ratio. Distortion can occur, the application may be stretched or compressed.</li>
         * <li>StageScaleMode.SHOW_ALL -- The entire application is visible in the specified area without distortion while maintaining the application of the original aspect ratio. Applications may display border.</li>
         * <li>StageScaleMode.NO_SCALE -- The size of the entire application is fixed, so that even if the size of the player window changes, it remains unchanged. If the player window is smaller than the content, it may do some trimming.</li>
         * <li>StageScaleMode.NO_BORDER -- Keep the original aspect ratio scaling application content, after scaling a narrow direction of application content to fill the viewport players on both sides in the other direction may exceed the viewport and the player is cut.</li>
         * <li>StageScaleMode.FIXED_WIDTH -- Keep the original aspect ratio scaling application content, after scaling application content in the horizontal and vertical directions to fill the viewport player, but only to keep the contents of the original application constant width, height may change.</li>
         * <li>StageScaleMode.FIXED_HEIGHT -- Keep the original aspect ratio scaling application content, after scaling application content in the horizontal and vertical directions to fill the viewport player, but only to keep the contents of the original application constant height, width may change.</li>
         * </ul>
         * @default egret.StageScaleMode.SHOW_ALL
         * @language en_US
         */
        /**
         * 一个 StageScaleMode 类中指定要使用哪种缩放模式的值。以下是有效值：<br/>
         * <ul>
         * <li>StageScaleMode.EXACT_FIT -- 整个应用程序在指定区域中可见，但不尝试保持原始高宽比。可能会发生扭曲，应用程序可能会拉伸或压缩显示。</li>
         * <li>StageScaleMode.SHOW_ALL -- 整个应用程序在指定区域中可见，且不发生扭曲，同时保持应用程序的原始高宽比。应用程序的可能会显示边框。</li>
         * <li>StageScaleMode.NO_SCALE -- 整个应用程序的大小固定，因此，即使播放器窗口的大小更改，它也会保持不变。如果播放器窗口比内容小，则可能进行一些裁切。</li>
         * <li>StageScaleMode.NO_BORDER -- 保持原始宽高比缩放应用程序内容，缩放后应用程序内容的较窄方向填满播放器视口，另一个方向的两侧可能会超出播放器视口而被裁切。</li>
         * <li>StageScaleMode.FIXED_WIDTH -- 保持原始宽高比缩放应用程序内容，缩放后应用程序内容在水平和垂直方向都填满播放器视口，但只保持应用程序内容的原始宽度不变，高度可能会改变。</li>
         * <li>StageScaleMode.FIXED_HEIGHT -- 保持原始宽高比缩放应用程序内容，缩放后应用程序内容在水平和垂直方向都填满播放器视口，但只保持应用程序内容的原始高度不变，宽度可能会改变。</li>
         * </ul>
         * @default egret.StageScaleMode.SHOW_ALL
         * @language zh_CN
         */
        get: function() {
          return this.$scaleMode;
        },
        set: function(value) {
          if (this.$scaleMode == value) {
            return;
          }
          this.$scaleMode = value;
          this.$screen.updateScreenSize();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Stage2.prototype, "orientation", {
        /**
         * Horizontal and vertical screen display screen, can only be set under the current Native in the configuration file. A egret.OrientationMode class that specifies which display mode to use. The following are valid values:<br/>
         * <ul>
         * <li>egret.OrientationMode.AUTO -- Always follow the direction of application display screen, always guaranteed by the look down.</li>
         * <li>egret.OrientationMode.PORTRAIT -- Applications remain portrait mode, namely horizontal screen look, the screen from left to right.</li>
         * <li>egret.OrientationMode.LANDSCAPE -- Applications remain horizontal screen mode, namely vertical screen, the screen from right to left.</li>
         * <li>egret.OrientationMode.LANDSCAPE_FLIPPED -- Applications remain horizontal screen mode, namely vertical screen, the screen from left to right.</li>
         * </ul>
         * @platform Web
         * @version 2.4
         * @language en_US
         */
        /**
         * 屏幕横竖屏显示方式，目前 Native 下只能在配置文件里设置。一个 egret.OrientationMode 类中指定要使用哪种显示方式。以下是有效值：<br/>
         * <ul>
         * <li>egret.OrientationMode.AUTO -- 应用始终跟随屏幕的方向显示，始终保证由上往下看。</li>
         * <li>egret.OrientationMode.PORTRAIT -- 应用始终保持竖屏模式，即横屏看时，屏幕由左往右看。</li>
         * <li>egret.OrientationMode.LANDSCAPE -- 应用始终保持横屏模式，即竖屏看时，屏幕显示由右往左。</li>
         * <li>egret.OrientationMode.LANDSCAPE_FLIPPED -- 应用始终保持横屏模式，即竖屏看时，屏幕显示由左往右。</li>
         * </ul>
         * @platform Web
         * @version 2.4
         * @language zh_CN
         */
        get: function() {
          return this.$orientation;
        },
        set: function(value) {
          if (this.$orientation == value) {
            return;
          }
          this.$orientation = value;
          this.$screen.updateScreenSize();
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Stage2.prototype, "textureScaleFactor", {
        /**
         * Draw texture zoom ratio
         * @default 1
         * @language en_US
         */
        /**
         * 绘制纹理的缩放比率，默认值为1
         * @default 1
         * @language zh_CN
         */
        get: function() {
          return egret2.$TextureScaleFactor;
        },
        set: function(value) {
          egret2.$TextureScaleFactor = value;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Stage2.prototype, "maxTouches", {
        /**
         * Set the number of screens can simultaneously touch. Above this amount will not be triggered in response.
         * @default 99
         * @language en_US
         */
        /**
         * 设置屏幕同时可以触摸的数量。高于这个数量将不会被触发响应。
         * @default 99
         * @language zh_CN
         */
        get: function() {
          return this.$maxTouches;
        },
        set: function(value) {
          if (this.$maxTouches == value) {
            return;
          }
          this.$maxTouches = value;
          this.$screen.updateMaxTouches();
        },
        enumerable: true,
        configurable: true
      });
      Stage2.prototype.setContentSize = function(width, height) {
        this.$screen.setContentSize(width, height);
      };
      return Stage2;
    })(egret2.DisplayObjectContainer);
    egret2.Stage = Stage;
    __reflect(Stage.prototype, "egret.Stage");
    if (true) {
      egret2.$markCannotUse(Stage, "alpha", 1);
      egret2.$markCannotUse(Stage, "visible", true);
      egret2.$markCannotUse(Stage, "x", 0);
      egret2.$markCannotUse(Stage, "y", 0);
      egret2.$markCannotUse(Stage, "scaleX", 1);
      egret2.$markCannotUse(Stage, "scaleY", 1);
      egret2.$markCannotUse(Stage, "rotation", 0);
      egret2.$markCannotUse(Stage, "cacheAsBitmap", false);
      egret2.$markCannotUse(Stage, "scrollRect", null);
      egret2.$markCannotUse(Stage, "filters", null);
      egret2.$markCannotUse(Stage, "blendMode", null);
      egret2.$markCannotUse(Stage, "touchEnabled", true);
      egret2.$markCannotUse(Stage, "matrix", null);
    }
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var Logger = (function() {
      function Logger2() {
      }
      Object.defineProperty(Logger2, "logLevel", {
        /**
         * Set the current need to open the log level. Grade level are: ALL <DEBUG <INFO <WARN <ERROR <OFF<br/>
         * This feature is only in DEBUG mode to take effect. <br/>
         * <Ul>
         * <Li> Logger.ALL - all levels of log can be printed out. </ li>
         * <Li> Logger.DEBUG - print debug, info, log, warn, error. </ li>
         * <Li> Logger.INFO - print info, log, warn, error. </ li>
         * <Li> Logger.WARN - can print warn, error. </ li>
         * <Li> Logger.ERROR - You can print error. </ li>
         * <Li> Logger.OFF - all closed. </ li>
         * </ Ul>
         *param LogType from this level to start printing.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 设置当前需要开启的log级别。级别等级分别为：ALL < DEBUG < INFO < WARN < ERROR < OFF<br/>
         * 此功能只在 DEBUG 模式下才生效。<br/>
         * <ul>
         * <li>Logger.ALL -- 所有等级的log都可以打印出来。</li>
         * <li>Logger.DEBUG -- 可以打印debug、info、log、warn、error。</li>
         * <li>Logger.INFO -- 可以打印info、log、warn、error。</li>
         * <li>Logger.WARN -- 可以打印warn、error。</li>
         * <li>Logger.ERROR -- 可以打印error。</li>
         * <li>Logger.OFF -- 全部关闭。</li>
         * </ul>
         * @param logType 从这个等级开始打印。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        set: function(logType) {
        },
        enumerable: true,
        configurable: true
      });
      Logger2.ALL = "all";
      Logger2.DEBUG = "debug";
      Logger2.INFO = "info";
      Logger2.WARN = "warn";
      Logger2.ERROR = "error";
      Logger2.OFF = "off";
      return Logger2;
    })();
    egret2.Logger = Logger;
    __reflect(Logger.prototype, "egret.Logger");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var NumberUtils = (function() {
      function NumberUtils2() {
      }
      NumberUtils2.isNumber = function(value) {
        return typeof value === "number" && !isNaN(value);
      };
      NumberUtils2.sin = function(value) {
        var valueFloor = Math.floor(value);
        var valueCeil = valueFloor + 1;
        var resultFloor = NumberUtils2.sinInt(valueFloor);
        if (valueFloor == value) {
          return resultFloor;
        }
        var resultCeil = NumberUtils2.sinInt(valueCeil);
        return (value - valueFloor) * resultCeil + (valueCeil - value) * resultFloor;
      };
      NumberUtils2.sinInt = function(value) {
        value = value % 360;
        if (value < 0) {
          value += 360;
        }
        return egret_sin_map[value];
      };
      NumberUtils2.cos = function(value) {
        var valueFloor = Math.floor(value);
        var valueCeil = valueFloor + 1;
        var resultFloor = NumberUtils2.cosInt(valueFloor);
        if (valueFloor == value) {
          return resultFloor;
        }
        var resultCeil = NumberUtils2.cosInt(valueCeil);
        return (value - valueFloor) * resultCeil + (valueCeil - value) * resultFloor;
      };
      NumberUtils2.cosInt = function(value) {
        value = value % 360;
        if (value < 0) {
          value += 360;
        }
        return egret_cos_map[value];
      };
      NumberUtils2.convertStringToHashCode = function(str) {
        if (str.length === 0) {
          return 0;
        }
        var hash = 0;
        for (var i2 = 0, length_9 = str.length; i2 < length_9; ++i2) {
          var chr = str.charCodeAt(i2);
          hash = (hash << 5) - hash + chr;
          hash |= 0;
        }
        return hash;
      };
      return NumberUtils2;
    })();
    egret2.NumberUtils = NumberUtils;
    __reflect(NumberUtils.prototype, "egret.NumberUtils");
  })(egret || (egret = {}));
  var egret_sin_map = {};
  var egret_cos_map = {};
  var DEG_TO_RAD = Math.PI / 180;
  for (var NumberUtils_i = 0; NumberUtils_i < 360; NumberUtils_i++) {
    egret_sin_map[NumberUtils_i] = Math.sin(NumberUtils_i * DEG_TO_RAD);
    egret_cos_map[NumberUtils_i] = Math.cos(NumberUtils_i * DEG_TO_RAD);
  }
  egret_sin_map[90] = 1;
  egret_cos_map[90] = 0;
  egret_sin_map[180] = 0;
  egret_cos_map[180] = -1;
  egret_sin_map[270] = -1;
  egret_cos_map[270] = 0;
  var egret;
  (function(egret2) {
    var Timer = (function(_super) {
      __extends(Timer2, _super);
      function Timer2(delay, repeatCount) {
        if (repeatCount === void 0) {
          repeatCount = 0;
        }
        var _this = _super.call(this) || this;
        _this._delay = 0;
        _this._currentCount = 0;
        _this._running = false;
        _this.updateInterval = 1e3;
        _this.lastCount = 1e3;
        _this.lastTimeStamp = 0;
        _this.delay = delay;
        _this.repeatCount = +repeatCount | 0;
        return _this;
      }
      Object.defineProperty(Timer2.prototype, "delay", {
        /**
         * The delay between timer events, in milliseconds. A delay lower than 20 milliseconds is not recommended.<br/>
         * Note: Timer frequency is limited to 60 frames per second, meaning a delay lower than 16.6 milliseconds causes runtime problems.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 计时器事件间的延迟（以毫秒为单位）。如果在计时器正在运行时设置延迟间隔，则计时器将按相同的 repeatCount 迭代重新启动。<br/>
         * 注意：建议 delay 不要低于 20 毫秒。计时器频率不得超过 60 帧/秒，这意味着低于 16.6 毫秒的延迟可导致出现运行时问题。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._delay;
        },
        set: function(value) {
          if (value < 1) {
            value = 1;
          }
          if (this._delay == value) {
            return;
          }
          this._delay = value;
          this.lastCount = this.updateInterval = Math.round(60 * value);
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Timer2.prototype, "currentCount", {
        /**
         * The total number of times the timer has fired since it started at zero. If the timer has been reset, only the fires since the reset are counted.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 计时器从 0 开始后触发的总次数。如果已重置了计时器，则只会计入重置后的触发次数。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._currentCount;
        },
        enumerable: true,
        configurable: true
      });
      Object.defineProperty(Timer2.prototype, "running", {
        /**
         * The timer's current state; true if the timer is running, otherwise false.
         * @version Egret 2.4
         * @platform Web,Native
         * @language en_US
         */
        /**
         * 计时器的当前状态；如果计时器正在运行，则为 true，否则为 false。
         * @version Egret 2.4
         * @platform Web,Native
         * @language zh_CN
         */
        get: function() {
          return this._running;
        },
        enumerable: true,
        configurable: true
      });
      Timer2.prototype.reset = function() {
        this.stop();
        this._currentCount = 0;
      };
      Timer2.prototype.start = function() {
        if (this._running)
          return;
        this.lastCount = this.updateInterval;
        this.lastTimeStamp = egret2.getTimer();
        egret2.ticker.$startTick(this.$update, this);
        this._running = true;
      };
      Timer2.prototype.stop = function() {
        if (!this._running)
          return;
        egret2.stopTick(this.$update, this);
        this._running = false;
      };
      Timer2.prototype.$update = function(timeStamp) {
        var deltaTime = timeStamp - this.lastTimeStamp;
        if (deltaTime >= this._delay) {
          this.lastCount = this.updateInterval;
        } else {
          return false;
        }
        this.lastTimeStamp = timeStamp;
        this._currentCount++;
        var complete = this.repeatCount > 0 && this._currentCount >= this.repeatCount;
        if (this.repeatCount == 0 || this._currentCount <= this.repeatCount) {
          egret2.TimerEvent.dispatchTimerEvent(this, egret2.TimerEvent.TIMER);
        }
        if (complete) {
          this.stop();
          egret2.TimerEvent.dispatchTimerEvent(this, egret2.TimerEvent.TIMER_COMPLETE);
        }
        return false;
      };
      return Timer2;
    })(egret2.EventDispatcher);
    egret2.Timer = Timer;
    __reflect(Timer.prototype, "egret.Timer");
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    egret2.$callLaterFunctionList = [];
    egret2.$callLaterThisList = [];
    egret2.$callLaterArgsList = [];
    function callLater(method, thisObject) {
      var args = [];
      for (var _i = 2; _i < arguments.length; _i++) {
        args[_i - 2] = arguments[_i];
      }
      egret2.$callLaterFunctionList.push(method);
      egret2.$callLaterThisList.push(thisObject);
      egret2.$callLaterArgsList.push(args);
    }
    egret2.callLater = callLater;
    egret2.$callAsyncFunctionList = [];
    egret2.$callAsyncThisList = [];
    egret2.$callAsyncArgsList = [];
    function $callAsync(method, thisObject) {
      var args = [];
      for (var _i = 2; _i < arguments.length; _i++) {
        args[_i - 2] = arguments[_i];
      }
      egret2.$callAsyncFunctionList.push(method);
      egret2.$callAsyncThisList.push(thisObject);
      egret2.$callAsyncArgsList.push(args);
    }
    egret2.$callAsync = $callAsync;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function superSetter(currentClass, thisObj, type) {
      var values = [];
      for (var _i = 3; _i < arguments.length; _i++) {
        values[_i - 3] = arguments[_i];
      }
      var cla = currentClass.prototype;
      var seters;
      if (!currentClass.hasOwnProperty("__sets__")) {
        Object.defineProperty(currentClass, "__sets__", { "value": {} });
      }
      seters = currentClass["__sets__"];
      var setF = seters[type];
      if (setF) {
        return setF.apply(thisObj, values);
      }
      var d = Object.getPrototypeOf(cla);
      if (d == null) {
        return;
      }
      while (!d.hasOwnProperty(type)) {
        d = Object.getPrototypeOf(d);
        if (d == null) {
          return;
        }
      }
      setF = Object.getOwnPropertyDescriptor(d, type).set;
      seters[type] = setF;
      setF.apply(thisObj, values);
    }
    egret2.superSetter = superSetter;
    function superGetter(currentClass, thisObj, type) {
      var cla = currentClass.prototype;
      var geters;
      if (!currentClass.hasOwnProperty("__gets__")) {
        Object.defineProperty(currentClass, "__gets__", { "value": {} });
      }
      geters = currentClass["__gets__"];
      var getF = geters[type];
      if (getF) {
        return getF.call(thisObj);
      }
      var d = Object.getPrototypeOf(cla);
      if (d == null) {
        return;
      }
      while (!d.hasOwnProperty(type)) {
        d = Object.getPrototypeOf(d);
        if (d == null) {
          return;
        }
      }
      getF = Object.getOwnPropertyDescriptor(d, type).get;
      geters[type] = getF;
      return getF.call(thisObj);
    }
    egret2.superGetter = superGetter;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var getDefinitionByNameCache = {};
    function getDefinitionByName(name) {
      if (!name)
        return null;
      var definition = getDefinitionByNameCache[name];
      if (definition) {
        return definition;
      }
      var paths = name.split(".");
      var length = paths.length;
      definition = global;
      for (var i2 = 0; i2 < length; i2++) {
        var path = paths[i2];
        definition = definition[path];
        if (!definition) {
          return null;
        }
      }
      getDefinitionByNameCache[name] = definition;
      return definition;
    }
    egret2.getDefinitionByName = getDefinitionByName;
    if (true) {
      egret2["cleanCache"] = function() {
        getDefinitionByNameCache = {};
      };
    }
  })(egret || (egret = {}));
  var egret;
  /* @__PURE__ */ (function(egret2) {
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function getQualifiedClassName(value) {
      var type = typeof value;
      if (!value || type != "object" && !value.prototype) {
        return type;
      }
      var prototype = value.prototype ? value.prototype : Object.getPrototypeOf(value);
      if (prototype.hasOwnProperty("__class__")) {
        return prototype["__class__"];
      }
      var constructorString = prototype.constructor.toString().trim();
      var index = constructorString.indexOf("(");
      var className = constructorString.substring(9, index);
      Object.defineProperty(prototype, "__class__", {
        value: className,
        enumerable: false,
        writable: true
      });
      return className;
    }
    egret2.getQualifiedClassName = getQualifiedClassName;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function getQualifiedSuperclassName(value) {
      if (!value || typeof value != "object" && !value.prototype) {
        return null;
      }
      var prototype = value.prototype ? value.prototype : Object.getPrototypeOf(value);
      var superProto = Object.getPrototypeOf(prototype);
      if (!superProto) {
        return null;
      }
      var superClass = egret2.getQualifiedClassName(superProto.constructor);
      if (!superClass) {
        return null;
      }
      return superClass;
    }
    egret2.getQualifiedSuperclassName = getQualifiedSuperclassName;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function getTimer() {
      if (global.performance) {
        return global.performance.now() - egret2.sys.$START_TIME;
      }
      return Date.now() - egret2.sys.$START_TIME;
    }
    egret2.getTimer = getTimer;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function hasDefinition(name) {
      var definition = egret2.getDefinitionByName(name);
      return definition ? true : false;
    }
    egret2.hasDefinition = hasDefinition;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function is(instance, typeName) {
      if (!instance || typeof instance != "object") {
        return false;
      }
      var prototype = Object.getPrototypeOf(instance);
      var types = prototype ? prototype.__types__ : null;
      if (!types) {
        return false;
      }
      return types.indexOf(typeName) !== -1;
    }
    egret2.is = is;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function startTick(callBack, thisObject) {
      if (!callBack) {
        egret2.$error(1003, "callBack");
      }
      egret2.ticker.$startTick(callBack, thisObject);
    }
    egret2.startTick = startTick;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function stopTick(callBack, thisObject) {
      if (!callBack) {
        egret2.$error(1003, "callBack");
      }
      egret2.ticker.$stopTick(callBack, thisObject);
    }
    egret2.stopTick = stopTick;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    function toColorString(value) {
      if (value < 0)
        value = 0;
      if (value > 16777215)
        value = 16777215;
      var color = value.toString(16).toUpperCase();
      while (color.length > 6) {
        color = color.slice(1, color.length);
      }
      while (color.length < 6) {
        color = "0" + color;
      }
      return "#" + color;
    }
    egret2.toColorString = toColorString;
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var SDFData = (function() {
      function SDFData2() {
        this.charToTexture = {};
        this.yOriginTop = true;
        this.ascender = -0.8;
      }
      SDFData2.Init = function(data, baseSize, fontName, sdfTexture, sdfPadding, atlasInfo) {
        var sdfObject = new SDFData2();
        for (var i2 = 0; i2 < data.length; i2++) {
          sdfObject.charToTexture[data[i2].unicode] = data[i2];
        }
        sdfObject.fontName = fontName;
        sdfObject.sdfTexture = sdfTexture;
        sdfObject.textureWidth = sdfTexture["width"] || 2048;
        sdfObject.textureHeight = sdfTexture["height"] || 2048;
        sdfObject.sdfPadding = sdfPadding;
        sdfObject.baseSize = baseSize;
        if (atlasInfo) {
          sdfObject.yOriginTop = atlasInfo.yOrigin !== "bottom";
          if (atlasInfo.ascender !== void 0) {
            sdfObject.ascender = atlasInfo.ascender;
          }
        }
        return sdfObject;
      };
      return SDFData2;
    })();
    egret2.SDFData = SDFData;
    __reflect(SDFData.prototype, "egret.SDFData");
    var SDFShaderData = /* @__PURE__ */ (function() {
      function SDFShaderData2() {
      }
      return SDFShaderData2;
    })();
    egret2.SDFShaderData = SDFShaderData;
    __reflect(SDFShaderData.prototype, "egret.SDFShaderData");
    var SDFJsonData = /* @__PURE__ */ (function() {
      function SDFJsonData2() {
      }
      return SDFJsonData2;
    })();
    egret2.SDFJsonData = SDFJsonData;
    __reflect(SDFJsonData.prototype, "egret.SDFJsonData");
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var sys;
    (function(sys2) {
      sys2.$START_TIME = 0;
      sys2.$invalidateRenderFlag = false;
      sys2.$requestRenderingFlag = false;
      var SystemTicker = (function() {
        function SystemTicker2() {
          this.playerList = [];
          this.callBackList = [];
          this.thisObjectList = [];
          this.$frameRate = 30;
          this.lastTimeStamp = 0;
          this.costEnterFrame = 0;
          this.isPaused = false;
          if (egret2.ticker) {
            egret2.$error(1008, "egret.sys.SystemTicker");
          }
          sys2.$START_TIME = global.performance ? global.performance.now() : Date.now();
          this.frameDeltaTime = 1e3 / this.$frameRate;
          this.lastCount = this.frameInterval = Math.round(6e4 / this.$frameRate);
          this.deltaTime = this.frameDeltaTime;
        }
        SystemTicker2.prototype.$addPlayer = function(player) {
          if (this.playerList.indexOf(player) != -1) {
            return;
          }
          if (true) {
            egret_stages.push(player.stage);
          }
          this.playerList = this.playerList.concat();
          this.playerList.push(player);
        };
        SystemTicker2.prototype.$removePlayer = function(player) {
          var index = this.playerList.indexOf(player);
          if (index !== -1) {
            if (true) {
              var i2 = egret_stages.indexOf(player.stage);
              egret_stages.splice(i2, 1);
            }
            this.playerList = this.playerList.concat();
            this.playerList.splice(index, 1);
          }
        };
        SystemTicker2.prototype.$startTick = function(callBack, thisObject) {
          var index = this.getTickIndex(callBack, thisObject);
          if (index != -1) {
            return;
          }
          this.concatTick();
          this.callBackList.push(callBack);
          this.thisObjectList.push(thisObject);
        };
        SystemTicker2.prototype.$stopTick = function(callBack, thisObject) {
          var index = this.getTickIndex(callBack, thisObject);
          if (index == -1) {
            return;
          }
          this.concatTick();
          this.callBackList.splice(index, 1);
          this.thisObjectList.splice(index, 1);
        };
        SystemTicker2.prototype.getTickIndex = function(callBack, thisObject) {
          var callBackList = this.callBackList;
          var thisObjectList = this.thisObjectList;
          for (var i2 = callBackList.length - 1; i2 >= 0; i2--) {
            if (callBackList[i2] == callBack && thisObjectList[i2] == thisObject) {
              return i2;
            }
          }
          return -1;
        };
        SystemTicker2.prototype.concatTick = function() {
          this.callBackList = this.callBackList.concat();
          this.thisObjectList = this.thisObjectList.concat();
        };
        SystemTicker2.prototype.$setFrameRate = function(value) {
          if (value <= 0) {
            return false;
          }
          if (this.$frameRate == value) {
            return false;
          }
          this.$frameRate = value;
          if (value > 60) {
            value = 60;
          }
          this.frameDeltaTime = 1e3 / value;
          this.lastCount = this.frameInterval = Math.round(6e4 / value);
          return true;
        };
        SystemTicker2.prototype.pause = function() {
          this.isPaused = true;
        };
        SystemTicker2.prototype.resume = function() {
          this.isPaused = false;
        };
        SystemTicker2.prototype.update = function(forceUpdate) {
          var t1 = egret2.getTimer();
          var callBackList = this.callBackList;
          var thisObjectList = this.thisObjectList;
          var length = callBackList.length;
          var requestRenderingFlag = sys2.$requestRenderingFlag;
          var timeStamp = egret2.getTimer();
          var contexts = egret2.lifecycle.contexts;
          for (var _i = 0, contexts_1 = contexts; _i < contexts_1.length; _i++) {
            var c = contexts_1[_i];
            if (c.onUpdate) {
              c.onUpdate();
            }
          }
          if (this.isPaused) {
            this.lastTimeStamp = timeStamp;
            return;
          }
          this.callLaterAsyncs();
          for (var i2 = 0; i2 < length; i2++) {
            if (callBackList[i2].call(thisObjectList[i2], timeStamp)) {
              requestRenderingFlag = true;
            }
          }
          var t2 = egret2.getTimer();
          this.deltaTime = timeStamp - this.lastTimeStamp;
          this.lastTimeStamp = timeStamp;
          if (this.deltaTime >= this.frameDeltaTime || forceUpdate) {
            this.lastCount = this.frameInterval;
          } else {
            this.lastCount -= 1e3;
            if (this.lastCount > 0) {
              if (requestRenderingFlag) {
                this.render(false, this.costEnterFrame + t2 - t1);
              }
              return;
            }
            this.lastCount += this.frameInterval;
          }
          this.render(true, this.costEnterFrame + t2 - t1);
          var t3 = egret2.getTimer();
          this.broadcastEnterFrame();
          var t4 = egret2.getTimer();
          this.costEnterFrame = t4 - t3;
        };
        SystemTicker2.prototype.render = function(triggerByFrame, costTicker) {
          var playerList = this.playerList;
          var length = playerList.length;
          if (length == 0) {
            return;
          }
          this.callLaters();
          if (sys2.$invalidateRenderFlag) {
            this.broadcastRender();
            sys2.$invalidateRenderFlag = false;
          }
          for (var i2 = 0; i2 < length; i2++) {
            playerList[i2].$render(triggerByFrame, costTicker);
          }
          sys2.$requestRenderingFlag = false;
        };
        SystemTicker2.prototype.broadcastEnterFrame = function() {
          var list = egret2.DisplayObject.$enterFrameCallBackList;
          var length = list.length;
          if (length == 0) {
            return;
          }
          list = list.concat();
          for (var i2 = 0; i2 < length; i2++) {
            list[i2].dispatchEventWith(egret2.Event.ENTER_FRAME);
          }
        };
        SystemTicker2.prototype.broadcastRender = function() {
          var list = egret2.DisplayObject.$renderCallBackList;
          var length = list.length;
          if (length == 0) {
            return;
          }
          list = list.concat();
          for (var i2 = 0; i2 < length; i2++) {
            list[i2].dispatchEventWith(egret2.Event.RENDER);
          }
        };
        SystemTicker2.prototype.callLaters = function() {
          var functionList;
          var thisList;
          var argsList;
          if (egret2.$callLaterFunctionList.length > 0) {
            functionList = egret2.$callLaterFunctionList;
            egret2.$callLaterFunctionList = [];
            thisList = egret2.$callLaterThisList;
            egret2.$callLaterThisList = [];
            argsList = egret2.$callLaterArgsList;
            egret2.$callLaterArgsList = [];
          }
          if (functionList) {
            var length_10 = functionList.length;
            for (var i2 = 0; i2 < length_10; i2++) {
              var func = functionList[i2];
              if (func != null) {
                func.apply(thisList[i2], argsList[i2]);
              }
            }
          }
        };
        SystemTicker2.prototype.callLaterAsyncs = function() {
          if (egret2.$callAsyncFunctionList.length > 0) {
            var locCallAsyncFunctionList = egret2.$callAsyncFunctionList;
            var locCallAsyncThisList = egret2.$callAsyncThisList;
            var locCallAsyncArgsList = egret2.$callAsyncArgsList;
            egret2.$callAsyncFunctionList = [];
            egret2.$callAsyncThisList = [];
            egret2.$callAsyncArgsList = [];
            for (var i2 = 0; i2 < locCallAsyncFunctionList.length; i2++) {
              var func = locCallAsyncFunctionList[i2];
              if (func != null) {
                func.apply(locCallAsyncThisList[i2], locCallAsyncArgsList[i2]);
              }
            }
          }
        };
        return SystemTicker2;
      })();
      sys2.SystemTicker = SystemTicker;
      __reflect(SystemTicker.prototype, "egret.sys.SystemTicker");
    })(sys = egret2.sys || (egret2.sys = {}));
  })(egret || (egret = {}));
  (function(egret2) {
    var lifecycle;
    (function(lifecycle2) {
      lifecycle2.contexts = [];
      var isActivate = true;
      var LifecycleContext = (function() {
        function LifecycleContext2() {
        }
        LifecycleContext2.prototype.pause = function() {
          if (isActivate) {
            isActivate = false;
            lifecycle2.stage.dispatchEvent(new egret2.Event(egret2.Event.DEACTIVATE));
            if (lifecycle2.onPause) {
              lifecycle2.onPause();
            }
          }
        };
        LifecycleContext2.prototype.resume = function() {
          if (!isActivate) {
            isActivate = true;
            lifecycle2.stage.dispatchEvent(new egret2.Event(egret2.Event.ACTIVATE));
            if (lifecycle2.onResume) {
              lifecycle2.onResume();
            }
          }
        };
        return LifecycleContext2;
      })();
      lifecycle2.LifecycleContext = LifecycleContext;
      __reflect(LifecycleContext.prototype, "egret.lifecycle.LifecycleContext");
      function addLifecycleListener(plugin) {
        var context = new LifecycleContext();
        lifecycle2.contexts.push(context);
        plugin(context);
      }
      lifecycle2.addLifecycleListener = addLifecycleListener;
    })(lifecycle = egret2.lifecycle || (egret2.lifecycle = {}));
    egret2.ticker = new egret2.sys.SystemTicker();
  })(egret || (egret = {}));
  if (true) {
    egret.stages = egret_stages;
  }
  var __reflect = function(p, c, t) {
    p.__class__ = c, t ? t.push(c) : t = [c], p.__types__ = p.__types__ ? t.concat(p.__types__) : t;
  };
  var __extends = function __extends2(t, e) {
    function r() {
      this.constructor = t;
    }
    for (var i2 in e) e.hasOwnProperty(i2) && (t[i2] = e[i2]);
    r.prototype = e.prototype, t.prototype = new r();
  };
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebAudioSoundChannel = (function(_super) {
        __extends(WebAudioSoundChannel2, _super);
        function WebAudioSoundChannel2() {
          var _this = _super.call(this) || this;
          _this.$startTime = 0;
          _this.$soundType = "";
          _this.$duckOptions = null;
          _this.bufferSource = null;
          _this.context = web2.WebAudioDecode.ctx;
          _this.isStopped = false;
          _this.duckConnected = false;
          _this.currentDuckGain = 1;
          _this.duckRequests = {};
          _this._currentTime = 0;
          _this._volume = 1;
          _this._startTime = 0;
          _this.onPlayEnd = function() {
            if (_this.$loops == 1) {
              _this.stop();
              _this.dispatchEventWith(egret2.Event.SOUND_COMPLETE);
              return;
            }
            if (_this.$loops > 0) {
              _this.$loops--;
            }
            _this.$play();
          };
          if (_this.context["createGain"]) {
            _this.gain = _this.context["createGain"]();
            _this.duckGain = _this.context["createGain"]();
          } else {
            _this.gain = _this.context["createGainNode"]();
            _this.duckGain = _this.context["createGainNode"]();
          }
          _this.duckGain.gain.value = 1;
          return _this;
        }
        WebAudioSoundChannel2.prototype.$ensureDuckConnected = function() {
          if (this.duckConnected) {
            return;
          }
          this.gain.connect(this.duckGain);
          this.duckGain.connect(web2.WebAudioDecode.masterGain);
          this.duckConnected = true;
          web2.WebAudioDuckManager.register(this);
        };
        WebAudioSoundChannel2.prototype.$disconnectDuck = function() {
          if (!this.duckConnected) {
            return;
          }
          try {
            this.gain.disconnect();
          } catch (e) {
          }
          try {
            this.duckGain.disconnect();
          } catch (e) {
          }
          this.duckConnected = false;
          this.duckRequests = {};
          this.currentDuckGain = 1;
          web2.WebAudioDuckManager.unregister(this);
        };
        WebAudioSoundChannel2.prototype.$addDuckRequest = function(requestId, targetGain, fadeMs) {
          this.duckRequests[requestId] = this.clamp(targetGain, 0, 1);
          this.applyDuckGain(fadeMs);
        };
        WebAudioSoundChannel2.prototype.$removeDuckRequest = function(requestId, fadeMs) {
          delete this.duckRequests[requestId];
          this.applyDuckGain(fadeMs);
        };
        WebAudioSoundChannel2.prototype.$triggerDuckIfNeeded = function(durationMs) {
          if (!this.$duckOptions || this.$duckOptions.enabled === false) {
            return;
          }
          web2.WebAudioDuckManager.duck(this, this.$duckOptions, durationMs !== void 0 ? durationMs : this.$getDuckDurationMs());
        };
        WebAudioSoundChannel2.prototype.applyDuckGain = function(fadeMs) {
          var target = 1;
          for (var key in this.duckRequests) {
            if (!this.duckRequests.hasOwnProperty(key)) {
              continue;
            }
            target = Math.min(target, this.duckRequests[key]);
          }
          this.rampDuckGain(target, fadeMs);
        };
        WebAudioSoundChannel2.prototype.rampDuckGain = function(target, fadeMs) {
          target = this.clamp(target, 0, 1);
          var now = this.context.currentTime;
          var duration = Math.max(0, fadeMs) / 1e3;
          var param = this.duckGain.gain;
          var from = this.currentDuckGain;
          this.currentDuckGain = target;
          param.cancelScheduledValues(now);
          param.setValueAtTime(from, now);
          if (duration <= 0) {
            param.setValueAtTime(target, now);
          } else {
            param.linearRampToValueAtTime(target, now + duration);
          }
        };
        WebAudioSoundChannel2.prototype.$getDuckDurationMs = function() {
          if (!this.$audioBuffer) {
            return 0;
          }
          var offset = Math.max(0, this.$startTime || 0);
          var remainSec = Math.max(0, this.$audioBuffer.duration - offset);
          return remainSec * 1e3;
        };
        WebAudioSoundChannel2.prototype.$play = function() {
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          if (this.bufferSource) {
            this.bufferSource.onended = null;
            this.bufferSource = null;
          }
          var context = this.context;
          var gain = this.gain;
          var bufferSource = context.createBufferSource();
          this.bufferSource = bufferSource;
          bufferSource.buffer = this.$audioBuffer;
          bufferSource.connect(gain);
          this.$ensureDuckConnected();
          bufferSource.onended = this.onPlayEnd;
          this._startTime = Date.now();
          this.gain.gain.value = this._volume;
          bufferSource.start(0, this.$startTime);
          this.$triggerDuckIfNeeded();
          this._currentTime = 0;
        };
        WebAudioSoundChannel2.prototype.stop = function() {
          if (this.bufferSource) {
            var sourceNode = this.bufferSource;
            if (sourceNode.stop) {
              sourceNode.stop(0);
            } else {
              sourceNode.noteOff(0);
            }
            sourceNode.onended = null;
            sourceNode.disconnect();
            this.bufferSource = null;
            this.$audioBuffer = null;
          }
          this.$disconnectDuck();
          if (!this.isStopped) {
            egret2.sys.$popSoundChannel(this);
          }
          this.isStopped = true;
        };
        Object.defineProperty(WebAudioSoundChannel2.prototype, "volume", {
          get: function() {
            return this._volume;
          },
          set: function(value) {
            if (this.isStopped) {
              egret2.$error(1036);
              return;
            }
            this._volume = this.clamp(value, 0, 1);
            this.gain.gain.value = this._volume;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebAudioSoundChannel2.prototype, "position", {
          get: function() {
            if (this.bufferSource) {
              return (Date.now() - this._startTime) / 1e3 + this.$startTime;
            }
            return 0;
          },
          enumerable: true,
          configurable: true
        });
        WebAudioSoundChannel2.prototype.clamp = function(v, min, max) {
          return Math.max(min, Math.min(max, v));
        };
        return WebAudioSoundChannel2;
      })(egret2.EventDispatcher);
      web2.WebAudioSoundChannel = WebAudioSoundChannel;
      __reflect(WebAudioSoundChannel.prototype, "egret.web.WebAudioSoundChannel", ["egret.SoundChannel", "egret.IEventDispatcher"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebGeolocation = (function(_super) {
        __extends(WebGeolocation2, _super);
        function WebGeolocation2(option) {
          var _this = _super.call(this) || this;
          _this.onUpdate = function(position) {
            var event = new egret2.GeolocationEvent(egret2.Event.CHANGE);
            var coords = position.coords;
            event.altitude = coords.altitude;
            event.heading = coords.heading;
            event.accuracy = coords.accuracy;
            event.latitude = coords.latitude;
            event.longitude = coords.longitude;
            event.speed = coords.speed;
            event.altitudeAccuracy = coords.altitudeAccuracy;
            _this.dispatchEvent(event);
          };
          _this.onError = function(error) {
            var errorType = egret2.GeolocationEvent.UNAVAILABLE;
            if (error.code == error.PERMISSION_DENIED)
              errorType = egret2.GeolocationEvent.PERMISSION_DENIED;
            var event = new egret2.GeolocationEvent(egret2.IOErrorEvent.IO_ERROR);
            event.errorType = errorType;
            event.errorMessage = error.message;
            _this.dispatchEvent(event);
          };
          _this.geolocation = navigator.geolocation;
          return _this;
        }
        WebGeolocation2.prototype.start = function() {
          var geo = this.geolocation;
          if (geo)
            this.watchId = geo.watchPosition(this.onUpdate, this.onError);
          else
            this.onError({
              code: 2,
              message: egret2.sys.tr(3004),
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2
            });
        };
        WebGeolocation2.prototype.stop = function() {
          var geo = this.geolocation;
          geo.clearWatch(this.watchId);
        };
        return WebGeolocation2;
      })(egret2.EventDispatcher);
      web2.WebGeolocation = WebGeolocation;
      __reflect(WebGeolocation.prototype, "egret.web.WebGeolocation", ["egret.Geolocation"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebMotion = (function(_super) {
        __extends(WebMotion2, _super);
        function WebMotion2() {
          var _this = _super !== null && _super.apply(this, arguments) || this;
          _this.onChange = function(e) {
            var event = new egret2.MotionEvent(egret2.Event.CHANGE);
            var acceleration = {
              x: e.acceleration.x,
              y: e.acceleration.y,
              z: e.acceleration.z
            };
            var accelerationIncludingGravity = {
              x: e.accelerationIncludingGravity.x,
              y: e.accelerationIncludingGravity.y,
              z: e.accelerationIncludingGravity.z
            };
            var rotation = {
              alpha: e.rotationRate.alpha,
              beta: e.rotationRate.beta,
              gamma: e.rotationRate.gamma
            };
            event.acceleration = acceleration;
            event.accelerationIncludingGravity = accelerationIncludingGravity;
            event.rotationRate = rotation;
            _this.dispatchEvent(event);
          };
          return _this;
        }
        WebMotion2.prototype.start = function() {
          window.addEventListener("devicemotion", this.onChange);
        };
        WebMotion2.prototype.stop = function() {
          window.removeEventListener("devicemotion", this.onChange);
        };
        return WebMotion2;
      })(egret2.EventDispatcher);
      web2.WebMotion = WebMotion;
      __reflect(WebMotion.prototype, "egret.web.WebMotion", ["egret.Motion"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebFps = (function() {
        function WebFps2(stage, showFPS, showLog, logFilter, styles) {
          this.showPanle = true;
          this.fpsHeight = 0;
          this.WIDTH = 101;
          this.HEIGHT = 20;
          this.bgCanvasColor = "#18304b";
          this.fpsFrontColor = "#18fefe";
          this.WIDTH_COST = 50;
          this.cost1Color = "#18fefe";
          this.cost3Color = "#ff0000";
          this.arrFps = [];
          this.arrCost = [];
          this.arrLog = [];
          if (showFPS || showLog) {
            if (egret2.Capabilities.renderMode == "canvas") {
              this.renderMode = "Canvas";
            } else {
              this.renderMode = "WebGL";
            }
            this.panelX = styles["x"] === void 0 ? 0 : parseInt(styles["x"]);
            this.panelY = styles["y"] === void 0 ? 0 : parseInt(styles["y"]);
            this.fontColor = styles["textColor"] === void 0 ? "#ffffff" : styles["textColor"].replace("0x", "#");
            this.fontSize = styles["size"] === void 0 ? 12 : parseInt(styles["size"]);
            if (egret2.Capabilities.isMobile) {
              this.fontSize -= 2;
            }
            var all = document.createElement("div");
            all.style.position = "absolute";
            all.style.background = "rgba(0,0,0," + styles["bgAlpha"] + ")";
            all.style.left = this.panelX + "px";
            all.style.top = this.panelY + "px";
            all.style.pointerEvents = "none";
            all.id = "egret-fps-panel";
            document.body.appendChild(all);
            var container = document.createElement("div");
            container.style.color = this.fontColor;
            container.style.fontSize = this.fontSize + "px";
            container.style.lineHeight = this.fontSize + "px";
            container.style.margin = "4px 4px 4px 4px";
            this.container = container;
            all.appendChild(container);
            if (showFPS)
              this.addFps();
            if (showLog)
              this.addLog();
          }
        }
        WebFps2.prototype.addFps = function() {
          var div = document.createElement("div");
          div.style.display = "inline-block";
          this.containerFps = div;
          this.container.appendChild(div);
          var fps = document.createElement("div");
          fps.style.paddingBottom = "2px";
          this.fps = fps;
          this.containerFps.appendChild(fps);
          fps.innerHTML = "0 FPS " + this.renderMode + "<br/>min0 max0 avg0";
          var canvas = document.createElement("canvas");
          this.containerFps.appendChild(canvas);
          canvas.width = this.WIDTH;
          canvas.height = this.HEIGHT;
          this.canvasFps = canvas;
          var context = canvas.getContext("2d");
          this.contextFps = context;
          context.fillStyle = this.bgCanvasColor;
          context.fillRect(0, 0, this.WIDTH, this.HEIGHT);
          var divDatas = document.createElement("div");
          this.divDatas = divDatas;
          this.containerFps.appendChild(divDatas);
          var left = document.createElement("div");
          left.style["float"] = "left";
          left.innerHTML = "Draw<br/>Cost";
          divDatas.appendChild(left);
          var right = document.createElement("div");
          right.style.paddingLeft = left.offsetWidth + 20 + "px";
          divDatas.appendChild(right);
          var draw = document.createElement("div");
          this.divDraw = draw;
          draw.innerHTML = "0<br/>";
          right.appendChild(draw);
          var cost = document.createElement("div");
          this.divCost = cost;
          cost.innerHTML = '<font  style="color:' + this.cost1Color + '">0<font/> <font  style="color:' + this.cost3Color + '">0<font/>';
          right.appendChild(cost);
          canvas = document.createElement("canvas");
          this.canvasCost = canvas;
          this.containerFps.appendChild(canvas);
          canvas.width = this.WIDTH;
          canvas.height = this.HEIGHT;
          context = canvas.getContext("2d");
          this.contextCost = context;
          context.fillStyle = this.bgCanvasColor;
          context.fillRect(0, 0, this.WIDTH, this.HEIGHT);
          context.fillStyle = "#000000";
          context.fillRect(this.WIDTH_COST, 0, 1, this.HEIGHT);
          this.fpsHeight = this.container.offsetHeight;
        };
        WebFps2.prototype.addLog = function() {
          var log = document.createElement("div");
          log.style.maxWidth = document.body.clientWidth - 8 - this.panelX + "px";
          log.style.wordWrap = "break-word";
          this.log = log;
          this.container.appendChild(log);
        };
        WebFps2.prototype.update = function(datas, showLastData) {
          if (showLastData === void 0) {
            showLastData = false;
          }
          var numFps;
          var numCostTicker;
          var numCostRender;
          if (!showLastData) {
            numFps = datas.fps;
            numCostTicker = datas.costTicker;
            numCostRender = datas.costRender;
            this.lastNumDraw = datas.draw;
            this.arrFps.push(numFps);
            this.arrCost.push([numCostTicker, numCostRender]);
          } else {
            numFps = this.arrFps[this.arrFps.length - 1];
            numCostTicker = this.arrCost[this.arrCost.length - 1][0];
            numCostRender = this.arrCost[this.arrCost.length - 1][1];
          }
          var fpsTotal = 0;
          var lenFps = this.arrFps.length;
          if (lenFps > 101) {
            lenFps = 101;
            this.arrFps.shift();
            this.arrCost.shift();
          }
          var fpsMin = this.arrFps[0];
          var fpsMax = this.arrFps[0];
          for (var i2 = 0; i2 < lenFps; i2++) {
            var num = this.arrFps[i2];
            fpsTotal += num;
            if (num < fpsMin)
              fpsMin = num;
            else if (num > fpsMax)
              fpsMax = num;
          }
          var WIDTH = this.WIDTH;
          var HEIGHT = this.HEIGHT;
          var context = this.contextFps;
          context.drawImage(this.canvasFps, 1, 0, WIDTH - 1, HEIGHT, 0, 0, WIDTH - 1, HEIGHT);
          context.fillStyle = this.bgCanvasColor;
          context.fillRect(WIDTH - 1, 0, 1, HEIGHT);
          var lastHeight = Math.floor(numFps / 60 * 20);
          if (lastHeight < 1)
            lastHeight = 1;
          context.fillStyle = this.fpsFrontColor;
          context.fillRect(WIDTH - 1, 20 - lastHeight, 1, lastHeight);
          var WIDTH_COST = this.WIDTH_COST;
          context = this.contextCost;
          context.drawImage(this.canvasCost, 1, 0, WIDTH_COST - 1, HEIGHT, 0, 0, WIDTH_COST - 1, HEIGHT);
          context.drawImage(this.canvasCost, WIDTH_COST + 2, 0, WIDTH_COST - 1, HEIGHT, WIDTH_COST + 1, 0, WIDTH_COST - 1, HEIGHT);
          var c1Height = Math.floor(numCostTicker / 2);
          if (c1Height < 1)
            c1Height = 1;
          else if (c1Height > 20)
            c1Height = 20;
          var c2Height = Math.floor(numCostRender / 2);
          if (c2Height < 1)
            c2Height = 1;
          else if (c2Height > 20)
            c2Height = 20;
          context.fillStyle = this.bgCanvasColor;
          context.fillRect(WIDTH_COST - 1, 0, 1, HEIGHT);
          context.fillRect(WIDTH_COST * 2, 0, 1, HEIGHT);
          context.fillRect(WIDTH_COST * 3 + 1, 0, 1, HEIGHT);
          context.fillStyle = this.cost1Color;
          context.fillRect(WIDTH_COST - 1, 20 - c1Height, 1, c1Height);
          context.fillStyle = this.cost3Color;
          context.fillRect(WIDTH_COST * 2, 20 - c2Height, 1, c2Height);
          var fpsAvg = Math.floor(fpsTotal / lenFps);
          var fpsOutput = numFps + " FPS " + this.renderMode;
          if (this.showPanle) {
            fpsOutput += "<br/>min" + fpsMin + " max" + fpsMax + " avg" + fpsAvg;
            this.divDraw.innerHTML = this.lastNumDraw + "<br/>";
            this.divCost.innerHTML = '<font  style="color:#18fefe">' + numCostTicker + '<font/> <font  style="color:#ff0000">' + numCostRender + "<font/>";
          }
          this.fps.innerHTML = fpsOutput;
        };
        ;
        WebFps2.prototype.updateInfo = function(info) {
          this.arrLog.push(info);
          this.updateLogLayout();
        };
        WebFps2.prototype.updateWarn = function(info) {
          this.arrLog.push("[Warning]" + info);
          this.updateLogLayout();
        };
        WebFps2.prototype.updateError = function(info) {
          this.arrLog.push("[Error]" + info);
          this.updateLogLayout();
        };
        WebFps2.prototype.updateLogLayout = function() {
          this.log.innerHTML = this.arrLog.join("<br/>");
          while (document.body.clientHeight < this.log.offsetHeight + this.fpsHeight + this.panelY + this.fontSize * 2) {
            this.arrLog.shift();
            this.log.innerHTML = this.arrLog.join("<br/>");
          }
        };
        return WebFps2;
      })();
      web2.WebFps = WebFps;
      __reflect(WebFps.prototype, "egret.web.WebFps", ["egret.FPSDisplay"]);
      egret2.FPSDisplay = WebFps;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebAudioDecode = (function() {
        function WebAudioDecode2() {
        }
        WebAudioDecode2.decodeAudios = function() {
          if (WebAudioDecode2.decodeArr.length <= 0) {
            return;
          }
          if (WebAudioDecode2.isDecoding) {
            return;
          }
          WebAudioDecode2.isDecoding = true;
          var decodeInfo = WebAudioDecode2.decodeArr.shift();
          WebAudioDecode2.ctx.decodeAudioData(decodeInfo["buffer"], function(audioBuffer) {
            decodeInfo["self"].audioBuffer = audioBuffer;
            if (decodeInfo["success"]) {
              decodeInfo["success"]();
            }
            WebAudioDecode2.isDecoding = false;
            WebAudioDecode2.decodeAudios();
          }, function() {
            egret2.log("sound decode error");
            if (decodeInfo["fail"]) {
              decodeInfo["fail"]();
            }
            WebAudioDecode2.isDecoding = false;
            WebAudioDecode2.decodeAudios();
          });
        };
        WebAudioDecode2.canUseBiquadFilter = false;
        WebAudioDecode2.decodeArr = [];
        WebAudioDecode2.isDecoding = false;
        return WebAudioDecode2;
      })();
      web2.WebAudioDecode = WebAudioDecode;
      __reflect(WebAudioDecode.prototype, "egret.web.WebAudioDecode");
      var WebAudioSound = (function(_super) {
        __extends(WebAudioSound2, _super);
        function WebAudioSound2() {
          var _this = _super.call(this) || this;
          _this.loaded = false;
          return _this;
        }
        Object.defineProperty(WebAudioSound2.prototype, "length", {
          get: function() {
            if (this.audioBuffer) {
              return this.audioBuffer.duration;
            }
            throw new Error("sound not loaded!");
          },
          enumerable: true,
          configurable: true
        });
        WebAudioSound2.prototype.load = function(url) {
          var self = this;
          this.url = url;
          if (!url) {
            egret2.$error(3002);
          }
          var request = new XMLHttpRequest();
          request.open("GET", url, true);
          request.responseType = "arraybuffer";
          request.addEventListener("load", function() {
            var ioError = request.status >= 400;
            if (ioError) {
              self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
            } else {
              WebAudioDecode.decodeArr.push({
                "buffer": request.response,
                "success": onAudioLoaded,
                "fail": onAudioError,
                "self": self,
                "url": self.url
              });
              WebAudioDecode.decodeAudios();
            }
          });
          request.addEventListener("error", function() {
            self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
          });
          request.send();
          function onAudioLoaded() {
            self.loaded = true;
            self.dispatchEventWith(egret2.Event.COMPLETE);
          }
          function onAudioError() {
            self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
          }
        };
        WebAudioSound2.prototype.play = function(startTime, loops) {
          startTime = +startTime || 0;
          loops = +loops || 0;
          if (this.loaded == false) {
            egret2.$error(1049);
          }
          var channel;
          if (this.type === egret2.Sound.FILTER_EFFECT && WebAudioDecode.canUseBiquadFilter) {
            channel = new web2.WebAudioFilterEffectChannel(this.options);
          } else if (this.type === egret2.Sound.RANDOM_EFFECT && WebAudioDecode.canUseBiquadFilter) {
            channel = new web2.WebAudioRandomEffectChannel(this.options);
          } else {
            channel = new web2.WebAudioSoundChannel();
          }
          var commonOptions = this.options;
          channel.$soundType = this.type || egret2.Sound.EFFECT;
          channel.$duckOptions = commonOptions && commonOptions.duck ? commonOptions.duck : null;
          if (commonOptions && commonOptions.volume !== void 0) {
            channel.volume = commonOptions.volume;
          }
          channel.$soundType = this.type;
          channel.$url = this.url;
          channel.$loops = loops;
          channel.$audioBuffer = this.audioBuffer;
          channel.$startTime = startTime;
          channel.$play();
          egret2.sys.$pushSoundChannel(channel);
          return channel;
        };
        WebAudioSound2.prototype.close = function() {
        };
        WebAudioSound2.MUSIC = "music";
        WebAudioSound2.EFFECT = "effect";
        WebAudioSound2.RANDOM_EFFECT = "random_effect";
        WebAudioSound2.FILTER_EFFECT = "filter_effect";
        return WebAudioSound2;
      })(egret2.EventDispatcher);
      web2.WebAudioSound = WebAudioSound;
      __reflect(WebAudioSound.prototype, "egret.web.WebAudioSound", ["egret.Sound"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebExternalInterface = (function() {
        function WebExternalInterface2() {
        }
        WebExternalInterface2.call = function(functionName, value) {
        };
        WebExternalInterface2.addCallback = function(functionName, listener) {
        };
        return WebExternalInterface2;
      })();
      web2.WebExternalInterface = WebExternalInterface;
      __reflect(WebExternalInterface.prototype, "egret.web.WebExternalInterface", ["egret.ExternalInterface"]);
      var ua = navigator.userAgent.toLowerCase();
      if (ua.indexOf("egretnative") < 0) {
        egret2.ExternalInterface = WebExternalInterface;
      }
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  (function(egret2) {
    var web;
    (function(web2) {
      var callBackDic = {};
      var NativeExternalInterface = (function() {
        function NativeExternalInterface2() {
        }
        NativeExternalInterface2.call = function(functionName, value) {
          var data = {};
          data.functionName = functionName;
          data.value = value;
          egret_native.sendInfoToPlugin(JSON.stringify(data));
        };
        NativeExternalInterface2.addCallback = function(functionName, listener) {
          callBackDic[functionName] = listener;
        };
        return NativeExternalInterface2;
      })();
      web2.NativeExternalInterface = NativeExternalInterface;
      __reflect(NativeExternalInterface.prototype, "egret.web.NativeExternalInterface", ["egret.ExternalInterface"]);
      function onReceivedPluginInfo(info) {
        var data = JSON.parse(info);
        var functionName = data.functionName;
        var listener = callBackDic[functionName];
        if (listener) {
          var value = data.value;
          listener.call(null, value);
        } else {
          egret2.$warn(1050, functionName);
        }
      }
      var ua = navigator.userAgent.toLowerCase();
      if (ua.indexOf("egretnative") >= 0) {
        egret2.ExternalInterface = NativeExternalInterface;
        egret_native.receivedPluginInfo = onReceivedPluginInfo;
      }
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  (function(egret2) {
    var web;
    (function(web2) {
      var callBackDic = {};
      var WebViewExternalInterface = (function() {
        function WebViewExternalInterface2() {
        }
        WebViewExternalInterface2.call = function(functionName, value) {
          __global.ExternalInterface.call(functionName, value);
        };
        WebViewExternalInterface2.addCallback = function(functionName, listener) {
          callBackDic[functionName] = listener;
        };
        WebViewExternalInterface2.invokeCallback = function(functionName, value) {
          var listener = callBackDic[functionName];
          if (listener) {
            listener.call(null, value);
          } else {
            egret2.$warn(1050, functionName);
          }
        };
        return WebViewExternalInterface2;
      })();
      web2.WebViewExternalInterface = WebViewExternalInterface;
      __reflect(WebViewExternalInterface.prototype, "egret.web.WebViewExternalInterface", ["egret.ExternalInterface"]);
      var ua = navigator.userAgent.toLowerCase();
      if (ua.indexOf("egretwebview") >= 0) {
        egret2.ExternalInterface = WebViewExternalInterface;
      }
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebAudioDuckManager = (function() {
        function WebAudioDuckManager2() {
        }
        WebAudioDuckManager2.register = function(channel) {
          if (WebAudioDuckManager2.channels.indexOf(channel) < 0) {
            WebAudioDuckManager2.channels.push(channel);
          }
        };
        WebAudioDuckManager2.unregister = function(channel) {
          var index = WebAudioDuckManager2.channels.indexOf(channel);
          if (index >= 0) {
            WebAudioDuckManager2.channels.splice(index, 1);
          }
        };
        WebAudioDuckManager2.duck = function(trigger, options, durationMs) {
          if (!options || options.enabled === false) {
            return;
          }
          var nowMs = Date.now();
          if (nowMs - WebAudioDuckManager2.lastDuckTime < WebAudioDuckManager2.minDuckIntervalMs) {
            return;
          }
          WebAudioDuckManager2.lastDuckTime = nowMs;
          var target = options.target !== void 0 ? options.target : egret2.Sound.MUSIC;
          var targetGain = WebAudioDuckManager2.clamp(options.targetGain !== void 0 ? options.targetGain : 0.45, 0, 1);
          var attackMs = options.attackMs !== void 0 ? options.attackMs : 20;
          var releaseMs = options.releaseMs !== void 0 ? options.releaseMs : 180;
          var holdMs;
          if (options.useDuration && durationMs !== void 0) {
            var ratio = options.durationRatio !== void 0 ? options.durationRatio : 0.75;
            var minHoldMs = options.minHoldMs !== void 0 ? options.minHoldMs : 60;
            var maxHoldMs = options.maxHoldMs !== void 0 ? options.maxHoldMs : 600;
            holdMs = WebAudioDuckManager2.clamp(durationMs * ratio, minHoldMs, maxHoldMs);
          } else {
            holdMs = options.holdMs !== void 0 ? options.holdMs : 90;
          }
          var id = WebAudioDuckManager2.requestId++;
          var channels = WebAudioDuckManager2.channels.concat();
          var _loop_1 = function(i3) {
            var channel = channels[i3];
            if (channel === trigger) {
              return "continue";
            }
            if (!WebAudioDuckManager2.isTarget(channel, target)) {
              return "continue";
            }
            channel.$addDuckRequest(id, targetGain, attackMs);
            var totalHoldMs = holdMs;
            setTimeout(function() {
              if (WebAudioDuckManager2.channels.indexOf(channel) < 0) {
                return;
              }
              channel.$removeDuckRequest(id, releaseMs);
            }, totalHoldMs);
          };
          for (var i2 = 0; i2 < channels.length; i2++) {
            _loop_1(i2);
          }
        };
        WebAudioDuckManager2.isTarget = function(channel, target) {
          if (target === "*") {
            return true;
          }
          if (typeof target === "string") {
            return channel.$soundType === target;
          }
          return target.indexOf(channel.$soundType) >= 0;
        };
        WebAudioDuckManager2.clamp = function(v, min, max) {
          return Math.max(min, Math.min(max, v));
        };
        WebAudioDuckManager2.lastDuckTime = 0;
        WebAudioDuckManager2.minDuckIntervalMs = 50;
        WebAudioDuckManager2.channels = [];
        WebAudioDuckManager2.requestId = 1;
        return WebAudioDuckManager2;
      })();
      web2.WebAudioDuckManager = WebAudioDuckManager;
      __reflect(WebAudioDuckManager.prototype, "egret.web.WebAudioDuckManager");
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebAudioRandomEffectChannel = (function(_super) {
        __extends(WebAudioRandomEffectChannel2, _super);
        function WebAudioRandomEffectChannel2(options) {
          var _this = _super.call(this) || this;
          _this.activeVoices = 0;
          _this.onPlayEnd = function() {
            if (_this.$loops == 1) {
              _this.stop();
              _this.dispatchEventWith(egret2.Event.SOUND_COMPLETE);
              return;
            }
            if (_this.$loops > 0) {
              _this.$loops--;
            }
            _this.$play();
          };
          _this.opts = {
            intensity: options && options.intensity || 1,
            volume: options && options.volume || 0.8,
            pitchCents: options && options.pitchCents || [-70, 70],
            gainDb: options && options.gainDb || [-1.5, 0.5],
            pan: options && options.pan || [-0.08, 0.08],
            jitterMs: options && options.jitterMs || [0, 5],
            startOffsetMs: options && options.startOffsetMs || [0, 2],
            lowpassHz: options && options.lowpassHz || [9e3, 18e3],
            maxVoices: options && options.maxVoices || 10
          };
          _this.volume = _this.opts.volume;
          return _this;
        }
        WebAudioRandomEffectChannel2.prototype.$play = function() {
          var _this = this;
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          if (this.activeVoices >= this.opts.maxVoices) {
            return;
          }
          this.$ensureDuckConnected();
          if (this.bufferSource) {
            this.bufferSource.onended = null;
            this.bufferSource = null;
          }
          var context = this.context;
          var buffer = this.$audioBuffer;
          var source = context.createBufferSource();
          this.bufferSource = source;
          source.buffer = buffer;
          var now = context.currentTime;
          var jitterSec = this.randRange(this.opts.jitterMs) / 1e3;
          var when = now + jitterSec;
          this.$startTime = Math.min(this.randRange(this.opts.startOffsetMs) / 1e3, Math.max(0, buffer.duration - 1e-3));
          var cents = this.randRange(this.opts.pitchCents);
          var rate = this.centsToRate(cents);
          if ("detune" in source && source.detune) {
            source.detune.value = cents;
          } else {
            source.playbackRate.value = rate;
          }
          var remainSec = Math.max(0, buffer.duration - this.$startTime);
          var duckDurationMs = remainSec / rate * 1e3;
          var gain = context.createGain();
          var randomDb = this.randRange(this.opts.gainDb);
          var finalGain = this.dbToGain(randomDb) * this.clamp(this.opts.intensity, 0, 1.5);
          gain.gain.setValueAtTime(1e-4, when);
          gain.gain.exponentialRampToValueAtTime(Math.max(1e-4, finalGain), when + 2e-3);
          var filter = this.context.createBiquadFilter();
          filter.type = "lowpass";
          filter.frequency.value = this.randRange(this.opts.lowpassHz);
          filter.Q.value = 0.3;
          var panValue = this.randRange(this.opts.pan);
          var panner = this.createPannerSafe(panValue);
          source.connect(filter);
          filter.connect(gain);
          if (panner) {
            gain.connect(panner);
            panner.connect(this.gain);
          } else {
            gain.connect(this.gain);
          }
          this.activeVoices++;
          source.onended = function() {
            _this.activeVoices--;
            source.disconnect();
            filter.disconnect();
            gain.disconnect();
            if (panner) {
              panner.disconnect();
            }
            _this.onPlayEnd();
          };
          this._startTime = Date.now();
          source.start(when, this.$startTime);
          this.$triggerDuckIfNeeded(duckDurationMs);
          this._currentTime = when;
        };
        WebAudioRandomEffectChannel2.prototype.stop = function() {
          this.$disconnectDuck();
          if (this.bufferSource) {
            var sourceNode = this.bufferSource;
            if (sourceNode.stop) {
              sourceNode.stop(0);
            } else {
              sourceNode.noteOff(0);
            }
            sourceNode.onended = null;
            sourceNode.disconnect();
            this.bufferSource = null;
            this.$audioBuffer = null;
          }
          if (!this.isStopped) {
            egret2.sys.$popSoundChannel(this);
          }
          this.isStopped = true;
        };
        Object.defineProperty(WebAudioRandomEffectChannel2.prototype, "volume", {
          /**
           * @private
           * @inheritDoc
           */
          get: function() {
            return this._volume;
          },
          /**
           * @inheritDoc
           */
          set: function(value) {
            if (this.isStopped) {
              egret2.$error(1036);
              return;
            }
            this._volume = this.clamp(value, 0, 1);
            this.opts.volume = this._volume;
            this.gain.gain.value = this._volume;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebAudioRandomEffectChannel2.prototype, "position", {
          /**
           * @private
           * @inheritDoc
           */
          get: function() {
            if (this.bufferSource) {
              return (Date.now() - this._startTime) / 1e3 + this.$startTime;
            }
            return 0;
          },
          enumerable: true,
          configurable: true
        });
        WebAudioRandomEffectChannel2.prototype.createPannerSafe = function(pan) {
          if (typeof this.context.createStereoPanner !== "function") {
            return null;
          }
          var panner = this.context.createStereoPanner();
          panner.pan.value = pan;
          return panner;
        };
        WebAudioRandomEffectChannel2.prototype.randRange = function(range) {
          var min = range[0], max = range[1];
          return min + Math.random() * (max - min);
        };
        WebAudioRandomEffectChannel2.prototype.dbToGain = function(db) {
          return Math.pow(10, db / 20);
        };
        WebAudioRandomEffectChannel2.prototype.centsToRate = function(cents) {
          return Math.pow(2, cents / 1200);
        };
        return WebAudioRandomEffectChannel2;
      })(web2.WebAudioSoundChannel);
      web2.WebAudioRandomEffectChannel = WebAudioRandomEffectChannel;
      __reflect(WebAudioRandomEffectChannel.prototype, "egret.web.WebAudioRandomEffectChannel", ["egret.RandomSoundChannel"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebAudioFilterEffectChannel = (function(_super) {
        __extends(WebAudioFilterEffectChannel2, _super);
        function WebAudioFilterEffectChannel2(options) {
          var _this = _super.call(this) || this;
          _this._isFilterOn = false;
          _this.onPlayEnd = function() {
            if (_this.$loops == 1) {
              _this.stop();
              _this.dispatchEventWith(egret2.Event.SOUND_COMPLETE);
              return;
            }
            if (_this.$loops > 0) {
              _this.$loops--;
            }
            _this.$startTime = 0;
            _this.$play();
          };
          _this.opts = {
            volume: options && options.volume !== void 0 ? options.volume : 1,
            normalGain: options && options.normalGain !== void 0 ? options.normalGain : 1,
            filterGain: options && options.filterGain !== void 0 ? options.filterGain : 0.42,
            fadeMs: options && options.fadeMs !== void 0 ? options.fadeMs : 500,
            highpassHz: options && options.highpassHz !== void 0 ? options.highpassHz : 240,
            lowpassHz: options && options.lowpassHz !== void 0 ? options.lowpassHz : 3600,
            filterQ: options && options.filterQ !== void 0 ? options.filterQ : 0.7,
            distortionDrive: options && options.distortionDrive !== void 0 ? options.distortionDrive : 0,
            distortionMix: options && options.distortionMix !== void 0 ? options.distortionMix : 0,
            distortionType: options && options.distortionType !== void 0 ? options.distortionType : "soft",
            distortionOversample: options && options.distortionOversample !== void 0 ? options.distortionOversample : "none"
          };
          var context = _this.context;
          _this.effectInput = context.createGain();
          _this.dryGain = context.createGain();
          _this.wetGain = context.createGain();
          _this.highpass = context.createBiquadFilter();
          _this.highpass.type = "highpass";
          _this.highpass.frequency.value = _this.opts.highpassHz;
          _this.highpass.Q.value = _this.opts.filterQ;
          _this.lowpass = context.createBiquadFilter();
          _this.lowpass.type = "lowpass";
          _this.lowpass.frequency.value = _this.opts.lowpassHz;
          _this.lowpass.Q.value = _this.opts.filterQ;
          _this.dryGain.gain.value = _this.opts.normalGain;
          _this.wetGain.gain.value = 0;
          _this.distortionPreGain = context.createGain();
          _this.distortionCleanGain = context.createGain();
          _this.distortionWetGain = context.createGain();
          _this.waveShaper = context.createWaveShaper();
          _this.waveShaper.curve = _this.createDistortionCurve(_this.opts.distortionDrive, _this.opts.distortionType);
          _this.waveShaper.oversample = _this.opts.distortionOversample;
          var mix = _this.clamp(_this.opts.distortionMix, 0, 1);
          _this.distortionCleanGain.gain.value = 1 - mix;
          _this.distortionWetGain.gain.value = mix;
          _this.effectInput.connect(_this.dryGain);
          _this.dryGain.connect(_this.gain);
          _this.effectInput.connect(_this.highpass);
          _this.highpass.connect(_this.distortionCleanGain);
          _this.distortionCleanGain.connect(_this.lowpass);
          _this.highpass.connect(_this.distortionPreGain);
          _this.distortionPreGain.connect(_this.waveShaper);
          _this.waveShaper.connect(_this.distortionWetGain);
          _this.distortionWetGain.connect(_this.lowpass);
          _this.lowpass.connect(_this.wetGain);
          _this.wetGain.connect(_this.gain);
          _this.volume = _this.opts.volume;
          return _this;
        }
        WebAudioFilterEffectChannel2.prototype.createDistortionCurve = function(amount, type) {
          var samples = 1024;
          var curve = new Float32Array(samples);
          var drive = Math.max(0, amount || 0);
          if (drive <= 0) {
            for (var i2 = 0; i2 < samples; i2++) {
              var x = i2 * 2 / samples - 1;
              curve[i2] = x;
            }
            return curve;
          }
          for (var i2 = 0; i2 < samples; i2++) {
            var x = i2 * 2 / samples - 1;
            var y = void 0;
            switch (type) {
              case "hard":
                y = this.clamp(x * (1 + drive / 8), -0.75, 0.75) / 0.75;
                break;
              case "tube":
                y = Math.tanh(x * (1 + drive / 12));
                break;
              case "fuzz":
                y = Math.sign(x) * (1 - Math.exp(-Math.abs(x) * (1 + drive / 6)));
                break;
              case "soft":
              default:
                var k = drive;
                y = (3 + k) * x * 20 * Math.PI / 180 / (Math.PI + k * Math.abs(x));
                break;
            }
            curve[i2] = this.clamp(y, -1, 1);
          }
          return curve;
        };
        WebAudioFilterEffectChannel2.prototype.setDistortion = function(params) {
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          var duration = (params.fadeMs !== void 0 ? params.fadeMs : 200) / 1e3;
          var now = this.context.currentTime;
          if (params.distortionDrive !== void 0) {
            this.opts.distortionDrive = Math.max(0, params.distortionDrive);
          }
          if (params.distortionType !== void 0) {
            this.opts.distortionType = params.distortionType;
          }
          if (params.distortionOversample !== void 0) {
            this.opts.distortionOversample = params.distortionOversample;
            this.waveShaper.oversample = params.distortionOversample;
          }
          if (params.distortionDrive !== void 0 || params.distortionType !== void 0) {
            this.waveShaper.curve = this.createDistortionCurve(this.opts.distortionDrive, this.opts.distortionType);
          }
          if (params.distortionMix !== void 0) {
            this.opts.distortionMix = this.clamp(params.distortionMix, 0, 1);
            this.ramp(this.distortionCleanGain.gain, 1 - this.opts.distortionMix, duration, now);
            this.ramp(this.distortionWetGain.gain, this.opts.distortionMix, duration, now);
          }
        };
        WebAudioFilterEffectChannel2.prototype.$play = function() {
          var _this = this;
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          this.$ensureDuckConnected();
          if (this.bufferSource) {
            this.bufferSource.onended = null;
            this.bufferSource.disconnect();
            this.bufferSource = null;
          }
          var context = this.context;
          var buffer = this.$audioBuffer;
          if (!buffer) {
            return;
          }
          var source = context.createBufferSource();
          this.bufferSource = source;
          source.buffer = buffer;
          source.connect(this.effectInput);
          source.onended = function() {
            source.disconnect();
            _this.bufferSource = null;
            _this.onPlayEnd();
          };
          this._startTime = Date.now();
          var offset = Math.min(this.$startTime || 0, Math.max(0, buffer.duration - 1e-3));
          source.start(0, offset);
          this.$triggerDuckIfNeeded();
          this._currentTime = offset;
        };
        WebAudioFilterEffectChannel2.prototype.toFilter = function(fadeMs) {
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          this._isFilterOn = true;
          var duration = (fadeMs !== void 0 ? fadeMs : this.opts.fadeMs) / 1e3;
          var now = this.context.currentTime;
          this.ramp(this.dryGain.gain, 0, duration, now);
          this.ramp(this.wetGain.gain, this.opts.filterGain, duration, now);
          this.ramp(this.highpass.frequency, this.opts.highpassHz, duration, now);
          this.ramp(this.lowpass.frequency, this.opts.lowpassHz, duration, now);
        };
        WebAudioFilterEffectChannel2.prototype.toNormal = function(fadeMs) {
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          this._isFilterOn = false;
          var duration = (fadeMs !== void 0 ? fadeMs : this.opts.fadeMs) / 1e3;
          var now = this.context.currentTime;
          this.ramp(this.dryGain.gain, this.opts.normalGain, duration, now);
          this.ramp(this.wetGain.gain, 0, duration, now);
        };
        WebAudioFilterEffectChannel2.prototype.setFilter = function(params) {
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          var duration = (params.fadeMs !== void 0 ? params.fadeMs : 300) / 1e3;
          var now = this.context.currentTime;
          if (params.filterGain !== void 0) {
            this.opts.filterGain = params.filterGain;
            if (this._isFilterOn) {
              this.ramp(this.wetGain.gain, params.filterGain, duration, now);
            }
          }
          if (params.highpassHz !== void 0) {
            this.opts.highpassHz = params.highpassHz;
            this.ramp(this.highpass.frequency, params.highpassHz, duration, now);
          }
          if (params.lowpassHz !== void 0) {
            this.opts.lowpassHz = params.lowpassHz;
            this.ramp(this.lowpass.frequency, params.lowpassHz, duration, now);
          }
          if (params.filterQ !== void 0) {
            this.opts.filterQ = params.filterQ;
            this.ramp(this.highpass.Q, params.filterQ, duration, now);
            this.ramp(this.lowpass.Q, params.filterQ, duration, now);
          }
        };
        Object.defineProperty(WebAudioFilterEffectChannel2.prototype, "isFilterOn", {
          /**
           * 当前是否处于 Filter 状态
           */
          get: function() {
            return this._isFilterOn;
          },
          enumerable: true,
          configurable: true
        });
        WebAudioFilterEffectChannel2.prototype.stop = function() {
          this.$disconnectDuck();
          if (this.bufferSource) {
            var sourceNode = this.bufferSource;
            sourceNode.onended = null;
            try {
              if (sourceNode.stop) {
                sourceNode.stop(0);
              } else {
                sourceNode.noteOff(0);
              }
            } catch (e) {
            }
            sourceNode.disconnect();
            this.bufferSource = null;
            this.$audioBuffer = null;
          }
          this.disconnectEffectGraph();
          if (!this.isStopped) {
            egret2.sys.$popSoundChannel(this);
          }
          this.isStopped = true;
        };
        Object.defineProperty(WebAudioFilterEffectChannel2.prototype, "volume", {
          /**
           * @private
           * @inheritDoc
           */
          get: function() {
            return this._volume;
          },
          /**
           * @inheritDoc
           */
          set: function(value) {
            if (this.isStopped) {
              egret2.$error(1036);
              return;
            }
            this._volume = this.clamp(value, 0, 1);
            this.opts.volume = this._volume;
            this.gain.gain.value = this._volume;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebAudioFilterEffectChannel2.prototype, "position", {
          /**
           * @private
           * @inheritDoc
           */
          get: function() {
            if (this.bufferSource) {
              return (Date.now() - this._startTime) / 1e3 + this.$startTime;
            }
            return 0;
          },
          enumerable: true,
          configurable: true
        });
        WebAudioFilterEffectChannel2.prototype.ramp = function(param, target, duration, now) {
          param.cancelScheduledValues(now);
          param.setValueAtTime(param.value, now);
          if (duration <= 0) {
            param.setValueAtTime(target, now);
          } else {
            param.linearRampToValueAtTime(target, now + duration);
          }
        };
        WebAudioFilterEffectChannel2.prototype.disconnectEffectGraph = function() {
          try {
            this.effectInput.disconnect();
          } catch (e) {
          }
          try {
            this.dryGain.disconnect();
          } catch (e) {
          }
          try {
            this.wetGain.disconnect();
          } catch (e) {
          }
          try {
            this.highpass.disconnect();
          } catch (e) {
          }
          try {
            this.lowpass.disconnect();
          } catch (e) {
          }
          try {
            this.gain.disconnect();
          } catch (e) {
          }
          try {
            this.distortionPreGain.disconnect();
          } catch (e) {
          }
          try {
            this.distortionCleanGain.disconnect();
          } catch (e) {
          }
          try {
            this.distortionWetGain.disconnect();
          } catch (e) {
          }
          try {
            this.waveShaper.disconnect();
          } catch (e) {
          }
        };
        return WebAudioFilterEffectChannel2;
      })(web2.WebAudioSoundChannel);
      web2.WebAudioFilterEffectChannel = WebAudioFilterEffectChannel;
      __reflect(WebAudioFilterEffectChannel.prototype, "egret.web.WebAudioFilterEffectChannel", ["egret.FilterSoundChannel"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebVideo = (function(_super) {
        __extends(WebVideo2, _super);
        function WebVideo2(url, cache2) {
          if (cache2 === void 0) {
            cache2 = true;
          }
          var _this = _super.call(this) || this;
          _this.loaded = false;
          _this.closed = false;
          _this.heightSet = NaN;
          _this.widthSet = NaN;
          _this.waiting = false;
          _this.userPause = false;
          _this.userPlay = false;
          _this.isPlayed = false;
          _this.screenChanged = function(e) {
            var isfullscreen = document.fullscreenEnabled || document.webkitIsFullScreen;
            if (!isfullscreen) {
              _this.checkFullScreen(false);
              if (!egret2.Capabilities.isMobile) {
                _this._fullscreen = isfullscreen;
              }
            }
          };
          _this._fullscreen = true;
          _this.onVideoLoaded = function() {
            _this.video.removeEventListener("canplay", _this.onVideoLoaded);
            var video = _this.video;
            _this.loaded = true;
            if (_this.posterData) {
              _this.posterData.width = _this.getPlayWidth();
              _this.posterData.height = _this.getPlayHeight();
            }
            video.width = video.videoWidth;
            video.height = video.videoHeight;
            window.setTimeout(function() {
              _this.dispatchEventWith(egret2.Event.COMPLETE);
            }, 200);
          };
          _this.$renderNode = new egret2.sys.BitmapNode();
          _this.src = url;
          _this.once(egret2.Event.ADDED_TO_STAGE, _this.loadPoster, _this);
          if (url) {
            _this.load();
          }
          return _this;
        }
        WebVideo2.prototype.createNativeDisplayObject = function() {
          this.$nativeDisplayObject = new egret_native.NativeDisplayObject(
            1
            /* BITMAP */
          );
        };
        WebVideo2.prototype.load = function(url, cache2) {
          var _this = this;
          if (cache2 === void 0) {
            cache2 = true;
          }
          url = url || this.src;
          this.src = url;
          if (!url) {
            egret2.$error(3002);
          }
          if (this.video && this.video.src == url) {
            return;
          }
          var video;
          if (!this.video || egret2.Capabilities.isMobile) {
            video = document.createElement("video");
            this.video = video;
            video.controls = null;
          } else {
            video = this.video;
          }
          video.src = url;
          video.setAttribute("autoplay", "autoplay");
          video.setAttribute("webkit-playsinline", "true");
          video.addEventListener("canplay", this.onVideoLoaded);
          video.addEventListener("error", function() {
            return _this.onVideoError();
          });
          video.addEventListener("ended", function() {
            return _this.onVideoEnded();
          });
          var firstPause = false;
          video.addEventListener("canplay", function() {
            _this.waiting = false;
            if (!firstPause) {
              firstPause = true;
              video.pause();
            } else {
              if (_this.userPause) {
                _this.pause();
              } else if (_this.userPlay) {
                _this.play();
              }
            }
          });
          video.addEventListener("waiting", function() {
            _this.waiting = true;
          });
          video.load();
          this.videoPlay();
          video.style.position = "absolute";
          video.style.top = "0px";
          video.style.zIndex = "-88888";
          video.style.left = "0px";
          video.height = 1;
          video.width = 1;
        };
        WebVideo2.prototype.play = function(startTime, loop) {
          var _this = this;
          if (loop === void 0) {
            loop = false;
          }
          if (this.loaded == false) {
            this.load(this.src);
            this.once(egret2.Event.COMPLETE, function(e) {
              return _this.play(startTime, loop);
            }, this);
            return;
          }
          this.isPlayed = true;
          var video = this.video;
          if (startTime != void 0) {
            video.currentTime = +startTime || 0;
          }
          video.loop = !!loop;
          if (egret2.Capabilities.isMobile) {
            video.style.zIndex = "-88888";
          } else {
            video.style.zIndex = "9999";
          }
          video.style.position = "absolute";
          video.style.top = "0px";
          video.style.left = "0px";
          video.height = video.videoHeight;
          video.width = video.videoWidth;
          if (egret2.Capabilities.os != "Windows PC" && egret2.Capabilities.os != "Mac OS") {
            window.setTimeout(function() {
              video.width = 0;
            }, 1e3);
          }
          this.checkFullScreen(this._fullscreen);
        };
        WebVideo2.prototype.videoPlay = function() {
          this.userPause = false;
          if (this.waiting) {
            this.userPlay = true;
            return;
          }
          this.userPlay = false;
          this.video.play();
        };
        WebVideo2.prototype.checkFullScreen = function(playFullScreen) {
          var video = this.video;
          if (playFullScreen) {
            if (video.parentElement == null) {
              video.removeAttribute("webkit-playsinline");
              document.body.appendChild(video);
            }
            egret2.stopTick(this.markDirty, this);
            this.goFullscreen();
          } else {
            if (video.parentElement != null) {
              video.parentElement.removeChild(video);
            }
            video.setAttribute("webkit-playsinline", "true");
            this.setFullScreenMonitor(false);
            egret2.startTick(this.markDirty, this);
            if (egret2.Capabilities.isMobile) {
              this.video.currentTime = 0;
              this.onVideoEnded();
              return;
            }
          }
          this.videoPlay();
        };
        WebVideo2.prototype.goFullscreen = function() {
          var video = this.video;
          var fullscreenType;
          fullscreenType = egret2.web.getPrefixStyleName("requestFullscreen", video);
          if (!video[fullscreenType]) {
            fullscreenType = egret2.web.getPrefixStyleName("requestFullScreen", video);
            if (!video[fullscreenType]) {
              return true;
            }
          }
          video.removeAttribute("webkit-playsinline");
          video[fullscreenType]();
          this.setFullScreenMonitor(true);
          return true;
        };
        WebVideo2.prototype.setFullScreenMonitor = function(use) {
          var video = this.video;
          if (use) {
            video.addEventListener("mozfullscreenchange", this.screenChanged);
            video.addEventListener("webkitfullscreenchange", this.screenChanged);
            video.addEventListener("mozfullscreenerror", this.screenError);
            video.addEventListener("webkitfullscreenerror", this.screenError);
          } else {
            video.removeEventListener("mozfullscreenchange", this.screenChanged);
            video.removeEventListener("webkitfullscreenchange", this.screenChanged);
            video.removeEventListener("mozfullscreenerror", this.screenError);
            video.removeEventListener("webkitfullscreenerror", this.screenError);
          }
        };
        WebVideo2.prototype.screenError = function() {
          egret2.$error(3014);
        };
        WebVideo2.prototype.exitFullscreen = function() {
          if (document["exitFullscreen"]) {
            document["exitFullscreen"]();
          } else if (document["msExitFullscreen"]) {
            document["msExitFullscreen"]();
          } else if (document["mozCancelFullScreen"]) {
            document["mozCancelFullScreen"]();
          } else if (document["oCancelFullScreen"]) {
            document["oCancelFullScreen"]();
          } else if (document["webkitExitFullscreen"]) {
            document["webkitExitFullscreen"]();
          } else {
          }
        };
        WebVideo2.prototype.onVideoEnded = function() {
          this.pause();
          this.isPlayed = false;
          this.dispatchEventWith(egret2.Event.ENDED);
        };
        WebVideo2.prototype.onVideoError = function() {
          this.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
        };
        WebVideo2.prototype.close = function() {
          var _this = this;
          this.closed = true;
          this.video.removeEventListener("canplay", this.onVideoLoaded);
          this.video.removeEventListener("error", function() {
            return _this.onVideoError();
          });
          this.video.removeEventListener("ended", function() {
            return _this.onVideoEnded();
          });
          this.pause();
          if (this.loaded == false && this.video)
            this.video.src = "";
          if (this.video && this.video.parentElement) {
            this.video.parentElement.removeChild(this.video);
            this.video = null;
          }
          this.loaded = false;
        };
        WebVideo2.prototype.pause = function() {
          this.userPlay = false;
          if (this.waiting) {
            this.userPause = true;
            return;
          }
          this.userPause = false;
          this.video.pause();
          egret2.stopTick(this.markDirty, this);
        };
        Object.defineProperty(WebVideo2.prototype, "volume", {
          /**
           * @inheritDoc
           */
          get: function() {
            if (!this.video)
              return 1;
            return this.video.volume;
          },
          /**
           * @inheritDoc
           */
          set: function(value) {
            if (!this.video)
              return;
            this.video.volume = value;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebVideo2.prototype, "position", {
          /**
           * @inheritDoc
           */
          get: function() {
            if (!this.video)
              return 0;
            return this.video.currentTime;
          },
          /**
           * @inheritDoc
           */
          set: function(value) {
            if (!this.video)
              return;
            this.video.currentTime = value;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebVideo2.prototype, "fullscreen", {
          /**
           * @inheritDoc
           */
          get: function() {
            return this._fullscreen;
          },
          /**
           * @inheritDoc
           */
          set: function(value) {
            if (egret2.Capabilities.isMobile) {
              return;
            }
            this._fullscreen = !!value;
            if (this.video && this.video.paused == false) {
              this.checkFullScreen(this._fullscreen);
            }
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebVideo2.prototype, "bitmapData", {
          /**
           * @inheritDoc
           */
          get: function() {
            if (!this.video || !this.loaded)
              return null;
            if (!this._bitmapData) {
              this.video.width = this.video.videoWidth;
              this.video.height = this.video.videoHeight;
              this._bitmapData = new egret2.BitmapData(this.video);
              this._bitmapData.$deleteSource = false;
            }
            return this._bitmapData;
          },
          enumerable: true,
          configurable: true
        });
        WebVideo2.prototype.loadPoster = function() {
          var _this = this;
          var poster = this.poster;
          if (!poster)
            return;
          var imageLoader = new egret2.ImageLoader();
          imageLoader.once(egret2.Event.COMPLETE, function(e) {
            var posterData = imageLoader.data;
            _this.posterData = imageLoader.data;
            _this.$renderDirty = true;
            _this.posterData.width = _this.getPlayWidth();
            _this.posterData.height = _this.getPlayHeight();
            if (egret2.nativeRender) {
              var texture = new egret2.Texture();
              texture._setBitmapData(_this.posterData);
              _this.$nativeDisplayObject.setTexture(texture);
            }
          }, this);
          imageLoader.load(poster);
        };
        WebVideo2.prototype.$measureContentBounds = function(bounds) {
          var bitmapData = this.bitmapData;
          var posterData = this.posterData;
          if (bitmapData) {
            bounds.setTo(0, 0, this.getPlayWidth(), this.getPlayHeight());
          } else if (posterData) {
            bounds.setTo(0, 0, this.getPlayWidth(), this.getPlayHeight());
          } else {
            bounds.setEmpty();
          }
        };
        WebVideo2.prototype.getPlayWidth = function() {
          if (!isNaN(this.widthSet)) {
            return this.widthSet;
          }
          if (this.bitmapData) {
            return this.bitmapData.width;
          }
          if (this.posterData) {
            return this.posterData.width;
          }
          return NaN;
        };
        WebVideo2.prototype.getPlayHeight = function() {
          if (!isNaN(this.heightSet)) {
            return this.heightSet;
          }
          if (this.bitmapData) {
            return this.bitmapData.height;
          }
          if (this.posterData) {
            return this.posterData.height;
          }
          return NaN;
        };
        WebVideo2.prototype.$updateRenderNode = function() {
          var node = this.$renderNode;
          var bitmapData = this.bitmapData;
          var posterData = this.posterData;
          var width = this.getPlayWidth();
          var height = this.getPlayHeight();
          if ((!this.isPlayed || egret2.Capabilities.isMobile) && posterData) {
            node.image = posterData;
            node.imageWidth = width;
            node.imageHeight = height;
            node.drawImage(0, 0, posterData.width, posterData.height, 0, 0, width, height);
          } else if (this.isPlayed && bitmapData) {
            node.image = bitmapData;
            node.imageWidth = bitmapData.width;
            node.imageHeight = bitmapData.height;
            egret2.WebGLUtils.deleteWebGLTexture(bitmapData.webGLTexture);
            bitmapData.webGLTexture = null;
            node.drawImage(0, 0, bitmapData.width, bitmapData.height, 0, 0, width, height);
          }
        };
        WebVideo2.prototype.markDirty = function() {
          this.$renderDirty = true;
          return true;
        };
        WebVideo2.prototype.$setHeight = function(value) {
          this.heightSet = value;
          if (this.paused) {
            var self_1 = this;
            this.$renderDirty = true;
            window.setTimeout(function() {
              self_1.$renderDirty = false;
            }, 200);
          }
          _super.prototype.$setHeight.call(this, value);
        };
        WebVideo2.prototype.$setWidth = function(value) {
          this.widthSet = value;
          if (this.paused) {
            var self_2 = this;
            this.$renderDirty = true;
            window.setTimeout(function() {
              self_2.$renderDirty = false;
            }, 200);
          }
          _super.prototype.$setWidth.call(this, value);
        };
        Object.defineProperty(WebVideo2.prototype, "paused", {
          get: function() {
            if (this.video) {
              return this.video.paused;
            }
            return true;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebVideo2.prototype, "length", {
          /**
           * @inheritDoc
           */
          get: function() {
            if (this.video) {
              return this.video.duration;
            }
            throw new Error("Video not loaded!");
          },
          enumerable: true,
          configurable: true
        });
        return WebVideo2;
      })(egret2.DisplayObject);
      web2.WebVideo = WebVideo;
      __reflect(WebVideo.prototype, "egret.web.WebVideo", ["egret.Video", "egret.DisplayObject"]);
      egret2.Video = WebVideo;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebHttpRequest = (function(_super) {
        __extends(WebHttpRequest2, _super);
        function WebHttpRequest2() {
          var _this = _super.call(this) || this;
          _this.timeout = 0;
          _this._url = "";
          _this._method = "";
          return _this;
        }
        Object.defineProperty(WebHttpRequest2.prototype, "response", {
          /**
           * @private
           * 本次请求返回的数据，数据类型根据responseType设置的值确定。
           */
          get: function() {
            if (!this._xhr) {
              return null;
            }
            if (this._xhr.response != void 0) {
              return this._xhr.response;
            }
            if (this._responseType == "text") {
              return this._xhr.responseText;
            }
            if (this._responseType == "arraybuffer" && /msie 9.0/i.test(navigator.userAgent)) {
              var w = window;
              return w.convertResponseBodyToText(this._xhr["responseBody"]);
            }
            if (this._responseType == "document") {
              return this._xhr.responseXML;
            }
            return null;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebHttpRequest2.prototype, "responseType", {
          /**
           * @private
           * 设置返回的数据格式，请使用 HttpResponseType 里定义的枚举值。设置非法的值或不设置，都将使用HttpResponseType.TEXT。
           */
          get: function() {
            return this._responseType;
          },
          set: function(value) {
            this._responseType = value;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(WebHttpRequest2.prototype, "withCredentials", {
          /**
           * @private
           * 表明在进行跨站(cross-site)的访问控制(Access-Control)请求时，是否使用认证信息(例如cookie或授权的header)。 默认为 false。(这个标志不会影响同站的请求)
           */
          get: function() {
            return this._withCredentials;
          },
          set: function(value) {
            this._withCredentials = value;
          },
          enumerable: true,
          configurable: true
        });
        WebHttpRequest2.prototype.getXHR = function() {
          if (window["XMLHttpRequest"]) {
            return new window["XMLHttpRequest"]();
          } else {
            return new ActiveXObject("MSXML2.XMLHTTP");
          }
        };
        WebHttpRequest2.prototype.open = function(url, method) {
          if (method === void 0) {
            method = "GET";
          }
          this._url = url;
          this._method = method;
          if (this._xhr) {
            this._xhr.abort();
            this._xhr = null;
          }
          var xhr = this.getXHR();
          if (window["XMLHttpRequest"]) {
            xhr.addEventListener("load", this.onload.bind(this));
            xhr.addEventListener("error", this.onerror.bind(this));
          } else {
            xhr.onreadystatechange = this.onReadyStateChange.bind(this);
          }
          xhr.onprogress = this.updateProgress.bind(this);
          xhr.ontimeout = this.onTimeout.bind(this);
          xhr.open(this._method, this._url, true);
          this._xhr = xhr;
        };
        WebHttpRequest2.prototype.send = function(data) {
          if (this._responseType != null) {
            this._xhr.responseType = this._responseType;
          }
          if (this._withCredentials != null) {
            this._xhr.withCredentials = this._withCredentials;
          }
          if (this.headerObj) {
            for (var key in this.headerObj) {
              this._xhr.setRequestHeader(key, this.headerObj[key]);
            }
          }
          this._xhr.timeout = this.timeout;
          this._xhr.send(data);
        };
        WebHttpRequest2.prototype.abort = function() {
          if (this._xhr) {
            this._xhr.abort();
          }
        };
        WebHttpRequest2.prototype.getAllResponseHeaders = function() {
          if (!this._xhr) {
            return null;
          }
          var result = this._xhr.getAllResponseHeaders();
          return result ? result : "";
        };
        WebHttpRequest2.prototype.setRequestHeader = function(header, value) {
          if (!this.headerObj) {
            this.headerObj = {};
          }
          this.headerObj[header] = value;
        };
        WebHttpRequest2.prototype.getResponseHeader = function(header) {
          if (!this._xhr) {
            return null;
          }
          var result = this._xhr.getResponseHeader(header);
          return result ? result : "";
        };
        WebHttpRequest2.prototype.onTimeout = function() {
          if (true) {
            egret2.$warn(1052, this._url);
          }
          this.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
        };
        WebHttpRequest2.prototype.onReadyStateChange = function() {
          var xhr = this._xhr;
          if (xhr.readyState == 4) {
            var ioError_1 = xhr.status >= 400 || xhr.status == 0;
            var url_1 = this._url;
            var self_3 = this;
            window.setTimeout(function() {
              if (ioError_1) {
                if (!self_3.hasEventListener(egret2.IOErrorEvent.IO_ERROR)) {
                  egret2.$error(1011, url_1);
                }
                self_3.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
              } else {
                self_3.dispatchEventWith(egret2.Event.COMPLETE);
              }
            }, 0);
          }
        };
        WebHttpRequest2.prototype.updateProgress = function(event) {
          if (event.lengthComputable) {
            egret2.ProgressEvent.dispatchProgressEvent(this, egret2.ProgressEvent.PROGRESS, event.loaded, event.total);
          }
        };
        WebHttpRequest2.prototype.onload = function() {
          var self = this;
          var xhr = this._xhr;
          var url = this._url;
          var ioError = xhr.status >= 400;
          window.setTimeout(function() {
            if (ioError) {
              if (!self.hasEventListener(egret2.IOErrorEvent.IO_ERROR)) {
                egret2.$error(1011, url);
              }
              self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
            } else {
              self.dispatchEventWith(egret2.Event.COMPLETE);
            }
          }, 0);
        };
        WebHttpRequest2.prototype.onerror = function() {
          var url = this._url;
          var self = this;
          window.setTimeout(function() {
            if (!self.hasEventListener(egret2.IOErrorEvent.IO_ERROR)) {
              egret2.$error(1011, url);
            }
            self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
          }, 0);
        };
        return WebHttpRequest2;
      })(egret2.EventDispatcher);
      web2.WebHttpRequest = WebHttpRequest;
      __reflect(WebHttpRequest.prototype, "egret.web.WebHttpRequest", ["egret.HttpRequest"]);
      egret2.HttpRequest = WebHttpRequest;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var winURL = window["URL"] || window["webkitURL"];
      var WebImageLoader = (function(_super) {
        __extends(WebImageLoader2, _super);
        function WebImageLoader2() {
          var _this = _super !== null && _super.apply(this, arguments) || this;
          _this.data = null;
          _this._crossOrigin = null;
          _this._hasCrossOriginSet = false;
          _this.currentImage = null;
          _this.request = null;
          return _this;
        }
        Object.defineProperty(WebImageLoader2.prototype, "crossOrigin", {
          get: function() {
            return this._crossOrigin;
          },
          set: function(value) {
            this._hasCrossOriginSet = true;
            this._crossOrigin = value;
          },
          enumerable: true,
          configurable: true
        });
        WebImageLoader2.prototype.load = function(url) {
          if (web2.Html5Capatibility._canUseBlob && url.indexOf("wxLocalResource:") != 0 && url.indexOf("data:") != 0 && url.indexOf("http:") != 0 && url.indexOf("https:") != 0) {
            var request = this.request;
            if (!request) {
              request = this.request = new egret2.web.WebHttpRequest();
              request.addEventListener(egret2.Event.COMPLETE, this.onBlobLoaded, this);
              request.addEventListener(egret2.IOErrorEvent.IO_ERROR, this.onBlobError, this);
              request.responseType = "blob";
            }
            if (true) {
              this.currentURL = url;
            }
            request.open(url);
            request.send();
          } else {
            this.loadImage(url);
          }
        };
        WebImageLoader2.prototype.onBlobLoaded = function(event) {
          var blob = this.request.response;
          this.request = void 0;
          this.loadImage(winURL.createObjectURL(blob));
        };
        WebImageLoader2.prototype.onBlobError = function(event) {
          this.dispatchIOError(this.currentURL);
          this.request = void 0;
        };
        WebImageLoader2.prototype.loadImage = function(src) {
          var image = new Image();
          this.data = null;
          this.currentImage = image;
          if (this._hasCrossOriginSet) {
            if (this._crossOrigin) {
              image.crossOrigin = this._crossOrigin;
            }
          } else {
            if (WebImageLoader2.crossOrigin) {
              image.crossOrigin = WebImageLoader2.crossOrigin;
            }
          }
          image.onload = this.onImageComplete.bind(this);
          image.onerror = this.onLoadError.bind(this);
          image.src = src;
        };
        WebImageLoader2.prototype.onImageComplete = function(event) {
          var image = this.getImage(event);
          if (!image) {
            return;
          }
          this.data = new egret2.BitmapData(image);
          var self = this;
          window.setTimeout(function() {
            self.dispatchEventWith(egret2.Event.COMPLETE);
          }, 0);
        };
        WebImageLoader2.prototype.onLoadError = function(event) {
          var image = this.getImage(event);
          if (!image) {
            return;
          }
          this.dispatchIOError(image.src);
        };
        WebImageLoader2.prototype.dispatchIOError = function(url) {
          var self = this;
          window.setTimeout(function() {
            if (!self.hasEventListener(egret2.IOErrorEvent.IO_ERROR)) {
              egret2.$error(1011, url);
            }
            self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
          }, 0);
        };
        WebImageLoader2.prototype.getImage = function(event) {
          var image = event.target;
          var url = image.src;
          if (url.indexOf("blob:") == 0) {
            try {
              winURL.revokeObjectURL(image.src);
            } catch (e) {
              egret2.$warn(1037);
            }
          }
          image.onerror = null;
          image.onload = null;
          if (this.currentImage !== image) {
            return null;
          }
          this.currentImage = null;
          return image;
        };
        WebImageLoader2.crossOrigin = null;
        return WebImageLoader2;
      })(egret2.EventDispatcher);
      web2.WebImageLoader = WebImageLoader;
      __reflect(WebImageLoader.prototype, "egret.web.WebImageLoader", ["egret.ImageLoader"]);
      egret2.ImageLoader = WebImageLoader;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var HTML5StageText = (function(_super) {
        __extends(HTML5StageText2, _super);
        function HTML5StageText2() {
          var _this = _super.call(this) || this;
          _this._isNeedShow = false;
          _this.inputElement = null;
          _this.inputDiv = null;
          _this._gscaleX = 0;
          _this._gscaleY = 0;
          _this.textValue = "";
          _this.colorValue = 16777215;
          _this._styleInfoes = {};
          return _this;
        }
        HTML5StageText2.prototype.$setTextField = function(textfield) {
          this.$textfield = textfield;
          return true;
        };
        HTML5StageText2.prototype.$addToStage = function() {
          this.htmlInput = egret2.web.$getTextAdapter(this.$textfield);
        };
        HTML5StageText2.prototype._initElement = function() {
          var point = this.$textfield.localToGlobal(0, 0);
          var x = point.x;
          var y = point.y;
          var scaleX = this.htmlInput.$scaleX;
          var scaleY = this.htmlInput.$scaleY;
          this.inputDiv.style.left = x * scaleX + "px";
          this.inputDiv.style.top = y * scaleY + "px";
          if (this.$textfield.multiline && this.$textfield.height > this.$textfield.size) {
            this.inputDiv.style.top = y * scaleY + "px";
            this.inputElement.style.top = -this.$textfield.lineSpacing / 2 * scaleY + "px";
          } else {
            this.inputDiv.style.top = y * scaleY + "px";
            this.inputElement.style.top = "0px";
          }
          var node = this.$textfield;
          var cX = 1;
          var cY = 1;
          var rotation = 0;
          while (node.parent) {
            cX *= node.scaleX;
            cY *= node.scaleY;
            rotation += node.rotation;
            node = node.parent;
          }
          var transformKey = egret2.web.getPrefixStyleName("transform");
          this.inputDiv.style[transformKey] = "rotate(" + rotation + "deg)";
          this._gscaleX = scaleX * cX;
          this._gscaleY = scaleY * cY;
        };
        HTML5StageText2.prototype.$show = function() {
          if (!this.htmlInput.isCurrentStageText(this)) {
            this.inputElement = this.htmlInput.getInputElement(this);
            if (!this.$textfield.multiline) {
              this.inputElement.type = this.$textfield.inputType;
            }
            this.inputDiv = this.htmlInput._inputDIV;
          } else {
            this.inputElement.onblur = null;
          }
          this.htmlInput._needShow = true;
          this._isNeedShow = true;
          this._initElement();
        };
        HTML5StageText2.prototype.onBlurHandler = function() {
          this.htmlInput.clearInputElement();
          window.scrollTo(0, 0);
        };
        HTML5StageText2.prototype.onFocusHandler = function() {
          var self = this;
          window.setTimeout(function() {
            if (self.inputElement) {
              self.inputElement.scrollIntoView();
            }
          }, 200);
        };
        HTML5StageText2.prototype.executeShow = function() {
          var self = this;
          this.inputElement.value = this.$getText();
          if (this.inputElement.onblur == null) {
            this.inputElement.onblur = this.onBlurHandler.bind(this);
          }
          if (this.inputElement.onfocus == null) {
            this.inputElement.onfocus = this.onFocusHandler.bind(this);
          }
          this.$resetStageText();
          if (this.$textfield.maxChars > 0) {
            this.inputElement.setAttribute("maxlength", this.$textfield.maxChars);
          } else {
            this.inputElement.removeAttribute("maxlength");
          }
          this.inputElement.selectionStart = this.inputElement.value.length;
          this.inputElement.selectionEnd = this.inputElement.value.length;
          this.inputElement.focus();
        };
        HTML5StageText2.prototype.$hide = function() {
          if (this.htmlInput) {
            this.htmlInput.disconnectStageText(this);
          }
        };
        HTML5StageText2.prototype.$getText = function() {
          if (!this.textValue) {
            this.textValue = "";
          }
          return this.textValue;
        };
        HTML5StageText2.prototype.$setText = function(value) {
          this.textValue = value;
          this.resetText();
          return true;
        };
        HTML5StageText2.prototype.resetText = function() {
          if (this.inputElement) {
            this.inputElement.value = this.textValue;
          }
        };
        HTML5StageText2.prototype.$setColor = function(value) {
          this.colorValue = value;
          this.resetColor();
          return true;
        };
        HTML5StageText2.prototype.resetColor = function() {
          if (this.inputElement) {
            this.setElementStyle("color", egret2.toColorString(this.colorValue));
          }
        };
        HTML5StageText2.prototype.$onBlur = function() {
        };
        HTML5StageText2.prototype._onInput = function() {
          var self = this;
          window.setTimeout(function() {
            if (self.inputElement && self.inputElement.selectionStart == self.inputElement.selectionEnd) {
              self.textValue = self.inputElement.value;
              egret2.Event.dispatchEvent(self, "updateText", false);
            }
          }, 0);
        };
        HTML5StageText2.prototype.setAreaHeight = function() {
          var textfield = this.$textfield;
          if (textfield.multiline) {
            var textheight = egret2.TextFieldUtils.$getTextHeight(textfield);
            if (textfield.height <= textfield.size) {
              this.setElementStyle("height", textfield.size * this._gscaleY + "px");
              this.setElementStyle("padding", "0px");
              this.setElementStyle("lineHeight", textfield.size * this._gscaleY + "px");
            } else if (textfield.height < textheight) {
              this.setElementStyle("height", textfield.height * this._gscaleY + "px");
              this.setElementStyle("padding", "0px");
              this.setElementStyle("lineHeight", (textfield.size + textfield.lineSpacing) * this._gscaleY + "px");
            } else {
              this.setElementStyle("height", (textheight + textfield.lineSpacing) * this._gscaleY + "px");
              var rap = (textfield.height - textheight) * this._gscaleY;
              var valign = egret2.TextFieldUtils.$getValign(textfield);
              var top_1 = rap * valign;
              var bottom = rap - top_1;
              this.setElementStyle("padding", top_1 + "px 0px " + bottom + "px 0px");
              this.setElementStyle("lineHeight", (textfield.size + textfield.lineSpacing) * this._gscaleY + "px");
            }
          }
        };
        HTML5StageText2.prototype._onClickHandler = function(e) {
          if (this._isNeedShow) {
            e.stopImmediatePropagation();
            this._isNeedShow = false;
            this.executeShow();
            this.dispatchEvent(new egret2.Event("focus"));
          }
        };
        HTML5StageText2.prototype._onDisconnect = function() {
          this.inputElement = null;
          this.dispatchEvent(new egret2.Event("blur"));
        };
        HTML5StageText2.prototype.setElementStyle = function(style, value) {
          if (this.inputElement) {
            if (this._styleInfoes[style] != value) {
              this.inputElement.style[style] = value;
            }
          }
        };
        HTML5StageText2.prototype.$removeFromStage = function() {
          if (this.inputElement) {
            this.htmlInput.disconnectStageText(this);
          }
        };
        HTML5StageText2.prototype.$resetStageText = function() {
          if (this.inputElement) {
            var textfield = this.$textfield;
            this.setElementStyle("fontFamily", textfield.fontFamily);
            this.setElementStyle("fontStyle", textfield.italic ? "italic" : "normal");
            this.setElementStyle("fontWeight", textfield.bold ? "bold" : "normal");
            this.setElementStyle("textAlign", textfield.textAlign);
            this.setElementStyle("fontSize", textfield.size * this._gscaleY + "px");
            this.setElementStyle("color", egret2.toColorString(textfield.textColor));
            var tw = void 0;
            if (textfield.stage) {
              tw = textfield.localToGlobal(0, 0).x;
              tw = Math.min(textfield.width, textfield.stage.stageWidth - tw);
            } else {
              tw = textfield.width;
            }
            this.setElementStyle("width", tw * this._gscaleX + "px");
            this.setElementStyle("verticalAlign", textfield.verticalAlign);
            if (textfield.multiline) {
              this.setAreaHeight();
            } else {
              this.setElementStyle("lineHeight", textfield.size * this._gscaleY + "px");
              if (textfield.height < textfield.size) {
                this.setElementStyle("height", textfield.size * this._gscaleY + "px");
                var bottom = textfield.size / 2 * this._gscaleY;
                this.setElementStyle("padding", "0px 0px " + bottom + "px 0px");
              } else {
                this.setElementStyle("height", textfield.size * this._gscaleY + "px");
                var rap = (textfield.height - textfield.size) * this._gscaleY;
                var valign = egret2.TextFieldUtils.$getValign(textfield);
                var top_2 = rap * valign;
                var bottom = rap - top_2;
                if (bottom < textfield.size / 2 * this._gscaleY) {
                  bottom = textfield.size / 2 * this._gscaleY;
                }
                this.setElementStyle("padding", top_2 + "px 0px " + bottom + "px 0px");
              }
            }
            this.inputDiv.style.clip = "rect(0px " + textfield.width * this._gscaleX + "px " + textfield.height * this._gscaleY + "px 0px)";
            this.inputDiv.style.height = textfield.height * this._gscaleY + "px";
            this.inputDiv.style.width = tw * this._gscaleX + "px";
          }
        };
        return HTML5StageText2;
      })(egret2.EventDispatcher);
      web2.HTML5StageText = HTML5StageText;
      __reflect(HTML5StageText.prototype, "egret.web.HTML5StageText", ["egret.StageText"]);
      egret2.StageText = HTML5StageText;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  (function(egret2) {
    var web;
    (function(web2) {
      var HTMLInput = (function() {
        function HTMLInput2() {
          this._needShow = false;
          this.$scaleX = 1;
          this.$scaleY = 1;
        }
        HTMLInput2.prototype.isInputOn = function() {
          return this._stageText != null;
        };
        HTMLInput2.prototype.isCurrentStageText = function(stageText) {
          return this._stageText == stageText;
        };
        HTMLInput2.prototype.initValue = function(dom) {
          dom.style.position = "absolute";
          dom.style.left = "0px";
          dom.style.top = "0px";
          dom.style.border = "none";
          dom.style.padding = "0";
        };
        HTMLInput2.prototype.$updateSize = function() {
          if (!this.canvas) {
            return;
          }
          this.$scaleX = egret2.sys.DisplayList.$canvasScaleX;
          this.$scaleY = egret2.sys.DisplayList.$canvasScaleY;
          this.StageDelegateDiv.style.left = this.canvas.style.left;
          this.StageDelegateDiv.style.top = this.canvas.style.top;
          var transformKey = egret2.web.getPrefixStyleName("transform");
          this.StageDelegateDiv.style[transformKey] = this.canvas.style[transformKey];
          this.StageDelegateDiv.style[egret2.web.getPrefixStyleName("transformOrigin")] = "0% 0% 0px";
        };
        HTMLInput2.prototype._initStageDelegateDiv = function(container, canvas) {
          this.canvas = canvas;
          var self = this;
          var stageDelegateDiv;
          if (!stageDelegateDiv) {
            stageDelegateDiv = document.createElement("div");
            this.StageDelegateDiv = stageDelegateDiv;
            stageDelegateDiv.id = "StageDelegateDiv";
            container.appendChild(stageDelegateDiv);
            self.initValue(stageDelegateDiv);
            self._inputDIV = document.createElement("div");
            self.initValue(self._inputDIV);
            self._inputDIV.style.width = "0px";
            self._inputDIV.style.height = "0px";
            self._inputDIV.style.left = "0px";
            self._inputDIV.style.top = "-100px";
            self._inputDIV.style[egret2.web.getPrefixStyleName("transformOrigin")] = "0% 0% 0px";
            stageDelegateDiv.appendChild(self._inputDIV);
            this.canvas.addEventListener("click", function(e) {
              if (self._needShow) {
                self._needShow = false;
                self._stageText._onClickHandler(e);
                self.show();
              } else {
                if (self._inputElement) {
                  self.clearInputElement();
                  self._inputElement.blur();
                  self._inputElement = null;
                }
              }
            });
            self.initInputElement(true);
            self.initInputElement(false);
          }
        };
        HTMLInput2.prototype.initInputElement = function(multiline) {
          var self = this;
          var inputElement;
          if (multiline) {
            inputElement = document.createElement("textarea");
            inputElement.style["resize"] = "none";
            self._multiElement = inputElement;
            inputElement.id = "egretTextarea";
          } else {
            inputElement = document.createElement("input");
            self._simpleElement = inputElement;
            inputElement.id = "egretInput";
          }
          if (!multiline) inputElement.type = "text";
          self._inputDIV.appendChild(inputElement);
          inputElement.setAttribute("tabindex", "-1");
          inputElement.style.width = "1px";
          inputElement.style.height = "12px";
          self.initValue(inputElement);
          inputElement.style.outline = "thin";
          inputElement.style.background = "none";
          inputElement.style.overflow = "hidden";
          inputElement.style.wordBreak = "break-all";
          inputElement.style.opacity = 0;
          inputElement.oninput = function() {
            if (self._stageText) {
              self._stageText._onInput();
            }
          };
        };
        HTMLInput2.prototype.show = function() {
          var self = this;
          var inputElement = self._inputElement;
          egret2.$callAsync(function() {
            inputElement.style.opacity = 1;
          }, self);
        };
        HTMLInput2.prototype.disconnectStageText = function(stageText) {
          if (this._stageText == null || this._stageText == stageText) {
            if (this._inputElement) {
              this._inputElement.blur();
            }
            this.clearInputElement();
          }
          this._needShow = false;
        };
        HTMLInput2.prototype.clearInputElement = function() {
          var self = this;
          if (self._inputElement) {
            self._inputElement.value = "";
            self._inputElement.onblur = null;
            self._inputElement.onfocus = null;
            self._inputElement.style.width = "1px";
            self._inputElement.style.height = "12px";
            self._inputElement.style.left = "0px";
            self._inputElement.style.top = "0px";
            self._inputElement.style.opacity = 0;
            var otherElement = void 0;
            if (self._simpleElement == self._inputElement) {
              otherElement = self._multiElement;
            } else {
              otherElement = self._simpleElement;
            }
            otherElement.style.display = "block";
            self._inputDIV.style.left = "0px";
            self._inputDIV.style.top = "-100px";
            self._inputDIV.style.height = "0px";
            self._inputDIV.style.width = "0px";
          }
          if (self._stageText) {
            self._stageText._onDisconnect();
            self._stageText = null;
            this.canvas["userTyping"] = false;
            if (this.finishUserTyping) {
              this.finishUserTyping();
            }
          }
        };
        HTMLInput2.prototype.getInputElement = function(stageText) {
          var self = this;
          self.clearInputElement();
          self._stageText = stageText;
          this.canvas["userTyping"] = true;
          if (self._stageText.$textfield.multiline) {
            self._inputElement = self._multiElement;
          } else {
            self._inputElement = self._simpleElement;
          }
          var otherElement;
          if (self._simpleElement == self._inputElement) {
            otherElement = self._multiElement;
          } else {
            otherElement = self._simpleElement;
          }
          otherElement.style.display = "none";
          return self._inputElement;
        };
        return HTMLInput2;
      })();
      web2.HTMLInput = HTMLInput;
      __reflect(HTMLInput.prototype, "egret.web.HTMLInput");
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  (function(egret2) {
    var web;
    (function(web2) {
      var stageToTextLayerMap = {};
      var stageToCanvasMap = {};
      var stageToContainerMap = {};
      function $getTextAdapter(textfield) {
        var stageHash = textfield.stage ? textfield.stage.$hashCode : 0;
        var adapter = stageToTextLayerMap[stageHash];
        var canvas = stageToCanvasMap[stageHash];
        var container = stageToContainerMap[stageHash];
        if (canvas && container) {
          delete stageToCanvasMap[stageHash];
          delete stageToContainerMap[stageHash];
        }
        return adapter;
      }
      web2.$getTextAdapter = $getTextAdapter;
      function $cacheTextAdapter(adapter, stage, container, canvas) {
        adapter._initStageDelegateDiv(container, canvas);
        stageToTextLayerMap[stage.$hashCode] = adapter;
        stageToCanvasMap[stage.$hashCode] = canvas;
        stageToContainerMap[stage.$hashCode] = container;
      }
      web2.$cacheTextAdapter = $cacheTextAdapter;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var context = null;
      var fontCache = {};
      function measureText(text, fontFamily, fontSize, bold, italic) {
        if (!context) {
          createContext();
        }
        var font = "";
        if (italic)
          font += "italic ";
        if (bold)
          font += "bold ";
        font += (fontSize || 12) + "px ";
        font += fontFamily || "Arial";
        context.font = font;
        return egret2.sys.measureTextWith(context, text);
      }
      function createContext() {
        context = egret2.sys.canvasHitTestBuffer.context;
        context.textAlign = "left";
        context.textBaseline = "middle";
      }
      egret2.sys.measureText = measureText;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      function __createCanvas__(width, height) {
        var canvas = egret2.sys.createCanvas(width, height);
        var context = canvas.getContext("2d");
        if (context["imageSmoothingEnabled"] === void 0) {
          var keys = ["webkitImageSmoothingEnabled", "mozImageSmoothingEnabled", "msImageSmoothingEnabled"];
          var key_1;
          for (var i2 = keys.length - 1; i2 >= 0; i2--) {
            key_1 = keys[i2];
            if (context[key_1] !== void 0) {
              break;
            }
          }
          try {
            Object.defineProperty(context, "imageSmoothingEnabled", {
              get: function() {
                return this[key_1];
              },
              set: function(value) {
                this[key_1] = value;
              }
            });
          } catch (e) {
            context["imageSmoothingEnabled"] = context[key_1];
          }
        }
        return canvas;
      }
      var sharedCanvas;
      var CanvasRenderBuffer = (function() {
        function CanvasRenderBuffer2(width, height, root) {
          this.surface = egret2.sys.createCanvasRenderBufferSurface(__createCanvas__, width, height, root);
          this.context = this.surface.getContext("2d");
          if (this.context) {
            this.context.$offsetX = 0;
            this.context.$offsetY = 0;
          }
          this.resize(width, height);
        }
        Object.defineProperty(CanvasRenderBuffer2.prototype, "width", {
          /**
           * 渲染缓冲的宽度，以像素为单位。
           * @readOnly
           */
          get: function() {
            return this.surface.width;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(CanvasRenderBuffer2.prototype, "height", {
          /**
           * 渲染缓冲的高度，以像素为单位。
           * @readOnly
           */
          get: function() {
            return this.surface.height;
          },
          enumerable: true,
          configurable: true
        });
        CanvasRenderBuffer2.prototype.resize = function(width, height, useMaxSize) {
          egret2.sys.resizeCanvasRenderBuffer(this, width, height, useMaxSize);
        };
        CanvasRenderBuffer2.prototype.getPixels = function(x, y, width, height) {
          if (width === void 0) {
            width = 1;
          }
          if (height === void 0) {
            height = 1;
          }
          return this.context.getImageData(x, y, width, height).data;
        };
        CanvasRenderBuffer2.prototype.toDataURL = function(type, encoderOptions) {
          return this.surface.toDataURL(type, encoderOptions);
        };
        CanvasRenderBuffer2.prototype.clear = function() {
          this.context.setTransform(1, 0, 0, 1, 0, 0);
          this.context.clearRect(0, 0, this.surface.width, this.surface.height);
        };
        CanvasRenderBuffer2.prototype.destroy = function() {
          this.surface.width = this.surface.height = 0;
        };
        return CanvasRenderBuffer2;
      })();
      web2.CanvasRenderBuffer = CanvasRenderBuffer;
      __reflect(CanvasRenderBuffer.prototype, "egret.web.CanvasRenderBuffer", ["egret.sys.RenderBuffer"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebTouchHandler = (function(_super) {
        __extends(WebTouchHandler2, _super);
        function WebTouchHandler2(stage, canvas) {
          var _this = _super.call(this) || this;
          _this.onTouchBegin = function(event, pointerId) {
            var location2 = _this.getLocation(event);
            _this.touch.onTouchBegin(location2.x, location2.y, +(pointerId == null ? event.identifier : pointerId) || 0);
          };
          _this.onMouseMove = function(event) {
            if (event.buttons == 0) {
              _this.onTouchEnd(event);
            } else {
              _this.onTouchMove(event);
            }
          };
          _this.onTouchMove = function(event, pointerId) {
            var location2 = _this.getLocation(event);
            _this.touch.onTouchMove(location2.x, location2.y, +(pointerId == null ? event.identifier : pointerId) || 0);
          };
          _this.onTouchEnd = function(event, pointerId) {
            var location2 = _this.getLocation(event);
            _this.touch.onTouchEnd(location2.x, location2.y, +(pointerId == null ? event.identifier : pointerId) || 0);
          };
          _this.scaleX = 1;
          _this.scaleY = 1;
          _this.rotation = 0;
          _this.canvas = canvas;
          _this.touch = new egret2.sys.TouchHandler(stage);
          _this.addListeners();
          return _this;
        }
        WebTouchHandler2.prototype.addListeners = function() {
          var _this = this;
          if (window.navigator.msPointerEnabled) {
            this.canvas.addEventListener("MSPointerDown", function(event) {
              _this.onTouchBegin(event, event.pointerId);
              _this.prevent(event);
            }, false);
            this.canvas.addEventListener("MSPointerMove", function(event) {
              _this.onTouchMove(event, event.pointerId);
              _this.prevent(event);
            }, false);
            this.canvas.addEventListener("MSPointerUp", function(event) {
              _this.onTouchEnd(event, event.pointerId);
              _this.prevent(event);
            }, false);
          } else {
            if (!egret2.Capabilities.isMobile) {
              this.addMouseListener();
            }
            this.addTouchListener();
          }
        };
        WebTouchHandler2.prototype.addMouseListener = function() {
          this.canvas.addEventListener("mousedown", this.onTouchBegin);
          this.canvas.addEventListener("mousemove", this.onMouseMove);
          this.canvas.addEventListener("mouseup", this.onTouchEnd);
        };
        WebTouchHandler2.prototype.addTouchListener = function() {
          var _this = this;
          this.canvas.addEventListener("touchstart", function(event) {
            var l = event.changedTouches.length;
            for (var i2 = 0; i2 < l; i2++) {
              _this.onTouchBegin(event.changedTouches[i2]);
            }
            _this.prevent(event);
          }, false);
          this.canvas.addEventListener("touchmove", function(event) {
            var l = event.changedTouches.length;
            for (var i2 = 0; i2 < l; i2++) {
              _this.onTouchMove(event.changedTouches[i2]);
            }
            _this.prevent(event);
          }, false);
          this.canvas.addEventListener("touchend", function(event) {
            var l = event.changedTouches.length;
            for (var i2 = 0; i2 < l; i2++) {
              _this.onTouchEnd(event.changedTouches[i2]);
            }
            _this.prevent(event);
          }, false);
          this.canvas.addEventListener("touchcancel", function(event) {
            var l = event.changedTouches.length;
            for (var i2 = 0; i2 < l; i2++) {
              _this.onTouchEnd(event.changedTouches[i2]);
            }
            _this.prevent(event);
          }, false);
        };
        WebTouchHandler2.prototype.prevent = function(event) {
          event.stopPropagation();
          if (event["isScroll"] != true && !this.canvas["userTyping"]) {
            event.preventDefault();
          }
        };
        WebTouchHandler2.prototype.getLocation = function(event) {
          var doc = document.documentElement;
          var box = this.canvas.getBoundingClientRect();
          var left = box.left + window.pageXOffset - doc.clientLeft;
          var top = box.top + window.pageYOffset - doc.clientTop;
          var x = event.pageX - left, newx = x;
          var y = event.pageY - top, newy = y;
          if (this.rotation == 90) {
            newx = y;
            newy = box.width - x;
          } else if (this.rotation == -90) {
            newx = box.height - y;
            newy = x;
          }
          newx = newx / this.scaleX;
          newy = newy / this.scaleY;
          return egret2.$TempPoint.setTo(Math.round(newx), Math.round(newy));
        };
        WebTouchHandler2.prototype.updateScaleMode = function(scaleX, scaleY, rotation) {
          this.scaleX = scaleX;
          this.scaleY = scaleY;
          this.rotation = rotation;
        };
        WebTouchHandler2.prototype.$updateMaxTouches = function() {
          this.touch.$initMaxTouches();
        };
        return WebTouchHandler2;
      })(egret2.HashObject);
      web2.WebTouchHandler = WebTouchHandler;
      __reflect(WebTouchHandler.prototype, "egret.web.WebTouchHandler");
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      web2.WebLifeCycleHandler = function(context) {
        var handleVisibilityChange = function() {
          if (!document[hidden]) {
            context.resume();
          } else {
            context.pause();
          }
        };
        window.addEventListener("focus", context.resume, false);
        window.addEventListener("blur", context.pause, false);
        var hidden, visibilityChange;
        if (typeof document.hidden !== "undefined") {
          hidden = "hidden";
          visibilityChange = "visibilitychange";
        } else if (typeof document["mozHidden"] !== "undefined") {
          hidden = "mozHidden";
          visibilityChange = "mozvisibilitychange";
        } else if (typeof document["msHidden"] !== "undefined") {
          hidden = "msHidden";
          visibilityChange = "msvisibilitychange";
        } else if (typeof document["webkitHidden"] !== "undefined") {
          hidden = "webkitHidden";
          visibilityChange = "webkitvisibilitychange";
        } else if (typeof document["oHidden"] !== "undefined") {
          hidden = "oHidden";
          visibilityChange = "ovisibilitychange";
        }
        if ("onpageshow" in window && "onpagehide" in window) {
          window.addEventListener("pageshow", context.resume, false);
          window.addEventListener("pagehide", context.pause, false);
        }
        if (hidden && visibilityChange) {
          document.addEventListener(visibilityChange, handleVisibilityChange, false);
        }
      };
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var AudioType = (function() {
        function AudioType2() {
        }
        AudioType2.WEB_AUDIO = 2;
        AudioType2.HTML5_AUDIO = 3;
        return AudioType2;
      })();
      web2.AudioType = AudioType;
      __reflect(AudioType.prototype, "egret.web.AudioType");
      var Html5Capatibility = (function(_super) {
        __extends(Html5Capatibility2, _super);
        function Html5Capatibility2() {
          return _super.call(this) || this;
        }
        Html5Capatibility2.$init = function() {
          var ua = navigator.userAgent.toLowerCase();
          Html5Capatibility2.ua = ua;
          Html5Capatibility2._canUseBlob = false;
          var canUseWebAudio = window["AudioContext"] || window["webkitAudioContext"] || window["mozAudioContext"];
          var isIos = ua.indexOf("iphone") >= 0 || ua.indexOf("ipad") >= 0 || ua.indexOf("ipod") >= 0;
          if (canUseWebAudio) {
            try {
              var ctx = new (window["AudioContext"] || window["webkitAudioContext"] || window["mozAudioContext"])();
              web2.WebAudioDecode.ctx = ctx;
              if (ctx["createGain"]) {
                web2.WebAudioDecode.masterGain = ctx["createGain"]();
              } else {
                web2.WebAudioDecode.masterGain = ctx["createGainNode"]();
              }
              if (ctx.createDynamicsCompressor) {
                var compressor = ctx.createDynamicsCompressor();
                compressor.threshold.value = -10;
                compressor.knee.value = 8;
                compressor.ratio.value = 8;
                compressor.attack.value = 3e-3;
                compressor.release.value = 0.08;
                web2.WebAudioDecode.masterGain.connect(compressor);
                compressor.connect(ctx.destination);
              }
              web2.WebAudioDecode.canUseBiquadFilter = typeof ctx.createGain === "function" && typeof ctx.createBiquadFilter === "function";
            } catch (e) {
              canUseWebAudio = false;
            }
          }
          var audioType = Html5Capatibility2._audioType;
          var checkAudioType;
          if (audioType == AudioType.WEB_AUDIO && canUseWebAudio || audioType == AudioType.HTML5_AUDIO) {
            checkAudioType = false;
            Html5Capatibility2.setAudioType(audioType);
          } else if (!isIos && ua.indexOf("safari") >= 0 && ua.indexOf("chrome") === -1) {
            checkAudioType = false;
            Html5Capatibility2.setAudioType(AudioType.WEB_AUDIO);
          } else {
            checkAudioType = true;
            Html5Capatibility2.setAudioType(AudioType.HTML5_AUDIO);
          }
          if (ua.indexOf("android") >= 0) {
            if (checkAudioType && canUseWebAudio) {
              Html5Capatibility2.setAudioType(AudioType.WEB_AUDIO);
            }
          } else if (isIos) {
            if (Html5Capatibility2.getIOSVersion() >= 7) {
              Html5Capatibility2._canUseBlob = true;
              if (checkAudioType && canUseWebAudio) {
                Html5Capatibility2.setAudioType(AudioType.WEB_AUDIO);
              }
            }
          }
          var winURL = window["URL"] || window["webkitURL"];
          if (!winURL) {
            Html5Capatibility2._canUseBlob = false;
          }
          if (ua.indexOf("egretnative") >= 0) {
            Html5Capatibility2.setAudioType(AudioType.HTML5_AUDIO);
            Html5Capatibility2._canUseBlob = true;
          }
          egret2.Sound = Html5Capatibility2._AudioClass;
        };
        Html5Capatibility2.setAudioType = function(type) {
          Html5Capatibility2._audioType = type;
          switch (type) {
            case AudioType.WEB_AUDIO:
              Html5Capatibility2._AudioClass = egret2.web.WebAudioSound;
              break;
            case AudioType.HTML5_AUDIO:
              Html5Capatibility2._AudioClass = egret2.web.HtmlSound;
              break;
          }
        };
        Html5Capatibility2.getIOSVersion = function() {
          var matches = Html5Capatibility2.ua.toLowerCase().match(/cpu [^\d]*\d.*like mac os x/);
          if (!matches || matches.length == 0) {
            return 0;
          }
          var value = matches[0];
          return parseInt(value.match(/\d+(_\d)*/)[0]) || 0;
        };
        Html5Capatibility2._canUseBlob = false;
        Html5Capatibility2._audioType = 0;
        Html5Capatibility2.ua = "";
        return Html5Capatibility2;
      })(egret2.HashObject);
      web2.Html5Capatibility = Html5Capatibility;
      __reflect(Html5Capatibility.prototype, "egret.web.Html5Capatibility");
      var currentPrefix = null;
      function getPrefixStyleName(name, element) {
        var header = "";
        if (element != null) {
          header = getPrefix(name, element);
        } else {
          if (currentPrefix == null) {
            var tempStyle = document.createElement("div").style;
            currentPrefix = getPrefix("transform", tempStyle);
          }
          header = currentPrefix;
        }
        if (header == "") {
          return name;
        }
        return header + name.charAt(0).toUpperCase() + name.substring(1, name.length);
      }
      web2.getPrefixStyleName = getPrefixStyleName;
      function getPrefix(name, element) {
        if (name in element) {
          return "";
        }
        name = name.charAt(0).toUpperCase() + name.substring(1, name.length);
        var transArr = ["webkit", "ms", "Moz", "O"];
        for (var i2 = 0; i2 < transArr.length; i2++) {
          var tempStyle = transArr[i2] + name;
          if (tempStyle in element) {
            return transArr[i2];
          }
        }
        return "";
      }
      web2.getPrefix = getPrefix;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      function mainCanvas(width, height) {
        return createCanvas(width, height);
      }
      egret2.sys.mainCanvas = mainCanvas;
      function createCanvas(width, height) {
        var canvas = document.createElement("canvas");
        if (!isNaN(width) && !isNaN(height)) {
          canvas.width = width;
          canvas.height = height;
        }
        return canvas;
      }
      egret2.sys.createCanvas = createCanvas;
      function resizeContext(renderContext, width, height, useMaxSize) {
        if (!renderContext) {
          return;
        }
        var webglrendercontext = renderContext;
        var surface = webglrendercontext.surface;
        if (useMaxSize) {
          if (surface.width < width) {
            surface.width = width;
          }
          if (surface.height < height) {
            surface.height = height;
          }
        } else {
          if (surface.width !== width) {
            surface.width = width;
          }
          if (surface.height !== height) {
            surface.height = height;
          }
        }
        webglrendercontext.onResize();
      }
      web2.resizeContext = resizeContext;
      egret2.sys.resizeContext = resizeContext;
      function getContext2d(surface) {
        return surface ? surface.getContext("2d") : null;
      }
      web2.getContext2d = getContext2d;
      egret2.sys.getContext2d = getContext2d;
      function measureTextWith(context, text) {
        return context.measureText(text).width;
      }
      egret2.sys.measureTextWith = measureTextWith;
      function createCanvasRenderBufferSurface(defaultFunc, width, height, root) {
        return defaultFunc(width, height);
      }
      egret2.sys.createCanvasRenderBufferSurface = createCanvasRenderBufferSurface;
      function resizeCanvasRenderBuffer(renderContext, width, height, useMaxSize) {
        var canvasRenderBuffer = renderContext;
        var surface = canvasRenderBuffer.surface;
        if (useMaxSize) {
          var change = false;
          if (surface.width < width) {
            surface.width = width;
            change = true;
          }
          if (surface.height < height) {
            surface.height = height;
            change = true;
          }
          if (!change) {
            canvasRenderBuffer.context.globalCompositeOperation = "source-over";
            canvasRenderBuffer.context.setTransform(1, 0, 0, 1, 0, 0);
            canvasRenderBuffer.context.globalAlpha = 1;
          }
        } else {
          if (surface.width != width) {
            surface.width = width;
          }
          if (surface.height != height) {
            surface.height = height;
          }
        }
        canvasRenderBuffer.clear();
      }
      egret2.sys.resizeCanvasRenderBuffer = resizeCanvasRenderBuffer;
      egret2.Geolocation = egret2.web.WebGeolocation;
      egret2.Motion = egret2.web.WebMotion;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      web2.resizeDelay = 30;
      function updateAllScreens() {
        if (!isRunning) {
          return;
        }
        var containerList = document.querySelectorAll(".egret-player");
        var length = containerList.length;
        for (var i2 = 0; i2 < length; i2++) {
          var container = containerList[i2];
          var player = container["egret-player"];
          player.updateScreenSize();
        }
      }
      var isRunning = false;
      function runEgret(options) {
        if (isRunning) {
          return;
        }
        isRunning = true;
        if (!options) {
          options = {};
        }
        var ua = navigator.userAgent.toLowerCase();
        if (ua.indexOf("egretnative") >= 0 && ua.indexOf("egretwebview") == -1) {
          egret2.Capabilities["runtimeType"] = egret2.RuntimeType.RUNTIME2;
        }
        if (ua.indexOf("egretnative") >= 0 && egret2.nativeRender) {
          egret_native.addModuleCallback(function() {
            web2.Html5Capatibility.$init();
            if (options.renderMode == "webgl") {
              var antialias2 = options.antialias;
              web2.WebGLRenderContext.antialias = !!antialias2;
            }
            egret2.sys.CanvasRenderBuffer = web2.CanvasRenderBuffer;
            setRenderMode(options.renderMode);
            egret_native.nrSetRenderMode(2);
            var canvasScaleFactor2;
            if (options.canvasScaleFactor) {
              canvasScaleFactor2 = options.canvasScaleFactor;
            } else if (options.calculateCanvasScaleFactor) {
              canvasScaleFactor2 = options.calculateCanvasScaleFactor(egret2.sys.canvasHitTestBuffer.context);
            } else {
              canvasScaleFactor2 = window.devicePixelRatio;
            }
            egret2.sys.DisplayList.$canvasScaleFactor = canvasScaleFactor2;
            var ticker = egret2.ticker;
            startTicker(ticker);
            if (options.screenAdapter) {
              egret2.sys.screenAdapter = options.screenAdapter;
            } else if (!egret2.sys.screenAdapter) {
              egret2.sys.screenAdapter = new egret2.sys.DefaultScreenAdapter();
            }
            var list2 = document.querySelectorAll(".egret-player");
            var length = list2.length;
            for (var i3 = 0; i3 < length; i3++) {
              var container2 = list2[i3];
              var player2 = new web2.WebPlayer(container2, options);
              container2["egret-player"] = player2;
            }
            window.addEventListener("resize", function() {
              if (web2.resizeDelay > 0) {
                if (isNaN(resizeTimer)) {
                  resizeTimer = window.setTimeout(doResize, web2.resizeDelay);
                }
              } else {
                doResize();
              }
            });
          }, null);
          egret_native.initNativeRender();
        } else {
          web2.Html5Capatibility._audioType = options.audioType;
          web2.Html5Capatibility.$init();
          var renderMode = options.renderMode;
          if (renderMode == "webgl") {
            var antialias = options.antialias;
            web2.WebGLRenderContext.antialias = !!antialias;
          }
          egret2.sys.CanvasRenderBuffer = web2.CanvasRenderBuffer;
          if (ua.indexOf("egretnative") >= 0 && renderMode != "webgl") {
            egret2.$warn(1051);
            renderMode = "webgl";
          }
          setRenderMode(renderMode);
          var canvasScaleFactor = void 0;
          if (options.canvasScaleFactor) {
            canvasScaleFactor = options.canvasScaleFactor;
          } else if (options.calculateCanvasScaleFactor) {
            canvasScaleFactor = options.calculateCanvasScaleFactor(egret2.sys.canvasHitTestBuffer.context);
          } else {
            var context = egret2.sys.canvasHitTestBuffer.context;
            var backingStore = context.backingStorePixelRatio || context.webkitBackingStorePixelRatio || context.mozBackingStorePixelRatio || context.msBackingStorePixelRatio || context.oBackingStorePixelRatio || context.backingStorePixelRatio || 1;
            canvasScaleFactor = (window.devicePixelRatio || 1) / backingStore;
          }
          egret2.sys.DisplayList.$canvasScaleFactor = canvasScaleFactor;
          var ticker_1 = egret2.ticker;
          startTicker(ticker_1);
          if (options.screenAdapter) {
            egret2.sys.screenAdapter = options.screenAdapter;
          } else if (!egret2.sys.screenAdapter) {
            egret2.sys.screenAdapter = new egret2.sys.DefaultScreenAdapter();
          }
          var list = document.querySelectorAll(".egret-player");
          var length_1 = list.length;
          for (var i2 = 0; i2 < length_1; i2++) {
            var container = list[i2];
            var player = new web2.WebPlayer(container, options);
            container["egret-player"] = player;
          }
          window.addEventListener("resize", function() {
            if (web2.resizeDelay > 0) {
              if (isNaN(resizeTimer)) {
                resizeTimer = window.setTimeout(doResize, web2.resizeDelay);
              }
            } else {
              doResize();
            }
          });
        }
      }
      function setRenderMode() {
        try {
          egret2.sys.startThree();
        } catch (error) {
          isRunning = false;
          throw error;
        }
      }
      function startTicker(ticker) {
        var requestAnimationFrame = window["requestAnimationFrame"] || window["webkitRequestAnimationFrame"] || window["mozRequestAnimationFrame"] || window["oRequestAnimationFrame"] || window["msRequestAnimationFrame"];
        if (!requestAnimationFrame) {
          requestAnimationFrame = function(callback) {
            return window.setTimeout(callback, 1e3 / 60);
          };
        }
        requestAnimationFrame(onTick);
        function onTick() {
          requestAnimationFrame(onTick);
          ticker.update();
        }
      }
      egret2.runEgret = runEgret;
      egret2.updateAllScreens = updateAllScreens;
      var resizeTimer = NaN;
      function doResize() {
        resizeTimer = NaN;
        egret2.updateAllScreens();
      }
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  if (true) {
    var language = navigator.language || navigator["browserLanguage"] || "en_US";
    language = language.replace("-", "_");
    if (language in egret.$locale_strings)
      egret.$language = language;
  }
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebCapability = (function() {
        function WebCapability2() {
        }
        WebCapability2.detect = function() {
          var capabilities = egret2.Capabilities;
          var ua = navigator.userAgent.toLowerCase();
          capabilities["isMobile"] = ua.indexOf("mobile") != -1 || ua.indexOf("android") != -1;
          if (capabilities.isMobile) {
            if (ua.indexOf("windows") < 0 && (ua.indexOf("iphone") != -1 || ua.indexOf("ipad") != -1 || ua.indexOf("ipod") != -1)) {
              capabilities["os"] = "iOS";
            } else if (ua.indexOf("android") != -1 && ua.indexOf("linux") != -1) {
              capabilities["os"] = "Android";
            } else if (ua.indexOf("windows") != -1) {
              capabilities["os"] = "Windows Phone";
            }
          } else {
            if (ua.indexOf("windows nt") != -1) {
              capabilities["os"] = "Windows PC";
            } else if (ua.indexOf("mac os") != -1) {
              capabilities["os"] = "Mac OS";
            }
          }
          var language2 = (navigator.language || navigator["browserLanguage"]).toLowerCase();
          var strings = language2.split("-");
          if (strings.length > 1) {
            strings[1] = strings[1].toUpperCase();
          }
          capabilities["language"] = strings.join("-");
          WebCapability2.injectUIntFixOnIE9();
        };
        WebCapability2.injectUIntFixOnIE9 = function() {
          if (/msie 9.0/i.test(navigator.userAgent) && !/opera/i.test(navigator.userAgent)) {
            var IEBinaryToArray_ByteStr_Script = `<!-- IEBinaryToArray_ByteStr -->\r
<script type='text/vbscript' language='VBScript'>\r
Function IEBinaryToArray_ByteStr(Binary)\r
   IEBinaryToArray_ByteStr = CStr(Binary)\r
End Function\r
Function IEBinaryToArray_ByteStr_Last(Binary)\r
   Dim lastIndex\r
   lastIndex = LenB(Binary)\r
   if lastIndex mod 2 Then\r
       IEBinaryToArray_ByteStr_Last = Chr( AscB( MidB( Binary, lastIndex, 1 ) ) )\r
   Else\r
       IEBinaryToArray_ByteStr_Last = ""\r
   End If\r
End Function\r
<\/script>\r
<!-- convertResponseBodyToText -->\r
<script>\r
let convertResponseBodyToText = function (binary) {\r
   let byteMapping = {};\r
   for ( let i = 0; i < 256; i++ ) {\r
       for ( let j = 0; j < 256; j++ ) {\r
           byteMapping[ String.fromCharCode( i + j * 256 ) ] =\r
           String.fromCharCode(i) + String.fromCharCode(j);\r
       }\r
   }\r
   let rawBytes = IEBinaryToArray_ByteStr(binary);\r
   let lastChr = IEBinaryToArray_ByteStr_Last(binary);\r
   return rawBytes.replace(/[\\s\\S]/g,                           function( match ) { return byteMapping[match]; }) + lastChr;\r
};\r
<\/script>\r
`;
            document.write(IEBinaryToArray_ByteStr_Script);
          }
        };
        return WebCapability2;
      })();
      web2.WebCapability = WebCapability;
      __reflect(WebCapability.prototype, "egret.web.WebCapability");
      WebCapability.detect();
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var localStorage;
    (function(localStorage2) {
      var web;
      (function(web2) {
        function getItem(key) {
          return window.localStorage.getItem(key);
        }
        function setItem(key, value) {
          try {
            window.localStorage.setItem(key, value);
            return true;
          } catch (e) {
            egret2.$warn(1047, key, value);
            return false;
          }
        }
        function removeItem(key) {
          window.localStorage.removeItem(key);
        }
        function clear() {
          window.localStorage.clear();
        }
        localStorage2.getItem = getItem;
        localStorage2.setItem = setItem;
        localStorage2.removeItem = removeItem;
        localStorage2.clear = clear;
      })(web = localStorage2.web || (localStorage2.web = {}));
    })(localStorage = egret2.localStorage || (egret2.localStorage = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      function getOption(key) {
        if (window.location) {
          var search = location.search;
          if (search == "") {
            return "";
          }
          search = search.slice(1);
          var searchArr = search.split("&");
          var length_2 = searchArr.length;
          for (var i2 = 0; i2 < length_2; i2++) {
            var str = searchArr[i2];
            var arr = str.split("=");
            if (arr[0] == key) {
              return arr[1];
            }
          }
        }
        return "";
      }
      web2.getOption = getOption;
      egret2.getOption = getOption;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebPlayer = (function(_super) {
        __extends(WebPlayer2, _super);
        function WebPlayer2(container, options) {
          var _this = _super.call(this) || this;
          _this.updateAfterTyping = false;
          _this.init(container, options);
          _this.initOrientation();
          return _this;
        }
        WebPlayer2.prototype.init = function(container, options) {
          var _this = this;
          console.log("Egret Engine Version:", egret2.Capabilities.engineVersion);
          var option = this.readOption(container, options);
          var stage = new egret2.Stage();
          stage.$screen = this;
          stage.$scaleMode = option.scaleMode;
          stage.$orientation = option.orientation;
          stage.$maxTouches = option.maxTouches;
          stage.frameRate = option.frameRate;
          stage.textureScaleFactor = option.textureScaleFactor;
          var buffer = new egret2.sys.RenderBuffer(void 0, void 0, true);
          var canvas = buffer.surface;
          this.attachCanvas(container, canvas);
          var webTouch = new web2.WebTouchHandler(stage, canvas);
          var player = new egret2.sys.Player(buffer, stage, option.entryClassName);
          egret2.lifecycle.stage = stage;
          egret2.lifecycle.addLifecycleListener(web2.WebLifeCycleHandler);
          var webInput = new web2.HTMLInput();
          if (option.showFPS || option.showLog) {
            if (!egret2.nativeRender) {
              player.displayFPS(option.showFPS, option.showLog, option.logFilter, option.fpsStyles);
            }
          }
          this.playerOption = option;
          this.container = container;
          this.canvas = canvas;
          this.stage = stage;
          this.player = player;
          this.webTouchHandler = webTouch;
          this.webInput = webInput;
          webInput.finishUserTyping = function() {
            if (_this.updateAfterTyping) {
              setTimeout(function() {
                _this.updateScreenSize();
                _this.updateAfterTyping = false;
              }, web2.resizeDelay);
            }
          };
          egret2.web.$cacheTextAdapter(webInput, stage, container, canvas);
          this.updateScreenSize();
          this.updateMaxTouches();
          player.start();
        };
        WebPlayer2.prototype.initOrientation = function() {
          var self = this;
          window.addEventListener("orientationchange", function() {
            window.setTimeout(function() {
              egret2.StageOrientationEvent.dispatchStageOrientationEvent(self.stage, egret2.StageOrientationEvent.ORIENTATION_CHANGE);
            }, 350);
          });
        };
        WebPlayer2.prototype.readOption = function(container, options) {
          var option = {};
          option.entryClassName = container.getAttribute("data-entry-class");
          option.scaleMode = options.scaleMode || container.getAttribute("data-scale-mode") || egret2.StageScaleMode.NO_SCALE;
          option.frameRate = options.frameRate || +container.getAttribute("data-frame-rate") || 30;
          option.contentWidth = options.contentWidth || +container.getAttribute("data-content-width") || 480;
          option.contentHeight = options.contentHeight || +container.getAttribute("data-content-height") || 800;
          option.orientation = options.orientation || container.getAttribute("data-orientation") || egret2.OrientationMode.AUTO;
          option.maxTouches = options.maxTouches || +container.getAttribute("data-multi-fingered") || 2;
          option.textureScaleFactor = +container.getAttribute("texture-scale-factor") || 1;
          option.portraitWidth = options.portraitWidth || +container.getAttribute("data-portrait-width") || 480;
          option.portraitHeight = options.portraitHeight || +container.getAttribute("data-portrait-height") || 800;
          option.landscapeWidth = options.landscapeWidth || +container.getAttribute("data-landscape-width") || 800;
          option.landscapeHeight = options.landscapeHeight || +container.getAttribute("data-landscape-height") || 480;
          option.showFPS = container.getAttribute("data-show-fps") == "true";
          var styleStr = container.getAttribute("data-show-fps-style") || "";
          var stylesArr = styleStr.split(",");
          var styles = {};
          for (var i2 = 0; i2 < stylesArr.length; i2++) {
            var tempStyleArr = stylesArr[i2].split(":");
            styles[tempStyleArr[0]] = tempStyleArr[1];
          }
          option.fpsStyles = styles;
          option.showLog = container.getAttribute("data-show-log") == "true";
          option.logFilter = container.getAttribute("data-log-filter");
          return option;
        };
        WebPlayer2.prototype.attachCanvas = function(container, canvas) {
          var style = canvas.style;
          style.cursor = "inherit";
          style.position = "absolute";
          style.top = "0";
          style.bottom = "0";
          style.left = "0";
          style.right = "0";
          container.appendChild(canvas);
          style = container.style;
          style.overflow = "hidden";
          style.position = "absolute";
        };
        WebPlayer2.prototype.updateScreenSize = function() {
          var canvas = this.canvas;
          if (canvas["userTyping"]) {
            this.updateAfterTyping = true;
            return;
          }
          var option = this.playerOption;
          var screenRect = this.container.getBoundingClientRect();
          var top = 0;
          var boundingClientWidth = screenRect.width;
          var boundingClientHeight = screenRect.height;
          if (boundingClientWidth == 0 || boundingClientHeight == 0) {
            return;
          }
          if (screenRect.top < 0) {
            boundingClientHeight += screenRect.top;
            top = -screenRect.top;
          }
          var shouldRotate = false;
          var orientation = this.stage.$orientation;
          if (orientation != egret2.OrientationMode.AUTO) {
            shouldRotate = orientation != egret2.OrientationMode.PORTRAIT && boundingClientHeight > boundingClientWidth || orientation == egret2.OrientationMode.PORTRAIT && boundingClientWidth > boundingClientHeight;
          }
          var screenWidth = shouldRotate ? boundingClientHeight : boundingClientWidth;
          var screenHeight = shouldRotate ? boundingClientWidth : boundingClientHeight;
          egret2.Capabilities["boundingClientWidth"] = screenWidth;
          egret2.Capabilities["boundingClientHeight"] = screenHeight;
          if (option.scaleMode == egret2.StageScaleMode.FIXED_AUTO) {
            if (screenWidth < screenHeight) {
              option.contentWidth = option.portraitWidth;
              option.contentHeight = option.portraitHeight;
            } else {
              option.contentWidth = option.landscapeWidth;
              option.contentHeight = option.landscapeHeight;
            }
          }
          var stageSize = egret2.sys.screenAdapter.calculateStageSize(this.stage.$scaleMode, screenWidth, screenHeight, option.contentWidth, option.contentHeight);
          var stageWidth = stageSize.stageWidth;
          var stageHeight = stageSize.stageHeight;
          var displayWidth = stageSize.displayWidth;
          var displayHeight = stageSize.displayHeight;
          canvas.style[egret2.web.getPrefixStyleName("transformOrigin")] = "0% 0% 0px";
          if (canvas.width != stageWidth) {
            canvas.width = stageWidth;
          }
          if (canvas.height != stageHeight) {
            canvas.height = stageHeight;
          }
          var rotation = 0;
          if (shouldRotate) {
            if (orientation == egret2.OrientationMode.LANDSCAPE) {
              rotation = 90;
              canvas.style.top = top + (boundingClientHeight - displayWidth) / 2 + "px";
              canvas.style.left = (boundingClientWidth + displayHeight) / 2 + "px";
            } else {
              rotation = -90;
              canvas.style.top = top + (boundingClientHeight + displayWidth) / 2 + "px";
              canvas.style.left = (boundingClientWidth - displayHeight) / 2 + "px";
            }
          } else {
            canvas.style.top = top + (boundingClientHeight - displayHeight) / 2 + "px";
            canvas.style.left = (boundingClientWidth - displayWidth) / 2 + "px";
          }
          var scalex = displayWidth / stageWidth, scaley = displayHeight / stageHeight;
          var canvasScaleX = scalex * egret2.sys.DisplayList.$canvasScaleFactor;
          var canvasScaleY = scaley * egret2.sys.DisplayList.$canvasScaleFactor;
          if (egret2.Capabilities.renderMode == "canvas") {
            canvasScaleX = Math.ceil(canvasScaleX);
            canvasScaleY = Math.ceil(canvasScaleY);
          }
          var m = egret2.Matrix.create();
          m.identity();
          m.scale(scalex / canvasScaleX, scaley / canvasScaleY);
          m.rotate(rotation * Math.PI / 180);
          var transform = "matrix(" + m.a + "," + m.b + "," + m.c + "," + m.d + "," + m.tx + "," + m.ty + ")";
          egret2.Matrix.release(m);
          canvas.style[egret2.web.getPrefixStyleName("transform")] = transform;
          egret2.sys.DisplayList.$setCanvasScale(canvasScaleX, canvasScaleY);
          this.webTouchHandler.updateScaleMode(scalex, scaley, rotation);
          this.webInput.$updateSize();
          this.player.updateStageSize(stageWidth, stageHeight);
          if (egret2.nativeRender) {
            canvas.width = stageWidth * canvasScaleX;
            canvas.height = stageHeight * canvasScaleY;
          }
        };
        WebPlayer2.prototype.setContentSize = function(width, height) {
          var option = this.playerOption;
          if (option.scaleMode == egret2.StageScaleMode.FIXED_AUTO) {
            if (this.canvas.width < this.canvas.height) {
              option.portraitWidth = width;
              option.portraitHeight = height;
            } else {
              option.landscapeWidth = width;
              option.landscapeHeight = height;
            }
          }
          option.contentWidth = width;
          option.contentHeight = height;
          this.updateScreenSize();
        };
        WebPlayer2.prototype.updateMaxTouches = function() {
          this.webTouchHandler.$updateMaxTouches();
        };
        return WebPlayer2;
      })(egret2.HashObject);
      web2.WebPlayer = WebPlayer;
      __reflect(WebPlayer.prototype, "egret.web.WebPlayer", ["egret.sys.Screen"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var sharedCanvas;
      var sharedContext;
      function convertImageToCanvas(texture, rect) {
        if (!sharedCanvas) {
          sharedCanvas = egret2.sys.createCanvas();
          sharedContext = sharedCanvas.getContext("2d");
        }
        var w = texture.$getTextureWidth();
        var h = texture.$getTextureHeight();
        if (rect == null) {
          rect = egret2.$TempRectangle;
          rect.x = 0;
          rect.y = 0;
          rect.width = w;
          rect.height = h;
        }
        rect.x = Math.min(rect.x, w - 1);
        rect.y = Math.min(rect.y, h - 1);
        rect.width = Math.min(rect.width, w - rect.x);
        rect.height = Math.min(rect.height, h - rect.y);
        var iWidth = rect.width;
        var iHeight = rect.height;
        var surface = sharedCanvas;
        surface["style"]["width"] = iWidth + "px";
        surface["style"]["height"] = iHeight + "px";
        sharedCanvas.width = iWidth;
        sharedCanvas.height = iHeight;
        if (egret2.Capabilities.renderMode == "webgl") {
          var renderTexture = void 0;
          if (!texture.$renderBuffer) {
            renderTexture = new egret2.RenderTexture();
            renderTexture.drawToTexture(new egret2.Bitmap(texture));
          } else {
            renderTexture = texture;
          }
          var pixels = renderTexture.$renderBuffer.getPixels(rect.x, rect.y, iWidth, iHeight);
          var imageData = new ImageData(iWidth, iHeight);
          for (var i2 = 0; i2 < pixels.length; i2++) {
            imageData.data[i2] = pixels[i2];
          }
          sharedContext.putImageData(imageData, 0, 0);
          if (!texture.$renderBuffer) {
            renderTexture.dispose();
          }
          return surface;
        } else {
          var bitmapData = texture;
          var offsetX = Math.round(bitmapData.$offsetX);
          var offsetY = Math.round(bitmapData.$offsetY);
          var bitmapWidth = bitmapData.$bitmapWidth;
          var bitmapHeight = bitmapData.$bitmapHeight;
          sharedContext.drawImage(bitmapData.$bitmapData.source, bitmapData.$bitmapX + rect.x / egret2.$TextureScaleFactor, bitmapData.$bitmapY + rect.y / egret2.$TextureScaleFactor, bitmapWidth * rect.width / w, bitmapHeight * rect.height / h, offsetX, offsetY, rect.width, rect.height);
          return surface;
        }
      }
      function toDataURL(type, rect, encoderOptions) {
        try {
          var surface = convertImageToCanvas(this, rect);
          var result = surface.toDataURL(type, encoderOptions);
          return result;
        } catch (e) {
          egret2.$error(1033);
        }
        return null;
      }
      function eliFoTevas(type, filePath, rect, encoderOptions) {
        var base64 = toDataURL.call(this, type, rect, encoderOptions);
        if (base64 == null) {
          return;
        }
        var href = base64.replace(/^data:image[^;]*/, "data:image/octet-stream");
        var aLink = document.createElement("a");
        aLink["download"] = filePath;
        aLink.href = href;
        var evt = document.createEvent("MouseEvents");
        evt.initMouseEvent("click", true, false, window, 0, 0, 0, 0, 0, false, false, false, false, 0, null);
        aLink.dispatchEvent(evt);
      }
      function getPixel32(x, y) {
        egret2.$warn(1041, "getPixel32", "getPixels");
        return this.getPixels(x, y);
      }
      function getPixels(x, y, width, height) {
        if (width === void 0) {
          width = 1;
        }
        if (height === void 0) {
          height = 1;
        }
        if (egret2.Capabilities.renderMode == "webgl") {
          var renderTexture = void 0;
          if (!this.$renderBuffer) {
            renderTexture = new egret2.RenderTexture();
            renderTexture.drawToTexture(new egret2.Bitmap(this));
          } else {
            renderTexture = this;
          }
          var pixels = renderTexture.$renderBuffer.getPixels(x, y, width, height);
          return pixels;
        }
        try {
          var surface = convertImageToCanvas(this);
          var result = sharedContext.getImageData(x, y, width, height).data;
          return result;
        } catch (e) {
          egret2.$error(1039);
        }
      }
      egret2.Texture.prototype.toDataURL = toDataURL;
      egret2.Texture.prototype.saveToFile = eliFoTevas;
      egret2.Texture.prototype.getPixel32 = getPixel32;
      egret2.Texture.prototype.getPixels = getPixels;
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var XMLNode = /* @__PURE__ */ (function() {
        function XMLNode2(nodeType, parent) {
          this.nodeType = nodeType;
          this.parent = parent;
        }
        return XMLNode2;
      })();
      web2.XMLNode = XMLNode;
      __reflect(XMLNode.prototype, "egret.web.XMLNode");
      var XML = (function(_super) {
        __extends(XML2, _super);
        function XML2(localName, parent, prefix, namespace, name) {
          var _this = _super.call(this, 1, parent) || this;
          _this.attributes = {};
          _this.children = [];
          _this.localName = localName;
          _this.prefix = prefix;
          _this.namespace = namespace;
          _this.name = name;
          return _this;
        }
        return XML2;
      })(XMLNode);
      web2.XML = XML;
      __reflect(XML.prototype, "egret.web.XML");
      var XMLText = (function(_super) {
        __extends(XMLText2, _super);
        function XMLText2(text, parent) {
          var _this = _super.call(this, 3, parent) || this;
          _this.text = text;
          return _this;
        }
        return XMLText2;
      })(XMLNode);
      web2.XMLText = XMLText;
      __reflect(XMLText.prototype, "egret.web.XMLText");
      var parser = new DOMParser();
      function parse(text) {
        var xmlDoc = parser.parseFromString(text, "text/xml");
        var length = xmlDoc.childNodes.length;
        for (var i2 = 0; i2 < length; i2++) {
          var node = xmlDoc.childNodes[i2];
          if (node.nodeType == 1) {
            return parseNode(node, null);
          }
        }
        return null;
      }
      function parseNode(node, parent) {
        if (node.localName == "parsererror") {
          throw new Error(node.textContent);
        }
        var xml = new XML(node.localName, parent, node["prefix"], node.namespaceURI, node.nodeName);
        var nodeAttributes = node.attributes;
        var attributes = xml.attributes;
        var length = nodeAttributes.length;
        for (var i2 = 0; i2 < length; i2++) {
          var attributeNode = nodeAttributes[i2];
          var name_1 = attributeNode.name;
          if (name_1.indexOf("xmlns:") == 0) {
            continue;
          }
          attributes[name_1] = attributeNode.value;
          xml["$" + name_1] = attributeNode.value;
        }
        var childNodes = node.childNodes;
        length = childNodes.length;
        var children = xml.children;
        for (var i2 = 0; i2 < length; i2++) {
          var childNode = childNodes[i2];
          var nodeType = childNode.nodeType;
          var childXML = null;
          if (nodeType == 1) {
            childXML = parseNode(childNode, xml);
          } else if (nodeType == 3) {
            var text = childNode.textContent.trim();
            if (text) {
              childXML = new XMLText(text, xml);
            }
          }
          if (childXML) {
            children.push(childXML);
          }
        }
        return xml;
      }
      egret2.XML = { parse };
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var WebDeviceOrientation = (function(_super) {
        __extends(WebDeviceOrientation2, _super);
        function WebDeviceOrientation2() {
          var _this = _super !== null && _super.apply(this, arguments) || this;
          _this.onChange = function(e) {
            var event = new egret2.OrientationEvent(egret2.Event.CHANGE);
            event.beta = e.beta;
            event.gamma = e.gamma;
            event.alpha = e.alpha;
            _this.dispatchEvent(event);
          };
          return _this;
        }
        WebDeviceOrientation2.prototype.start = function() {
          window.addEventListener("deviceorientation", this.onChange);
        };
        WebDeviceOrientation2.prototype.stop = function() {
          window.removeEventListener("deviceorientation", this.onChange);
        };
        return WebDeviceOrientation2;
      })(egret2.EventDispatcher);
      web2.WebDeviceOrientation = WebDeviceOrientation;
      __reflect(WebDeviceOrientation.prototype, "egret.web.WebDeviceOrientation", ["egret.DeviceOrientation"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  egret.DeviceOrientation = egret.web.WebDeviceOrientation;
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var HtmlSound = (function(_super) {
        __extends(HtmlSound2, _super);
        function HtmlSound2() {
          var _this = _super.call(this) || this;
          _this.loaded = false;
          return _this;
        }
        Object.defineProperty(HtmlSound2.prototype, "length", {
          get: function() {
            if (this.originAudio) {
              return this.originAudio.duration;
            }
            throw new Error("sound not loaded!");
          },
          enumerable: true,
          configurable: true
        });
        HtmlSound2.prototype.load = function(url) {
          var self = this;
          this.url = url;
          if (!url) {
            egret2.$error(3002);
          }
          var audio = new Audio(url);
          audio.addEventListener("canplaythrough", onAudioLoaded);
          audio.addEventListener("error", onAudioError);
          var ua = navigator.userAgent.toLowerCase();
          if (ua.indexOf("firefox") >= 0) {
            audio.autoplay = true;
            audio.muted = true;
          }
          var ie = ua.indexOf("edge") >= 0 || ua.indexOf("trident") >= 0;
          if (ie) {
            document.body.appendChild(audio);
          }
          audio.load();
          this.originAudio = audio;
          if (HtmlSound2.clearAudios[this.url]) {
            delete HtmlSound2.clearAudios[this.url];
          }
          function onAudioLoaded() {
            HtmlSound2.$recycle(self.url, audio);
            removeListeners();
            if (ua.indexOf("firefox") >= 0) {
              audio.pause();
              audio.muted = false;
            }
            if (ie) {
              document.body.appendChild(audio);
            }
            self.loaded = true;
            self.dispatchEventWith(egret2.Event.COMPLETE);
          }
          function onAudioError() {
            removeListeners();
            self.dispatchEventWith(egret2.IOErrorEvent.IO_ERROR);
          }
          function removeListeners() {
            audio.removeEventListener("canplaythrough", onAudioLoaded);
            audio.removeEventListener("error", onAudioError);
            if (ie) {
              document.body.removeChild(audio);
            }
          }
        };
        HtmlSound2.prototype.play = function(startTime, loops) {
          startTime = +startTime || 0;
          loops = +loops || 0;
          if (this.loaded == false) {
            egret2.$error(1049);
          }
          var audio = HtmlSound2.$pop(this.url);
          if (audio == null) {
            audio = this.originAudio.cloneNode();
          } else {
          }
          audio.autoplay = true;
          var channel = new web2.HtmlSoundChannel(audio);
          channel.$url = this.url;
          channel.$loops = loops;
          channel.$startTime = startTime;
          channel.$play();
          egret2.sys.$pushSoundChannel(channel);
          return channel;
        };
        HtmlSound2.prototype.close = function() {
          if (this.loaded && this.originAudio) {
            this.originAudio.src = "";
          }
          if (this.originAudio)
            this.originAudio = null;
          HtmlSound2.$clear(this.url);
          this.loaded = false;
        };
        HtmlSound2.$clear = function(url) {
          HtmlSound2.clearAudios[url] = true;
          var array = HtmlSound2.audios[url];
          if (array) {
            array.length = 0;
          }
        };
        HtmlSound2.$pop = function(url) {
          var array = HtmlSound2.audios[url];
          if (array && array.length > 0) {
            return array.pop();
          }
          return null;
        };
        HtmlSound2.$recycle = function(url, audio) {
          if (HtmlSound2.clearAudios[url]) {
            return;
          }
          var array = HtmlSound2.audios[url];
          if (HtmlSound2.audios[url] == null) {
            array = HtmlSound2.audios[url] = [];
          }
          array.push(audio);
        };
        HtmlSound2.MUSIC = "music";
        HtmlSound2.EFFECT = "effect";
        HtmlSound2.audios = {};
        HtmlSound2.clearAudios = {};
        return HtmlSound2;
      })(egret2.EventDispatcher);
      web2.HtmlSound = HtmlSound;
      __reflect(HtmlSound.prototype, "egret.web.HtmlSound", ["egret.Sound"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      var HtmlSoundChannel = (function(_super) {
        __extends(HtmlSoundChannel2, _super);
        function HtmlSoundChannel2(audio) {
          var _this = _super.call(this) || this;
          _this.$startTime = 0;
          _this.audio = null;
          _this.isStopped = false;
          _this.canPlay = function() {
            _this.audio.removeEventListener("canplay", _this.canPlay);
            try {
              _this.audio.currentTime = _this.$startTime;
            } catch (e) {
            } finally {
              _this.audio.play();
            }
          };
          _this.onPlayEnd = function() {
            if (_this.$loops == 1) {
              _this.stop();
              _this.dispatchEventWith(egret2.Event.SOUND_COMPLETE);
              return;
            }
            if (_this.$loops > 0) {
              _this.$loops--;
            }
            _this.$play();
          };
          _this._volume = 1;
          audio.addEventListener("ended", _this.onPlayEnd);
          _this.audio = audio;
          return _this;
        }
        HtmlSoundChannel2.prototype.$play = function() {
          if (this.isStopped) {
            egret2.$error(1036);
            return;
          }
          try {
            this.audio.volume = this._volume;
            this.audio.currentTime = this.$startTime;
          } catch (e) {
            this.audio.addEventListener("canplay", this.canPlay);
            return;
          }
          this.audio.play();
        };
        HtmlSoundChannel2.prototype.stop = function() {
          if (!this.audio)
            return;
          if (!this.isStopped) {
            egret2.sys.$popSoundChannel(this);
          }
          this.isStopped = true;
          var audio = this.audio;
          audio.removeEventListener("ended", this.onPlayEnd);
          audio.removeEventListener("canplay", this.canPlay);
          audio.volume = 0;
          this._volume = 0;
          this.audio = null;
          var url = this.$url;
          window.setTimeout(function() {
            audio.pause();
            web2.HtmlSound.$recycle(url, audio);
          }, 200);
        };
        Object.defineProperty(HtmlSoundChannel2.prototype, "volume", {
          /**
           * @private
           * @inheritDoc
           */
          get: function() {
            return this._volume;
          },
          /**
           * @inheritDoc
           */
          set: function(value) {
            if (this.isStopped) {
              egret2.$error(1036);
              return;
            }
            this._volume = value;
            if (!this.audio)
              return;
            this.audio.volume = value;
          },
          enumerable: true,
          configurable: true
        });
        Object.defineProperty(HtmlSoundChannel2.prototype, "position", {
          /**
           * @private
           * @inheritDoc
           */
          get: function() {
            if (!this.audio)
              return 0;
            return this.audio.currentTime;
          },
          enumerable: true,
          configurable: true
        });
        return HtmlSoundChannel2;
      })(egret2.EventDispatcher);
      web2.HtmlSoundChannel = HtmlSoundChannel;
      __reflect(HtmlSoundChannel.prototype, "egret.web.HtmlSoundChannel", ["egret.SoundChannel", "egret.IEventDispatcher"]);
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  var egret;
  (function(egret2) {
    var web;
    (function(web2) {
      if (true) {
        let setLogLevel2 = function(logType) {
          if (logFuncs_1 == null) {
            logFuncs_1 = {
              "error": console.error,
              "debug": console.debug,
              "warn": console.warn,
              "info": console.info,
              "log": console.log
            };
          }
          switch (logType) {
            case egret2.Logger.OFF:
              console.error = function() {
              };
            case egret2.Logger.ERROR:
              console.warn = function() {
              };
            case egret2.Logger.WARN:
              console.info = function() {
              };
              console.log = function() {
              };
            case egret2.Logger.INFO:
              console.debug = function() {
              };
            default:
              break;
          }
          switch (logType) {
            case egret2.Logger.ALL:
            case egret2.Logger.DEBUG:
              console.debug = logFuncs_1["debug"];
            case egret2.Logger.INFO:
              console.log = logFuncs_1["log"];
              console.info = logFuncs_1["info"];
            case egret2.Logger.WARN:
              console.warn = logFuncs_1["warn"];
            case egret2.Logger.ERROR:
              console.error = logFuncs_1["error"];
            default:
              break;
          }
        };
        var setLogLevel = setLogLevel2;
        var logFuncs_1;
        Object.defineProperty(egret2.Logger, "logLevel", {
          set: setLogLevel2,
          enumerable: true,
          configurable: true
        });
      }
    })(web = egret2.web || (egret2.web = {}));
  })(egret || (egret = {}));
  Object.assign(egret, {
    BaseShader,
    SdfShader,
    ShaderConst,
    AlphaMaskShader,
    BlurShader,
    ColorTransformAlphamskShader,
    ColorTransformShader,
    GlowShader,
    PrimitiveShader,
    FPS
  });
  return egret;
}

// src/egret/snapshots.ts
import * as T6 from "three";
var bytes = (target) => target.width * target.height * (target.stencilBuffer ? 8 : 4);
var SnapshotSurface = class {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
  get e3aTexture() {
    return this.target?.texture;
  }
  bind(owner, target, recipe) {
    this.owner = owner;
    this.target = target;
    this.recipe = recipe;
    this.e3aReplay = void 0;
  }
  invalidate() {
    if (this.recipe) {
      this.recipe.recover = true;
      this.e3aReplay = this.recipe;
    }
    this.owner = this.target = this.recipe = void 0;
  }
  dispose() {
    if (this.target) this.owner.release(this.target);
    this.owner = this.target = this.recipe = this.e3aReplay = void 0;
  }
  pixels(x, y, w, h) {
    if (this.target) return this.owner.pixels(this.target, x, y, w, h);
  }
};
var SnapshotCache = class {
  constructor(r, assets, hidden, views, budget = 48 * 1024 * 1024) {
    this.r = r;
    this.assets = assets;
    this.hidden = hidden;
    this.views = views;
    this.budget = budget;
    this.active = /* @__PURE__ */ new Map();
    this.verified = /* @__PURE__ */ new WeakSet();
    this.idle = [];
    this.frame = 0;
    this.resident = 0;
    this.peak = 0;
    this.captures = 0;
    this.fallbacks = 0;
    this.reused = 0;
    this.busy = false;
    this.lastCapture = 0;
    this.materials = /* @__PURE__ */ new Map();
    this.scene = new T6.Scene();
    this.camera = new T6.OrthographicCamera(0, 1, -1, 0, 0, 2);
    this.clearColor = new T6.Color();
    this.scissor = new T6.Vector4();
    // 离屏相机倒置，裁剪直接使用纹理像素。Three 各版本 setScissor 的 DPR 处理不同，
    // 用同一份 WebGLState 缓存，切回原 renderTarget 时由 Three 恢复它的 scissor。
    this.applyScissor = (r, _scene, _camera, _geometry, material) => {
      const next = material.screenClip;
      if (this.clip === next) return;
      if (next) r.state.scissor(this.scissor.set(next.x, next.y, next.width, next.height));
      r.state.setScissorTest(!!next);
      this.clip = next;
    };
    this.camera.position.z = 1;
  }
  // 保留已经提交过的两个程序引用。材质脱离批次，不持有图集、裁剪或几何。
  retainMaterial(cutout, material) {
    if (this.materials.has(cutout)) return false;
    const props = this.r.properties?.get(material);
    if (!props?.currentProgram) return false;
    material.uniforms.pages.value.length = 0;
    material.screenClip = void 0;
    this.materials.set(cutout, material);
    return true;
  }
  get stats() {
    return {
      budgetBytes: this.budget,
      bytes: this.resident,
      peakBytes: this.peak,
      active: this.active.size,
      idle: this.idle.length,
      captures: this.captures,
      reused: this.reused,
      fallbacks: this.fallbacks
    };
  }
  drop(t) {
    this.resident -= bytes(t);
    t.dispose();
  }
  sweep() {
    for (const [t, ref] of this.active) if (!ref.deref()) this.release(t);
  }
  tick() {
    this.frame++;
    if (this.active.size && this.frame % 120 === 0) this.sweep();
    while (this.idle.length && this.frame - this.idle[0].frame >= 120) this.drop(this.idle.shift().target);
    if (this.plane && this.frame - this.lastCapture >= 120) {
      this.plane.dispose();
      this.plane = void 0;
    }
  }
  release(t) {
    if (this.active.delete(t)) this.idle.push({ target: t, frame: this.frame });
  }
  acquire(w, h, stencil) {
    const size = w * h * (stencil ? 8 : 4);
    if (size > this.budget) return;
    this.sweep();
    const i = this.idle.findIndex(({ target: t2 }) => t2.width === w && t2.height === h && t2.stencilBuffer === stencil);
    if (i >= 0) {
      this.reused++;
      return this.idle.splice(i, 1)[0].target;
    }
    while (this.idle.length && (this.resident + size > this.budget || this.active.size + this.idle.length >= 64))
      this.drop(this.idle.shift().target);
    if (this.resident + size > this.budget || this.active.size >= 64) return;
    const t = new T6.WebGLRenderTarget(w, h, {
      depthBuffer: stencil,
      stencilBuffer: stencil,
      generateMipmaps: false,
      minFilter: T6.LinearFilter,
      magFilter: T6.LinearFilter
    });
    this.resident += size;
    this.peak = Math.max(this.peak, this.resident);
    return t;
  }
  capture(surface, recipe) {
    if (this.busy && (recipe.recover || recipe.waiting)) return 0;
    surface.dispose();
    recipe.waiting = recipe.recover = false;
    const { root, matrix } = recipe;
    const w = Math.ceil(surface.width), h = Math.ceil(surface.height);
    const r = this.r, gl = r.getContext();
    const fallback = () => {
      this.fallbacks++;
      recipe.recover = gl.isContextLost();
      surface.e3aReplay = recipe;
      return 0;
    };
    if (this.busy || gl.isContextLost() || !(w > 0 && h > 0) || w * h * 4 > this.budget)
      return fallback();
    const limit = this.limit ??= Math.min(r.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    if (w > limit || h > limit) return fallback();
    this.busy = true;
    let t;
    try {
      let plane = this.plane;
      if (!plane) {
        plane = this.plane = new EgretCanvas(null, {
          assets: this.assets,
          hidden: this.hidden,
          snapshot: true,
          depthTest: false,
          autoUpdate: false
        });
        this.scene.add(plane);
      }
      plane.root = root;
      this.lastCapture = this.frame;
      let anchored = false;
      const count = plane.sync(matrix, this.views.size ? (o) => {
        if (this.views.has(o)) anchored = true;
        return anchored;
      } : void 0, this.applyScissor, h, recipe.offsetX, recipe.offsetY);
      if (anchored) return fallback();
      if (plane.missingTextures) {
        recipe.waiting = true;
        return fallback();
      }
      t = this.acquire(w, h, plane.needsStencil);
      if (!t || !this.draw(t, count)) return fallback();
      this.active.set(t, typeof WeakRef === "function" ? new WeakRef(surface) : { deref: () => surface });
      surface.bind(this, t, recipe);
      this.captures++;
      t = void 0;
      return count;
    } catch (error) {
      this.plane?.dispose();
      this.plane = void 0;
      throw error;
    } finally {
      if (t) this.drop(t);
      if (this.plane) this.plane.root = null;
      this.busy = false;
    }
  }
  draw(t, count) {
    const r = this.r, gl = r.getContext(), old = r.getRenderTarget();
    const face = r.getActiveCubeFace(), level = r.getActiveMipmapLevel();
    const alpha = r.getClearAlpha(), sort = r.sortObjects, auto = r.autoClear;
    r.getClearColor(this.clearColor);
    try {
      try {
        r.setRenderTarget(t);
      } catch {
        return false;
      }
      if (!this.verified.has(t)) {
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
        this.verified.add(t);
      }
      r.autoClear = false;
      r.sortObjects = false;
      r.setClearColor(0, 0);
      r.clear(true, t.depthBuffer, t.stencilBuffer);
      if (count) {
        this.camera.right = t.width;
        this.camera.top = -t.height;
        this.camera.updateProjectionMatrix();
        r.render(this.scene, this.camera);
      }
      return !gl.isContextLost();
    } finally {
      this.clip = void 0;
      r.setRenderTarget(old, face, level);
      r.setClearColor(this.clearColor, alpha);
      r.sortObjects = sort;
      r.autoClear = auto;
    }
  }
  pixels(t, x, y, w, h) {
    const data = new Uint8Array(w * h * 4);
    this.r.readRenderTargetPixels(t, Math.floor(x), Math.floor(y), w, h, data);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a && a < 255) for (let j = i; j < i + 3; j++) data[j] = Math.min(255, Math.round(data[j] * 255 / a));
    }
    return data;
  }
  reset() {
    for (const [t, ref] of this.active) {
      ref.deref()?.invalidate();
      this.drop(t);
    }
    for (const { target } of this.idle) this.drop(target);
    this.active.clear();
    this.idle.length = 0;
    this.limit = void 0;
    this.plane?.dispose();
    this.plane = void 0;
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
  }
};

// src/egret/attach.ts
var owners = /* @__PURE__ */ new WeakMap();
var paused = /* @__PURE__ */ new WeakSet();
var _host, _DirectStage_instances, pipeline_get;
var DirectStage = class {
  constructor(e, options, shared) {
    this.e = e;
    this.options = options;
    this.shared = shared;
    __privateAdd(this, _DirectStage_instances);
    this.revision = T7.REVISION;
    this.mode = "direct";
    __privateAdd(this, _host);
    this.started = false;
    this.ready = false;
    this.matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
    this.disposed = false;
    this.interactiveUntil = 0;
    this.wakeRequested = false;
    // 支持 WeakRef 时沿用已有画布索引，避免舞台强引用已离场的空间面板。
    this.canvases = enumerateCanvases ? void 0 : /* @__PURE__ */ new Set();
    this.camera = new T7.OrthographicCamera(0, 1, 0, -1, 0, 2);
    this.ui = new T7.Scene();
    // 每个分组的范围由 Three 原生消费。这里只在矩形边界切换屏幕裁剪。
    this.applyScissor = (r, _scene, _camera, _geometry, material) => {
      const next = material.screenClip;
      if (next === this.appliedClip) return;
      if (next) {
        const ratio = r.getPixelRatio();
        r.setScissor(next.x / ratio, (r.domElement.height - next.y - next.height) / ratio, next.width / ratio, next.height / ratio);
        if (!this.appliedClip) r.setScissorTest(true);
      } else r.setScissorTest(false);
      this.appliedClip = next;
    };
    this.hidden = /* @__PURE__ */ new Set();
    this.views = /* @__PURE__ */ new Map();
    this.pendingViews = /* @__PURE__ */ new Map();
    this.active = [];
    /** 供检查器按需查询本模块的存活画布，按父链和当前视图判断是否显示。 */
    this.getCanvases = enumerateCanvases;
    this.listeners = /* @__PURE__ */ new Set();
    this.now = 0;
    this.frames = 0;
    this.calls = 0;
    this.undo = [];
    this.extensions = [];
    this.interleave = (o, p, after, level, clip) => {
      const v = this.views.get(o);
      if (!v || !!v.overlay !== after) return false;
      return this.drawView(v, o, p, level, clip);
    };
    if (owners.has(e)) throw Error("Direct \u5DF2\u5B89\u88C5");
    const budget = options.snapshotBudgetBytes;
    if (budget !== void 0 && (!Number.isSafeInteger(budget) || budget < 0)) throw RangeError("\u622A\u56FE\u9884\u7B97\u5FC5\u987B\u4E3A\u975E\u8D1F\u6574\u6570\u5B57\u8282\u6570");
    owners.set(e, this);
    try {
      if (shared) {
        this.checkContext(shared);
        __privateSet(this, _host, shared);
        this.mount(shared);
      }
      this.installBridge();
      for (const create of options.extensions ?? []) this.extensions.push(create(this));
      const player = e.lifecycle?.stage?.$screen?.player;
      if (player && paused.has(player)) {
        const list = player.screenDisplayList;
        const canvas = list.renderBuffer.surface;
        if ((shared?.renderer.domElement ?? options.renderer?.domElement ?? options.canvas ?? canvas) !== canvas) throw Error("\u5DF2\u6709 WebPlayer \u53EA\u80FD\u6302\u56DE\u539F\u753B\u5E03");
        if (!shared && !options.renderer) this.options = { ...options, canvas };
        e.sys.startThree();
        list.renderBuffer = new e.sys.RenderBuffer(void 0, void 0, true);
        player.start();
        paused.delete(player);
        player.stage.$screen.updateScreenSize();
        if (shared) list.drawToSurface();
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  get uploads() {
    return __privateGet(this, _host)?.uploads;
  }
  prepareImage(source, priority = 1, decoded, pma) {
    return this.assets?.prime(source, priority, decoded, pma) ?? Promise.resolve(false);
  }
  promoteImage(source, priority) {
    this.assets?.promote(source, priority);
  }
  bindBitmap(bitmap, valid, blob, owner, deadline, smooth) {
    return this.assets?.bindBitmap(bitmap, valid, blob, owner, deadline, smooth);
  }
  unbindBitmap(bitmap) {
    this.assets?.unbindBitmap(bitmap);
  }
  transferBitmap(bitmap) {
    this.assets?.transfer(bitmap);
  }
  async prepareView(scene, camera, linear = true, extra) {
    if (this.disposed) throw Error("\u821E\u53F0\u5DF2\u5378\u8F7D");
    await __privateGet(this, _DirectStage_instances, pipeline_get).prepareView(scene, camera, linear, extra);
    if (this.disposed) throw Error("\u821E\u53F0\u5DF2\u5378\u8F7D");
  }
  /** 过场结束后再挂入锚点，保留 bind 同步展示已有内容的行为。 */
  async bindReady(anchor, view, extra) {
    await this.prepareView(view.scene, view.camera, view.linear, extra);
    return this.bind(anchor, view);
  }
  submitUI(count) {
    if (!count) return;
    const r = this.renderer, sort = r.sortObjects;
    try {
      r.sortObjects = false;
      r.render(this.ui, this.camera);
      this.calls += count;
    } finally {
      r.sortObjects = sort;
      if (this.appliedClip) {
        r.setScissorTest(false);
        this.appliedClip = void 0;
      }
    }
  }
  getActiveViews() {
    return this.active;
  }
  get screenCanvas() {
    return this.plane;
  }
  hitTest(x, y, defaultHit = this.plane?.root.$hitTest(x, y)) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const hit = this.views.get(this.active[i].anchor)?.pick?.(x, y, defaultHit);
      if (hit) return hit;
    }
    return defaultHit;
  }
  get egret() {
    return this.e;
  }
  get suspended() {
    return __privateGet(this, _host)?.suspended ?? false;
  }
  get renderer() {
    return __privateGet(this, _DirectStage_instances, pipeline_get).renderer;
  }
  get stats() {
    return {
      mode: this.mode,
      frames: this.frames,
      views: this.views.size,
      uiDraws: this.calls,
      linearPass: __privateGet(this, _host)?.stats.linearPass,
      snapshots: this.assets?.snapshots?.stats,
      suspended: this.suspended,
      unsupported: [...this.plane?.unsupported ?? []]
    };
  }
  checkContext(core) {
    const gl = core.renderer.getContext();
    if (core.suspended || gl.isContextLost?.() || !gl.getContextAttributes()?.stencil)
      throw Error("\u821E\u53F0\u9700\u8981\u53EF\u7528\u7684 stencil \u4E3B\u753B\u5E03");
  }
  mount(core) {
    this.undo.push(core.addLayer({
      samples: () => {
        if (!this.ready) return 0;
        let samples = 0;
        for (const v of this.views.values()) if (v.linear !== false) {
          if (this.views.size === 1 && v.backgroundVersion && this.options.backgroundMSAA === false) return 0;
          samples = Math.max(samples, v.samples ?? core.samples);
        }
        return samples;
      },
      draw: (_, time) => {
        if (!this.ready) return;
        for (const extension of this.extensions) extension.beforeDraw?.();
        if (this.stage) this.draw(this.stage, this.matrix, time);
      },
      lost: () => {
        if (!this.assets) return;
        this.pendingViews.clear();
        for (const canvas of this.canvases ?? enumerateCanvases()) if (canvas.assets === this.assets) canvas.releaseBuffers();
        this.assets?.snapshots?.reset();
        this.assets?.dispose();
      },
      restored: () => {
        this.assets?.restore(core.uploads);
        if (this.ready) this.prepareBoundViews();
      },
      dispose: () => this.dispose()
    }));
  }
  prepareBoundViews() {
    for (const [anchor, v] of this.views)
      this.pendingViews.set(anchor, __privateGet(this, _DirectStage_instances, pipeline_get).uploads.scene(v.scene, () => this.views.get(anchor) === v, v.camera));
  }
  installBridge() {
    const e = this.e;
    this.camera.position.z = 1;
    const owner = this;
    class Context {
      static getInstance() {
        return context;
      }
      get context() {
        return owner.renderer.getContext();
      }
      get surface() {
        return owner.renderer.domElement;
      }
      get $maxTextureSize() {
        return owner.renderer.capabilities.maxTextureSize;
      }
      get contextLost() {
        return owner.suspended;
      }
    }
    Context.antialias = false;
    const context = Object.assign(new Context(), { getWebGLTexture: (b) => owner.assets?.handle(b) });
    this.patch(e.web, "WebGLRenderContext", Context);
    this.patch(e.WebGLUtils, "checkCanUseWebGL", () => typeof WebGL2RenderingContext !== "undefined");
    if (this.shared) {
      const run = e.runEgret;
      this.patch(e, "runEgret", (options) => {
        if (this.disposed) throw Error("\u821E\u53F0\u5DF2\u5378\u8F7D");
        if (!this.started) this.checkContext(this.shared);
        run.call(e, options);
        if (!this.stage && !this.disposed) e.lifecycle?.stage?.$displayList?.drawToSurface();
      });
    }
    this.patch(e.sys, "startThree", () => {
      if (this.started) throw Error("\u91CD\u590D\u542F\u52A8\u4E3B\u753B\u5E03");
      this.started = true;
      try {
        const options = this.options;
        if (!this.shared) {
          __privateSet(this, _host, new RenderPipeline({
            ...options,
            samples: options.samples ?? (options.antialias === false ? 0 : 4),
            uploads: { mobile: e.Capabilities.isMobile, ...options.uploads }
          }));
          this.checkContext(__privateGet(this, _host));
          this.mount(__privateGet(this, _host));
        } else this.checkContext(this.shared);
        this.assets = new Assets(this.renderer, e, __privateGet(this, _DirectStage_instances, pipeline_get).uploads, options.textures);
        for (const extension of this.extensions) extension.start?.();
        this.assets.snapshots = new SnapshotCache(this.renderer, this.assets, this.hidden, this.views, options.snapshotBudgetBytes);
        this.prepareBoundViews();
        options.onContext?.(this.renderer.getContext());
        this.start(context);
        this.ready = true;
      } catch (error) {
        this.dispose();
        throw error;
      }
    });
  }
  start(context) {
    const e = this.e, options = this.options, owner = this;
    for (const extension of this.extensions) extension.beforeDraw?.();
    const releaseIdleText = () => {
      if (document.hidden) this.assets?.clearIdleLabels();
    };
    document.addEventListener("visibilitychange", releaseIdleText);
    this.undo.push(() => document.removeEventListener("visibilitychange", releaseIdleText));
    if (options.idleHz) {
      const wake = () => {
        if (this.shared) this.wakeRequested = true;
        else this.interactiveUntil = performance.now() / 1e3 + 0.4;
      };
      for (const k of ["pointerdown", "pointermove", "touchstart", "touchmove", "wheel", "resize", "orientationchange", "pageshow"]) {
        window.addEventListener(k, wake, { capture: true, passive: true });
        this.undo.push(() => window.removeEventListener(k, wake, true));
      }
      document.addEventListener("visibilitychange", wake);
      this.undo.push(() => document.removeEventListener("visibilitychange", wake));
    }
    const dispose = e.BitmapData?.prototype.$dispose;
    if (dispose) this.patch(e.BitmapData.prototype, "$dispose", function(...args) {
      owner.assets?.disposeBitmap(this);
      return dispose.apply(this, args);
    });
    const setTexture = e.Bitmap?.prototype.$setTexture;
    if (setTexture) this.patch(e.Bitmap.prototype, "$setTexture", function(value, ...args) {
      const src = value?.$bitmapData?.source;
      if (src) owner.assets?.promote(src, this.$stage && this.$visible !== false ? 7 : 3);
      return setTexture.call(this, value, ...args);
    });
    const proto = e.Texture?.prototype;
    const original = proto && Object.getOwnPropertyDescriptor(proto, "bitmapData");
    if (original?.get && original.configurable) {
      const get = function() {
        const b = original.get.call(this);
        if (b?.source && !b.webGLTexture) owner.assets?.promote(b.source, 5);
        return b;
      };
      Object.defineProperty(proto, "bitmapData", { ...original, get });
      this.undo.push(() => {
        if (Object.getOwnPropertyDescriptor(proto, "bitmapData")?.get === get) Object.defineProperty(proto, "bitmapData", original);
      });
    }
    const release = e.WebGLUtils.deleteWebGLTexture;
    this.patch(e.WebGLUtils, "deleteWebGLTexture", (handle) => {
      if (!this.assets?.remove(handle)) release?.(handle);
    });
    this.installPlayer(context);
  }
  patch(obj, key, value) {
    const before = Object.getOwnPropertyDescriptor(obj, key);
    obj[key] = value;
    this.undo.push(() => {
      if (obj[key] !== value) return;
      if (before) Object.defineProperty(obj, key, before);
      else delete obj[key];
    });
  }
  installPlayer(context) {
    const e = this.e, r = this.renderer, owner = this;
    class Surface {
      constructor(w = 1, h = 1, root = false) {
        this.root = root;
        this.context = context;
        this.surface = root ? r.domElement : new SnapshotSurface(w, h);
      }
      get width() {
        return this.surface.width;
      }
      get height() {
        return this.surface.height;
      }
      resize(w, h) {
        if (this.root) {
          if (!owner.disposed) r.setSize(Math.ceil(w) / r.getPixelRatio(), Math.ceil(h) / r.getPixelRatio(), false);
        } else {
          this.clear();
          this.surface.width = w;
          this.surface.height = h;
        }
      }
      clear() {
        if (!this.root) this.surface.dispose();
      }
      destroy() {
        this.clear();
      }
      getPixels(x, y, w = 1, h = 1) {
        w = Math.floor(w);
        h = Math.floor(h);
        if (!(w > 0 && h > 0 && Number.isSafeInteger(w * h * 4))) return new Uint8Array(0);
        const replay = this.surface.e3aReplay;
        if (replay?.recover || replay?.waiting) owners.get(e)?.assets?.snapshots?.capture(this.surface, replay);
        const data = this.surface.pixels?.(x, y, w, h) ?? new Uint8Array(w * h * 4), record = this.surface.e3aReplay;
        if (w === 1 && h === 1 && record) {
          const m = record.matrix, ox = (x - m.tx) / m.a, oy = (y - m.ty) / m.d;
          const n = record.root.$renderNode;
          if (n?.type === 3 ? hitPath(n, ox, oy) : record.root.$getOriginalBounds()?.contains(ox, oy)) data[3] = 255;
        }
        return data;
      }
    }
    this.patch(e.sys, "RenderBuffer", Surface);
    this.patch(e.sys, "systemRenderer", {
      render: (root, buffer, matrix, forRenderTexture = false) => {
        if (buffer.root) {
          this.stage = root;
          const m = this.matrix;
          m.a = matrix.a;
          m.b = matrix.b;
          m.c = matrix.c;
          m.d = matrix.d;
          m.tx = matrix.tx;
          m.ty = matrix.ty;
          if (!this.shared) __privateGet(this, _DirectStage_instances, pipeline_get).render(void 0, void 0, root.frameRate);
          return this.calls;
        }
        const { a, b, c, d, tx, ty } = matrix;
        const recipe = { root, offsetX: tx, offsetY: ty, matrix: { a, b, c, d, tx: a * tx + c * ty, ty: b * tx + d * ty } };
        if (forRenderTexture && buffer !== e.sys.customHitTestBuffer)
          return this.assets.snapshots.capture(buffer.surface, recipe);
        buffer.surface.dispose();
        buffer.surface.e3aReplay = recipe;
        return 0;
      }
    });
    const hit = new e.web.CanvasRenderBuffer(3, 3);
    this.patch(e.sys, "customHitTestBuffer", new Surface(3, 3));
    this.patch(e.sys, "canvasHitTestBuffer", hit);
    this.patch(e.sys, "canvasRenderer", { drawNodeToBuffer: (n, b, m) => {
      const ok = hitPath(n, 1 - m.tx, 1 - m.ty);
      b.getPixels = () => [0, 0, 0, ok ? 255 : 0];
    } });
    this.patch(e.Capabilities, "renderMode", "webgl");
  }
  onFrame(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  suppress(o) {
    this.hidden.add(o);
    return () => {
      this.hidden.delete(o);
    };
  }
  bind(anchor, v) {
    if (this.disposed) throw Error("\u821E\u53F0\u5DF2\u5378\u8F7D");
    if (this.views.has(anchor)) throw Error("\u91CD\u590D\u7ED1\u5B9A\u540C\u4E00\u951A\u70B9");
    this.views.set(anchor, v);
    if (this.started && !this.suspended) this.pendingViews.set(anchor, __privateGet(this, _DirectStage_instances, pipeline_get).uploads.scene(v.scene, () => this.views.get(anchor) === v, v.camera));
    return () => {
      if (this.views.get(anchor) !== v) return;
      this.views.delete(anchor);
      this.pendingViews.delete(anchor);
    };
  }
  createCanvas(root, options = {}) {
    return this.createPlane(root, options, false);
  }
  createPlane(root, options, screen) {
    if (!this.assets) throw Error("\u821E\u53F0\u5C1A\u672A\u542F\u52A8");
    if (this.ready) for (const extension of this.extensions) extension.beforeDraw?.();
    const plane = new EgretCanvas(
      root,
      { ...options, screen, assets: this.assets, hidden: this.hidden, views: this.views },
      this.canvases ? (canvas) => this.canvases?.delete(canvas) : void 0
    );
    this.canvases?.add(plane);
    return plane;
  }
  draw(stage, matrix, time) {
    const { width: w, height: h } = this.renderer.domElement;
    if (!this.plane) {
      this.plane = this.createPlane(stage, { autoUpdate: false, depthTest: false }, true);
      this.ui.add(this.plane);
    }
    this.now = time;
    if (this.wakeRequested) {
      this.wakeRequested = false;
      this.interactiveUntil = time + 0.4;
    }
    this.assets.tick();
    this.assets.snapshots?.tick();
    for (const fn of this.listeners) fn(stage, this.now);
    if (this.disposed) return;
    this.camera.right = w;
    this.camera.bottom = -h;
    this.camera.updateProjectionMatrix();
    this.calls = 0;
    this.active.length = 0;
    this.submitUI(this.plane.sync(matrix, this.views.size ? this.interleave : void 0, this.applyScissor, h));
    this.frames++;
  }
  drawView(v, o, p, level, clip) {
    const { width: w, height: h } = this.renderer.domElement;
    const { m } = p, dx = v.x ?? 0, dy = v.y ?? 0;
    const x = Math.round(m.tx + m.a * dx + m.c * dy), top = Math.round(m.ty + m.b * dx + m.d * dy);
    const width = Math.round(v.width * Math.hypot(m.a, m.b)), height = Math.round(v.height * Math.hypot(m.c, m.d));
    const left = Math.max(x, 0, Math.floor(clip?.x ?? 0)), y = Math.max(top, 0, Math.floor(clip?.y ?? 0));
    const right = Math.min(x + width, w, clip ? Math.ceil(clip.x + clip.width) : w);
    const bottom = Math.min(top + height, h, clip ? Math.ceil(clip.y + clip.height) : h);
    if (left >= right || y >= bottom) return !!v.replace;
    this.submitUI(this.plane.finish());
    v.update?.(this.now, width, height);
    const prepare2 = this.pendingViews.get(o);
    if (prepare2) {
      this.pendingViews.delete(o);
      prepare2();
    }
    const background = this.views.size === 1 && v.backgroundVersion;
    const interval = background && this.options.idleHz && this.now > this.interactiveUntil ? 1 / this.options.idleHz : 0;
    const viewport = { x, y: top, width, height };
    __privateGet(this, _DirectStage_instances, pipeline_get).drawView(v, viewport, { x: left, y, width: right - left, height: bottom - y }, level, background ? background() : void 0, interval);
    const bg = v.opaqueBackdrop;
    if (bg && left === 0 && y === 0 && right === w && bottom === h && bg.parent === v.scene && v.scene.visible && bg.visible && bg.layers.test(v.camera.layers) && !Array.isArray(bg.material) && bg.material.visible)
      this.plane.markOpaque();
    this.active.push({ anchor: o, scene: v.scene, camera: v.camera, viewport });
    return !!v.replace;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.ready = false;
    let failure;
    const cleanup2 = (fn) => {
      try {
        fn();
      } catch (error) {
        failure ??= error;
      }
    };
    const player = (this.stage ?? this.e.lifecycle?.stage)?.$screen?.player;
    if (this.started && player && player.screenDisplayList?.renderBuffer?.surface === __privateGet(this, _host)?.renderer.domElement) {
      paused.add(player);
      if (player.isPlaying) cleanup2(() => player.pause());
    }
    this.stage = void 0;
    this.listeners.clear();
    this.hidden.clear();
    this.views.clear();
    this.pendingViews.clear();
    this.active.length = 0;
    for (const canvas of this.canvases ?? enumerateCanvases())
      if (this.assets && canvas.assets === this.assets) cleanup2(() => canvas.dispose());
    cleanup2(() => this.assets?.snapshots?.reset());
    cleanup2(() => this.assets?.dispose());
    this.plane = void 0;
    this.assets = void 0;
    while (this.extensions.length) cleanup2(() => this.extensions.pop().dispose());
    while (this.undo.length) cleanup2(this.undo.pop());
    if (!this.shared) cleanup2(() => __privateGet(this, _host)?.dispose());
    owners.delete(this.e);
    if (failure) throw failure;
  }
};
_host = new WeakMap();
_DirectStage_instances = new WeakSet();
pipeline_get = function() {
  if (!__privateGet(this, _host)) throw Error("\u8BF7\u5148\u542F\u52A8 WebPlayer");
  return __privateGet(this, _host);
};
var runtime;
var displayClass;
function builtIn() {
  if (typeof window === "undefined" || typeof document === "undefined") throw Error("Direct \u9700\u8981\u6D4F\u89C8\u5668\u73AF\u5883");
  const w = window, existing = w.egret;
  if (runtime) {
    if (existing !== runtime || runtime.DisplayObject !== displayClass || runtime.web?.WebGLRenderer || runtime.sys?.CanvasRenderer)
      throw Error("\u7981\u6B62\u6DF7\u7528\u5176\u4ED6 Egret \u8FD0\u884C\u65F6");
    return runtime;
  }
  if (existing !== void 0) {
    const proto = existing && Object.getPrototypeOf(existing);
    if (!existing || typeof existing !== "object" || proto !== Object.prototype && proto !== null || Reflect.ownKeys(existing).length !== 1 || typeof Object.getOwnPropertyDescriptor(existing, "registerClass")?.value !== "function")
      throw Error("\u7981\u6B62\u6DF7\u7528\u5176\u4ED6 Egret \u8FD0\u884C\u65F6");
  }
  const reuse = existing && Object.isExtensible(existing) && Object.getOwnPropertyDescriptor(existing, "registerClass")?.writable;
  const e = createDisplay(reuse ? existing : {});
  const screen = e.web.WebPlayer.prototype, resize = screen.updateScreenSize;
  screen.updateScreenSize = function() {
    if (!paused.has(this.player)) return resize.call(this);
  };
  if (!reuse) w.egret = e;
  displayClass = e.DisplayObject;
  return runtime = e;
}
function checkOptions(options) {
  if (!options || typeof options !== "object" || ["egret", "sys", "web", "runEgret", "registerClass", "DisplayObject"].some((k) => k in options))
    throw Error("\u4EC5\u63A5\u53D7 Direct \u914D\u7F6E\uFF0C\u4E0D\u80FD\u4F20\u5165\u5916\u90E8 Egret");
}
function install(options = {}) {
  if (arguments.length > 1) throw Error("install \u4EC5\u63A5\u53D7 Direct \u914D\u7F6E\uFF0C\u4E0D\u80FD\u4F20\u5165\u5916\u90E8 Egret");
  checkOptions(options);
  return new DirectStage(builtIn(), options);
}
function attachEgret(core, options = {}) {
  checkOptions(options);
  if (arguments.length > 2 || !(core instanceof RenderPipeline) || core.suspended)
    throw Error("\u9700\u8981\u540C\u4E00\u6A21\u5757\u521B\u5EFA\u7684\u53EF\u7528\u5185\u6838");
  if (["renderer", "canvas", "uploads", "samples", "alpha", "antialias", "onLost", "onRestore"].some((k) => k in options))
    throw Error("\u6E32\u67D3\u4E0E\u6062\u590D\u53C2\u6570\u5E94\u4F20\u7ED9 createCore");
  return new DirectStage(builtIn(), options, core);
}
export {
  EgretCanvas,
  ModelAsset,
  attachEgret,
  createCore,
  EgretCanvas as egretCanvas,
  install,
  syncDisplay
};
