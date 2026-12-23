// Windows 설치 파일(nsis) 만들기: x64·arm64를 따로 만들고 Azure Artifact Signing으로 서명한다. Mac에서 돌린다.
// 결과물: release/windows/Grusoop-<버전>-windows-<arch>.exe, latest.yml(앱 자동 업데이트용)
// 마지막에 배포 점검(check-release.mjs win)을 돌리고, 하나라도 걸리면 실패로 끝낸다.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: here, stdio: 'inherit', env: { ...process.env, GRUSOOP_WIN_SIGN: '1' } });
  if (r.status !== 0) fail(`${cmd} ${args.slice(0, 3).join(' ')} 실패`);
};

// 배포 점검(빌드 전): 새 기능 안내 버전, 새 기능 문구
run('node', ['scripts/check-release.mjs', 'pre']);
if (!process.argv.includes('--skip-prepare')) run('npm', ['run', 'prepare-app']);
run('npx', ['electron-builder', '--win', 'nsis', '--x64', '--arm64', '--publish', 'never', '-c.directories.output=release/windows']);
// 게시자·타임스탬프, 빠진 모듈, latest.yml을 확인한다
run('node', ['scripts/check-release.mjs', 'win']);
