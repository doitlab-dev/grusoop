import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detectAgents, installAgent, stopAllAgents, listModels, setAgentAllowed, startLogin, testAgent, usageSummary } from './agents.mjs';
import { busyChats, resumeAfterRestart as resumeChats, chatFile, chatFiles, chatInfo, checkFolder, forgetChat, loadChat, makeHandoffCopy, openAppTerminal, openChatFolder, openChatTerminal, renameChat, runHandoff, runningChats, send, setHandoffFolder, startChat, startDebateHandoff, startHandoff, stopChat, WORKSPACE_DEFAULT } from './chat.mjs';
import { pickFolder } from './system.mjs';
import { chatTerminal, getTerminal, killAllTerminals, killTerminal, resizeTerminal, streamTerminal, writeTerminal } from './terminal.mjs';
import { busyDebates, resumeAfterRestart as resumeDebates, continueDebate, debateContext, draftsFromDebate, forgetDebate, getDebate, interject, loadDebate, renameDebate, replaceSeat, requestStop, resumeDebate, runningDebates, startDebate } from './debate.mjs';
import { extractText, markdownToDocx, reviewItemsToDocx } from './files.mjs';
import { stream, streamNotices } from './hub.mjs';
import { busyIdeations, continueIdeation, forgetIdeation, ideationInfo, loadIdeation, renameIdeation, runningIdeations, sayIdeation, startIdeation, stopIdeation, wrapIdeation } from './ideation.mjs';
import { exportConfluence, exportJira, exportNotion, importFromUrl, integrationStatus, jiraIssueTypes, updateIntegrations } from './integrations.mjs';
import { busyReviews, resumeAfterRestart as resumeReviews, choose, discardCandidates, forgetReview, loadReview, refine, renameReview, resumeReview, retryReviewer, reviewInfo, revise, runningReviews, startReview, checkVersion, stopCheck } from './review.mjs';
import { deleteShareComment, forgetShare, setShare, shareComments, shareStatus } from './share.mjs';
import { createProject, deleteProject, forgetOrganize, getOrganize, listDecisions, renameProject, saveDecision, searchHistory, setRecordPinned, setRecordProject } from './organize.mjs';
import { closeStore, deleteHistory, getHistory, restartMarker, saveRestartMarker, getPersonas, getSettings, getTemplates, imagePath, listHistory, renameHistory, savePersonas, saveSettings, saveTemplates, getRoles, saveRoles, getPresets, savePresets } from './store.mjs';
import { cleanPresets, refineTopic } from './presets.mjs';

const app = express();

// 이 PC의 다른 웹사이트가 로컬 서버를 부르지 못하게, 다른 출처에서 온 요청은 막는다 (앱 화면과 개발용 Vite만 허용)
// 주소(Host)도 이 PC 이름만 받는다. 다른 사이트가 자기 주소를 127.0.0.1로 바꿔 부르는 공격(DNS rebinding)을 막는다.
app.use((req, res, next) => {
  const host = req.headers.host;
  if (host && !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) return res.status(403).json({ error: '허용되지 않은 요청입니다.' });
  next();
});
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return res.status(403).json({ error: '허용되지 않은 요청입니다.' });
  next();
});
app.use(express.json({ limit: '60mb' }));

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => res.status(400).json({ error: err.message }));

// AI 연결
app.get('/api/agents', wrap(async (_req, res) => res.json(await detectAgents())));
app.get('/api/agents/:id/models', wrap(async (req, res) => res.json(await listModels(req.params.id))));
app.post('/api/agents/:id/test', wrap(async (req, res) => res.json(await testAgent(req.params.id, req.body.model))));
app.post('/api/agents/:id/login', wrap(async (req, res) => res.json(startLogin(req.params.id))));
app.post('/api/agents/:id/install', wrap(async (req, res) => res.json(await installAgent(req.params.id))));
app.put('/api/agents/:id/allow', wrap(async (req, res) => {
  await setAgentAllowed(req.params.id, Boolean(req.body?.allowed));
  res.json({ ok: true });
}));
app.get('/api/usage', wrap(async (_req, res) => res.json(usageSummary())));

