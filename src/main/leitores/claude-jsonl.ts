import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Evento } from '../../shared/eventos.ts';

export function pastaDeSessoes(cwd: string, home: string = homedir()): string {
  return join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
}

const EDICOES = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const AGENTES = ['Task', 'Agent'];
const ehObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ehNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const ehTxt = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

export function interpretarLinha(linha: string, terminalId: string, ts?: number): Evento[] {
  try {
    const obj: unknown = JSON.parse(linha);
    if (!ehObj(obj)) return [];
    const parsed = typeof obj.timestamp === 'string' ? Date.parse(obj.timestamp) : NaN;
    const t = Number.isFinite(parsed) ? parsed : (ts ?? Date.now());
    const msg = obj.message;
    if (!ehObj(msg)) return [];
    const out: Evento[] = [];
    if (obj.type === 'assistant') {
      const u = msg.usage;
      if (ehObj(u) && ehNum(u.input_tokens) && ehNum(u.output_tokens)) {
        out.push({ tipo: 'agente.tokens', terminalId, entrada: u.input_tokens, saida: u.output_tokens, ts: t });
      }
    }
    if ((obj.type === 'assistant' || obj.type === 'user') && Array.isArray(msg.content)) {
      for (const b of msg.content as unknown[]) {
        if (!ehObj(b)) continue;
        if (obj.type === 'assistant' && b.type === 'tool_use' && typeof b.name === 'string') {
          const input = ehObj(b.input) ? b.input : {};
          if (AGENTES.includes(b.name) && ehTxt(b.id)) {
            const d = ehTxt(input.description) ? input.description : ehTxt(input.subagent_type) ? input.subagent_type : '';
            out.push({ tipo: 'agente.iniciou', terminalId, agenteId: b.id, descricao: d, ts: t });
          } else if (EDICOES.includes(b.name) && ehTxt(input.file_path)) {
            out.push({ tipo: 'arquivo.alterado', terminalId, caminho: input.file_path, ts: t });
          }
        } else if (obj.type === 'user' && b.type === 'tool_result' && ehTxt(b.tool_use_id)) {
          out.push({ tipo: 'agente.terminou', terminalId, agenteId: b.tool_use_id, ts: t });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}
