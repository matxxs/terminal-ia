/**
 * Um canal do main com um ouvinte só, repassado a quem assina: cada tela de projeto montada tem as suas assinaturas, e um
 * ouvinte por assinatura passaria dos 10 a partir dos quais o Node avisa de vazamento. `ligar` põe o ouvinte no canal (uma
 * vez, para sempre) e recebe a função que repassa. Assinar devolve a função que cancela.
 */
export function criarRepasse<A extends unknown[]>(ligar: (repassar: (...args: A) => void) => void): (cb: (...args: A) => void) => () => void {
  const quem = new Set<(...args: A) => void>();
  // Sobre uma cópia: quem assina durante o repasse espera o próximo evento, e quem é cancelado nele já não recebe.
  ligar((...args) => { for (const f of [...quem]) if (quem.has(f)) f(...args); });
  return (cb) => {
    const f = (...args: A): void => { cb(...args); }; // uma por assinatura, mesmo com a função repetida
    quem.add(f);
    return () => { quem.delete(f); };
  };
}
