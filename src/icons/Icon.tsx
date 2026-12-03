import { forwardRef, type SVGProps } from "react";
import { ICON_PATHS, type IconName } from "./paths";

export type { IconName };

interface Props extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  weight?: number;
}

export const Icon = forwardRef<SVGSVGElement, Props>(function Icon(
  { name, size = 18, weight = 1.6, className, ...rest },
  ref,
) {
  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      className={className}
      data-icon={name}
      {...rest}
    >
      {ICON_PATHS[name]}
    </svg>
  );
});
