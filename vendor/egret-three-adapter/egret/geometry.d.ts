import * as T from 'three';
export interface Affine {
    a: number;
    b: number;
    c: number;
    d: number;
    tx: number;
    ty: number;
}
export declare const identity: Affine;
export declare function concat(m: Affine, n: Affine, x?: number, y?: number, out?: Affine): Affine;
type GradientColor = {
    x: number;
    y: number;
    z: number;
};
export interface Paint {
    m: Affine;
    alpha: number;
    tint: number;
    blend: number;
    filter?: number[];
    gradient?: {
        start: GradientColor;
        end: GradientColor;
        axis: number;
        bounds: {
            x: number;
            y: number;
            width: number;
            height: number;
        };
    };
    glow?: {
        color: number;
        alpha: number;
        blurX: number;
        blurY: number;
        strength: number;
    };
}
export declare const white: Paint;
export type Glyph = {
    border: number;
    width: number;
    texel: number;
};
export declare class GeometryStream {
    readonly geometry: T.BufferGeometry;
    constructor();
    private positions;
    private coords;
    private pStart;
    private pEnd;
    private firstP;
    private lastP;
    private vertices;
    private indices;
    private stream;
    private index;
    private vStart;
    private vEnd;
    private iStart;
    private iEnd;
    private front;
    private overlay;
    private stamps;
    private overlayVertex;
    private overlayIndex;
    private firstV;
    private lastV;
    private firstI;
    private lastI;
    private primitive;
    private vertexCount;
    indexCount: number;
    hits: number;
    begin(): void;
    /** 地图模板出栈后，以前段曾用的最大长度固定 HUD 起点。用分组的索引区间跳过空隙。 */
    beginOverlay(): void;
    private reserve;
    private addIndices;
    private transform;
    rect(p: Paint, slot: number, x: number, y: number, w: number, h: number, u: number, v: number, du: number, dv: number, rotated: boolean, glyph?: Glyph): void;
    private corners;
    append(p: Paint, slot: number, xy: ArrayLike<number>, indices: ArrayLike<number>, uv: ArrayLike<number>, u: number, v: number, du: number, dv: number, rotated: boolean): void;
    private meshAttributes;
    private write;
    finish(): void;
    dispose(): void;
}
export type Clip = {
    x: number;
    y: number;
    width: number;
    height: number;
};
export type UIMaterial = T.ShaderMaterial & {
    screenClip?: Clip;
};
/** 同一段连续图元共用一个 Mesh。批次仅持有材质和索引区间。 */
export declare class DrawBatch {
    readonly material: UIMaterial;
    readonly group: {
        start: number;
        count: number;
        materialIndex: number;
    };
    private stream;
    private pages;
    private filter?;
    private glow?;
    private blend;
    private level;
    private change;
    constructor(cutout: boolean, snapshot?: boolean);
    begin(stream: GeometryStream, p: Paint, level: number, change: number, blend: number, clip?: Clip): void;
    accepts(p: Paint, level: number, change: number, blend: number, t?: T.Texture): boolean;
    /** 外层矩形在本段提交前升级为模板，已有图元保持原索引和顺序。 */
    useOuterStencil(): void;
    private page;
    private slot;
    append(p: Paint, t: T.Texture | undefined, xy: ArrayLike<number>, indices: ArrayLike<number>, uv?: ArrayLike<number>, u?: number, v?: number, du?: number, dv?: number, rotated?: boolean): void;
    rect(p: Paint, x: number, y: number, w: number, h: number, t?: T.Texture, u?: number, v?: number, du?: number, dv?: number, rotated?: boolean, glyph?: Glyph): void;
    finish(batch: number, depthTest: boolean): void;
    retire(idle: GeometryStream): void;
    dispose(): void;
}
export {};
