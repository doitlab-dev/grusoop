// AI CLI 업데이트: 새 버전이 있으면 오른쪽 아래에 알리고, 설정 > AI 에이전트에서 방식(끔·알림·자동)을 고른다.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Token } from '@astryxdesign/core/Token';
import { ArrowPathIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { api, type CliUpdate, type CliUpdateMode, type CliUpdates } from '../api';
import { useApp } from '../state';
import { AgentIcon } from './AgentIcon';
import { ActionRow, SettingsCard, SettingsRow } from './SettingsDialog';

const POLL_MS = 60_000;
const DISMISSED = 'grusoop.cliUpdateDismissed'; // '나중에'를 누른 버전. 더 새 버전이 나오면 다시 알린다

interface CliState {
  data: CliUpdates | null;
  busy: Set<string>;
  errors: Record<string, string>;
  refresh: (force?: boolean) => Promise<void>;
  update: (ids: string[]) => Promise<void>;
}
const Ctx = createContext<CliState | null>(null);
const useCli = () => useContext(Ctx)!;

export function CliUpdatesProvider({ children }: { children: ReactNode }) {
  const { settings, refreshAgents, resetModels } = useApp();
  const [data, setData] = useState<CliUpdates | null>(null);
  const [busy, setBusy] = useState(new Set<string>());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mode = settings?.cliUpdates;

  const refresh = useCallback(async (force = false) => setData(await api.cliUpdates(force)), []);
  useEffect(() => {
    if (!mode) return;
    const load = () => void refresh().catch(() => {});
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [mode, refresh]);

  // CLI 버전이 바뀌면(자동 업데이트 포함) 새 CLI가 아는 모델 목록을 다시 받는다
  const versions = data?.items.map((x) => `${x.id}@${x.installed}`).join() ?? '';
  const lastVersions = useRef('');
  useEffect(() => {
    if (lastVersions.current && versions !== lastVersions.current) resetModels();
    if (versions) lastVersions.current = versions;
  }, [versions, resetModels]);

  const update = useCallback(
    async (ids: string[]) => {
      setErrors({});
      for (const id of ids) {
        setBusy((s) => new Set(s).add(id));
        const r = await api.updateCli(id).catch((e: Error) => ({ ok: false, error: e.message }));
        if (!r.ok) setErrors((x) => ({ ...x, [id]: r.error ?? '업데이트하지 못했습니다.' }));
        setBusy((s) => new Set([...s].filter((x) => x !== id)));
      }
      await Promise.allSettled([refresh(), refreshAgents()]);
    },
    [refresh, refreshAgents],
  );

  const value = useMemo(() => ({ data, busy, errors, refresh, update }), [data, busy, errors, refresh, update]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const keyOf = (items: CliUpdate[]) => items.map((x) => `${x.id}@${x.latest}`).join();

export function CliUpdateToast() {
  const { data, busy, errors, update } = useCli();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED) ?? '');
  const [ran, setRan] = useState<CliUpdate[] | null>(null); // 이 팝업에서 업데이트를 누른 것
  const waiting = (data?.items ?? []).filter((x) => x.available);
  const working = busy.size > 0;
  const failed = ran?.filter((x) => errors[x.id]) ?? [];

  // 다 끝났으면 잠깐 알리고 닫는다
  const done = Boolean(ran) && !working && !failed.length;
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setRan(null), 6000);
    return () => clearTimeout(t);
  }, [done]);

  const list = ran ?? waiting;
  if (!list.length || (!ran && (data?.mode !== 'notify' || dismissed === keyOf(waiting)))) return null;
  const close = () => {
    localStorage.setItem(DISMISSED, keyOf(list));
    setDismissed(keyOf(list));
    setRan(null);
  };
  const run = async (items: CliUpdate[]) => {
    setRan(items);
    await update(items.map((x) => x.id));
  };
  const names = list.map((x) => x.name).join(', ');
  const title = failed.length ? 'CLI를 업데이트하지 못했습니다' : done ? 'CLI를 업데이트했습니다' : working ? 'CLI 업데이트 중…' : 'AI CLI 새 버전이 나왔습니다';
  const body = failed.length
    ? failed.map((x) => errors[x.id]).join(' ')
    : done || working
      ? names
      : `${list.map((x) => `${x.name} ${x.installed} → ${x.latest}`).join(', ')}. 새 모델은 CLI를 업데이트해야 나올 수 있습니다.`;
  return (
    <div className={failed.length ? 'notice update error' : 'notice update'}>
      <div className="notice-body">
        <strong>{title}</strong>
        <span>{body}</span>
        {!working && !done && (
          <div className="update-actions">
            {!failed.length && <Button label="나중에" variant="ghost" size="sm" clickAction={close} />}
            <Button label={failed.length ? '다시 시도' : '업데이트'} variant={failed.length ? 'secondary' : 'primary'} size="sm" onClick={() => void run(failed.length ? failed : list)} />
          </div>
        )}
      </div>
      {!working && (
        <button type="button" className="notice-close" aria-label="CLI 업데이트 알림 닫기" onClick={close}>
          <XMarkIcon width={14} height={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function CliUpdateSettings() {
  const { settings, saveSettings } = useApp();
  const { data, busy, errors, refresh, update } = useCli();
  return (
    <SettingsCard title="CLI 업데이트">
      <SettingsRow
        title="에이전트 CLI 업데이트"
        icon={ArrowPathIcon}
        description="Claude Code·Codex·OpenCode의 새 버전을 확인합니다. 자동 업데이트는 AI가 일하지 않고 터미널도 닫혀 있을 때만 합니다."
        control={
          <SegmentedControl label="CLI 업데이트 방식" value={settings?.cliUpdates ?? 'notify'} onChange={(v) => void saveSettings({ cliUpdates: v as CliUpdateMode })} size="sm">
            <SegmentedControlItem value="off" label="끔" />
            <SegmentedControlItem value="notify" label="업데이트 알림" />
            <SegmentedControlItem value="auto" label="자동 업데이트" />
          </SegmentedControl>
        }
      />
      {data?.items.map((x) => {
        const error = errors[x.id] ?? x.error;
        return (
          <SettingsRow
            key={x.id}
            title={x.name}
            titleAccessory={x.available ? <Token label="새 버전" size="sm" color="orange" /> : undefined}
            icon={<AgentIcon id={x.id} name={x.name} size={20} />}
            description={
              <>
                {x.available ? `${x.installed} → ${x.latest}` : !x.latest ? x.installed : x.latest === x.installed ? `${x.installed} · 최신 버전입니다` : `${x.installed} · 이 설치 방식으로 받을 수 있는 최신 버전입니다`}
                {error && <span style={{ display: 'block', color: 'var(--color-text-danger, #B42318)' }}>{error}</span>}
              </>
            }
            control={x.available || busy.has(x.id) || x.updating ? <Button label="업데이트" variant="secondary" size="sm" isLoading={busy.has(x.id) || x.updating} onClick={() => void update([x.id])} /> : undefined}
          />
        );
      })}
      <ActionRow>
        <Button label="지금 확인" variant="ghost" size="sm" icon={<Icon icon={ArrowPathIcon} size="sm" />} clickAction={() => refresh(true)} />
      </ActionRow>
    </SettingsCard>
  );
}
