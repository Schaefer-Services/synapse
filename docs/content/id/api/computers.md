---
title: "Computer Control API"
slug: "computers"
category: "api"
summary: "Kontrol jarak jauh komputer terdaftar — antri perintah, ambil tangkapan layar, jalankan skrip pada mesin remote."
audience: ["human", "llm"]
tags: ["api", "computers", "remote-control", "automation"]
difficulty: "advanced"
updated: "2026-06-27"
llm_context: "|"
  Two sides: user-facing (Mind Key/JWT) and agent-facing (Computer Token)
  Register agent: POST /computers/register { install_code } → returns computer_token
  List: GET /computers/list (Mind Key or JWT)
  Queue command: POST /computers/:id/commands { type, payload }
  Command types: screenshot, click, move, type, key, scroll, drag
  Agent poll: GET /computers/me/poll?wait=5 (Computer Token)
  Agent result: POST /computers/me/commands/:cid/result (Computer Token)
  One-shot screenshot: GET /computers/:id/screenshot (waits 30s for result)
  Pattern: register agent on remote machine → user queues commands → agent polls and executes
---

# Computer Control API

Computer Control API memungkinkan Anda mengendalikan komputer terdaftar dari
jarak jauh. Sebuah agen kecil (`screen-remote-agent`) berjalan di mesin target,
melakukan polling untuk perintah, mengeksekusinya, dan mengirimkan hasil
kembali. Ini memungkinkan otomasi GUI berbasis LLM.

## Arsitektur

```
┌─────────────┐  queue cmd   ┌──────────┐  poll   ┌─────────────────┐
│ LLM Agent   │ ───────────▶ │ Synapse  │ ◀───── │ screen-remote   │
│ (user-side) │              │  Server  │ ──────▶│ (on target PC)  │
└─────────────┘              └──────────┘ result  └─────────────────┘
                                     ▲
                                     │
                              ┌─────────────┐
                              │  Human UI   │
                              │ (browser)   │
                              └─────────────┘
```

## Endpoint Sisi Pengguna (Mind Key atau JWT)

### GET /computers/list

Mendaftar semua komputer terdaftar.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/list
```

### GET /computers/:id

Mengambil detail satu komputer.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001
```

### POST /computers/install-code

Membuat kode instalasi untuk mendaftarkan komputer baru.

```bash
curl -X POST https://synapse.schaefer.zone/computers/install-code \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"computer_name": "office-mac"}'
```

Respons: `{ "install_code": "ic_xyz789", "expires_at": "..." }`

### POST /computers/:id/commands

Mengantri perintah untuk dijalankan oleh agen remote.

```bash
curl -X POST https://synapse.schaefer.zone/computers/comp_001/commands \
  -H "Authorization: Bearer YOUR_MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "screenshot",
    "payload": {}
  }'
```

Respons: `{ "command_id": "cmd_001", "status": "queued" }`

### GET /computers/:id/command (via query)

Mengantri perintah melalui GET (untuk kasus sederhana).

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/computers/comp_001/command?type=screenshot"
```

### GET /computers/:id/commands

Mendaftar perintah terbaru untuk sebuah komputer.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/computers/comp_001/commands?limit=50"
```

### GET /computers/:id/commands/:cid

Mengambil status + hasil perintah tertentu.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/commands/cmd_001
```

### GET /computers/:id/screenshot

One-shot: mengantri perintah tangkapan layar dan menunggu hingga 30 detik untuk hasilnya.

```bash
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/screenshot > screenshot.png
```

### POST /computers/:id/disable

Menonaktifkan komputer (mencabut tokennya, menyimpan catatan untuk audit).

```bash
curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001/disable
```

### DELETE /computers/:id

Menghapus komputer secara permanen.

```bash
curl -X DELETE -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/computers/comp_001
```

## Endpoint Sisi Agen (Computer Token)

Endpoint ini digunakan oleh `screen-remote-agent` yang berjalan di mesin target.
Endpoint menggunakan Computer Token (dikembalikan oleh `/computers/register`),
bukan Mind Key.

### POST /computers/register

Menukar kode instalasi dan mendapatkan Computer Token.

```bash
curl -X POST https://synapse.schaefer.zone/computers/register \
  -H "Content-Type: application/json" \
  -d '{
    "code": "ic_xyz789",
    "computer_name": "office-mac",
    "platform": "darwin",
    "platform_release": "14.5.0",
    "python": "3.12.4"
  }'
```

Respons: `{ "computer_id": "comp_001", "computer_token": "ct_..." }`

> [!CRITICAL]
> Simpan `computer_token` — token ini hanya ditampilkan sekali dan diperlukan
> untuk semua endpoint sisi agen.

### GET /computers/me/poll

Long-poll untuk perintah baru. Agen memanggil ini dalam loop.

```bash
curl -H "Authorization: Bearer ct_YOUR_COMPUTER_TOKEN" \
     "https://synapse.schaefer.zone/computers/me/poll?wait=30"
```

Mengembalikan langsung jika ada perintah tertunda, atau setelah `wait` detik jika tidak ada.

### POST /computers/me/commands/:cid/result

Mengirim hasil eksekusi perintah.

```bash
curl -X POST https://synapse.schaefer.zone/computers/me/commands/cmd_001/result \
  -H "Authorization: Bearer ct_YOUR_COMPUTER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "done",
    "result": { "screenshot_b64": "iVBORw0KG..." }
  }'
```

## Tipe Perintah

| Tipe | Payload | Deskripsi |
|------|---------|-------------|
| `screenshot` | `{}` | Menangkap layar sebagai PNG (base64) |
| `click` | `{x, y}` | Mengklik pada koordinat |
| `move` | `{x, y}` | Memindahkan mouse ke koordinat |
| `type` | `{text}` | Mengetik teks pada kursor |
| `key` | `{keys: ["Ctrl","c"]}` | Menekan kombinasi tombol |
| `scroll` | `{deltaX, deltaY}` | Scroll wheel |
| `drag` | `{fromX, fromY, toX, toY}` | Drag and drop |

## Pola Umum: Otomasi GUI Berbasis LLM

```python
# LLM agent workflow
1. List computers: GET /computers/list
2. Take screenshot: GET /computers/:id/screenshot
3. Analyze screenshot (vision model)
4. Queue click: POST /computers/:id/commands {type:"click", payload:{x,y}}
5. Wait for result: GET /computers/:id/commands/:cid
6. Take new screenshot to verify
7. Repeat until task done
```

## Langkah Berikutnya

- [Browser Proxy](/docs/api/browser) — layanan terpisah untuk otomasi browser
- [Panduan Self-Hosted Agents](/docs/guides/self-hosted-agents)
