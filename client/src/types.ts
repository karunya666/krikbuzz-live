export type UserRole = 'fan' | 'admin';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: UserPublic;
}

export interface BallRecord {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  over_num: number;
  ballInOver: number;
  ball_in_over: number;
  isLegal: boolean;
  is_legal: boolean;
  runsOffBat: number;
  runs_off_bat: number;
  extras: number;
  extraType: string | null;
  extra_type: string | null;
  totalRuns: number;
  isWicket: boolean;
  is_wicket: boolean;
  wicketType: string | null;
  wicket_type: string | null;
  batter: string;
  bowler: string;
  commentary: string | null;
  commentarySource: string;
  createdAt: string;
}

export interface MatchScoreSnapshot {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  runRate: number;
}

export interface MatchState {
  id: string;
  title: string;
  shortTitle: string;
  format: string;
  venue: string;
  teamA: string;
  teamB: string;
  oversLimit: number;
  maxWickets: number;
  status: string;
  currentInnings: number;
  currentOver: number;
  nextPredictableOver: number | null;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  requiredRunRate: number | null;
  resultText: string | null;
  lastSeq: number;
  innings: Record<string, any>;
  score: MatchScoreSnapshot;
}

export interface PredictionRecord {
  id: number;
  match_id: string;
  user_id: string;
  innings: number;
  over_num: number;
  bucket: PredictionBucket;
  points: number | null;
  actual_runs: number | null;
  actual_bucket: PredictionBucket | null;
  scored: number;
  created_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  scoredPredictions: number;
  exactHits: number;
  adjacentHits: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: number;
  match_id: string;
  user_id: string;
  user_name: string;
  user_role: UserRole;
  text: string;
  created_at: string;
}

export interface InningsSummary {
  matchId: string;
  innings: number;
  summary: string;
  highlights: string[];
  source: string;
  createdAt: string;
}

export interface AskResponse {
  answer: string;
  source: string;
}

export interface WsBallEvent extends BallRecord {
  type: 'ball';
  score?: MatchScoreSnapshot;
  status?: string;
  target?: number | null;
  runsNeeded?: number | null;
  ballsRemaining?: number;
  requiredRunRate?: number | null;
  resultText?: string | null;
  currentInnings?: number;
  currentOver?: number;
  nextPredictableOver?: number | null;
}

export interface WsCommentaryPatchEvent {
  type: 'commentary_patch';
  matchId: string;
  seq: number;
  commentary: string;
  commentarySource: string;
}

export interface WsChatEvent {
  type: 'chat';
  matchId: string;
  message: ChatMessage;
}

export interface WsLeaderboardEvent {
  type: 'leaderboard';
  matchId: string;
  innings: number;
  over: number;
  actualRuns: number;
  leaderboard: LeaderboardEntry[];
}

export interface WsInningsSummaryEvent {
  type: 'innings_summary';
  matchId: string;
  summary: InningsSummary;
}

export interface WsMatchResetEvent {
  type: 'match_reset';
  matchId: string;
  state: MatchState;
}

export type WsEvent =
  | WsBallEvent
  | WsCommentaryPatchEvent
  | WsChatEvent
  | WsLeaderboardEvent
  | WsInningsSummaryEvent
  | WsMatchResetEvent;
