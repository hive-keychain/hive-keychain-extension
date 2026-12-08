import FormatUtils from 'src/utils/format.utils';
import {
  ALLOCATION_COLORS,
  buildPortfolioAllocation,
} from 'hive-keychain-commons/lib/portfolio/allocation.utils';

export type {
  PortfolioAllocation,
  PortfolioAllocationInput,
  PortfolioAllocationSlice,
} from 'hive-keychain-commons/lib/portfolio/allocation.utils';

const formatPortfolioAllocationPercent = (share: number): string => {
  const percent = share * 100;
  if (!Number.isFinite(percent) || percent <= 0) {
    return `${FormatUtils.withCommas(0, 0, true)}%`;
  }

  if (percent < 0.05) {
    return `<${FormatUtils.withCommas(0.1, 1)}%`;
  }

  return `${FormatUtils.withCommas(percent, 1, true)}%`;
};

export const PortfolioAllocationUtils = {
  ALLOCATION_COLORS,
  buildPortfolioAllocation,
  formatPortfolioAllocationPercent,
};
