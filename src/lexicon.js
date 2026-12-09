/**
 * 词表数据层（全部小写键）。
 * 只放"结构上确定"的数据：闭类词、缩写、不规则变化、保护词、常用词基。
 * 常用词基不是最终的高考词表，只用于给词形还原的候选打分。
 */

const words = (...chunks) => new Set(chunks.join(' ').trim().split(/\s+/));

/* ---------------------------------------------------------------- 闭类词 */
export const CLOSED = new Map();
function addPOS(tag, ...chunks) {
  for (const w of chunks.join(' ').trim().split(/\s+/)) {
    if (!w) continue;
    const a = CLOSED.get(w) || [];
    if (!a.includes(tag)) a.push(tag);
    CLOSED.set(w, a);
  }
}

addPOS('prep',
  'about above across after against along alongside amid among around as at before behind',
  'below beneath beside besides between beyond by concerning despite down during except',
  'excluding following for from in inside into like minus near of off on onto opposite out',
  'outside over past per regarding round since than through throughout till to toward',
  'towards under underneath unlike until up upon versus via with within without');

addPOS('conj',
  'and but or nor yet so for although though because since unless until while whereas',
  'whether if once whenever wherever that as than lest provided assuming given both either',
  'neither');

addPOS('rel', 'who whom whose which that where when why how whether');

addPOS('pron',
  'i me my mine myself you your yours yourself he him his himself she her hers herself it',
  'its itself we us our ours ourselves they them their theirs themselves this that these',
  'those one ones who whom whose which what whoever whatever something anything nothing',
  'everything someone anyone nobody everybody');

addPOS('det',
  'a an the some any no every each both either neither all few little many much more most',
  'several such another other own same this that these those my your his her its our their');

addPOS('modal', 'can could may might must shall should will would ought');
addPOS('aux', 'be am is are was were been being have has had having do does did done doing');
addPOS('adv',
  'not very quite rather too also just only even still already yet ever never always often',
  'sometimes usually seldom hardly nearly almost soon now then here there perhaps maybe',
  'however therefore otherwise instead besides moreover thus upstairs downstairs abroad',
  'ahead apart away back forward backward home indoors outdoors outside inside up down off',
  'on over under above below around through');

addPOS('adv',
  'today tomorrow yesterday tonight ago indeed somehow somewhere anywhere nowhere anyway',
  'however moreover furthermore meanwhile nevertheless otherwise perhaps probably possibly',
  'certainly clearly exactly finally generally gradually hardly instead lately literally',
  'mostly nearly obviously obviously officially originally particularly rarely recently',
  'seriously simply slightly suddenly totally truly typically unfortunately usually');

/* ---------------------------------------------------------------- 缩写 */
export const ABBREVIATIONS = words(
  'mr mrs ms dr prof st jr sr messrs rev hon gen col capt lt sgt fr vs etc al cf fig figs',
  'vol ch sec approx dept univ ave blvd rd sq mt inc ltd co corp',
  'jan feb mar apr jun jul aug sep sept oct nov dec mon tue tues wed thu thur thurs fri',
  'sat sun');