// 앱 설정 (처음 실행 안내, 메인 AI, CLI 채팅 작업 폴더 위치). workspaceDefault는 바꾸지 않았을 때의 위치
const withDefaults = (s) => ({ ...s, workspaceDefault: WORKSPACE_DEFAULT });
app.get('/api/settings', wrap(async (_req, res) => res.json(withDefaults(await getSettings()))));
app.put('/api/settings', wrap(async (req, res) => {
  const { onboarded, mainAgent, workspaceRoot, agentView, agentViews, terminalIdleMinutes, seenWhatsNew } = req.body ?? {};
  const view = (v) => (v === 'terminal' ? 'terminal' : 'chat');
  const patch = {};
  if (onboarded !== undefined) patch.onboarded = Boolean(onboarded);
  // 새 기능 안내를 본 버전 (그 버전 안내는 다시 띄우지 않는다)
  if (seenWhatsNew !== undefined) patch.seenWhatsNew = String(seenWhatsNew).slice(0, 20);
  if (mainAgent !== undefined) patch.mainAgent = mainAgent?.agentId ? { agentId: String(mainAgent.agentId), model: String(mainAgent.model ?? '') } : null;
  if (workspaceRoot !== undefined) patch.workspaceRoot = workspaceRoot ? await checkFolder(workspaceRoot) : null;
  if (agentView !== undefined) patch.agentView = view(agentView);
  if (terminalIdleMinutes !== undefined) {
    if (![0, 10, 30, 60, 120].includes(terminalIdleMinutes)) throw new Error('터미널 자동 종료 시간은 끄기, 10분, 30분, 1시간, 2시간 중에 고르세요.');
    patch.terminalIdleMinutes = terminalIdleMinutes;
  }
  if (agentViews !== undefined) patch.agentViews = Object.fromEntries(Object.entries(agentViews ?? {}).map(([id, v]) => [String(id), view(v)]));
  res.json(withDefaults(await saveSettings(patch)));
}));

// 이 PC의 폴더 고르기 창 (브라우저로 쓸 때도 서버가 띄운다)
app.post('/api/pick-folder', wrap(async (req, res) => res.json({ path: await pickFolder(req.body?.prompt) })));

// 끝남·고를 차례·실패를 화면에 알리는 통로
app.get('/api/notices', (req, res) => streamNotices(req, res));

// 첨부 이미지
app.get('/api/images/:sid/:file', (req, res) => {
  const file = imagePath(req.params.sid, req.params.file);
  if (!file || !existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});

// 업무 도구 연동 (Confluence, Jira, Notion)
app.get('/api/integrations', wrap(async (_req, res) => res.json(await integrationStatus())));
app.put('/api/integrations', wrap(async (req, res) => res.json(await updateIntegrations(req.body ?? {}))));
app.get('/api/integrations/jira/issuetypes', wrap(async (req, res) => res.json(await jiraIssueTypes(req.query.project))));
app.post('/api/import/url', wrap(async (req, res) => res.json(await importFromUrl(req.body?.url))));
app.post('/api/export/confluence', wrap(async (req, res) => res.json(await exportConfluence(req.body ?? {}))));
app.post('/api/export/notion', wrap(async (req, res) => res.json(await exportNotion(req.body ?? {}))));
app.post('/api/export/jira', wrap(async (req, res) => res.json(await exportJira(req.body ?? {}))));

// 관점(페르소나)
app.get('/api/personas', wrap(async (_req, res) => res.json(await getPersonas())));
app.get('/api/roles', wrap(async (_req, res) => res.json(await getRoles())));
app.put('/api/roles', wrap(async (req, res) => {
  if (!Array.isArray(req.body)) throw new Error('페르소나 목록이 올바르지 않습니다.');
  await saveRoles(req.body);
  res.json({ ok: true });
}));
app.put('/api/personas', wrap(async (req, res) => {
  await savePersonas(req.body);
  res.json({ ok: true });
}));

// 리뷰 요청 템플릿
app.get('/api/templates', wrap(async (_req, res) => res.json(await getTemplates())));
app.put('/api/templates', wrap(async (req, res) => {
  await saveTemplates(req.body);
  res.json({ ok: true });
}));

// AI 조합 프리셋
app.get('/api/presets', wrap(async (_req, res) => res.json(await getPresets())));
app.put('/api/presets', wrap(async (req, res) => {
  const list = cleanPresets(req.body);
  await savePresets(list);
  res.json(list);
}));

// 주제 다듬기: 시작 전에 AI가 짧은 질문 1~2개와 더 또렷한 주제를 제안한다
app.post('/api/refine-topic', wrap(async (req, res) => res.json(await refineTopic(req.body ?? {}))));

// 파일
app.post('/api/files/parse', wrap(async (req, res) => {
  const text = await extractText(req.body.name, Buffer.from(req.body.base64, 'base64'));
  res.json({ name: req.body.name, text });
}));
app.post('/api/export/review-docx', wrap(async (req, res) => {
  const buf = await reviewItemsToDocx(req.body);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(req.body.fileName ?? 'review.docx')}`);
  res.send(buf);
}));
app.post('/api/export/docx', wrap(async (req, res) => {
  const buf = await markdownToDocx(req.body.markdown ?? '');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(req.body.fileName ?? 'document.docx')}`);
  res.send(buf);
}));

