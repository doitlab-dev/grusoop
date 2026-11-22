import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { Divider } from '@astryxdesign/core/Divider';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { ChatBubbleLeftRightIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { useApp } from '../state';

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
            여러 AI에게 아이디어를 토론시키거나, 문서를 리뷰받으세요.
          </Text>
        </VStack>

        <Grid columns={{ minWidth: 280 }} gap={4}>
          <Card padding={4}>
            <VStack gap={3}>
              <ChatBubbleLeftRightIcon width={24} height={24} aria-hidden="true" />
              <VStack gap={1}>
                <Text as="h2" weight="bold">
                  아이디어 토론
                </Text>
                <Text type="supporting" color="secondary">
                  주제를 던지면 AI들이 라운드를 돌며 의견을 내고 서로 반박합니다. 마지막에 사회자 AI가 합의점과 쟁점을 정리합니다.
                </Text>
              </VStack>
              <HStack gap={1.5} wrap="wrap">
                <Token label="참가자 2~6명" size="sm" />
                <Token label="라운드 선택" size="sm" />
                <Token label="관점 지정" size="sm" />
              </HStack>
              <Button label="토론 시작하기" variant="primary" width="100%" onClick={() => go('debate')} />
            </VStack>
          </Card>
          <Card padding={4}>
            <VStack gap={3}>
              <DocumentTextIcon width={24} height={24} aria-hidden="true" />
              <VStack gap={1}>
                <Text as="h2" weight="bold">
                  문서 리뷰
                </Text>
                <Text type="supporting" color="secondary">
                  기획서·정책·보고서 같은 문서를 올리면 리뷰어 AI들이 동시에 검토합니다. 반영할 의견을 고르면 지정한 AI가 문서를 고쳐줍니다.
                </Text>
              </VStack>
              <HStack gap={1.5} wrap="wrap">
                {['DOCX', 'PDF', 'PPTX', 'XLSX', 'HWPX', 'MD'].map((f) => (
                  <Token key={f} label={f} size="sm" />
                ))}
              </HStack>
              <Button label="문서 올리기" variant="primary" width="100%" onClick={() => go('review')} />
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