/* ---------------------------------------------------------------- 不规则变化 */
const IRREG_VERBS = {
  be: 'am is are was were been being',
  have: 'has had having',
  do: 'does did done doing',
  go: 'goes went gone going',
  say: 'says said saying',
  make: 'made making',
  take: 'took taken taking',
  come: 'came coming',
  see: 'saw seen seeing',
  know: 'knew known knowing',
  get: 'got gotten getting',
  give: 'gave given giving',
  find: 'found finding',
  think: 'thought thinking',
  tell: 'told telling',
  become: 'became becoming',
  show: 'showed shown showing',
  leave: 'left leaving',
  feel: 'felt feeling',
  put: 'putting',
  bring: 'brought bringing',
  begin: 'began begun beginning',
  keep: 'kept keeping',
  hold: 'held holding',
  write: 'wrote written writing',
  stand: 'stood standing',
  hear: 'heard hearing',
  let: 'letting',
  mean: 'meant meaning',
  set: 'setting',
  meet: 'met meeting',
  run: 'ran running',
  pay: 'paid paying',
  sit: 'sat sitting',
  speak: 'spoke spoken speaking',
  lie: 'lay lain lying',
  lead: 'led leading',
  read: 'reading',
  grow: 'grew grown growing',
  lose: 'lost losing',
  fall: 'fell fallen falling',
  send: 'sent sending',
  build: 'built building',
  understand: 'understood understanding',
  draw: 'drew drawn drawing',
  break: 'broke broken breaking',
  spend: 'spent spending',
  cut: 'cutting',
  rise: 'rose risen rising',
  drive: 'drove driven driving',
  buy: 'bought buying',
  wear: 'wore worn wearing',
  choose: 'chose chosen choosing',
  seek: 'sought seeking',
  throw: 'threw thrown throwing',
  catch: 'caught catching',
  deal: 'dealt dealing',
  win: 'won winning',
  forget: 'forgot forgotten forgetting',
  eat: 'ate eaten eating',
  teach: 'taught teaching',
  fight: 'fought fighting',
  sing: 'sang sung singing',
  sleep: 'slept sleeping',
  swim: 'swam swum swimming',
  fly: 'flew flown flying',
  ride: 'rode ridden riding',
  shoot: 'shot shooting',
  sell: 'sold selling',
  shake: 'shook shaken shaking',
  shut: 'shutting',
  strike: 'struck stricken striking',
  sweep: 'swept sweeping',
  upset: 'upsetting',
  feed: 'fed feeding',
  flee: 'fled fleeing',
  hide: 'hid hidden hiding',
  hit: 'hitting',
  hurt: 'hurting',
  lay: 'laid laying',
  lend: 'lent lending',
  light: 'lit lighting',
  mistake: 'mistook mistaken mistaking',
  overcome: 'overcame overcoming',
  prove: 'proved proven proving',
  quit: 'quitting',
  ring: 'rang rung ringing',
  shine: 'shone shining',
  sink: 'sank sunk sinking',
  slide: 'slid sliding',
  spread: 'spreading',
  steal: 'stole stolen stealing',
  stick: 'stuck sticking',
  sting: 'stung stinging',
  swear: 'swore sworn swearing',
  tear: 'tore torn tearing',
  wake: 'woke woken waking',
  weep: 'wept weeping',
  bend: 'bent bending',
  bite: 'bit bitten biting',
  blow: 'blew blown blowing',
  burn: 'burnt burning',
  dig: 'dug digging',
  dream: 'dreamt dreaming',
  hang: 'hung hanging',
  learn: 'learnt learning',
  smell: 'smelt smelling',
  spell: 'spelt spelling',
  spoil: 'spoilt spoiling',
};

const IRREG_NOUNS = {
  child: 'children',
  man: 'men',
  woman: 'women',
  person: 'people persons',
  foot: 'feet',
  tooth: 'teeth',
  goose: 'geese',
  mouse: 'mice',
  ox: 'oxen',
  life: 'lives',
  leaf: 'leaves',
  knife: 'knives',
  wife: 'wives',
  wolf: 'wolves',
  half: 'halves',
  shelf: 'shelves',
  thief: 'thieves',
  self: 'selves',
  crisis: 'crises',
  analysis: 'analyses',
  basis: 'bases',
  thesis: 'theses',
  phenomenon: 'phenomena',
  criterion: 'criteria',
  sheep: 'sheep',
  deer: 'deer',
  fish: 'fish fishes',
  series: 'series',
  species: 'species',
  means: 'means',
};

const IRREG_ADJS = {
  good: 'better best',
  well: 'better best',
  bad: 'worse worst',
  ill: 'worse worst',
  many: 'more most',
  much: 'more most',
  little: 'less least',
  far: 'farther further farthest furthest',
  old: 'elder eldest',
};

export const IRREGULAR = new Map();
export const IRREGULAR_BASES = new Set();
for (const table of [IRREG_VERBS, IRREG_NOUNS, IRREG_ADJS]) {
  for (const [base, forms] of Object.entries(table)) {
    if (!forms.trim()) continue;
    IRREGULAR_BASES.add(base);
    for (const f of forms.trim().split(/\s+/)) {
      if (f && !IRREGULAR.has(f)) IRREGULAR.set(f, base);
    }
  }
}

