import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, utimes, access, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';
import { FileStore, MemoryStore } from '../src/storage/task-store.mjs';
import { TaskService } from '../src/domain/task-service.mjs';

const make = (options = {}) => new TaskService(new MemoryStore(), options);
const plan = (s, tasks) => s.create('main', { title: '知识库升级', goal: '实现导入与检索', tasks });
const task = (title, extra = {}) => ({ title, ...extra });
const finish = (s, sid, t, summary = '实际结果已保存') => s.settle(sid, t.id, t.attempt.id, t.version, { status: 'completed', summary });

test('持久计划跨轮保持，不能被第二次规划覆盖', async () => {
  const s = make(); await plan(s, [task('分析'), task('实现')]); const initial = s.view('main');
  for (let i = 0; i < 20; i++) assert.deepEqual(s.view('main'), initial);
  await assert.rejects(plan(s, [task('覆盖')]), { code: 'exists' }); assert.deepEqual(s.view('main'), initial);
});
test('低复杂度行内、高复杂度独立事项按需委派', async () => {
  const s = make(); await plan(s, [task('轻量'), task('复杂', { complexity: 'high', independent: true })]);
  const tasks = Object.values(s.view('main').plan.tasks); assert.equal(tasks[0].mode, 'inline'); assert.equal(tasks[1].mode, 'delegate');
});
test('ID 稳定：修改标题不生成重复节点；不影响兄弟事项', async () => {
  const s = make(); await plan(s, [task('旧名'), task('兄弟')]); const sibling = s.view('main').plan.tasks['T-002'];
  const updated = await s.update('main', 'T-001', { title: '新名' }, 1); assert.equal(updated.id, 'T-001'); assert.equal(updated.version, 2); assert.deepEqual(s.view('main').plan.tasks['T-002'], sibling);
});
test('当前任务增补和主会话按 ID / 名称指定增补保留归属', async () => {
  const s = make(); await plan(s, [task('当前'), task('目标')]); await s.start('main', 'T-001');
  const [a] = await s.add('main', [task('默认子项')]); const [b] = await s.add('main', [task('指定子项')], 'T-002'); const [c] = await s.add('main', [task('名称子项')], '目标');
  assert.equal(a.parentId, 'T-001'); assert.equal(b.parentId, 'T-002'); assert.equal(c.parentId, 'T-002');
});
test('歧义名称、未知父任务和循环不静默改挂，事务回滚', async () => {
  const s = make(); await plan(s, [task('重复'), task('重复')]); const before = s.view('main');
  await assert.rejects(s.add('main', [task('错误')], '重复'), { code: 'ambiguous' });
  await assert.rejects(s.add('main', [task('错误')], 'T-999'), { code: 'not-found' });
  await assert.rejects(s.update('main', 'T-001', { parentId: 'T-001' }, 1), { code: 'cycle' }); assert.deepEqual(s.view('main'), before);
});
test('依赖图验证与执行顺序，取消不作为依赖完成', async () => {
  const s = make(); await assert.rejects(plan(s, [task('a', { ref: 'a', dependsOn: ['b'] }), task('b', { ref: 'b', dependsOn: ['a'] })]), { code: 'cycle' });
  await plan(s, [task('a', { ref: 'a' }), task('b', { dependsOn: ['a'] })]); await assert.rejects(s.start('main', 'T-002'), { code: 'dependency' });
  await s.cancel('main', 'T-001', 1); await assert.rejects(s.start('main', 'T-002'), { code: 'dependency' });
});
test('修改要求拦截旧版本和旧执行结果', async () => {
  const s = make(); await plan(s, [task('实现')]); const old = await s.start('main', 'T-001'); await s.update('main', 'T-001', { instructions: '新增 PDF 支持' }, 1);
  await assert.rejects(finish(s, 'main', old), { code: 'stale' }); const next = await s.start('main', 'T-001'); assert.notEqual(old.attempt.id, next.attempt.id); await finish(s, 'main', next); assert.equal(s.view('main').plan.tasks['T-001'].status, 'completed');
});
test('完成即勾选，无父审批；通知事件幂等', async () => {
  const s = make(); await plan(s, [task('实现')]); const t = await s.start('main', 'T-001'); await finish(s, 'main', t); await finish(s, 'main', t);
  assert.equal(s.view('main').plan.tasks[t.id].status, 'completed'); assert.equal(s.store.read().outbox.length, 1); assert.equal(s.store.read().outbox[0].targetSessionId, 'main');
});
test('增补已完成任务重新打开祖先，保留历史报告', async () => {
  const s = make(); await plan(s, [task('父项', { ref: 'p' }), task('子项', { parentId: 'p' })]); const parent = await s.start('main', 'T-001'); const t = await s.start('main', 'T-002'); await finish(s, 'main', t); await finish(s, 'main', parent);
  await s.add('main', [task('增补')], 'T-002'); const p = s.view('main').plan; assert.equal(p.tasks['T-001'].status, 'pending'); assert.equal(p.tasks['T-002'].status, 'pending'); assert.ok(p.tasks['T-001'].report); assert.equal(p.tasks['T-002'].version, 2);
});
test('未完成下级阻止父任务提前完成，失败与暂停不显示完成', async () => {
  const s = make(); await plan(s, [task('父项', { ref: 'p' }), task('子项', { parentId: 'p' })]); const t = await s.start('main', 'T-001'); await assert.rejects(finish(s, 'main', t), { code: 'children' }); assert.equal(s.view('main').plan.tasks[t.id].status, 'running');
});
test('取消整棵子树，保留历史并拦截迟到结果', async () => {
  const s = make(); await plan(s, [task('父', { ref: 'p' }), task('子', { parentId: 'p' })]); await s.start('main', 'T-001'); const t = await s.start('main', 'T-002'); await s.cancel('main', 'T-001', 1); await assert.rejects(finish(s, 'main', t), { code: 'stale' }); assert.equal(Object.values(s.view('main').plan.tasks).filter(t => t.status === 'cancelled').length, 2);
});
test('子会话只能改自己的子树，不能修改兄弟或主任务', async () => {
  const s = make(); const p = await plan(s, [task('委派', { mode: 'delegate' }), task('兄弟')]); const t = await s.start('main', 'T-001'); await s.bind(p.id, t.id, t.attempt.id, 'child');
  const [added] = await s.add('child', [task('孙事项')]); assert.equal(added.parentId, t.id);
  await assert.rejects(s.update('child', 'T-002', { title: '越权' }, 1), { code: 'forbidden' });
});
test('多次并发增补不会丢任务，版本冲突明确拒绝', async () => {
  const s = make(); await plan(s, [task('主项')]); await Promise.all(Array.from({ length: 12 }, (_, n) => s.add('main', [task(`子项 ${n}`)], 'T-001'))); assert.equal(Object.keys(s.view('main').plan.tasks).length, 13);
  await assert.rejects(s.add('main', [task('过期')], 'T-001', 1), { code: 'stale' });
});

