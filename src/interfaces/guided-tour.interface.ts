import {
  GuidedTourId,
  GuidedTourStatus,
  GuidedTourTarget,
} from '@reference-data/guided-tour.enum';

export interface GuidedTourProgress {
  status: GuidedTourStatus;
  currentStep: number;
}

export type GuidedToursStorage = Partial<
  Record<GuidedTourId | string, GuidedTourProgress>
>;

export interface GuidedTourEligibilityContext {
  hiveAccountsCount: number;
  evmAccountsCount: number;
  isEvmAccountSelected: boolean;
}

export type GuidedTourStepAdvanceOn = 'target-click' | 'next';

export interface GuidedTourStep {
  target: GuidedTourTarget;
  titleKey: string;
  descriptionKey?: string;
  advanceOn?: GuidedTourStepAdvanceOn;
  /** Show this step as soon as its target is mounted, even if the previous target is still on screen. */
  showWhenPresent?: boolean;
  /** When false, the step keeps its tooltip but does not dim the page or capture other clicks. */
  blockPage?: boolean;
}

export interface GuidedTourDefinition {
  id: GuidedTourId;
  steps: GuidedTourStep[];
  isEligible: (context: GuidedTourEligibilityContext) => boolean;
}

export interface GuidedTourRect {
  top: number;
  left: number;
  width: number;
  height: number;
  borderRadius?: string;
}

export interface GuidedTourOverlayLayout {
  hole: GuidedTourRect;
  borderRadius: string;
  panes: {
    top: GuidedTourRect;
    left: GuidedTourRect;
    right: GuidedTourRect;
    bottom: GuidedTourRect;
  };
  tooltip: {
    top: number;
    left: number;
    width: number;
    placement: 'below' | 'above';
  };
}