// 一词多形时，除主原形外提示其它可能（词性未知时只能提示，不能替用户决定）
export const IRREGULAR_ALT = {
  left: ['left'], rose: ['rose'], saw: ['saw'], found: ['found'], lay: ['lay'],
  leaves: ['leaf'], lives: ['life'], fell: ['fell'], shot: ['shot'], flew: ['flue'],
};

/* ------------------------------------------------- 变化的例外保护词 */
export const NOT_PLURAL_S = words(
  'always perhaps towards afterwards besides sometimes thus yes this his its was is has',
  'does goes news maths physics politics economics ethics athletics headquarters crossroads',
  'whereabouts nevertheless unless whereas otherwise across plus series species means lens',
  'chaos canvas bonus campus circus virus status apparatus precious famous nervous various',
  'serious anxious obvious curious generous delicious dangerous religious previous');

export const NOT_GERUND_ING = words(
  'morning evening thing nothing something anything everything king ring wing spring string',
  'during ceiling building meeting feeling wedding clothing painting shopping opening ending',
  'beginning pudding sibling');

export const NOT_PAST_ED = words(
  'hundred sacred wicked naked rugged beloved indeed bed red shed sled needle speed feed',
  'need seed weed');

/* ------------------------------------------------------------ 常用词基 */
export const VERBS = words(
  'accept achieve act add admire admit advance advise afford agree allow announce answer',
  'apologize appear apply appreciate approach argue arrange arrive ask attend attract avoid',
  'bake balance ban base bathe bear beat believe belong bend benefit bet bind bite blame',
  'block boil borrow bother bounce bow breathe broadcast build burn bury calculate call',
  'calm camp cancel care carry cause celebrate challenge change charge chase chat check',
  'cheer claim clean clear climb close collect combine comment communicate compare compete',
  'complain complete concentrate concern conclude confirm connect consider consist contain',
  'continue control convince cook copy correct cough count cover crash create cross cry',
  'cure damage dance dare decide declare decorate decrease defeat defend define delay',
  'deliver demand deny depend describe deserve design destroy develop die differ disagree',
  'disappear discover discuss dislike display divide donate doubt dream dress drop dry',
  'earn educate elect employ enable encourage end enjoy enter escape establish examine',
  'exchange excite excuse exist expect experience explain explore express extend face fail',
  'feed feel fetch fight figure fill film finish fit fix float flow fold follow force',
  'forget forgive form free gain gather greet guarantee guess guide handle happen hate head',
  'heat help hide hire hope hug hunt hurry identify ignore imagine improve include increase',
  'indicate influence inform insist inspire install intend interest introduce invent invest',
  'invite involve join joke judge keep kick kill kiss knock land last laugh launch lead',
  'learn lend lie lift light like limit link list listen live load locate lock look lose',
  'love maintain make manage mark marry match matter measure meet mention mind miss mix',
  'move multiply need notice obtain occur offer open operate order organize own pack paint',
  'park participate pass pay perform permit persuade pick place plan plant play please',
  'point pollute possess post pour practice pray predict prefer prepare present preserve',
  'press pretend prevent print produce promise protect provide publish pull punish purchase',
  'push put question quit raise reach react read realize receive recognize recommend',
  'reduce refer reflect refuse regard regret relax release rely remain remember remind',
  'remove repair repeat replace reply report represent request require rescue research',
  'reserve resist respect respond rest result retire return review ride ring rise risk',
  'roll rub run rush save say search see seek seem select sell send separate serve set',
  'settle shake share shine shoot shop shout show shut sing sink sit sleep slide smell',
  'smile snow solve sound speak spend stand stare start state stay steal step stick stop',
  'struggle study succeed suffer suggest suit supply support suppose surprise survive swim',
  'switch talk taste teach tell tend test thank think threaten throw tie touch train',
  'translate travel treat trust try turn unite use visit wait wake walk want warm warn',
  'wash waste watch water wave wear weigh welcome win wish wonder work worry write');

