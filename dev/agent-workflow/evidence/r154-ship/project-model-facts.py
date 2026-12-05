#!/usr/bin/env python3
"""Project the three r154 transcripts into compact, unedited-fact rows.

Nothing is summarised or rewritten: each row carries the model's own text, the
exact tool call arguments, and the exact tool result text (result text is cut
only at 4000 chars with an explicit marker).
"""
import json
import sys

def rows(path, label):
    for line in open(path):
        r = json.loads(line)
        t = r.get('type')
        if t == 'assistant/message':
            data = r['data']
            msg = data['message']
            parts = msg.get('content') or []
            text = ''.join(p.get('text', '') for p in parts if isinstance(p, dict))
            yield {'session': label, 'kind': 'assistant', 'text': text,
                   'model': data.get('model'), 'usage': data.get('usage')}
        elif t == 'tool/call':
            yield {'session': label, 'kind': 'tool-call', 'name': r['data']['name'],
                   'arguments': r['data']['arguments'], 'callId': r['data']['callId']}
        elif t == 'tool/result':
            msg = r['data']['message']
            parts = msg.get('content') or []
            text = ''.join(p.get('text', '') for p in parts if isinstance(p, dict))
            cut = text[:4000]
            yield {'session': label, 'kind': 'tool-result',
                   'callId': msg.get('toolCallId'), 'isError': msg.get('isError'),
                   'text': cut + ('' if len(text) == len(cut) else '\n…[cut at 4000 chars]')}

def main(out, pairs):
    with open(out, 'w') as fh:
        for path, label in pairs:
            for row in rows(path, label):
                fh.write(json.dumps(row, ensure_ascii=False) + '\n')

if __name__ == '__main__':
    main(sys.argv[1], [(sys.argv[2], 'leader-root'),
                       (sys.argv[3], 'worker-child'),
                       (sys.argv[4], 'officer-child')])