// 토론
// AI 아이데이션
app.post('/api/ideations', wrap(async (req, res) => res.json({ id: (await startIdeation(req.body ?? {})).id })));
app.get('/api/ideations/:id', wrap(async (req, res) => {
  const s = await loadIdeation(req.params.id);
  if (!s) return res.status(404).json({ error: '아이데이션을 찾을 수 없습니다.' });
  res.json(ideationInfo(s));
}));
app.get('/api/ideations/:id/stream', async (req, res) => {
  const s = await loadIdeation(req.params.id).catch(() => null);
  if (!s) return res.status(404).end();
  stream(s, req, res);
});
// 사용자 말, 더 이어 가기, 멈추기, 정리해 줘
async function ideationOr404(req, res) {
  const s = await loadIdeation(req.params.id);
  if (!s) res.status(404).json({ error: '아이데이션을 찾을 수 없습니다.' });
  return s;
}
app.post('/api/ideations/:id/say', wrap(async (req, res) => {
  const s = await ideationOr404(req, res);
  if (!s) return;
  sayIdeation(s, req.body?.text);
  res.json({ ok: true });
}));
app.post('/api/ideations/:id/continue', wrap(async (req, res) => {
  const s = await ideationOr404(req, res);
  if (!s) return;
  continueIdeation(s);
  res.json({ ok: true });
}));
app.post('/api/ideations/:id/stop', wrap(async (req, res) => {
  const s = await ideationOr404(req, res);
  if (!s) return;
  stopIdeation(s);
  res.json({ ok: true });
}));
app.post('/api/ideations/:id/wrap', wrap(async (req, res) => {
  const s = await ideationOr404(req, res);
  if (!s) return;
  if (s.status === 'running') throw new Error('AI들이 이야기하는 중입니다. 멈춘 뒤에 정리해 주세요.');
  // 정리는 오래 걸리니 기다리지 않는다. 결과와 오류는 대화방 메시지로 간다.
  wrapIdeation(s).catch(() => {});
  res.json({ ok: true });
}));

