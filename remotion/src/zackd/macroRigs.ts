import type * as THREE from "three";
import { buildAiChipServerRig } from "./rigs/aiChipServer";
import { buildCardTerminalRig } from "./rigs/cardTerminal";
import { buildMoneyFlowScaleRig } from "./rigs/moneyFlowScale";
import { buildReceiptPrinterRig } from "./rigs/receiptPrinter";
import { buildShrinkPackageRig } from "./rigs/shrinkPackage";
import { buildSubscriptionVaultRig } from "./rigs/subscriptionVault";
import type { CameraBeat, CutawayStyle, ShotType, VisualRigId } from "./types";

export interface MacroRigUpdateState {
  readonly time: number;
  readonly localProgress: number;
  readonly beat: CameraBeat;
  readonly xray: number;
  readonly payoff: number;
  readonly accentColor: string;
  readonly calloutMetric?: string;
  readonly cutawayStyle?: CutawayStyle;
  readonly shotType?: ShotType;
  readonly cameraQuat?: THREE.Quaternion;
}

export interface MacroRigHandle {
  readonly id: VisualRigId;
  readonly root: THREE.Group;
  readonly focusAnchor: THREE.Object3D;
  readonly heroHeight: number;
  readonly update: (state: MacroRigUpdateState) => void;
}

export function createMacroRig(rigId: VisualRigId, seed = 101): MacroRigHandle {
  switch (rigId) {
    case "receipt_printer":
      return buildReceiptPrinterRig(seed);
    case "shrink_package":
      return buildShrinkPackageRig(seed);
    case "ai_chip_server":
      return buildAiChipServerRig(seed);
    case "subscription_vault":
      return buildSubscriptionVaultRig(seed);
    case "money_flow_scale":
      return buildMoneyFlowScaleRig(seed);
    case "card_terminal":
    default:
      return buildCardTerminalRig(seed);
  }
}
