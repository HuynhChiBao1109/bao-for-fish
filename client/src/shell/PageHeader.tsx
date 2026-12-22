import { useEffect } from "react";
import type { ReactNode } from "react";

import styles from "./shell.module.css";

type PageHeaderProps = {
  /** The page's h1. Also used for the browser tab unless `documentTitle` is given. */
  title: string;
  /** One or two plain sentences that say what the keeper can do here. */
  lede?: ReactNode;
  /** Buttons on the right. At most one primary. */
  actions?: ReactNode;
  documentTitle?: string;
};

/** Every page starts with one of these, so titles line up across the product. */
export default function PageHeader({ title, lede, actions, documentTitle }: PageHeaderProps) {
  useEffect(() => {
    document.title = `${documentTitle ?? title} | Bao for Fish`;
  }, [documentTitle, title]);

  return (
    <header className={styles.pageHeader}>
      <div>
        <h1>{title}</h1>
        {lede && <p>{lede}</p>}
      </div>
      {actions && <div className={styles.pageActions}>{actions}</div>}
    </header>
  );
}
