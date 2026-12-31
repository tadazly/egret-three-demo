import * as T from 'three';
/** 可直接使用 GLTFLoader 的返回值。资产接管传入场景中的共享资源。 */
export interface ModelSource {
    scene: T.Object3D;
    animations?: readonly T.AnimationClip[];
}
export interface ModelInstance {
    readonly root: T.Object3D;
    readonly mixer: T.AnimationMixer;
    readonly animations: readonly T.AnimationClip[];
    dispose(): void;
}
export declare class ModelAsset {
    readonly animations: readonly T.AnimationClip[];
    private resources;
    private instances;
    private template?;
    private skinned;
    constructor(source: ModelSource);
    get refCount(): number;
    instantiate(options?: {
        cloneMaterials?: boolean;
    }): ModelInstance;
    /** 资源管理器卸载时释放资产引用。已创建的实例可继续播放，直到最后一个实例退出。 */
    dispose(): void;
    private release;
}
