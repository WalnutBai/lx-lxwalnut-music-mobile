
export const ENCRYPTED_EXTENSIONS = new Set([
  'mflac',
  'mflac0',
  'mgg',
  'mgg0',
  'mgg1',
  'ncm',
  'kgm',
  'kgma',
  'kgg',
  'vpr',
  'kwm',
  'kwl',
  'kwb',
  'kwmv',
  'kwac',
  'kwring',
  'kwshort',
  'nac',
  'mmp4',
  'qmc0',
  'qmc2',
  'qmc3',
  'qmcflac',
  'qmcogg',
  'tkm',
])

export const isEncryptedFormat = (ext: string): boolean =>
  ENCRYPTED_EXTENSIONS.has((ext || '').toLowerCase())

export const parseSizeToMB = (sizeStr: string): number => {
  const match = (sizeStr || '').match(/^([\d.]+)\s*(MB|KB|GB)$/i)
  if (!match) return 0
  const num = parseFloat(match[1])
  const unit = match[2].toUpperCase()
  if (unit === 'KB') return num / 1024
  if (unit === 'GB') return num * 1024
  return num
}
