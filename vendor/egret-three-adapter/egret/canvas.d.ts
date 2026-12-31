import * as T from 'three';
import { Assets } from './assets.js';
import { type Affine, type Paint, type Clip } from './geometry.js';
/** 遍历前同步延迟的显示几何，包括快照和空间 UI。 */
export declare const syncDisplay: unique symbol;
export interface CanvasOptions {
    width?: number;
    height?: number;
    depthTest?: boolean;
    autoUpdate?: boolean;
    renderOrder?: number;
    /** 共享舞台图集，并在世界坐标中跳过已由骨架系统绘制的子对象。 */
    assets?: Assets;
    hidden?: Set<object>;
}
export type Interleave = (o: any, p: Paint, after: boolean, level: number, clip?: Clip) => boolean;
declare function canvasInstances(): Generator<EgretCanvas, void, unknown>;
export declare const enumerateCanvases: typeof canvasInstances | undefined;
/** 左上角为局部原点。每一像素对应一个局部单位，Egret 的正 y 轴朝向 Three 的负 y 轴。 */
export declare class EgretCanvas extends T.Object3D {
    root: any;
    private options;
    private onDispose?;
    readonly isEgretCanvas = true;
    readonly assets: Assets;
    autoUpdate: boolean;
    depthTest: boolean;
    width?: number;
    height?: number;
    private normal;
    private cutout;
    private mesh?;
    get needsStencil(): boolean;
    private scissor?;
    private clippedBatch;
    private opaqueClip?;
    private batches;
    private used;
    private streams;
    private segment;
    private opaqueLevel;
    get geometryStats(): {
        segments: number;
        cachedRects: number;
    };
    private current?;
    private level;
    private change;
    private clip?;
    private targetHeight;
    private offsets;
    private pendingRect?;
    private pendingMatrix;
    private pendingStart;
    private interleave?;
    private replaying;
    missingTextures: number;
    private destroyed;
    private readonly instanceRef?;
    private transform;
    private paints;
    private depth;
    private borrow;
    private restore;
    get displayMatrix(): Readonly<Affine>;
    readonly unsupported: Set<string>;
    constructor(root: any, options?: CanvasOptions & {
        snapshot?: boolean;
        screen?: boolean;
        views?: ReadonlyMap<object, unknown>;
    }, onDispose?: ((canvas: EgretCanvas) => void) | undefined);
    /** 射线到画布逻辑坐标。保留 Egret 本身的层级和事件命中语义。 */
    hitTest(ray: T.Ray): {
        x: number;
        y: number;
        target: any;
    } | undefined;
    updateMatrixWorld(force?: boolean): void;
    private batch;
    /** 当前模板区域刚刚由全屏不透明视图填满。仅在下一个绘制边界前有效。 */
    markOpaque(): void;
    /** 屏幕各段同步后立即提交，所以同一画布只需一个可见 Mesh。每段独立保留缓冲和静态缓存。 */
    finish(): number;
    sync(matrix?: Affine, interleave?: Interleave, scissor?: T.Mesh['onBeforeRender'], targetHeight?: number, offsetX?: number, offsetY?: number): number;
    private masked;
    private endStencil;
    private endClip;
    private offset;
    private independent;
    private nested;
    private rectangle;
    private visit;
    private drawObject;
    private clipped;
    private contents;
    private node;
    private drawNode;
    private image;
    private replay;
    /** 在旧上下文失效时解绑 Three 的几何销毁回调，CPU 数据留待新上下文重新上传。 */
    releaseBuffers(): void;
    dispose(): void;
}
export {};
