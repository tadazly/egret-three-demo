import * as T from 'three';
import type { Paint } from './geometry.js';
import { DrawBatch } from './geometry.js';
import { TextureUploads } from '../core/uploads.js';
import { type BitmapProvider } from './textures.js';
import type { SnapshotCache } from './snapshots.js';
export type Batch = (p: Paint, t?: T.Texture) => DrawBatch;
/** 位图由 Three 负责上传。原项目的骨骼、字库和场景材质可以借用同一个纹理句柄。 */
export declare class Assets {
    private renderer?;
    private e?;
    private uploads?;
    private provider?;
    snapshots?: SnapshotCache;
    private entries;
    private handles;
    private uploadCosts;
    private sequence;
    private idleLabels;
    private readonly bypassCanvasTextCache;
    private idleLabelBytes;
    private nextLabelExpiry;
    private prepared;
    private hints;
    private recovery;
    constructor(renderer?: T.WebGLRenderer | undefined, e?: any | undefined, uploads?: TextureUploads | undefined, provider?: BitmapProvider | undefined);
    restore(uploads: TextureUploads): void;
    disposeBitmap(b: any): void;
    /** 预传完成前不会对外发布句柄。仍由 Three 分配、持有和删除 GL 对象。 */
    promote(src: any, priority: number): void;
    prime(src: any, priority?: number, decoded?: ImageBitmap, pma?: boolean, binding?: () => boolean, deadline?: number): Promise<boolean>;
    forget(src: any): void;
    private take;
    tick(): void;
    private trimLabels;
    clearIdleLabels(): void;
    private release;
    remove(handle: any): boolean;
    transfer(bitmap: object): void;
    private identity;
    private reuse;
    dispose(): void;
    bitmap(b: any, smooth?: boolean): T.Texture | undefined;
    private bound;
    private claims;
    private waiting;
    private handedOff;
    private active;
    private cancelClaim;
    /** 同一 BitmapData 只准备一次。请求代次独立于可复用的 GPU 句柄。 */
    bindBitmap(b: any, valid: () => boolean, blob?: Blob, owner?: object, deadline?: number, smooth?: boolean): Promise<void>;
    private prepareBound;
    unbindBitmap(b: any): void;
    private createBitmap;
    handle(b: any): any;
    gradient: (path: any) => T.Texture;
    private label;
    text(n: any, p: Paint, batch: Batch, transient?: boolean): void;
}
