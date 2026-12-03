import { useMotionLevel } from "@/motion/level";
import Shuffle from "@/vendor/reactbits/Shuffle/Shuffle";
import SplitFlapText from "@/vendor/reactbits/SplitFlapText/SplitFlapText";
import { cn } from "./cx";

export function SectionTitle({ text, className }: { text: string; className?: string }) {
  const level = useMotionLevel();
  const cls = cn("display truncate text-2xl text-text-1", className);
  if (level !== "full") return <h1 className={cls}>{text}</h1>;
  const shuffled = cn("display truncate text-2xl! leading-[1.05]! normal-case! text-text-1", className);
  return (
    <Shuffle
      key={text}
      text={text}
      tag="h1"
      className={shuffled}
      textAlign="left"
      duration={0.32}
      stagger={0.018}
      shuffleTimes={1}
      animationMode="evenodd"
      triggerOnHover={false}
      triggerOnce
      threshold={0}
      rootMargin="0px"
      ease="power3.out"
      scrambleCharset="ABCDEFGHJKMNPQRSTUVWXYZ"
    />
  );
}

export function FlapCount({
  value,
  digits,
  size = 20,
  className,
}: {
  value: number;
  digits?: number;
  size?: number;
  className?: string;
}) {
  const level = useMotionLevel();
  const text = String(Math.max(0, value));
  const pad = Math.max(digits ?? 0, text.length);
  if (level === "off") {
    return (
      <span className={cn("counter text-text-1", className)} style={{ fontSize: size * 1.3 }}>
        {text}
      </span>
    );
  }
  return (
    <SplitFlapText
      text={text}
      padTo={pad}
      align="right"
      charset="numeric"
      loop={false}
      intro={level === "full"}
      fontSize={size}
      tileColor="var(--raised)"
      textColor="var(--text-1)"
      tileRadius={4}
      gap={2}
      flipsPerChar={level === "full" ? 5 : 2}
      flipDuration={0.09}
      stagger={0.04}
      tileStyle="board"
      depth={0.3}
      aria-label={text}
      className={cn("counter", className)}
    />
  );
}
