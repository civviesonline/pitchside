import { useRef, useState } from "react";
import { View } from "react-native";
import MessageCircle from "lucide-react-native/icons/message-circle";
import { Body, Button, Card, Chip, Input, Label, Sheet, styles } from "./ui";
import {
  duesReceipt,
  formatDuesAmount,
  formatDuesMonth,
  localDate,
  monthlyDuesAmount,
  monthlyDuesCurrency,
  normalizeWhatsAppPhone,
  validWhatsAppPhone,
  validDate,
  type SundayLeaguePayment,
  type SundayLeaguePlayer,
} from "../domain/sunday-league";
import { confirm } from "../lib/actions";
import { downloadFile } from "../lib/browser";
import { createDuesReceiptPdf } from "../lib/dues-receipt-pdf";
import {
  recordSundayPayment,
  useSundayPayments,
  voidSundayPayment,
} from "../lib/sunday-league";
import { C } from "../lib/theme";
import { whatsappUrl } from "../lib/tournament-share";
import { newId } from "../state/store";

function receiptRecipient(number?: string | null) {
  const phone = normalizeWhatsAppPhone(number ?? "");
  return validWhatsAppPhone(phone) ? phone : null;
}

function openWhatsAppReceipt(payment: SundayLeaguePayment, phone: string) {
  window.open(
    whatsappUrl(duesReceipt(payment), phone),
    "_blank",
    "noopener,noreferrer",
  );
}