app.post('/api/debates', wrap(async (req, res) => res.json({ id: (await startDebate(req.body)).id })));
app.get('/api/debates/:id/stream', async (req, res) => {
  const s = await loadDebate(req.params.id).catch(() => null);
  if (!s) return res.status(404).end();
  stream(s, req, res);
});
app.get('/api/debates/:id', wrap(async (req, res) => {
  const s = await loadDebate(req.params.id);
  if (!s) return res.status(404).json({ error: '토론을 찾을 수 없습니다.' });
  const { topic, participants, rounds, order, moderator, status, transcript, summary, createdAt, images = [], drafts = null, conclusions = [] } = s;
  res.json({ id: s.id, topic, participants, rounds, order, moderator, status, transcript, summary, createdAt, images, drafts, conclusions });
}));
app.post('/api/debates/:id/continue', wrap(async (req, res) => {
  const s = await loadDebate(req.params.id);
  if (!s) throw new Error('토론을 찾을 수 없습니다.');
  await continueDebate(s, req.body ?? {});
  res.json({ ok: true });
}));
// 진행 중인 토론에만 쓰는 요청 (끝났거나 없는 토론이면 404)
const liveDebate = (req, res) => {
  const s = getDebate(req.params.id);
  if (!s) res.status(404).json({ error: '진행 중인 토론을 찾을 수 없습니다.' });
  return s;
};
app.post('/api/debates/:id/interject', wrap(async (req, res) => {
  const s = liveDebate(req, res);
  if (!s) return;
  interject(s, req.body?.text, req.body?.to);
  res.json({ ok: true });
}));
app.post('/api/debates/:id/stop', wrap(async (req, res) => {
  const s = liveDebate(req, res);
  if (!s) return;
  requestStop(s);
  res.json({ ok: true });
}));
app.post('/api/debates/:id/drafts', wrap(async (req, res) => res.json(await draftsFromDebate(req.params.id, req.body?.writers))));
// 토론 이력과 결론을 새 CLI 채팅(또는 터미널)으로 넘긴다
app.post('/api/debates/:id/handoff', wrap(async (req, res) => {
  const ctx = await debateContext(req.params.id);
  res.json({ id: (await startDebateHandoff(ctx, req.body ?? {})).id });
}));
app.post('/api/debates/:id/seat', wrap(async (req, res) => {
  const s = getDebate(req.params.id);
  if (!s) throw new Error('토론을 찾을 수 없습니다.');
  replaceSeat(s, req.body?.key, req.body?.seat);
  res.json({ ok: true });
}));
app.post('/api/debates/:id/resume', wrap(async (req, res) => {
  const s = getDebate(req.params.id);
  if (!s) throw new Error('토론을 찾을 수 없습니다.');
  resumeDebate(s, { finish: Boolean(req.body?.finish) });
  res.json({ ok: true });
}));

// 리뷰
app.post('/api/reviews', wrap(async (req, res) => res.json({ id: (await startReview(req.body)).id })));
app.get('/api/reviews/:id/stream', async (req, res) => {
  const s = await loadReview(req.params.id).catch(() => null);
  if (!s) return res.status(404).end();
  stream(s, req, res);
});
app.get('/api/reviews/:id', wrap(async (req, res) => {
  const s = await loadReview(req.params.id);
  if (!s) return res.status(404).json({ error: '리뷰를 찾을 수 없습니다.' });
  res.json(reviewInfo(s));
}));

// 리뷰 진행 중 요청: 세션을 찾아 fn에 넘긴다
const onReview = (fn) =>
  wrap(async (req, res) => {
    const s = await loadReview(req.params.id);
    if (!s) throw new Error('리뷰를 찾을 수 없습니다.');
    await fn(s, req.body ?? {});
    res.json({ ok: true });
  });
app.post('/api/reviews/:id/resume', onReview((s) => resumeReview(s)));
app.post('/api/reviews/:id/revise', onReview((s, body) => revise(s, body)));
app.post('/api/reviews/:id/refine', onReview((s, body) => refine(s, body)));
app.post('/api/reviews/:id/choose', onReview((s, body) => choose(s, body)));
app.post('/api/reviews/:id/discard', onReview((s) => discardCandidates(s)));
app.post('/api/reviews/:id/retry', onReview((s, body) => retryReviewer(s, body.key, body.seat)));
// 수정본에 고른 의견이 반영됐는지 리뷰어에게 다시 확인받는다
app.post('/api/reviews/:id/check', onReview((s, body) => checkVersion(s, body.n)));
app.post('/api/reviews/:id/check/stop', onReview((s) => stopCheck(s)));
// 고른 의견을 새 CLI 채팅(또는 터미널)으로 넘긴다. 복사본은 채팅 화면에서 사용자가 확인한 뒤 만든다.
app.post('/api/reviews/:id/handoff', wrap(async (req, res) => {
  const s = await loadReview(req.params.id);
  if (!s) throw new Error('리뷰를 찾을 수 없습니다.');
  res.json({ id: (await startHandoff(s, req.body ?? {})).id });
}));

