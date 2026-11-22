// AI 아이콘 (public/agent-icons). 아이콘 파일이 없는 AI는 이름 앞 두 글자로 표시한다.
const ICON_IDS = new Set([
  'amp', 'ante', 'antigravity', 'aug', 'autohand', 'claude', 'cline', 'codebuddy', 'codex',
  'command-code', 'continue', 'copilot', 'crush', 'cursor', 'devin', 'droid', 'dsh', 'gemini',
  'goose', 'grok', 'hermes', 'jcode', 'kilo', 'kimi', 'kiro', 'mimo-code', 'mistral-vibe', 'muse', 'omp',
  'openclaude', 'openclaw', 'opencode', 'opencode2', 'pi', 'prime-agent', 'qoder', 'qoder-cn', 'qwen-code',
  'rovo', 'trae', 'zcode',
]);

export function AgentIcon({ id, name, size = 32, dim = false }: { id: string; name: string; size?: number; dim?: boolean }) {
  const style = { width: size, height: size, opacity: dim ? 0.45 : 1 };
  if (ICON_IDS.has(id)) {
    return <img className="agent-icon" src={`/agent-icons/${id}.png`} alt="" width={size} height={size} style={style} />;
  }
  return (
    <span className="agent-mono" aria-hidden="true" style={style}>
      {name.replace(/[^A-Za-z가-힣]/g, '').slice(0, 2)}
    </span>
  );
}
