import * as T from 'three';
import { TextureUploads } from './uploads.js';
import type { CoreOptions, CoreView } from './types.js';
export interface Viewport {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface CoreLayer {
    draw(core: RenderPipeline, time: number): void;
    /** 同一帧内取最大需求，避免在多个视图间反复重建附件。 */
    samples?(): number;
    lost?(): void;
    restored?(): void;
    dispose?(): void;
}
/** 使用宿主帧循环。场景、相机、模型以及外部 renderer 的生命周期归调用方。 */
export declare class RenderPipeline {
    private options;
    readonly renderer: T.WebGLRenderer;
    readonly samples: number;
    private queue;
    private pass?;
    private layers;
    private pending;
    private lost;
    private disposed;
    private drawing;
    private frameSamples;
    private frames;
    private time;
    private viewport;
    private scissor;
    private full;
    private readonly ownRenderer;
    private readonly uploadOptions;
    constructor(options?: CoreOptions);
    get uploads(): TextureUploads;
    get suspended(): boolean;
    get stats(): {
        frames: number;
        suspended: boolean;
        linearPass: {
            passes: number;
            reused: number;
            fallbacks: number;
            width: number;
            height: number;
            samples: number;
        } | undefined;
    };
    private onVisibility;
    private cancelPreparation;
    private onLost;
    private onRestored;
    private notifyLayers;
    addLayer(layer: CoreLayer): () => void;
    /** Promise 成功后，当前上下文的材质已完成编译。预热不改变正在显示的帧。 */
    prepareView(scene: T.Scene, camera: T.Camera, linear?: boolean, extra?: T.Object3D): Promise<void>;
    /** 用宿主时钟提交一帧，可选的全屏场景先于挂载的图层绘制。 */
    render(scene?: T.Scene, camera?: T.Camera, frameRate?: number): void;
    /** dt 单位为秒，只决定传给图层的时间，实际 GPU 调度仍测量真实耗时。 */
    step(dt: number, scene?: T.Scene, camera?: T.Camera, frameRate?: number): void;
    private stepTime;
    private submit;
    /** 图层内穿插提交。视口、裁剪均用左上角原点的实际像素。 */
    drawView(view: CoreView, rect: Viewport, clip?: Viewport, level?: number, version?: number, interval?: number): void;
    dispose(): void;
}
