import type * as THREE from "three";
import { buildAiChipServerRig } from "./rigs/aiChipServer";
import { buildAirlineCabinSeatRig } from "./rigs/airlineCabinSeat";
import { buildCardTerminalRig } from "./rigs/cardTerminal";
import { buildDriveThruKioskRig } from "./rigs/driveThruKiosk";
import { buildFilingLedgerPressRig } from "./rigs/filingLedgerPress";
import { buildHousingDeedModelRig } from "./rigs/housingDeedModel";
import { buildMedicalBillingDeskRig } from "./rigs/medicalBillingDesk";
import { buildMoneyFlowScaleRig } from "./rigs/moneyFlowScale";
import { buildProceduralDioramaRig } from "./rigs/proceduralDiorama";
import { buildReceiptPrinterRig } from "./rigs/receiptPrinter";
import { buildShippingContainerRig } from "./rigs/shippingContainer";
import { buildShrinkPackageRig } from "./rigs/shrinkPackage";
import { buildStockTickerTowerRig } from "./rigs/stockTickerTower";
import { buildSubscriptionVaultRig } from "./rigs/subscriptionVault";
import { buildTaxMatchVaultRig } from "./rigs/taxMatchVault";
import { buildUtilityGridMeterRig } from "./rigs/utilityGridMeter";
import { buildVehicleDealerLiftRig } from "./rigs/vehicleDealerLift";
import type {
  CameraBeat,
  CameraFraming,
  Custom3DSceneSpec,
  CutawayStyle,
  LightingMood,
  PropItemProps,
  ShotType,
  VisualRigId,
} from "./types";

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
  readonly custom3dScene?: Custom3DSceneSpec | null;
  readonly propTitle?: string;
  readonly propMetric?: string;
  readonly propSublabel?: string;
  readonly propVariant?: string;
  readonly propItems?: readonly PropItemProps[];
  readonly propRatio?: number;
  readonly lightingMood?: LightingMood;
  readonly cameraFraming?: CameraFraming;
}

export interface MacroRigHandle {
  readonly id: VisualRigId;
  readonly root: THREE.Group;
  readonly focusAnchor: THREE.Object3D;
  readonly heroHeight: number;
  readonly setProps?: (state: MacroRigUpdateState) => void;
  readonly update: (state: MacroRigUpdateState) => void;
}

export function createMacroRig(rigId: VisualRigId, seed = 101): MacroRigHandle {
  switch (rigId) {
    case "receipt_printer":
      return buildReceiptPrinterRig(seed);
    case "filing_ledger_press":
      return buildFilingLedgerPressRig(seed);
    case "shrink_package":
      return buildShrinkPackageRig(seed);
    case "shipping_container":
      return buildShippingContainerRig(seed);
    case "ai_chip_server":
      return buildAiChipServerRig(seed);
    case "stock_ticker_tower":
      return buildStockTickerTowerRig(seed);
    case "subscription_vault":
      return buildSubscriptionVaultRig(seed);
    case "money_flow_scale":
      return buildMoneyFlowScaleRig(seed);
    case "airline_cabin_seat":
      return buildAirlineCabinSeatRig(seed);
    case "medical_billing_desk":
      return buildMedicalBillingDeskRig(seed);
    case "drive_thru_kiosk":
      return buildDriveThruKioskRig(seed);
    case "tax_match_vault":
      return buildTaxMatchVaultRig(seed);
    case "housing_deed_model":
      return buildHousingDeedModelRig(seed);
    case "utility_grid_meter":
      return buildUtilityGridMeterRig(seed);
    case "vehicle_dealer_lift":
      return buildVehicleDealerLiftRig(seed);
    case "custom_diorama":
      return buildProceduralDioramaRig(seed);
    case "card_terminal":
    default:
      return buildCardTerminalRig(seed);
  }
}
