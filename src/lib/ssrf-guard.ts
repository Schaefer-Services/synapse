/**
 * Shared SSRF (Server-Side Request Forgery) guard.
 *
 * Consolidates the three previously-duplicated blocklists from:
 *   - webhooks.ts  (isWebhookUrlAllowed)
 *   - tools.ts     (isUrlAllowed)
 *   - admin/routes.ts (script import SSRF check)
 *
 * All outbound HTTP requests (webhooks, cron jobs, script imports) MUST
 * pass through one of these functions before the request is made.
 *
 * Blocklist covers:
 *   - Loopback (127.0.0.1, ::1, localhost, IPv6-mapped)
 *   - Link-local 169.254.0.0/16 (full range, not just .254)
 *   - IPv6 link-local fe80::/10
 *   - CGNAT 100.64.0.0/10
 *   - Benchmark 198.18.0.0/15
 *   - RFC 1918 private (10.0.0.0/8, 172.16-31.0.0/12, 192.168.0.0/16)
 *   - IPv6 ULA fc00::/7
 *   - Multicast 224.0.0.0/4
 *   - .local / .internal TLDs
 *   - Hex (0x...) and decimal (2130706433) IP notation
 *   - 0.0.0.0
 */

/**
 * Check if a hostname string matches any private/reserved IP pattern.
 * This is a string-based pre-DNS-resolution check (defense-in-depth;
 * does NOT replace post-resolution IP validation for DNS rebinding).
 */
export function isPrivateHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();

  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h === '[::ffff:127.0.0.1]' ||
    h === '[::ffff:7f00:1]' ||
    // F5-CB-3-5: IPv4-mapped IPv6 bypass — ::ffff:a.b.c.d
    /^::ffff:\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/i.test(h) ||
    // Full link-local range 169.254.0.0/16 (not just .169.254)
    h.startsWith('169.254.') ||
    // CGNAT 100.64.0.0/10
    (h.startsWith('100.') && parseInt(h.split('.')[1], 10) >= 64 && parseInt(h.split('.')[1], 10) <= 127) ||
    // Benchmark 198.18.0.0/15
    (h.startsWith('198.') && (parseInt(h.split('.')[1], 10) === 18 || parseInt(h.split('.')[1], 10) === 19)) ||
    // RFC 1918
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    (h.startsWith('172.') && parseInt(h.split('.')[1], 10) >= 16 && parseInt(h.split('.')[1], 10) <= 31) ||
    // IPv6 Unique Local Addresses fc00::/7 (fc and fd only; fb is NOT in this range)
    h.startsWith('fd') || h.startsWith('fc') ||
    // F5-Iter2: IPv6 link-local fe80::/10 — fe8, fe9, fea, feb
    // These are only valid on the local network segment and must never
    // be reached by server-side outbound requests (SSRF vector).
    /^fe[8-9a-b]/i.test(h) ||
    // Multicast 224.0.0.0/4
    (h.startsWith('224.') || h.startsWith('225.') || h.startsWith('226.') || h.startsWith('227.') ||
     h.startsWith('228.') || h.startsWith('229.') || h.startsWith('230.') || h.startsWith('231.') ||
     h.startsWith('232.') || h.startsWith('233.') || h.startsWith('234.') || h.startsWith('235.') ||
     h.startsWith('236.') || h.startsWith('237.') || h.startsWith('238.') || h.startsWith('239.')) ||
    // Reserved .local / .internal TLDs
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    // Hex notation: 0x7f000001 = 127.0.0.1
    /^0x[0-9a-f]{1,8}$/i.test(h) ||
    // Decimal notation: 2130706433 = 127.0.0.1
    /^\d{1,10}$/.test(h)
  );
}

/**
 * Webhook URL guard: blocks all private IPs + self-reference.
 * Webhooks are outbound-only (no self-referencing needed).
 */
export function isWebhookUrlAllowed(urlStr: string): boolean {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  if (isPrivateHostname(url.hostname)) return false;

  // Block self-referencing (prevent circular webhook triggers)
  const selfHost = (process.env.SYNAPSE_HOST || 'synapse').toLowerCase();
  if (url.hostname.toLowerCase() === selfHost || url.hostname.toLowerCase().endsWith('.' + selfHost)) return false;

  return true;
}

/**
 * Cron URL guard: blocks private IPs EXCEPT self (same Synapse instance).
 * Cron jobs may legitimately call the Synapse instance itself.
 * Only standard ports (80, 443, SYNAPSE_PORT) are allowed.
 */
export function isCronUrlAllowed(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  const hostname = url.hostname.toLowerCase();
  const port = parseInt(url.port || (url.protocol === 'https:' ? '443' : '80'), 10);

  // Check if URL points to THIS Synapse instance
  const selfHost = (process.env.SYNAPSE_HOST || 'synapse').toLowerCase();
  const selfPort = parseInt(process.env.SYNAPSE_PORT || '3000', 10);
  const isSelf = hostname === selfHost && port === selfPort;

  // Block private IPs unless it's the self-reference
  if (isPrivateHostname(hostname) && !isSelf) return false;

  // Block non-standard ports (only 80, 443, and SYNAPSE_PORT allowed)
  const synapsePort = parseInt(process.env.SYNAPSE_PORT || '3000', 10);
  if (port !== 80 && port !== 443 && port !== synapsePort && !isNaN(port)) return false;

  return true;
}