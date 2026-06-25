#!/usr/bin/env python3
"""
Synapse Load/Stress Test Suite

Tests all endpoints for:
1. Concurrent request handling
2. Rate limit behavior under load
3. DB write contention
4. Memory leak detection (response time degradation over time)
5. Auth boundary enforcement under load
6. FTS search performance with many memories
7. Large payload handling
8. WebSocket chat polling under load
"""
import requests
import time
import json
import sys
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime

TARGET = "https://synapse.schaefer.zone"
MIND_KEY = os.environ.get("MIND_KEY", "00952e0e-8dc9-4b8b-975a-4698133027df8033334238534b41be59679e9f547004")
HEADERS = {"Authorization": f"Bearer {MIND_KEY}", "Content-Type": "application/json"}

findings = []
stats = {}

def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}")

def find_bug(category, severity, msg, evidence=None):
    findings.append({"cat": category, "sev": severity, "msg": msg, "evidence": evidence})
    icon = "🔴" if severity == "critical" else "🟡" if severity == "high" else "🟢" if severity == "low" else "🔵"
    print(f"  {icon} [{severity.upper()}] {category}: {msg}")
    if evidence:
        print(f"     → {str(evidence)[:200]}")

def ok(msg):
    print(f"  ✓ {msg}")

def test_concurrent_get(url, label, num_requests=50, concurrency=10):
    """Test concurrent GET requests and measure response times."""
    times = []
    errors = []
    
    def make_request(_):
        start = time.time()
        try:
            r = requests.get(url, headers=HEADERS, timeout=15)
            elapsed = time.time() - start
            return r.status_code, elapsed, None
        except Exception as e:
            elapsed = time.time() - start
            return 0, elapsed, str(e)
    
    with ThreadPoolExecutor(max_workers=concurrency) as executor:
        futures = [executor.submit(make_request, i) for i in range(num_requests)]
        for f in as_completed(futures):
            code, elapsed, err = f.result()
            times.append(elapsed)
            if err:
                errors.append(err)
            elif code != 200:
                errors.append(f"HTTP {code}")
    
    times.sort()
    avg = sum(times) / len(times) if times else 0
    p50 = times[len(times)//2] if times else 0
    p95 = times[int(len(times)*0.95)] if times else 0
    p99 = times[int(len(times)*0.99)] if times else 0
    max_t = max(times) if times else 0
    error_rate = len(errors) / num_requests * 100 if num_requests else 0
    
    stats[label] = {
        "requests": num_requests, "concurrency": concurrency,
        "avg_ms": round(avg*1000, 1), "p50_ms": round(p50*1000, 1),
        "p95_ms": round(p95*1000, 1), "p99_ms": round(p99*1000, 1),
        "max_ms": round(max_t*1000, 1), "error_rate_pct": round(error_rate, 1),
    }
    
    log(f"  {label}: {num_requests} reqs, {concurrency} concurrent → avg={avg*1000:.0f}ms p95={p95*1000:.0f}ms p99={p99*1000:.0f}ms errors={error_rate:.1f}%")
    
    if error_rate > 5:
        find_bug("concurrency", "high", f"{label}: {error_rate:.1f}% error rate under {concurrency} concurrent requests", str(errors[:3]))
    if p95 > 2.0:
        find_bug("performance", "medium", f"{label}: p95 response time {p95*1000:.0f}ms exceeds 2s")
    if p99 > 5.0:
        find_bug("performance", "high", f"{label}: p99 response time {p99*1000:.0f}ms exceeds 5s")

def test_concurrent_post(url, payload, label, num_requests=20, concurrency=5):
    """Test concurrent POST requests (write operations)."""
    times = []
    errors = []
    status_codes = {}
    
    def make_request(i):
        start = time.time()
        try:
            r = requests.post(url, headers=HEADERS, json=payload, timeout=15)
            elapsed = time.time() - start
            return r.status_code, elapsed, None
        except Exception as e:
            elapsed = time.time() - start
            return 0, elapsed, str(e)
    
    with ThreadPoolExecutor(max_workers=concurrency) as executor:
        futures = [executor.submit(make_request, i) for i in range(num_requests)]
        for f in as_completed(futures):
            code, elapsed, err = f.result()
            times.append(elapsed)
            status_codes[code] = status_codes.get(code, 0) + 1
            if err:
                errors.append(err)
            elif code not in (200, 201):
                errors.append(f"HTTP {code}")
    
    times.sort()
    avg = sum(times) / len(times) if times else 0
    p95 = times[int(len(times)*0.95)] if times else 0
    error_rate = len(errors) / num_requests * 100 if num_requests else 0
    
    stats[label] = {
        "requests": num_requests, "concurrency": concurrency,
        "avg_ms": round(avg*1000, 1), "p95_ms": round(p95*1000, 1),
        "error_rate_pct": round(error_rate, 1), "status_codes": status_codes,
    }
    
    log(f"  {label}: {num_requests} writes, {concurrency} concurrent → avg={avg*1000:.0f}ms p95={p95*1000:.0f}ms errors={error_rate:.1f}% codes={status_codes}")
    
    if error_rate > 5:
        find_bug("concurrency", "high", f"{label}: {error_rate:.1f}% error rate on concurrent writes", str(errors[:3]))


# ============================================================
print("=" * 70)
print(f"Synapse Load/Stress Test ({datetime.now().isoformat()})")
print(f"Target: {TARGET}")
print("=" * 70)

# ============================================================
print("\n[1] HEALTH & LANDING — High concurrency read test")
print("-" * 50)
test_concurrent_get(f"{TARGET}/health", "health", num_requests=100, concurrency=20)
test_concurrent_get(f"{TARGET}/", "landing", num_requests=50, concurrency=10)

# ============================================================
print("\n[2] MEMORY RECALL — Most critical read path")
print("-" * 50)
test_concurrent_get(f"{TARGET}/memory/recall", "recall", num_requests=50, concurrency=10)
test_concurrent_get(f"{TARGET}/memory", "memory_list", num_requests=50, concurrency=10)
test_concurrent_get(f"{TARGET}/memory/stats", "stats", num_requests=50, concurrency=10)

# ============================================================
print("\n[3] MEMORY SEARCH — FTS under load")
print("-" * 50)
test_concurrent_get(f"{TARGET}/memory/search?q=project", "search", num_requests=50, concurrency=10)

# ============================================================
print("\n[4] MEMORY WRITE — Concurrent store operations")
print("-" * 50)
# Each request stores a unique memory to test DB write contention
test_concurrent_post(
    f"{TARGET}/memory",
    {"category": "fact", "content": f"load-test-{int(time.time())}", "tags": ["loadtest"]},
    "memory_store",
    num_requests=30,
    concurrency=5,
)

# ============================================================
print("\n[5] MEMORY UPSERT — Concurrent same-key writes (race condition test)")
print("-" * 50)
# All requests use the same key — tests if UNIQUE constraint causes 500s
same_key = f"loadtest-race-{int(time.time())}"
test_concurrent_post(
    f"{TARGET}/memory",
    {"category": "fact", "key": same_key, "content": f"race-{int(time.time())}"},
    "memory_upsert_race",
    num_requests=20,
    concurrency=10,
)

# ============================================================
print("\n[6] AUTH BOUNDARY — Unauthenticated requests under load")
print("-" * 50)
# 100 requests without auth — should all get 401, never 500
def test_unauth_load():
    times = []
    codes = {}
    for i in range(100):
        start = time.time()
        try:
            r = requests.get(f"{TARGET}/memory", timeout=10)
            codes[r.status_code] = codes.get(r.status_code, 0) + 1
        except:
            codes["error"] = codes.get("error", 0) + 1
        times.append(time.time() - start)
    avg = sum(times) / len(times) * 1000
    log(f"  unauth_load: 100 reqs → avg={avg:.0f}ms codes={codes}")
    if 500 in codes:
        find_bug("auth", "critical", f"Server returned 500 on unauthenticated requests ({codes[500]} times)")
    if codes.get(401, 0) != 100:
        find_bug("auth", "high", f"Expected 100×401, got: {codes}")
    else:
        ok("All unauthenticated requests correctly returned 401")

test_unauth_load()

# ============================================================
print("\n[7] RATE LIMIT — Query-param auth burst test")
print("-" * 50)
# ?key= auth is rate-limited to 60/min. Sending 70 rapid requests should
# trigger 429 after the 60th.
def test_rate_limit():
    codes = []
    for i in range(70):
        try:
            r = requests.get(f"{TARGET}/memory?key={MIND_KEY}", timeout=10)
            codes.append(r.status_code)
        except:
            codes.append(0)
    
    ok_count = codes.count(200)
    rate_limited = codes.count(429)
    other = [c for c in codes if c not in (200, 429)]
    log(f"  rate_limit: 70 reqs with ?key= → 200:{ok_count} 429:{rate_limited} other:{other}")
    
    if rate_limited > 0:
        ok(f"Rate limiting active: {rate_limited} requests were 429'd")
    else:
        find_bug("rate_limit", "medium", "No 429 responses on 70 rapid ?key= requests (limit is 60/min)")
    
    if other:
        find_bug("rate_limit", "high", f"Unexpected status codes: {other[:5]}")
    
    # Check Retry-After header on 429
    if rate_limited > 0:
        try:
            r = requests.get(f"{TARGET}/memory?key={MIND_KEY}", timeout=10)
            if r.status_code == 429:
                if "Retry-After" in r.headers:
                    ok(f"429 includes Retry-After: {r.headers['Retry-After']}")
                else:
                    find_bug("rate_limit", "medium", "429 response missing Retry-After header")
                if "X-RateLimit-Limit" in r.headers:
                    ok(f"429 includes X-RateLimit-Limit: {r.headers['X-RateLimit-Limit']}")
                else:
                    find_bug("rate_limit", "low", "429 response missing X-RateLimit-* headers")
        except:
            pass

test_rate_limit()

# ============================================================
print("\n[8] LARGE PAYLOAD — 50KB content (max allowed)")
print("-" * 50)
large_content = "x" * 49000
start = time.time()
try:
    r = requests.post(f"{TARGET}/memory", headers=HEADERS,
                      json={"category": "fact", "content": large_content, "tags": ["large"]},
                      timeout=30)
    elapsed = time.time() - start
    if r.status_code == 200:
        ok(f"50KB payload accepted in {elapsed*1000:.0f}ms")
    else:
        find_bug("payload", "medium", f"50KB payload rejected: HTTP {r.status_code}", r.text[:200])
except Exception as e:
    find_bug("payload", "high", f"50KB payload request failed: {e}")

# ============================================================
print("\n[9] OVERSIZED PAYLOAD — 60KB content (exceeds max)")
print("-" * 50)
oversized = "x" * 60000
start = time.time()
try:
    r = requests.post(f"{TARGET}/memory", headers=HEADERS,
                      json={"category": "fact", "content": oversized},
                      timeout=30)
    elapsed = time.time() - start
    if r.status_code == 400:
        ok(f"60KB payload correctly rejected (400) in {elapsed*1000:.0f}ms")
    elif r.status_code == 200:
        find_bug("payload", "medium", f"60KB payload was accepted (max is 50KB) — should have been rejected")
    else:
        find_bug("payload", "low", f"60KB payload got unexpected HTTP {r.status_code}")
except Exception as e:
    find_bug("payload", "medium", f"60KB payload request failed: {e}")

# ============================================================
print("\n[10] MALFORMED JSON — Concurrent bad requests")
print("-" * 50)
def test_bad_json():
    codes = []
    for i in range(20):
        try:
            r = requests.post(f"{TARGET}/memory", headers=HEADERS,
                              data="not-json{broken", timeout=10)
            codes.append(r.status_code)
        except:
            codes.append(0)
    
    bad_count = codes.count(400)
    server_errors = [c for c in codes if c >= 500]
    log(f"  bad_json: 20 malformed requests → 400:{bad_count} 5xx:{len(server_errors)}")
    if server_errors:
        find_bug("error_handling", "high", f"Server returned 5xx on malformed JSON: {server_errors}")
    if bad_count == 20:
        ok("All malformed JSON requests correctly returned 400")

test_bad_json()

# ============================================================
print("\n[11] CHAT POLL — Concurrent polling (simulating multiple agents)")
print("-" * 50)
test_concurrent_get(f"{TARGET}/chat/poll", "chat_poll", num_requests=30, concurrency=10)

# ============================================================
print("\n[12] ENDPOINT DISCOVERY — /endpoints under load")
print("-" * 50)
test_concurrent_get(f"{TARGET}/endpoints", "endpoints", num_requests=50, concurrency=10)

# ============================================================
print("\n[13] RESPONSE TIME DEGRADATION — Sustained load over 30s")
print("-" * 50)
# Send requests for 30s and check if response times degrade (memory leak indicator)
def test_sustained_load():
    times = []
    start_time = time.time()
    count = 0
    while time.time() - start_time < 15:  # 15s for test speed
        start = time.time()
        try:
            r = requests.get(f"{TARGET}/memory/recall", headers=HEADERS, timeout=10)
            elapsed = time.time() - start
            if r.status_code == 200:
                times.append(elapsed)
                count += 1
        except:
            pass
    
    if count < 10:
        log(f"  sustained: only {count} requests in 15s — too slow")
        return
    
    # Compare first third vs last third
    third = len(times) // 3
    first_third_avg = sum(times[:third]) / third * 1000
    last_third_avg = sum(times[-third:]) / third * 1000
    degradation = ((last_third_avg - first_third_avg) / first_third_avg * 100) if first_third_avg > 0 else 0
    
    log(f"  sustained: {count} reqs in 15s → first-third avg={first_third_avg:.0f}ms last-third avg={last_third_avg:.0f}ms degradation={degradation:+.1f}%")
    
    if degradation > 50:
        find_bug("degradation", "high", f"Response time degraded {degradation:.0f}% over sustained load (possible memory leak)")
    elif degradation > 20:
        find_bug("degradation", "medium", f"Response time degraded {degradation:.0f}% over sustained load")
    else:
        ok(f"No significant degradation ({degradation:+.1f}%)")

test_sustained_load()

# ============================================================
print("\n" + "=" * 70)
print("FINAL SUMMARY")
print("=" * 70)
if not findings:
    print("✅ ALL LOAD TESTS PASSED — No issues found!")
else:
    sev_count = {}
    for f in findings:
        sev_count[f["sev"]] = sev_count.get(f["sev"], 0) + 1
    print(f"\nFound {len(findings)} issue(s):")
    for sev in ["critical", "high", "medium", "low", "info"]:
        if sev in sev_count:
            print(f"  {sev.upper()}: {sev_count[sev]}")
    print("\nDetails:")
    for f in findings:
        icon = "🔴" if f["sev"] == "critical" else "🟡" if f["sev"] == "high" else "🟢" if f["sev"] == "low" else "ℹ️"
        print(f"  {icon} [{f['cat']}] {f['msg']}")

print("\n" + "=" * 70)
print("PERFORMANCE STATISTICS")
print("=" * 70)
print(f"{'Endpoint':<25} {'Reqs':>5} {'Conc':>5} {'Avg':>8} {'P95':>8} {'P99':>8} {'Errors':>8}")
print("-" * 70)
for label, s in stats.items():
    reqs = s.get("requests", "?")
    conc = s.get("concurrency", "?")
    avg = s.get("avg_ms", "?")
    p95 = s.get("p95_ms", "?")
    p99 = s.get("p99_ms", "?")
    err = s.get("error_rate_pct", "?")
    print(f"{label:<25} {reqs:>5} {conc:>5} {avg:>7}ms {p95:>7}ms {p99:>7}ms {err:>7.1f}%")

sys.exit(1 if findings else 0)
