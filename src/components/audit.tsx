import type { Snapshot } from "../domain/types";
import { Card, Label, Body } from "./ui";
export function LastChanges({
  data,
  matchId,
}: {
  data: Snapshot;
  matchId: string;
}) {
  const changes = data.audit.filter((a) => a.match_id === matchId).slice(0, 5);
  if (!changes.length) return null;
  return (
    <Card>
      <Label>Last 5 synced changes</Label>
      {changes.map((a) => (
        <Body key={a.id} muted>
          {a.action.startsWith("match_events")
            ? a.before
              ? "Event corrected"
              : "Event added"
            : "Match updated"}{" "}
          · {new Date(a.created_at).toLocaleTimeString()}
        </Body>
      ))}
    </Card>
  );
}
