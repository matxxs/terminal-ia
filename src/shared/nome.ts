export type ResultadoNome = { ok: true; nome: string } | { ok: false; erro: string };

/** Falso para um texto vazio ou só com espaços e caracteres que não aparecem na tela (largura zero, controle…). */
export function temTextoVisivel(texto: string): boolean {
  return /[^\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u.test(texto);
}

export function validarNome(bruto: string): ResultadoNome {
  const nome = bruto.trim().replace(/\s+/g, ' ');
  if (!temTextoVisivel(nome)) return { ok: false, erro: 'Digite seu nome.' };
  if (Array.from(nome).length > 40) {
    return { ok: false, erro: 'O nome pode ter no máximo 40 caracteres.' };
  }
  return { ok: true, nome };
}

export function iniciais(nome: string): string {
  const palavras = nome.trim().split(/\s+/).filter((p) => p.length > 0);
  const primeira = palavras[0] ?? '';
  const ultima = palavras[palavras.length - 1] ?? '';
  if (palavras.length <= 1) return Array.from(primeira).slice(0, 2).join('').toUpperCase();
  return ((Array.from(primeira)[0] ?? '') + (Array.from(ultima)[0] ?? '')).toUpperCase();
}

/** Nome lido da config: só texto que aparece na tela vale (outro tipo ou só invisíveis vira nome vazio). */
export function nomeDaConfig(valor: unknown): string {
  return typeof valor === 'string' && temTextoVisivel(valor) ? valor.trim() : '';
}

export function saudacao(nome: string, hora: number): string {
  const primeiro = nome.trim().split(/\s+/)[0] ?? '';
  const periodo = hora >= 5 && hora <= 11 ? 'Bom dia' : hora >= 12 && hora <= 17 ? 'Boa tarde' : 'Boa noite';
  return `${periodo}, ${primeiro}`;
}
