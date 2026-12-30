// A temporary lesson on the real reading surface. Each exercise advances only
// after the selection controller has accepted the requested operation.
const steps=[
  ['paper','#paper','原文区','在这里阅读英文。点一个词查看它在句中的意思，划过几个词就能收录短语或句子。练习结果已预置，无需开通 AI。'],
  ['rail','#rail','词句列表','选中的内容会按单词、短语和句子排列。稍后每选一次，我们都来这里看看结果。'],
  ['bar','#pagenav','工具栏','分隔线把工具栏分成三组。空间不足时，沿栏滑动就能找到更多按钮。触屏上向屏幕外侧划可收起，再点小横条或竖条展开。'],
  ['global','[data-group=global]','主页与历史记录','点小房子可开始一篇新文稿。三条横线打开历史记录，可以找回文稿、管理版本和进入设置。'],
  ['actions','[data-group=actions]','当前页的工具','选词台提供词频筛选、词篮和编辑工具。金额显示临时计费，切换页面后工具也会随之变化。'],
  ['pages','[data-group=navigation]','从阅读到默写','现在是「选词台」。选好词句后，在「考查内容」决定考什么，再到「清单」预览、打印或导出 PDF。'],
  ['word','#paper','点一下 habit','在第一句里点亮 habit。看它在 Mira 的故事中是什么意思。'],
  ['wordResult','#rail','看看 Words','habit 在这里是“习惯”。加粗的释义与当前语境对应，旁边的短线表示词频。'],
  ['phrase','#paper','划出 a handful of','从 a 按住划到 of，三个词都要包括。触屏可先长按再划。松开后逐词筛选，保留这三个词并点「收录短语」。'],
  ['phraseResult','#rail','看看 Phrases','a handful of words 指“少量单词”。把它作为一个短语记住，比逐词翻译更准确。'],
  ['sentence','#paper','划选一整句','从 She 划到 grew，句号可以不选。也可以只划这句中的三个或更多词，再点「选择全句」。'],
  ['sentenceResult','#rail','看看 Sentences','先读译文，再看 as 引导的时间状语从句。它说明色彩随着收藏的增加而变化。'],
  ['frequency','#level-face','试试词频筛选','点圆环打开筛选器。点一档可批量选词，划过多档可选范围。筛选会替换手选单词，短语和句子会保留。'],
  ['range','#frequency','选择一个范围','从左到右，单词由常见到少见，末档是词表外单词。试着划过中间三档。'],
  ['light','#stage','观察颜色的变化','词性决定光的颜色，比例影响波幅。选词越多，纸面越通透。点选某个词时，底色也会跟着变化。'],
  ['display','.rail-bar','两边都可以滚动','试着分别上下滚动原文和列表。AA 可调整字号，方格按钮可切换缩略显示。'],
  ['edit','#swap','打开文稿编辑','点铅笔。练习中只改一次标题样式，原文内容不会改变。'],
  ['subtitle','#edit-bar [data-level="2"]','把标题改成小标题','已为你定位到第一行。点「小标题」，观察标题字号的变化。'],
  ['confirm','#ok','确认排版','标题已经变小。点「分析」完成练习，这一步不会调用 AI。'],
  ['done','#paper','选词台练习完成','以后随时可以点铅笔，输入、粘贴或修改自己的英文。回到欢迎页后，也可以再次开始教程。']
];
export function startPractice(api){
  const abort=new AbortController(), {signal}=abort;
  const query=s=>document.querySelector(s);
  const layer=document.createElement('div');
  layer.id='practice';
  layer.innerHTML='<div class="practice-light"></div><section aria-label="选词台教程"><header><small></small><button data-exit>退出</button></header><div aria-live="polite"><strong></strong><p></p></div><footer><button hidden data-story>自由体验中篇</button><button data-demo>演示这一步</button><button data-next>下一步</button></footer></section>';
  document.body.append(layer);
  const get=s=>layer.querySelector(s), card=get('section'), light=get('.practice-light');
  let index=-1, target, frame=0, marks=[], current='', pending=false;
  const exercises=['word','phrase','sentence','frequency','range','edit','subtitle','confirm'];
  const isTask=()=>exercises.includes(current);
  const tokens=()=>marks.map(i=>query('#doc [data-gi="'+i+'"]')).filter(Boolean);
  function position(){
    frame=0;
    if(!target?.isConnected)return;
    const r=target.getBoundingClientRect(), w=innerWidth,h=innerHeight;
    const side=document.documentElement.dataset.tools==='side';
    const x=Math.max(0,r.left), y=Math.max(0,r.top), right=Math.min(w,r.right),bottom=Math.min(h,r.bottom);
    Object.assign(light.style,{left:x+'px',top:y+'px',width:Math.max(0,right-x)+'px',height:Math.max(0,bottom-y)+'px'});
    const left=Math.max(10,parseFloat(getComputedStyle(document.body).getPropertyValue('--safe-l'))||0);
    const top=Math.max(10,parseFloat(getComputedStyle(document.body).getPropertyValue('--safe-t'))||0);
    const maxX=w-left, maxY=h-Math.max(10,parseFloat(getComputedStyle(document.body).getPropertyValue('--safe-b'))||0);
    const gap=12;
    const regions=[[right+gap,top,maxX-right-gap,maxY-top],[left,top,x-left-gap,maxY-top],
      [left,bottom+gap,maxX-left,maxY-bottom-gap],[left,top,maxX-left,y-top-gap]];
    const fallback=side?[left+65,top,maxX-left-65,maxY-top]:[left,top,maxX-left,maxY-top-74];
    const choices=regions.filter(a=>a[2]>=205 && a[3]>=125);
    const [cx,cy,cw,ch]=choices.sort((a,b)=>Math.min(b[2],340)*Math.min(b[3],245)-Math.min(a[2],340)*Math.min(a[3],245))[0]||fallback;
    card.style.width=Math.min(cw,340)+'px';
    card.style.maxHeight=ch+'px';
    card.style.left=cx+(cw-Math.min(cw,340))/2+'px';
    card.style.top=(current==='light'?cy:cy+ch/2)+'px';
    card.style.transform=current==='light'?'none':'translateY(-50%)';
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(position)}
  function clearMarks(){for(const t of tokens())t.removeAttribute('data-practice');marks=[]}
  function show(i){
    if(signal.aborted)return;
    clearMarks();
    index=i;
    const [id,selector,title,copy]=steps[i];
    current=id;
    layer.dataset.step=id;
    target=query(selector);
    marks=api.ranges[id]||[];
    const list=tokens();
    for(const t of list)t.dataset.practice='';
    if(list.length){
      const pane=query('#scroll'),box=pane.getBoundingClientRect();
      pane.scrollTop+=list[0].getBoundingClientRect().top-box.top-Math.min(64,box.height*.22);
    }
    if(target.closest('#pagenav') && document.documentElement.hasAttribute('data-tools-idle'))window.dispatchEvent(new Event('folio-practice'));
    if(target.closest('#pagenav'))target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    get('small').textContent='选词台  ·  '+(i+1)+' / '+steps.length;
    get('strong').textContent=title;
    get('p').textContent=(id==='light'?'本次选中 '+api.count()+' 个单词。':'')+copy;
    get('[data-story]').hidden=id!=='done';
    get('[data-demo]').hidden=!isTask();
    get('[data-next]').hidden=isTask();
    get('[data-next]').textContent=id==='done'?'回到欢迎页':'下一步';
    card.scrollTop=0;
    position();
    observer.disconnect();observer.observe(target);
    clearTimeout(settle);settle=setTimeout(schedule,500);
    schedule();
  }
  const observer=new ResizeObserver(schedule);
  let settle;
  function next(){if(index+1===steps.length)stop();else show(index+1)}
  function stop(){
    if(signal.aborted)return;
    abort.abort();clearTimeout(settle);observer.disconnect();cancelAnimationFrame(frame);
    clearMarks();layer.remove();api.finish();
  }
  function hint(text){get('p').textContent=text;card.scrollTop=0}
  function attempt(gis){
    if(!marks.length || pending)return;
    const chosen=gis.filter(i=>query('#doc [data-gi="'+i+'"]:not(.plain)'));
    const exact=chosen.length===marks.length&&chosen.every((v,i)=>v===marks[i]);
    if(!exact && !(current==='sentence'&&chosen.length>=3&&chosen.every(i=>marks.includes(i)))){
      hint('再试一次。'+steps[index][3]);return;
    }
    if(current==='word')api.word();
    else if(current==='phrase'||!exact){api.pick(chosen,current);return}
    else api.sentence();
    next();
  }
  function perform(){
    if(marks.length){attempt(marks);return}
    if(current==='frequency')api.open();
    else if(current==='range'){api.filter();return}
    else if(current==='edit')api.edit();
    else if(current==='subtitle')api.subtitle();
    else if(current==='confirm')api.confirm();
    next();
  }
  function block(e){e.preventDefault();e.stopImmediatePropagation()}
  function click(e){
    if(e.target.closest('#phrase-picker'))return;
    const el=e.target;
    if(el.closest('#practice [data-story]')){block(e);stop();api.story();return}
    if(el.closest('#practice [data-exit]')){block(e);stop();return}
    if(el.closest('#practice [data-demo]')){block(e);perform();return}
    if(el.closest('#practice [data-next]')){block(e);next();return}
    if(el.closest('#practice')){block(e);if(!isTask())next();return}
    if(current==='range'&&el.closest('#level-hit'))return;
    if(current==='range'&&el.closest('#freq-close')){block(e);api.close();show(index-1);return}
    if(current==='display'&&el.closest('#scale-host,#rail-mini'))return;
    if(el.closest('#toolbar-handle'))return;
    block(e);
    if(pending)return;
    if(!isTask()){next();return}
    if(marks.length){
      const t=el.closest('#doc .tk');
      if(t)attempt([Number(t.dataset.gi)]);
    }else if(current!=='range'&&target.contains(el))perform();
    else hint(steps[index][3]);
  }
  function guard(e){
    if(e.target.closest('#practice')){e.stopPropagation();return}
    if(e.target.closest('#phrase-picker,#toolbar-handle'))return;
    if(e.type==='pointerdown'&&e.target.closest('#pagenav')&&current==='bar')return;
    if(marks.length&&e.target.closest('#doc'))return;
    if(current==='range'&&e.target.closest('#level-hit'))return;
    if(current==='display'&&e.target.closest('#scale-host,#rail-mini'))return;
    e.stopImmediatePropagation();
  }
  // A one-letter word such as “a” can produce a zero-width native selection
  // at either edge. In the lesson use the tokens touched at both ends.
  let origin=null;
  window.addEventListener('mousedown',e=>{
    origin=e.button===0 && marks.length ? e.target.closest('#doc .tk') : null;
  },{capture:true,signal});
  window.addEventListener('mouseup',e=>{
    const start=origin;
    origin=null;
    const end=e.target.closest('#doc .tk');
    if(!start || !end || start===end || !marks.length)return;
    const a=Number(start.dataset.gi),b=Number(end.dataset.gi);
    getSelection()?.removeAllRanges();
    const range=Array.from({length:Math.abs(a-b)+1},(_,i)=>Math.min(a,b)+i);
    attempt(range);
    suppress();
  },{capture:true,signal});
  function suppress(){pending=true;setTimeout(()=>{pending=false},240)}
  for(const type of ['pointerdown','mousedown'])window.addEventListener(type,guard,{capture:true,signal});
  window.addEventListener('click',click,{capture:true,signal});
  window.addEventListener('keydown',e=>{
    if(query('#phrase-picker').open)return;
    if(e.key==='Escape'){block(e);stop()}
    else if(e.target.closest('#practice')||e.key==='Tab')return;
    else if(current==='range'&&e.target.closest('#level-hit'))return;
    else if(e.key==='Enter'||e.key===' '){block(e);if(!e.repeat)isTask()?perform():next()}
    else if(e.target.closest('button,a,[role=separator],[role=slider]'))block(e);
  },{capture:true,signal});
  for(const type of ['resize','scroll'])window.addEventListener(type,schedule,{capture:true,passive:true,signal});
  return {start:()=>show(0),stop,next,
    // A drag or selection can generate a compatibility click after pointerup.
    drag(gis){attempt(gis);suppress()},suppress
  };
}

