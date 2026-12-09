#!/usr/bin/env python3
"""把 wordfreq 的英文频次表压成 /src/data/zipf.json：{ 单词: zipf 值(两位小数) }。

wordfreq (https://pypi.org/project/wordfreq/, Apache-2.0) 把词按频次分桶存进
large_en.msgpack.gz：第 0 个元素是格式说明，其后第 i+1 个是 cB=-(i+1) 的桶，
zipf = 9 - (i+1)/100。只需要这张表，不用它的 API（它依赖 regex 的 C 扩展）。

用法：
    python3 -m pip download wordfreq --no-deps -d /tmp/wf
    python3 -m pip install msgpack --target /tmp/wflib
    unzip -o /tmp/wf/wordfreq-*.whl 'wordfreq/data/*' -d /tmp/wflib
    python3 scripts/build-zipf.py \\
        /tmp/wflib/wordfreq/data/large_en.msgpack.gz \\
        src/data/words.json src/data/zipf.json
"""
import gzip, json, sys

try:
    import msgpack
except ImportError:
    sys.path.insert(0, '/tmp/wflib')
    import msgpack


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        return 1
    src, words_path, out_path = sys.argv[1:4]
    # 第 0 个元素是 {'format': 'cB', 'version': 1}
    buckets = msgpack.unpack(gzip.open(src, 'rb'), raw=False, strict_map_key=False)[1:]
    zf = {}
    for i, bucket in enumerate(buckets):
        if not bucket:
            continue
        z = round(9 - (i + 1) / 100.0, 2)
        for w in bucket:
            zf[w] = z
    words = json.load(open(words_path, encoding='utf-8'))
    out = {w: zf[w] for w in words if w in zf}
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    print('written %d words -> %s' % (len(out), out_path))
    return 0


if __name__ == '__main__':
    sys.exit(main())