export const NOUNS = words(
  'ability absence accident action activity actor adult advantage advice affair age agency',
  'agreement air airport alarm animal answer apartment appearance apple application area',
  'argument arm army art article artist aspect attack attention attitude author baby',
  'background bag balance ball band bank bar base basket battle beach bear beauty bed',
  'beginning behavior belief benefit bill bird birth bit blood board boat body book boss',
  'bottle bottom bowl box boy brain branch bread breakfast breath bridge brother budget',
  'building bus business button camera camp campaign capital car card care career case cat',
  'cause cell center century chair chance change chapter character child choice church city',
  'class classroom client climate clock club coach coast coat code coffee coin cold college',
  'color comfort command comment company competition computer concert condition conference',
  'confidence conversation corner cost country couple course court cover credit crew crime',
  'crisis culture cup customer damage dance danger data date daughter day deal death debt',
  'decision degree demand department design desk detail development device dialogue diet',
  'difference difficulty dinner direction director discussion disease dish distance doctor',
  'dog door doubt dream dress driver drug duty earth east economy edge education effect',
  'effort egg election element email emergency emotion employee energy engine engineer',
  'environment equipment error event evidence exam example exercise exit experience expert',
  'explanation eye face fact factory failure family farm farmer father fear feeling field',
  'fight figure film fire fish flight floor flower focus food foot force form fortune',
  'freedom friend front fruit fun function future game garden gas gift girl glass goal',
  'government grade grass group growth guess guest guide habit hair half hand happiness',
  'head health heart heat height help hero history holiday home homework hope horse',
  'hospital hotel hour house human idea image impact income industry information injury',
  'insect inside instance interest issue item job journey joy judge key kid kind kitchen',
  'knowledge lake land language laptop law leader leaf learning leg lesson letter level',
  'library life light line list literature loan lunch machine magazine mail man manager',
  'map market marriage material math matter meal meaning meat medicine meeting member',
  'memory message metal method middle mind minute mistake model moment money month moon',
  'morning mother mountain movie music name nation nature neck need neighbor news',
  'newspaper night noise north nose note nothing number object ocean offer office officer',
  'oil opinion opportunity option order organization owner page pain paint painter',
  'painting paper parent park part partner party passage passenger past path patient',
  'pattern pay peace pen pencil people period permission person phone photo phrase picture',
  'piece place plan plane plant player pleasure poem poet point police policy population',
  'position power practice preparation president pressure price pride problem process',
  'product professor program project promise property proposal protection public purpose',
  'quality question radio rain rate reason receipt record region relationship report',
  'research respect response restaurant result review rice river road rock role room rule',
  'safety salary sale school science scientist sea season seat second secret secretary',
  'section sense sentence service shape share ship shirt shock shoe shop shopping shot',
  'shoulder show side sight sign silence sister situation size skill skin sky sleep smile',
  'snow society son song sound soup space speech speed sport spot spring staff stage star',
  'start statement station stay stomach stone storm story street strength stress student',
  'studio study style subject success sugar summer sun support surface surprise table talk',
  'task tax tea teacher team technology television temperature term test text theory thing',
  'thought throat ticket time title today tone tool tooth top topic total touch tour',
  'tourist town toy trade tradition traffic train training travel tree trip trouble truck',
  'truth type union unit university user value variety vehicle version video view village',
  'visit voice war water way weather week weight west wife wind window wine winter wish',
  'woman wood word work worker world writer writing yard year youth movie cookie tie pie',
  'brownie rookie calorie');