test('文件账本冷恢复保留 ID 与通知；不重复自动启动中断执行', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/store-'));
  let store = await new FileStore(dir).init(); let s = new TaskService(store); await plan(s, [task('完成'), task('中断')]); const t = await s.start('main', 'T-001'); await finish(s, 'main', t); await s.start('main', 'T-002'); await store.close();
  store = await new FileStore(dir).init(); s = new TaskService(store); await s.recover(); assert.equal(s.view('main').plan.tasks['T-001'].status, 'completed'); assert.equal(s.view('main').plan.tasks['T-002'].status, 'paused'); assert.equal(store.read().outbox.length, 1); await store.close();
});
test('损坏状态不清空，第二个写入者被拒绝', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/corrupt-')); const store = await new FileStore(dir).init(); await assert.rejects(new FileStore(dir).init(), /active writer/); await store.close();
  await writeFile(join(dir, 'taskflow.json'), '{bad'); await assert.rejects(new FileStore(dir).init(), /preserved/); assert.equal(await readFile(join(dir, 'taskflow.json'), 'utf8'), '{bad');
});

test('达到深度上限立即转行内，不创建无法执行的排队项', async () => {
  const s = make({ maxDepth: 0 }); await plan(s, [task('复杂事项', { mode: 'delegate' })]);
  const t = await s.start('main', 'T-001'); assert.equal(t.mode, 'inline'); assert.equal(t.status, 'running'); assert.equal(t.executionSessionId, 'main');
});

