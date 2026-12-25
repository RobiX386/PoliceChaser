export interface PoliceRankDef {
  rank: number;
  title: string;
  minXp: number;
}

export const POLICE_RANKS: PoliceRankDef[] = [
  { rank: 1, title: 'Rookie', minXp: 0 },
  { rank: 2, title: 'Patrol Officer', minXp: 250 },
  { rank: 3, title: 'Corporal', minXp: 650 },
  { rank: 4, title: 'Sergeant', minXp: 1200 },
  { rank: 5, title: 'Lieutenant', minXp: 2000 },
  { rank: 6, title: 'Captain', minXp: 3100 },
  { rank: 7, title: 'Commander', minXp: 4500 },
  { rank: 8, title: 'Chief of Police', minXp: 6500 },
];

export function getRankForXp(xp: number): PoliceRankDef {
  let current = POLICE_RANKS[0];
  for (const r of POLICE_RANKS) {
    if (xp >= r.minXp) {
      current = r;
    }
  }
  return current;
}
