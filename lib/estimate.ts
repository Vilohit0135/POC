// The Estimated Time of Completion, worked out by code from the AI's sizing of each
// requirement, so the numbers on the page always add up. Shared by the page and the server.

/** One requirement's size in person-days: if it goes well, most likely, and if it goes badly. */
export type Sizing = { best: number; likely: number; worst: number };

/** What the team can put in. Each person works `daysPerWeek` days a week on this project. */
export type Team = { people: number; daysPerWeek: number; releaseWeeks: number; start: string };

export type Estimate = {
  /** Person-days, summed over every requirement. */
  effort: { best: number; likely: number; worst: number };
  /** Person-days the team has in a week. */
  perWeek: number;
  /** Weeks from the start date, testing and release included. */
  weeks: { best: number; likely: number; worst: number };
  /** Dates as YYYY-MM-DD. */
  dates: { best: string; likely: string; worst: string };
};

/** One requirement's expected effort: (best + 4 × likely + worst) ÷ 6. */
export function expectedEffort({ best, likely, worst }: Sizing): number {
  return (best + 4 * likely + worst) / 6;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** A YYYY-MM-DD date plus a number of weeks, as YYYY-MM-DD. Worked in UTC, so time zones never shift the day. */
export function addWeeks(start: string, weeks: number): string {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + Math.round(weeks * 7));
  return date.toISOString().slice(0, 10);
}

export function estimate(sizings: Sizing[], team: Team): Estimate {
  const sum = (pick: (sizing: Sizing) => number) => sizings.reduce((total, sizing) => total + pick(sizing), 0);
  const effort = {
    best: round1(sum((sizing) => sizing.best)),
    likely: round1(sum(expectedEffort)),
    worst: round1(sum((sizing) => sizing.worst)),
  };
  const perWeek = team.people * team.daysPerWeek;
  const weeksFor = (personDays: number) => round1(personDays / perWeek + team.releaseWeeks);
  const weeks = { best: weeksFor(effort.best), likely: weeksFor(effort.likely), worst: weeksFor(effort.worst) };
  return {
    effort,
    perWeek,
    weeks,
    dates: {
      best: addWeeks(team.start, weeks.best),
      likely: addWeeks(team.start, weeks.likely),
      worst: addWeeks(team.start, weeks.worst),
    },
  };
}

/** A YYYY-MM-DD date as "27 July 2026". */
export function showDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
