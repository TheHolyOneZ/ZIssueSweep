import { forwardRef } from "react";
import type { IconName } from "@/icons/Icon";
import { Button, type ButtonProps } from "./Button";
import { Tooltip } from "./Tooltip";

interface Props extends Omit<ButtonProps, "icon" | "children"> {
  icon: IconName;
  label: string;
  tipKeys?: string;
  placement?: "top" | "bottom" | "left" | "right";
}

export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton(
  { icon, label, tipKeys, placement = "bottom", tone = "quiet", size = "md", ...rest },
  ref,
) {
  return (
    <Tooltip label={label} keys={tipKeys} placement={placement}>
      <Button ref={ref} icon={icon} tone={tone} size={size} square aria-label={label} {...rest} />
    </Tooltip>
  );
});
