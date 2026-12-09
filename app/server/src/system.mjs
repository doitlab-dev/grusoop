// 운영체제 창을 띄우는 일: 폴더 고르기, 터미널 열기.
// 브라우저로 쓸 때도 되도록 로컬 서버가 띄운다. 창은 이 PC의 화면에 뜬다.
import { spawn } from 'node:child_process';

const run = (bin, args) =>
  new Promise((resolve) => {
    const child = spawn(bin, args, { windowsHide: false });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => resolve({ code: -1, out, err: String(e) }));
    child.on('close', (code) => resolve({ code, out, err }));
  });

// 폴더 고르기 창. 고르면 경로, 취소하면 null
export async function pickFolder(prompt = '폴더를 고르세요') {
  if (process.platform === 'darwin') {
    // 지금 앞에 있는 앱(브라우저나 Grusoop 창) 위에 띄운다
    const script = `tell application (path to frontmost application as text) to POSIX path of (choose folder with prompt ${appleString(prompt)})`;
    const r = await run('osascript', ['-e', script]);
    if (r.code !== 0) {
      if (/-128|User canceled/i.test(r.err)) return null;
      throw new Error(`폴더 고르기 창을 열지 못했습니다: ${r.err.trim()}`);
    }
    return r.out.trim().replace(/\/$/, '') || null;
  }
  if (process.platform === 'win32') {
    const ps = [
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$d.Description = ${psString(prompt)}`,
      "if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }",
    ].join('; ');
    const r = await run('powershell', ['-NoProfile', '-STA', '-Command', ps]);
    if (r.code !== 0) throw new Error(`폴더 고르기 창을 열지 못했습니다: ${r.err.trim()}`);
    return r.out.trim() || null;
  }
  const r = await run('zenity', ['--file-selection', '--directory', `--title=${prompt}`]);
  if (r.code === 1) return null;
  if (r.code !== 0) throw new Error('이 운영체제에서는 폴더 고르기 창을 열 수 없습니다. 경로를 직접 정해 주세요.');
  return r.out.trim() || null;
}

// 터미널 앱을 열고 dir에서 명령(argv)을 실행한다. Mac은 터미널, Windows는 새 명령 프롬프트 창
// (Windows 11에서 기본 터미널을 Windows Terminal로 정해 두었으면 그 안에서 열린다)
export async function openTerminal(dir, argv) {
  if (process.platform === 'darwin') {
    const line = `cd ${shQuote(dir)} && ${argv.map(shQuote).join(' ')}`;
    const r = await run('osascript', ['-e', `tell application "Terminal"\nactivate\ndo script ${appleString(line)}\nend tell`]);
    if (r.code !== 0) throw new Error(`터미널을 열지 못했습니다: ${r.err.trim()}`);
    return;
  }
  if (process.platform === 'win32') {
    // detached면 새 콘솔 창이 생긴다. /s /k "…": 바깥 따옴표만 벗기고 안의 명령을 그대로 실행한다.
    // Node가 인자를 다시 따옴표로 감싸지 않도록 windowsVerbatimArguments로 넘긴다.
    const line = argv.map(cmdQuote).join(' ');
    const child = spawn('cmd.exe', ['/d', '/s', '/k', `"${line}"`], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: true });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', (e) => reject(new Error(`터미널을 열지 못했습니다: ${e.message}`)));
    });
    child.unref();
    return;
  }
  throw new Error('이 운영체제에서는 터미널 열기를 지원하지 않습니다.');
}

const shQuote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`);
const appleString = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const psString = (s) => `'${String(s).replace(/'/g, "''")}'`;
// cmd.exe는 따옴표 안에서도 줄바꿈으로 명령을 나누고 %VAR%를 펼친다. 그런 문자가 든 인자는 아예 거절한다.
const cmdQuote = (s) => {
  s = String(s);
  if (/[\x00-\x1f%"]/.test(s)) throw new Error('터미널 명령에 쓸 수 없는 문자가 있습니다.');
  return /^[\w@+=:,./\\-]+$/.test(s) ? s : `"${s}"`;
};
