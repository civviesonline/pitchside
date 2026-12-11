import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import {
  Page,
  Back,
  Title,
  Label,
  Chip,
  Input,
  Button,
  Body,
  styles,
} from "../src/components/ui";
import { useData, dispatch, newId, canEdit } from "../src/state/store";
import { attempt } from "../src/lib/actions";
export default function Fixture() {
  const d = useData(),
    [home, setHome] = useState(d.teams[0]?.id ?? ""),
    [away, setAway] = useState(d.teams[1]?.id ?? ""),
    [format, setFormat] = useState(d.tournament.default_format),
    [duration, setDuration] = useState(
      String(d.tournament.default_duration_minutes),
    ),
    [breakTime, setBreak] = useState(String(d.tournament.halftime_minutes)),
    [date, setDate] = useState(new Date().toLocaleDateString("en-CA")),
    [time, setTime] = useState("15:00"),
    [pitch, setPitch] = useState(d.tournament.details?.venue ?? "Pitch 1"),
    [week, setWeek] = useState("1"),
    [busy, setBusy] = useState(false);
  const kickoff = `${date}T${time}:00`;
  return (
    <Page>
      <Back />
      <Title>Create fixture</Title>
      <Label>Home team</Label>
      <View style={styles.wrap}>
        {d.teams.map((t) => (
          <Chip
            key={t.id}
            selected={home === t.id}
            onPress={() => setHome(t.id)}
          >
            {t.name}
          </Chip>
        ))}
      </View>
      <Label>Away team</Label>
      <View style={styles.wrap}>
        {d.teams
          .filter((t) => t.id !== home)
          .map((t) => (
            <Chip
              key={t.id}
              selected={away === t.id}
              onPress={() => setAway(t.id)}
            >
              {t.name}
            </Chip>
          ))}
      </View>
      <Label>Match format</Label>
      <View style={styles.wrap}>
        <Chip
          selected={format === "two_halves"}
          onPress={() => {
            setFormat("two_halves");
            setDuration("25");
          }}
        >
          Two halves
        </Chip>
        <Chip
          selected={format === "single"}
          onPress={() => {
            setFormat("single");
            setDuration("60");
          }}
        >
          Full stretch
        </Chip>
      </View>
      <Input
        label={
          format === "two_halves" ? "Minutes per half" : "Duration in minutes"
        }
        value={duration}
        onChangeText={setDuration}
        keyboardType="numeric"
      />
      {format === "two_halves" && (
        <Input
          label="Half-time break (minutes)"
          value={breakTime}
          onChangeText={setBreak}
          keyboardType="numeric"
        />
      )}
      <Input
        label="Match date (YYYY-MM-DD)"
        value={date}
        onChangeText={setDate}
        placeholder="2026-12-06"
      />
      <Input
        label="Kickoff time (24-hour)"
        value={time}
        onChangeText={setTime}
        placeholder="15:00"
      />
      <Body muted>
        Times use this phone’s timezone:{" "}
        {Intl.DateTimeFormat().resolvedOptions().timeZone}.
      </Body>
      <Input label="Pitch" value={pitch} onChangeText={setPitch} />
      <Input
        label="Week"
        value={week}
        onChangeText={setWeek}
        keyboardType="numeric"
      />
      <Button
        disabled={!canEdit() || busy || d.teams.length < 2}
        onPress={() =>
          attempt(async () => {
            if (home === away || !home || !away)
              throw Error("Choose two different teams");
            if (
              !Number.isFinite(Date.parse(kickoff)) ||
              !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
              !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
            )
              throw Error("Enter a valid match date and 24-hour time");
            if (
              !/^\d+$/.test(duration) ||
              +duration < 1 ||
              +duration > 120 ||
              !/^\d+$/.test(week) ||
              +week < 1 ||
              !/^\d+$/.test(breakTime) ||
              +breakTime > 30
            )
              throw Error("Check duration, half-time and week");
            setBusy(true);
            try {
              const id = newId();
              await dispatch("match.save", {
                id,
                home_team_id: home,
                away_team_id: away,
                kickoff_at: new Date(kickoff).toISOString(),
                pitch: pitch.trim(),
                week: +week,
                format,
                duration_minutes: +duration,
                halftime_minutes: format === "single" ? 0 : +breakTime,
              });
              router.replace(`/match/${id}`);
            } finally {
              setBusy(false);
            }
          })
        }
      >
        Save fixture
      </Button>
    </Page>
  );
}
