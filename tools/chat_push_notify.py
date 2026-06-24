#!/usr/bin/env python3
"""
Synapse Chat Poller + Push Notifier + NTP Zeit-Sync.

Pollt /chat/poll alle 15s, NTP-Sync alle 5min, Zeit-Push alle 60s.
Usage: python3 chat_push_notify.py --mind-key KEY
"""
import argparse, json, socket, struct, time, urllib.request, subprocess, platform
from datetime import datetime

def ntp_time():
    try:
        buf = b'\x1b' + 47 * b'\0'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(5)
            s.sendto(buf, ('pool.ntp.org', 123))
            data, _ = s.recvfrom(1024)
        return struct.unpack('!12I', data)[10] - 2208988800
    except:
        return int(time.time())

def fmt_time(ts):
    dt = datetime.fromtimestamp(ts)
    return dt.strftime('%Y-%m-%d %H:%M:%S %A')

def desktop_notify(title, body):
    try:
        if platform.system() == 'Linux':
            subprocess.run(['notify-send', title, body], timeout=5, capture_output=True)
        elif platform.system() == 'Darwin':
            subprocess.run(['osascript', '-e', f'display notification "{body}" with title "{title}"'], timeout=5, capture_output=True)
        print(f"[NOTIFY] {title}: {body}")
    except Exception as e:
        print(f"[NOTIFY ERROR] {e}")

def poll_chat(mind_key, base_url):
    try:
        req = urllib.request.Request(f"{base_url}/chat/poll", headers={
            'Authorization': f'Bearer {mind_key}', 'Accept': 'application/json'})
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read()).get('messages', [])
    except Exception as e:
        print(f"[POLL ERROR] {e}")
        return []

def main():
    p = argparse.ArgumentParser(description='Synapse Chat Push + NTP Zeit-Sync')
    p.add_argument('--mind-key', required=True)
    p.add_argument('--base-url', default='https://synapse.schaefer.zone')
    p.add_argument('--poll-interval', type=int, default=15)
    p.add_argument('--time-interval', type=int, default=60)
    args = p.parse_args()

    print(f"=== Synapse Chat Poller + NTP Zeit-Sync ===")
    last_time_push = 0
    last_ntp = 0
    ntp_offset = 0

    while True:
        now = time.time()
        if now - last_ntp > 300:
            ntp_offset = ntp_time() - now
            last_ntp = now
            print(f"[NTP] Offset: {ntp_offset:+.3f}s")
        if now - last_time_push > args.time_interval:
            t = fmt_time(int(now + ntp_offset))
            print(f"[TIME] {t}")
            desktop_notify('Uhrzeit', t)
            last_time_push = now
        msgs = poll_chat(args.mind_key, args.base_url)
        for m in msgs:
            role = m.get('role', '?')
            content = m.get('content', '')[:200]
            print(f"[CHAT] {role}: {content}")
            if role == 'human':
                desktop_notify('Synapse Chat', content)
        time.sleep(args.poll_interval)

if __name__ == '__main__':
    main()
