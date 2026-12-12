// Signed tracking tokens for show-up emails: opens (a 1x1 image) and clicks (a redirect to a
// link stored with the sent email, by position, so the redirect can never point anywhere else).
import { safeEqual, sign } from "@/lib/security";

const trackingKey = () => `show-up:${process.env.ENCRYPTION_KEY || ""}`;
const signature = (sendId: string, part: number | "o") => sign(`${sendId}:${part}`, trackingKey()).slice(0, 32);

/** `<send id>.<link position, or "o" for opens>.<signature>` */
export function trackingToken(sendId: string, part: number | "o") {
  return `${sendId}.${part}.${signature(sendId, part)}`;
}
export function readTrackingToken(token: string) {
  const match = /^([a-z0-9]{10,40})\.(o|\d{1,2})\.([a-f0-9]{32})$/.exec(token);
  if (!match) return null;
  const [, sendId, raw, given] = match;
  const part = raw === "o" ? ("o" as const) : Number(raw);
  if (!safeEqual(given, signature(sendId, part))) return null;
  return { sendId, part };
}
