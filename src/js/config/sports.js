export const SPORTS = [
  { id: "nfl", label: "NFL", path: "football/nfl", schedule: "week" },
  { id: "nba", label: "NBA", path: "basketball/nba", schedule: "day" },
  { id: "mlb", label: "MLB", path: "baseball/mlb", schedule: "day" },
  { id: "nhl", label: "NHL", path: "hockey/nhl", schedule: "day" },
  { id: "wnba", label: "WNBA", path: "basketball/wnba", schedule: "day" },
];

export function sportById(id) {
  return SPORTS.find((sport) => sport.id === id) ?? SPORTS[0];
}
