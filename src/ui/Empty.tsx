import type { ReactNode } from "react";
import { Icon, type IconName } from "@/icons/Icon";

export function Empty({
  icon,
  title,
  body,
  action,
  className,
}: {
  icon?: IconName;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center px-8 py-12 text-center ${className ?? ""}`}>
      {icon && (
        <span className="mb-4 grid size-11 place-items-center rounded-md bg-raised text-text-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
          <Icon name={icon} size={20} />
        </span>
      )}
      <h3 className="text-md font-[650] text-text-1 [font-stretch:86%]">{title}</h3>
      {body && <p className="mt-1.5 max-w-[42ch] text-sm text-text-2">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={`block animate-pulse rounded-xs bg-line-1 ${className ?? ""}`} />;
}
