# 第三方数据与许可

本仓库的代码是原创的；随仓库分发的词库、形变表、相近词数据与词频数据来自下面几个项目。
这些数据文件（`src/data/*.json`）与生成脚本一并按各自的许可证分发。

---

## ECDICT

- 项目：https://github.com/skywind3000/ECDICT
- 使用范围：`src/data/gk.json`、`src/data/words.json`、`src/data/lemma.json` 的源数据
- 许可证：MIT

```
MIT License

Copyright (c) 2022 Yan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## KyleBing/english-vocabulary（专四、专八词表）

- 项目：https://github.com/KyleBing/english-vocabulary
- 使用范围：`scripts/sources/tem4.json`、`scripts/sources/tem8.json` 的源数据（headWord、词性、中文释义）
- 许可证：BSD 3-Clause

```
BSD 3-Clause License

Copyright (c) 2022-2026, KyleBing

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

---

## WordNet（wordnet-db 3.1.14）

- 项目：https://wordnet.princeton.edu/
- 使用范围：`src/data/rel.json` 的义项与词形关系（经 npm 包 `wordnet-db` 取得）
- 许可证：Princeton WordNet License

```
WordNet Release 3.0

This software and database is being provided to you, the LICENSEE, by
Princeton University under the following license.  By obtaining, using
and/or copying this software and database, you agree that you have
read, understood, and will comply with these terms and conditions.:

Permission to use, copy, modify and distribute this software and
database and its documentation for any purpose and without fee or
royalty is hereby granted, provided that you agree to comply with
the following copyright notice and statements, including the disclaimer,
and that the same appear on ALL copies of the software, database and
documentation, including modifications that you make for internal
use or for distribution.

WordNet 3.0 Copyright 2006 by Princeton University.  All rights reserved.

THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-
ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE
OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT
INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR
OTHER RIGHTS.

The name of Princeton University or Princeton may not be used in
advertising or publicity pertaining to distribution of the software
and/or database.  Title to copyright in this software, database and
any associated documentation shall at all times remain with
Princeton University and LICENSEE agrees to preserve same.
```

---

## rainewhk/gaokao（高考真题语料）

- 项目：https://github.com/rainewhk/gaokao
- 使用范围：`scripts/build-exam-freq.mjs` 从该项目的英语真题 JSONL 中抽取「阅读理解」与「完形填空」正文，生成 `src/data/exam-freq.json`
- 本仓库只保存按词聚合后的统计结果（词、次数、篇数、年份、词形），不保存真题原文
- 许可证：Apache License 2.0
- 上游 README 另写有「仅供研究和学术用途，不应用于商业目的」「题目版权归原出题机构」；这两句与仓库的 Apache-2.0 声明存在冲突。商用或再分发前请自行联系上游确认
- 许可全文：https://www.apache.org/licenses/LICENSE-2.0

---

## wordfreq

- 项目：https://github.com/rspeer/wordfreq
- 使用范围：`src/data/zipf.json` 的 zipf 词频
- 许可证：Apache License 2.0

```
Copyright 2022 Robyn Speer

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

---

## JMdict（日语词典）

- 项目：https://www.edrdg.org/jmdict/j_jmdict.html
- 下载：https://github.com/scriptin/jmdict-simplified/releases
- 使用范围：`src/data/jp-dict.json` 的词条、读音、词性与英文释义；经 `scripts/build-jp-dict.mjs` 与中文释义合并后生成衍生数据
- 许可证：Creative Commons Attribution-ShareAlike 4.0（CC BY-SA 4.0）
- 许可全文：https://creativecommons.org/licenses/by-sa/4.0/legalcode
- 说明：JMdict 由 Electronic Dictionary Research and Development Group（EDRDG）维护。衍生词库继续按 CC BY-SA 4.0 分发。

---

## rrrryf/japanese-learning（JLPT 词表与中文释义）

- 项目：https://github.com/rrrryf/japanese-learning
- 使用范围：`scripts/sources/jp/jlpt_words.jsonl.gz`、`gloss_zh.jsonl.gz`、`gloss_zh_extra.jsonl.gz` 的源数据，用于 `src/data/jp-dict.json` 的 JLPT 等级与中文释义
- 许可证：Unlicense
- 说明：原始数据不随仓库提交；生成后的词库按 JMdict 的 CC BY-SA 4.0 一并分发。

---

## kuromoji（日语分词）

- 项目：https://github.com/takuyaa/kuromoji.js
- 使用范围：`public/vendor/kuromoji/` 的浏览器端分词器与字典
- 许可证：Apache License 2.0
- 许可全文：https://www.apache.org/licenses/LICENSE-2.0
