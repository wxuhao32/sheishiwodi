import { createFileRoute } from "@tanstack/react-router";
import { GameApp } from "@/features/game/GameApp";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <GameApp />;
}
