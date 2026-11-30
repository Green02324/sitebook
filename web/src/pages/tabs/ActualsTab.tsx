import { useOutletContext } from "react-router-dom";
import { TransactionModeTab } from "./TransactionModeTab";
import { PhasedActuals } from "./PhasedActuals";
import type { ProjectDetailContext } from "../ProjectDetail";

export function ActualsTab() {
  const { project } = useOutletContext<ProjectDetailContext>();
  return project.isPhased ? <PhasedActuals key={project.id} /> : <TransactionModeTab mode="ACTUAL" />;
}
