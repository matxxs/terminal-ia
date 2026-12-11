// Terminal de administrador: as duas opções do menu "+" e o que a tela faz com a resposta do main (a janela do Windows nunca
// abre aqui: o preload falso só anota o pedido). O main, o argv e a pasta como literal estão em test/terminal-adm.test.ts.
const assert = require('node:assert/strict');
const { esperar, MAIS, term } = require('./apoio.cjs');

const PS = '#tt-menu-novo [data-adm="powershell"]';
const CMD = '#tt-menu-novo [data-adm="cmd"]';
const DICA = 'Abre numa janela do Windows, com a confirmação do Windows';
const NOMES = ['PowerShell como administrador', 'Prompt de Comando como administrador'];

const cenarios = {
  async 'administrador: com um projeto aberto o "+" tem as duas opções, com escudo e dica; sem terminais, também'(abre) {
    for (const terminais of [[term(1, 'claude')], []]) {
      const j = await abre(terminais, { instaladas: ['claude'] });
      await j.clicar(MAIS);
      assert.deepEqual((await j.menu()).slice(-2), NOMES);
      assert.deepEqual(await j.js(`[${JSON.stringify(PS)}, ${JSON.stringify(CMD)}].map((s) => { const b = document.querySelector(s); return [b.title, b.querySelector('svg.op-logo') !== null, b.getBoundingClientRect().height >= 32, b.getAttribute('role')]; })`),
        [[DICA, true, true, 'menuitem'], [DICA, true, true, 'menuitem']]);
      assert.deepEqual(await j.pedidos().then((p) => p.adm), []);
      j.fechar();
    }
    // Sem projeto aberto (depois de "Fechar projeto"), a tela não tem o "+" nem as opções.
    const s = await abre([term(1, 'claude')], { instaladas: ['claude'] });
    await s.js(`[...document.querySelectorAll('.menu-item')].find((b) => b.textContent.startsWith('Fechar projeto')).click()`);
    await s.ate(`!document.querySelector('.tt')`, 'a tela de terminais saiu');
    assert.deepEqual(await s.js(`[document.querySelectorAll('[data-adm]').length, document.querySelectorAll('#tt-menu-novo').length]`), [0, 0]);
    s.fechar();
  },

  async 'administrador: um clique pede ao main o shell certo do projeto aberto, fecha o menu e não cria terminal'(abre) {
    const j = await abre([term(1, 'claude')], { instaladas: ['claude'] });
    await j.clicar(MAIS); await j.clicar(PS);
    await j.ate(`!document.querySelector('.menu:popover-open')`, 'o menu fechou');
    await j.clicar(MAIS); await j.clicar(CMD);
    await esperar(100);
    const p = await j.pedidos();
    assert.deepEqual([p.adm, p.criar, await j.avisos(), await j.abas()], [[[1, 'powershell'], [1, 'cmd']], [], [], ['Claude Code']]);
    j.fechar();
  },

  async 'administrador: recusar a confirmação mostra "Cancelado no Windows"; outro erro mostra a mensagem do main; pasta não aplicada avisa'(abre) {
    const j = await abre([term(1, 'claude')], { instaladas: ['claude'] });
    await j.falhar('admCancelado');
    await j.clicar(MAIS); await j.clicar(CMD);
    await j.ate(`document.querySelectorAll('.aviso').length > 0`, 'o aviso');
    assert.deepEqual([await j.avisos(), await j.js(`document.querySelectorAll('.aviso-erro').length`)], [['Cancelado no Windows'], 0]);
    await j.falhar('admCancelado', false); await j.falhar('adm');
    await j.clicar(MAIS); await j.clicar(PS);
    await j.ate(`document.querySelectorAll('.aviso').length > 1`, 'o aviso de erro');
    assert.deepEqual([await j.avisos(), await j.js(`document.querySelectorAll('.aviso-erro').length`)], [['Cancelado no Windows', 'Falhou.'], 1]);
    await j.falhar('adm', false); await j.falhar('admSemPasta');
    await j.clicar(MAIS); await j.clicar(CMD);
    await j.ate(`document.querySelectorAll('.aviso').length > 2`, 'o aviso da pasta');
    assert.match((await j.avisos())[2], /pode ter aberto em outra pasta/);
    await j.falhar('admSemPasta', false); await j.falhar('admRede');
    await j.clicar(MAIS); await j.clicar(PS);
    await j.ate(`document.querySelectorAll('.aviso').length > 3`, 'o aviso da unidade de rede');
    assert.equal((await j.avisos())[3], 'A pasta do projeto está numa unidade de rede. A janela de administrador pode não enxergar essa unidade.');
    j.fechar();
  },

  async 'administrador: pelo teclado, Enter na opção pede; Enter segurado não pede sozinho'(abre) {
    const j = await abre([term(1, 'claude')], { instaladas: ['claude'] });
    await j.focar(MAIS); await j.tecla('Up');
    assert.equal(await j.foco(), NOMES[1]);
    await j.tecla('Up');
    assert.equal(await j.foco(), NOMES[0]);
    await j.tecla('Enter');
    await j.ate(`!document.querySelector('.menu:popover-open')`, 'o menu fechou');
    await esperar(100);
    assert.deepEqual((await j.pedidos()).adm, [[1, 'powershell']]);
    j.fechar();
  },
};

module.exports = cenarios;
