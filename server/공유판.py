#!/usr/bin/env python3
"""밤소리 예산 — 공유판 서버 (노트북 한 대, 표준 라이브러리만)

  python3 공유판.py            → http://<노트북 IP>:8000 을 같은 Wi-Fi의 폰이 연다
  python3 공유판.py --port 8080 --url http://172.20.10.2:8080   (주소를 직접 정할 때)

서버는 규칙을 모른다. 기기들이 낸 '동작'을 순서대로 적는 원장만 지킨다.
  - 각 기기는 같은 원장을 engine.js로 다시 계산하므로 모두 같은 상태를 본다.
  - 동작을 낼 때는 '내가 본 마지막 번호(base)'를 함께 보낸다. 그 사이 다른 기기가
    먼저 적었으면 409로 돌려보내고, 기기는 새 원장 위에서 규칙을 다시 확인한다.
    → 같은 매물을 두 폰이 동시에 사도 한 건만 체결된다.
  - 밤 마감·주 마감·초기화는 노트북(127.0.0.1)에서만.
원장은 공유판_원장.json에 저장되어 서버를 껐다 켜도 이어진다.
"""
import argparse
import json
import os
import socket
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, 'mvp') if os.path.isdir(os.path.join(HERE, 'mvp')) else os.path.dirname(HERE)  # 저장소에선 server/ 위가 웹 폴더
STORE = os.path.join(HERE, '공유판_원장.json')
FILES = {  # 내보내는 파일은 이것뿐
    'seoul.png': 'image/png', 'mark.svg': 'image/svg+xml',
    'app-192.png': 'image/png', 'app-512.png': 'image/png',
    'ui.js': 'text/javascript; charset=utf-8', 'common.css': 'text/css; charset=utf-8',
    'sw.js': 'text/javascript; charset=utf-8', 'app.webmanifest': 'application/manifest+json; charset=utf-8',
    'presentation/index.html': 'text/html; charset=utf-8', 'presentation/present.js': 'text/javascript; charset=utf-8',
    'demo/index.html': 'text/html; charset=utf-8', 'demo/live.js': 'text/javascript; charset=utf-8',
    'index.html': 'text/html; charset=utf-8', 'style.css': 'text/css; charset=utf-8',
    'config.js': 'text/javascript; charset=utf-8', 'data.js': 'text/javascript; charset=utf-8',
    'engine.js': 'text/javascript; charset=utf-8', 'map_data.js': 'text/javascript; charset=utf-8',
    'qr.js': 'text/javascript; charset=utf-8', 'net.js': 'text/javascript; charset=utf-8',
    'demo.js': 'text/javascript; charset=utf-8', 'app.js': 'text/javascript; charset=utf-8',
    # 주민 앱 · 상인 앱
    'resident.html': 'text/html; charset=utf-8', 'merchant.html': 'text/html; charset=utf-8',
    'resident.js': 'text/javascript; charset=utf-8', 'merchant.js': 'text/javascript; charset=utf-8',
    'store.js': 'text/javascript; charset=utf-8', 'easy.js': 'text/javascript; charset=utf-8',
    'easy.css': 'text/css; charset=utf-8',
}
TYPES = {'REGISTER', 'LIST', 'LIST_NEW', 'BUY', 'REPORT', 'REVIEW_REPORT', 'VOTE', 'END_NIGHT', 'CLOSE_WEEK'}
HOST_ONLY = {'REVIEW_REPORT', 'END_NIGHT', 'CLOSE_WEEK'}
MAX_BODY = 16 * 1024
MAX_ACTS = 4
MAX_LOG = 5000
WAIT_S = 20

lock = threading.Condition()
ledger = {'epoch': uuid.uuid4().hex[:8], 'log': []}   # log: [{"acts": [...], "t": 초}]
seen = {}                                               # 기기 id → 마지막으로 본 시각
seen_lock = threading.Lock()
PUBLIC_URL = ''


def load():
    try:
        with open(STORE, encoding='utf-8') as f:
            d = json.load(f)
        if isinstance(d.get('epoch'), str) and isinstance(d.get('log'), list):
            ledger.update(epoch=d['epoch'], log=d['log'])
    except FileNotFoundError:
        pass
    except Exception as e:  # 깨진 파일이면 옆에 남겨 두고 새로 시작
        os.replace(STORE, STORE + '.broken')
        print('원장 파일을 읽지 못해 새로 시작합니다:', e, file=sys.stderr)


def persist():
    tmp = STORE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(ledger, f, ensure_ascii=False)
    os.replace(tmp, STORE)


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))   # 패킷은 나가지 않음, 나가는 인터페이스 주소만 얻음
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


def valid_act(a):
    return isinstance(a, dict) and a.get('type') in TYPES and len(json.dumps(a)) < 2048


