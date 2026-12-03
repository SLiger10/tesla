"""Google Cloud Text-to-Speech 로 음성 조각(data/voice_clips.json → audio/voice/<id>.mp3)을 만든다.

MeloTTS(tools/gen_voice_melo.py) 대신 쓰는 판. 파이썬 표준 라이브러리와 ffmpeg 만 쓴다.

API 키:
  - 환경 변수 GOOGLE_TTS_KEY 가 있으면 그 값을 X-Goog-Api-Key 헤더로 보낸다.
  - 없으면 헤더 없이 보낸다 (클라우드 세션의 네트워크 비밀값이 texttospeech.googleapis.com 요청에 키를 넣어 줄 때).
  - 키 값은 출력하거나 파일에 쓰지 않는다.

쓰는 법:
  python3 -I tools/gen_voice_google.py --list                 # 쓸 수 있는 한국어 목소리 목록
  python3 -I tools/gen_voice_google.py --sample               # 목소리 몇 개로 같은 안내 문장 샘플 (samples/voice/)
  python3 -I tools/gen_voice_google.py --sample ko-KR-Neural2-A,ko-KR-Neural2-C
  python3 -I tools/gen_voice_google.py --voice ko-KR-Neural2-A --rate 1.1   # 361개 전부 → audio/voice/, 판 올림

처리 (예전 MeloTTS 판과 같게):
  - 숫자는 조각의 'say'(한글 읽기)로 읽힌다.
  - 앞뒤 무음을 자르고, 한 목소리의 모든 조각에 같은 크기 보정을 줘 평균 -16 LUFS · 최고 -1 dBFS 로 맞춘다
    (조각마다 따로 맞추면 짧은 조각의 크기가 들쭉날쭉해서, 묶음 전체를 한 번 재서 같은 만큼 올리고 내린다).
  - 24 kHz 모노 MP3.
  - 다 만들면 data/voice_clips.json 의 'audio' 판을 바꾼다 → 앱의 Cache Storage 가 새 소리를 받는다.
"""
import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIPS = os.path.join(ROOT, 'data', 'voice_clips.json')
API = 'https://texttospeech.googleapis.com/v1'
SR = 24000
SAMPLE_TEXT = ['경로 안내를 시작합니다.', '오백미터 앞, 과속 단속 카메라. 제한속도 육십입니다.',
               '삼백미터 앞에서 우회전입니다.', '경로를 벗어났습니다. 다시 탐색합니다.']


def call(path, body=None):
    headers = {'Content-Type': 'application/json; charset=utf-8'}
    key = os.environ.get('GOOGLE_TTS_KEY', '').strip()
    if key:
        headers['X-Goog-Api-Key'] = key
    data = json.dumps(body).encode('utf-8') if body is not None else None
    req = urllib.request.Request(API + path, data=data, headers=headers, method='POST' if data else 'GET')
    for k in range(8):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            msg = e.read().decode('utf-8', 'replace')[:400]
            if e.code in (403, 429, 500, 503) and k < 7:   # 403: 결제 연결 직후 잠깐씩 거절될 때가 있다
                time.sleep(5 * (k + 1))
                continue
            raise SystemExit('Google TTS 오류 %d: %s' % (e.code, msg))
    raise SystemExit('Google TTS: 다시 해도 실패')


def voices():
    j = call('/voices?languageCode=ko-KR')
    return sorted(v['name'] for v in j.get('voices', []) if 'ko-KR' in v.get('languageCodes', []))


def synth(text, voice, rate):
    cfg = {'audioEncoding': 'LINEAR16', 'sampleRateHertz': SR}
    if rate and abs(rate - 1.0) > 1e-6:
        cfg['speakingRate'] = rate
    body = {'input': {'text': text}, 'voice': {'languageCode': 'ko-KR', 'name': voice}, 'audioConfig': cfg}
    try:
        j = call('/text:synthesize', body)
    except SystemExit as e:
        if 'speakingRate' in str(e) or 'speaking_rate' in str(e):   # 속도 조절을 안 받는 목소리
            cfg.pop('speakingRate', None)
            j = call('/text:synthesize', body)
        else:
            raise
    return base64.b64decode(j['audioContent'])   # WAV (헤더 포함)


def ff(*args):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-y'] + list(args), capture_output=True, text=True)
    if r.returncode:
        raise SystemExit('ffmpeg 실패: ' + r.stderr[-400:])
    return r.stderr


TRIM = ('silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,'
        'areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,areverse')


def trim_wav(src, dst):
    ff('-i', src, '-af', TRIM, '-ac', '1', '-ar', str(SR), dst)