export const ADJS = words(
  'able absent active actual afraid alive alone angry annual anxious aware bad basic',
  'beautiful big black blue bright brief broad brown busy calm careful cheap chief clean',
  'clear clever close cold common complete complex cool correct creative critical crowded',
  'cultural current daily dark dead deaf dear deep delicious different difficult dirty dry',
  'eager early easy economic educational effective efficient elderly electric empty entire',
  'equal essential exact excellent excited exciting expensive fair familiar famous fancy',
  'far fast fat favorite final financial fine firm fit flat foreign formal former free',
  'fresh friendly full funny future general gentle glad global good grand great green grey',
  'guilty happy hard healthy heavy high historical honest hot huge human hungry ideal ill',
  'important impossible independent individual industrial inner innocent interesting',
  'international joint just key kind large last late lazy legal light likely limited',
  'little live local lonely long loose lost loud lovely low lucky mad main major male',
  'married massive material medical mental middle military minor modern moral musical',
  'narrow national natural near necessary negative nervous new next nice normal north',
  'northern obvious official old open opposite orange ordinary original other outer',
  'overall particular past patient peaceful perfect personal physical pink plain plastic',
  'pleasant political poor popular positive possible practical precious pregnant present',
  'pretty previous primary private probable professional proper proud public pure quick',
  'quiet rare raw ready real reasonable recent red regular related relevant religious',
  'remote responsible rich right round rural sad safe same scared scientific secondary',
  'secret senior sensible serious several severe sharp short shy sick significant silent',
  'similar simple single slight slow small smart smooth social soft solid sorry special',
  'specific stable standard steady straight strange strict strong stupid successful',
  'sudden suitable sure sweet tall technical temporary terrible thick thin thirsty tight',
  'tiny tired top total tough traditional true typical ugly unable unique universal',
  'unlikely unusual upper urban useful usual valuable various vast violent visible warm',
  'weak wealthy weekly weird well west western wet whole wide wild willing wise wonderful',
  'wooden worried wrong yellow young');