// AI 채팅
app.post('/api/chats', wrap(async (req, res) => {
  const { handoff, title, ...body } = req.body ?? {};
  res.json({ id: (await startChat(body)).id });
}));
app.get('/api/chats/:id/stream', async (req, res) => {
  const s = await loadChat(req.params.id).catch(() => null);
  if (!s) return res.status(404).end();
  stream(s, req, res);
});
app.get('/api/chats/:id', wrap(async (req, res) => {
  const s = await loadChat(req.params.id);
  if (!s) return res.status(404).json({ error: '채팅을 찾을 수 없습니다.' });
  res.json(chatInfo(s));
}));
app.post('/api/chats/:id/messages', wrap(async (req, res) => {
  const s = await loadChat(req.params.id);
  if (!s) throw new Error('채팅을 찾을 수 없습니다.');
  await send(s, req.body ?? {});
  res.json({ ok: true });
}));
// 채팅 요청: 채팅을 찾아 fn에 넘긴다
const onChat = (fn) =>
  wrap(async (req, res) => {
    const s = await loadChat(req.params.id);
    if (!s) throw new Error('채팅을 찾을 수 없습니다.');
    res.json((await fn(s, req)) ?? { ok: true });
  });
app.post('/api/chats/:id/stop', onChat((s) => stopChat(s)));
app.post('/api/chats/:id/handoff/folder', onChat((s, req) => setHandoffFolder(s, req.body?.folder)));
app.post('/api/chats/:id/handoff/copy', onChat((s) => makeHandoffCopy(s)));
app.post('/api/chats/:id/handoff/run', onChat((s, req) => runHandoff(s, req.body ?? {})));
app.get('/api/chats/:id/files', onChat((s) => chatFiles(s)));
app.get('/api/chats/:id/file', onChat((s, req) => chatFile(s, req.query.path)));
app.post('/api/chats/:id/open-folder', onChat((s) => openChatFolder(s)));
app.post('/api/chats/:id/terminal', onChat((s, req) => openChatTerminal(s, req.body?.seat?.agentId ? req.body.seat : undefined)));

// 앱 안 터미널: 채팅마다 하나. 출력은 SSE, 입력·크기는 POST
app.post('/api/chats/:id/term', onChat((s, req) => openAppTerminal(s, req.body?.seat?.agentId ? req.body.seat : undefined, req.body ?? {})));
app.get('/api/chats/:id/term', onChat((s) => {
  const t = chatTerminal(s.id);
  return { term: t ? { termId: t.id, command: t.command } : null };
}));
app.get('/api/terms/:tid/stream', (req, res) => {
  const t = (() => {
    try {
      return getTerminal(req.params.tid);
    } catch {
      return null;
    }
  })();
  if (!t) return res.status(404).end();
  streamTerminal(t, req, res);
});
app.post('/api/terms/:tid/input', wrap(async (req, res) => {
  writeTerminal(getTerminal(req.params.tid), req.body?.data);
  res.json({ ok: true });
}));
app.post('/api/terms/:tid/resize', wrap(async (req, res) => {
  resizeTerminal(getTerminal(req.params.tid), req.body?.cols, req.body?.rows);
  res.json({ ok: true });
}));
app.post('/api/terms/:tid/kill', wrap(async (req, res) => {
  killTerminal(req.params.tid);
  res.json({ ok: true });
}));