export function SundayDues({
  owner,
  players,
  online,
}: {
  owner: string;
  players: SundayLeaguePlayer[];
  online: boolean;
}) {
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  const [filter, setFilter] = useState<"All" | "Paid" | "Unpaid">("All");
  const [search, setSearch] = useState("");
  const [recording, setRecording] = useState<SundayLeaguePlayer>();
  const [viewing, setViewing] = useState<SundayLeaguePayment>();
  const [reminder, setReminder] = useState<{
    player: SundayLeaguePlayer;
    month: string;
    message: string;
  }>();
  const selectedMonth = validDate(`${month}-01`) ? `${month}-01` : "";
  const payments = useSundayPayments(owner, selectedMonth);
  const history = payments.data ?? [];
  const confirmed = history.filter((payment) => !payment.voided_at);
  const paidBy = new Map(
    confirmed.map((payment) => [payment.player_id, payment]),
  );
  const included = players.filter(
    (player) => player.active || paidBy.has(player.id),
  );
  const unpaidCount = included.filter(
    (player) => !paidBy.has(player.id),
  ).length;
  const term = search.trim().toLocaleLowerCase();
  const visible = included.filter(
    (player) =>
      player.name.toLocaleLowerCase().includes(term) &&
      (filter === "All" || paidBy.has(player.id) === (filter === "Paid")),
  );
  const receipt =
    viewing &&
    (history.find((payment) => payment.id === viewing.id) ?? viewing);
  const voided = history.filter((payment) => payment.voided_at);

  return (
    <>
      <Card>
        <Label>Monthly dues ledger</Label>
        <Input
          label="Dues month (YYYY-MM)"
          value={month}
          onChangeText={setMonth}
          placeholder="YYYY-MM"
          maxLength={7}
        />
        {selectedMonth && !payments.isPending && !payments.isError && (
          <Body>
            {formatDuesMonth(selectedMonth)} · {confirmed.length} paid ·{" "}
            {unpaidCount} unpaid
          </Body>
        )}
      </Card>
      {!selectedMonth ? (
        <Body muted>Enter a month in YYYY-MM format.</Body>
      ) : payments.isError ? (
        <Card>
          <Body>Could not load payments for this month.</Body>
          <Button
            secondary
            disabled={!online}
            onPress={() => void payments.refetch()}
          >
            Try again
          </Button>
        </Card>
      ) : payments.isPending ? (
        <Body muted>Loading payments…</Body>
      ) : (
        <>
          <View style={styles.wrap}>
            {(["All", "Paid", "Unpaid"] as const).map((choice) => (
              <Chip
                key={choice}
                selected={choice === filter}
                onPress={() => setFilter(choice)}
              >
                {choice}
              </Chip>
            ))}
          </View>
          {included.length > 0 && (
            <Input
              label="Find a player"
              value={search}
              onChangeText={setSearch}
              maxLength={80}
            />
          )}
          {visible.length === 0 && (
            <Body muted>
              {players.length
                ? "No players in this view."
                : "Register a player to start tracking dues."}
            </Body>
          )}
          {visible.map((player) => {
            const payment = paidBy.get(player.id);
            const phone = receiptRecipient(player.whatsapp_phone);
            return (
              <Card key={player.id}>
                <Label color={payment ? C.lime : C.amber}>
                  {payment ? "Paid" : "Unpaid"}
                </Label>
                {payment ? (
                  <Button
                    secondary
                    label={
                      phone
                        ? `Open WhatsApp receipt for ${player.name}`
                        : `Preview receipt for ${player.name}`
                    }
                    onPress={() =>
                      phone
                        ? openWhatsAppReceipt(payment, phone)
                        : setViewing(payment)
                    }
                  >
                    {phone && <MessageCircle size={16} color={C.lime} />}{" "}
                    {player.name}
                  </Button>
                ) : (
                  <Body>{player.name}</Body>
                )}
                {phone && <Body muted>WhatsApp ending {phone.slice(-4)}</Body>}
                {payment ? (
                  <>
                    <Body muted>
                      {formatDuesAmount(payment.amount, payment.currency)} ·{" "}
                      {payment.paid_on}
                    </Body>
                    <Button
                      secondary
                      label={`View receipt for ${player.name}`}
                      onPress={() => setViewing(payment)}
                    >
                      View receipt
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      secondary
                      disabled={!online}
                      label={`Record payment for ${player.name}`}
                      onPress={() => setRecording(player)}
                    >
                      Record payment
                    </Button>
                    {phone && player.active && (
                      <Button
                        secondary
                        label={`Draft dues reminder for ${player.name}`}
                        onPress={() => {
                          const amount = formatDuesAmount(
                            monthlyDuesAmount,
                            monthlyDuesCurrency,
                          );
                          setReminder({
                            player,
                            month: selectedMonth,
                            message: `Hello ${player.name},\nA quick reminder that your ${formatDuesMonth(selectedMonth)} monthly dues of ${amount} are pending with Empire Community FA. If you've already paid, please reply so we can check our records. Thank you!`,
                          });
                        }}
                      >
                        Draft WhatsApp reminder
                      </Button>
                    )}
                  </>
                )}
              </Card>
            );
          })}
          {voided.length > 0 && (
            <Card>
              <Label>Voided receipts</Label>
              {voided.map((payment) => (
                <Button
                  key={payment.id}
                  secondary
                  onPress={() => setViewing(payment)}
                >
                  {`${payment.player_name} · ${formatDuesAmount(payment.amount, payment.currency)} · ${payment.id.slice(0, 8).toUpperCase()}`}
                </Button>
              ))}
            </Card>
          )}
        </>
      )}
      {reminder && (
        <Sheet
          title="Review dues reminder"
          visible
          onClose={() => setReminder(undefined)}
        >
          <Body muted>
            To {reminder.player.name} · {formatDuesMonth(reminder.month)}
          </Body>
          <Input
            label="Reminder message"
            value={reminder.message}
            multiline
            onChangeText={(message) =>
              setReminder((current) =>
                current ? { ...current, message } : current,
              )
            }
          />
          <Button
            disabled={
              !online ||
              !reminder.message.trim() ||
              reminder.month !== selectedMonth ||
              !payments.isSuccess ||
              paidBy.has(reminder.player.id)
            }
            onPress={() => {
              const recipient = receiptRecipient(
                players.find((player) => player.id === reminder.player.id)
                  ?.whatsapp_phone,
              );
              if (recipient)
                window.open(
                  whatsappUrl(reminder.message.trim(), recipient),
                  "_blank",
                  "noopener,noreferrer",
                );
            }}
          >
            Open WhatsApp reminder
          </Button>
        </Sheet>
      )}
      {recording && (
        <PaymentForm
          owner={owner}
          player={recording}
          month={selectedMonth}
          online={online}
          close={() => setRecording(undefined)}
          saved={(payment) => {
            setRecording(undefined);
            setViewing(payment);
          }}
        />
      )}
      {receipt && (
        <ReceiptSheet
          owner={owner}
          key={receipt.id}
          payment={receipt}
          phone={receiptRecipient(
            players.find((player) => player.id === receipt.player_id)
              ?.whatsapp_phone,
          )}
          online={online}
          close={() => setViewing(undefined)}
        />
      )}
    </>
  );
}

