// 처음 실행 안내: 쓸 수 있는 AI가 없으면 설치·로그인을 돕고, 메인 AI를 고르게 한다.
// 안내를 마치지 않았거나 쓸 수 있는 AI가 하나도 없으면 앱을 켤 때마다 뜬다. '나중에'는 이번 실행에서만 닫는다.
import { useId, useState } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Banner } from '@astryxdesign/core/Banner';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { useApp, usableAgents } from '../state';
import { ActionRow, AgentRow, InstallRow, MainAgentPicker, SettingsCard } from './SettingsDialog';

// 앱이 바로 설치할 수 있고 개인 계정으로 쓰기 쉬운 AI. OpenCode는 계정 없이 무료 모델로 쓸 수 있다.
const RECOMMENDED = ['opencode', 'claude', 'codex', 'copilot'];

export function Onboarding({ onClose }: { onClose: () => void }) {
  const { agents, settings, refreshAgents, saveSettings, go } = useApp();
  const titleId = useId();
  const [step, setStep] = useState<'agents' | 'main'>('agents');
  const usable = usableAgents(agents);
  const installed = (agents ?? []).filter((a) => a.installed);
  const recommended = RECOMMENDED.map((id) => agents?.find((a) => a.id === id)).filter((a) => a && !a.installed);

  // 2단계에서 고른 메인 AI. '시작하기'를 눌러야 저장한다 ('나중에'로 닫으면 저장하지 않는다)
  const [picked, setPicked] = useState<{ agentId: string; model: string } | null>(null);

  async function finish() {
    // 고르지 않았으면 전에 정한 메인 AI, 그것도 없으면 보이던 첫 AI(모델은 그 AI의 첫 모델)로 정한다
    const saved = settings?.mainAgent && usable.some((a) => a.id === settings.mainAgent?.agentId) ? settings.mainAgent : null;
    const mainAgent = picked ?? saved ?? { agentId: usable[0].id, model: '' };
    await saveSettings({ onboarded: true, mainAgent });
    onClose();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => !open && onClose()}
      purpose="form"
      width={640}
      maxHeight="min(760px, calc(100dvh - 2rem))"
      padding={0}
      aria-labelledby={titleId}
    >
      {/* 내용이 길면 가운데만 스크롤하고 아래 버튼 줄은 늘 보이게 한다 */}
      <div className="onboarding">
        <div className="onboarding-body">
          <VStack gap={5}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                {step === 'agents' ? '1 / 2' : '2 / 2'}
              </Text>
              <Heading level={3} id={titleId}>
                {step === 'agents' ? 'Grusoop에서 쓸 AI를 준비하세요' : '메인 AI를 고르세요'}
              </Heading>
              <Text color="secondary">
                {step === 'agents'
                  ? 'Grusoop은 이 PC에 설치된 AI(CLI)로 토론·리뷰·채팅을 합니다. 하나 이상 설치하고 로그인한 뒤 연결 테스트를 해 보세요.'
                  : '메인 AI는 새 토론의 사회자와 첫 참가자, 리뷰어, 새 채팅의 AI로 먼저 정해집니다. 화면마다 바꿀 수 있고, 설정 > AI 에이전트에서 다시 고를 수 있습니다.'}
              </Text>
            </VStack>

            {step === 'agents' ? (
              !agents ? (
                <HStack gap={2} align="center">
                  <Spinner size="sm" />
                  <Text color="secondary">이 PC에서 AI를 찾는 중…</Text>
                </HStack>
              ) : (
                <VStack gap={4}>
                  {installed.length > 0 && (
                    <SettingsCard title={`이 PC에서 찾은 AI · ${installed.length}개`}>
                      {installed.map((a) => (
                        <AgentRow key={a.id} agent={a} />
                      ))}
                    </SettingsCard>
                  )}
                  {recommended.length > 0 && (
                    <SettingsCard title={installed.length ? '더 설치할 만한 AI' : '이 AI 중 하나로 시작해 보세요'}>
                      {recommended.map((a) => a && <InstallRow key={a.id} agent={a} />)}
                      <ActionRow>
                        <Button label="다른 AI 보기" variant="ghost" size="sm" onClick={() => go('settings/install')} />
                      </ActionRow>
                    </SettingsCard>
                  )}
                  {!usable.length && (
                    <Banner
                      status="info"
                      title="아직 쓸 수 있는 AI가 없습니다"
                      description="설치한 뒤 '로그인 필요'가 보이면 '로그인'을 누르세요. 브라우저에서 로그인하면 바로 쓸 수 있습니다."
                    />
                  )}
                </VStack>
              )
            ) : (
              <MainAgentPicker onPicked={setPicked} />
            )}
          </VStack>
        </div>

        <div className="onboarding-footer">
          <HStack gap={2} align="center" wrap="wrap">
            {step === 'agents' ? (
              <>
                <Button label="다시 찾기" variant="ghost" icon={<Icon icon={ArrowPathIcon} size="sm" />} clickAction={refreshAgents} />
                <span style={{ flexGrow: 1 }} />
                <Button label="나중에" variant="ghost" onClick={onClose} />
                <Button label="다음" variant="primary" onClick={() => setStep('main')} isDisabled={!usable.length} />
              </>
            ) : (
              <>
                <Button label="이전" variant="ghost" onClick={() => setStep('agents')} />
                <span style={{ flexGrow: 1 }} />
                <Button label="시작하기" variant="primary" clickAction={finish} />
              </>
            )}
          </HStack>
        </div>
      </div>
    </Dialog>
  );
}
