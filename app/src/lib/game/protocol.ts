/**
 * Wire protocol for the game client.
 *
 * The UI talks only to `GameSession`. Today that is `MockGameSession`
 * (local simulated 4-player room). Later, swap in a WebSocket session
 * that speaks the same `ClientMessage` / `ServerMessage` shapes:
 *
 *   connect  → join room, receive snapshot
 *   send     → player_ready | start_game | reveal_identity | identity_done
 *              | submit_speech | cast_vote | continue | play_again | leave
 *   snapshot ← public state only (never other players' hidden words
 *              until gameover)
 *
 * Room / WebSocket fields to add on the remote implementation:
 *   roomId, seatId, reconnectToken — not needed for the local mock.
 */
export type {
  Camp,
  ClientMessage,
  GameSession,
  IdentitySecret,
  PublicPlayer,
  PublicSnapshot,
  Role,
  Screen,
  ServerMessage,
  SfxName,
} from "./types";

export { HUMAN_ID, emptySnapshot } from "./types";
export { MockGameSession } from "./mock-session";
