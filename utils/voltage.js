export const VOLTAGE_OPTIONS = ["127V", "220V", "Bivolt"];

export function voltageToForm(value) {
  if (!value) return "127V";
  return String(value).toUpperCase() === "BIVOLT" ? "Bivolt" : value;
}

export function voltageToApi(value) {
  if (!value) return null;
  return value === "Bivolt" ? "BIVOLT" : value;
}
