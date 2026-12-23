// 결과를 업무 도구로 내보내기: Confluence·Notion 페이지, Jira 티켓. 파일 내보내기는 화면마다 extraItems로 붙인다.
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Selector } from '@astryxdesign/core/Selector';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { api, type IntegrationStatus, type JiraTicket } from '../api';
import { downloadPdf } from '../pdf';
import { useApp } from '../state';

type Target = 'confluence' | 'notion' | 'jira';

const NAMES: Record<Target, string> = { confluence: 'Confluence', notion: 'Notion', jira: 'Jira' };

// 마지막으로 쓴 상위 페이지·프로젝트를 기억한다
function remembered(key: string) {
  try {
    return localStorage.getItem(`grusoop.export.${key}`) ?? '';
  } catch {
    return '';
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(`grusoop.export.${key}`, value);
  } catch {
    // 저장이 막혀 있으면 다음에 다시 입력한다
  }
}

export function ExportMenu({
  title,
  markdown,
  jiraItems,
  jiraDescription = '',
  jiraSkip = [],
  onJiraCreated,
  extraItems = [],
}: {
  title: string;
  markdown: string;
  jiraItems?: string[];
  jiraDescription?: string;
  // 처음에 체크를 빼 둘 항목 번호 (이미 끝냈거나 티켓을 만든 할 일)
  jiraSkip?: number[];
  // 만든 티켓을 항목 번호별로 알려 준다 (체크리스트에 티켓 번호를 붙인다)
  onJiraCreated?: (byIndex: Record<string, JiraTicket>) => void;
  extraItems?: { label: string; onClick: () => void }[];
}) {
  const [target, setTarget] = useState<Target | null>(null);
  return (
    <>
      <DropdownMenu
        button={{ label: '내보내기', variant: 'secondary', size: 'sm' }}
        hasChevron
        items={[
          { label: 'PDF 파일', onClick: () => downloadPdf(title, markdown, `${title.slice(0, 60)}.pdf`).catch((e) => alert(e instanceof Error ? e.message : String(e))) },
          ...extraItems,
          { label: 'Confluence 페이지로', onClick: () => setTarget('confluence') },
          { label: 'Notion 페이지로', onClick: () => setTarget('notion') },
          ...(jiraItems?.length ? [{ label: '다음 할 일을 Jira 티켓으로', onClick: () => setTarget('jira') }] : []),
        ]}
      />
      {target && (
        <ExportDialog
          target={target}
          onClose={() => setTarget(null)}
          title={title}
          markdown={markdown}
          jiraItems={jiraItems ?? []}
          jiraDescription={jiraDescription}
          jiraSkip={jiraSkip}
          onJiraCreated={onJiraCreated}
        />
      )}
    </>
  );
}

