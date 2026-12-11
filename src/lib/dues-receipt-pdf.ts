import {
  duesAcknowledgement,
  duesIssuer,
  formatDuesAmount,
  formatDuesDate,
  formatDuesMonth,
  type SundayLeaguePayment,
} from "../domain/sunday-league";

export async function createDuesReceiptPdf(payment: SundayLeaguePayment) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const left = 18;
  const right = 192;
  const edge = right - left;
  const ink = "#122b24";
  const muted = "#486254";
  const line = "#d9e7de";
  const green = "#205741";
  const pale = "#edf5f0";
  const voided = Boolean(payment.voided_at);
  const statusColor = voided ? "#7b3b15" : green;
  const statusBackground = voided ? "#fff2e6" : "#e3f2e7";
  const reference = payment.id.toUpperCase();
  const month = formatDuesMonth(payment.dues_month);
  const received = formatDuesDate(payment.paid_on);
  const amount = formatDuesAmount(payment.amount, payment.currency);

  function type(size: number, weight = "normal", color = ink) {
    pdf.setFont("helvetica", weight);
    pdf.setFontSize(size);
    pdf.setTextColor(color);
  }
  function rule(y: number) {
    pdf.setDrawColor(line);
    pdf.setLineWidth(0.3);
    pdf.line(left, y, right, y);
  }

  pdf.setProperties({
    title: `${duesIssuer} | Payment receipt`,
    author: duesIssuer,
    subject: `Monthly dues for ${month}`,
  });

  pdf.setFillColor(green);
  pdf.rect(0, 0, 4, 297, "F");
  type(23, "bold");
  pdf.text(duesIssuer, left, 25);
  type(10, "normal", muted);
  pdf.text("Sunday League monthly dues", left, 32);
  type(14, "bold");
  pdf.text("PAYMENT RECEIPT", right, 24, { align: "right" });
  pdf.setFillColor(statusBackground);
  pdf.roundedRect(right - 27, 28, 27, 8.5, 2, 2, "F");
  type(9, "bold", statusColor);
  pdf.text(voided ? "VOIDED" : "PAID", right - 13.5, 33.5, { align: "center" });
  rule(43);

  type(8, "bold", muted);
  pdf.text("RECEIVED FROM", left, 54);
  pdf.text("PAYMENT DATE", right, 54, { align: "right" });
  type(15, "bold");
  const payer = pdf.splitTextToSize(payment.player_name, 99) as string[];
  pdf.text(payer, left, 62, { lineHeightFactor: 1.2 });
  type(11, "bold");
  pdf.text(received, right, 62, { align: "right" });
  type(8, "bold", muted);
  const referenceY = Math.max(76, 65 + payer.length * 6);
  pdf.text("RECEIPT REFERENCE", left, referenceY);
  type(9);
  pdf.text(reference, left, referenceY + 6);

  const table = referenceY + 15;
  const description = left + 4;
  const period = left + 89;
  const amountEdge = right - 4;
  pdf.setFillColor(pale);
  pdf.roundedRect(left, table, edge, 10, 1.5, 1.5, "F");
  type(8, "bold", green);
  pdf.text("DESCRIPTION", description, table + 6.5);
  pdf.text("DUES PERIOD", period, table + 6.5);
  pdf.text("AMOUNT", amountEdge, table + 6.5, { align: "right" });
  type(10);
  pdf.text("Monthly league dues", description, table + 19);
  pdf.text(month, period, table + 19);
  type(10, "bold");
  pdf.text(amount, amountEdge, table + 19, { align: "right" });
  rule(table + 25);

  const total = table + 32;
  pdf.setFillColor(voided ? statusBackground : green);
  pdf.roundedRect(right - 110, total, 110, 15, 2, 2, "F");
  type(9, "bold", voided ? statusColor : "#ffffff");
  pdf.text(voided ? "ORIGINAL AMOUNT" : "TOTAL PAID", right - 105, total + 9.4);
  type(15, "bold", voided ? statusColor : "#ffffff");
  pdf.text(amount, right - 5, total + 9.7, { align: "right" });

  const note = total + 31;
  type(8, "bold", green);
  pdf.text("PAYMENT NOTE", left, note);
  type(10);
  const message = pdf.splitTextToSize(
    duesAcknowledgement(payment),
    edge,
  ) as string[];
  pdf.text(message, left, note + 7, { lineHeightFactor: 1.35 });
  rule(273);
  type(8, "normal", muted);
  pdf.text("Recorded in Pitchside", left, 281);
  pdf.text(duesIssuer, right, 281, { align: "right" });

  return new File(
    [pdf.output("arraybuffer")],
    `pitchside-dues-${payment.id}.pdf`,
    {
      type: "application/pdf",
    },
  );
}
