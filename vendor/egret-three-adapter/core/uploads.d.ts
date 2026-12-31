import * as T from 'three';
type Source = 'egret' | 'three';
type Work = {
    key: object;
    kind: Source;
    bytes: number;
    priority: number;
    bound?: boolean;
    slice?: number;
    deadline?: number;
    valid: () => boolean;
    step: (allowance: number) => number;
    discard?: () => void;
};
type ImageVersion = Readonly<{
    version: string;
    src: string;
    retain: boolean;
    sheet: boolean;
}>;
type Mount = {
    until: number;
    source?: HTMLImageElement;
    tag?: ImageVersion;
};
export declare function imageVersion(source: object): Readonly<{
    version: string;
    src: string;
    retain: boolean;
    sheet: boolean;
}> | undefined;
export interface UploadOptions {
    mobile?: boolean;
    memoryGB?: number;
    now?: () => number;
    schedule?: (cb: FrameRequestCallback) => number;
    cancel?: (id: number) => void;
}
/** 一个 Three 主画布拥有一个队列。预传只在 rAF 中运行，可见对象可同步取走剩余工作。 */
export declare class TextureUploads {
    private renderer;
    readonly conservative: boolean;
    private readonly maxResident;
    readonly decodeLimit: number;
    readonly parallel: number;
    private queue;
    private decodes;
    private active;
    private buffered;
    private decoding;
    private staged;
    private pending;
    private resident;
    private leases;
    private idleBytes;
    private expiry?;
    readonly handoffLimit: number;
    private invalid;
    private raf;
    private last;
    private frame;
    private cadence;
    private renderCost;
    private pressure;
    private rate;
    private fixed;
    private bank;
    private lastRescue;
    private lastBound;
    private reuse;
    private debt;
    private now;
    private schedule;
    private cancel;
    private counters;
    constructor(renderer: T.WebGLRenderer, options?: UploadOptions);
    get stats(): {
        retained: number;
        handoffLimit: number;
        foregroundLimit: number;
        pending: number;
        pendingBytes: number;
        resident: number;
        buffered: number;
        decoding: number;
        decodingBytes: number;
        stagedBytes: number;
        decodeWaiting: number;
        conservative: boolean;
        fixedEgretMs: number;
        fixedThreeMs: number;
        reuse: number;
        residentLimit: number;
        decodeLimit: number;
        parallel: number;
        period: number;
        renderCost: number;
        queued: number;
        joined: number;
        promoted: number;
        aged: number;
        cancelled: number;
        declined: number;
        frames: number;
        over: number;
        deferred: number;
        rescued: number;
        skipped: number;
        zeroFrames: number;
        zeroCalls: number;
        egret: number;
        three: number;
        urgent: number;
        lazy: number;
        failed: number;
        chunks: number;
        bytes: number;
        largestMs: number;
        decoded: number;
        decodePeak: number;
        decodeBytesPeak: number;
        residentPeak: number;
        queuePeak: number;
        late: number;
        syncBytes: number;
        syncMs: number;
        budgetMs: number;
        budgetBytes: number;
        lastMs: number;
        lastBytes: number;
        hits: number;
        evicted: number;
        expired: number;
        incompatible: number;
        bufferPeak: number;
        retainedPeak: number;
        retainedHits: number;
        retainedBytes: number;
        retainedDrops: number;
        retainedExpired: number;
        pendingPeak: number;
        rasterReady: number;
        rasterUsed: number;
        rasterTimeout: number;
    };
    get stopped(): boolean;
    fits(bytes: number): boolean;
    private raster?;
    /** 单份已解码图集由加载器交给首次提出需求的消费者，不分配 GPU 对象。 */
    sheet(version: string, blob: Blob, bytes: number, live: () => boolean, signal?: AbortSignal, waitMs?: number): Promise<void>;
    /** 登记已校验的静态图片。撤回旧登记不能覆盖稍后登记的新版本。 */
    tagImage(image: HTMLImageElement, version: string, { retain, sheet }?: {
        retain?: boolean | undefined;
        sheet?: boolean | undefined;
    }): () => void;
    imageVersion(image: object): Readonly<{
        version: string;
        src: string;
        retain: boolean;
        sheet: boolean;
    }> | undefined;
    rasterFor(src: any): {
        version: string;
        image: ImageBitmap;
        owner?: object;
        mount?: Mount;
        close: () => void;
        yieldIfIdle: () => void;
    } | undefined;
    consumeRaster(src: any): {
        version: string;
        image: ImageBitmap;
        owner?: object;
        mount?: Mount;
        close: () => void;
        yieldIfIdle: () => void;
    } | undefined;
    get foregroundLimit(): number;
    private evict;
    private sweep;
    /** 卸载时的保留顺序独立于提交顺序。选中交接优先，普通 UI 留出首画空间。 */
    retain(key: string, texture: T.Texture, bytes: number, transfer: boolean, sheet: boolean, uploadMs?: number): boolean;
    reclaim(key: string): T.Texture | undefined;
    /** 以目前实测成本和队列估计可见前需要的准备窗口。单位为毫秒。 */
    lead(bytes: number, kind?: Source): number;
    splitBound(bytes: number): boolean;
    get grace(): number;
    get residentLimit(): number;
    get available(): number;
    note(event: 'hits' | 'evicted' | 'expired' | 'incompatible' | 'declined'): void;
    /** 只抑制无绑定提示、成本高且近期复用低的猜测。已显示内容始终允许按需初始化。 */
    worthPreparing(bytes: number, priority: number): boolean;
    /** 切到后台时不会再有 rAF。放弃未交付的预传，让资源加载器继续正常完成。 */
    suspend(): void;
    /** 解码完成即归还并发名额。副本等待上传期间，字节仍计入同一在途上限。 */
    retainDecoded(bytes: number, ready: Promise<boolean>, image: ImageBitmap): void;
    /** 已下载而等待解码的压缩数据也要限流，拒绝后由原加载路径处理。 */
    hold(bytes: number): (() => void) | undefined;
    reserve(bytes: number): boolean;
    release(bytes: number): void;
    /** 解码与上传各自限流。传入的异步操作只在取得额度后才启动。 */
    decode<V>(bytes: number, priority: number, run: (priority: number) => Promise<V>, key?: object): Promise<V>;
    private drain;
    private pick;
    promote(key: object, priority: number): void;
    enqueue(work: Work): Promise<boolean>;
    private wake;
    private finish;
    drop(key: object): void;
    cancelDecode(key: object): void;
    private execute;
    private record;
    /** 首次可见不能留空。只完成尚未上传的部分，并扣减下一次预传额度。 */
    demand(key: object): void;
    immediate(kind: Source, bytes: number, run: () => void): void;
    rendered(ms: number, hz: number): void;
    private pump;
    /** KTX2 在最终 sampler 设置后调用。交付前仍由 Three 负责格式、mip 链和缓存。 */
    private preparing;
    private versions;
    private ready;
    private remember;
    /** 仅在视图绑定后看实际可提交的材质。绘制前重新检查图层、可见性及换材质。 */
    scene(root: T.Scene, valid: () => boolean, camera?: T.Camera): () => void;
    material(texture: T.Texture, valid?: () => boolean, visible?: boolean): Promise<boolean>;
    dispose(): void;
}
export declare function textureBytes(t: T.Texture): any;
export {};
