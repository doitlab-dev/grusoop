// Mac 배포용 dmg 만들기: Developer ID로 서명하고 Apple 공증(Notarization)을 받는다.
// 필요한 것 (README의 "Mac 서명·공증" 참고)
//   1) 키체인에 "Developer ID Application: …" 인증서
//   2) 공증용 자격 증명 하나
//      - 키체인 프로필 (권장): xcrun notarytool store-credentials grusoop-notary … → 기본으로 이 이름을 쓴다
//      - 또는 APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID
//      - 또는 APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER
// 서명 없이 시험용으로만 만들려면 npm run dist:mac:unsigned
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

const identities = execSync('security find-identity -v -p codesigning', { encoding: 'utf8' });
if (!/Developer ID Application:/.test(identities)) {
  fail('키체인에 "Developer ID Application" 인증서가 없습니다. Apple Developer 사이트에서 받아 설치하세요.\n  (시험용 dmg는 npm run dist:mac:unsigned)');
}

const env = { ...process.env };
const has = (...keys) => keys.every((k) => env[k]);
if (!has('APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID') && !has('APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER')) {
  env.APPLE_KEYCHAIN_PROFILE ??= 'grusoop-notary';
  const check = spawnSync('xcrun', ['notarytool', 'history', '--keychain-profile', env.APPLE_KEYCHAIN_PROFILE], { encoding: 'utf8' });
  if (check.status !== 0) {
    fail(`공증용 키체인 프로필 "${env.APPLE_KEYCHAIN_PROFILE}"을 쓸 수 없습니다. 먼저 저장하세요:\n  xcrun notarytool store-credentials ${env.APPLE_KEYCHAIN_PROFILE} --apple-id <Apple ID> --team-id <팀 ID> --password <앱 암호>`);
  }
}

// 셸을 거치지 않고 인자 배열로 넘긴다 (암호에 $·"·` 같은 글자가 있어도 깨지지 않게)
const run = (bin, args) => {
  const r = spawnSync(bin, args, { cwd: here, stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
// 배포 점검(빌드 전): 새 기능 안내 버전, Store 새 기능 문구
run('node', ['scripts/check-release.mjs', 'pre']);
run('npm', ['run', 'prepare-app']);
run('npx', ['electron-builder', '--mac', '--arm64', '--x64', '--publish', 'never', '-c.directories.output=release/mac']);

// electron-builder는 안의 앱만 서명·공증한다. 홈페이지에서 받는 dmg 파일도 서명하고 공증 표시를 붙인다.
const identity = identities.match(/"(Developer ID Application: [^"]+)"/)[1];
const version = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8')).version;
const auth = env.APPLE_KEYCHAIN_PROFILE
  ? ['--keychain-profile', env.APPLE_KEYCHAIN_PROFILE]
  : env.APPLE_API_KEY
    ? ['--key', env.APPLE_API_KEY, '--key-id', env.APPLE_API_KEY_ID, '--issuer', env.APPLE_API_ISSUER]
    : ['--apple-id', env.APPLE_ID, '--password', env.APPLE_APP_SPECIFIC_PASSWORD, '--team-id', env.APPLE_TEAM_ID];
for (const arch of ['arm64', 'x64']) {
  const dmg = `release/mac/Grusoop-${version}-mac-${arch}.dmg`;
  run('codesign', ['--force', '--timestamp', '--sign', identity, dmg]);
  run('xcrun', ['notarytool', 'submit', dmg, ...auth, '--wait']);
  run('xcrun', ['stapler', 'staple', dmg]);
  run('spctl', ['-a', '-vv', '-t', 'open', '--context', 'context:primary-signature', dmg]);
}

// 배포 점검(빌드 뒤): 앱 패키지에 모듈이 다 있는지, 실제로 켜지는지
run('node', ['scripts/check-release.mjs', 'post']);
