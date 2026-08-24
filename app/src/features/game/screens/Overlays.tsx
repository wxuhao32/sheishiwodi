import { Overlay } from "@/components/game/Overlay";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/lib/game/store";
import { cn } from "@/lib/utils";

const RULES = [
  {
    n: "01",
    t: "身份",
    d: "四人中有一名卧底，其余三人为平民。平民拿到相同词语，卧底拿到一个相近但不同的词。",
  },
  {
    n: "02",
    t: "描述",
    d: "按顺序用一句话描述自己的词语，不能直接说出来，也不能过于明显地指向答案。",
  },
  {
    n: "03",
    t: "投票",
    d: "全员描述结束后投票淘汰一人。得票最高者出局；若平票，则本轮无人出局。",
  },
  {
    n: "04",
    t: "胜负",
    d: "卧底被淘汰，平民获胜。若仅剩两人且卧底仍在场，卧底获胜。",
  },
];

export function RulesOverlay() {
  const setOverlay = useGameStore((s) => s.setOverlay);
  return (
    <Overlay title="游戏规则" onClose={() => setOverlay("none")}>
      <div className="grid grid-cols-2 gap-3">
        {RULES.map((rule) => (
          <div key={rule.n} className="rounded-2xl bg-bg px-4 py-3">
            <p className="text-micro tracking-[0.24em] text-subtle">{rule.n}</p>
            <h3 className="mt-1 text-sm font-medium">{rule.t}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">{rule.d}</p>
          </div>
        ))}
      </div>
    </Overlay>
  );
}

export function SettingsOverlay() {
  const setOverlay = useGameStore((s) => s.setOverlay);
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);

  return (
    <Overlay title="设置" onClose={() => setOverlay("none")}>
      <div className="flex flex-col gap-5">
        <Row label="音效" hint="按钮与阶段切换的轻提示音">
          <Toggle
            on={settings.sound}
            onClick={() => updateSettings({ sound: !settings.sound })}
            onLabel="开"
            offLabel="关"
          />
        </Row>
        <Row label="节奏" hint="模拟玩家加入、发言和投票的间隔">
          <div className="flex rounded-xl bg-bg p-1">
            <Button
              size="sm"
              variant={settings.pace === "calm" ? "primary" : "ghost"}
              onClick={() => updateSettings({ pace: "calm" })}
            >
              从容
            </Button>
            <Button
              size="sm"
              variant={settings.pace === "fast" ? "primary" : "ghost"}
              onClick={() => updateSettings({ pace: "fast" })}
            >
              快速
            </Button>
          </div>
        </Row>
      </div>
    </Overlay>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function Toggle({
  on,
  onClick,
  onLabel,
  offLabel,
}: {
  on: boolean;
  onClick: () => void;
  onLabel: string;
  offLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative h-9 w-[4.6rem] rounded-full px-1 shadow-[var(--shadow-press)] transition-colors duration-200",
        on ? "bg-primary" : "bg-surface-2",
      )}
      aria-pressed={on}
    >
      <span
        className={cn(
          "absolute top-1 size-7 rounded-full bg-surface shadow-sm transition-transform duration-200 ease-[var(--ease-out-soft)]",
          on ? "translate-x-[2.15rem]" : "translate-x-0",
        )}
      />
      <span className={cn("relative z-10 text-xs", on ? "text-primary-fg" : "text-muted")}>
        {on ? onLabel : offLabel}
      </span>
    </button>
  );
}
