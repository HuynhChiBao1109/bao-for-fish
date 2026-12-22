import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import ui from "../../ui/ui.module.css";

type ButtonLinkProps = {
  to: string;
  variant?: "primary" | "secondary" | "quiet";
  size?: "sm" | "md";
  icon?: ReactNode;
  block?: boolean;
  className?: string;
  children: ReactNode;
};

/** A link to another page that looks like the shared Button (navigation should stay a real link). */
export default function ButtonLink({ to, variant = "secondary", size = "md", icon, block = false, className, children }: ButtonLinkProps) {
  return (
    <Link to={to} className={[ui.button, className].filter(Boolean).join(" ")} data-variant={variant} data-size={size} data-block={block}>
      {icon}
      {children}
    </Link>
  );
}
