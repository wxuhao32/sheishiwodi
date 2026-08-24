import type {
  ClientMessage,
  GameSession,
  PublicSnapshot,
  ServerMessage,
  SfxName,
} from "./types";
import { wsManager } from "@/lib/net/ws";

/**
 * 真实联机对局会话：实现 GameSession 接口，UI 层无感知切换。
 *
 * - 上行：ClientMessage → {"type":"game:action","action":...}
 *   （player_ready / start_game / leave 属房间层职责，由 social store
 *   经 room:ready / room:start / room:leave 上行，此处不处理）
 * - 下行：wsManager 的 snapshot / sfx 事件 → ServerMessage 转发给 game store
 * - 同步：connect() 与 WS 重连成功后发送 game:sync，
 *   服务器回发当前对局的「针对本人」快照（断线/重进恢复对局视图）
 *
 * 身份安全：快照中的 revealedIdentity 由服务器针对本机玩家单独下发，
 * 本会话不持有也不猜测任何其他玩家的身份。
 */

/** 属于 game:action 上行的消息类型（其余为房间层消息）。 */
const GAME_ACTIONS = new Set([
  "reveal_identity",
  "identity_done",
  "submit_speech",
  "confirm_speech",
  "cast_vote",
  "continue",
  "play_again",
]);

export class OnlineGameSession implements GameSession {
  private handlers = new Set<(msg: ServerMessage) => void>();
  private unsubs: (() => void)[] = [];
  private disposed = false;

  connect(): void {
    this.unsubs.push(
      wsManager.on("snapshot", (m) => {
        this.emit({
          type: "snapshot",
          payload: m.payload as PublicSnapshot,
        });
      }),
    );
    this.unsubs.push(
      wsManager.on("sfx", (m) => {
        this.emit({ type: "sfx", name: m.name as SfxName });
      }),
    );
    // WS 断线重连成功 → 重新拉取对局快照（恢复视图，不卡死）
    this.unsubs.push(
      wsManager.on("connected", () => {
        this.requestSync();
      }),
    );
    this.requestSync();
  }

  disconnect(): void {
    this.disposed = true;
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.handlers.clear();
  }

  send(msg: ClientMessage): void {
    if (this.disposed) return;
    if (GAME_ACTIONS.has(msg.type)) {
      wsManager.send({ type: "game:action", action: msg });
    }
    // leave / player_ready / start_game：在线模式由 social store 的
    // leaveRoom / toggleReady / startRoomGame 经 room:* 消息处理
  }

  subscribe(handler: (msg: ServerMessage) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  /** 联机模式节奏由服务器固定控制，本地设置不生效。 */
  setPace(): void {
    /* no-op */
  }

  private requestSync(): void {
    if (!this.disposed) {
      wsManager.send({ type: "game:sync" });
    }
  }

  private emit(msg: ServerMessage): void {
    for (const h of [...this.handlers]) {
      try {
        h(msg);
      } catch (e) {
        console.error("[online-session] handler error", e);
      }
    }
  }
}
