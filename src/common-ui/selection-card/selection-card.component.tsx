import React, { useState } from 'react';
import { SVGIcons } from 'src/common-ui/icons.enum';
import { SafeImage } from 'src/common-ui/safe-image/safe-image.component';
import { SVGIcon } from 'src/common-ui/svg-icon/svg-icon.component';
import { ImageUrlUtils } from 'src/utils/image-url.utils';

interface Props {
  label: string;
  icon: SVGIcons;
  inlineIcon?: string;
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
  className?: string;
  dataTestId?: string;
  guidedTourTarget?: string;
}

export const SelectionCardComponent = ({
  label,
  icon,
  inlineIcon,
  selected,
  onSelect,
  disabled,
  className,
  dataTestId,
  guidedTourTarget,
}: Props) => {
  const [failedIcon, setFailedIcon] = useState<string>();
  const iconSrc = ImageUrlUtils.getSafeInlineImageUrl(inlineIcon);

  return (
    <button
      type="button"
      className={`selection-card${selected ? ' selected' : ''}${className ? ` ${className}` : ''}`}
      aria-pressed={selected}
      disabled={disabled}
      data-testid={dataTestId}
      data-guided-tour={guidedTourTarget}
      onClick={onSelect}
    >
      {iconSrc && iconSrc !== failedIcon ? (
        <SafeImage
          className="selection-card-icon"
          src={iconSrc}
          alt=""
          onError={() => setFailedIcon(iconSrc)}
        />
      ) : (
        <SVGIcon icon={icon} />
      )}
      <span>{label}</span>
    </button>
  );
};
