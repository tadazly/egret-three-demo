import * as T from 'three';
export declare function needsLinearPass(renderer: T.WebGLRenderer): boolean;
/** 在清屏前选择整帧的混合空间。改变默认缓冲格式会丢失内容，不能在 UI 和场景之间切换。 */
export declare function configureOutput(renderer: T.WebGLRenderer, linear: boolean): void;
/** 每个内核只复用一个可见区域大小的线性混合与 MSAA 目标。
 * Three 对普通渲染目标输出线性值。sRGB 附件在混合后编码，采样时解码，保留暗部精度。
 * UI 仍在主画布上；最后一次合成才使用主画布的裁剪与模板。 */
export declare class LinearPass {
    private r;
    private target?;
    private compositeReady?;
    private origin;
    private color;
    private camera;
    private quad;
    private limit;
    private supported;
    private rejected;
    private used;
    private lastScene?;
    private version?;
    private drawnAt;
    private requested;
    private projection;
    private world;
    reused: number;
    passes: number;
    fallbacks: number;
    constructor(r: T.WebGLRenderer);
    get stats(): {
        passes: number;
        reused: number;
        fallbacks: number;
        width: number;
        height: number;
        samples: number;
    };
    private release;
    private acquire;
    /** 预热必须和正式绘制使用相同的 RT 程序变体。首次只建 1×1，不额外持有全屏附件。 */
    prepare(samples: number): T.WebGLRenderTarget | undefined;
    prepareComposite(live: () => boolean, period: number, conservative: boolean): Promise<void>;
    draw(scene: T.Scene, camera: T.Camera, level: number, x: number, y: number, width: number, height: number, left: number, bottom: number, w: number, h: number, version?: number, now?: number, interval?: number, samples?: number): boolean;
    endFrame(): void;
    dispose(): void;
}