def loudness(wavs, tmp):
    """여러 조각을 이어 붙여 한 번 잰 평균 크기(LUFS)"""
    lst = os.path.join(tmp, 'list.txt')
    with open(lst, 'w', encoding='utf-8') as fh:
        for w in wavs:
            fh.write("file '%s'\n" % w.replace("'", "'\\''"))
    err = ff('-f', 'concat', '-safe', '0', '-i', lst, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-')
    m = re.findall(r'I:\s+(-?[\d.]+) LUFS', err)
    return float(m[-1]) if m else -16.0


def encode(src, dst, gain_db):
    ff('-i', src, '-af', 'volume=%.2fdB,alimiter=limit=0.891:level=false' % gain_db,
       '-ac', '1', '-ar', str(SR), '-c:a', 'libmp3lame', '-q:a', '4', dst)


def build(items, voice, rate, out_dir, tmp):
    """items: [(id, 읽을 글)] → out_dir/<id>.mp3"""
    os.makedirs(out_dir, exist_ok=True)
    trimmed = []
    for k, (cid, text) in enumerate(items):
        raw = os.path.join(tmp, cid + '.raw.wav')
        with open(raw, 'wb') as fh:
            fh.write(synth(text, voice, rate))
        t = os.path.join(tmp, cid + '.wav')
        trim_wav(raw, t)
        trimmed.append((cid, t))
        print('[%d/%d] %s %s' % (k + 1, len(items), cid, text), flush=True)
    gain = -16.0 - loudness([t for _, t in trimmed], tmp)
    for cid, t in trimmed:
        encode(t, os.path.join(out_dir, cid + '.mp3'), gain)
    return gain


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', action='store_true', help='한국어 목소리 목록')
    ap.add_argument('--sample', nargs='?', const='', help='샘플: 쉼표로 목소리 이름 (비우면 고른 몇 개)')
    ap.add_argument('--voice', help='361개 전부를 이 목소리로')
    ap.add_argument('--rate', type=float, default=1.0, help='말 빠르기 (1.0 보통, MeloTTS 판은 1.1)')
    ap.add_argument('--missing', action='store_true', help='--voice 와 함께: 소리 파일이 아직 없는 조각만 만든다 (새로 넣은 조각)')
    a = ap.parse_args()
    if not shutil.which('ffmpeg'):
        raise SystemExit('ffmpeg 가 필요합니다')

    if a.list:
        for v in voices():
            print(v)
        return

    tmp = tempfile.mkdtemp(prefix='gvoice-')
    try:
        if a.sample is not None:
            names = [v for v in a.sample.split(',') if v] or None
            if not names:
                vs = voices()
                pick = lambda pat, n: [v for v in vs if pat in v][:n]
                names = pick('Neural2', 3) + pick('Chirp3-HD', 3) + pick('Wavenet', 2) or vs[:6]
            out = os.path.join(ROOT, 'samples', 'voice')
            for v in names:
                vt = os.path.join(tmp, v)
                os.makedirs(vt, exist_ok=True)
                build([('s%d' % i, t) for i, t in enumerate(SAMPLE_TEXT)], v, a.rate, vt, vt)
                lst = os.path.join(vt, 'cat.txt')
                with open(lst, 'w', encoding='utf-8') as fh:
                    for i in range(len(SAMPLE_TEXT)):
                        fh.write("file '%s'\n" % os.path.join(vt, 's%d.mp3' % i))
                os.makedirs(out, exist_ok=True)
                # 문장 사이 0.4초 쉼을 두고 하나로
                ff('-f', 'concat', '-safe', '0', '-i', lst, '-af', 'apad=pad_dur=0.4', '-c:a', 'libmp3lame', '-q:a', '4',
                   os.path.join(out, v + '.mp3'))
                print('샘플:', os.path.join('samples', 'voice', v + '.mp3'), flush=True)
            return

        if not a.voice:
            ap.error('--list, --sample, --voice 중 하나')
        with open(CLIPS, encoding='utf-8') as fh:
            d = json.load(fh)
        out_dir = os.path.join(ROOT, 'audio', 'voice')
        items = [(c['id'], c.get('say') or c['text']) for c in d['clips']]
        if a.missing:
            items = [it for it in items if not os.path.exists(os.path.join(out_dir, it[0] + '.mp3'))]
            if not items:
                print('새로 만들 조각이 없습니다')
                return
        gain = build(items, a.voice, a.rate, out_dir, tmp)
        base = 'google-%s-s%s-' % (a.voice, ('%g' % a.rate))
        m = re.match(re.escape(base) + r'(\d+)$', d.get('audio', ''))
        d['audio'] = base + str(int(m.group(1)) + 1 if m else 1)   # 판이 바뀌어야 앱이 새 조각을 받는다
        d['date'] = time.strftime('%Y-%m-%d')
        d['note'] = re.sub(r'\(MeloTTS[^)]*\)', '(Google Cloud Text-to-Speech %s, 속도 %g)' % (a.voice, a.rate), d.get('note', ''))
        clips = d.pop('clips')
        with open(CLIPS, 'w', encoding='utf-8') as fh:   # tools/build_voice_clips.py 와 같은 모양 (조각 한 줄에 하나)
            fh.write(json.dumps(d, ensure_ascii=False)[:-1] + ',\n"clips": [\n')
            fh.write(',\n'.join(json.dumps(c, ensure_ascii=False) for c in clips))
            fh.write('\n]}\n')
        print('done', len(items), 'clips, gain %.1f dB, audio 판 %s' % (gain, d['audio']))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
