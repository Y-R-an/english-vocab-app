// 假名 → 罗马音（Hepburn 风格），只做学习用途的稳定转写。
// 输入可以是平假名或片假名；汉字原样保留，标点原样保留。
// 约定：长音符「ー」重复前一个元音；促音「っ」双写后一个辅音（chi→tchi、shi→sshi、tsu→ttsu）；
// 「ん」后接元音或 y 时写 n'，避免和な行混淆。

const MONO = Object.freeze({
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu', ゕ: 'ka', ゖ: 'ke',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa', ゟ: 'yori',
});

// 拗音、外来音组合。值直接给整段罗马音。
const DIGRAPH = Object.freeze({
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', ふゅ: 'fyu',
  てぃ: 'ti', てゅ: 'tyu', でぃ: 'di', でゅ: 'dyu',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo', ゔゅ: 'vyu',
  くぁ: 'kwa', くぃ: 'kwi', くぇ: 'kwe', くぉ: 'kwo',
  ぐぁ: 'gwa', ぐぃ: 'gwi', ぐぇ: 'gwe', ぐぉ: 'gwo',
  つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
  ずぃ: 'zi', すぃ: 'si', ずぁ: 'za',
  にぇ: 'nye', しぇ: 'she', じぇ: 'je', ちぇ: 'che',
});

const KATAKANA = /[\u30a1-\u30f6\u30fd-\u30fe]/g;
const VOWEL = /[aiueo]/;

export function toHiragana(input) {
  return String(input == null ? '' : input).replace(KATAKANA, (ch) => {
    if (ch === 'ヽ' || ch === 'ヾ') return '';
    return String.fromCharCode(ch.charCodeAt(0) - 0x60);
  });
}

function isVowelOrY(ch) {
  return ch === 'y' || VOWEL.test(ch);
}

// opts.particle: 助词按实际读音转写（は→wa、へ→e、を→o）
export function toRomaji(input, opts = {}) {
  const src = toHiragana(input);
  if (!src) return '';
  let out = '';
  let geminate = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === 'っ') { geminate = true; continue; }
    if (ch === 'ー') {
      const last = out.match(/[aiueo](?!.*[aiueo])/);
      if (last) out += last[0];
      continue;
    }
    let kana = ch;
    let romaji = '';
    const pair = src.slice(i, i + 2);
    if (DIGRAPH[pair]) { kana = pair; romaji = DIGRAPH[pair]; i++; }
    else if (MONO[ch] != null) romaji = MONO[ch];
    else { out += ch; geminate = false; continue; }

    if (opts.particle && (ch === 'は' || ch === 'へ' || ch === 'を')) {
      romaji = ch === 'は' ? 'wa' : ch === 'へ' ? 'e' : 'o';
    }
    if (geminate) {
      if (romaji.startsWith('ch')) romaji = 't' + romaji;
      else if (romaji.startsWith('sh')) romaji = 's' + romaji;
      else if (romaji.startsWith('ts')) romaji = 't' + romaji;
      else if (romaji && !VOWEL.test(romaji[0])) romaji = romaji[0] + romaji;
      geminate = false;
    }
    out += romaji;
    if (kana === 'ん' && i + 1 < src.length) {
      const next = toRomaji(src[i + 1], { particle: false });
      if (next && isVowelOrY(next[0])) out += "'";
    }
  }
  return out;
}

// 把一个词的读音转成展示用罗马音：助词按实际读音，其余按 Hepburn。
export function romajiForToken(token) {
  if (!token) return '';
  const reading = toHiragana(token.reading || token.surface || '');
  const particle = token.pos === '助詞' || token.posDetail === '係助詞' || token.posDetail === '格助詞';
  return toRomaji(reading, { particle });
}

export function kanaToRomaji(input) {
  return toRomaji(input);
}
