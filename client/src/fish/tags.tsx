import { Link2, Mars, Venus } from "lucide-react";

import type { ChainStatus, DiseaseCode, FishCondition, LifeStage, Rarity, Sex } from "../api/types";
import { Tag } from "../ui";
import { chainLabel, conditionLabel, conditionTone, diseaseLabel, rarityColor, rarityLabel, sexLabel, stageLabel } from "./labels";

export function RarityTag({ rarity }: { rarity: Rarity }) {
  return (
    <Tag color={rarityColor[rarity]} outline>
      {rarityLabel[rarity]}
    </Tag>
  );
}

export function ConditionTag({ condition }: { condition: FishCondition }) {
  return (
    <Tag tone={conditionTone[condition]} dot>
      {conditionLabel[condition]}
    </Tag>
  );
}

export function DiseaseTag({ disease }: { disease: DiseaseCode }) {
  return <Tag tone="bad">{diseaseLabel[disease]}</Tag>;
}

export function StageTag({ stage }: { stage: LifeStage }) {
  return <Tag>{stageLabel[stage]}</Tag>;
}

/** Shown only for fish that are minted or being minted. */
export function ChainTag({ status }: { status: ChainStatus }) {
  if (status === "offchain") return null;
  return (
    <Tag tone={status === "minted" ? "info" : "warn"} icon={<Link2 size={12} aria-hidden="true" />}>
      {chainLabel[status]}
    </Tag>
  );
}

export function SexMark({ sex, size = 14 }: { sex: Sex; size?: number }) {
  const Icon = sex === "male" ? Mars : Venus;
  return (
    <span title={sexLabel[sex]} style={{ display: "inline-flex", color: sex === "male" ? "var(--rarity-rare)" : "var(--coral)" }}>
      <Icon size={size} aria-label={sexLabel[sex]} />
    </span>
  );
}
