export const TAMANHOS_ICO: readonly number[];
export function traco(tamanho: number): number;
export function pequeno(tamanho: number): number;
export function desenhar(tamanho: number, espessura?: number, p?: number): Buffer;
export function png(tamanho: number, rgba: Buffer): Buffer;
export function ico(tamanhos: readonly number[]): Buffer;
export function gerarArquivos(): Record<'build/icon.ico' | 'build/icon.png' | 'assets/icone.png' | 'assets/tray.png', Buffer>;
