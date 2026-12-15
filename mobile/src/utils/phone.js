// Enlaces de Llamar y WhatsApp de la ficha (C11-06 §8.3). Puro.

// Prefijo por región del móvil. ponytail: tabla corta; fuera de ella, WhatsApp se apaga.
const CALLING = {
  ES: '34', MX: '52', AR: '54', CO: '57', CL: '56', PE: '51', UY: '598', VE: '58', EC: '593',
  US: '1', GB: '44', PT: '351', FR: '33', IT: '39', DE: '49',
};

/** Región de un locale BCP 47 («es-ES» → «ES»), o null. */
export const regionOf = (locale) => /[-_]([A-Za-z]{2})\b/.exec(locale ?? '')?.[1]?.toUpperCase() ?? null;

/** `tel:` con el número tal cual (sin espacios), o null sin teléfono. */
export function telUrl(phone) {
  const p = (phone ?? '').replace(/[^\d+]/g, '');
  return p ? `tel:${p}` : null;
}

/** wa.me con prefijo: el suyo si empieza por + o 00; si no, el de la región. null si no se puede. */
export function whatsappUrl(phone, region) {
  const raw = (phone ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (raw.startsWith('+')) return `https://wa.me/${digits}`;
  if (digits.startsWith('00')) return `https://wa.me/${digits.slice(2)}`;
  const cc = CALLING[region];
  return cc ? `https://wa.me/${cc}${digits}` : null;
}