function PaymentForm({
  owner,
  player,
  month,
  online,
  close,
  saved,
}: {
  owner: string;
  player: SundayLeaguePlayer;
  month: string;
  online: boolean;
  close: () => void;
  saved: (payment: SundayLeaguePayment) => void;
}) {
  const [amount, setAmount] = useState(String(monthlyDuesAmount));
  const [currency, setCurrency] = useState(monthlyDuesCurrency);
  const [date, setDate] = useState(localDate);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<string | null>(null);
  const sending = useRef(false);
  async function save() {
    if (!online || sending.current) return;
    const value = amount.trim();
    const code = currency.trim().toUpperCase();
    if (
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(value) ||
      Number(value) <= 0 ||
      !/^[A-Z]{3}$/.test(code) ||
      !validDate(date) ||
      !validDate(month)
    ) {
      setMessage(
        "Enter a positive amount, a three-letter currency code, and a valid date received.",
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const payment = await recordSundayPayment(owner, {
        id: (request.current ??= newId()),
        player_id: player.id,
        dues_month: month,
        amount: Number(value),
        currency: code,
        paid_on: date,
      });
      saved(payment);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not record this payment.",
      );
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }
  return (
    <Sheet title="Record dues payment" visible onClose={close}>
      <Body>
        {player.name} · {formatDuesMonth(month)}
      </Body>
      <Input
        label="Amount received"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        maxLength={13}
      />
      <Input
        label="Currency code"
        value={currency}
        onChangeText={setCurrency}
        placeholder={monthlyDuesCurrency}
        maxLength={3}
      />
      <Input
        label="Date received (YYYY-MM-DD)"
        value={date}
        onChangeText={setDate}
        placeholder="YYYY-MM-DD"
        maxLength={10}
      />
      {message && (
        <View accessibilityLiveRegion="polite">
          <Body>{message}</Body>
        </View>
      )}
      <Button disabled={!online || busy} onPress={() => void save()}>
        {busy ? "Saving…" : "Confirm payment"}
      </Button>
    </Sheet>
  );
}

function ReceiptSheet({
  owner,
  payment,
  phone,
  online,
  close,
}: {
  owner: string;
  payment: SundayLeaguePayment;
  phone?: string | null;
  online: boolean;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const text = duesReceipt(payment);
  async function download() {
    setBusy(true);
    setMessage("");
    try {
      downloadFile(await createDuesReceiptPdf(payment));
    } catch {
      setMessage("Could not prepare the PDF. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Dues receipt" visible onClose={close}>
      <Card>
        <Label color={payment.voided_at ? C.amber : C.lime}>
          {payment.voided_at
            ? "Voided receipt"
            : "Payment received and confirmed"}
        </Label>
        <Body>{text}</Body>
      </Card>
      {payment.voided_at ? null : phone ? (
        <>
          <Body muted>WhatsApp recipient {phone}</Body>
          <Button onPress={() => openWhatsAppReceipt(payment, phone)}>
            Open receipt in WhatsApp
          </Button>
        </>
      ) : (
        <Body muted>
          Add a WhatsApp number to this player’s roster entry to open their
          chat.
        </Body>
      )}
      <Button secondary disabled={busy} onPress={() => void download()}>
        {busy ? "Preparing PDF…" : "Download PDF receipt"}
      </Button>
      {!payment.voided_at && (
        <Button
          secondary
          danger
          disabled={!online}
          onPress={() =>
            confirm(
              "Void this receipt?",
              "This payment will be marked void. You can record a replacement for this month.",
              async () => {
                await voidSundayPayment(owner, payment);
                close();
              },
            )
          }
        >
          Void receipt
        </Button>
      )}
      {message && (
        <View accessibilityLiveRegion="polite">
          <Body>{message}</Body>
        </View>
      )}
    </Sheet>
  );
}
