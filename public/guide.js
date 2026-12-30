// The examples are local to this dialog. Never navigate the live workspace to demonstrate an action.
const seen = 'folio:guide:v1';
const chapters = ['选词','考查','清单','设置'];
const steps = [
  [0, '从一段英文开始',
    '粘贴原文，点「分析」。用工具栏的箭头、放大镜和纸张图标依次进入选词、考查和清单，也可以左右滑动。',
    '点击房子或铅笔，在左栏粘贴或修改原文。选中段落可设为标题、小标题或正文。配置 AI 后，分析前可能自动纠错并产生费用。可先点「AI 纠错」核对并撤销。',
    '分析示例','We <em>cross</em> the river at dawn.','We <mark>cross</mark> the river at dawn.<small>cross　<i>v.</i>　穿过</small>'],
  [0, '点一个词，再点一次取消',
    '点原文中的单词，右栏会定位到它。颜色代表词性，深浅反映词频，底线标记低频词。词篮显示已选数量。',
    '点工具栏的圆环，点选五段词频条或拖过多个档位来批量选词。切换词频来源会清空现有选择，确认前可以取消。AA 调字号，四格按钮切换缩略列表。',
    '选中 river','We cross the <em>river</em> at dawn.','We cross the <mark class="noun">river</mark> at dawn.<small>已选 1 词</small>'],
  [0, '拖选短语或整句',
    '拖过两个相邻词即可收录。选得更长时，可在弹窗里点掉中间的词，只保留虚线框中的部分。触屏上可长按后拖选。',
    '从首词拖到末词会收录整句，也可在短语弹窗选「选择全句」。短语可以跨逗号，但不能跨句。全选和恢复推荐可快速重选。',
    '排除 often','<u>think</u> <u>often</u> <u>of</u> home','<u>think</u> <s>often</s> <u>of</u> home<small>think … of　想起</small>'],
  [0, '看懂语境里的意思',
    '右栏按词性列出释义，原文中用到的意思加粗置顶。点词条看详情，点近义词、同族词或反义词可以加入清单。',
    '点短语或句子查看释义、译文或语法。循环箭头可重新生成，可能产生费用。用撤销和重做切换已有版本。进入考查前，请补全待确认的释义。',
    '展开 cross','cross　<i>v.</i>　<b>穿过</b>；交叉','cross　<i>v.</i>　<b>穿过</b>；交叉<small>同族　crossing　·　路口</small>'],
  [1, '选哪些义项印在纸上',
    '点义项切换收录，浅灰色的义项不印。点词性编辑这一组，或用加号添加词性。这里的词义修改会同步到清单，选词台保留原貌。',
    '铅笔编辑内容，叉号移除条目。可以撤销或重做词义修改。每栏末尾可补充词、短语和句子。工具栏里的调节按钮可查看统计、恢复默认或取消留空。',
    '取消收录「交叉」','<i>v.</i>　穿过　交叉','<i>v.</i>　穿过　<s>交叉</s><small>清单只保留「穿过」</small>'],
  [1, '虚线框决定哪里留空',
    '先选随机或固定的默写方向，再点虚线框图标微调。短语和句子中，点一个词或划过多个词就能指定考点。',
    '首次手选会替换自动推荐。连续选中多个词时，每词各留一空。点另一条结束调整。沿用默认设置时，可直接点纸张图标进入清单。',
    '预览默写','We <u>cross</u> the <u>river</u> at dawn.','We ____ the ____ at dawn.'],
  [1, '加入自己的考题',
    '在页末点「添加自定义栏目」，选择背诵版或默写版，填写标题和正文。选中中英文任意片段，点「挖空」。',
    '选中原有范围可取消挖空。编辑后可在栏目下方核对标记。需要在两种清单中展示时，分别添加对应栏目。',
    '挖空示例','at dawn　<em>在黎明时</em>','at dawn　________'],
  [2, '一份内容，两种清单',
    '打开清单工具，切换「背诵」与「默写」。背诵时可以给考点划线，默写时可按栏目打乱题序，也可重新打乱。',
    '「介词代词留空」用于语法练习。「筛选与管理词义」可搜索释义、筛选语境义，并修改词性和义项。',
    '切到默写','river　<i>n.</i>　河流','________　<i>n.</i>　河流'],
  [2, '排好版，再打印',
    '点标题改名，或在清单工具里填写备注。调整字号、行距和彩色或黑白模式，确认分页后点「打印 / 导出 PDF」。',
    '标题与历史记录同步。页脚签名可用文字或图片，水印可选文字、图片和透明度。浏览器记住导出偏好，已有 PDF 保持原样。单页省略页码。',
    '添加备注','Unit 1　默写清单','Unit 1　默写清单<small>周五　·　限时 10 分钟</small>'],
  [3, '保留原版，另存分支',
    '点三横线打开历史记录。保存会更新当前版本。想尝试另一套考题，先另存分支，再打开新分支编辑。',
    '历史中可以新建、重命名和删除项目。记录保存在当前浏览器，重要清单请另存 PDF。清空历史不会删除已导出的文件。',
    '另存示例分支','Unit 1　原版','Unit 1　原版<small>└　Unit 1　分支</small>'],
  [3, '管理 AI 和费用',
    '打开历史记录，点齿轮进入设置。这里可以回放引导、配置模型与 Key、查看费用统计或关闭词性环境光。',
    '点金额查看临时与累计计费，重置只影响临时金额。支持的账户可查询余额。模型请求可能发送相关原文并产生费用，公共设备上请勿保存 Key。设置中也可反馈问题、查看法律信息及在支持的设备上安装应用。',
    '重置示例计费','临时 ¥0.03　累计 ¥0.12','临时 ¥0.00　累计 ¥0.12'],
];

