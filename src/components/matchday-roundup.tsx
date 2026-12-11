import { useState } from "react";
import { roundupFacts } from "../domain/matchday-assist";
import { localDate, validDate } from "../domain/sunday-league";
import type { Snapshot } from "../domain/types";
import { AssistantDraft } from "./assistant-draft";
import { Body, Button, Input, Sheet } from "./ui";

export function MatchdayRoundup({ data }: { data: Snapshot }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => {
    const today = localDate();
    const days = data.matches
      .filter((match) => match.status === "finished")
      .map((match) => localDate(new Date(match.kickoff_at)))
      .sort();
    return days.includes(today) ? today : (days.at(-1) ?? today);
  });
  const facts = validDate(date) ? roundupFacts(data, date) : "";
  return (
    <>
      <Button secondary onPress={() => setOpen(true)}>
        Draft matchday roundup
      </Button>
      {open && (
        <Sheet title="Matchday roundup" visible onClose={() => setOpen(false)}>
          <Input
            label="Matchday date (YYYY-MM-DD)"
            value={date}
            onChangeText={setDate}
            maxLength={10}
          />
          {facts ? (
            <AssistantDraft
              key={facts}
              kind="roundup"
              tournament={data.tournament.id}
              facts={facts}
              path={`/follow/${data.tournament.id}`}
            />
          ) : (
            <Body muted>Choose a date with confirmed full-time results.</Body>
          )}
        </Sheet>
      )}
    </>
  );
}