// 기록
app.get('/api/history', wrap(async (_req, res) => {
  // 이어서 토론 중인 기록은 저장본 대신 진행 중 표시로 보여 준다
  const running = [...runningDebates(), ...runningReviews(), ...runningChats(), ...runningIdeations()];
  const ids = new Set(running.map((h) => h.id));
  const saved = (await listHistory()).filter((h) => !ids.has(h.id));
  res.json([...running, ...saved].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}));
// 기록 본문 검색 (/api/history/:id보다 먼저 둔다)
app.get('/api/history/search', wrap(async (req, res) => res.json(await searchHistory(req.query.q, req.query.kind))));
// 프로젝트 묶음·상단 고정
app.get('/api/organize', wrap(async (_req, res) => res.json(await getOrganize())));
app.post('/api/projects', wrap(async (req, res) => res.json(await createProject(req.body?.name))));
app.patch('/api/projects/:pid', wrap(async (req, res) => res.json(await renameProject(req.params.pid, req.body?.name))));
app.delete('/api/projects/:pid', wrap(async (req, res) => res.json({ ok: await deleteProject(req.params.pid) })));
app.put('/api/history/:id/project', wrap(async (req, res) => res.json({ ok: await setRecordProject(req.params.id, req.body?.projectId ?? null) })));
app.put('/api/history/:id/pin', wrap(async (req, res) => res.json({ ok: await setRecordPinned(req.params.id, Boolean(req.body?.pinned)) })));
// 의사결정 로그
app.get('/api/decisions', wrap(async (_req, res) => res.json(await listDecisions())));
app.put('/api/decisions/:id', wrap(async (req, res) => res.json(await saveDecision(req.params.id, req.body ?? {}))));
app.patch('/api/history/:id', wrap(async (req, res) => {
  const title = String(req.body?.title ?? '').trim();
  if (!title) throw new Error('이름을 입력하세요.');
  const saved = await renameHistory(req.params.id, title);
  const live = renameDebate(req.params.id, title) || renameReview(req.params.id, title) || renameChat(req.params.id, title) || renameIdeation(req.params.id, title);
  if (!saved && !live) throw new Error('기록을 찾을 수 없습니다.');
  res.json({ ok: true });
}));
app.delete('/api/history/:id', wrap(async (req, res) => {
  forgetDebate(req.params.id);
  forgetReview(req.params.id);
  forgetChat(req.params.id);
  forgetIdeation(req.params.id);
  await deleteHistory(req.params.id);
  await forgetOrganize(req.params.id);
  await forgetShare(req.params.id);
  res.json({ ok: true });
}));
app.get('/api/history/:id', wrap(async (req, res) => {
  const r = await getHistory(req.params.id);
  if (!r) return res.status(404).json({ error: '기록이 없습니다.' });
  res.json(r);
}));

// 링크 공유 (나만 / 링크가 있는 모든 사용자)
app.get('/api/shares/:id', wrap(async (req, res) => res.json(await shareStatus(req.params.id))));
app.put('/api/shares/:id', wrap(async (req, res) => res.json(await setShare(req.params.id, req.body?.access, req.body?.snapshot))));
// 링크를 받은 사람이 남긴 의견 보기·지우기
app.get('/api/shares/:id/comments', wrap(async (req, res) => res.json(await shareComments(req.params.id))));
app.delete('/api/shares/:id/comments/:cid', wrap(async (req, res) => res.json(await deleteShareComment(req.params.id, req.params.cid))));

// 빌드된 화면 제공 (개발 중에는 Vite가 대신 띄운다)
const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
}

// 포트가 이미 쓰이고 있으면 실패로 끝난다 (앱은 다른 포트로 다시 시도한다)
export function startServer(port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      resumeAfterUpdate();
      resolve(server.address().port);
    });
    server.once('error', reject);
  });
}

/* 앱 업데이트 (데스크톱 앱이 부른다) */

// AI가 지금 일하고 있는 작업. 있으면 업데이트 팝업이 "끝나면 다시 시작"을 권한다.
export function activeWork() {
  return [...busyDebates().map((w) => ({ ...w, kind: 'debate' })), ...busyReviews().map((w) => ({ ...w, kind: 'review' })), ...busyChats().map((w) => ({ ...w, kind: 'chat' })), ...busyIdeations().map((w) => ({ ...w, kind: 'ideation' }))];
}

// 업데이트로 다시 시작하기 직전: 진행 중인 작업과 보던 화면·창 위치를 적어 둔다
export function prepareRestart({ hash = '', bounds = null } = {}) {
  return saveRestartMarker({ ids: activeWork().map((w) => w.id), hash, bounds });
}

// 다시 켜진 앱이 보던 화면과 창 위치를 되살릴 때 쓴다 (업데이트로 다시 켠 게 아니면 null)
export function restartInfo() {
  return restartMarker && { hash: restartMarker.hash ?? '', bounds: restartMarker.bounds ?? null };
}

let resumed = false;
function resumeAfterUpdate() {
  if (resumed || !restartMarker) return;
  resumed = true;
  resumeDebates();
  resumeReviews();
  resumeChats(restartMarker.ids).catch(() => {});
}

// 앱이 꺼질 때: 기록을 더 쓰지 않게 하고, 돌던 AI CLI와 터미널을 끝낸다
export function shutdown() {
  closeStore();
  stopAllAgents();
  killAllTerminals();
}

// node src/index.mjs 로 직접 실행했을 때
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = await startServer(Number(process.env.PORT ?? 8787));
  console.log(`Grusoop server: http://127.0.0.1:${port}`);
}
