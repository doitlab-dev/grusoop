import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { Divider } from '@astryxdesign/core/Divider';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { ChatBubbleLeftRightIcon, ChatBubbleOvalLeftEllipsisIcon, DocumentTextIcon, LightBulbIcon } from '@heroicons/react/24/outline';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { useApp } from '../state';
import type { HistoryEntry } from '../api';

const KIND_LABEL = { debate: '토론', review: '리뷰', chat: '작업실', ideation: '함께 발굴하기' } as const;
const RESUME_DAYS = 7; // 정리 전 아이데이션은 최근 일주일 것만

// 하던 일 상태: 멈춘 것, 사용자 차례인 것, AI가 하고 있는 것
function resumeState(h: HistoryEntry) {
  if (h.interrupted) return { label: '중단됨', variant: 'warning' as const, action: '이어서 하기' };
  if (h.waiting) return { label: h.kind === 'review' ? '의견을 고를 차례' : '이야기 중', variant: 'accent' as const, action: '이어서 하기' };
  return { label: '진행 중', variant: 'success' as const, action: '열기' };
}

// 홈 '이어 하기': 진행 중·중단됨·사용자 차례인 작업을 최근 것부터 3개까지
function ResumeCards() {
  const { history, go } = useApp();
  const since = Date.now() - RESUME_DAYS * 86400000;
  const list = (history ?? [])
    .filter((h) => h.running || h.interrupted || (h.waiting && (h.kind !== 'ideation' || Date.parse(h.createdAt) > since)))
    .slice(0, 3);
  if (!list.length) return null;
  return (
    <VStack gap={3}>
      <Text color="secondary">이어 하기</Text>
      <Grid columns={{ minWidth: 260 }} gap={3}>
        {list.map((h) => {
          const st = resumeState(h);
          return (
            <Card key={h.id} padding={3}>
              <HStack gap={3} align="center">
                <VStack gap={0.5} width="100%" style={{ minWidth: 0 }}>
                  <Text weight="semibold" maxLines={1} hasTruncateTooltip>
                    {h.title}
                  </Text>
                  <HStack gap={2} align="center">
                    <StatusDot variant={st.variant} label={st.label} isPulsing={st.variant === 'success'} />
                    <Text type="supporting" color="secondary" maxLines={1}>
                      {KIND_LABEL[h.kind]} · {st.label}
                    </Text>
                  </HStack>
                </VStack>
                <div style={{ flexShrink: 0 }}>
                  <Button label={st.action} variant="secondary" size="sm" onClick={() => go(`${h.kind}/${h.id}`)} />
                </div>
              </HStack>
            </Card>
          );
        })}
      </Grid>
    </VStack>
  );
}

