// 공식 문서로 대화 전용 실행 방법을 확인한 AI CLI 목록. agents.mjs가 이 목록으로 실행 방법을 만든다.
// Claude, Codex, Antigravity, OpenCode는 직접 시험해 agents.mjs에 따로 적어 두었다.
//
// 항목 형식
//   args       대화 전용(한 번 묻고 끝나는) 실행 인자. '{prompt}'가 있으면 질문을 인자로, 없으면 표준 입력으로 보낸다.
//   readonly   'flags' = args에 파일 수정·명령 실행을 막는 공식 옵션이 들어 있음
//              'none'  = 그런 옵션이 문서에 없음. 사용자가 설정에서 허용해야 쓸 수 있다.
//   output     'text' | { json: (obj) => 답 } | { jsonl: (event) => 답 또는 undefined (마지막 값을 쓴다) }
//   model      모델 지정 인자 ('{model}' 자리에 모델 이름)
//   models     모델 목록 명령 인자 (한 줄에 모델 하나)
//   images     첨부 이미지 인자 ('{path}' 자리에 파일 경로, 이미지마다 반복)
//   login      로그인 상태 확인 { args, ok: 정규식 } (없으면 연결 테스트로만 확인)
//   install    { npm } | { brew } | { pip } — 앱이 대신 설치할 수 있는 것만
//   env        실행할 때 더할 환경변수 (도구를 끄는 설정을 환경변수로 받는 CLI)
//   files      실행 전에 임시 폴더에 둘 파일 { 이름: 내용 }. args에서 '{tmp}'가 임시 폴더 경로로 바뀐다.
//   note       설정 화면에 보여 줄 짧은 안내
//   winStdin   Windows에서는 '{prompt}' 인자 대신 stdin으로 보낸다 (파일 읽기 도구가 꺼진 CLI)
//   fixedBin   대화 전용 실행은 찾은 이름과 상관없이 bin으로 한다
export const SPECS = {};

const result = (o) => o.result;

