import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { cx } from "../../ui/helpers";
import ui from "../../ui/ui.module.css";

type LinkButtonProps = {
  to: string;
  variant?: "primary" | "secondary" | "quiet";
  size?: "sm" | "md" | "lg";
  /** Icon element shown before the label. */
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
};

/**
 * A router link that looks like the shared Button. Navigation stays a real
 * link (new tab, copy address), while the page keeps one button style.
 */
export default function LinkButton({ to, variant = "secondary", size = "md", icon, className, children }: LinkButtonProps) {
  return (
    <Link to={to} className={cx(ui.button, className)} data-variant={variant} data-size={size}>
      {icon}
      {children}
    </Link>
  );
}
