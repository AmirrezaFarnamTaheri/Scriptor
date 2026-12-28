/** Suggestions explain reconciliation without choosing a write direction for the user. */
export type PlannerReviewDirection = 'create' | 'pull' | 'push' | 'conflict' | 'duplicate mapping' | 'missing event' | 'missing task' | 'equal'
const LABELS: Record<'en' | 'de' | 'fa', Record<PlannerReviewDirection, string>> = {
  en: {
    'missing task': 'Previously linked task absent from this list. Refresh Google Tasks before syncing.',
    create: 'No Google link',
    pull: 'Google changed',
    push: 'Vault changed',
    conflict: 'Both copies differ',
    'duplicate mapping': 'Multiple Google matches — resolve the link before syncing',
    'missing event': 'Google event missing — refresh before changing anything',
    equal: 'Both copies are already aligned',
  },
  de: {
    'missing task': 'Die zuvor verknüpfte Aufgabe fehlt in dieser Liste. Aktualisieren Sie Google Tasks vor der Synchronisierung.',
    create: 'Keine Google-Verknüpfung',
    pull: 'Google wurde geändert',
    push: 'Tresor wurde geändert',
    conflict: 'Beide Kopien unterscheiden sich',
    'duplicate mapping': 'Mehrere Google-Treffer — Zuordnung vor der Synchronisierung klären',
    'missing event': 'Google-Termin fehlt — vor Änderungen aktualisieren',
    equal: 'Beide Kopien sind bereits abgeglichen',
  },
  fa: {
    'missing task': 'وظیفهٔ پیوندشده در این فهرست نیست. پیش از همگام‌سازی، فهرست وظایف گوگل را تازه‌سازی کنید.',
    create: 'به گوگل پیوند ندارد',
    pull: 'نسخهٔ گوگل تغییر کرده است',
    push: 'نسخهٔ مخزن تغییر کرده است',
    conflict: 'دو نسخه متفاوت‌اند',
    'duplicate mapping': 'چند مورد مطابق در گوگل وجود دارد — ابتدا پیوند را اصلاح کنید',
    'missing event': 'رویداد گوگل پیدا نشد — پیش از تغییر دوباره بررسی کنید',
    equal: 'دو نسخه از قبل یکسان هستند',
  },
}
export function plannerReviewDirectionLabel(direction: string, locale: 'en' | 'de' | 'fa'): string {
  return Object.prototype.hasOwnProperty.call(LABELS.en, direction)
    ? LABELS[locale][direction as PlannerReviewDirection]
    : direction
}