/* ---------------- 补充批次：常用实词种子（不是高考词表，只用于打分） ---------------- */
for (const w of words(
  'praise pray preach predict prefer prescribe proceed proclaim produce profit prohibit promote',
  'propose protest provide publish punish pursue qualify quote rank rate react realize rebuild',
  'recall receive recognize recommend recover recycle reduce refer reflect reform refuse regard',
  'register regret regulate reinforce reject relate relax release relieve remain remark remind',
  'render renew rent repair reply report represent request require rescue resemble reserve',
  'resign resist resolve respect respond restore restrict resume retain retract reveal review',
  'revise reward rob roll rot ruin rush sacrifice satisfy save scan scare scatter scold score',
  'search secure seize select sense separate serve settle sew shape shift ship shout shove',
  'shrug sigh signal sign sketch skip slam slide slip smash smell smoke snap soar solve sort',
  'sound spark specialize specify speculate spill spin spit split sponsor spray squeeze stab',
  'starve steer stir store strain strengthen stretch strip strive submit succeed suffer suggest',
  'suit summarize supervise supply suppose suppress surround suspect suspend sustain swallow',
  'sweep swell switch tackle tap tease terminate testify threaten tighten tolerate trace trade',
  'transfer transform translate transport trap treasure treat tremble trick trim trust tune',
  'twist undergo underline undertake undo unite update upgrade urge utter value vanish vary',
  'venture verify volunteer vote wander warn waste wave weaken weep weigh whisper wipe withdraw',
  'witness wrap yell yield abandon absorb accelerate accompany accomplish accuse adapt adjust',
  'adopt affect aim alter analyze anticipate appoint approve assess assign assist assume assure',
  'attach attempt attract authorise authorize bargain beg behave belong blend boast boost bury',
  'calculate capture cast chase cheat chew clarify classify collapse combine commit communicate',
  'compensate compete compose compromise conceal concentrate condemn conduct confess confine',
  'conform confront confuse conquer consent consist constitute consult consume contradict',
  'contribute convert convey convince cooperate cope corrupt criticize cultivate debate decline',
  'decorate dedicate defeat defend define defy deliver demonstrate deny depict depend deprive',
  'derive deserve desire detect determine devote diagnose diminish disappoint discard disclose',
  'discourage dismiss display dispose dispute distinguish distribute disturb dive dominate',
  'donate drag drain drift drown edit eliminate embrace emerge emphasize employ encounter',
  'endure enforce engage enhance enlarge ensure entertain entitle envy equip escape establish',
  'estimate evaluate evolve exaggerate exceed exclude execute exhibit expand expel experiment',
  'explode exploit expose extend extract facilitate fade favor fear fetch filter flee float',
  'flood flow focus fold forbid forecast foster freeze frighten frustrate generate glance govern',
  'grab grant grasp grieve harm harvest haunt heal highlight honor host hug humiliate hunt',
  'identify ignore illustrate imitate imply import impose impress incorporate indicate induce',
  'infect infer inherit initiate injure innovate inquire insert inspire install instruct insult',
  'insure integrate intend interfere interpret interrupt intervene interview introduce invade',
  'invent investigate isolate issue justify kick kidnap knock label lack land launch leak lean',
  'leap lend license lift link load locate lock lodge manufacture mark market marry match',
  'measure melt mention migrate mind minimize miss mix modify monitor motivate multiply nail',
  'narrate negotiate nod nominate note notify obey object observe occupy offend operate oppose',
  'organize overlook own pack participate perform permit persuade phone pick place plead pledge',
  'plot polish ponder possess postpone pour practice precede prepare present preserve press',
  'pretend prevail prevent print process prosecute protect protest prove pull punish push',
  'question quit react reassure record recount recruit reduce refer reform register regulate',
  'reinforce relate reject remark remove replace request require resemble resign resist resolve',
  'restrain retire retreat reveal revise ride ring rise risk roar roll rush sail salute satisfy',
  'scare seal search seat seem seize sell send separate serve set shake shape share shine',
  'shock shop sigh sign signal sink sketch slice smell smile sneeze soak soar sort sound',
  'spare speak spot spread spring stand stare state stay steal step stick stop store strike',
  'struggle study stumble submit succeed suffer suggest supply support suppose surprise surround',
  'survive suspect swear sweep swim swing switch take talk taste teach tear tell tend test',
  'thank think throw tie touch train transfer translate travel treat tremble trust try turn',
  'understand undertake unite use visit wait wake walk want warm warn wash watch water wave',
  'wear weigh welcome whisper win wish wonder work worry wrap write',
)) VERBS.add(w);
for (const w of words(
  'chart core panel solution finding progress ice council turbine coal academy humanity climate',
  'challenge wind degree government temperature energy science judge mountain river forest island',
  'valley desert volcano earthquake flood drought storm hurricane thunder lightning rain snow',
  'cloud fog sunshine shade shadow light dark heat cold warmth coolness wetness dryness',
  'future past present moment period century decade season month week day hour minute second',
  'breakfast lunch dinner snack meal menu recipe ingredient flavor taste smell sound noise voice',
  'music song dance movie film novel poem story joke game sport match race team player coach',
  'fan crowd audience guest host visitor stranger neighbor colleague classmate roommate',
  'boss manager employee employer staff worker volunteer expert specialist engineer designer',
  'writer painter singer actor artist musician scientist researcher professor teacher student',
  'pupil learner beginner adult teenager youth elder gentleman lady woman girl boy child',
  'head face eye ear nose mouth tooth tongue lip neck shoulder arm hand finger leg knee foot',
  'toe skin bone muscle blood heart brain lung stomach back body hair',
  'house home apartment room kitchen bedroom bathroom garden yard roof wall floor door window',
  'furniture table chair bed sofa shelf drawer lamp mirror clock picture curtain carpet',
  'clothes shirt coat jacket dress skirt trousers jeans shoe boot hat cap scarf glove',
  'tool knife fork spoon plate bowl cup glass bottle box bag basket',
  'car bus train plane ship boat bike motorcycle taxi truck road street bridge tunnel station',
  'airport port harbor parking garage signal traffic pedestrian passenger driver pilot',
  'money price cost fee tax bill salary wage budget profit debt loan account bank cash coin',
  'note change income payment payment rent market customer product service quality quantity',
  'amount number figure rate level degree standard rule law policy right duty freedom',
  'peace war battle army soldier weapon gun peace violence crime criminal police officer',
  'prison court judge lawyer witness evidence proof trial case',
  'health illness disease medicine doctor nurse patient hospital clinic pain injury cure',
  'treatment surgery operation drug pill injection test result examination',
  'food water milk tea coffee juice soup bread rice noodle meat fish vegetable fruit apple',
  'banana orange grape melon potato tomato onion garlic pepper salt sugar oil butter cheese',
  'egg cake cookie chocolate ice cream candy nut seed leaf root flower grass tree branch',
  'wood stone sand mud metal gold silver iron steel glass plastic paper cloth wool silk',
  'color red blue green yellow black white brown grey purple pink orange',
  'size shape weight height width length depth distance speed pace direction position',
  'place location site area region zone district county province state nation country',
  'city town village community society population culture tradition custom festival',
  'holiday vacation trip journey tour travel adventure experience memory dream hope fear',
  'anger joy sadness surprise interest curiosity courage patience kindness honesty',
  'luck chance risk danger safety protection care attention effort energy strength power',
  'ability skill knowledge wisdom intelligence talent habit attitude behavior character',
  'personality emotion feeling mood spirit mind thought idea opinion belief view point',
  'plan goal aim purpose reason cause effect result consequence change development growth',
  'progress improvement success failure mistake error problem trouble difficulty challenge',
  'question answer solution method way mean means tool approach step stage process',
  'action activity event accident incident situation condition state circumstance',
  'fact truth lie story news report article message letter email phone call conversation',
  'talk speech lecture lesson class course subject topic title word sentence phrase paragraph',
  'page book notebook pen pencil paper bag box list note text document file data record',
  'chart graph table picture photo video film image screen computer laptop phone device',
  'machine engine motor robot network internet website app program software system',
)) NOUNS.add(w);
for (const w of words(
  'solar lunar rural urban digital electric electronic mechanical chemical physical',
  'mental emotional social cultural political economic financial industrial agricultural',
  'commercial medical scientific technical practical theoretical traditional modern',
  'ancient recent current contemporary permanent temporary frequent occasional regular',
  'unusual extreme basic simple complex difficult easy possible impossible necessary',
  'useful useless helpful harmful powerful weak strong heavy light thick thin deep',
  'shallow wide narrow high low fast slow early late hot cold warm cool wet dry clean',
  'dirty full empty rich poor cheap expensive valuable precious rare common ordinary',
  'special particular general total part whole single double similar different same',
  'equal fair unfair true false real fake sure certain uncertain clear unclear obvious',
  'strange familiar comfortable convenient available suitable responsible reliable',
  'skillful talented creative productive efficient effective successful active passive',
  'positive negative serious funny serious gentle rude polite friendly kind cruel',
  'brave afraid scared proud ashamed jealous curious honest dishonest loyal faithful',
  'patient careful careless selfish generous mean lazy diligent hard-working clever',
  'smart silly wise foolish sad happy angry surprised excited bored tired hungry thirsty',
  'sleepy awake alive dead beautiful ugly handsome pretty lovely terrible wonderful',
  'great excellent perfect awful horrible amazing incredible impressive surprising',
  'natural artificial formal informal public private national international global local',
  'internal external central northern southern eastern western upper lower inner outer',
)) ADJS.add(w);

