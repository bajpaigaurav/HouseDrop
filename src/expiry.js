export const EXPIRY_OPTIONS = [
  { value: '', label: 'Room default' },
  { value: '5', label: '5 minutes' },
  { value: '60', label: '1 hour' },
  { value: '1440', label: '24 hours' },
  { value: '0', label: 'Never' },
];

export function normalizeExpiryChoice(value) {
  const candidate = String(value ?? '');
  return EXPIRY_OPTIONS.some((option) => option.value === candidate) ? candidate : '';
}

export function expiryMinutes(value) {
  const candidate = normalizeExpiryChoice(value);
  return candidate === '' ? null : Number(candidate);
}
