export type Position = "GK" | "DF" | "MF" | "FW";
export type Team = {
  id: string;
  tournament_id: string;
  name: string;
  short_code: string;
  crest_color: string;
  slogan?: string | null;
  registration_crest?: boolean;
};
export type Player = {
  id: string;
  team_id: string;
  name: string;
  shirt_number: number | null;
  position: Position | null;
  is_captain: boolean;
  sort_order: number;
};
export type Match = {
  id: string;
  tournament_id: string;
  home_team_id: string;
  away_team_id: string;
  kickoff_at: string;
  pitch: string;
  week: number;
  status: "scheduled" | "live" | "finished";
  format: "two_halves" | "single";
  duration_minutes: number;
  halftime_minutes: number;
  period: number;
  half: number;
  timer_state: "not_started" | "running" | "paused" | "halftime" | "ended";
  timer_started_at: string | null;
  started_at: string | null;
  elapsed_ms: number;
  added_played_ms?: number;
  added_time_minutes: number;
  score_override_home: number | null;
  score_override_away: number | null;
  report_note: string;
  home_unnamed_goalkeeper?: boolean;
  away_unnamed_goalkeeper?: boolean;
  home_playing_style?: string | null;
  away_playing_style?: string | null;
};
export type MatchEvent = {
  id: string;
  match_id: string;
  team_id: string;
  player_id: string | null;
  assist_player_id: string | null;
  player_on_id: string | null;
  type: "goal" | "yellow" | "red" | "sub";
  minute: number;
  period: number;
  is_penalty: boolean;
  is_own_goal: boolean;
  created_at: string;
  deleted_at: string | null;
  recorded_at_full_time?: boolean;
  lineup_before?: Lineup[];
};
export type Lineup = {
  match_id: string;
  team_id: string;
  player_id: string;
  role: "starter" | "sub";
  slot: string | null;
  pitch_x?: number | null;
  pitch_y?: number | null;
  shirt_number: number | null;
  formation: string;
  played: boolean;
  is_captain: boolean;
};
export type Potm = { id: string; match_id: string; player_id: string };
export type AwardSlot = { position: Position; player_id: string };
export type WeeklyTeam = {
  id: string;
  tournament_id: string;
  week: number;
  formation: string;
  slots: AwardSlot[];
};
export type Audit = {
  id: string;
  match_id: string;
  action: string;
  before: unknown;
  after: unknown;
  created_at: string;
};
export type TournamentDetails = {
  organizer?: string;
  venue?: string;
  start_date?: string;
  end_date?: string;
  description?: string;
  rules?: string;
  team_target?: number;
  players_per_side?: number;
};
export type CompetitionFixture = {
  round: number;
  position: number;
  match_id: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  kickoff_at: string | null;
  winner_team_id: string | null;
  decided_on_penalties?: boolean;
};
export type Competition = {
  id: string;
  format: "league" | "knockout";
  team_ids: string[];
  pitch: string;
  legs: number;
  fixtures: CompetitionFixture[];
};
export type Tournament = {
  id: string;
  is_sunday_match?: boolean;
  name: string;
  season: string;
  default_format: "two_halves" | "single";
  default_duration_minutes: number;
  halftime_minutes: number;
  details?: TournamentDetails;
  competition?: Competition | null;
};
export type Snapshot = {
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  matches: Match[];
  events: MatchEvent[];
  lineups: Lineup[];
  potm: Potm[];
  weeklyTeams: WeeklyTeam[];
  audit: Audit[];
  serverStandings?: {
    team_id: string;
    played: number;
    goals_for?: number;
    goals_against?: number;
    goal_difference: number;
    points: number;
  }[];
  serverStats?: { id: string; goals: number; assists: number }[];
};
export type Kind =
  | "tournament.defaults"
  | "team.save"
  | "team.register"
  | "player.save"
  | "squad.add"
  | "match.save"
  | "match.patch"
  | "match.finish"
  | "event.add"
  | "event.patch"
  | "event.delete"
  | "lineup.save"
  | "potm.save"
  | "awards.save";
export type Operation = {
  id: string;
  owner: string;
  tournamentId: string;
  kind: Kind;
  payload: Record<string, unknown>;
  createdAt: string;
  error?: string;
};