// Prepared in context, including the less common words absent from a frequency list.
const senses=new Map();
for(const [pos,entries] of Object.entries({
  n:'mira 米拉,notebook 笔记本,habit 习惯,sentence 句子,sound 声音,phrase 短语,friday 星期五,evening 傍晚,folio Folio,passage 文章片段,story 故事,train 火车,word 单词,bank 河岸,boy 男孩,river 河流,riverbank 河岸,detail 细节,place 阅读位置,dictionary 词典,water 水面,glass 玻璃,comparison 比较结构,middle 中间,pattern 句型,library 图书馆,suitcase 行李箱,aisle 过道,home 家,handful 少量,morning 早晨,meaning 含义,question 问题,band 色带,color 色彩,page 页面,way 方式,collection 收集的词句,breakfast 早餐,sheet 清单,line 线条,answer 答案,order 顺序,book 书,pencil 铅笔,time 次,sky 天空',
  v:'have 有,copy 抄写,love 喜爱,remember 记得,underline 在下方画线,open 打开,paste 粘贴,be 是,read 阅读,choose 选择,fall 进入（睡眠状态）,put 放在,mean 意思是,make 使,smile 微笑,keep 继续,following 跟随,follow 跟随,lose 失去,drag 拖动,leave 略去,use 使用,try 尝试,laugh 笑,need 需要,mark 标记,add 添加,work 操作,move 移动,like 喜欢,change 变化,grow 增加,print 打印,show 显示,review 复习,miss 缺失,come 出现,pick 拿起,write 写下,find 找到',
  adj:'beautiful 优美的,english 英语的,blue 蓝色的,well-turned 措辞巧妙的,rainy 下雨的,first 第一个的,asleep 睡着的,small 小的,smooth 平滑的,quiet 安静的,next 接下来的,own 自己的,soft 柔和的,fine 细的,second 第二个的,different 不同的,pale 淡色的,many 许多的',
  adv:'rarely 很少,once 一次,instead 代替,little 稍微,far 远,out 出来,now 现在,again 再次,loud 出声地,over 翻倒,up 起来,easily 轻易地,else 其他,down 顺流而下,how 多么,why 为什么',
  prep:'of ……的,into 到……里,by 到……时,from 从,on 在……上,in 在……里,for 为了,as 像……一样,across 横过,at 在,before 在……之前,to 到,under 在……下面,about 关于',
  pron:'she 她,it 它,her 她的,that 那个,what 什么,this 这,someone 某人,its 它的,hers 她的',
  det:'a 一个,the 这个',conj:'but 但是,and 和',num:'one 一个,two 两个,three 三个',modal:'could 能'
})){
  for(const pair of entries.split(',')){
    const [word,meaning]=pair.split(' ');
    senses.set(word,{pos,abbr:pos+'.',items:[meaning],source:'manual'});
  }
}
export function practiceSense(base){return senses.get(base)}
