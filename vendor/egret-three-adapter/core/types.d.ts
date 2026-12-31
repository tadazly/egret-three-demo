import type * as T from 'three';
import type { UploadOptions } from './uploads.js';
export interface CoreOptions {
    /** 自备 renderer 仍由调用方释放。需要关闭主画布 MSAA 的 WebGL2 上下文。 */
    renderer?: T.WebGLRenderer;
    canvas?: HTMLCanvasElement;
    alpha?: boolean;
    samples?: number;
    uploads?: UploadOptions;
    onLost?: () => void;
    onRestore?: () => void;
}
export interface CoreView {
    scene: T.Scene;
    camera: T.Camera;
    /** false 表示已输出显示颜色。 */
    linear?: boolean;
}
