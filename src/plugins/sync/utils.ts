import {
  aesEncryptSync,
  aesDecryptSync,
  rsaEncryptSync,
  rsaDecryptSync,
  AES_MODE,
  RSA_PADDING,
} from '@/utils/nativeModules/crypto'
import { btoa } from 'react-native-quick-base64'

export const aesEncrypt = (text: string, b64Key: string) => {
  return aesEncryptSync(btoa(text), b64Key, '', AES_MODE.ECB_128_NoPadding)
}

export const aesDecrypt = (text: string, b64Key: string) => {
  return aesDecryptSync(text, b64Key, '', AES_MODE.ECB_128_NoPadding)
}

export const rsaEncrypt = (buffer: Buffer, key: string): string => {
  return rsaEncryptSync(buffer.toString('base64'), key, RSA_PADDING.OAEPWithSHA1AndMGF1Padding)
}
export const rsaDecrypt = (buffer: Buffer, key: string): string => {
  return rsaDecryptSync(buffer.toString('base64'), key, RSA_PADDING.OAEPWithSHA1AndMGF1Padding)
}
