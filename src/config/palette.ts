export const PALETTE = {
  skyPopBlue: '#4DA8FF',
  tunnelDeepBlue: '#1E3A8A',
  carrotOrange: '#FF8A3D',
  sunnyYellow: '#FFD84D',
  berryPurple: '#A855F7',
  mintGreen: '#34D399',
  bubblegumPink: '#FF5FA2',
  limePop: '#A3E635',
  coralRed: '#FF5C5C',
  creamWhite: '#FFF7E6',

  midnightNavy: '#0F172A',
  softSlate: '#334155',
  cloudGray: '#CBD5E1',
  shadowPlum: '#5B2A86',
  darkCocoa: '#6B4F3A',
} as const;

export const THEME = {
  floor: PALETTE.skyPopBlue,
  leftWall: PALETTE.carrotOrange,
  rightWall: PALETTE.berryPurple,
  ceiling: PALETTE.mintGreen,
  danger: PALETTE.coralRed,

  tunnelBackground: PALETTE.midnightNavy,
  fog: PALETTE.midnightNavy,

  rabbitFallback: PALETTE.sunnyYellow,

  backdropFloor: PALETTE.tunnelDeepBlue,
  backdropRight: PALETTE.shadowPlum,
  backdropCeiling: PALETTE.softSlate,
  backdropLeft: PALETTE.darkCocoa,

  uiPrimary: PALETTE.skyPopBlue,
  uiText: PALETTE.creamWhite,
  uiMutedText: PALETTE.cloudGray,
  panelBackground: PALETTE.midnightNavy,
  panelBorder: PALETTE.softSlate,
} as const;
