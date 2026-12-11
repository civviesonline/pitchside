import type { Position } from "./types";

export type SundayLeaguePlayer = {
  id: string;
  name: string;
  whatsapp_phone: string | null;
  shirt_number: number | null;
  position: Position | null;
  active: boolean;
};

export type SundayLeaguePayment = {
  id: string;
  player_id: string;
  player_name: string;
  dues_month: string;
  amount: number;
  currency: string;
  paid_on: string;
  voided_at: string | null;
};

export const monthlyDuesAmount = 1500;
export const monthlyDuesCurrency = "NGN";

export function normalizeWhatsAppPhone(value: string) {
  const compact = value
    .trim()
    .replace(/[\s()-]/g, "")
    .replace(/^00(?=[1-9])/, "+");
  const nigerianNumber = /^(?:\+?2340?|0)?([1-9]\d{9})$/.exec(compact);
  return nigerianNumber ? "+234" + nigerianNumber[1] : compact;
}

export function validWhatsAppPhone(value: string) {
  return value.startsWith("+234")
    ? /^\+234[1-9]\d{9}$/.test(value)
    : /^\+[1-9]\d{7,14}$/.test(value);
}

export function localDate(now = new Date()) {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function formatDuesMonth(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function formatDuesAmount(value: number, currency: string) {
  return `${currency} ${new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}`;
}

export const duesIssuer = "Empire Community FA";

export function formatDuesDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function duesAcknowledgement(payment: SundayLeaguePayment) {
  const month = formatDuesMonth(payment.dues_month);
  const confirmation = payment.voided_at
    ? `${duesIssuer} voided this dues receipt for ${month}.`
    : `${duesIssuer} has received your monthly dues for ${month}. Thank you.`;
  return `Hello ${payment.player_name},\n\n${confirmation}`;
}

export function duesReceipt(payment: SundayLeaguePayment) {
  const amount = formatDuesAmount(payment.amount, payment.currency);
  return [
    duesAcknowledgement(payment),
    "",
    `${payment.voided_at ? "Original amount" : "Amount received"}: ${amount}`,
    `Date received: ${formatDuesDate(payment.paid_on)}`,
    `Receipt reference: ${payment.id.toUpperCase()}`,
    "",
    duesIssuer,
  ].join("\n");
}
