// DOM selection offsets use UTF-16. Snap only at complete grapheme clusters.
const segmenter =
  typeof Intl.Segmenter === 'function' && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function clusters(text) {
  return segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text);
}
export function ranges(text, list = []) {
  const result = [],
    ends = [0];
  for (const c of clusters(text)) ends.push(ends.at(-1) + c.length);
  const valid = list.filter(
    (r) =>
      Array.isArray(r) &&
      Number.isInteger(r[0]) &&
      Number.isInteger(r[1]) &&
      r[0] >= 0 &&
      r[1] <= text.length &&
      r[0] < r[1],
  );
  let i = 0;
  for (const [start, end] of valid.sort((a, b) => a[0] - b[0])) {
    const prev = result.at(-1);
    if (prev && end <= prev[1]) continue;
    while (ends[i + 1] <= start) i++;
    const a = ends[i];
    while (ends[i] < end) i++;
    if (prev && a <= prev[1]) prev[1] = ends[i];
    else result.push([a, ends[i]]);
  }
  return result;
}
export function parts(item) {
  const out = [];
  let last = 0;
  for (const [a, b] of ranges(item.text, item.ranges)) {
    out.push([item.text.slice(last, a), false], [item.text.slice(a, b), true]);
    last = b;
  }
  return [...out, [item.text.slice(last), false]];
}
export function rebase(item, text, selection) {
  const old = item.text;
  if (text === old) return;
  let a = 0,
    b = 0;
  while (a < old.length && old[a] === text[a] && a < (selection?.[0] ?? Infinity)) a++;
  while (
    b < Math.min(old.length - a, text.length - a, old.length - (selection?.[1] ?? 0)) &&
    old.at(-1 - b) === text.at(-1 - b)
  )
    b++;
  const delta = text.length - old.length;
  const next = item.ranges.flatMap(([l, r]) =>
    r <= a ? [[l, r]] : l >= old.length - b ? [[l + delta, r + delta]] : [],
  );
  let offset = 0;
  const boundaries = new Set([0]);
  for (const c of clusters(text)) {
    offset += c.length;
    boundaries.add(offset);
  }
  item.ranges = ranges(
    text,
    next.filter(([l, r]) => boundaries.has(l) && boundaries.has(r)),
  );
  item.text = text;
}
export function scopedSections(items=[]){
  return items.flatMap((item,i)=>{
    const id=item.id || 'legacy-'+i;
    if(['recitation','dictation'].includes(item.scope))return [item];
    // Legacy sections appeared in both outputs. Copy their ranges, never share references.
    return ['recitation','dictation'].map(scope=>({...structuredClone(item),id:id+'-'+scope,scope,legacyId:id}));
  });
}
export function mountCustom(items, save) {
  const host = document.getElementById('custom-sections');
  function append(item) {
    const el = document.createElement('section');
    el.className = 'custom';
    el.innerHTML =
      '<input class="sec-head" aria-label="栏目标题" placeholder="自定义栏目"><textarea rows="4" aria-label="栏目正文" placeholder="输入正文"></textarea><div><button type="button">挖空</button><button type="button">取消所选挖空</button><button type="button">删除栏目</button></div><div class="custom-preview"></div>';
    const [title, body, mark, clear, remove] = el.querySelectorAll('input,textarea,button');
    const badge=document.createElement('small');
    badge.textContent=item.scope==='recitation'?'背诵专属':'默写专属';
    title.before(badge);
    const touch=()=>{item.updatedAt=Date.now();save()};
    title.value = item.title;
    body.value = item.text;
    const preview = () => {
      el.lastChild.replaceChildren(
        ...parts(item).map(([str, on]) => {
          if (!on) return document.createTextNode(str);
          const m = document.createElement('span');
          m.className = 'unit on';
          m.textContent = str;
          return m;
        }),
      );
    };
    let selection;
    title.oninput = () => {
      item.title = title.value;
      touch();
    };
    body.onbeforeinput = () => {
      selection = [body.selectionStart, body.selectionEnd];
    };
    body.oninput = () => {
      const count = item.ranges.length;
      rebase(item, body.value, selection);
      selection = null;
      preview();
      touch();
      if (item.ranges.length < count) el.lastChild.title = '正文改动涉及的挖空已取消，请重新选择';
    };
    for (const btn of [mark, clear]) {
      btn.onmousedown = (e) => e.preventDefault();
      btn.onclick = () => {
        const a = body.selectionStart,
          b = body.selectionEnd;
        if (a === b) {
          body.focus();
          return;
        }
        item.ranges =
          btn === mark
            ? ranges(body.value, [...item.ranges, [a, b]])
            : item.ranges.filter(([l, r]) => r <= a || l >= b);
        preview();
        touch();
      };
    }
    remove.onclick = () => {
      if (confirm('删除这个栏目和其中的挖空？')) {
        items.splice(items.indexOf(item), 1);
        el.remove();
        touch();
      }
    };
    host.append(el);
    preview();
    return title;
  }
  items.forEach(append);
  document.getElementById('new-section').onclick = () => {
    const dlg=document.createElement('dialog');
    dlg.className='scope-dialog';
    dlg.innerHTML='<form method="dialog"><h3>栏目归属</h3><label><input type="radio" name="scope" value="recitation" required>仅在背诵清单显示</label><label><input type="radio" name="scope" value="dictation">仅在默写清单显示</label><button value="cancel" formnovalidate>取消</button><button value="ok">确认</button></form>';
    dlg.onclose=()=>{
      const scope=dlg.querySelector(':checked')?.value;
      dlg.remove();
      if(dlg.returnValue!=='ok'||!scope)return;
      const item={id:crypto.randomUUID?.()||'c'+Date.now(),scope,title:'',text:'',ranges:[],updatedAt:Date.now()};
      items.push(item);append(item).focus();save();
    };
    document.body.append(dlg);dlg.showModal();
  };
}
