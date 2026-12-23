// Windows 파일 서명 (electron-builder가 exe마다 부른다). Azure Artifact Signing으로 서명하고 타임스탬프를 붙인다.
// - 개인 키는 Azure에만 있다. 여기서는 서명 전용 앱(doitlab-code-signing)으로 로그인해 서명을 요청한다.
// - 비밀값: 환경변수 AZURE_CLIENT_SECRET, 없으면 Mac 키체인의 doitlab-code-signing. 출력하거나 저장소에 넣지 않는다.
// - jsign으로 서명하므로 Mac에서도 된다 (brew install jsign).
// GRUSOOP_WIN_SIGN=1일 때만 서명한다 (npm run dist:win이 켠다). Store 패키지는 Store가 서명한다.
const { execFileSync, spawnSync } = require('node:child_process');
const { existsSync, rmSync } = require('node:fs');

const TENANT = '6aafc694-b6d1-44fa-b55b-1d29c2a5afe6';
const CLIENT = 'f479a2cb-fcbb-4791-a70f-6c3ffa48c176';
const KEYSTORE = 'krc.codesigning.azure.net';
const PROFILE = 'doitlab-signing/doitlab-public';
// 인증서가 3일짜리라 타임스탬프가 없으면 며칠 뒤 서명이 무효가 된다
const TIMESTAMP = 'http://timestamp.acs.microsoft.com';

function secret() {
  if (process.env.AZURE_CLIENT_SECRET) return process.env.AZURE_CLIENT_SECRET;
  if (process.platform === 'darwin') {
    try {
      return execFileSync('/usr/bin/security', ['find-generic-password', '-s', 'doitlab-code-signing', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      // 아래에서 안내한다
    }
  }
  throw new Error('서명 비밀값이 없습니다. 키체인의 doitlab-code-signing이나 환경변수 AZURE_CLIENT_SECRET을 확인하세요.');
}

let cached = null; // { token, until } 토큰은 1시간짜리라 빌드 한 번에 하나면 된다
async function accessToken() {
  if (cached && cached.until > Date.now()) return cached.token;
  const res = await fetch(`https://login.microsoftonline.com/${process.env.AZURE_TENANT_ID || TENANT}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: process.env.AZURE_CLIENT_ID || CLIENT, client_secret: secret(), grant_type: 'client_credentials', scope: 'https://codesigning.azure.net/.default' }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Azure 로그인에 실패했습니다: ${body.error_description?.split('\n')[0] ?? res.status}`);
  cached = { token: body.access_token, until: Date.now() + (body.expires_in - 300) * 1000 };
  return cached.token;
}

// 이미 서명된 남의 파일(Microsoft의 OpenConsole.exe 등)은 그 서명을 그대로 둔다
function alreadySigned(file) {
  const sig = `${file}.sig`;
  rmSync(sig, { force: true });
  spawnSync('jsign', ['extract', '--format', 'DER', file], { stdio: 'ignore' });
  const signed = existsSync(sig);
  rmSync(sig, { force: true });
  return signed;
}

exports.default = async function sign({ path: file }) {
  if (process.env.GRUSOOP_WIN_SIGN !== '1' || alreadySigned(file)) return;
  const token = await accessToken();
  // 토큰은 명령줄에 보이지 않게 환경변수로 넘긴다
  const args = ['--storetype', 'TRUSTEDSIGNING', '--keystore', KEYSTORE, '--storepass', 'env:GRUSOOP_SIGN_TOKEN', '--alias', PROFILE, '--alg', 'SHA-256', '--tsaurl', TIMESTAMP, '--tsmode', 'RFC3161', file];
  for (let attempt = 1; ; attempt++) {
    const r = spawnSync('jsign', args, { env: { ...process.env, GRUSOOP_SIGN_TOKEN: token }, encoding: 'utf8' });
    if (r.status === 0) return;
    const why = `${r.error?.message ?? ''}${r.stdout ?? ''}${r.stderr ?? ''}`.replaceAll(token, '***').trim().slice(-600);
    if (r.error?.code === 'ENOENT') throw new Error('jsign이 없습니다. brew install jsign으로 설치하세요.');
    if (attempt >= 3) throw new Error(`서명하지 못했습니다 (${file}): ${why}`);
  }
};
