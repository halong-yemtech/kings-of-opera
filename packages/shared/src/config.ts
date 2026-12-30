/**
 * Central gameplay configuration.
 *
 * Every number that affects how a match plays lives here. The server reads it
 * to run the simulation and the client reads it to predict the same physics,
 * so a change here applies to both sides at once.
 *
 * Distances are world units (a performer is 52 units wide), speeds are units
 * per second and durations are milliseconds unless the name says otherwise.
 */
export const CONFIG = {
  net: {
    /** Fixed simulation rate. The client predicts at the same rate. */
    tickRate: 30,
    /** Snapshots per second. Must divide tickRate. */
    snapshotRate: 30,
    /** Remote performers are drawn this far in the past so motion stays smooth. */
    interpDelayMs: 90,
    interpDelayMaxMs: 220,
    /** Inputs the server will buffer per player before it drops the oldest. */
    maxQueuedInputs: 4,
    /** How long the server repeats a silent player's last input. */
    inputHoldMs: 300,
  },

  room: {
    codeLength: 6,
    /** No 0/O, 1/I/L: codes get read out loud at parties. */
    codeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
    maxRooms: 500,
    maxPlayers: 8,
    nicknameMax: 14,
    /** A blip shorter than this does not cost the host their crown. */
    hostGraceMs: 4000,
    /** Lobby seats are held this long for a player who dropped. */
    lobbyReconnectMs: 45_000,
    /** A bot takes over from a device that has gone silent for this long, until it returns. */
    standInAfterMs: 4000,
    /** Rooms with nobody connected are removed after this long. */
    abandonedMs: 90_000,
    /** Lobbies nobody touches are removed after this long. */
    idleMs: 45 * 60_000,
    sweepIntervalMs: 5000,
  },

  flow: {
    countdownMs: 3600,
    /** "GO!" stays up this long after play begins. */
    goMs: 700,
    roundResultsMs: 9000,
    /** The freeze between the final whistle and the results card. */
    curtainMs: 1600,
    suddenDeathIntroMs: 2200,
    /** Safety valve: sudden death is decided on stats if nobody scores. */
    suddenDeathMaxMs: 60_000,
  },

  player: {
    radius: 26,
    /** Everyone turns clockwise at this rate (radians per second) whenever they are not running. */
    turnRate: 3,
    maxSpeed: 330,
    accel: 2600,
    decel: 1500,
    /** The shortest run, so a quick tap is a useful step rather than a twitch. */
    minRunMs: 130,
    /** Slide friction while a knock is carrying a performer above top speed. */
    slideFriction: 860,
    /** Braking strength while stunned, as a fraction of normal. */
    stunControl: 0.18,
    /** Running (not being pushed) slows near the edge, so most falls are somebody's doing. */
    edgeAssistWidth: 46,
    edgeAssistSpeed: 30,
    edgeAssistBrake: 4200,
    /** How far past the rim the centre must be before a performer falls. */
    fallMargin: 6,
  },

  collision: {
    restitution: 0.4,
    /** Performers closing slower than this only nudge each other. */
    touchSpeed: 40,
    /** Both sides of a collision are pushed at least this hard. */
    pushBase: 260,
    /** Extra push per unit of speed the other performer brought. */
    pushScale: 1.7,
    /** Someone slower than this did not start the collision, so it is not counted as their hit. */
    attackSpeed: 60,
    maxKnock: 1250,
    stunBaseMs: 120,
    stunPerUnit: 0.36,
    stunMaxMs: 520,
    /** The same pair cannot register another hit within this window. */
    pairCooldownMs: 380,
    /** A fall within this window of a hit is credited to the hitter. */
    creditMs: 2500,
    separationPasses: 3,
  },

  respawn: {
    delayMs: 1500,
    protectionMs: 1000,
    /** Respawn points are inside this fraction of the stage radius. */
    ringFraction: 0.62,
    candidates: 24,
  },

  spotlight: {
    baseRadius: 80,
    captureMs: 300,
    respawnMs: 800,
    points: 10,
    goldPoints: 25,
    /** Chance that a Double Spotlight light turns up golden. */
    goldChance: 0.16,
    /** Keep the lit circle this far inside the rim. */
    edgeMargin: 26,
    /** A new light is at least this fraction of the stage radius from the last one. */
    minTravelFraction: 0.5,
    /** Random spots compared when looking for one that favours nobody. */
    fairnessCandidates: 5,
    holdPointsPerSecond: 2,
    holdAwardMs: 1000,
    holdRelocateMs: 8000,
    /** A light contested this long throws out every side but the one closest to its centre. 0 turns this off. */
    holdStalemateMs: 1200,
    holdBlastKnock: 700,
    suddenDeathRadius: 70,
  },

  capture: {
    shockwaveRadius: 210,
    shockwaveKnock: 520,
    /** The winner performs this long. They can still move, a little slower. */
    singMs: 1100,
    singMoveFactor: 0.62,
  },

  /** Power-up cards. */
  cards: {
    radius: 24,
    /** How long a card's effect lasts. Picking up the same kind again starts it over. */
    effectMs: 7000,
    /** Top speed is multiplied by this. */
    speedFactor: 1.45,
    /** Pushes the holder gives are multiplied by this. */
    strengthFactor: 1.8,
    /** Pushes the holder takes are multiplied by this. */
    shieldFactor: 0.35,
    firstMs: 3000,
    /** Random wait between one card appearing and the next. */
    everyMs: [3500, 6500],
    /** An untouched card disappears after this long. */
    lifeMs: 10_000,
    /** Most cards on stage at once: small matches, then six performers or more. */
    maxSmall: 2,
    maxLarge: 3,
    /** Cards appear inside this fraction of the stage radius. */
    reach: 0.82,
  },

  stage: {
    /** Stage radius by performer count. */
    radius: { 2: 330, 3: 350, 4: 385, 6: 445, 8: 500 } as Record<number, number>,
    spawnRing: 0.62,
  },

  teams: {
    /** 0 = no help for the smaller team, 1 = fully proportional to team size. */
    balanceStrength: 0.5,
    maxMultiplier: 2,
  },

  /**
   * slip: how far off a press can be, in radians. missChance: how often a bot lets a good moment
   * go by and waits for the next turn. attackChance: how readily it goes for someone near the edge.
   */
  bots: {
    easy: {
      reactionMs: [420, 760], aimError: 46, slip: 0.5, missChance: 0.45, mistakeChance: 0.22,
      attackChance: 0.05, attackRange: 190, edgeCaution: 58, predictMs: 0, defends: false, cooperates: false, cardRange: 90,
    },
    normal: {
      reactionMs: [190, 340], aimError: 20, slip: 0.22, missChance: 0.14, mistakeChance: 0.05,
      attackChance: 0.25, attackRange: 230, edgeCaution: 66, predictMs: 120, defends: true, cooperates: false, cardRange: 190,
    },
    hard: {
      reactionMs: [70, 150], aimError: 7, slip: 0.06, missChance: 0, mistakeChance: 0,
      attackChance: 0.5, attackRange: 290, edgeCaution: 72, predictMs: 260, defends: true, cooperates: true, cardRange: 260,
    },
  },

  /** What the host's lobby choices multiply. */
  tuning: {
    spotlightSize: { small: 0.76, medium: 1, large: 1.3 },
    speed: { relaxed: 0.8, normal: 1, turbo: 1.25 },
    knockback: { gentle: 0.62, normal: 1, wild: 1.5 },
  },
} as const;

export const PLAYER_COUNTS = [2, 3, 4, 6, 8] as const;
export const DURATIONS = [30, 60, 90, 120, 180] as const;
export const ROUND_OPTIONS = [1, 3, 5] as const;
export const TICK_MS = 1000 / CONFIG.net.tickRate;
export const TICK_S = 1 / CONFIG.net.tickRate;
