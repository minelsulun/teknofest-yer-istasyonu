// WiFi tarzı çekim / link çubukları (4 diş).
// Eşikler: ≥90 İyi · ≥70 Orta · ≥40 Zayıf · <40 Kritik

export function barsFromPct(pct) {
  if (pct == null || !Number.isFinite(pct)) return 0;
  if (pct >= 90) return 4;
  if (pct >= 70) return 3;
  if (pct >= 40) return 2;
  if (pct > 0) return 1;
  return 0;
}

export function barsTone(pct) {
  if (pct == null) return 'none';
  if (pct >= 90) return 'good';
  if (pct >= 70) return 'fair';
  if (pct >= 40) return 'weak';
  return 'crit';
}

/** HTML: 4 yükselen çubuk + isteğe bağlı etiket */
export function signalBarsHtml(pct, { compact = false, showPct = true, label = null } = {}) {
  const n = barsFromPct(pct);
  const tone = barsTone(pct);
  const title = pct == null ? 'Link yok' : `${pct}%${label ? ` · ${label}` : ''}`;
  const bars = [1, 2, 3, 4].map((i) =>
    `<i class="sigbar${i <= n ? ' on' : ''}" style="--h:${30 + i * 18}%"></i>`).join('');
  const meta = showPct && pct != null
    ? `<span class="sigmeta">${pct}%${label && !compact ? ` · ${label}` : ''}</span>`
    : '';
  return `<span class="sigbars tone-${tone}${compact ? ' compact' : ''}" title="${title}" aria-label="${title}">${bars}${meta}</span>`;
}
