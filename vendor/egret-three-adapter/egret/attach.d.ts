import * as T from 'three';
import { EgretCanvas, type CanvasOptions } from './canvas.js';
import type { BitmapProvider } from './textures.js';
import { SnapshotCache } from './snapshots.js';
import { RenderPipeline } from '../core/pipeline.js';
import type { TextureUploads } from '../core/uploads.js';
import type { CoreOptions, CoreView } from '../core/types.js';
import type { LinearPass } from '../core/output.js';
export type { BitmapProvider };
export type { TexturePage } from './textures.js';
export { syncDisplay } from './canvas.js';
import type { Affine } from './geometry.js';
export { EgretCanvas, EgretCanvas as egretCanvas };
export type { CanvasOptions, Affine };
export interface View extends CoreView {
    samples?: number;
    width: number;
    height: number;
    x?: number;
    y?: number;
    replace?: boolean;
    overlay?: boolean;
    /** 视图可选声明覆盖整个视口且最终 alpha 为 1 的底图。必须是场景的直接子节点。 */
    opaqueBackdrop?: T.Mesh;
    /** 仅限可降频的背景。相机、资源、遮罩等非时钟状态变化时由所有者递增。 */
    backgroundVersion?: () => number;
    update?: (time: number, width: number, height: number) => void;
    pick?: (stageX: number, stageY: number, defaultHit: any) => any;
}
type Frame = (stage: any, time: number) => void;
/** 内置脚本的命名空间。项目可以用自己的显示类声明细化动态成员。 */
export interface DisplayRuntime {
    readonly Capabilities: {
        engineVersion: string;
        isMobile: boolean;
        renderMode: string;
        [key: string]: any;
    };
    runEgret(options?: Record<string, any>): void;
    getDefinitionByName(name: string): any;
    [key: string]: any;
}
export interface Adapter {
    readonly egret: DisplayRuntime;
    readonly revision: string;
    readonly mode: 'direct';
    readonly screenCanvas?: EgretCanvas;
    readonly getCanvases?: () => Iterable<EgretCanvas>;
    readonly stats: {
        mode: string;
        frames: number;
        views: number;
        uiDraws: number;
        suspended: boolean;
        linearPass?: LinearPass['stats'];
        snapshots?: SnapshotCache['stats'];
        unsupported: string[];
    };
    getActiveViews(): readonly ActiveView[];
    hitTest(x: number, y: number, defaultHit?: any): any;
    dispose(): void;
    readonly renderer: T.WebGLRenderer;
    readonly uploads?: TextureUploads;
    prepareView(scene: T.Scene, camera: T.Camera, linear?: boolean, extra?: T.Object3D): Promise<void>;
    bindReady(anchor: object, view: View, extra?: T.Object3D): Promise<() => void>;
    prepareImage(source: object, priority?: number, decoded?: ImageBitmap, pma?: boolean): Promise<boolean>;
    bindBitmap(bitmap: object, valid: () => boolean, blob?: Blob, owner?: object, deadline?: number, smooth?: boolean): Promise<void> | undefined;
    unbindBitmap(bitmap: object): void;
    transferBitmap(bitmap: object): void;
    promoteImage(source: object, priority: number): void;
    bind(anchor: object, view: View): () => void;
    suppress(node: object): () => void;
    onFrame(listener: Frame): () => void;
    createCanvas(root: object, options?: CanvasOptions): EgretCanvas;
}
export interface ActiveView {
    scene: T.Scene;
    camera: T.Camera;
    anchor: object;
    viewport: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
}
/** 每次安装单独创建。卸载时按逆序撤回，包括后续插件安装失败时。 */
export interface Extension {
    start?(): void;
    beforeDraw?(): void;
    dispose(): void;
}
export interface Options extends CoreOptions, AttachOptions {
    antialias?: boolean;
}
export interface AttachOptions {
    /** @deprecated 仅兼容已有配置，使用 View.linear 选择输出空间。 */
    linearFallback?: boolean;
    idleHz?: number;
    backgroundMSAA?: boolean;
    onContext?: (gl: WebGL2RenderingContext) => void;
    extensions?: readonly ((adapter: Adapter) => Extension)[];
    textures?: BitmapProvider;
    /** RenderTexture 活动与空闲附件合计预算。默认 48 MiB，0 保留显示树重放。 */
    snapshotBudgetBytes?: number;
}
/** 在加载可选模块和调用 runEgret 之前安装，WebPlayer 自动提交每帧。 */
export declare function install(options?: Options): Adapter;
/** 在内核上挂载内置显示层。仅宿主提交帧，卸载显示层保留内核及其资源。 */
export declare function attachEgret(core: RenderPipeline, options?: AttachOptions): Adapter;
