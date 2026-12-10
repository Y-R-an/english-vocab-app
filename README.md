# Folio（项目名：清单工坊）· 高中英语清单生成器

应用名 **Folio**，项目 / 仓库名 **清单工坊**（`english-vocab-app`）。下面提到「Folio」指用户看到的这个应用。

把一段英文变成两张 A4：一张背诵清单、一张默写清单。分词与查词是地基——每个 token 都能对回原文位置，
能查到释义、考纲标签、词频档与形变；上面依次是选词台（按 Level 0–4 标词、拖短语与长句）、
考查编辑器（改内容、勾选考哪一半）、清单页（双栏单页、自动排版、可打印 PDF）。
零依赖纯 ESM，浏览器和 Node 跑的是同一份代码；账户与积分优先用 Node 24 自带的 node:sqlite，Node 18 会自动退到 JSON 文件库。

![选词台](docs/select.png)

## 能做什么

- 段落切分（空行分段，单换行不分段）
- 句子切分（缩写、小数、省略号、引号、首字母缩略都不误切）
- 词 / 数字 / 标点切分，每个 token 带字符偏移，拼回去与原文逐字一致
- 词形还原：复数、过去式、-ing、比较级、不规则表、缩略（don't / I'm / students'）、连字符复合词，
  外加 ECDICT 的 18 万条形变表（dissolved -> dissolve、emissions -> emission）
- 词性：闭类词精确、屈折形式按词根、多词性时投票并标记歧义；词表里查得到时直接用词表的词性
- 查词：释义（高考词条 3677 条）、考试标签（中/高/四/六/研/专四/专八/托/雅/G）、词频与词形变化
- 词表聚合（按 base 归并，统计出现形式与次数）、短语候选（连续实词 n-gram）
- 相近词：WordNet 义项 + 中文释义交叉验证，给出近义/同族/反义/相关四类联想
- 考查内容：选完之后先存一份独立的考查副本，词/词性/释义/短语/句子全都能改；释义默认取前两条、
  其余标灰可增删改，再逐处勾选取考哪一半
