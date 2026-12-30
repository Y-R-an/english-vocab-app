// 收录状态决定哪些义项会印出来，marks 决定其中哪些需要默写。
export function chineseKeys(item) {
  return item.senses
    ? item.senses.flatMap((s, i) => s.on && s.t ? [item.uid + ':s' + i] : [])
    : item.zh ? [item.uid + ':zh'] : [];
}

export function clearRow(item, marks) {
  for (const key of Object.keys(marks)) {
    if (key === item.uid || key.startsWith(item.uid + ':')) delete marks[key];
  }
}

export function defaultRow(item, marks, dir) {
  clearRow(item, marks);
  item.direction = dir;
  const first = chineseKeys(item)[0];
  if (first) marks[dir === 'c2e' ? item.uid + ':en' : first] = true;
}

// 每组分别洗牌，奇数组多出的方向交替，保证整份清单也相差至多一条。
export function distribute(exam, dir, random = Math.random) {
  exam.dir = dir;
  let extra = random() < .5;
  for (const group of [exam.words, exam.phrases]) {
    const rows = group.slice();
    if (dir === 'random') {
      for (let i = rows.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [rows[i], rows[j]] = [rows[j], rows[i]];
      }
    }
    const english = Math.floor(rows.length / 2) + (extra ? rows.length % 2 : 0);
    rows.forEach((row, i) => defaultRow(row, exam.marks, dir === 'random' ? (i < english ? 'c2e' : 'e2c') : dir));
    if (rows.length % 2) extra = !extra;
  }
}

function reconcile(item, marks, preferEnglish = false) {
  const en = item.uid + ':en';
  const keys = chineseKeys(item);
  if (!marks[en] || keys.some(k => !marks[k])) return;
  if (keys.length && preferEnglish) delete marks[keys[0]];
  else delete marks[en];
}

export function toggleBlank(item, marks, key) {
  const en = item.uid + ':en';
  if (key !== en && !chineseKeys(item).includes(key)) return;
  if (marks[key]) delete marks[key];
  else marks[key] = true;
  reconcile(item, marks, key === en);
}

export function toggleSense(item, marks, index) {
  const sense = item.senses[index];
  if (sense.on && chineseKeys(item).length === 1) return false;
  const key = item.uid + ':s' + index;
  sense.on = !sense.on;
  if (!sense.on && marks[key]) {
    delete marks[key];
    if (!marks[item.uid + ':en'] && !chineseKeys(item).some(k => marks[k])) marks[chineseKeys(item)[0]] = true;
  }
  reconcile(item, marks);
  return true;
}

export function editSenses(item, marks, value) {
  const texts = value.split(/[;；]/).map(t => t.trim()).filter(Boolean);
  const before = item.senses;
  const old = before.map((s, i) => ({ ...s, blank: marks[item.uid + ':s' + i] }));
  const hadBlank = old.some(s => s.blank);
  const en = marks[item.uid + ':en'];
  clearRow(item, marks);
  // 先按文字匹配移动的义项，再按位置继承改名的义项。
  const matches = texts.map(t => {
    const i = old.findIndex(s => s?.t === t);
    if (i < 0) return null;
    const match = old[i];
    old[i] = null;
    return match;
  });
  item.senses = texts.map((t, i) => {
    const prev = matches[i] || old[i];
    if (prev?.blank && prev.on) marks[item.uid + ':s' + i] = true;
    return { t, ...(prev?.senseId?{senseId:prev.senseId}:{}), on: prev ? prev.on : i < 2 };
  });
  if (texts.length && !chineseKeys(item).length) item.senses[0].on = true;
  if (en) marks[item.uid + ':en'] = true;
  if (!before.length || (!en && hadBlank && !chineseKeys(item).some(key => marks[key]))) {
    defaultRow(item, marks, item.direction || 'e2c');
  }
  reconcile(item, marks);
}

// 只在同一条内操作。混合范围补齐，整段已选时再次划过即取消。
export function toggleRange(item, marks, keys) {
  if (!keys.length) return;
  // 第一次手选完整替换本句推荐，点中推荐词本身也算一次明确选择。
  if (item.recommended) {
    clearRow(item, marks);
    item.recommended = false;
  }
  const selected = keys.every(key => marks[key]);
  if ('grammar' in item) marks[item.uid] = true;
  else {
    delete marks[item.uid + ':en'];
    delete marks[item.uid + ':zh'];
  }
  for (const key of keys) {
    if (selected) delete marks[key];
    else marks[key] = true;
  }
}
