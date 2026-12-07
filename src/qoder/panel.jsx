import { VERSION } from './version.mjs';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { MarkdownPreview } from './markdown-preview.jsx';
import './panel.css';
import { t } from './i18n.mjs';

const app = new App({ name: 'Taskflow', version: VERSION }, {}, { autoResize: false });
const labels = Object.fromEntries(['pending', 'queued', 'running', 'awaiting_children', 'completed', 'blocked', 'failed', 'paused', 'cancelled'].map(status => [status, t('status.' + status)]));
const unpack = result => {
  if (result.isError) throw new Error(result.content?.find(c => c.type === 'text')?.text || t('ui.error.readFailed'));
  return result.structuredContent ?? JSON.parse(result.content.find(c => c.type === 'text').text);
};
const Checklist = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 1.5 1.5L7 4.5M10 6h11M3 12h4m3 0h11M3 18h4m3 0h11"/></svg>;

function Panel() {
  const [view, setView] = useState(null), [selected, select] = useState(null);
  const [collapsed, collapse] = useState(new Set()), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const binding = useRef(null), generation = useRef(0), pending = useRef(false), live = useRef(false), ready = useRef(false), identity = useRef(null);
  const receive = useCallback(next => {
    const key = next.plan?.id ?? next.sessionId ?? null;
    if (identity.current !== key) { identity.current = key; select(null); collapse(new Set()); }
    setView(next); setError('');
  }, []);
  const refresh = useCallback(async () => {
    if (!ready.current || !live.current || pending.current) return;
    const token = ++generation.current;
    pending.current = true; setBusy(true);
    try {
      // A thread entrypoint keeps empty arguments so every poll follows the host's
      // current conversation. Only explicit model tool input pins a result card.
      const next = unpack(await app.callServerTool({ name: 'taskflow_panel', arguments: binding.current || {} }));
      if (live.current && token === generation.current) receive(next);
    } catch (e) { if (live.current && token === generation.current) { setView(null); setError(e.message); } }
    finally { if (live.current && token === generation.current) { pending.current = false; setBusy(false); } }
  }, [receive]);
  useEffect(() => {
    live.current = true;
    const invalidate = () => { generation.current++; pending.current = false; setBusy(false); };
    app.onteardown = async () => { live.current = false; ready.current = false; generation.current++; pending.current = false; setConnected(false); return {}; };
    app.ontoolinput = ({ arguments: args }) => {
      invalidate();
      binding.current = args?.sessionId && args?.projectPath ? { sessionId: args.sessionId, projectPath: args.projectPath } : null;
      identity.current = null; setView(null); select(null); collapse(new Set()); setError('');
      void refresh();
    };
    app.ontoolresult = result => {
      if (!live.current) return;
      invalidate();
      try { receive(unpack(result)); } catch (e) { setView(null); setError(e.message); }
    };
    const theme = context => {
      if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
      // Host context notifications can contain only size/display-mode changes.
      // Preserve the last theme when that partial update omits it.
      document.documentElement.dataset.theme = context.theme || document.documentElement.dataset.theme || 'light';
    };
    app.onhostcontextchanged = theme;
    app.connect().then(() => {
      if (!live.current) return;
      ready.current = true; setConnected(true);
      const context = app.getHostContext(); theme(context || {});
      if (context?.displayMode === 'inline') app.setupSizeChangedNotifications();
      void refresh();
    }).catch(e => { if (live.current) setError(e.message); });
    const visible = () => { if (!document.hidden) void refresh(); };
    const timer = setInterval(visible, 3000);
    document.addEventListener('visibilitychange', visible);
    return () => { live.current = false; ready.current = false; generation.current++; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [receive, refresh]);
  const plan = view?.plan, tasks = Object.values(plan?.tasks || {});
  const task = plan?.tasks[selected] || tasks.find(t => t.status === 'running') || tasks.find(t => t.status !== 'cancelled') || tasks[0];
  const roots = tasks.filter(t => !t.parentId), activeRoots = roots.filter(t => t.status !== 'cancelled');
  const completed = activeRoots.filter(t => t.status === 'completed').length;
  const counts = tasks.reduce((all, t) => { all[t.status] = (all[t.status] || 0) + 1; return all; }, {});
  const decisions = Object.values(plan?.decisions || {}), openDecisions = decisions.filter(d => d.status === 'pending' && plan.tasks[d.taskId]?.attempt?.id === d.attemptId && plan.tasks[d.taskId]?.version === d.version);
  const decisionLabel = d => d.status === 'answered' ? t('decision.answered') : openDecisions.includes(d) ? t('decision.pending') : t('decision.expired');
  const toggle = id => collapse(previous => { const next = new Set(previous); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const row = (node, depth = 0) => {
    const children = tasks.filter(c => c.parentId === node.id), expanded = !collapsed.has(node.id);
    return <React.Fragment key={node.id}><div className={`task-row ${task?.id === node.id ? 'selected' : ''}`} role="treeitem" aria-level={depth + 1} aria-expanded={children.length ? expanded : undefined} aria-selected={task?.id === node.id} style={{ paddingLeft: 4 + depth * 16 }}>
      <button className="arrow" aria-label={`${expanded ? t('ui.toggle.collapse') : t('ui.toggle.expand')} ${node.id}`} disabled={!children.length} onClick={() => toggle(node.id)}>{children.length ? expanded ? '⌄' : '›' : ''}</button>
      <button className="task-label" onClick={() => select(node.id)}><span className={`task-state ${node.status}`} aria-hidden="true">{node.status === 'completed' ? '✓' : node.status === 'failed' || node.status === 'blocked' ? '!' : ''}</span><span className="task-text"><span className="title">{node.title}</span><span className="task-id">{node.id}</span></span><span className={`status ${node.status}`}>{labels[node.status]}</span></button>
    </div>{expanded && children.map(c => row(c, depth + 1))}</React.Fragment>;
  };
  return <main><header><h1><Checklist/>{t('ui.title')}</h1><button className="refresh" aria-label={t('ui.refresh')} title={t('ui.refreshTitle')} disabled={!connected || busy} onClick={refresh}><svg className={busy ? 'spinning' : ''} viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1"/></svg></button></header>
    {error ? <p role="alert" className="error">{error} <button onClick={refresh}>{t('ui.retry')}</button></p> : !view ? <p className="empty" role="status">{t('ui.loading')}</p> : !plan ? <section className="empty"><Checklist/><h2>{view.contextRequired ? t('ui.context.openInSession') : t('ui.context.noTasks')}</h2><p>{view.contextRequired ? t('ui.context.openHint') : t('ui.context.planHint')}</p></section> : <><section className="plan"><div className="plan-heading"><h2>{plan.title}</h2><span>{completed}<span className="muted">{t('plan.completedMuted', { total: activeRoots.length })}</span></span></div><p>{plan.goal}</p><progress aria-label={t('plan.progress')} max={activeRoots.length || 1} value={completed}/><div className="counts"><span>{t('plan.taskCount', { count: tasks.length })}</span>{['running', 'pending', 'queued', 'blocked', 'failed'].filter(s => counts[s]).map(s => <span key={s}>{labels[s]} {counts[s]}</span>)}{!!openDecisions.length && <span className="decision-pending">{t('plan.decisionPending', { count: openDecisions.length })}</span>}</div></section>
      <div className="layout"><section className="tree" role="tree" aria-label={t('tree.label')}>{roots.map(t => row(t))}</section>
      {task && <section className="detail" aria-label={t('detail.label')}><div className="detail-heading"><span className="eyebrow">{t('detail.eyebrow', { id: task.id })}</span><span className={`status ${task.status}`}>{labels[task.status]}</span></div><h2>{task.title}</h2><p className="detail-meta">{task.mode === 'delegate' ? t('detail.modeDelegate') : t('detail.modeSelf')} · {t('detail.version', { version: task.version })}</p>
        {task.instructions && <><h3>{t('section.instructions')}</h3><MarkdownPreview text={task.instructions}/></>}{task.criteria && <><h3>{t('section.criteria')}</h3><MarkdownPreview text={task.criteria}/></>}
        {!!task.dependsOn?.length && <p className="detail-meta">{t('deps.prefix', { list: task.dependsOn.join(t('deps.separator')) })}</p>}
        {task.decomposition && <><h3>{t('section.decomposition')}</h3><p>{task.decomposition.reason}</p></>}
        {decisions.filter(d => d.taskId === task.id).map(d => <section className="decision" key={d.id}><h3>{t('decision.title', { id: d.id, status: decisionLabel(d) })} <time>{d.askedAt}</time></h3><MarkdownPreview text={d.question}/>{!!d.options?.length && <ol>{d.options.map((o, i) => <li key={i}>{o}</li>)}</ol>}{d.recommendation && <p className="detail-meta">{t('decision.recommendation', { text: d.recommendation })}</p>}{d.answer && <><h3>{t('decision.answer')}</h3><MarkdownPreview text={d.answer}/></>}</section>)}
        {(task.history || []).filter(r => r.kind === 'qoder-progress').map((r, index) => <section className="record" key={index}><h3>{t('section.records')} <time>{r.at}</time></h3><MarkdownPreview text={r.summary}/></section>)}
        {task.report && <section className="result"><h3>{t('section.result')}</h3><MarkdownPreview text={task.report.summary}/></section>}
        <details><summary>{t('section.history', { count: task.history?.length || 0 })}</summary>{(task.history || []).filter(r => r.kind !== 'qoder-progress').map((r, index) => <section key={index}><p className="detail-meta">{t('history.entry', { kind: r.kind || labels[r.status], at: r.at })}</p>{r.summary && <MarkdownPreview text={r.summary}/>}</section>)}</details>
      </section>}</div></>}
  </main>;
}
createRoot(document.getElementById('root')).render(<Panel/>);