test('行内任务可以完成自己的简单下级，完成后焦点返回父任务', async () => {
  const s = make(); await plan(s, [task('本层集成')]); await s.start('main', 'T-001'); const [child] = await s.add('main', [task('简单检查')]);
  const t = await s.start('main', child.id); await finish(s, 'main', t); assert.equal(s.view('main').currentTaskId, 'T-001');
  await finish(s, 'main', s.view('main').plan.tasks['T-001']);
});

test('同级排序保持稳定 ID、版本和执行状态，拒绝过期排序', async () => {
  const s = make(); await plan(s, [task('一'), task('二')]); const before = s.view('main').plan;
  await s.reorder('main', 'T-002', -1, before.version); const p = s.view('main').plan;
  assert.deepEqual(Object.keys(p.tasks), ['T-002', 'T-001']); assert.deepEqual(p.tasks['T-002'], before.tasks['T-002']);
  await assert.rejects(s.reorder('main', 'T-001', -1, before.version), { code: 'stale' });
});

test('不能在委派父任务尚未执行时将孙任务偷挂到主会话', async () => {
  const s = make(); await plan(s, [task('父', { ref: 'p', mode: 'delegate' }), task('孙', { parentId: 'p', mode: 'delegate' })]);
  await assert.rejects(s.start('main', 'T-002'), { code: 'owner' }); assert.equal(s.view('main').plan.tasks['T-002'].status, 'pending');
});

test('旧计划中的高复杂度独立事项在启动时委派，深度上限仍行内执行', async () => {
  const s = make(); await plan(s, [task('复杂', { complexity: 'high', independent: true, mode: 'inline' })]);
  assert.equal(s.view('main').plan.tasks['T-001'].mode, 'delegate');
  await s.store.transaction(state => { state.plans[state.sessions.main].tasks['T-001'].mode = 'inline'; });
  assert.equal((await s.start('main', 'T-001')).mode, 'delegate');
  const capped = make({ maxDepth: 0 }); await plan(capped, [task('复杂', { complexity: 'high', independent: true })]);
  const result = await capped.start('main', 'T-001'); assert.equal(result.mode, 'inline'); assert.match(result.executionReason, /深度上限/);
});

const deadPid = () => { const { pid } = spawnSync(process.execPath, ['-e', '']); return pid; };
test('残留写锁只由一个竞争者接管，不会出现两个写入者', async () => {
  await mkdir('.local/tests', { recursive: true });
  for (let round = 0; round < 10; round++) {
    const dir = await mkdtemp(join(process.cwd(), '.local/tests/stale-')); await writeFile(join(dir, 'writer.lock'), String(deadPid()));
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => new FileStore(dir).init()));
    const winners = results.filter(r => r.status === 'fulfilled');
    assert.equal(winners.length, 1, `round ${round}: ${winners.length} writers`);
    for (const r of results) if (r.status === 'rejected') assert.ok(r.reason.code === 'EEXIST' || /active writer|lock is invalid/.test(r.reason.message), r.reason.message);
    assert.equal(JSON.parse(await readFile(join(dir, 'writer.lock'), 'utf8')).pid, process.pid);
    await winners[0].value.close();
  }
});
test('崩溃遗留的接管标记过期后被清理，随后可以恢复写入', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/breaker-'));
  await writeFile(join(dir, 'writer.lock'), String(deadPid())); await writeFile(join(dir, 'writer.lock.break'), '');
  await assert.rejects(new FileStore(dir).init(), { code: 'EEXIST' });
  const old = new Date(Date.now() - 60000); await utimes(join(dir, 'writer.lock.break'), old, old);
  await assert.rejects(new FileStore(dir).init(), { code: 'EEXIST' });
  await assert.rejects(access(join(dir, 'writer.lock.break')));
  const store = await new FileStore(dir).init(); await store.close();
});
test('过期和已确认的通知被清理，账本不随重复完成无限增长', async () => {
  const s = make(); await plan(s, [task('实现')]);
  for (let round = 1; round <= 5; round++) {
    const t = await s.start('main', 'T-001'); await finish(s, 'main', t);
    await s.update('main', 'T-001', { instructions: `第 ${round} 次修改` }, s.view('main').plan.tasks['T-001'].version);
  }
  const t = await s.start('main', 'T-001'); await finish(s, 'main', t);
  const { outbox } = s.store.read(); assert.equal(outbox.length, 1); assert.equal(outbox[0].report.attemptId, t.attempt.id);
});

