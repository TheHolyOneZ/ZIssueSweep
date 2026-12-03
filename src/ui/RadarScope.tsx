import { useEffect, useState } from "react";
import { rootColor } from "@/app/look";
import { useMotionLevel } from "@/motion/level";
import Radar from "@/vendor/reactbits/Radar/Radar";
import { cn } from "./cx";

export function RadarScope({
  className,
  targets = 5,
  speed = 0.6,
}: {
  className?: string;
  targets?: number;
  speed?: number;
}) {
  const level = useMotionLevel();
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  const light = document.documentElement.dataset.tone === "light";
  const signal = rootColor(light ? "--signal-text" : "--signal", light ? "#C98400" : "#FFB020");
  return (
    <Radar
      aria-hidden
      className={cn("pointer-events-none", className)}
      color={signal}
      backgroundColor="transparent"
      mode="sweep"
      speed={level === "calm" ? speed * 0.5 : speed}
      trail={0.42}
      scale={0.92}
      ringCount={5}
      spokeCount={12}
      ticks
      targets={targets}
      clutter={0.18}
      glow={0.8}
      brightness={light ? 0.9 : 1}
      gridOpacity={0.6}
      lineWidth={1}
      mouseInteraction={false}
      intro={level === "full"}
      grain={0}
      lightMode={light}
      paused={level === "off" || !visible}
    />
  );
}