Object.assign(SPECS, {
  // ---- 리서치 1 ----
  codebuddy: {
    bin: 'codebuddy',
    vendor: 'Tencent',
    args: ['-p', '--output-format', 'json', '--tools', ''],
    readonly: 'flags',
    output: { json: result },
    model: ['--model', '{model}'],
    install: { npm: '@tencent-ai/codebuddy-code' },
  },
  openclaude: {
    bin: 'openclaude',
    vendor: 'OpenClaude',
    args: ['-p', '--output-format', 'json', '--tools', '', '{prompt}'],
    readonly: 'flags',
    // 도구를 꺼 두어 Windows에서 request.md를 읽지 못한다. Claude Code처럼 -p는 stdin도 받으므로 Windows에서는 stdin으로 보낸다.
    winStdin: true,
    output: { json: result },
    model: ['--model', '{model}'],
    install: { npm: '@twigpine/openclaude' },
  },
  devin: {
    bin: 'devin',
    vendor: 'Cognition',
    args: ['--respect-workspace-trust', 'false', '-p', '{prompt}'],
    readonly: 'none',
    model: ['--model', '{model}'],
  },
  ante: {
    bin: 'ante',
    vendor: 'Antigma Labs',
    // 대화 전용 모드의 기본값이 '모두 허용'이라 strict로 승인이 필요한 작업을 모두 거절하게 한다
    args: ['-p', '{prompt}', '--permission-mode', 'strict', '--output-format', 'minimal'],
    readonly: 'flags',
    model: ['-m', '{model}'],
  },
  trae: {
    bin: 'traecli',
    vendor: 'ByteDance',
    args: ['exec', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-a', 'never', '-o', '{tmp}/last.txt', '{extra}', '-'],
    readonly: 'flags',
    outputFile: 'last.txt',
    model: ['-m', '{model}'],
    images: ['-i', '{path}'],
    note: 'Trae CLI 2.0 기준입니다.',
  },
  muse: {
    bin: 'muse',
    vendor: 'Meta',
    args: ['exec', '--approval-mode', 'untrusted', '--sandbox-network', 'restricted', '{prompt}'],
    readonly: 'none',
    model: ['--model', '{model}'],
  },
  dsh: {
    bin: 'dst',
    vendor: 'DeepSeek',
    args: ['run', '--json', '--permission-mode', 'read-only', '-'],
    readonly: 'flags',
    // 카탈로그는 화면용 dsh-tui도 찾는다. 대화 전용 실행은 늘 dst로 한다.
    fixedBin: true,
    output: { json: (o) => (o.ok ? o.text : '') },
  },
  zcode: {
    bin: 'zcode',
    vendor: 'Z.ai',
    // --prompt만 주면 기본값이 '모두 허용'이라 plan 모드로 쓰기와 명령 실행을 막는다. 모델은 ZCode 설정 파일을 따른다.
    args: ['--prompt', '{prompt}', '--mode', 'plan', '--json', '--no-color'],
    readonly: 'flags',
    output: { json: (o) => o.response },
  },
  autohand: {
    bin: 'autohand',
    vendor: 'Autohand',
    args: ['-p', '{prompt}', '--restricted'],
    readonly: 'flags',
    model: ['--model', '{model}'],
    install: { npm: 'autohand-cli' },
  },
  opencode2: {
    bin: 'opencode2',
    vendor: 'OpenCode',
    args: ['run', '{prompt}'],
    readonly: 'none',
    model: ['--model', '{model}'],
    images: ['--file', '{path}'],
    models: ['models'],
  },

  // ---- 리서치 2 ----
  'mimo-code': {
    bin: 'mimo',
    vendor: 'Xiaomi',
    // plan 에이전트가 읽기 전용이라고 안내되어 있지만 대화 전용 모드에서 확인되지 않아 허용이 필요하게 둔다
    args: ['run', '--agent', 'plan', '{prompt}'],
    readonly: 'none',
    model: ['-m', '{model}'],
    models: ['models'],
  },
  pi: {
    bin: 'pi',
    vendor: 'Pi',
    args: ['-p', '--no-session', '--no-tools', '{prompt}'],
    readonly: 'flags',
    model: ['--model', '{model}'],
    images: ['@{path}'],
  },
  omp: {
    bin: 'omp',
    vendor: 'oh-my-pi',
    args: ['-p', '--no-session', '--no-tools', '{prompt}'],
    readonly: 'flags',
    model: ['--model', '{model}'],
    images: ['@{path}'],
    models: ['models'],
    install: { brew: 'can1357/tap/omp' },
  },
  'prime-agent': {
    bin: 'prime-agent',
    vendor: 'Prime Intellect',
    args: ['-p', '{prompt}'],
    readonly: 'none',
    model: ['--model', '{model}'],
  },
  qoder: {
    bin: 'qoder',
    vendor: 'Qoder',
    args: ['-p', '--permission-mode', 'plan', '-o', 'text', '{prompt}'],
    readonly: 'flags',
    model: ['-m', '{model}'],
    install: { npm: '@qoder-ai/qodercli' },
  },
  'qoder-cn': {
    bin: 'qodercn',
    vendor: 'Qoder',
    args: ['-p', '--permission-mode', 'plan', '-o', 'text', '{prompt}'],
    readonly: 'flags',
    model: ['-m', '{model}'],
    install: { npm: '@qodercn-ai/qoderclicn' },
  },
  gemini: {
    bin: 'gemini',
    vendor: 'Google',
    args: ['-p', '{prompt}', '-o', 'json', '--approval-mode', 'plan', '--skip-trust'],
    readonly: 'flags',
    output: { json: (o) => o.response },
    model: ['-m', '{model}'],
    install: { npm: '@google/gemini-cli' },
    note: '개인 Google 계정은 더 이상 지원되지 않아 유료 Gemini API 키나 Vertex AI가 필요합니다. 개인 구독이면 Antigravity를 쓰세요.',
  },
  aider: {
    bin: 'aider',
    vendor: 'Aider',
    args: [
      '--message', '{prompt}', '--chat-mode', 'ask', '--no-git', '--no-auto-commits', '--no-pretty', '--no-stream',
      '--no-check-update', '--no-show-model-warnings', '--no-suggest-shell-commands', '--no-detect-urls',
    ],
    readonly: 'flags',
    model: ['--model', '{model}'],
    install: { pip: 'aider-chat' },
    note: '답 앞뒤에 Aider 안내 줄이 섞일 수 있습니다.',
  },
  goose: {
    bin: 'goose',
    vendor: 'Block',
    args: ['run', '--no-session', '-q', '-t', '{prompt}'],
    // 대화 전용(도구·확장 없음) 모드는 옵션이 아니라 환경변수로 켠다
    env: { GOOSE_MODE: 'chat' },
    readonly: 'flags',
    install: { brew: 'block-goose-cli' },
  },
  amp: {
    bin: 'amp',
    vendor: 'Sourcegraph',
    args: ['-x', '{prompt}', '--stream-json', '--settings-file', '{tmp}/amp-settings.json'],
    files: { 'amp-settings.json': JSON.stringify({ 'amp.tools.disable': ['*'] }) },
    // 도구를 끄는 설정 파일을 함께 넘기지만 대화 전용 모드에서 확인되지 않아 허용이 필요하게 둔다
    readonly: 'none',
    output: { jsonl: (e) => (e.type === 'result' ? e.result : undefined) },
    note: '대화 전용 모드는 AMP_API_KEY 환경변수가 있어야 합니다.',
  },

  // ---- 리서치 3 ----
  kilo: {
    bin: 'kilo',
    vendor: 'Kilo Code',
    args: ['run', '--agent', 'ask', '--format', 'json', '{prompt}'],
    readonly: 'flags',
    output: { jsonl: (e) => (e.type === 'text' ? e.part?.text : undefined), join: true },
    model: ['-m', '{model}'],
    models: ['models'],
    install: { npm: '@kilocode/cli' },
  },
  kiro: {
    bin: 'kiro-cli',
    vendor: 'AWS',
    // 대화 전용 모드에서는 승인이 필요한 도구 호출이 거절된다 (공식 문서)
    args: ['chat', '--no-interactive', '{prompt}'],
    readonly: 'flags',
    model: ['--model', '{model}'],
    note: '대화 전용 모드는 KIRO_API_KEY 환경변수가 있어야 합니다.',
  },
  crush: {
    bin: 'crush',
    vendor: 'Charm',
    // 대화 전용 모드가 모든 권한 요청을 자동으로 승인한다. 막는 옵션이 없어 허용이 필요하다.
    args: ['run', '--quiet', '{prompt}'],
    readonly: 'none',
    model: ['-m', '{model}'],
    models: ['models'],
    install: { npm: '@charmland/crush' },
  },
  aug: {
    bin: 'auggie',
    vendor: 'Augment Code',
    args: ['--print', '--no-tools', '{prompt}'],
    readonly: 'flags',
    // 답 끝에 붙는 'Request ID' 줄을 떼어 낸다
    output: { text: (s) => s.replace(/\n?\s*Request ID:.*$/im, '') },
    model: ['--model', '{model}'],
    install: { npm: '@augmentcode/auggie@prerelease' },
  },
  cline: {
    bin: 'cline',
    vendor: 'Cline',
    // 질문을 주면 기본값이 '모두 허용'이라 plan 모드로 돌린다. plan 모드가 명령 실행까지 막는지는 문서에 없어 허용이 필요하게 둔다.
    args: ['--plan', '--json', '{prompt}'],
    readonly: 'none',
    output: { jsonl: (e) => (e.type === 'run_result' ? e.text : undefined) },
    model: ['-m', '{model}'],
    install: { npm: 'cline' },
  },
  'command-code': {
    bin: 'command-code',
    vendor: 'Command Code',
    args: ['-p', '--plan', '{prompt}'],
    readonly: 'flags',
    model: ['-m', '{model}'],
    install: { npm: 'command-code' },
  },
  continue: {
    bin: 'cn',
    vendor: 'Continue',
    args: ['-p', '--readonly', '--silent', '{prompt}'],
    readonly: 'flags',
    install: { npm: '@continuedev/cli' },
    note: '모델은 Continue 설정(assistant)을 따릅니다.',
  },
  cursor: {
    bin: 'cursor-agent',
    vendor: 'Cursor',
    // print 모드는 --force 없이도 파일을 쓸 수 있어 ask 모드가 꼭 필요하다
    args: ['-p', '--mode', 'ask', '--output-format', 'json', '--trust', '{prompt}'],
    readonly: 'flags',
    output: { json: result },
    model: ['--model', '{model}'],
  },
});

Object.assign(SPECS, {
  // ---- 리서치 4 ----
  droid: {
    bin: 'droid',
    vendor: 'Factory',
    // --auto를 주지 않으면 읽기 전용으로 돈다 (공식 문서)
    args: ['exec', '-o', 'text', '{prompt}'],
    readonly: 'flags',
    model: ['-m', '{model}'],
    install: { npm: 'droid' },
  },
  kimi: {
    bin: 'kimi',
    vendor: 'Moonshot AI',
    // 대화 전용 모드에서 도구를 묻지 않고 실행하고, 막는 옵션이 없다
    args: ['-p', '{prompt}'],
    readonly: 'none',
    model: ['-m', '{model}'],
    install: { npm: '@moonshot-ai/kimi-code' },
  },
  'mistral-vibe': {
    bin: 'vibe',
    vendor: 'Mistral AI',
    // 기본 에이전트가 파일 수정을 자동 승인해서 ask 에이전트로 바꾼다
    args: ['-p', '{prompt}', '--output', 'text', '--agent', 'ask', '--max-turns', '5'],
    readonly: 'flags',
    model: ['--model', '{model}'],
  },
  'qwen-code': {
    bin: 'qwen',
    vendor: 'Alibaba',
    args: ['-p', '{prompt}', '--output-format', 'text', '--approval-mode', 'plan'],
    readonly: 'flags',
    model: ['-m', '{model}'],
    install: { npm: '@qwen-code/qwen-code' },
  },
  rovo: {
    bin: 'acli',
    vendor: 'Atlassian',
    args: ['rovodev', 'run', '{prompt}'],
    readonly: 'none',
    note: 'Atlassian Rovo 라이선스가 필요합니다.',
  },
  hermes: {
    bin: 'hermes',
    vendor: 'Nous Research',
    // '위험한' 명령만 확인하고 일반 파일 쓰기는 막지 않는다
    args: ['-z', '{prompt}'],
    readonly: 'none',
    model: ['-m', '{model}'],
  },
  openclaw: {
    bin: 'openclaw',
    vendor: 'OpenClaw',
    // 명령 실행은 설정으로 막지만, 파일 쓰기 도구 이름은 문서에 없어 허용이 필요하게 둔다
    args: ['agent', 'exec', '--cwd', '{tmp}', '--json', '--config-override', JSON.stringify({ tools: { deny: ['exec'] } }), '{prompt}'],
    readonly: 'none',
    output: { json: (o) => o.final },
    model: ['--model', '{model}'],
    install: { npm: 'openclaw' },
  },
  copilot: {
    bin: 'copilot',
    vendor: 'GitHub',
    args: ['-p', '{prompt}', '-s', '--no-ask-user', '--deny-tool=shell', '--deny-tool=write'],
    readonly: 'flags',
    model: ['--model', '{model}'],
    images: ['--attachment', '{path}'],
    install: { npm: '@github/copilot' },
    // 다른 프로그램이 PATH에 '설치하라'는 안내만 띄우는 copilot 명령을 두는 경우가 있다. 진짜 CLI인지 버전으로 확인한다
    probe: { args: ['--version'], fake: /Copilot CLI was not found|in a terminal to install it/i },
  },
  grok: {
    bin: 'grok',
    vendor: 'xAI',
    args: ['-p', '{prompt}', '--output-format', 'plain', '--no-alt-screen', '--no-auto-update', '--permission-mode', 'dontAsk', '--deny', 'Bash', '--deny', 'Edit'],
    readonly: 'flags',
    model: ['-m', '{model}'],
    note: 'xAI 공식 Grok Build CLI 기준입니다. 같은 이름의 다른 grok 프로그램과 헷갈리지 않게 확인하세요.',
  },
  jcode: {
    bin: 'jcode',
    vendor: 'Jcode',
    // -p는 질문이 아니라 provider 옵션이다
    args: ['--quiet', '--no-update', '--tool-profile', 'none', '{extra}', 'run', '--json', '{prompt}'],
    readonly: 'flags',
    output: { json: (o) => o.text },
    model: ['-m', '{model}'],
  },
});
