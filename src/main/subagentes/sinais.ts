// Sinais internos do main sobre o ciclo de vida de subagentes: vêm da fila de hooks (Task 4) ou, no plano B,
// da pasta subagents/ (Task B1). A CentralSubagentes (Task 6) os transforma em Evento + DadosSubagente.
// transcriptPath do 'inicio' é o transcript da SESSÃO pai, como o hook informa.
export type SinalSubagente =
  | { tipo: 'inicio'; terminalId: string; sessionId: string; agentId: string; agentType: string; transcriptPath: string; ts: number }
  | { tipo: 'fim'; terminalId: string; sessionId: string; agentId: string; ts: number }
  | { tipo: 'sessao-fim'; terminalId: string; sessionId: string; ts: number };
