// 앱 업데이트: 새 버전이 나오면 오른쪽 아래 팝업으로 알리고, 누르면 받아서 다시 시작한다.
// 다시 시작해도 진행 중이던 토론·리뷰·채팅은 이어서 진행되고 보던 화면이 그대로 열린다 (app/desktop/updater.mjs).
// 브라우저로 열었거나 Store 설치본이면 아무것도 띄우지 않는다. 다른 알림과 같은 줄(NoticeStack)의 맨 아래에 뜬다.
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { desktop, type UpdateState } from '../desktop';

const bridge = desktop?.update ?? null;

export function useUpdate() {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let gone = false;
    bridge.state().then((s) => !gone && setState(s));
    const off = bridge.onChange((s) => setState(s));
    return () => {
      gone = true;
      off();
    };
  }, []);
  // 다 받아 두고 기다리는 동안 진행 중인 작업 수를 새로 센다
  useEffect(() => {
    if (!bridge || state?.phase !== 'ready') return;
    const t = setInterval(() => bridge.state().then(setState), 5000);
    return () => clearInterval(t);
  }, [state?.phase]);
  return state;
}

const KIND = { debate: '토론', review: '리뷰', chat: '채팅', ideation: '아이데이션' } as const;

export function UpdateToast() {
  const state = useUpdate();
  // 닫으면 이 버전은 앱을 다시 켤 때까지 다시 띄우지 않는다. 받아 둔 업데이트는 앱을 끌 때 설치된다.
  const [closedFor, setClosedFor] = useState<string | null>(null);
  if (!bridge || !state) return null;
  const { phase, version, percent, error, waiting, work } = state;
  if (!['available', 'downloading', 'ready', 'error'].includes(phase)) return null;
  if (closedFor && closedFor === `${phase}:${version}`) return null;
  const close = () => setClosedFor(`${phase}:${version}`);

  let title = '';
  let body = '';
  let actions: React.ReactNode = null;
  let bar = false;
  if (phase === 'available') {
    title = `새 버전 ${version}이 나왔습니다`;
    body = '받는 동안에도 계속 쓸 수 있습니다. 다 받으면 다시 시작할지 묻습니다.';
    actions = (
      <>
        <Button label="나중에" variant="ghost" size="sm" clickAction={close} />
        <Button
          label="업데이트"
          variant="primary"
          size="sm"
          clickAction={async () => {
            await bridge.download();
          }}
        />
      </>
    );
  } else if (phase === 'downloading') {
    title = `새 버전 ${version ?? ''} 받는 중`;
    body = '다 받으면 다시 시작할지 묻습니다.';
    bar = true;
  } else if (phase === 'ready' && waiting) {
    title = '작업이 끝나면 다시 시작합니다';
    body = work.length ? `남은 작업: ${work.map((w) => `${KIND[w.kind]} "${w.title}"`).join(', ')}` : '곧 다시 시작합니다.';
    actions = (
      <>
        <Button label="취소" variant="ghost" size="sm" clickAction={() => bridge.cancelWait()} />
        <Button
          label="지금 다시 시작"
          variant="secondary"
          size="sm"
          clickAction={async () => {
            await bridge.install('now');
          }}
        />
      </>
    );
  } else if (phase === 'ready' && work.length) {
    title = `새 버전 ${version} 준비 완료`;
    body = `AI가 일하는 중인 작업이 ${work.length}개 있습니다. 지금 다시 시작하면 답하던 AI의 차례만 다시 받고 이어서 진행합니다.`;
    actions = (
      <>
        <Button
          label="지금 다시 시작"
          variant="ghost"
          size="sm"
          clickAction={async () => {
            await bridge.install('now');
          }}
        />
        <Button
          label="끝나면 다시 시작"
          variant="primary"
          size="sm"
          clickAction={async () => {
            await bridge.install('idle');
          }}
        />
      </>
    );
  } else if (phase === 'ready') {
    title = `새 버전 ${version} 준비 완료`;
    body = '다시 시작하면 보던 화면이 그대로 열립니다. 나중에 누르면 앱을 끌 때 설치됩니다.';
    actions = (
      <>
        <Button label="나중에" variant="ghost" size="sm" clickAction={close} />
        <Button
          label="다시 시작"
          variant="primary"
          size="sm"
          clickAction={async () => {
            await bridge.install('now');
          }}
        />
      </>
    );
  } else {
    title = '업데이트하지 못했습니다';
    body = error ?? '잠시 뒤에 다시 시도하세요.';
    actions = (
      <Button
        label="다시 시도"
        variant="secondary"
        size="sm"
        clickAction={async () => {
          await (version ? bridge.download() : bridge.check());
        }}
      />
    );
  }

  return (
    <div className={phase === 'error' ? 'notice update error' : 'notice update'}>
      <div className="notice-body">
        <strong>{title}</strong>
        <span>{body}</span>
        {bar && <ProgressBar label="받은 양" isLabelHidden value={percent} hasValueLabel />}
        {actions && <div className="update-actions">{actions}</div>}
      </div>
      {phase !== 'downloading' && !waiting && (
        <button type="button" className="notice-close" aria-label="업데이트 알림 닫기" onClick={close}>
          <XMarkIcon width={14} height={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// 설정 > 앱: 지금 버전과 업데이트 확인. 앱 창이 아니면 null.
export function useUpdateCheck() {
  const state = useUpdate();
  const [checked, setChecked] = useState(false);
  if (!bridge || !state) return null;
  const { phase, current, version } = state;
  const text =
    phase === 'off'
      ? 'Microsoft Store 설치본은 Store가 업데이트합니다.'
      : phase === 'checking'
        ? '확인하는 중…'
        : phase === 'available' || phase === 'downloading'
          ? `새 버전 ${version}이 있습니다. 오른쪽 아래 알림에서 받으세요.`
          : phase === 'ready'
            ? `새 버전 ${version}을 받아 두었습니다. 다시 시작하면 설치됩니다.`
            : phase === 'error'
              ? (state.error ?? '확인하지 못했습니다.')
              : checked && phase === 'none'
                ? '최신 버전입니다.'
                : '새 버전이 나오면 오른쪽 아래에 알립니다.';
  const action =
    phase === 'off' ? null : (
      <Button
        label="업데이트 확인"
        variant="secondary"
        size="sm"
        isDisabled={phase === 'checking' || phase === 'downloading'}
        clickAction={async () => {
          await bridge.check();
          setChecked(true);
        }}
      />
    );
  return { current, text, action };
}
