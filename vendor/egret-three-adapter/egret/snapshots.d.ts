import * as T from 'three';
import type { Assets } from './assets.js';
import type { Affine, UIMaterial } from './geometry.js';
type Recipe = {
    root: any;
    matrix: Affine;
    offsetX?: number;
    offsetY?: number;
    recover?: boolean;
    waiting?: boolean;
};
type Target = T.WebGLRenderTarget;
/** BitmapData.source 持有截图。只有失去上下文或预算不足时才需要源树重新绘制。 */
export declare class SnapshotSurface {
    width: number;
    height: number;
    e3aReplay?: Recipe;
    private recipe?;
    private target?;
    private owner?;
    constructor(width: number, height: number);
    get e3aTexture(): T.Texture<unknown, T.TextureEventMap> | undefined;
    bind(owner: SnapshotCache, target: Target, recipe: Recipe): void;
    invalidate(): void;
    dispose(): void;
    pixels(x: number, y: number, w: number, h: number): Uint8Array<ArrayBuffer> | undefined;
}
/** 每个 Egret 壳独立计费。活动截图不可驱逐，空闲附件按归还顺序回收。 */
export declare class SnapshotCache {
    private r;
    private assets;
    private hidden;
    private views;
    private budget;
    private active;
    private verified;
    private idle;
    private frame;
    private resident;
    private peak;
    private captures;
    private fallbacks;
    private reused;
    private busy;
    private lastCapture;
    private plane?;
    private materials;
    retainMaterial(cutout: boolean, material: UIMaterial): boolean;
    private scene;
    private camera;
    private clearColor;
    private scissor;
    private clip?;
    private applyScissor;
    private limit?;
    constructor(r: T.WebGLRenderer, assets: Assets, hidden: Set<object>, views: ReadonlyMap<object, unknown>, budget?: number);
    get stats(): {
        budgetBytes: number;
        bytes: number;
        peakBytes: number;
        active: number;
        idle: number;
        captures: number;
        reused: number;
        fallbacks: number;
    };
    private drop;
    private sweep;
    tick(): void;
    release(t: Target): void;
    private acquire;
    capture(surface: SnapshotSurface, recipe: Recipe): number;
    private draw;
    pixels(t: Target, x: number, y: number, w: number, h: number): Uint8Array<ArrayBuffer>;
    reset(): void;
}
export {};