- 清单：A4 双栏的背诵清单与默写清单，默认排一页；自动调字号/行距/词距，压到最小仍放不下就自动接页并提示可拆
- 词频标记：Level 0–4 五档可多选叠加，正文底色是「词性色相 × 档位深浅」，纸面词名右上角带 0/1/2/3/* 符号，
  右栏词条旁边用四根竖线标出落在哪一档（Level 4 末尾多一个小点，和纸面的 * 对得上）
- 词频来源可切换：「高考」＝自建 2010–2024 高考阅读+完形统计（208 篇、50,818 词次、5,510 词），
  Level 0–4 按这份频次四等分（没出现=Level 4）；「通用」＝wordfreq 的 zipf 分档（阈值 5.1 / 4.7 / 4.1）。
  切换前弹确认、确认后清空当前选词
- 词频来源可扩展：新来源只要在 public/freq-sources.js 里 registerFreqSource({...}) 注册一个 band/bandDesc 就能接进来
- 句子默写：默认留 3+2 个空，句中每个词也能单独勾选留空；译文整句印出，被挖掉的地方在译文里画下划线（AI 对齐）
- AI 补全贯穿三步：选词台的短语释义、考查页的词义/译文/语法、清单页缺什么补什么
- AI 服务可选：云端（登录 + 积分）或自带 Key（不扣积分，只显示本次 tokens 与估算金额）；
  预置 DeepSeek、OpenAI、Moonshot、智谱、通义、OpenRouter、硅基流动、Ollama，也可填任意 OpenAI 兼容地址
- 竖屏：选词台上半原文、下半词条，各自滚动；考查编辑器和清单页是单栏阅读。清单页手机上是单栏预览，
  打印仍是 A4 双栏
- Android / Windows / macOS / iOS 都按 PWA 安装：独立窗口、断网能开壳、静态词库离线可查；历史在本机，AI 调用要联网
- 本地历史：没有单独首页，打开应用直接进选词台并等一段文本；选词台、考查、清单三页左上角都有历史按钮，
  抽屉从左边拉出、纸页整体右移让位。抽屉里能新建清单、看历史，右上角齿轮把抽屉切成设置页，
  翻回某一页会恢复原文与标注

## 三步流程与「返回上一级」

选词台 → 考查 → 清单。打开应用直接落在选词台，没有首页这一跳；三步共用一个很小的流程模型（`public/flow.js`），页面本身不含导航逻辑：

- `visit(id)`：每页加载时登记一步，存在 sessionStorage 的 `folio:trail:v1`（最多 12 条）。只记规范地址，
  `?text=` / `?showcase=` 这类一次性参数不跟着退回，否则回到选词台会被当成「换了新文章」。
- `backTarget(id)` / `goBack()`：上一级不是写死的层级，而是真实走过的路。返回时沿路退回去并把路剪短，
  所以退两级就是退到上两级，不会在两页之间来回弹。
- 顶栏删掉之后，页面上的「← 回到 X」和步骤条都不挂了；`flow.js` 里 `mountBack` / `mountFixed` /
  `renderSteps` 仍然导出（留给旧链接与回归脚本），但三页只调用 `visit()` 登记走过的路。
- 选词台的选中状态按会话存一份草稿（`folio:select-draft:v1`，防抖 400ms + `pagehide` 补存）。
  从考查/清单退回来时原样还原：原文、档位开关、手工取消过的词、短语、句子、AI 释义与译文。
  `?new=1` 会先清掉草稿再开新的一页。

## 跑起来

    cd english-vocab-app
    node server.mjs          # 完整模式：打开 http://127.0.0.1:5173/（本地历史 / 可选云端 AI）
    npx --yes serve -l 5405 .   # 纯静态模式：只有前端 + BYOK，也可放到任意 HTTPS 主机
    node scripts/serve-static.mjs   # 同上，但显式服务 dist-static/，端口读 PORT（默认 5405）
    node cli.mjs 文本.txt     # 终端里看统计与词表
    node --test              # 77 个用例

第一次跑会自动建 data/app.db（已 gitignore）。云端 AI 需要 .env 里的 DEEPSEEK_API_KEY；
没配也能用本地历史、选词和排版，只是所有 AI 补全不可用。也可以完全不用云端：
在应用页右下角的「AI 服务」里加一个自己的服务商和 Key，见下文「用自己的 Key」。

内测阶段注册接口已关闭，只保留一个管理员账号：在 `.env` 里设 `ADMIN_EMAIL`、
`ADMIN_PASSWORD`、`ADMIN_CREDITS`（默认 100000），启动时自动建号或更新密码。
不设 `ADMIN_PASSWORD` 就不会建号，云端接口谁也不能登录；本地历史和排版不受影响。

词库文件已随仓库生成好（src/data/ 下六个 JSON，约 7.7 MB）。如果要重新生成：

    npm pack ecdict --pack-destination /tmp
    tar xzf /tmp/ecdict-0.0.4.tgz -C /tmp
    node scripts/build-dict.mjs /tmp/ecdict-pkg/package/assets

选词台加 ?showcase=1 会载入一段示例文本并预选几条，方便截图和回归；Cmd/Ctrl + Enter 也能触发分析。
词库加载失败时页面自动退化为纯规则模式，只是没有释义和词典形变——不会白屏。

CLI 附加开关：--sentences（句子切分）、--unknown（未定词性清单）、--json（结构化输出）。

## 本地历史、设置与账户（可选）

没有首页：打开 `/` 会跳到 `public/select.html`，直接是一张空白选词台等你贴文本。历史记录收在左侧抽屉里，
点左上角历史按钮拉出，最上面是「+ 创建新清单」，右上角齿轮进设置。没有登录门槛，第一次打开就能用。

### 历史只存在这台设备

- 在考查编辑器点「生成清单」时，`public/exam.js` 调 `saveHistory()`，把整份 payload 写进 localStorage：
  索引 `evs-history-index-v1`，每条正文 `evs-history-item-v1:<id>`，最多 100 条。
- 标题优先用清单里的标题，没有就取正文第一句前 9 个词（`deriveTitle()`）；索引按 `updated_at` 倒序，
  显示「标题 + 相对时间」。
- 点一条：`getHistory(id)` 读回 payload，塞进 `sessionStorage` 的 `sheet-v1`，带 `marks` 的直接开默写清单
  （`?mode=dict`），否则开背诵清单。删除和清空都在本地完成，不发请求。
- 左上角的历史按钮（选词台、考查、清单三页都有）读同一份本地索引；抽屉从左边拉出，纸页与右栏整体右移让位，
  内容层微微右移并压到纸页下面。点一条：`flipTo()` 恢复原文、词频档、联想层级、短语、句子和 AI 释义/译文，
  和之前的翻页效果一样；在考查／清单页点一条会跳回选词台（`?hist=<id>`）再恢复那一页。
  点抽屉以外的任何地方（或按 Esc）都直接收起抽屉，不用找关闭键。
  截图：[打开抽屉的样子](docs/hist.png)。
- 抽屉最上方是「+ 创建新清单」，点了先问当前这一份要不要留下：`取消` / `不保留` / `保留并存档`。
  保留会先把现在这页写进历史，再从空白选词台开始；不保留直接走；当前一条都没选时按钮写「新建」、
  不弹二选一（没内容可存）。考查／清单页生成时就已落库，所以那两页只问「新建会回到选词台」，
  按钮只剩「取消 / 新建」。实现在 `public/history-drawer.js` 的 `openNew()`，`onCreate` 由各页提供。
  截图：[创建新清单](docs/hist-new.png)、[手机上的抽屉](docs/mobile-hist.png)。
- localStorage 配额满时先删最旧的 20 条再试；仍失败提示「本地空间不够了，删掉几份旧清单再试」。
- 边界：换域名、清站点数据、无痕窗口都会丢；目前没有导出/导入 JSON，换设备要重做。
  历史里存的是清单文本与 AI 返回的释义，不是密钥。

### 设置：抽屉里翻个面

抽屉右上角齿轮打开设置，设置**直接取代**抽屉里的历史列表（不是另开一层弹窗）：左上角出现返回键，
点它回到历史列表；再点抽屉外面就整个收起。设置里是：

- AI 服务：跳 `/public/ai.html`，见下文「用自己的 Key」。
- 应用介绍：一段话说明工具边界，默认折叠。
- 安装应用：支持 `beforeinstallprompt` 时出现，点击触发浏览器安装；iOS 用 `public/pwa.js` 的「分享 →
  添加到主屏幕」提示。
- 反馈：`mailto:hi@folio.app`；法律信息：`/public/legal.html`，列数据来源、许可和隐私。
- 清空历史：只删本机 localStorage 里的清单，二次确认后不可恢复。
- 版本行：`Folio v0.7 · 本地优先`。

截图：[抽屉](docs/hist.png)、[设置](docs/settings.png)、[手机上的抽屉](docs/mobile-hist.png)。

### 账户、积分与云端 AI（部署后端时才启用）

前端不再提供登录、仪表盘、充值和订阅页面；这些能力以接口形式保留在 `server.mjs`，给以后的管理端或
独立站点接。直接跑 `node server.mjs` 时，`/api/health` 会返回可用，`public/runtime.js` 判定为「完整模式」，
但入口仍是选词台。

内测只保留管理员账号：`.env` 里设 `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_CREDITS`（默认 100000），
启动时建号或更新密码；`POST /api/auth/register` 返回 403 `not-allowed`。登录接口 `POST /api/auth/login`
仍在，但当前前端没有登录表单，需要自行调用或等后续管理端。

云端 AI 仍按 token 扣积分：输入 ¥2 / 百万 token、输出 ¥8 / 百万 token（`DEEPSEEK_PRICE_IN/OUT` 可改），
1 积分 = ¥0.01 成本额度，成本 ×2 后向上取整，最低 1 分。成功后响应带 `charged` / `balance`；
磁盘缓存命中不扣。余额 0 返 402。自带 Key（BYOK）不查登录、不扣积分，只返回本次 `usage`
（tokens，以及填了单价才有的估算金额）。

套餐和充值包仍在 `src/credits.js` 与 `/api/billing/*`：轻量 ¥19/600 积分、标准 ¥49/2000 积分，
充值包 100/300/800 积分对应 ¥9/24/59。演示支付直接入账，接真实支付时只换入账那一行。

## 输入文本与 AI 纠错

选词台第一次打开（`?new=1`）、点右下坞里「修改文本」、或空文本时，自动弹「粘贴英文文本」对话框。

- 顶部固定提示「请提供正确的文本。」，右边圆形「?」：点开展示 OCR 建议——现实文档推荐拍摄后用设备自带 OCR，
  识别后先在这里纠错。本轮不内置 OCR。
- 「AI 纠错」只改拼写、大小写、标点、同形近词、漏字多字，不改写润色，保留换行；返回 `text` 与
  `changes`（最多 20 条），状态写「已修正 N 处，可撤销」，点「撤销」回原文。
- 点「分析」时，如果已经配置了 AI（云端登录或 BYOK）、文本 ≥20 字符、且没有点过撤销，会先自动纠错再分词；
  失败就用原文继续，不拦路。
- 提示条会写「已配置 AI：点分析时会先自动纠错」/「未配置 AI，仍可分析」；没配 AI 也能粘贴、分词、选词、
  出清单，只是没有释义、语法和译文。
- 服务端是 `task: 'correct'`；BYOK 在浏览器直接请求服务商，云端走 `/api/ai` 并缓存（同一段文本重复纠错不扣第二次）。

截图：[粘贴与纠错对话框](docs/dialog-fix-desktop.png)（1200×900）、[手机版](docs/dialog-fix.png)。

## 选词台（前端原型）

     node server.mjs
     # http://127.0.0.1:5173/public/select.html
     # ?showcase=1 预置一组选好的词/短语/句；?mode=base|low|mid|high|out 指定单档，
     # ?bands=low,out 指定多档；?text=... 换文

左边一张纸（宽 1fr）+ 右边一条窄栏（26vw）放 Words / Phrases / Sentences。交互：

- 单击文中一个词 = 选/取消这个词（按原形归并，同一词的所有出现一起高亮）
- 拖选 2-4 个词 = 短语；拖选整句（或在句内选 5 个词以上）= 句子
- 右栏每一条悬停露出「↻ 重做」和「× 移除」：× 只删这一条，↻ 把这条打回重问（换更强的推理、不吃旧缓存）
- 右下坞里的档位环按当前词频来源四等分自动圈词，可以在环／条上拖一段区间（例如只圈 Level 1–3），圈完仍可手工增删
- 词频与颜色深浅挂钩，右栏词条旁边四根竖线依次点亮 Level 0–4，Level 4 末尾多一个小点（当前来源里没有）；清单纸上同一套符号
- 右栏词条把释义**全部展开**（不折叠、不显示「+N」），也不显示「中写英/英写中」的问法——
  问法留到考查编辑器里再定，选词阶段只关心「这个词是什么意思」

### 左上角导航：四颗圆钮

左上角竖排四颗圆钮（`public/pagenav.js` + `public/pagenav.css`），从上到下是历史、选词、考查、清单。
首页删掉之后小房子也一起删了，导航里不再有回首页这一项。
历史那颗就是各页的 `#hist-toggle`（抽屉按 id 绑监听），挂载时被搬进栈顶，位置挪了，行为没变。
当前页那颗是深色，鼠标悬停才补上文字说明。手机上只留历史那一颗，其余收起：小屏优先把地方给正文。

三页都挂（选词台 `active: 'select'`、考查 `active: 'exam'`、清单 `active: 'sheet'`），
所以原来的顶栏连同「← 首页」「首页 › 选词 › 考查 › 清单」步骤条一起删掉了，纸面往上多让出一截。
点这几颗走普通链接，页面之间靠三页 `<head>` 里的 `@view-transition { navigation: auto; }`
接续纸页（`flow.css` 里 `view-transition-name` 也叫 paper），所以切换是动画而不是硬跳。

抽屉拉出时这几颗淡出、只留历史那颗当把手，免得挡住抽屉里的标题。

截图：[左上角四颗](docs/nav.png)（局部两倍图，132×420）。

### 右下控件坞：五个方块，环和条是同一个东西

底栏已经没有了。选词台右下角固定五个方块（`public/dock.js` + `public/dock.css`），从上到下是：
档位、AI、已选篮子、修改文本、生成清单。收起时都是 56×56 的圆角方块，不占正文和右栏的地方。

前三个点一下展开、再点收起；桌面端鼠标移上去就展开、移开 200ms 收起，点过之后钉住，点页面别处或按 Esc 才收。
展开是向左长的：档位 316×56、AI 300×56、篮子 320×300。

「修改文本」那颗不展开成条：悬停先把方块拉宽到 168×56、露出「修改文本」四个字（图标是铅笔），
点一下才打开粘贴对话框。

**环变条**。档位和 AI 收起时是一枚圆环，展开时同一枚环「解开」成一条横条——不是换个图标，
而是一条带子被拉直：带长 L = 周长 C + (条长 − C)·p，总弯曲角 φ = 2π(1 − p)，曲率半径 ρ = L/φ，
沿带子均匀采样就得到中间态。p = 0 时是半径 17 的整圆（周长 107），p = 1 时是 228 长的直线，
中间每一帧都是半径连续变大的圆弧（[帧序列](docs/morph-frames.png)：p = 0.0 → 1.0）。两端合口固定在正上方，
沿带子从起点走到终点是逆时针（上 → 左 → 下 → 右）。

**档位条**：条上四个分隔把整条分成五段，就是 Level 0–4。在条上拖一段＝选中这一整段区间（例如只圈 Level 1–3），
松手按区间套「默认标注」那套规则；在原地再点一下＝清空。左端的 ⊘ 清空，右端「高考 ⇄」换词频来源（先弹确认）。
收起成环时刻度淡出、只留一枚环——收起的时候不该露一排刺。

**AI 条**：一根细环，中心那个点表示本轮有没有真的调用过 AI（绿＝用过，灰＝没用）。展开是 300 长的细横条，
中间写「本轮 N tokens ≈ ¥0.00xx」，末尾「设置」跳 `/public/ai.html`。金额云端按 ¥2 / ¥8 每百万 token 估算；
自带 Key 拿不到服务商单价时写「按服务商计费」，不硬编一个数字。

选中区间的色段不是另画一层：它就是那条带子上的一段（`morphTrack.setRange`），所以收成环时照样跟着弯，
区间从 (1, 3) 换到 (−1, −3) 也只是这条曲线上的两个位置。

截图：[收起](docs/dock.png)、[档位条](docs/dock-level.png)、[AI 条](docs/dock-ai.png)、[篮子](docs/dock-basket.png)、
[手机上竖排](docs/mobile-dock.png)。

### 右栏：三节全摊开，可缩成两栏目录

右栏不藏着：Words / Phrases / Sentences 三节永远同时在场，各自按在原文里第一次出现的位置排。
选中什么不会过滤掉别的，只是把这一条滚进视野并高亮；点右栏里的某一条，正文也跟着跳到那一处。
联想词不另开一节，就挂在父词下面当子分支（缩进 + 一条竖线），再往下点还能长第三、第四层，
到第 4 层时未选中的联想胶囊会被禁用，免得越滚越长。

**标题不吸顶**。三节的标题就留在各自的段首，跟着列表一起滚出去。之前试过吸顶：标题要在纸面渐变
上盖一块底才能挡住滚上来的行，但渐变是按舞台这一层算的、和标题盒子里的取色对不上，怎么调都会露出一块
浅灰、还会和原位的标题叠出双影；改成裁剪内容又会在标题下留半截字。所以干脆不做吸顶，标题滚走就滚走，
右栏短，三段之间靠缩略视图和篮子也找得到。

**缩略显示**。右上角那枚方钮把右栏切成目录模式（`aria-pressed` 同步）：词和短语排成两栏、
只留词名与一条分隔，句子各占一行；太长的用省略号截断，行高固定，整页看起来是齐的。标题保持原字号。
在缩略模式里点任何一条，会先切回正常视图再滚到那一条；直接开启缩略时会回到列表顶部（`scrollTop = 0`）。

**篮子**仍然在右下坞：方块右上角挂着已选条数，展开是 320×300 的面板，按词、短语、句分组列出所有条目，
点一条＝右栏滚到那一条。一条都没选时三节各写一句怎么选（「单击文中的词」「拖选 2–4 个词」「拖选整句」）。

截图：[三节全摊开](docs/rail.png)、[缩略成两栏](docs/rail-mini.png)、[焦点条目加亮](docs/rail-focus.png)。

### 动效

克制为主，全部 0.26–0.42 秒、同一条 cubic-bezier(.22,.61,.36,1)，只做位移与淡入：

- 切换视图时整段右栏淡入上移 14px（`secIn`），列表条目按序错开 35ms（`riseIn`）
- 短语色条从底部往上「长」出来（`bandIn`，scaleY .5 → 1，origin 在底边），因为这条带子本身就是压在下半截的
- 词的高亮换色走 340ms 过渡（底色是逐档渐变的，换档时能看见整段文字一起「变色」）；句子外框是 SVG 的一条通路，换句只改路径
- 坞展开 460ms、收起 320ms（easeOutCubic），环变条是逐帧算出来的弧，不是把圆环图片拉扁；尺寸和形态吃同一根进度

### 高亮配色

正文底色同时编码两个维度：**色相＝词性，深浅＝词频档**。所以「橙的浅」和「蓝的浅」不是同一个颜色，
而同一个词性的几档只是浓淡不同（Level 0 → Level 4 逐档加深）。

| 词性 | 原色（混纸色前） | 右栏文字色 |
| --- | --- | --- |
| 名词 n. | #f3be92 橙 | #b0651c |
| 动词 v. | #b3dc9c 绿 | #4d7a32 |
| 形容词 adj. | #a6c8f0 蓝 | #2f6294 |
| 副词 adv. | #c9aeef 紫 | #6a4c9c |
| 代词 pron. | #f5bcae 粉 | #b05a41 |
| 介词/连词/限定词等 | #d7d1c7 灰 | #6f675c |
| 词性未定 | #e4ded2 浅灰 | #8b8377 |

底色不是直接填这几支色，而是按档位把原色混进纸色：Level 0 32%、Level 1 50%、Level 2 70%、Level 3 90%、Level 4 80%
（CSS 变量 `--l-base` 到 `--l-out`，用 `color-mix(in srgb, var(--pc) var(--l-x), var(--paper))` 算，
词性通过 `data-pc` 给出 `--pc`）。原色比成品饱和度高一档，是因为副词这类本来就淡的紫，
混到 32% 之后色相就看不太出来了。

**Level 4 也跟词性**：它是「208 篇真题里没出现」这个类别，不是难易档，底色仍按词性给，只在底下多一条 2px 深色短线
（`inset 0 -2px 0 rgba(122,84,76,.42)`）、配 `*` 符号——靠短线认出这是生词，靠色相认出它是什么词。

短语是一条**只压字的下半截**的浅褐带子：上边齐平（顶角直），下边两个外侧角是圆角，
跨行时折行处断开、各自收口，两行接起来看还是一条。

实现上不在 inline 元素上直接画背景——inline 背景盒的高度跟着字体度量走，做不出稳定的「上下各一半」
（试过 linear-gradient 停靠点和 background-size 撑盒，色条落点会漂到基线以下）。改成独立覆盖层：
`.band-layer` 盖在正文下面，对短语里每个 token 用 Range 取字形框的 getClientRects()，
按 top 差 <3px 合并成行片段，每个片段画一个绝对定位 div，
top = 片段顶 + 高度×0.48、高 = 高度×0.34，首片段圆左下角、末片段圆右下角。
窗口缩放和字体加载完成后会重画一遍。
单个词是整颗胶囊高亮；同时被选为词和短语时，词性色优先（信息量更大）。

### 跳词短语：头尾各留几个词，中间交给 AI 认

拖选的一段里有「开头连续 2–4 个词 + 末尾连续 2–4 个词」正好是固定搭配、中间夹着被替换的内容时，
不把整段涂成一条带子：头尾各画半高色条，中间不画，只在整段文字底下补一条虚线，表示「这一整串是一个短语」。

    take the cost of the project into account
    ▔▔take the▔▔                        ▔into account▔
    ·····················································（整段同一个短语）

规则：选中 5–12 个词、且配了 AI，才会去问一次；模型说「不像固定搭配」就退回成整句；
认出来时右栏词条写成 `take the … into account`，释义仍是 AI 给的「把…考虑在内」。
只认真正能替换中间部分的搭配——`generate tales of struggle and redemption` 这种普通动宾，模型会拒绝。

**五个档位互斥，按钮可以多选叠加**：一个词只落一档，所以点两档就是两档的并集，点「关」清空。
选「高考」来源时，Level 0–3 是 2010–2024 真题阅读+完形里出现过的词，按词频排名切成四等份；Level 4 是这 208 篇里一次都没出现的词（含词库没收录的）。

| 档位 | 含义 | 词频排名 | 符号 | 5,510 个出现过词里 |
| --- | --- | --- | --- | --- |
| Level 0 | 最常出现，默认该会 | 前 25% | 0 | 1,378 词 |
| Level 1 | 常用，先夯实 | 25%–50% | 1 | 1,377 词 |
| Level 2 | 中间一档 | 50%–75% | 2 | 1,378 词 |
| Level 3 | 最少出现，阅读里重点记 | 后 25% | 3 | 1,377 词 |
| Level 4 | 208 篇真题里没出现（含词库没收录） | — | * | — |

四等分按排名切，不按次数阈值：5,510 个词里有 2,575 个只出现 1 次，按阈值切会让 Level 3 装下一半。
同频词依次按出现篇数、年份跨度、首现年份、字母序排，同一份数据每次切出来固定。切分在 src/freq-level.js；
符号、档名仍在 src/dict.js 的 BAND_MARK / BAND_LABEL。自动标注仍剔除代词/限定词/介词/连词/助动词/情态/关系词/数词和专名。

档位左边是词频来源：「高考」与「通用」二选一。点另一个来源会先弹确认框——切换会清空当前选中的词、
短语、句子和 Level 默认标注，原文不动；点「取消」什么都不变。来源记在 localStorage，跟着草稿、清单和历史走，
选词台 URL 加 `?src=general` 也能指定。两种来源回答的不是一个问题：zipf 是「通用英语里常不常见」，
真题频次是「高考阅读里考没考过」，所以竖线信号的悬停说明也跟着来源换。

来源是个注册表，在 public/freq-sources.js：`registerFreqSource({ id, label, hint, band(base), bandDesc, freqOf })`。
现在内置 `gaokaoSource` 与 `generalSource`；以后要接「我记录过的词」这类新口径，再注册一个来源即可，
选词台的档位条、档位说明和清单页图例都会跟着走。每个词的全部考试标签仍按学段排在右栏词条下，
不占正文；没有标签的词不显示这一行——它只是标签，不再参与档位过滤。

正文底色＝词性色相 × 档位深浅：Level 0 最浅、逐档加深，Level 4 再压一条下底短线。右栏词条用四根竖线同步显示档位。
同一段文本：高考来源下 Level 0 圈 7 词；切到通用来源后，resilience / prevail 从 Level 4 升到 Level 3，
matter 仍在 Level 0、redemption 仍在 Level 4（通用词表没收录）——同一篇里两套口径的差别一眼能看出来。
切到空档位时右栏和顶部都写「这一段没有 Level 2 词」，不会静默留个空篮子。档位是区间不是单点：
按住档位条拖一段就选中连续的几档，提示写「已选 Level 1、Level 2、Level 3，已圈 6 词」；
点同一档再点一次等于关掉。
切档会重建默认标注，手工增删会被冲掉（页面有提示），短语和句子保留；换词频来源则连短语和句子一起清空（所以先确认）。

截图：[空态](docs/select.png)、[单条视图](docs/select-sel.png)、[篮子展开](docs/rail-all.png)、[点词后回到单条](docs/rail-one.png)、[Level 0 40 词](docs/mode-base.png)、[Level 1 5 词](docs/mode-low.png)、[Level 2：这段没有 Level 2 词](docs/mode-mid.png)、[Level 3 1 词（powerfully）](docs/mode-high.png)、[Level 4 10 词](docs/mode-out.png)、[Level 4 也按词性分色、底下多一条短线](docs/level-out.png)、[Level 1–3 6 词](docs/mode-multi.png)、[拖选 a good story 就是一条短语](docs/phrase-pick.png)、[考试标签（中/高/四/六/研/专四/专八/托/雅/G）与近义词](docs/exam-tags.png)。

### AI：缺释义自动补 + 句子句法标注

词库查不到的东西（ECDICT 没收录的专名、生僻词，短语基本都查不到）不再停在「待补释义」：
右栏先显示「补释义中…」，后台自动请求一次，回来换成中文并在末尾挂一个小 `AI` 标记。
词库自带的释义不走 AI、也不打标记——哪条是查来的、哪条是生成的，要能一眼分清。

选中句子进入 Sentences 后做句法标注，按 PDF 第 9 页右栏的样子：从句文字加同色底纹 + 下划线，
引出从句的词单独染色、上方一个三角箭头，句子下面一排小标签写类型、先行词和主干：

    People who generate tales of struggle and redemption … appear to have much better mental health.
           ▲
    定语从句   先行词 People
    · 修饰主语 People，说明是哪一类人
    主干：People · appear · to have much better mental health

从句只认六类：定语、主语、宾语、表语、同位语、状语；模型给出别的类型降级成「其他」，不硬套。
颜色按类型分：定语红、主语紫、宾语蓝、状语绿、表语棕、同位语青。

除了从句，还会标「考点」——高中语法体系里的常考现象，共 11 类：

    nonfinite 非谓语  tense 时态  voice 语态  agreement 主谓一致  inversion 倒装
    emphasis 强调    ellipsis 省略  subjunctive 虚拟  modal 情态  lexical 词法  pattern 句型

每条考点给类型短语（≤8 字，如「不定式作宾语」）、原文里的精确片段、触发词和一句说明，最多 5 条。
提示词里写了优先级：非谓语 > 时态语态 > 主谓一致 > 特殊句式 > 虚拟 > 词法，只标语料里真正会考的那几处。
正文里考点本体加同色下划线，触发词（to、having、would 这类）再粗一档。

配云端 key（key 只留在服务端，浏览器拿不到）：

    cp .env.example .env      # 填 DEEPSEEK_API_KEY=sk-...
    node server.mjs           # 启动时打印「AI：已配置（deepseek-chat）」

也可以不配云端，走「AI 服务」页的自带 Key（见下一节）。两者都没配时其余功能照常，
缺释义的词停在「待补释义」，句子停在「语法待标注」，页面顶部提示一次。
`DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` 可换网关或模型。

三道防线——AI 会胡说，界面不能跟着胡说：

1. 提示词只让它回 JSON，`parseJsonLoose` 剥掉代码围栏和客套话；解析失败报错，不猜
2. 句法标注要它回「原文片段」而不是下标，服务端用 `indexOf` 落位；对不上原文的从句整条丢弃（接口返回 `dropped` 计数），
   与其把颜色画到错的字上，不如少标一个
3. 区间重叠时按「考点触发词 > 从句标记词 > 考点本体 > 从句本体 > 先行词」逐字符定优先级（`segmentMarks`），
   不会因为重叠把整条从句或整条考点丢掉

结果落盘缓存到 `.cache/ai/<sha1>.json`，浏览器 localStorage 另存一份，刷新页面不重复打接口。

缓存是「请求 → 响应」的，改了 mock 或换了提示词要记得清 .cache/ai 再测，否则命中旧响应会以为没生效
（这次的探针就在这上面栽过一次：释义返回空，其实是缓存里存的是更早的旧答案）。

#### 重做：换更强的推理，还不吃旧缓存

右栏每一条的 ↻ 是「这条不对，重问一遍」。它不是把同一个请求再发一次——那样只会拿回同一个答案：

- 先作废这条（词：删掉缓存释义和「问过没拿到」的记录；句：删掉标注），再带 `retry: 'bad'` 重发。
- 服务端见到 `retry` 就绕开磁盘缓存（命中缓存等于把旧答案原样端回来），顺序是：
  ① 换成 `DEEPSEEK_RETRY_MODEL`（默认 `deepseek-reasoner`，非官方端点不默认上）重试，温度 0.35、max_tokens 至少 1400；
  ② 这个模型被拒（400/404/422）就退回原模型并带 `reasoning_effort: high`；
  ③ 还不认就退回普通 json 模式。
- 请求体里追加一条系统指令说清上一轮哪里不够（`RETRY_HINT`：`miss` 是漏了条目，`bad` 是判错），
  否则模型会把同一个答案再吐一遍。
- 自动补漏走同一条路：一轮里没拿全的条目会以 `retry: 'miss'` 再问一次；同一条最多自动补问 2 次
  （`RETRY_MAX`），之后认了，不再反复烧 token。
- 自带 Key 没有「更强的模型」这一层：`postChat(..., { retry })` 只加提示、加温度、尝试 `reasoning_effort`，
  服务商不认时同样逐级降级（见 `public/ai-config.js`）。

离线自测（不需要真 key）：

    node scripts/mock-llm.mjs     # 假模型，5399，按 OpenAI 协议回固定的释义与语法
    node scripts/e2e-ai.mjs       # 假模型 + 真 server + 真 Chrome，16 项断言

截图：[缺释义自动补](docs/ai-gloss.png)、[句子句法标注](docs/ai-sentence.png)、
[定语从句 + 不定式作宾语 + 先行词](docs/gram-parts.png)、[纸面上的语法标签](docs/sheet-gram.png)。

AI 现在还做不到的：一个词只按首次出现的语境给一个义项（多义词在别的句子里的义项不会分开）；
语法是「一层区间 + 标签」，不给成分树，也不做跨句的时态呼应分析；考点最多 5 条，长句里可能漏标。

### 用自己的 Key（BYOK）还是用云端

应用页顶栏有「AI 服务」入口（`/public/ai.html`）。两种模式共用一套请求格式，只是谁付钱、
Key 放在哪里不同：

| | 云端 | 自带 Key（BYOK） |
| --- | --- | --- |
| Key | 服务端 `.env` 的 `DEEPSEEK_API_KEY` | 用户在自己的浏览器里填，存 `localStorage` 的 `ai-provider-v1` |
| 登录 | 必须 | 不必须 |
| 扣费 | 按 token 折算成积分，每次响应带 `charged` / `balance` | 不扣积分，响应带 `usage`：prompt / completion / total tokens，填了单价再给 `costYuan` |
| 缓存 | 服务端 `.cache/ai/` 共享 | 完全不读写共享缓存 |

设置页预置了 DeepSeek、OpenAI、Moonshot、智谱 GLM、通义千问、OpenRouter、硅基流动、Ollama 和「自定义」。
选预置会填好 baseUrl / model（DeepSeek 还带 ¥2/¥8 每百万 token 的单价），也可以手改任意 OpenAI 兼容地址。
每个服务商一条记录：`{ id, label, kind, baseUrl, model, apiKey, priceIn, priceOut }`，`normalizeProvider()`
校验协议、去掉尾斜杠、限制字段长度；`providerHost()` / `isPrivateHost()` 给服务端做私网判断。

**自带 Key 不经过本应用后端**。`public/ai-config.js` 的 `callAi()` 一旦发现当前有 BYOK 服务商，
就在浏览器里直接 POST 到 `${baseUrl}/chat/completions`，带 `Authorization: Bearer <key>`；
返回的释义、语法、短语、译文、挖空对齐都在前端用和云端同一套 `src/ai.js` 校验函数处理。
所以纯静态托管的 PWA 也能用全部 AI 功能，不需要 Node 进程。

浏览器直连有两个现实约束：

- **CORS**：服务商必须允许来自本站的跨域请求。DeepSeek、Moonshot、通义、OpenRouter、硅基流动实测可以；
  OpenAI、智谱目前不带 CORS 头，需要自建代理或等它们开放。被拦时页面会直接说「浏览器直连失败：可能不允许跨域」。
- **Key 暴露面**：Key 存在浏览器 localStorage，页面上的任何脚本（包括第三方脚本或 XSS）都可能读到；
  这是 BYOK 的固有权衡，设置页已写明。不要在有不可信脚本的页面里保存 Key。

原来的服务端代理仍保留：`POST /api/ai` 的 body 可以带 `provider` 字段，`handleAi()` 把
`provider.kind === 'openai-compatible'` 视为 BYOK，不查登录、不查积分，用这个 base/model/key 调
`/chat/completions`；没有 Key 时只放行 localhost（给 Ollama）。返回体用 `mode: 'byok'` 或
`mode: 'cloud'` 区分。云端模式仍按积分结算。

设置页在手机上也是单列（[docs/mobile-ai.png](docs/mobile-ai.png)）。

纯静态模式的样子：[选词台](docs/select.png)、[手机上的选词台](docs/mobile-select.png)、
[AI 服务页：云端标「接口预留」](docs/ai-local.png)。

**安全边界**。Key 只存在本机 localStorage，不上传、不写库、不进日志；浏览器扩展或 XSS 仍可能读到，
所以设置页把这句话写在表单上方。公网部署时，来自非本机 IP 的 BYOK 请求如果指向 `127.0.0.1`、
`10.x`、`192.168.x`、`172.16–31.x`、`::1` 等私网地址，会返回 `400 private-provider`，
避免把服务端当成内网跳板；桌面端/本地开发仍可连本机 Ollama。


### 相近词联想

选了一个词，往往还想把同一个词族的、近义的、一考就混的一起带上。右栏每个词条下面现在挂一排小胶囊：

    prevail
    vt. 获胜，流行，盛行
    同族 prevailing prevalent prevalence predominant preponderance
    相关 hold rule obtain

    近义 / 同族 / 反义 / 相关  四类，点一下即加入选中，再点一下取消（打勾的是已选）

几条刻意的规则：

- **不在正文里的词也能加**。这类条目在右栏挂一个「联想」小标，正文里不产生高亮——它本来就不在文中，
  不能假装是这篇文章的词。既在正文里又被联想加入的，就当正常选中处理，走正文高亮那条路。
- **只有「近义」是双向的**。「相关」是 WordNet 义项层面的牵扯，单向记录：champion 的第一义项会把 hero 扯出来，
  反过来记录就会污染。宁可少一条边，不多一条噪音。
- **同族要词干对得上**（前缀重合 ≥ min(4, max(3, ⌊长度×0.55⌋))）。不设这道闸，resilience 会带出 bounce / live / spring
  ——那是「义项相关」，不是同一家族。
- **每类有上限**：近义 6、相关 3、同族 5、反义 3。右栏是窄栏，列到第七条就已经在挤正文了。

数据来自 [WordNet 3.1](https://wordnet.princeton.edu/)（经 npm 包 wordnet-db 取得，35 MB 原始库），
与 ECDICT 的中文释义交叉验证：中文释义的二字 bigram 有交集才算「近义」，只有 WordNet 义项关系的降级为「相关」。
重建：

    npm pack wordnet-db --pack-destination /tmp && tar xzf /tmp/wordnet-db-3.1.14.tgz -C /tmp
    node scripts/build-rel.mjs /tmp/package/dict /tmp/ecdict-pkg/package/assets/ecdict.csv

产出 src/data/rel.json（569 KB）：11243 个词有数据，9310 个词至少有近义/同族/反义之一，
其余是词表里有、WordNet 里没有独立义项的词（flawed、redemption 这类）。

### 层级：由词延伸下去，一层压一层

联想进来的词不平铺，挂在来源词下面，形成可以打印出来的词族树：

    resilience
      名词 弹回，有弹力，恢复力
        同族  resilient   形容词 弹回的，有弹力的
             由 resilience 延伸 · 第 2 层
               相关  live  （活的，生动的）
                    由 resilient 延伸 · 第 3 层
                      同族  living  （生活，生计，生存）
                           由 live 延伸 · 第 4 层

- 每条选中词记一个 via = { rel, from }，指回它是从哪个词、哪一类关系延伸过来的；正文里本来就有的词 via 为空，
  是根。层号由 via 链往上数，根算第 1 层，所以第一条延伸显示「第 2 层」。
- 每层缩进 + 一条竖线，层号与关系写在词条下面，打印时照样保留；子词条字号逐层收一点（18 → 16.5 → 15 px）。
- 最多延伸 3 层（MAX_REL_DEPTH）。到第 4 层后，未选中的胶囊变灰不可点，免得清单被无限拖长——
  真需要就把它当新根，重新起一棵树。
- 父词条被 × 删掉，它下面的子词条不会跟着消失，而是回落成根（via 指向已不在的词时按根渲染），
  免得删一个词连带丢一串。

### 打印

浏览器直接打印（⌘P）就是纸面版：隐藏左上角导航、右下按钮坞、重做/× 按钮、词频竖线和联想胶囊，三节全部展开，
文章在上、Words / Phrases / Sentences 依次在下，词条按「词一栏 + 释义紧跟」排，层级缩进保留，
句子在纸面显示全文而不是屏幕上的截断版。

短语色条是覆盖层，坐标按屏幕算，打印重排后必然错位，所以纸面不画它——短语仍然出现在 Phrases 一节里。

- 屏幕上的三层词树：docs/rel-tree.png
- 打印出来的一页（A4、110 dpi）：docs/print-tree.png；原始 PDF：docs/rel-tree.pdf

截图：[相近词胶囊](docs/rel.png)、[点一个联想词之后](docs/rel-picked.png)。

## 考查内容（选词与考查分开）

选词台点「生成清单」不再直接出纸，而是先进考查编辑器 /public/exam.html。理由是这两件事本来就不该绑在一起：
选词台在挑「值得背的词」，考查编辑器在定「这一份到底考什么、怎么考」。词选得粗没关系，
到这里还能改成自己的版本。

### 数据是独立的一份

进页面时把选词台的清单（sheet-v1）克隆一份存成 exam-v1，之后所有编辑只写 exam-v1。
改词、加词、删词、改释义、加短语、改句子，都不会回头影响选词台；从选词台再点一次「生成清单」，
exam-v1 会被清掉重新克隆——这是有意的：换了内容，上一份的勾选也就没有意义了。

克隆时按 via.from 做一次 DFS，保证「根词在前、延伸词紧随」，与纸面顺序一致。

### 义项：默认两条，其余标灰

一个词的义项不是「一段文字」，而是一排小胶囊，每个都能单独开关：

    prevail
    vi.  [获胜] [流行] [盛行] [＋]

- 默认只选前两条（清单纸面也印这两条），第三条起默认**不选**，字色压到灰
  （实测选中 rgb(43,38,33)、未选 rgb(162,150,138)），能看见、但不占版面。
- 点一下灰色的就把这条义项加进清单，再点一下退回灰色。至少留一条选中的，不然这个词就没意义可背了。
- 点末尾「＋」就地开一个输入框加自己的义项；双击任意一条就地改字，清空即删。
- 选中的义项才进考查：英译中时只给选中的义项留空位，没选的既不印也不考。
- 数据模型是 [{t, on}]，旧数据（纯字符串数组）读进来时自动按「前两条选中」迁移，
  用户以前编辑过的 exam-v1 不会因为升级而丢失。

### 任何一步都能补 AI

AI 不是选词台的一次性按钮，是三个页面共用的能力：

- 选词台：拿到 AI 状态就补短语释义（首屏渲染常早于状态探测，所以状态一到就再排一次队）。
- 考查编辑器：进页面就补齐缺词义、缺短语释义、缺句子译文、缺语法标注；之后改词名、粘贴新句子、
  加一行，都会防抖 0.8–1.2 秒再补。补的时候正在输入框里打字就不重绘，等失焦再更新，免得跳光标。
  补完如果已经进到「勾选考查」且一处都没勾，按当前方向补一次默认勾选。
- 清单页：直接打开（没走编辑器）时，缺的义项、短语释义、句子译文、语法也自己补，补完把
  sheet-v1 写回去再重排一次，所以纸面不会带着「待补释义」印出去。

### 两步：先改内容，再勾选考什么

**第 1 步 改内容**：每行是一个可编辑的输入框，透明底、聚焦才显边框，看起来仍像一份清单而不是表单。
词、词性简写、释义（一排可点的义项胶囊，见上一节）都能直接改；短语改英文和中文；句子是整段 textarea。
词改名时会沿着 via 把挂在它下面的延伸词一起指到新名字上；删词时把它的勾选一起清掉，
子词不跟着消失，而是回落成根。每段末尾有「+ 加一个词 / 加一个短语 / 加一个句子」。

**第 2 步 勾选考查**：确认后点右下那颗「勾选考查」，内容变只读，出现题面方向。可以考的「一处」是：
一个英文词、一个中文义项、短语的英文或中文、整句。方向并成一颗按钮，点一下在两种默认勾选之间翻：

- 中译英：所有英文词位都勾上，中文释义留作题干。
- 英译中：所有中文义项都勾上，英文词留作题干。

点和弦一样，点一下取消、再点一下勾回，一个词可以同时勾英文和某一个义项（既考拼写又考那一条义项），
勾住的部位用灰色虚线框出来——虚线是「这个要考」，实线框是输入框，两者不会混。
右下那颗统计胶囊写着「N 词 · N 短语 · N 句」，点开面板里有词 / 短语 / 句三行计数、
「已勾选 N 处」和全选 / 全不选。句子的勾选不分方向，只有挖空 / 不挖两种。

点「生成清单」才写回 sheet-v1（带 marks 数组），跳到默认的默写版；勾错了从左上角那颗「考查」退回去改
（沿着走过的路退，不是写死跳转）。

### 清单页怎么吃这份勾选

有 marks 时清单页不再自己猜问法，一切按勾选来：

- 英文词位没勾 → 词照印，只考释义；中文义项没勾 → 释义照印，只考拼写；两半都没勾 → 整条原样印出来当复习。
- 勾了某个义项时，那条词的全部义项都要印（勾住的可能是第 3 条），所以此时不显示「+N」折叠按钮。
- 一条词的义项全勾 → 合并成一条长横线，而不是「____；____；____」，横线宽度按 1em/字、上限 9.5em；
  逐条勾才逐条给空位。上限是被排版逼出来的：13em 会让半栏放不下，空位折到下一行去。
- 短语按 :en / :zh 两个键分别挖；句子按 uid 整体挖或不挖，句子里挖哪些词仍看清单里勾过英文的词。
- 有 marks 时词条不能再点着翻方向（翻方向是没进编辑器时的临时手段，两者同时存在会打架）。

- 第 1 步改内容：[考查内容编辑](docs/exam-edit.png)
- 第 2 步中译英（英文词被虚线框住）：[exam-mark](docs/exam-mark.png)
- 第 2 步英译中（中文义项被虚线框住）：[exam-pick](docs/exam-pick.png)
- 混选一个词的两半：[exam-mixed](docs/exam-mixed.png)
- 按勾选生成出来的默写清单：[exam-dict](docs/exam-dict.png)
- 这份清单打印出来的纸面（只印选中的义项、不带按钮）：[exam-print](docs/exam-print.png)
- 清单页自己补 AI 之后：[sheet-ai](docs/sheet-ai.png)

## 清单页（背诵清单，A4 双栏）

考查编辑器点「生成清单」，数据（buildSheet + marks）写进 sessionStorage 的 sheet-v1，跳到 /public/sheet.html。
排版页自带浏览器打印：⌘P 就是纸面，A4 纵向、双栏、默认单页（装不下会自动接页，见「自动排版」）。

### 两级：第三、四级都压到第二级

屏幕上的词树可以有四级，纸面只留两级：根词一级，所有延伸词不论几层都算第二级，
字号用 --fs2（比一级小 1pt），缩进 9pt，关系行照写「同族 · 由 resilience · 第 3 层」——
层号不丢，但不再逐级缩进，因为纸上缩四级就只剩一条窄缝了。

### 词性用英文简写，释义默认两条

n. / v. / adj. / adv. / pron. / det. / prep. / conj. / num. / aux. / modal. / rel. / interj.，
vt/vi 归成 v，a 归成 adj。ECDICT 的释义按行拆义项。

印哪几条由考查编辑器里的「on」决定：没进过编辑器时按默认（前两条），进过就照勾选印，
没选中的义项连灰字都不出现。所以纸面上看到的两条，是「选出来的两条」，不是「掐掉的两条」。
没有任何义项选中/查不到释义时仍走 AI 补，补出来的条目带 AI 标记。

### 词频符号：0 / 1 / 2 / 3 / *

每个词名右上角有一个小号符号，跟选词台同一套：0 Level 0、1 Level 1、2 Level 2、3 Level 3、* Level 4
（当前来源里没有：高考＝208 篇真题没出现，通用＝词表未收录）。
档越高颜色越深，纸面一眼能分出「该会」和「该背」。页首那行小字末尾带图例，图例文案随清单的词频来源变：
高考来源印「真题词频 0 Level 0 · … * Level 4」，通用来源印「通用词频 0 Level 0 · … * Level 4」。

符号挂在数据里每个词的 band 字段上，按选词台当时的来源算好，跟着清单走（清单 payload 里的 `freq` 字段记着来源）。
默写清单里被挖空的词位不印符号——「0 或 *」本身就是提示；给英文写中文（词留在纸上）时符号照常出现。
老清单没有 `freq` 字段时按「高考」处理。

### 中线规则

每栏内部分成左右各一半：

- 词宽 + 缩进 不超过栏中线，且释义宽度不超过半栏 → 词与「词性 + 释义」同一行。
- 超过中线 → 词自己占一行，释义从下一行的中线位置开始，仍然对齐。

实现是 .line 用 grid 两列 50% + 1fr，换行时把 .ent 打上 data-wrap="1"，.line 改 block、
.g 加 padding-left: 50%。判断换行用离屏量尺（#ruler）里的 span 量真实字宽，
不用 scrollWidth 之类的近似值。踩过的坑：词宽必须只量词本身（<span class="wt">），
不然「同族 · 由 resilience」这行灰字会被算进词宽，所有带延伸关系的词都误判换行。

### 句子

句子块给出原文（保留语法高亮：关系词红、从句淡红底、先行词下划线）、AI 译文、
从句类型与先行词、「主 + 谓 + 宾」主干。译文并发请求，逐句缓存，缺译文时显示「译文中…」，
不会因为一句失败就卡住整页。

### 自动排版

默认排一页。一轮一轮往下试，直到内容装进一页：

| 顺序 | 参数 | 取值范围 |
| --- | --- | --- |
| 1 | 字号 | 10.5 → 10 → 9.5 → 9 → 8.5 pt |
| 2 | 行距 | 1.6 → 1.52 → 1.44 → 1.36 → 1.30 |
| 3 | 词距 | 2.1 → 1.6 → 1.2 pt |

字号每档配全部行距、行距每档配全部词距，第一组装得下的就用它（5 × 5 × 3 = 75 组全试一遍，一次重排几十毫秒）。
分区标题不会单独落在栏底（分栏时若切点正好停在标题前，就往下推一个节点）。

**最小档也装不下，就接页，而不是留白断掉。** 取 8.5pt / 1.3 / 1.2pt 这组最小配置，
把所有条目按顺序流进栏，装满一栏换下一栏，两栏成一页，再不够就克隆出一页接上；
第 2 页起页脚写「第 2 / 3 页」，标题后面加「（续）」。右下「一张纸」面板里的统计改成「共 N 页」，
同时顶部提示：「一页放不下，已按最小字号（8.5pt / 行距 1.3）自动排成 N 页。若能接受，直接打印即可；
想压回一页，建议按词或句拆成两张清单。」打印时每页 page-break-after，不会把两页印在一张上。

实测容量：常见词条一页 100–105 条（A4、双栏）；100 条会压到 9pt/1.3/1.2pt，占版面 98%；
200 条自动排成两页（两栏高度 912/914、914/914，没溢出）。

- 屏幕：[清单页](docs/sheet.png)、[带词频符号的背诵清单](docs/sheet-band.png)
- 纸面（A4、110 dpi）：[清单打印稿](docs/sheet-print.png)，[带词树的一页](docs/sheet-tree.png)
- PDF：[docs/sheet.pdf](docs/sheet.pdf)、[带符号的背诵清单](docs/sheet-band.pdf)
- 装不下自动接页：[两页的清单](docs/sheet-multi.png)，[同 PDF](docs/sheet-multi.pdf)

入口文件：public/sheet.html（结构）、public/sheet.css（纸面与中线）、public/sheet.js（取数、两级压平、排版求解）。

## 默写清单（同一份数据，换一种问法）

清单页右下那颗「一张纸」面板里切「背诵 / 默写」（地址上就是 ?mode=dict）。两份清单同源同序，只是把「看」换成「写」，
排版器、分栏、自动缩放、接页都复用同一套，所以默写版一样是 A4 双栏、能一页就一页。

从考查编辑器过来的清单带着 marks，那就一切按勾选来（见上一节），下面这套按词频猜默认问法的规则只在
「直接进清单页、没经过编辑器」时生效。

### 默认问法由词频决定

词频用 [wordfreq](https://pypi.org/project/wordfreq/) 的 zipf 值（不是 ECDICT 的 frq——那个是通用语料排名，粒度粗）。
zipf 越高越常见：the 7.72、know 6.09、everyone 5.46、hero 4.67、tale 4.28、resilience 3.57。
本项目拿 4.6 当「常见词」的分界：

- 初中词（tag 含 zk）→ **中写英**。
- 其余词 zipf ≥ 4.6 → **中写英**：给出词性和中文释义，英文词位留空，考拼写。
- zipf < 4.6（含查不到词条的）→ **英写中**：给出英文，中文释义处留空，考认义。
- 没有 zipf.json 时退回旧口径：ECDICT 频次 1–1500 算中写英。

规则写在 src/dict.js 的 examDir() 一处，将来改用真题频次判定时只改这里。想改哪一条，两处都能点：
选词台右栏现在不显示问法（那里把义项全展开，已经够挤了），问法只在清单页上点词条翻，翻完立刻重排；
考查编辑器里则由右下那颗方向钮定默认（点一下在「中译英」「英译中」之间翻）。注意：Level 0–4 已经改用当前词频来源的四等分（默认高考真题），但这里的默认问法暂时仍用
wordfreq zipf（4.6 分界），两套口径还没合并；下一步可以改成「真题出现 ≥ N 次」。

### 长句挖空：默认留几个，其余逐词点

句子只留原文，语法标签与主干在默写版里不印（那些等于送答案），译文整句印——被挖掉的地方在译文里画下划线。

先说默认：一句最多留 3 个「清单里的词」+ 2 个介词/代词/关系词，写死在 src/blanks.js 的
MAX_WORD_BLANKS / MAX_FUNC_BLANKS。清单词按档位从难到易挑（Level 4 > 3 > 2 > 1 > 0），同档按出现顺序；
冠词、助动词、情态词这类纯语法词即使被选中也不当实词挖。上限一是不让长句变成一片横线，
二是横线越多译文越难读。早先按「清单里的词全挖 + 介词代词全挖」出过一张筛子似的默写页，就是这个原因改的。

要动就逐个点：每句末尾有「整句」开关（这句进不进清单），句子里的每个词又是单独一个按钮，
点一下挖、再点一下不挖。第一次点某句的某个词时，先按上面的默认口径落成显式勾选，再翻转你点的那个；
显式勾选之后不再受 3+2 约束。「全选」是例外，它会把整句每个词都勾上——那是你明说要全挖。
「一张纸」面板里的「介词代词留空」只影响没逐词勾过的句子。

清单页（默写）照这份勾选挖：

- 勾过的词在句中出现就挖掉；如果是变形（prevailed），后面跟一个原形提示（prevail）。
- 一个词都没勾的句子按原样印，不会印成一片空白。
- 译文仍由 AI 译，但不再把字换成占位符：align 任务（提示词 v7）先给完整中文，再给
  spans: [{ i, text }]，text 必须是从译文里原样截取的连续片段，一个字不能改。程序按 text 在译文里
  定位（不信模型给的下标），越界、重复、互相重叠的都丢掉。所以译文一个字都不会少，只是其中几段落到了
  下划线。模型一个片段都没指认出来时，退回完整译文、不画下划线，不挡住打印；也允许只指认一部分。
  实测：`那些从自身经历中创作出奋斗与救赎故事的人，似乎心理健康状况要好得多。`（四个空指认了四段）

空位宽度是按手写字算的：英文一字母 0.75em（4–17em），中文一字 1.5em（6–7.5em）；
词条里的空位不参与「超中线换行」判断，免得一条词被拆成两行。

### 纸面不带答案

按需求定了不印答案：纸面只出题，答案在屏幕上把鼠标停在空位上能看到（title 提示）。
以后若要做，单独一页答案比倒排页脚更稳——现在支持接页，多一页不会把题目挤掉。

- 屏幕上的一页：[默写清单](docs/dict.png)
- 句子里逐词勾选：[挖 who / generate / struggle / their](docs/exam-sent.png)
- 译文里的下划线：[五个空、译文完整、其中五处带下划线](docs/dict-fix.png)
- 真实模型跑的一页：[3 个空、译文完整、下划线落在指认的字上](docs/dict-real.png)
- 纸面上的语法标签：[短语 + 句子的语法 chip](docs/sheet-gram.png)

## PWA 与竖屏

安卓、Windows、macOS、iOS 都按 PWA 安装，不再做 Electron/Tauri、APK 或 IPA 安装包。
站点需要 HTTPS；`localhost` 只用于本机开发。装好后是独立窗口，有任务栏 / 程序坞 / 主屏幕图标——
但它仍然是一个托管的 Web App，不是把 Node 和 SQLite 打包进桌面的本地程序。

### 各平台怎么装

| 平台 | 浏览器 | 安装方式 |
| --- | --- | --- |
| Windows 10/11 | Chrome / Edge | 地址栏右侧的安装图标，或菜单 →「安装 Folio」/「安装应用」；也可以打开左上角设置 →「安装应用」 |
| macOS | Chrome / Edge | 同 Windows，地址栏安装图标或菜单 →「安装应用」 |
| macOS | Safari 17+ | 菜单栏「文件」→「添加到程序坞」；`public/pwa.js` 会在未安装时提示 |
| Android | Chrome / Edge | 菜单 →「安装应用」/「添加到主屏幕」；支持 `beforeinstallprompt` 时设置里显示「安装应用」 |
| iOS / iPadOS | Safari | 分享 →「添加到主屏幕」；必须用 Safari，iOS 上的 Chrome 不能装 PWA |

### 实现

根目录 `manifest.webmanifest` 管应用名、图标、`start_url`、shortcuts 和 `orientation: any`（桌面不锁竖屏）。
根目录 `sw.js` 先缓存 45 个壳文件（装壳不等待词库）；6 份词库约 7MB 在激活后由页面发消息后台补：导航 network-first，词库 stale-while-revalidate，
`/api/*` 永不进缓存。`public/pwa.js` 注册 Service Worker，接 Chromium 的 `beforeinstallprompt` 显示安装按钮，
并给 iOS / macOS Safari 出手动安装提示。`public/offline.html` 是断网兜底页。图标在 `public/icons/`，
含 32、64、192、512、maskable 和 apple-touch-icon；图形是两张叠起来的纸、四色标注条、红色语法三角和填空题虚线，不含文字。五个页面都加了 `apple-mobile-web-app-capable`、`theme-color`、
`apple-touch-icon`。改前端后要升 `sw.js` 里的 `CACHE` 版本号，否则老壳会继续用缓存。

### 纯静态托管：后端可选

同一套前端可以只当静态站点放在任何 HTTPS 主机上（Nginx、对象存储、GitHub Pages 的静态部分都行）。
根目录 `index.html` 跳到 `/public/select.html`；`public/runtime.js` 启动时请求一次 `/api/health`（1.2 秒超时），
连不上、404、返回 HTML 都判定为「本地模式」：

- 入口和完整模式一样：直接进空白选词台；历史抽屉与设置都在，没有登录、积分、套餐入口。
- 历史、账号、云端 AI 的接口代码都还在，只是静态站没有后端可调。
- AI 服务页把「云端 API」标成「接口预留」并禁用；用户加自己的服务商和 Key 后，
  `public/ai-config.js` 会让浏览器直接请求服务商，不经过 `/api/ai`，见上一节。
- 清单页、考查编辑器、选词、排版、打印、PWA 安装全部照常；历史只存本机 localStorage，不显示积分。

后端接口没有删，部署 `server.mjs` 后同一份前端会自动回到云端模式：
`/api/health`、`/api/ai`、`/api/ai/status`、`/api/auth/*`、`/api/me`、`/api/history*`、`/api/billing/*`。
接口清单和请求/响应形状见 [docs/API-INTERFACES.md](docs/API-INTERFACES.md)。

静态托管的注意点：

- 必须 HTTPS（Service Worker 和安装都要求；`localhost` 例外）。
- 静态站不能把 `/api/*` 重写成 `index.html` 并返回 200，否则 `runtime.js` 会误判成有后端；
  最好让 `/api/*` 返回 404，或直接不配这条回退。
- 静态模式下没有服务端缓存；历史与 Key 都只存在当前域名的 localStorage，换域名或清站点数据就会丢。

### 发布静态包

    npm run build:static

产物是根目录 `dist-static/`（约 8.2MB，含 7MB 词库），只放前端、词库、`sw.js`、`manifest.webmanifest`、`_headers`、`404.html`、`robots.txt`；
不含 `server.mjs`、`data/`、测试和文档。`_headers` 给 Cloudflare Pages / Netlify 用：CSP 只允许本站脚本、`https:` 的模型接口和本机 Ollama，
`/sw.js` 强制 `no-cache`，词库缓存一天。

部署时把 `dist-static/` 作为站点根目录，不要放在 `/folio/` 这类子路径：页面里的 `/public/...`、`/src/...` 和 manifest 的 `scope: "/"` 都按根路径写死。
Cloudflare Pages 可以连仓库、构建命令填 `npm run build:static`、输出目录填 `dist-static`；Netlify 可以拖拽 `dist-static`，或 `netlify deploy --dir=dist-static --prod`。
GitHub Pages 的项目页是 `/<repo>/` 子路径，不适合直接放这一版；要用 GitHub Pages 得先改所有绝对路径和 manifest scope。

静态主机不应把未知路径回退成 `index.html` 并返回 200：`/api/health` 必须 404，否则 `public/runtime.js` 会以为后端存在。
`_headers` 不是所有主机都支持；如果主机忽略它，至少要保证 `/sw.js` 不被长缓存，否则更新发不出去。

更短的上线步骤、核对命令和 Cloudflare Pages / Netlify 命令见 [deploy/static/README.md](deploy/static/README.md)。

### 手机排版

三个页面都有手机断点，先把「能不能读、能不能点」解决：

- 选词台（`@media screen and (max-width: 760px)`）：屏幕竖着切成上下两半，上半是原文纸面，下半是
  Words / Phrases / Sentences 右栏，各占 `1fr`；两边各自滚动，选中词条时不用把正文滚到底。
  底栏没有了：五个方块竖着贴在右下角（间距 8），点一下向左展开成条或面板，展开后仍在视口内，
  再点一下或点页面别处收起。390×844 实测纸面与右栏各 316px 高、
  横轴没有溢出（`scrollWidth = innerWidth = 390`），正文 17.5px / 1.6 行高。

  手机上不再依赖浏览器自带的选字：长按或横向拖过单词会走自己的 pointer 选择，拖 2–4 个词出短语、
  拖整句出句子；竖向滑动仍然交给页面滚动。
- 考查编辑器（`@media (max-width: 720px)`）：词条由「英文 34% + 词性 + 义项」改成上下堆叠，
  义项整行换行；顶栏的「全选 / 全不选 / 改内容 / 生成清单」分两行，不挤成一条。
- 清单页（`@media screen and (max-width: 760px)`）：A4 纸变成单栏阅读视图，`run()` 跳过两栏求解，
  直接 10.5pt 单栏排，底部写「手机单栏预览 · 字号 10.5pt」；点「打印 / 导出 PDF」时先给 `body` 加
  `print-a4`，把页面按 A4 双栏重排，再调 `window.print()`；`beforeprint` 走同一个入口，`afterprint` 移除
  这个 class 再切回手机视图。此前只设 `printing` 标志、没先切 A4，`run()` 量到的是手机单栏高度，
  会把 9 条拆成 5 页，每页只剩一两条；现在同一份 9 条实测 `Page.printToPDF` 为 1 页 A4
  （594.96 × 841.92 pts）。纸面也会隐藏顶栏、AI 登录 toast 和底部提示。也就是说「手机看」和「打印出来」
  是两套排版，不是把 A4 缩到手机屏上。

手机截图：[选词台](docs/mobile-select.png)、[抽屉](docs/mobile-hist.png)、[考查编辑器·改内容](docs/mobile-exam.png)、
[考查编辑器·勾选](docs/mobile-exam-mark.png)、[清单页单栏](docs/mobile-sheet.png)、
[手机打印出来的一页 A4](docs/mobile-print.png)、[AI 服务设置页](docs/mobile-ai.png)、
[iOS 安装提示](docs/mobile-pwa.png)（390×844）。

桌面安装入口在抽屉右上角设置 →「安装应用」：[设置](docs/settings.png)（1467×825）。

### 边界

- 安装和 Service Worker 需要 HTTPS。iPhone 不能从 `http://192.168.x.x:5173` 这种局域网地址安装，
  上线前要有域名和证书（Nginx + certbot 即可）。
- 壳和词库能离线打开、离线查词，历史也在本机；AI 调用要联网到服务商（BYOK）或本应用后端（云端），云端登录与积分要后端。
- 数据属于当前域名；换域名或清浏览器站点数据，历史和自带 Key 都会没。Key 存 localStorage，不是 Keychain。
- 没有推送、没有后台任务；iOS 的 PWA 也不能像原生一样常驻，系统可能在空间紧张时清掉缓存。
- 如果要「完全本地、不依赖服务器」的版本，PWA 做不到，得另做本地 Node 或原生客户端。

## 目录

    src/lexicon.js      词表数据：闭类词、不规则变化、常用动/名/形词基、缩写表、覆盖表
    src/lemmatize.js    lemmatize(surface, { dict }) -> { base, pos, form, rule, ... }
    src/tokenizer.js    段落/句子/token/文档聚合/词表/短语
    src/dict.js         createDict({ gk, lemma, words, zipf })：查释义、形变、标签、词性、旧 zipf 兜底档
    src/freq-level.js   把 exam-freq.json 里出现过的词按词频排名切成 0–3 四等份
    src/ai.js           提示词、返回校验、片段落位（segmentMarks），服务端与浏览器共用
    src/providers.js    AI 服务商预置、配置校验、费用估算、本机/内网地址判断
    src/data/           gk.json（高考词条）/ words.json（带标签词）/ lemma.json（形变表）
                        rel.json（相近词）/ zipf.json（wordfreq 词频，14704 词）
                        exam-freq.json（2010–2024 真题阅读+完形词频，5510 词）
    scripts/sources/    tem4.json / tem8.json（KyleBing 专四、专八词表，已裁剪）
    scripts/build-dict.mjs  从 ECDICT 原始 CSV + TEM 词表生成前三份数据
    scripts/build-rel.mjs   从 WordNet + ECDICT 释义生成 rel.json
    scripts/build-zipf.py   从 wordfreq 的 msgpack 生成 zipf.json
    scripts/build-exam-freq.mjs  从高考真题 JSONL 统计阅读+完形词频，生成 exam-freq.json
    scripts/exam-freq-report.mjs 查看真题词频的覆盖率、年份分布与高频词
    THIRD_PARTY_NOTICES.md  词库数据的来源与许可全文
    src/credits.js      价格、积分换算、套餐与充值包
    src/auth.js         scrypt 密码哈希、会话 token、cookie、邮箱校验
    src/db.js           数据库选择：优先 node:sqlite，缺省退到 JSON 文件库
    public/local-history.js  本地历史索引（localStorage），抽屉与清单页共用
    public/plain.css    平铺页外壳：AI 服务、法律信息、离线页共用的一张纸
    public/account.*    应用页顶栏的积分挂件 + AI 401/402/扣分/BYOK tokens 提示
    public/ai.*         AI 服务设置页（云端或自带 Key）
    public/ai-config.js  ai-provider-v1 的读写、当前服务商、callAi（BYOK 浏览器直连 / 云端回落）
    public/runtime.js   探测 /api/health，决定完整模式还是纯静态模式
    public/theme.js     主题工具（evs-theme-v1，当前只被法律页初始化）
    public/legal.js     法律页的主题初始化（CSP 不允许内联脚本）
    index.html          静态站入口，跳到 /public/select.html
    deploy/static/      静态托管用的 _headers、404.html、robots.txt
    scripts/build-static.mjs  生成 dist-static/（只含可公开的前端与词库）
    docs/API-INTERFACES.md  后端接口清单与静态托管要求
    public/             最简网页（textarea + 词表 + 短语 + 逐句标注）
    public/select.*     选词台（标注、拖选、右栏、联想层级）
    public/dock.*       右下控件坞：环 ↔ 条、档位区间、AI 用量、篮子面板
    public/flow.js      三步流程（trail、返回上一级、选词草稿）
    public/history-drawer.js  历史抽屉（选词台/考查/清单共用），样式在 history.css
    public/lib/store.js 小工具：$ / esc / readJSON / writeJSON
    public/exam.*       考查编辑器（改内容、勾选考哪一处，产出 marks）
    public/sheet.*      清单页（A4 双栏背诵/默写清单，自动排版 + 打印）
    manifest.webmanifest  PWA 清单：应用名、图标、shortcuts、全平台方向
    sw.js               Service Worker：先缓存 45 个壳文件，6 份词库后台补，导航 network-first
    public/pwa.js       注册 Service Worker + 安装按钮 + iOS / macOS 安装提示
    public/offline.html 离线兜底页
    public/icons/       PWA 图标：32 / 64 / 192 / 512 / maskable / apple-touch-icon，SVG 源文件同目录
    cli.mjs             终端入口
    server.mjs          静态服务器 + /api/health + /api/ai（云端扣分/缓存；BYOK 代理不扣分）+ 账户/历史/账单 API
    data/app.db         本地账户与历史（自动创建，gitignore）
    scripts/mock-llm.mjs  假模型，离线跑通 AI 链路
    scripts/e2e-ai.mjs    端到端：假模型 + 真 server + 真 Chrome
    test/               node:test 用例 + fixture

## 数据结构

tokenizeDocument(text, { dict }) 返回：

    {
      text,                                   // 原文，一个字符都没改
      paragraphs: [{ index, start, end, text, sentences: [{ index, start, end, text, tokens }] }],
      tokens: [...],                          // 扁平数组，gi 为全局序号
      stats: { chars, paragraphs, sentences, tokens, words, uniqueBases, unknownTokens, unknownRatio }
    }

每个 token：{ text, start, end, kind: 'word'|'num'|'punct', lower, base, pos, form, rule, confident, derivedFrom, alt, possessive, capitalized }。
start/end 是原文下标，text.slice(start, end) === token.text 恒成立（有测试守着）。

## 词库从哪来

底座是 [ECDICT](https://github.com/skywind3000/ECDICT)：77 万词条，MIT 许可，字段包括音标、释义、
柯林斯星数、牛津 3000 标记、考试标签（zk/gk/cet4/cet6/ky/toefl/ielts/gre）、BNC/COCA 频次、词形变化。
中文释义质量够用，但它不是官方词典，个别词条有明显问题（见「已知限制」）。

考试标签 ECDICT 只到 gre；专四、专八来自 [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary)
（BSD-3-Clause），已裁成 scripts/sources/tem4.json、tem8.json，只留词形、词性、中文释义。
两份并集 17,686 个带标签的词。许可全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

从 ECDICT 切出三份数据，另加 wordfreq 频次与自建真题频次，只留本项目要用的部分（相近词表 rel.json 见下一节）：

| 文件 | 内容 | 条数 | 体积 |
| --- | --- | --- | --- |
| gk.json | tag 含 gk 的单词条，字段 w/ph/tr/tag/bnc/frq/ex | 3677 | 684 KB |
| words.json | 所有带考试标签的单词 {p,t,f,g}（词性/完整标签/频次/释义首行） | 17686 | 1.5 MB |
| lemma.json | 词形 -> 原形 | 182903 | 4.09 MB |
| zipf.json | 单词 -> zipf 词频（两位小数），来自 wordfreq | 14704 | 220 KB |
| exam-freq.json | 自建高考真题词频：词 -> 次数/篇数/年份分布/词形 | 5510 | 640 KB |

`exam-freq.json` 的每个词条长这样，次数、篇数、年份、词形都在里面：

    "make": { "count": 208, "passages": 129, "first": 2010, "last": 2024,
              "years": { "2010": 13, "2011": 10, ... },
              "forms": { "make": 103, "made": 48, "making": 37, "makes": 20 } }

形变表来自 ECDICT 附带的 lemma.en.txt（BNC 语料整理，声明可自由用于研究与教育）。
4 MB 是当前最大的负担，接 HTTP 时可以 gzip 到 1 MB 左右，或者后续只保留常用 3 万词形的子集。

**Level 现在按词频来源四等分（默认「高考」真题词频）**：选词台「高考」来源下 0–3 档由 exam-freq.json 按词频排名切，Level 4 是 208 篇里没出现，
不再用 zipf 分界。wordfreq zipf 仍保留，是因为默认问法 examDir() 还按它判「中写英 / 英写中」；
它不再是档位来源。wordfreq 3.1.1（Apache-2.0）把多语料频率合成 0–8 的 zipf 标度：the 7.72、know 6.09、
hero 4.67、tale 4.28、redemption 3.81、resilience 3.57、permafrost 2.78；默认问法取 4.6 分界。
zipf.json 仍保留 14,704 词、约 220 KB；重建看 scripts/build-zipf.py 顶部的注释。

### 高考真题词频（自建）

**没有官方「高考词频表」**。tag 里的 gk 是「高考考纲收录」的布尔标记，不是频段。
所以「按高考词频分档」这一步只能自建。现在已经有一份自己的统计结果 `src/data/exam-freq.json`：

- 语料：2010–2024 年高考英语真题，只取「阅读理解」与「完形填空」正文，39 个 JSONL、208 篇；
- 规模：收词 token 50,818 次，去重后 5,510 个词；同篇正文按 sha1 去重，重复 0 篇；
- 口径：按词形还原后的 base 聚合，按年记录 `count / passages / years / forms`；`people / more / most / better`
  等 17 个词强制保留原形，不并到 `person / many / good`，因为它们在高考词表里是独立条目；
- 覆盖：课标 3677 词里命中 2370 个（64.5%），这 2370 个词占全部语料 token 的 87.0%；
- 来源：[rainewhk/gaokao](https://github.com/rainewhk/gaokao)（Apache-2.0）。本仓库只存统计结果，不存真题原文；
  上游 README 另有「仅供研究、不应用于商业目的」的限制，商用前需确认。

这份频次现在就是 Level 0–4 的来源：出现过的词按排名四等分，没出现过的词是 Level 4；选词台右栏同时把它做成
「真题 N 次 · M 年 · K 篇」的独立一行，纸面也印同一套符号。词频与 zipf 回答的是不同问题：zipf 是「通用英语常不常见」，
真题频次是「高考阅读里常不常考」；目前只有默认问法还留在 zipf 上。课标版本（3000 还是 3100）、
是否把听力/语法/写作也算进来，还需要定口径。

重建与查看：

    npm run freq:build -- /tmp/gaokao-corpus
    npm run freq:report

`freq:build` 需要先把 [rainewhk/gaokao](https://github.com/rainewhk/gaokao) clone 到本地；`freq:report` 会打印
覆盖率、年份分布和最常考的词。

## 几个刻意的取舍

零依赖上线。实测过 compromise 与 wink-nlp（对比见下），前者的 lemma 不可用、后者 3.8 MB。
MVP 先用规则 + 数据表跑通，wink 作为可选增强层留在升级路径里，不背进第一版。

只做屈折，不做派生。quickly 不会归到 quick，useful 不会归到 use。因为高考词表里 quick 和 quickly
本来就是两条，提前合并会把词表口径搞乱。派生关系只记在 derivedFrom 里备查。

词典层排在规则后面，不是前面。顺序是：缩略/所有格 -> 不规则表 -> 闭类词 -> ECDICT 形变表 -> 拼写规则。
理由：ECDICT 的形变表里有残缺词条（clos -> clo、trad），先让它说话会把 closing 还原成 clos。
所以 (1) 手写表优先，(2) 形变表只在「本地表都不认」时兜底，(3) 拼写规则的候选词必须真的是个词
（在高考词条或带标签词表里），(4) -ing/-ed 两轮匹配，先只要动词词性的候选——否则 using 会落到代词 us。

未知词不猜原形。词典里也没有的词（permafrost）不硬造原形。这类词保留原样，标 form: 'unknown-inflected'、
pos: '?'、confident: false，让缺口显式暴露出来。

词性不做上下文消歧。一个词有多个词性时，按 n > v > adj 给一个默认值，同时把 rule: 'ambiguous-dictionary'、
ambiguous: true、candidates 全部留着。界面上能看出来「这个词我没把握」。

词表按 base 聚合，不按 base+pos 拆。同一个词在一篇里出现两种词性，词表里仍是一条，posVariants 记录票数。
理由：学生背诵的是词，不是词性。

## 已知限制

| 现象 | 原因 | 影响 |
| --- | --- | --- |
| 释义按行拆，行内常挤多个义项 | ECDICT 一个词条七八行，行内还有逗号并列 | close 第一行是「n. 结束, 完结」，动词义在第二行，要展开或被 AI 补 |
| 个别词条释义错位 | ECDICT 是众包数据 | 需要人工校对或换权威词典 |
| permafrost 这类词性为 ? | 连 ECDICT 都没有 | 未定比例 1% 左右，专业文本更高 |
| currents 可能被判成形容词 | current 只在形容词表里 | 少数词性偏差 |
| 专有名词靠「句首外大写」猜 | 无 NER | Celsius、Smith 判 np 是对的，也有误判 |
| 缩写词基去掉尾点（Dr. -> dr） | 便于和 Dr 合并计数 | 展示时可自行加回 |
| 默认问法仍用通用语料频率 | Level 已改用真题四等分，但 examDir() 还按 wordfreq zipf ≥ 4.6 判中写英/英写中 | 只影响默写默认方向，不影响档位；下一步改成真题阈值 |
| 真题词频只覆盖阅读+完形 | 只统计 2010–2024 的阅读理解、完形填空；不含听力/语法/写作，也不含 2025–2026 | 能反映阅读常考词，但不是整卷频次；上游 README 还有非商业限制 |
| 充值是演示入账 | 没接微信/支付宝，点按钮直接加积分 | 只适合内测，公开收款前必须接入真实支付与回调校验 |
| 注册已关闭，只留管理员 | 内测策略，注册接口直接 403 | 想开放注册要恢复 `handleRegister`，并补邮箱验证与风控 |
| 单机 SQLite | node:sqlite 走本地文件 | 只能单进程部署；要多实例得换 Postgres 并加事务锁 |
| 上游 usage 缺失时按最低 1 分扣 | 少数网关不回 usage | 不会漏扣到 0，但也可能少扣 |
| BYOK 的 Key 存在 localStorage | PWA 没有系统钥匙串；要 Keychain/Keystore 得另做原生壳 | 本机被他人使用或 XSS 时可能读到；设置页已写明风险 |
| 公网不能代理私网 baseUrl | 防止 SSRF；本机 Ollama 只能本地用 | 远程用户的局域模型需要改为客户端直连，或部署在同一内网 |
| 手机清单是单栏预览 | 手机屏宽不足以放双栏；打印才切回 A4 | 手机上看不到最终双栏效果，需在打印预览里确认 |
| PWA 不是本地程序 | 需要 HTTPS 站点；离线只保证壳和词库 | 要完全离线，得另做本地 Node 或原生客户端 |
| 纯静态模式没有账号与积分 | 只靠 `/api/health` 探测，没后端就不显示云端入口 | 本地历史、选词、排版、打印照常；要云端 AI 计费必须部署后端 |
| 浏览器直连受 CORS 限制 | OpenAI、智谱目前不带 CORS 头；DeepSeek/Kimi/通义/OpenRouter/硅基流动可以 | 被拦时只能换服务商或自建代理 |
| 静态站把 `/api/*` 回退成 HTML 页会误判 | `runtime.js` 只认 `/api/health` 的 JSON | 静态主机要把 `/api/*` 配成 404 |

接入词库前后，同一份 fixture（195 token）的未定词性从 7 条降到 1 条；
科普段落（25 词）现在是 1 条未定，主要是 permafrost。

## 与成熟库的实测对比

同一份 fixture（1009 字符，195 token）：

| | compromise 14.21 | wink-nlp 1.8.1 | 本项目 |
| --- | --- | --- | --- |
| 体积 | 2.97 MB | 3.8 MB（含模型） | 0（数据另计 5 MB） |
| 耗时 | 20.6 ms | 3.6 ms | ~2 ms |
| lemma | 不可用（大量返回空） | 可用 | 规则 + ECDICT 形变表 |
| 偏移对齐 | 是 | 是 | 是 |
| e.g. 处断句 | 误断 | — | 正确 |

结论：结构层（偏移、边界、领域规则）值得自研；lemma 与词性用数据表补，wink 留作可选增强层。

## 下一步

1. 把默认问法从 zipf 改成真题频次：Level 0–4 与纸面符号已经吃 exam-freq.json（2010–2024 阅读+完形），
   还差 examDir() 的「中写英/英写中」阈值（现在仍是 zipf ≥ 4.6）
2. 真实支付与邮箱验证：现在充值是演示直接入账；上线前换成微信/支付宝回调 + 发信验证
3. 长句语法标注：已有 AI 初版（白名单 + 三角 + 标签 + 可删），还缺「可编辑」与更多句法现象
4. 内置 OCR：现在只做「粘贴纯文本 → AI 纠错」，拍照识别交给设备自带 OCR；下一步是接识别 → 逐条 diff 校对 → 进选词台
5. 选词台「点词性标签切换词性」——同一个词在文中多个词性时，让用户指定以哪个为准
6. BYOK 的系统级安全存储：PWA 只能用 localStorage；要 Keychain/Keystore 得另做原生壳，暂不做
7. 本地历史导出/导入 JSON，换设备或清站点数据前能备份

## 许可

本仓库未附开源许可证，代码与文档默认保留所有权利；如需商用、再分发或二次开发，请先联系作者。
随仓库分发的词库数据遵循各自来源的许可证：ECDICT（MIT）、KyleBing/english-vocabulary（BSD-3-Clause）、
WordNet（Princeton WordNet License，wordnet-db 3.1.14）、wordfreq（Apache-2.0）。完整版权声明与许可全文见
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。