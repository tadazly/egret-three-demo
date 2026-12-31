import * as T from 'three';
/** 只接受单层二维图，data 与源对象共享底层存储。省略 encoding 表示预压缩数据。 */
export interface TexturePage {
    data: ArrayBuffer | ArrayBufferView;
    format: number;
    encoding?: 'rgb565' | 'rgba4444' | 'rgba8';
}
export interface BitmapProvider {
    /** undefined 交回普通图片路径，null 表示识别到暂不可用的页。 */
    read(source: any): TexturePage | null | undefined;
    /** 可选的稳定版本键。返回键即承诺能够重新加载完全相同的源。 */
    key?(bitmap: any, source: any): string | undefined;
    reload?(key: string): Promise<any>;
}
export declare function pageTexture({ data: raw, format, encoding }: TexturePage, width: number, height: number): T.DataTexture | T.CompressedTexture<T.CompressedTextureImageData> | undefined;
export declare function discardPage(r: T.WebGLRenderer, b: any, src: any, t: T.CompressedTexture, page: TexturePage, provider: BitmapProvider): boolean;
export declare class PageRecovery {
    private e;
    private provider?;
    private flights;
    private retries;
    private readErrors;
    private suspended;
    constructor(e: any, provider?: BitmapProvider | undefined);
    read(source: object): TexturePage | null | undefined;
    request(b: any): void;
    private close;
    cancel(b: any, forget?: boolean): void;
    suspend(): void;
    restore(): void;
}
