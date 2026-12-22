import { useParams } from "react-router-dom";

import PageHeader from "../../shell/PageHeader";
import { useFishById } from "../../state/store";
import { EmptyState, Panel } from "../../ui";
import FishProfile from "./FishProfile";
import LinkButton from "./LinkButton";

export default function FishDetailPage() {
  const { fishId = "" } = useParams();
  const fish = useFishById(/^\d+$/.test(fishId) ? Number(fishId) : null);

  if (!fish) {
    return (
      <>
        <PageHeader title="Fish not found" />
        <Panel tone="sunken">
          <EmptyState title="This fish is not in your care" align="start" action={<LinkButton to="/fish">Back to your fish</LinkButton>}>
            It may have been sold or handed to another keeper, or the link is out of date.
          </EmptyState>
        </Panel>
      </>
    );
  }

  // Keyed so dialogs and choices reset when moving from one fish to a relative.
  return <FishProfile key={fish.id} fish={fish} />;
}
