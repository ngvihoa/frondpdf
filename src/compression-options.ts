export const compressionPresets = {
  quality: { edge: 2800, jpeg: 0.86 },
  balanced: { edge: 2000, jpeg: 0.74 },
  small: { edge: 1400, jpeg: 0.60 },
} as const;

export type CompressionPreset = keyof typeof compressionPresets;
export type CompressionResult = {
  inputBytes: number;
  outputBytes: number;
  status: 'smaller' | 'noImages' | 'unsupported' | 'notSmaller';
};
