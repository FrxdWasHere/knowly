import type { DemoSocialData } from "./social/demo-social";
import { weekStartKey } from "./social/league-logic";
import type {
  ActivityEvent,
  BulletinPost,
  ChatMessage,
  ChatThread,
  ChatThreadMember,
  Duel,
  Friendship,
  LeagueEntry,
  SocialProfile,
  StreakRace,
  StudyRoom,
  StudyRoomMember,
} from "./social/types";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * Demo social data — OFFLINE ONLY (Dec 2026).
 *
 * The demo profile must never touch the network: friends, threads and
 * messages live here, as plain data, and the dev hatch loads them into
 * localStorage through `loadDemoSocial()` (src/lib/social/demo-social.ts).
 * The social data-access functions serve this blob instead of Supabase
 * whenever it is present and no user is signed in — a signed-in user
 * always gets the real Supabase path. No Supabase seed, no network calls.
 *
 * People: Alex Rivera (the demo user, @alex_rivera) plus five accepted
 * friends, one incoming request (Noah Kim) and one outgoing request
 * (Emma Walsh). All ids are fixed UUIDs so the seed is stable across
 * loads; usernames follow ^[a-z][a-z0-9_]{2,19}$ and invite codes follow
 * ^[A-HJ-NP-Z2-9]{6}$ (see usernames.ts / invite-codes.ts).
 */