class H(BaseHTTPRequestHandler):
    server_version = 'bamsori'
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):  # 폴링 줄은 조용히
        if '/api/log' not in (args[0] if args else ''):
            sys.stderr.write('%s %s\n' % (self.address_string(), fmt % args))

    def is_host(self):
        return self.client_address[0] in ('127.0.0.1', '::1', '::ffff:127.0.0.1')

    def send(self, code, body, ctype='application/json; charset=utf-8'):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        try:
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # 탭을 전환하면 사라진 화면의 대기 요청도 브라우저가 취소한다.
            self.close_connection = True

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > MAX_BODY:
            return None
        try:
            return json.loads(self.rfile.read(n).decode('utf-8'))
        except Exception:
            return None

    def mark(self, dev):
        if isinstance(dev, str) and 0 < len(dev) <= 40:
            with seen_lock:
                seen[dev] = time.time()

    def devices(self):
        now = time.time()
        with seen_lock:
            for k in [k for k, t in seen.items() if now - t > 40]:
                del seen[k]
            return len(seen)

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == '/api/hello':
            self.mark(q.get('dev', [''])[0])
            with lock:
                return self.send(200, {'epoch': ledger['epoch'], 'n': len(ledger['log']), 'host': self.is_host(),
                                       'url': PUBLIC_URL, 'devices': self.devices()})
        if u.path == '/api/log':
            dev = q.get('dev', [''])[0]
            self.mark(dev)
            try:
                since = int(q.get('since', ['0'])[0])
            except ValueError:
                since = 0
            epoch = q.get('epoch', [''])[0]
            deadline = time.time() + (WAIT_S if q.get('wait') else 0)
            with lock:
                while epoch == ledger['epoch'] and len(ledger['log']) <= since and time.time() < deadline:
                    lock.wait(timeout=max(0.1, deadline - time.time()))
                    self.mark(dev)
                if epoch != ledger['epoch'] or since > len(ledger['log']):
                    since = 0   # 초기화됐거나 모르는 번호 → 처음부터
                return self.send(200, {'epoch': ledger['epoch'], 'from': since, 'n': len(ledger['log']),
                                       'acts': [e['acts'] for e in ledger['log'][since:]], 'devices': self.devices()})
        if u.path in ('/demo', '/presentation'):
            self.send_response(302)
            self.send_header('Location', u._replace(path=u.path + '/').geturl())
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        name = u.path.lstrip('/')
        if name in ('', 'demo/', 'presentation/'):
            name += 'index.html'
        if name in FILES:
            try:
                with open(os.path.join(WEB, name), 'rb') as f:
                    return self.send(200, f.read(), FILES[name])
            except FileNotFoundError:
                pass
        self.send(404, {'error': 'not found'})

    def do_POST(self):
        u = urlparse(self.path)
        d = self.body()
        if u.path == '/api/act':
            if not isinstance(d, dict):
                return self.send(400, {'error': 'bad body'})
            acts = d.get('acts')
            if not (isinstance(acts, list) and 0 < len(acts) <= MAX_ACTS and all(valid_act(a) for a in acts)):
                return self.send(400, {'error': 'bad acts'})
            if not self.is_host() and any(a['type'] in HOST_ONLY for a in acts):
                return self.send(403, {'error': '신고 처리와 밤 마감은 노트북에서만 가능합니다'})
            self.mark(d.get('dev'))
            with lock:
                if d.get('epoch') != ledger['epoch'] or d.get('base') != len(ledger['log']):
                    return self.send(409, {'epoch': ledger['epoch'], 'n': len(ledger['log'])})
                if len(ledger['log']) >= MAX_LOG:
                    return self.send(507, {'error': '원장이 가득 찼습니다. 노트북에서 초기화하세요'})
                ledger['log'].append({'acts': acts, 't': round(time.time())})
                persist()
                lock.notify_all()
                return self.send(200, {'epoch': ledger['epoch'], 'n': len(ledger['log'])})
        if u.path == '/api/reset':
            if not self.is_host():
                return self.send(403, {'error': '초기화는 노트북에서만 합니다'})
            with lock:
                if ledger['log']:   # 지우기 전 원장은 남겨 둔다
                    with open(STORE.replace('.json', '_%s.json' % ledger['epoch']), 'w', encoding='utf-8') as f:
                        json.dump(ledger, f, ensure_ascii=False)
                ledger.update(epoch=uuid.uuid4().hex[:8], log=[])
                persist()
                lock.notify_all()
                return self.send(200, {'epoch': ledger['epoch'], 'n': 0})
        self.send(404, {'error': 'not found'})


class SharedServer(ThreadingHTTPServer):
    # 노트북과 여러 휴대폰이 동시에 화면 파일을 요청할 수 있다.
    request_queue_size = 64


def main():
    global PUBLIC_URL, STORE
    ap = argparse.ArgumentParser(description='밤소리 예산 공유판 서버')
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--url', default='', help='폰이 열 주소 (기본: 자동으로 찾은 Wi-Fi 주소)')
    ap.add_argument('--bind', default='0.0.0.0', help='받을 주소 (기본: 모든 네트워크)')
    ap.add_argument('--store', default=STORE, help='원장 파일 (기본: 공유판_원장.json)')
    args = ap.parse_args()
    STORE = os.path.abspath(args.store)
    load()
    PUBLIC_URL = args.url.rstrip('/') or 'http://%s:%d' % (lan_ip(), args.port)
    srv = SharedServer((args.bind, args.port), H)
    srv.daemon_threads = True
    print('밤소리 공유판', flush=True)
    print('  노트북:  http://127.0.0.1:%d/demo/#gov' % args.port)
    print('  폰:      %s   (같은 Wi-Fi)' % PUBLIC_URL)
    print('  원장:    %s  (동작 %d건)' % (STORE, len(ledger['log'])))
    print('  끄기:    Ctrl+C', flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
