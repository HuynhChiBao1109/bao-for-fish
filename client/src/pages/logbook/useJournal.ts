import { useEffect, useState } from "react";

import * as api from "../../api/client";
import type { JournalEntry } from "../../api/types";
import { useGame } from "../../state/store";

export const JOURNAL_PAGE = 40;

type JournalState = {
  /** Newest first. */
  entries: JournalEntry[];
  /** False until the first page has answered (with entries or an error). */
  loaded: boolean;
  error: string;
  /** True once a page came back short: there is nothing older to ask for. */
  exhausted: boolean;
  loadingMore: boolean;
  moreError: string;
};

export type Journal = JournalState & {
  loadMore: () => void;
  reload: () => void;
};

const EMPTY: JournalState = { entries: [], loaded: false, error: "", exhausted: false, loadingMore: false, moreError: "" };

function message(failure: unknown): string {
  return failure instanceof Error ? failure.message : "Could not load the journal.";
}

/**
 * Put a freshly loaded first page in front of what is already on screen.
 * Older pages the keeper asked for stay, as long as the new page still
 * connects to them; if more than a page of new entries arrived in between,
 * the list starts over so it never has a hole in it.
 */
function withFirstPage(previous: JournalState, page: JournalEntry[]): JournalState {
  const base = { ...previous, loaded: true, error: "" };
  if (page.length < JOURNAL_PAGE) return { ...base, entries: page, exhausted: true };
  const oldestFresh = page[page.length - 1].id;
  const connects = previous.entries.some((entry) => entry.id >= oldestFresh);
  if (!connects) return { ...base, entries: page, exhausted: false };
  return { ...base, entries: [...page, ...previous.entries.filter((entry) => entry.id < oldestFresh)] };
}

/**
 * The keeper's journal, paged backwards. The first page reloads whenever the
 * game snapshot changes, so actions taken on other pages are there on return.
 */
export function useJournal(): Journal {
  const revision = useGame((state) => state.revision);
  const [state, setState] = useState<JournalState>(EMPTY);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getJournal({ limit: JOURNAL_PAGE })
      .then((page) => {
        if (!cancelled) setState((previous) => withFirstPage(previous, page));
      })
      .catch((failure: unknown) => {
        if (!cancelled) setState((previous) => ({ ...previous, loaded: true, error: message(failure) }));
      });
    return () => {
      cancelled = true;
    };
  }, [revision, nonce]);

  const loadMore = () => {
    const oldest = state.entries[state.entries.length - 1];
    if (!oldest || state.loadingMore || state.exhausted) return;
    setState((previous) => ({ ...previous, loadingMore: true, moreError: "" }));
    api
      .getJournal({ limit: JOURNAL_PAGE, before_id: oldest.id })
      .then((page) => {
        setState((previous) => {
          const tail = previous.entries[previous.entries.length - 1];
          // The list was rebuilt while this page was on its way: drop the page.
          if (!tail || tail.id !== oldest.id) return { ...previous, loadingMore: false };
          return { ...previous, entries: [...previous.entries, ...page.filter((entry) => entry.id < oldest.id)], exhausted: page.length < JOURNAL_PAGE, loadingMore: false };
        });
      })
      .catch((failure: unknown) => {
        setState((previous) => ({ ...previous, loadingMore: false, moreError: message(failure) }));
      });
  };

  return { ...state, loadMore, reload: () => setNonce((value) => value + 1) };
}