export function Home() {
  const { agents, go } = useApp();

  const connected = (agents ?? []).filter((a) => a.installed && a.runnable);

  return (
    <Shell title="홈">
      <VStack gap={8}>
        <VStack gap={2} hAlign="center">
          <Text as="h1" type="display-1" weight="bold" justify="center">
            무엇을 함께 논의할까요?
          </Text>
          <Text color="secondary" justify="center">
            아이디어를 발굴하고, 여러 AI와 토론하고, 문서를 검토받고, 작업실에서 바로 고치세요.
          </Text>
        </VStack>

        <ResumeCards />

        <Grid columns={{ minWidth: 320 }} gap={4}>
          <Card padding={4} className="home-card">
            <VStack gap={3} className="home-card-body">
              <LightBulbIcon width={24} height={24} aria-hidden="true" />
              <VStack gap={1}>
                <Text as="h2" weight="bold">
                  함께 발굴하기
                </Text>
                <Text type="supporting" color="secondary">
                  가벼운 것부터 무거운 것까지 뭐든 던져 보세요. AI들이 단톡방처럼 주고받다가 방향이 갈리면 물어봅니다. 마음에 든 아이디어는 토론으로 넘길 수 있어요.
                </Text>
              </VStack>
              <HStack gap={1.5} wrap="wrap" className="home-card-tags">
                <Token label="채팅" size="sm" />
                <Token label="가볍게" size="sm" />
              </HStack>
              <Button label="아이디어 이야기하기" variant="primary" width="100%" onClick={() => go('ideation')} />
            </VStack>
          </Card>
          <Card padding={4} className="home-card">
            <VStack gap={3} className="home-card-body">
              <ChatBubbleLeftRightIcon width={24} height={24} aria-hidden="true" />
              <VStack gap={1}>
                <Text as="h2" weight="bold">
                  함께 생각하기
                </Text>
                <Text type="supporting" color="secondary">
                  주제를 던지면 AI들이 라운드를 돌며 의견을 내고 서로 반박합니다. 마지막에 사회자 AI가 합의점과 쟁점을 정리합니다.
                </Text>
              </VStack>
              <HStack gap={1.5} wrap="wrap" className="home-card-tags">
                <Token label="참가자 2~6명" size="sm" />
                <Token label="라운드 선택" size="sm" />
                <Token label="관점·페르소나" size="sm" />
              </HStack>
              <Button label="토론 시작하기" variant="primary" width="100%" onClick={() => go('debate')} />
            </VStack>
          </Card>
          <Card padding={4} className="home-card">
            <VStack gap={3} className="home-card-body">
              <DocumentTextIcon width={24} height={24} aria-hidden="true" />
              <VStack gap={1}>
                <Text as="h2" weight="bold">
                  함께 검토하기
                </Text>
                <Text type="supporting" color="secondary">
                  기획서·정책·보고서 같은 문서를 올리면 리뷰어 AI들이 동시에 검토합니다. 반영할 의견을 고르면 원본은 그대로 두고 복사본을 원래 형식대로 고칩니다.
                </Text>
              </VStack>
              <HStack gap={1.5} wrap="wrap" className="home-card-tags">
                {['Word·PPT·Excel', 'PDF·한글·MD'].map((f) => (
                  <Token key={f} label={f} size="sm" />
                ))}
              </HStack>
              <Button label="문서 올리기" variant="primary" width="100%" onClick={() => go('review')} />
            </VStack>
          </Card>
          <Card padding={4} className="home-card">
            <VStack gap={3} className="home-card-body">
              <ChatBubbleOvalLeftEllipsisIcon width={24} height={24} aria-hidden="true" />
              <VStack gap={1}>
                <Text as="h2" weight="bold">
                  작업실
                </Text>
                <Text type="supporting" color="secondary">
                  이 PC의 Claude·Codex와 대화하며 작업 폴더의 문서를 직접 만들고 고칩니다. 채팅과 터미널을 오가도 대화가 이어집니다.
                </Text>
              </VStack>
              <HStack gap={1.5} wrap="wrap" className="home-card-tags">
                <Token label="채팅" size="sm" />
                <Token label="터미널" size="sm" />
              </HStack>
              <Button label="작업실 열기" variant="primary" width="100%" onClick={() => go('chat')} />
            </VStack>
          </Card>
        </Grid>

        <Divider />

        <VStack gap={3}>
          <HStack justify="between" align="center">
            <Text color="secondary">연결된 AI 에이전트</Text>
            <Button label="연결 관리" variant="ghost" size="sm" onClick={() => go('settings/agents')} />
          </HStack>
          <Grid columns={{ minWidth: 220 }} gap={3}>
            {connected.map((a) => (
              <Card key={a.id} padding={3}>
                <HStack gap={2} align="center">
                  <AgentIcon id={a.id} name={a.name} size={28} />
                  <VStack gap={0.5} width="100%" style={{ minWidth: 0 }}>
                    <Text weight="semibold" maxLines={1} hasTruncateTooltip>{a.name}</Text>
                    <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip>
                      {a.account}
                    </Text>
                  </VStack>
                  <StatusDot
                    variant={a.status === 'ready' ? 'success' : a.status === 'error' ? 'error' : 'neutral'}
                    label={a.status === 'ready' ? '사용 가능' : a.status === 'error' ? '오류' : '테스트 전'}
                    tooltip={a.status === 'ready' ? '사용 가능' : a.status === 'error' ? '연결 오류' : '연결 테스트 전'}
                  />
                </HStack>
              </Card>
            ))}
          </Grid>
          {agents && !connected.length && (
            <Text color="secondary">연결된 AI 에이전트가 없습니다. AI 에이전트 화면에서 설치하거나 로그인하세요.</Text>
          )}
        </VStack>
      </VStack>
    </Shell>
  );
}