/* 不规则表的原形本身也是词，否则 took -> take 之后无法判词性 */
for (const k of Object.keys(IRREG_VERBS)) VERBS.add(k);
for (const k of Object.keys(IRREG_NOUNS)) NOUNS.add(k);
for (const k of Object.keys(IRREG_ADJS)) ADJS.add(k);

export const COMMON_BASES = new Set([...VERBS, ...NOUNS, ...ADJS]);

/* ------------------------------------------------------------ 缩写形式 */
export const CONTRACTIONS = new Map([
  ["can't", 'can'], ["won't", 'will'], ["shan't", 'shall'], ["ain't", 'be'],
  ["let's", 'let'], ["o'clock", 'clock'], ["ma'am", 'madam'],
]);

export const POS_ZH = {
  n: '名词', v: '动词', adj: '形容词', adv: '副词', prep: '介词', conj: '连词',
  pron: '代词', det: '限定词', aux: '助动词', modal: '情态动词', rel: '关系词',
  num: '数词', '?': '未定',
};

/* ------------------------------------------------------- 补充：数词与常用限定词 */
addPOS('num', 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion trillion');
addPOS('det', 'enough');
addPOS('adv', 'enough');

/* ------------------------------------------------- 覆盖表：这些词不要词源化 */
// ECDICT 的 lemma 表把 media 归到 medium、data 归到 datum，
// 但高中词表里 media / data 是独立词条，这里显式挡住。
export const LEMMA_OVERRIDES = new Map([
  ['media', 'media'],
  ['data', 'data'],
  ['news', 'news'],
  ['series', 'series'],
]);
