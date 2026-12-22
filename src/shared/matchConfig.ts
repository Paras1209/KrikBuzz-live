/**
 * Single source of truth for all match format, simulator, lineup, and gameplay settings.
 *
 * Edit values in this file to control:
 * - Number of overs per innings (`oversPerInnings`)
 * - Number of legal balls per over (`ballsPerOver`)
 * - Wickets per innings (`wicketsPerInnings`)
 * - Time between simulated balls (`ballIntervalMs` — 3000 ms = 1 ball every 3 seconds)
 * - Demo match teams, lineups, bowler rotation, prediction points, and rate limits
 *
 * Note: Optional server env vars (`SIM_ENABLED`, `SIM_BALL_INTERVAL_MS`, `SIM_OVERS_PER_INNINGS`)
 * still override the simulator defaults below when explicitly set to a valid value.
 */

export const MATCH_CONFIG = {
  // --- Match format ---
  oversPerInnings: 5, // Legal range: 1..50
  maxOversPerInnings: 50,
  ballsPerOver: 6, // Legal balls per over (wides/no-balls do not count)
  wicketsPerInnings: 10,
  inningsPerMatch: 2,

  // --- Live simulator timing ---
  simEnabled: true,
  ballIntervalMs: 3000, // 1 ball every 3 seconds
  minBallIntervalMs: 200,
  maxBallIntervalMs: 10_000,
  warmStartBalls: 4, // Initial deliveries seeded on a brand-new empty DB

  // --- Demo match identity & lineups ---
  demoMatchId: 'demo',
  teamAName: 'Saffron XI',
  teamBName: 'Indigo XI',
  bowlersPerTeam: 5, // Last N players in each squad rotate bowling each over
  teamAPlayers: [
    'Aarav Mehta',
    'Kavya Rao',
    'Rohan Nair',
    'Priya Deshmukh',
    'Vikram Shetty',
    'Neha Kulkarni',
    'Siddharth Iyer',
    'Ananya Verma',
    'Karan Malhotra',
    'Devika Joshi',
    'Arjun Pillai',
  ],
  teamBPlayers: [
    'Diya Kapoor',
    'Ishaan Chatterjee',
    'Meera Krishnan',
    'Kabir Bhatia',
    'Tanvi Menon',
    'Rahul Subramanian',
    'Zoya Siddiqui',
    'Nikhil Ghosh',
    'Aditi Saxena',
    'Varun Kulkarni',
    'Shreya Bansal',
  ],

  // --- Predictions & scoring ---
  predictionBuckets: ['0-5', '6-10', '11+'] as const,
  pointsExact: 10,
  pointsAdjacent: 3,

  // --- Fan chat, Ask & Auth limits ---
  chatMaxLen: 280,
  chatRateLimit: {
    limit: 5,
    windowMs: 10_000,
  },
  askMaxLen: 300,
  askRateLimit: {
    limit: 10,
    windowMs: 60_000,
  },
  authRateLimit: {
    limit: 10,
    windowMs: 60_000,
  },
} as const;
