export function getMvUrl(
  vid: string,
  resolution?: number,
  retryNum?: number
): Promise<{ url: string; filetype?: number; resolution?: number }>;
