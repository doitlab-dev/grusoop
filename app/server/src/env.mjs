// AI CLI에 넘길 환경변수. Grusoop 서버를 다른 Claude Code 세션 안에서 띄우면(개발 중) 그 세션의 표시와 통신 토큰이
// 그대로 물려 오는데, 그러면 Claude가 대화 기록 저장을 끄고(세션을 이어 가지 못함) 남의 세션 토큰이 CLI에 넘어간다. 이것들은 뺀다.
// CLAUDE_CODE_USE_BEDROCK 같은 사용자 설정은 그대로 둔다.
const PARENT_SESSION = new Set([
  'CLAUDECODE',
  'CLAUDE_PID',
  'CLAUDE_EFFORT',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_PLUGIN_DIRS',
  // 로컬 API 토큰: AI CLI·터미널이 로컬 서버를 대신 부르지 못하게 넘기지 않는다
  'GRUSOOP_API_TOKEN',
  'GRUSOOP_NO_API_TOKEN',
]);

export function childEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!PARENT_SESSION.has(k)) env[k] = v;
  return { ...env, ...extra };
}
