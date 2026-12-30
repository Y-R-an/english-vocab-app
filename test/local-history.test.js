import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTitle, listHistory, saveHistory, getHistory, branchHistory, deleteHistory } from '../public/local-history.js';
import { saveSelectDraft, loadSelectDraft, syncDraftHistory } from '../public/flow.js';

test('本地历史标题取正文第一句前 9 个词', () => {
  assert.equal(
    deriveTitle({ source: 'Everyone knows what makes a good story. Our hero starts their journey.' }),
    'Everyone knows what makes a good story.'
  );
  assert.equal(deriveTitle({ source: 'A short one.' }), 'A short one.');
  assert.equal(deriveTitle({ words: [{ base: 'resilience' }] }), 'resilience');
  assert.equal(deriveTitle({}), '未命名清单');
});

test('本地历史标题压平换行，超长句截断', () => {
  const title = deriveTitle({ source: 'one two three\nfour five six seven eight nine ten eleven.' });
  assert.equal(title, 'one two three four five six seven eight nine…');
});

function storage(t, name) {
  const old = Object.getOwnPropertyDescriptor(globalThis, name);
  const data = new Map();
  const area = {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
  Object.defineProperty(globalThis, name, { configurable: true, value: area });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, name, old);
    else delete globalThis[name];
  });
  return area;
}

test('普通保存更新当前版本，分支独立编辑和删除', t => {
  storage(t, 'localStorage');
  const payload = { source: 'A book.', words: [{ base: 'book' }] };
  const first = saveHistory({ title: '第一课', payload });
  const changed = saveHistory({ id: first.id, title: '第二课', payload });
  assert.equal(changed.created_at, first.created_at);
  assert.equal(listHistory().length, 1);
  const copy = branchHistory(first.id);
  assert.notEqual(copy.id, first.id);
  assert.equal(getHistory(copy.id).payload.historyId, copy.id);
  saveHistory({ id: copy.id, title: '修改分支', payload: { ...payload, words: [] } });
  assert.equal(getHistory(copy.id).branchOf, first.id);
  assert.equal(getHistory(first.id).title, '第二课');
  assert.deepEqual(getHistory(first.id).counts, [1, 0, 0]);
  assert.ok(deleteHistory(first.id));
  assert.equal(getHistory(first.id), null);
  assert.equal(listHistory()[0].title, '修改分支');
  assert.notEqual(saveHistory({ id: first.id, payload }).id, first.id);
});

test('同名项目独立，存储失败也保留已有记录', t => {
  const ls = storage(t, 'localStorage');
  const payload = { source: 'Shared.' };
  const a = saveHistory({ title: '同名', payload });
  const b = saveHistory({ title: '同名', payload });
  assert.notEqual(a.id, b.id);
  const write = ls.setItem;
  ls.setItem = (k, v) => {
    if (k.includes('index')) throw Error('full');
    write(k, v);
  };
  assert.throws(() => saveHistory({ id: a.id, title: '失败', payload }));
  assert.equal(getHistory(a.id).title, '同名');
  assert.equal(listHistory().length, 2);
});

test('回填历史编号和标题时不覆盖选词内容，也不串到同篇文章的分支', t => {
  storage(t, 'sessionStorage');
  saveSelectDraft({ text: 'A book.', payload: { usageId: 'a', words: ['book'] } });
  syncDraftHistory({ usageId: 'a', historyId: 'one', printTitle: '清单' }, '');
  syncDraftHistory({ usageId: 'a', historyId: 'two', printTitle: '分支' });
  assert.deepEqual(loadSelectDraft().payload, { usageId: 'a', historyId: 'one', printTitle: '清单', words: ['book'] });
});
