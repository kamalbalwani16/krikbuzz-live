export interface TeamRoster {
  name: string;
  short: string;
  batters: string[];
  bowlers: string[];
}

export const INDIA_ROSTER: TeamRoster = {
  name: 'India',
  short: 'IND',
  batters: [
    'Rohit Sharma',
    'Yashasvi Jaiswal',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Jasprit Bumrah',
    'Mohammed Siraj',
    'Arshdeep Singh',
  ],
  bowlers: [
    'Jasprit Bumrah',
    'Arshdeep Singh',
    'Mohammed Siraj',
    'Hardik Pandya',
    'Axar Patel',
    'Ravindra Jadeja',
  ],
};

export const AUSTRALIA_ROSTER: TeamRoster = {
  name: 'Australia',
  short: 'AUS',
  batters: [
    'Travis Head',
    'Mitchell Marsh',
    'David Warner',
    'Glenn Maxwell',
    'Josh Inglis',
    'Marcus Stoinis',
    'Tim David',
    'Pat Cummins',
    'Mitchell Starc',
    'Adam Zampa',
    'Josh Hazlewood',
  ],
  bowlers: [
    'Mitchell Starc',
    'Pat Cummins',
    'Josh Hazlewood',
    'Adam Zampa',
    'Glenn Maxwell',
    'Marcus Stoinis',
  ],
};

export const ENGLAND_ROSTER: TeamRoster = {
  name: 'England',
  short: 'ENG',
  batters: [
    'Phil Salt',
    'Jos Buttler',
    'Will Jacks',
    'Harry Brook',
    'Liam Livingstone',
    'Sam Curran',
    'Moeen Ali',
    'Jofra Archer',
    'Adil Rashid',
    'Mark Wood',
    'Reece Topley',
  ],
  bowlers: [
    'Jofra Archer',
    'Mark Wood',
    'Reece Topley',
    'Sam Curran',
    'Adil Rashid',
    'Moeen Ali',
  ],
};

export function getRosterByTeam(teamName: string): TeamRoster {
  const lower = teamName.toLowerCase();
  if (lower.includes('india')) return INDIA_ROSTER;
  if (lower.includes('australia')) return AUSTRALIA_ROSTER;
  if (lower.includes('england')) return ENGLAND_ROSTER;
  return INDIA_ROSTER;
}