function ExportDialog({
  target,
  onClose,
  title: initialTitle,
  markdown,
  jiraItems,
  jiraDescription,
  jiraSkip,
  onJiraCreated,
}: {
  target: Target;
  onClose: () => void;
  title: string;
  markdown: string;
  jiraItems: string[];
  jiraDescription: string;
  jiraSkip: number[];
  onJiraCreated?: (byIndex: Record<string, JiraTicket>) => void;
}) {
  const { go } = useApp();
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [parentUrl, setParentUrl] = useState(() => remembered(target));
  const [title, setTitle] = useState(initialTitle);
  const [project, setProject] = useState(() => remembered('jira-project'));
  const projectRef = useRef(project);
  const [types, setTypes] = useState<{ id: string; name: string }[]>([]);
  const [typeId, setTypeId] = useState('');
  const [picked, setPicked] = useState(() => new Set(jiraItems.map((_, i) => i).filter((i) => !jiraSkip.includes(i))));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ label: string; url: string }[] | null>(null);

  useEffect(() => {
    api.integrations().then(setStatus).catch(() => setStatus({ atlassian: null, notion: null }));
  }, []);

  const configured = status && (target === 'notion' ? status.notion : status.atlassian);

  // 지난번에 쓴 프로젝트가 있으면 이슈 유형까지 바로 불러온다
  const ready = target === 'jira' && Boolean(configured);
  useEffect(() => {
    if (ready && project.trim()) loadTypes();
    // 창을 열었을 때 한 번만 (프로젝트 키를 입력하는 동안에는 버튼으로 불러온다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  async function loadTypes() {
    setError(null);
    const key = project.trim();
    try {
      const list = await api.jiraIssueTypes(key);
      // 불러오는 사이에 프로젝트 키를 바꿨으면 버린다
      if (key !== projectRef.current.trim()) return;
      setTypes(list);
      const last = remembered(`jira-type.${key}`);
      setTypeId((list.find((t) => t.id === last) ?? list.find((t) => /task|작업/i.test(t.name)) ?? list[0])?.id ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // 이슈 유형은 프로젝트마다 다르므로 키를 바꾸면 다시 불러오게 비운다
  function changeProject(v: string) {
    projectRef.current = v.toUpperCase();
    setProject(projectRef.current);
    setTypes([]);
    setTypeId('');
  }

  async function submit() {
    setError(null);
    try {
      if (target === 'jira') {
        // 서버는 빈 항목을 건너뛰므로 여기서도 빼야 만든 티켓이 제 번호에 붙는다
        const order = jiraItems.map((_, i) => i).filter((i) => picked.has(i) && String(jiraItems[i] ?? '').trim());
        const r = await api.exportJira({
          projectKey: project,
          issueTypeId: typeId,
          items: order.map((i) => jiraItems[i]),
          description: jiraDescription,
        });
        remember('jira-project', project.trim());
        remember(`jira-type.${project.trim()}`, typeId);
        // 서버는 보낸 순서대로 만든다
        onJiraCreated?.(Object.fromEntries(r.created.map((c, k) => [String(order[k]), { key: c.key, url: c.url }])));
        setDone(r.created.map((c) => ({ label: `${c.key} ${c.summary}`, url: c.url })));
        // 일부만 만들어졌으면 만든 것은 연결해 두고 나머지는 알린다
        if (r.error) setError(r.error);
      } else {
        const r = await (target === 'notion' ? api.exportNotion : api.exportConfluence)({ parentUrl, title, markdown });
        remember(target, parentUrl);
        setDone([{ label: title, url: r.url }]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520}>
      <DialogHeader title={target === 'jira' ? 'Jira 티켓 만들기' : `${NAMES[target]} 페이지로 내보내기`} onOpenChange={(open) => !open && onClose()} />
      <VStack gap={4} paddingBlockStart={2}>
        {status && !configured ? (
          <Banner
            status="info"
            title={`${NAMES[target]} 연동이 아직 설정되지 않았습니다`}
            description="설정 > 업무 도구 연동에서 토큰을 넣으면 바로 내보낼 수 있습니다."
            endContent={
              <Button
                label="설정하러 가기"
                variant="secondary"
                size="sm"
                onClick={() => {
                  onClose();
                  go('settings/integrations');
                }}
              />
            }
          />
        ) : done ? (
          <VStack gap={2}>
            <Banner status="success" title={target === 'jira' ? `티켓 ${done.length}개를 만들었습니다` : '페이지를 만들었습니다'} />
            {done.map((d) => (
              <HStack key={d.url} gap={2} align="center">
                <Text maxLines={1} style={{ flex: '1 1 auto', minWidth: 0 }}>
                  {d.label}
                </Text>
                <Button label="열기" variant="secondary" size="sm" onClick={() => window.open(d.url, '_blank', 'noopener')} />
              </HStack>
            ))}
          </VStack>
        ) : target === 'jira' ? (
          <>
            <HStack gap={2} align="end">
              <TextInput label="Jira 프로젝트 키" value={project} onChange={changeProject} onEnter={loadTypes} placeholder="예: PLAN" width="100%" />
              <Button label="이슈 유형 불러오기" variant="secondary" clickAction={loadTypes} isDisabled={!project.trim()} />
            </HStack>
            {types.length > 0 && <Selector label="이슈 유형" value={typeId} onChange={setTypeId} options={types.map((t) => ({ value: t.id, label: t.name }))} />}
            <VStack gap={1.5}>
              <Text color="secondary">만들 티켓 · 항목마다 하나씩</Text>
              {jiraItems.map((item, i) => (
                <CheckboxInput
                  key={i}
                  label={item}
                  value={picked.has(i)}
                  onChange={(on) =>
                    setPicked((s) => {
                      const n = new Set(s);
                      if (on) n.add(i);
                      else n.delete(i);
                      return n;
                    })
                  }
                />
              ))}
            </VStack>
          </>
        ) : (
          <>
            <TextInput
              label={`상위 ${NAMES[target]} 페이지 링크`}
              description="이 페이지 아래에 새 페이지로 만듭니다"
              value={parentUrl}
              onChange={setParentUrl}
              placeholder={target === 'notion' ? 'https://app.notion.com/p/…' : 'https://팀이름.atlassian.net/wiki/spaces/…/pages/…'}
              width="100%"
            />
            <TextInput label="새 페이지 제목" value={title} onChange={setTitle} width="100%" />
          </>
        )}
        {error && <Banner status="error" title="내보내지 못했습니다" description={error} />}
        {configured && !done && (
          <HStack justify="end" gap={2}>
            <Button label="취소" variant="secondary" onClick={onClose} />
            <Button
              label={target === 'jira' ? `티켓 ${picked.size}개 만들기` : '페이지 만들기'}
              variant="primary"
              clickAction={submit}
              isDisabled={target === 'jira' ? !typeId || !picked.size : !parentUrl.trim() || !title.trim()}
            />
          </HStack>
        )}
      </VStack>
    </Dialog>
  );
}
