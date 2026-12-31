import { RenderPipeline } from './pipeline.js';
import type { CoreOptions } from './types.js';
export type { CoreOptions, CoreView } from './types.js';
export type { CoreLayer, Viewport, RenderPipeline } from './pipeline.js';
export type { TextureUploads, UploadOptions } from './uploads.js';
export { ModelAsset, type ModelInstance, type ModelSource } from './model.js';
/** 仅初始化渲染资源。场景、相机、驱动时钟由调用方提供。 */
export declare function createCore(options?: CoreOptions): RenderPipeline;
