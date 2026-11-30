import { useOutletContext } from "react-router-dom";
import { TransactionModeTab } from "./TransactionModeTab";
import { PhasedEstimate } from "./PhasedEstimate";
import type { ProjectDetailContext } from "../ProjectDetail";

export function EstimateTab() {
  const { project } = useOutletContext<ProjectDetailContext>();
  return project.isPhased ? <PhasedEstimate key={project.id} /> : <TransactionModeTab mode="ESTIMATE" />;
}