export function mountGuide() {
  const dialog = document.createElement('dialog');
  dialog.id = 'folio-guide';
  dialog.setAttribute('aria-labelledby','guide-title');
  dialog.innerHTML = `
    <div class="guide-head"><i>Folio</i><span>使用引导</span><button data-exit autofocus>跳过</button></div>
    <nav aria-label="引导章节">${chapters.map((label,i)=>`<button data-chapter="${i}">${label}</button>`).join('')}</nav>
    <div class="guide-body">
      <div aria-live="polite" aria-atomic="true"><h2 id="guide-title"></h2><p></p></div>
      <div class="guide-sample"><div aria-live="polite"></div><button data-demo></button></div>
      <details><summary>更多操作</summary><p></p></details>
    </div>
    <div class="guide-foot"><button data-practice-start hidden>动手练习</button><button data-prev>上一步</button><span></span><button data-next>下一步</button></div>`;
  document.body.append(dialog);
  const get = selector=>dialog.querySelector(selector);
  const prev=get('[data-prev]'), next=get('[data-next]'), demo=get('[data-demo]');
  let index, preview, automatic;
  function syncPractice(){
    const enabled=index===0 && automatic && !!document.querySelector('#preview-link:not([hidden]) #read-preview') && !!document.getElementById('welcome-pencil');
    get('[data-practice-start]').hidden=!enabled;
    prev.hidden=enabled;
  }
  window.addEventListener('folio-welcome-ready',syncPractice);
  get('[data-practice-start]').onclick=()=>{
    finish();
    document.getElementById('read-preview')?.click();
  };
  function example(on) {
    preview=on;
    get('.guide-sample div').innerHTML=steps[index][on ? 6 : 5];
    demo.textContent=on ? '还原示例' : steps[index][4];
  }
  function render(i) {
    index=i;
    const [chapter,title,summary,more]=steps[i];
    for(const b of dialog.querySelectorAll('[data-chapter]'))
      b.setAttribute('aria-pressed',String(+b.dataset.chapter===chapter));
    get('h2').textContent=title;
    get('p').textContent=summary;
    get('details').open=false;
    get('details p').textContent=more;
    get('.guide-body').scrollTop=0;
    get('.guide-foot span').textContent=(i+1)+' / '+steps.length;
    prev.disabled=i===0;
    syncPractice();
    next.textContent=i===steps.length-1 ? '完成' : '下一步';
    get('[data-exit]').textContent=automatic && i<steps.length-1 ? '跳过' : '关闭';
    example(false);
  }
  function open(first=false) {
    if(dialog.open)return;
    automatic=first;
    render(0);
    dialog.showModal();
  }
  function finish() {
    if(automatic){
      try {localStorage.setItem(seen,'1')} catch {try {sessionStorage.setItem(seen,'1')} catch {}}
    }
    dialog.close();
  }
  get('[data-exit]').onclick=finish;
  prev.onclick=()=>render(index-1);
  next.onclick=()=>index===steps.length-1 ? finish() : render(index+1);
  demo.onclick=()=>example(!preview);
  get('nav').onclick=e=>{
    const b=e.target.closest('[data-chapter]');
    if(b)render(steps.findIndex(row=>row[0]===+b.dataset.chapter));
  };
  dialog.oncancel=e=>{e.preventDefault();finish()};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.metaKey||e.ctrlKey||e.altKey)return;
    if(e.key==='ArrowLeft')prev.click();
    if(e.key==='ArrowRight' && index<steps.length-1)next.click();
  };
  document.getElementById('guide-replay').onclick=()=>open();
  // The paste dialog can be replaced as the workspace changes views.
  document.addEventListener('click',e=>{if(e.target.closest('#text-help'))open()});
  try {if(localStorage.getItem(seen))return} catch {}
  try {if(sessionStorage.getItem(seen))return} catch {}
  open(true);
}
