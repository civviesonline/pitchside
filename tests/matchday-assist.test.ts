import { test } from "node:test";
import assert from "node:assert/strict";
import seed from "../src/data/seed.json";
import {
  duplicateRosterNames,
  matchRecapFacts,
  rosterNames,
  roundupFacts,
  suggestedGoal,
} from "../src/domain/matchday-assist";
import { eligible } from "../src/domain/football";
import { localDate } from "../src/domain/sunday-league";
import type { Snapshot } from "../src/domain/types";

const data = { ...seed, audit: [] } as Snapshot;

test("touchline commands resolve the confirmed roster and reject overturned calls", () => {
  const match = data.matches.find((entry) => entry.status === "live")!;
  const home = data.teams.find((team) => team.id === match.home_team_id)!;
  const player = eligible(data, match, home.id)[0];
  assert.deepEqual(
    suggestedGoal(data, match, `Goal for home, ${player.name}, 18th minute`),
    {
      team: home.id,
      player: player.id,
      minute: 18,
    },
  );
  assert.equal(
    suggestedGoal(data, match, "No goal for home, offside").team,
    "",
  );
  assert.equal(suggestedGoal(data, match, "Goal for home or away").team, "");
  assert.equal(
    suggestedGoal(data, match, `Goal for ${home.short_code}`).player,
    "",
  );
});

test("roster import preserves names and flags repeats across spellings and spacing", () => {
  assert.deepEqual(
    rosterNames("1. Chidi Okeke\n• Mariam Sani\n\n   Ada   Joe"),
    ["Chidi Okeke", "Mariam Sani", "Ada   Joe"],
  );
  assert.deepEqual(
    duplicateRosterNames(
      ["ada joe", "Mariam Sani", "MARIAM  SANI"],
      ["Ada   Joe"],
    ),
    ["ada joe", "MARIAM  SANI"],
  );
});

test("match briefs use confirmed results and exclude uncredited goals", () => {
  const match = data.matches.find((entry) => entry.status === "finished")!;
  const result = matchRecapFacts(
    data,
    { ...match, score_override_home: 3, score_override_away: 2 },
    3,
  );
  assert.match(result, /3–2/);
  assert.match(result, /3 match photos/);
  assert.doesNotMatch(result, /\bUnassigned\b/);
  const playingDate = localDate(new Date(match.kickoff_at));
  assert.match(roundupFacts(data, playingDate), /Matchday roundup/);
  assert.equal(roundupFacts(data, "1901-01-01"), "");
});
