import { Linking, Share } from "react-native";
import { whatsappUrl } from "./contact";

export async function sendViaWhatsApp({ phone, text }) {
  const url = whatsappUrl(phone, text);
  if (url) {
    try {
      await Linking.openURL(url);
      return "whatsapp";
    } catch {
      // Falls back to the share sheet below.
    }
  }
  await Share.share({ message: text }).catch(() => {});
  return "share";
}

export function fallbackTrackingText(order, trackingUrl) {
  const name = String(order?.user?.name || "")
    .trim()
    .split(/\s+/)[0];
  const greeting = name ? `Olá, ${name}!` : "Olá!";
  return `${greeting} Acompanhe sua OS #${order?.id} da Pelluci por este link: ${trackingUrl}`;
}