export function buildSampleSocial(now = Date.now()): DemoSocialData {
  const iso = (ms: number) => new Date(ms).toISOString();
  const ALEX = "11111111-1111-4111-8111-111111111111";
  const MAYA = "22222222-2222-4222-8222-222222222222";
  const JORDAN = "33333333-3333-4333-8333-333333333333";
  const SOFIA = "44444444-4444-4444-8444-444444444444";
  const LIAM = "55555555-5555-4555-8555-555555555555";
  const PRIYA = "66666666-6666-4666-8666-666666666666";
  const NOAH = "77777777-7777-4777-8777-777777777777";
  const EMMA = "88888888-8888-4888-8888-888888888888";

  const profile = (
    id: string,
    username: string,
    displayName: string,
    emoji: string,
    xp: number,
    streak: number,
    longest: number,
    bio: string,
    themeColor: string,
    joinedDaysAgo: number,
  ): SocialProfile => ({
    id,
    username,
    display_name: displayName,
    avatar_emoji: emoji,
    avatar_image: null,
    is_verified: false,
    total_xp: xp,
    current_streak: streak,
    longest_streak: longest,
    grade_level: "Grade 10",
    school: "Riverside High School",
    created_at: iso(now - joinedDaysAgo * DAY),
    updated_at: iso(now - DAY),
    bio,
    theme_color: themeColor,
  });

  const me = profile(
    ALEX,
    "alex_rivera",
    "Alex Rivera",
    "🔬",
    6937,
    50,
    50,
    "Grade 10 · Riverside High. Bio, chem and stats — here to beat my own scores, not anyone else's.",
    "#6d8cff",
    210,
  );

  const profiles: SocialProfile[] = [
    profile(MAYA, "maya_chen", "Maya Chen", "🧪", 6210, 34, 41, "Bio + art. Lab partner in crime.", "#35c2a1", 198),
    profile(JORDAN, "jordan_reyes", "Jordan Reyes", "💻", 5840, 21, 30, "Code, chess, and arguing about brackets.", "#42a5f5", 187),
    profile(SOFIA, "sofia_delgado", "Sofia Delgado", "🎨", 5120, 18, 25, "Art first, stats second, sleep third.", "#e06c9f", 176),
    profile(LIAM, "liam_oconnor", "Liam O'Connor", "⚽", 4980, 12, 19, "Football on weekends, physics on weekdays.", "#8aa35a", 160),
    profile(PRIYA, "priya_nair", "Priya Nair", "📐", 5430, 27, 33, "Maths makes sense. People are the hard part.", "#9b7bf7", 141),
    profile(NOAH, "noah_kim", "Noah Kim", "🎮", 3210, 9, 14, "New here — be nice, I am still learning the app.", "#f2a65a", 12),
    profile(EMMA, "emma_walsh", "Emma Walsh", "🎵", 2760, 6, 11, "Choir + chemistry. Yes, both.", "#e35d6a", 96),
  ];

  const friendship = (
    id: string,
    requesterId: string,
    addresseeId: string,
    status: Friendship["status"],
    daysAgo: number,
  ): Friendship => ({
    id,
    requester_id: requesterId,
    addressee_id: addresseeId,
    status,
    created_at: iso(now - daysAgo * DAY),
    updated_at: iso(now - daysAgo * DAY),
  });

  const friendships: Friendship[] = [
    friendship("fr-alex-maya", ALEX, MAYA, "accepted", 95),
    friendship("fr-alex-jordan", ALEX, JORDAN, "accepted", 80),
    friendship("fr-sofia-alex", SOFIA, ALEX, "accepted", 64),
    friendship("fr-liam-alex", LIAM, ALEX, "accepted", 41),
    friendship("fr-alex-priya", ALEX, PRIYA, "accepted", 22),
    friendship("fr-noah-alex", NOAH, ALEX, "pending", 2),
    friendship("fr-alex-emma", ALEX, EMMA, "pending", 5),
  ];

  const thread = (
    id: string,
    kind: ChatThread["kind"],
    title: string | null,
    createdBy: string,
    createdDaysAgo: number,
    updatedAgoMs: number,
  ): ChatThread => ({
    id,
    kind,
    title,
    created_by: createdBy,
    created_at: iso(now - createdDaysAgo * DAY),
    updated_at: iso(now - updatedAgoMs),
  });

  const threads: ChatThread[] = [
    thread("thread-dm-maya", "dm", null, ALEX, 95, 20 * 60_000),
    thread("thread-dm-jordan", "dm", null, ALEX, 80, 2 * HOUR + 50 * 60_000),
    thread("thread-group-bio", "group", "Bio Unit 2 cram", ALEX, 9, 35 * 60_000),
  ];

  const member = (
    threadId: string,
    userId: string,
    role: ChatThreadMember["role"],
    joinedDaysAgo: number,
  ): ChatThreadMember => ({
    thread_id: threadId,
    user_id: userId,
    role,
    joined_at: iso(now - joinedDaysAgo * DAY),
  });

  const members: ChatThreadMember[] = [
    member("thread-dm-maya", ALEX, "member", 95),
    member("thread-dm-maya", MAYA, "member", 95),
    member("thread-dm-jordan", ALEX, "member", 80),
    member("thread-dm-jordan", JORDAN, "member", 80),
    member("thread-group-bio", ALEX, "admin", 9),
    member("thread-group-bio", MAYA, "member", 9),
    member("thread-group-bio", SOFIA, "member", 9),
    member("thread-group-bio", PRIYA, "member", 8),
  ];

  const message = (
    id: string,
    threadId: string,
    senderId: string,
    body: string,
    agoMs: number,
  ): ChatMessage => ({
    id,
    thread_id: threadId,
    sender_id: senderId,
    body,
    created_at: iso(now - agoMs),
  });

  const messages: ChatMessage[] = [
    // DM with Maya — bio quiz panic, three days of back-and-forth.
    message("msg-maya-01", "thread-dm-maya", MAYA, "bio quiz is friday and i know NOTHING about osmosis", 3 * DAY - 9 * HOUR),
    message("msg-maya-02", "thread-dm-maya", ALEX, "you know more than nothing, you explained tonicity to me yesterday", 3 * DAY - 9 * HOUR + 12 * 60_000),
    message("msg-maya-03", "thread-dm-maya", MAYA, "that was a fluke. explain it again but slower", 3 * DAY - 9 * HOUR + 15 * 60_000),
    message("msg-maya-04", "thread-dm-maya", ALEX, "water moves to where there's MORE solute. potato in pure water gains mass, potato in salty water loses it", 3 * DAY - 9 * HOUR + 21 * 60_000),
    message("msg-maya-05", "thread-dm-maya", MAYA, "okay that actually helps. why does the cell not just burst then", 3 * DAY - 9 * HOUR + 26 * 60_000),
    message("msg-maya-06", "thread-dm-maya", ALEX, "plant cells have a cell wall — it pushes back. animal cells would burst, that's why your blood has to stay the right concentration", 3 * DAY - 9 * HOUR + 33 * 60_000),
    message("msg-maya-07", "thread-dm-maya", MAYA, "you're a nerd but a useful nerd", 3 * DAY - 9 * HOUR + 40 * 60_000),
    message("msg-maya-08", "thread-dm-maya", ALEX, "made a cheat sheet for unit 2, want it?", 2 * DAY - 4 * HOUR),
    message("msg-maya-09", "thread-dm-maya", MAYA, "YES. send it immediately", 2 * DAY - 4 * HOUR + 4 * 60_000),
    message("msg-maya-10", "thread-dm-maya", ALEX, "it's in the app — Cell Biology Unit 2, has the PMAT order and everything", 2 * DAY - 4 * HOUR + 9 * 60_000),
    message("msg-maya-11", "thread-dm-maya", MAYA, "PMAT. prophase metaphase anaphase telophase. i keep saying PMTA", 2 * DAY - 4 * HOUR + 14 * 60_000),
    message("msg-maya-12", "thread-dm-maya", ALEX, "anaphase is when things move APART. A for apart", 2 * DAY - 4 * HOUR + 19 * 60_000),
    message("msg-maya-13", "thread-dm-maya", MAYA, "17/20 on the practice paper!! the cristae question came up exactly like you said", 25 * 60_000),
    message("msg-maya-14", "thread-dm-maya", ALEX, "told you. Ms Odell asks it every year. 18/20 here, you owe me a juice", 20 * 60_000),
    // DM with Jordan — debugging, then a duel challenge.
    message("msg-jordan-01", "thread-dm-jordan", JORDAN, "my python project is broken and i refuse to read the error message", 2 * DAY - 6 * HOUR),
    message("msg-jordan-02", "thread-dm-jordan", ALEX, "read the error message. it literally tells you the line", 2 * DAY - 6 * HOUR + 6 * 60_000),
    message("msg-jordan-03", "thread-dm-jordan", JORDAN, "it says NameError: name 'total' is not defined", 2 * DAY - 6 * HOUR + 11 * 60_000),
    message("msg-jordan-04", "thread-dm-jordan", ALEX, "so you used total before you made it. move total = 0 above the loop", 2 * DAY - 6 * HOUR + 16 * 60_000),
    message("msg-jordan-05", "thread-dm-jordan", JORDAN, "…it works. i hate you", 2 * DAY - 6 * HOUR + 22 * 60_000),
    message("msg-jordan-06", "thread-dm-jordan", ALEX, "duel me on the programming deck when you're done being humbled", 2 * DAY - 6 * HOUR + 30 * 60_000),
    message("msg-jordan-07", "thread-dm-jordan", JORDAN, "fine. friday after bio. loser buys juice", 2 * HOUR + 50 * 60_000),
    message("msg-jordan-08", "thread-dm-jordan", ALEX, "deal. bring your A game, your code is still held together by hope", 2 * HOUR + 45 * 60_000),
    // Group: Bio Unit 2 cram — Maya, Sofia, Priya + Alex.
    message("msg-group-01", "thread-group-bio", SOFIA, "does anyone actually understand standard deviation or are we all pretending", 1 * DAY - 5 * HOUR),
    message("msg-group-02", "thread-group-bio", PRIYA, "it's just the average distance from the mean. the formula looks scarier than it is", 1 * DAY - 5 * HOUR + 8 * 60_000),
    message("msg-group-03", "thread-group-bio", SOFIA, "the formula IS scary. why is there a squared thing", 1 * DAY - 5 * HOUR + 13 * 60_000),
    message("msg-group-04", "thread-group-bio", ALEX, "squaring stops the negatives cancelling out. then you square-root it back at the end", 1 * DAY - 5 * HOUR + 20 * 60_000),
    message("msg-group-05", "thread-group-bio", MAYA, "okay that makes sense?? statistics is just vibes with extra steps", 1 * DAY - 5 * HOUR + 26 * 60_000),
    message("msg-group-06", "thread-group-bio", PRIYA, "my mnemonic for mitosis: 'PMAT — People Meet At Telophase' no wait that's wrong", 1 * DAY - 5 * HOUR + 40 * 60_000),
    message("msg-group-07", "thread-group-bio", MAYA, "@alex_rivera your cheat sheet saved me, the organelles page is perfect", 1 * DAY - 5 * HOUR + 52 * 60_000),
    message("msg-group-08", "thread-group-bio", ALEX, "see?? cheat sheets are elite. making one for stats next", 1 * DAY - 5 * HOUR + 58 * 60_000),
    message("msg-group-09", "thread-group-bio", SOFIA, "please do. i will trade you my art notes", 1 * DAY - 5 * HOUR + 63 * 60_000),
    message("msg-group-10", "thread-group-bio", PRIYA, "exam hall B, friday 9am. don't forget your calculator this time sofia", 40 * 60_000),
    message("msg-group-11", "thread-group-bio", SOFIA, "ONE TIME. it was one time", 38 * 60_000),
    message("msg-group-12", "thread-group-bio", ALEX, "bring a spare pen too. see you all at lunch for last-minute panic", 35 * 60_000),
  ];

  const bulletin: BulletinPost[] = [
    {
      id: "bul-1",
      author_id: MAYA,
      body: "Bio quiz is Friday — bring your labelled cell diagrams. No, I will not share mine. Okay fine, I will.",
      created_at: iso(now - DAY),
      updated_at: iso(now - DAY),
    },
    {
      id: "bul-2",
      author_id: SOFIA,
      body: "Stats study room tonight at 7 — bring your worst questions and we'll suffer together.",
      created_at: iso(now - 2 * DAY),
      updated_at: iso(now - 2 * DAY),
    },
  ];

  /* ---------------------------------------------------------------- */
  /* Feature 139: duels, leagues, study rooms, streak races, feed.     */
  /* ---------------------------------------------------------------- */

  const duelRow = (
    id: string,
    challengerId: string,
    challengedId: string,
    status: Duel["status"],
    challengerScore: number | null,
    challengedScore: number | null,
    winnerId: string | null,
    createdAgoMs: number,
  ): Duel => ({
    id,
    challenger_id: challengerId,
    challenged_id: challengedId,
    deck_snapshot_id: "deck-cell-biology",
    deck_title: "Cell Biology Unit 2",
    question_count: 10,
    seed: `demo-${id}`,
    status,
    challenger_score: challengerScore,
    challenger_time_ms: challengerScore === null ? null : 95_000,
    challenger_hints_used: 1,
    challenger_completed_at: challengerScore === null ? null : iso(now - createdAgoMs),
    challenged_score: challengedScore,
    challenged_time_ms: challengedScore === null ? null : 110_000,
    challenged_hints_used: 0,
    challenged_completed_at: challengedScore === null ? null : iso(now - createdAgoMs),
    winner_id: winnerId,
    expires_at: iso(now - createdAgoMs + 7 * DAY),
    created_at: iso(now - createdAgoMs),
    updated_at: iso(now - createdAgoMs),
  });

  const duels: Duel[] = [
    duelRow("duel-demo-1", ALEX, MAYA, "completed", 9, 7, ALEX, 2 * DAY),
    duelRow("duel-demo-2", JORDAN, ALEX, "completed", 6, 8, ALEX, 4 * DAY),
    duelRow("duel-demo-3", ALEX, MAYA, "completed", 8, 8, null, 6 * DAY),
    duelRow("duel-demo-4", ALEX, JORDAN, "active", 8, null, null, 1 * DAY),
  ];

  const weekStart = weekStartKey(new Date(now));
  const leagueEntry = (id: string, userId: string, xp: number): LeagueEntry => ({
    id,
    user_id: userId,
    week_start: weekStart,
    xp,
    created_at: iso(now - 2 * DAY),
    updated_at: iso(now - HOUR),
  });

  const leagueEntries: LeagueEntry[] = [
    leagueEntry("league-alex", ALEX, 1240),
    leagueEntry("league-maya", MAYA, 1180),
    leagueEntry("league-priya", PRIYA, 1020),
    leagueEntry("league-jordan", JORDAN, 960),
    leagueEntry("league-sofia", SOFIA, 870),
    leagueEntry("league-liam", LIAM, 640),
  ];

  const roomRow = (
    id: string,
    code: string,
    hostId: string,
    title: string,
    focusMinutes: number,
    focusStartedAgoMs: number | null,
    createdAgoMs: number,
  ): StudyRoom => ({
    id,
    code,
    host_id: hostId,
    title,
    focus_minutes: focusMinutes,
    focus_started_at: focusStartedAgoMs === null ? null : iso(now - focusStartedAgoMs),
    status: "open",
    created_at: iso(now - createdAgoMs),
    updated_at: iso(now - createdAgoMs),
  });

  const rooms: StudyRoom[] = [
    roomRow("room-demo-1", "BIO7K2", ALEX, "Bio Unit 2 cram", 25, null, 3 * HOUR),
    roomRow("room-demo-2", "STAT42", MAYA, "Stats study room", 25, 10 * 60_000, 5 * HOUR),
  ];

  const roomMember = (
    roomId: string,
    userId: string,
    displayName: string,
    studying: string,
    joinedAgoMs: number,
    lastSeenAgoMs: number,
  ): StudyRoomMember => ({
    room_id: roomId,
    user_id: userId,
    display_name: displayName,
    studying,
    joined_at: iso(now - joinedAgoMs),
    last_seen: iso(now - lastSeenAgoMs),
  });

  const roomMembers: StudyRoomMember[] = [
    roomMember("room-demo-1", ALEX, "Alex Rivera", "Cell Biology mock", 3 * HOUR, 1 * 60_000),
    roomMember("room-demo-1", MAYA, "Maya Chen", "Osmosis notes", 2 * HOUR, 2 * 60_000),
    roomMember("room-demo-1", SOFIA, "Sofia Delgado", "Stats formulas", 1 * HOUR, 1 * 60_000),
    roomMember("room-demo-2", MAYA, "Maya Chen", "Standard deviation", 5 * HOUR, 1 * 60_000),
    roomMember("room-demo-2", ALEX, "Alex Rivera", "Stats practice paper", 4 * HOUR, 2 * 60_000),
    roomMember("room-demo-2", PRIYA, "Priya Nair", "Probability", 4 * HOUR, 3 * 60_000),
  ];

  const feedEvent = (
    id: string,
    userId: string,
    actionType: ActivityEvent["action_type"],
    deckTitle: string | null,
    score: number | null,
    percentage: number | null,
    xp: number | null,
    agoMs: number,
    duelId: string | null = null,
    resultRef: string | null = null,
  ): ActivityEvent => ({
    id,
    user_id: userId,
    action_type: actionType,
    deck_title: deckTitle,
    deck_snapshot_id: null,
    duel_id: duelId,
    result_ref: resultRef,
    score,
    percentage,
    xp_earned: xp,
    created_at: iso(now - agoMs),
  });

  // Last month's season key, for the season-end event.
  const lastMonth = new Date(now);
  lastMonth.setMonth(lastMonth.getMonth() - 1);
  const lastSeasonKey = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`;

  const feed: ActivityEvent[] = [
    feedEvent("act-demo-1", MAYA, "quiz_completed", "Cell Biology Unit 2", 17, 85, 40, 25 * 60_000),
    feedEvent("act-demo-2", ALEX, "duel_won", "Cell Biology Unit 2", 9, 90, 25, 2 * DAY, "duel-demo-1"),
    feedEvent("act-demo-3", PRIYA, "streak_milestone", null, 27, null, 0, 3 * DAY),
    feedEvent("act-demo-4", JORDAN, "duel_completed", "Cell Biology Unit 2", 6, 60, 0, 4 * DAY, "duel-demo-2"),
    feedEvent("act-demo-5", ALEX, "rivalry_season_ended", null, 14, 64, 0, 8 * DAY, null, lastSeasonKey),
  ];

  const streakRaces: StreakRace[] = [
    {
      id: "race-demo-1",
      player_a_id: ALEX,
      player_b_id: JORDAN,
      duration_days: 7,
      status: "active",
      started_at: iso(now - 3 * DAY),
      ends_at: iso(now + 4 * DAY),
      winner_id: null,
      created_at: iso(now - 3 * DAY),
      updated_at: iso(now - 3 * DAY),
    },
  ];

  return {
    version: 1,
    me,
    profiles,
    friendships,
    threads,
    members,
    messages,
    bulletin,
    inviteCodes: {
      [ALEX]: "AX7K2M",
      [MAYA]: "MY4K2Q",
      [JORDAN]: "JD8K3M",
      [SOFIA]: "SF9Q2X",
      [LIAM]: "LM5K8Z",
      [PRIYA]: "PR6K2N",
      [NOAH]: "NH3K7Q",
      [EMMA]: "EM8K4Z",
    },
    duels,
    leagueEntries,
    rooms,
    roomMembers,
    feed,
    streakRaces,
  };
}