const lockDir = async (content, ageMs = 0) => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/lease-'));
  await writeFile(join(dir, 'writer.lock'), content);
  if (ageMs) { const at = new Date(Date.now() - ageMs); await utimes(join(dir, 'writer.lock'), at, at); }
  return dir;
};
test('PID 被复用：存活进程的锁在租约内被尊重，超过租约后可接管', async () => {
  const live = JSON.stringify({ pid: process.pid, host: hostname(), token: 'x' });
  await assert.rejects(new FileStore(await lockDir(live)).init(), /active writer/);
  const store = await new FileStore(await lockDir(live, 60000)).init(); await store.close();
});
test('兼容 0.1.0 的纯 PID 锁；其他主机的锁只按租约判断', async () => {
  await assert.rejects(new FileStore(await lockDir(String(process.pid))).init(), /active writer/);
  let store = await new FileStore(await lockDir(String(deadPid()))).init(); await store.close();
  store = await new FileStore(await lockDir(String(process.pid), 60000)).init(); await store.close();
  const remote = JSON.stringify({ pid: deadPid(), host: `${hostname()}-other`, token: 'x' });
  await assert.rejects(new FileStore(await lockDir(remote)).init(), /active writer/);
  store = await new FileStore(await lockDir(remote, 60000)).init(); await store.close();
});
test('空锁在租约内视为正在写入，超过租约后视为崩溃遗留；无法解析的锁仍拒绝', async () => {
  await assert.rejects(new FileStore(await lockDir('')).init(), /lock is invalid/);
  const store = await new FileStore(await lockDir('', 60000)).init(); await store.close();
  await assert.rejects(new FileStore(await lockDir('garbage', 60000)).init(), /lock is invalid/);
});
test('TASKFLOW_MAX_CONCURRENT 覆盖默认并发，非法值回落，显式选项优先', () => {
  process.env.TASKFLOW_MAX_CONCURRENT = '3';
  try {
    assert.equal(make().options.maxConcurrent, 3);
    assert.equal(make({ maxConcurrent: 5 }).options.maxConcurrent, 5);
    for (const bad of ['3abc', '3.5', '0', '-2', 'Infinity', '']) {
      process.env.TASKFLOW_MAX_CONCURRENT = bad;
      assert.equal(make().options.maxConcurrent, 2, `malformed ${JSON.stringify(bad)} falls back`);
    }
  } finally { delete process.env.TASKFLOW_MAX_CONCURRENT; }
});
test('持锁期间心跳刷新租约，被接管后关闭不删除新写入者的锁', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/beat-'));
  const store = await new FileStore(dir, { leaseMs: 200 }).init(); await sleep(500);
  assert.ok(Date.now() - (await stat(join(dir, 'writer.lock'))).mtimeMs < 200);
  await assert.rejects(new FileStore(dir, { leaseMs: 200 }).init(), /active writer/);
  const other = JSON.stringify({ pid: process.pid, host: hostname(), token: 'other' }); await writeFile(join(dir, 'writer.lock'), other);
  await store.close(); assert.equal(await readFile(join(dir, 'writer.lock'), 'utf8'), other);
});
