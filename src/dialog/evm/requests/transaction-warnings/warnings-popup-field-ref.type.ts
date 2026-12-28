export type WarningsPopupFieldRef =
  | { type: 'dialog-other'; index: number }
  | { type: 'pending' }
  | { type: 'eip7702' }
  | { type: 'confirmation'; index: number };
